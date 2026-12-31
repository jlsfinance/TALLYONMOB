using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace TallySyncApp.Services
{
    public enum AutoUpdateState
    {
        Idle,
        Checking,
        UpToDate,
        Downloading,
        ReadyToInstall,
        Error,
    }

    public sealed record GitHubReleaseInfo(
        string Version,
        string DownloadUrl,
        string AssetName,
        long AssetSize,
        string ReleaseNotes,
        string? ExpectedSha256 = null);

    public sealed record AutoUpdateStatus(
        AutoUpdateState State,
        string CurrentVersion,
        string? LatestVersion,
        int ProgressPercent,
        string? StagedInstallerPath,
        string? ReleaseNotes,
        string? Message);

    /// <summary>
    /// Antigravity-style background updater using GitHub Releases. Checks for newer
    /// SyncoraConnector-Setup-*.exe builds, downloads cleanly into %LOCALAPPDATA%\Syncora\updates,
    /// verifies file integrity, and applies silently on "Restart & Update" or normal app exit.
    /// </summary>
    public static class GitHubAutoUpdater
    {
        public const string LatestReleaseApiUrl = "https://api.github.com/repos/jlsfinance/TALLYONMOB/releases/latest";

        private static readonly SemaphoreSlim _syncLock = new(1, 1);
        private static int _backgroundStarted;
        private static int _applyLaunched;

        public static AutoUpdateStatus CurrentStatus { get; private set; } = new(
            AutoUpdateState.Idle,
            GetRunningVersion(),
            null,
            0,
            null,
            null,
            "Auto-update check starts in background...");

        public static event EventHandler<AutoUpdateStatus>? StatusChanged;

        public static string GetRunningVersion()
        {
            try
            {
                var ver = Assembly.GetEntryAssembly()?.GetName().Version
                    ?? Assembly.GetExecutingAssembly().GetName().Version;
                if (ver != null) return ver.ToString(3);
            }
            catch
            {
                // fallback below
            }
            return "0.0.0";
        }

        public static string GetUpdatesDirectory(string? localAppDataOverride = null)
        {
            var baseDir = !string.IsNullOrWhiteSpace(localAppDataOverride)
                ? localAppDataOverride
                : Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            return Path.Combine(baseDir, "SyncoraOracle", "updates");
        }

        public static string GetPendingMarkerPath(string? localAppDataOverride = null) =>
            Path.Combine(GetUpdatesDirectory(localAppDataOverride), "pending-update.json");

        public static bool IsTrustedDownloadUrl(string? url)
        {
            if (string.IsNullOrWhiteSpace(url)) return false;
            if (!Uri.TryCreate(url.Trim(), UriKind.Absolute, out var uri)) return false;
            if (!string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase)) return false;

            if (uri.Host.Equals("github.com", StringComparison.OrdinalIgnoreCase))
            {
                return uri.AbsolutePath.StartsWith("/jlsfinance/TALLYONMOB/releases/download/", StringComparison.OrdinalIgnoreCase);
            }

            return uri.Host.Equals("objects.githubusercontent.com", StringComparison.OrdinalIgnoreCase)
                || uri.Host.Equals("release-assets.githubusercontent.com", StringComparison.OrdinalIgnoreCase);
        }

        public static string? ExtractExpectedSha256(string? assetDigest, string? releaseBody, string assetName)
        {
            if (!string.IsNullOrWhiteSpace(assetDigest))
            {
                var digestMatch = Regex.Match(assetDigest.Trim(), @"^(?:sha256:)?([0-9a-fA-F]{64})$", RegexOptions.IgnoreCase);
                if (digestMatch.Success)
                {
                    return digestMatch.Groups[1].Value.ToLowerInvariant();
                }
            }

            if (string.IsNullOrWhiteSpace(releaseBody)) return null;

            string? genericMatch = null;
            foreach (var rawLine in releaseBody.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
            {
                var line = rawLine.Trim();
                var m = Regex.Match(line, @"SHA-?256\s*(?:\([^)]*\))?\s*[:=-]\s*([0-9a-fA-F]{64})", RegexOptions.IgnoreCase);
                if (!m.Success) continue;

                var hex = m.Groups[1].Value.ToLowerInvariant();
                if (!string.IsNullOrWhiteSpace(assetName) &&
                    line.Contains(assetName, StringComparison.OrdinalIgnoreCase))
                {
                    return hex;
                }

                genericMatch ??= hex;
            }

            return genericMatch;
        }

        public static bool VerifyFileSha256(string filePath, string? expectedSha256)
        {
            if (string.IsNullOrWhiteSpace(expectedSha256)) return true;
            if (!File.Exists(filePath)) return false;

            using var sha = SHA256.Create();
            using var stream = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read, 65536, useAsync: false);
            var hash = sha.ComputeHash(stream);
            return Convert.ToHexString(hash).Equals(expectedSha256.Trim(), StringComparison.OrdinalIgnoreCase);
        }

        public static GitHubReleaseInfo? ParseLatestReleaseJson(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) return null;
            try
            {
                var obj = JObject.Parse(json);
                var tag = obj["tag_name"]?.ToString()?.Trim() ?? string.Empty;
                var version = NormalizeVersion(tag);
                if (string.IsNullOrWhiteSpace(version)) return null;

                var body = obj["body"]?.ToString() ?? string.Empty;
                var summaryLines = body
                    .Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries)
                    .Select(l => l.Trim())
                    .Where(l => !string.IsNullOrWhiteSpace(l))
                    .Take(2);
                var releaseNotes = string.Join(" ", summaryLines);
                if (releaseNotes.Length > 180) releaseNotes = releaseNotes.Substring(0, 177) + "...";

                string assetName = $"SyncoraConnector-Setup-{version}.exe";
                string downloadUrl = $"https://github.com/jlsfinance/TALLYONMOB/releases/download/v{version}/{assetName}";
                long assetSize = 0;
                string? assetDigest = null;

                if (obj["assets"] is JArray assets)
                {
                    foreach (var asset in assets)
                    {
                        var name = asset["name"]?.ToString()?.Trim() ?? string.Empty;
                        var url = asset["browser_download_url"]?.ToString()?.Trim() ?? string.Empty;
                        if (name.StartsWith("SyncoraConnector-Setup-", StringComparison.OrdinalIgnoreCase) &&
                            name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) &&
                            IsTrustedDownloadUrl(url))
                        {
                            assetName = name;
                            downloadUrl = url;
                            assetSize = asset["size"]?.Value<long>() ?? 0;
                            assetDigest = asset["digest"]?.ToString()?.Trim();
                            break;
                        }
                    }
                }

                if (!IsTrustedDownloadUrl(downloadUrl)) return null;

                var expectedSha256 = ExtractExpectedSha256(assetDigest, body, assetName);
                return new GitHubReleaseInfo(version, downloadUrl, assetName, assetSize, releaseNotes, expectedSha256);
            }
            catch
            {
                return null;
            }
        }

        public static int CompareVersions(string? left, string? right)
        {
            var a = ParseParts(left);
            var b = ParseParts(right);
            int maxLen = Math.Max(a.Length, b.Length);
            for (int i = 0; i < maxLen; i++)
            {
                int lv = i < a.Length ? a[i] : 0;
                int rv = i < b.Length ? b[i] : 0;
                if (lv != rv) return lv < rv ? -1 : 1;
            }
            return 0;
        }

        private static string NormalizeVersion(string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
            var s = raw.Trim().TrimStart('v', 'V');
            var cut = s.IndexOfAny(new[] { '-', '+' });
            if (cut >= 0) s = s.Substring(0, cut);
            return s.Trim();
        }

        private static int[] ParseParts(string? raw)
        {
            var norm = NormalizeVersion(raw);
            if (string.IsNullOrWhiteSpace(norm)) return new[] { 0, 0, 0 };
            return norm.Split('.', StringSplitOptions.RemoveEmptyEntries)
                .Select(p => int.TryParse(p, out var n) ? n : 0)
                .ToArray();
        }

        internal static ProcessStartInfo CreateInstallerStartInfo(string installerPath, bool restart)
        {
            // Setup waits for the app mutex and knows the actual install directory.
            var info = new ProcessStartInfo
            {
                FileName = installerPath,
                WorkingDirectory = GetUpdatesDirectory(),
                UseShellExecute = false
            };
            info.ArgumentList.Add("/VERYSILENT");
            info.ArgumentList.Add("/SUPPRESSMSGBOXES");
            info.ArgumentList.Add("/CLOSEAPPLICATIONS");
            info.ArgumentList.Add("/NORESTART");
            info.ArgumentList.Add(restart ? "/SYNCORARESTART=1" : "/SYNCORARESTART=0");
            info.ArgumentList.Add("/LOG=" + Path.Combine(GetUpdatesDirectory(), "install.log"));
            return info;
        }

        public static void StartBackgroundUpdater()
        {
            if (Interlocked.Exchange(ref _backgroundStarted, 1) == 1) return;

            _ = Task.Run(async () =>
            {
                await Task.Delay(TimeSpan.FromSeconds(8));
                while (true)
                {
                    try
                    {
                        await CheckAndDownloadAsync(isManual: false);
                    }
                    catch
                    {
                        // Background checks never crash the app
                    }
                    await Task.Delay(TimeSpan.FromHours(4));
                }
            });
        }

        internal const string SyncoraFeed = "https://test.tallyonmob.com/api/connector-download?format=json";

        internal static async Task<GitHubReleaseInfo?> ResolveReleaseAsync(HttpClient client, string current, CancellationToken ct)
        {
            // Use the cached Windows feed, but bind the installer and checksum to the official tag.
            try
            {
                var feed = JObject.Parse(await client.GetStringAsync(SyncoraFeed, ct).ConfigureAwait(false));
                var version = feed["version"]?.ToString() ?? "";
                if (Regex.IsMatch(version, @"\A[0-9]{1,8}(?:\.[0-9]{1,8}){2,3}\z") &&
                    CompareVersions(version, current) >= 0)
                {
                    var name = $"SyncoraConnector-Setup-{version}.exe";
                    var url = $"https://github.com/jlsfinance/TALLYONMOB/releases/download/v{version}/{name}";
                    if (feed["downloadUrl"]?.ToString() == url)
                    {
                        if (CompareVersions(version, current) == 0)
                            return new GitHubReleaseInfo(version, url, name, 0, "");
                        var raw = await client.GetStringAsync(url + ".sha256", ct).ConfigureAwait(false);
                        var hash = ExtractExpectedSha256(raw, null, name);
                        if (hash != null) return new GitHubReleaseInfo(version, url, name, 0, "", hash);
                    }
                }
            }
            catch (Exception ex) when (!ct.IsCancellationRequested &&
                (ex is HttpRequestException or JsonException or OperationCanceledException))
            {
                // Older releases and temporary site outages can use GitHub's asset digest.
            }
            ct.ThrowIfCancellationRequested();
            var release = ParseLatestReleaseJson(await client.GetStringAsync(LatestReleaseApiUrl, ct).ConfigureAwait(false));
            if (release != null && CompareVersions(release.Version, current) > 0 && release.ExpectedSha256 == null)
                throw new InvalidDataException("Installer checksum unavailable. Please retry later.");
            return release;
        }

        internal static async Task<HttpResponseMessage> GetInstallerAsync(HttpClient client, GitHubReleaseInfo release, CancellationToken ct)
        {
            var response = await client.GetAsync(release.DownloadUrl, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
            if (response.StatusCode != System.Net.HttpStatusCode.NotFound || release.ExpectedSha256 == null)
                return response;
            response.Dispose();
            var alternate = new Uri(new Uri(release.DownloadUrl), "TallyLinkSetup.exe");
            return await client.GetAsync(alternate, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
        }

        public static async Task<AutoUpdateStatus> CheckAndDownloadAsync(bool isManual = false, CancellationToken ct = default)
        {
            await _syncLock.WaitAsync(ct).ConfigureAwait(false);
            var currentVer = GetRunningVersion();
            try
            {
                if (isManual)
                {
                    Publish(new AutoUpdateStatus(
                        AutoUpdateState.Checking,
                        currentVer,
                        CurrentStatus.LatestVersion,
                        0,
                        CurrentStatus.StagedInstallerPath,
                        CurrentStatus.ReleaseNotes,
                        "Checking for Syncora updates..."));
                }

                using var apiClient = CreateHttpClient(currentVer, TimeSpan.FromSeconds(15));
                var release = await ResolveReleaseAsync(apiClient, currentVer, ct).ConfigureAwait(false);
                if (release == null)
                {
                    var errMsg = "Could not parse latest release metadata.";
                    return Publish(new AutoUpdateStatus(
                        isManual ? AutoUpdateState.Error : AutoUpdateState.Idle,
                        currentVer,
                        null,
                        0,
                        null,
                        null,
                        errMsg));
                }

                if (CompareVersions(release.Version, currentVer) <= 0)
                {
                    CleanObsoletePendingUpdate(currentVer);
                    return Publish(new AutoUpdateStatus(
                        isManual ? AutoUpdateState.UpToDate : AutoUpdateState.Idle,
                        currentVer,
                        release.Version,
                        100,
                        null,
                        release.ReleaseNotes,
                        $"You are on the latest version (v{currentVer})."));
                }

                if (!IsTrustedDownloadUrl(release.DownloadUrl))
                {
                    return Publish(new AutoUpdateStatus(
                        AutoUpdateState.Error,
                        currentVer,
                        release.Version,
                        0,
                        null,
                        release.ReleaseNotes,
                        "Untrusted update download URL blocked."));
                }

                var updatesDir = GetUpdatesDirectory();
                Directory.CreateDirectory(updatesDir);
                var finalPath = Path.Combine(updatesDir, release.AssetName);
                var partPath = finalPath + ".part";
                var pendingMarker = GetPendingMarkerPath();

                if (File.Exists(finalPath))
                {
                    var existingSize = new FileInfo(finalPath).Length;
                    bool matchesExpected = release.AssetSize > 0
                        ? existingSize == release.AssetSize
                        : existingSize > 10_000_000;
                    if (matchesExpected && VerifyFileSha256(finalPath, release.ExpectedSha256))
                    {
                        WritePendingMarker(pendingMarker, release.Version, finalPath);
                        return Publish(new AutoUpdateStatus(
                            AutoUpdateState.ReadyToInstall,
                            currentVer,
                            release.Version,
                            100,
                            finalPath,
                            release.ReleaseNotes,
                            $"SYNCORA Connector v{release.Version} is ready — click Restart & Update."));
                    }

                    try { File.Delete(finalPath); } catch { }
                }

                Publish(new AutoUpdateStatus(
                    AutoUpdateState.Downloading,
                    currentVer,
                    release.Version,
                    0,
                    null,
                    release.ReleaseNotes,
                    $"Downloading v{release.Version} (0%)..."));

                using var downloadClient = CreateHttpClient(currentVer, TimeSpan.FromMinutes(10));
                using var dlResp = await GetInstallerAsync(downloadClient, release, ct).ConfigureAwait(false);
                if (!dlResp.IsSuccessStatusCode)
                {
                    return Publish(new AutoUpdateStatus(
                        AutoUpdateState.Error,
                        currentVer,
                        release.Version,
                        0,
                        null,
                        release.ReleaseNotes,
                        $"Update download failed (HTTP {(int)dlResp.StatusCode})."));
                }

                long totalBytes = dlResp.Content.Headers.ContentLength ?? release.AssetSize;
                long totalRead = 0;
                int lastPct = 0;
                var lastReportAt = DateTime.UtcNow;

                await using (var source = await dlResp.Content.ReadAsStreamAsync(ct).ConfigureAwait(false))
                await using (var target = new FileStream(partPath, FileMode.Create, FileAccess.Write, FileShare.None, 65536, true))
                {
                    var buffer = new byte[65536];
                    int read;
                    while ((read = await source.ReadAsync(buffer, 0, buffer.Length, ct).ConfigureAwait(false)) > 0)
                    {
                        await target.WriteAsync(buffer, 0, read, ct).ConfigureAwait(false);
                        totalRead += read;

                        if (totalBytes > 0)
                        {
                            int pct = (int)Math.Min(99, totalRead * 100L / totalBytes);
                            if (pct - lastPct >= 3 || (DateTime.UtcNow - lastReportAt).TotalMilliseconds >= 500)
                            {
                                lastPct = pct;
                                lastReportAt = DateTime.UtcNow;
                                Publish(new AutoUpdateStatus(
                                    AutoUpdateState.Downloading,
                                    currentVer,
                                    release.Version,
                                    pct,
                                    null,
                                    release.ReleaseNotes,
                                    $"Downloading v{release.Version} ({pct}%)..."));
                            }
                        }
                    }
                }

                var downloadedSize = new FileInfo(partPath).Length;
                if (downloadedSize < 10_000_000 || (totalBytes > 0 && downloadedSize != totalBytes))
                {
                    try { File.Delete(partPath); } catch { }
                    return Publish(new AutoUpdateStatus(
                        AutoUpdateState.Error,
                        currentVer,
                        release.Version,
                        0,
                        null,
                        release.ReleaseNotes,
                        "Downloaded installer was incomplete. Will retry later."));
                }

                if (!VerifyFileSha256(partPath, release.ExpectedSha256))
                {
                    try { File.Delete(partPath); } catch { }
                    return Publish(new AutoUpdateStatus(
                        AutoUpdateState.Error,
                        currentVer,
                        release.Version,
                        0,
                        null,
                        release.ReleaseNotes,
                        "Downloaded installer failed SHA-256 integrity check. Will retry later."));
                }

                File.Move(partPath, finalPath, overwrite: true);
                CleanOlderSetupFiles(updatesDir, finalPath);
                WritePendingMarker(pendingMarker, release.Version, finalPath);

                return Publish(new AutoUpdateStatus(
                    AutoUpdateState.ReadyToInstall,
                    currentVer,
                    release.Version,
                    100,
                    finalPath,
                    release.ReleaseNotes,
                    $"SYNCORA Connector v{release.Version} downloaded — click Restart & Update."));
            }
            catch (OperationCanceledException)
            {
                return Publish(new AutoUpdateStatus(
                    isManual ? AutoUpdateState.Error : AutoUpdateState.Idle,
                    currentVer,
                    null,
                    0,
                    null,
                    null,
                    "Update check timed out."));
            }
            catch (Exception ex)
            {
                return Publish(new AutoUpdateStatus(
                    isManual ? AutoUpdateState.Error : AutoUpdateState.Idle,
                    currentVer,
                    null,
                    0,
                    null,
                    null,
                    $"Update check error: {ex.Message}"));
            }
            finally
            {
                _syncLock.Release();
            }
        }

        public static bool TryGetReadyPendingUpdate(out string version, out string installerPath)
        {
            version = string.Empty;
            installerPath = string.Empty;

            var status = CurrentStatus;
            if (status.State == AutoUpdateState.ReadyToInstall &&
                !string.IsNullOrWhiteSpace(status.LatestVersion) &&
                !string.IsNullOrWhiteSpace(status.StagedInstallerPath) &&
                File.Exists(status.StagedInstallerPath) &&
                CompareVersions(status.LatestVersion, GetRunningVersion()) > 0)
            {
                version = status.LatestVersion;
                installerPath = status.StagedInstallerPath;
                return true;
            }

            try
            {
                var markerPath = GetPendingMarkerPath();
                if (!File.Exists(markerPath)) return false;
                var obj = JObject.Parse(File.ReadAllText(markerPath));
                var v = obj["version"]?.ToString()?.Trim() ?? string.Empty;
                var path = obj["installerPath"]?.ToString()?.Trim() ?? string.Empty;
                if (!string.IsNullOrWhiteSpace(v) &&
                    !string.IsNullOrWhiteSpace(path) &&
                    File.Exists(path) &&
                    CompareVersions(v, GetRunningVersion()) > 0)
                {
                    version = v;
                    installerPath = path;
                    return true;
                }
            }
            catch
            {
                // Ignore corrupt marker
            }

            return false;
        }

        public static bool LaunchPendingUpdate(bool relaunchAfterInstall)
        {
            if (Interlocked.Exchange(ref _applyLaunched, 1) == 1) return false;

            if (!TryGetReadyPendingUpdate(out _, out var installerPath))
            {
                Interlocked.Exchange(ref _applyLaunched, 0);
                return false;
            }

            try
            {
                var updatesDir = GetUpdatesDirectory();
                Directory.CreateDirectory(updatesDir);
                using var installer = Process.Start(CreateInstallerStartInfo(installerPath, relaunchAfterInstall));
                if (installer == null) throw new InvalidOperationException("Installer did not start.");
                return true;
            }
            catch
            {
                Interlocked.Exchange(ref _applyLaunched, 0);
                return false;
            }
        }

        internal static HttpClient CreateHttpClient(string version, TimeSpan timeout)
        {
            // Some dual-stack networks advertise IPv6 but stall on GitHub asset hosts.
            // Limit this preference to updater sockets. HttpClient still handles HTTPS and proxies.
            var handler = new SocketsHttpHandler
            {
                ConnectCallback = async (context, ct) =>
                {
                    if (Socket.OSSupportsIPv4)
                    {
                        using var attempt = CancellationTokenSource.CreateLinkedTokenSource(ct);
                        attempt.CancelAfter(TimeSpan.FromSeconds(4));
                        var ipv4 = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                        try
                        {
                            await ipv4.ConnectAsync(context.DnsEndPoint.Host, context.DnsEndPoint.Port, attempt.Token).ConfigureAwait(false);
                            return new NetworkStream(ipv4, ownsSocket: true);
                        }
                        catch (Exception ex)
                        {
                            ipv4.Dispose();
                            if (ex is not (SocketException or OperationCanceledException or NotSupportedException)) throw;
                            ct.ThrowIfCancellationRequested();
                        }
                    }
                    var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                    try
                    {
                        await socket.ConnectAsync(context.DnsEndPoint, ct).ConfigureAwait(false);
                        return new NetworkStream(socket, ownsSocket: true);
                    }
                    catch
                    {
                        socket.Dispose();
                        throw;
                    }
                }
            };
            var client = new HttpClient(handler) { Timeout = timeout };
            client.DefaultRequestHeaders.UserAgent.ParseAdd($"SyncoraConnector/{version}");
            client.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");
            return client;
        }

        private static AutoUpdateStatus Publish(AutoUpdateStatus status)
        {
            CurrentStatus = status;
            try
            {
                StatusChanged?.Invoke(null, status);
            }
            catch
            {
                // Subscriber errors must never crash updater
            }
            return status;
        }

        private static void WritePendingMarker(string markerPath, string version, string installerPath)
        {
            try
            {
                File.WriteAllText(markerPath, JsonConvert.SerializeObject(new
                {
                    version,
                    installerPath,
                    createdAt = DateTime.UtcNow.ToString("o"),
                }));
            }
            catch { }
        }

        private static void CleanOlderSetupFiles(string updatesDir, string keepPath)
        {
            try
            {
                foreach (var file in Directory.GetFiles(updatesDir, "SyncoraConnector-Setup-*.exe"))
                {
                    if (!string.Equals(file, keepPath, StringComparison.OrdinalIgnoreCase))
                    {
                        try { File.Delete(file); } catch { }
                    }
                }
            }
            catch { }
        }

        private static void CleanObsoletePendingUpdate(string currentVer)
        {
            try
            {
                var markerPath = GetPendingMarkerPath();
                if (!File.Exists(markerPath)) return;
                var obj = JObject.Parse(File.ReadAllText(markerPath));
                var v = obj["version"]?.ToString();
                var path = obj["installerPath"]?.ToString();
                if (CompareVersions(v, currentVer) <= 0)
                {
                    try { File.Delete(markerPath); } catch { }
                    if (!string.IsNullOrWhiteSpace(path) && File.Exists(path))
                    {
                        try { File.Delete(path); } catch { }
                    }
                }
            }
            catch { }
        }
    }
}
