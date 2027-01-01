using System.Net.Http;

namespace TallySyncApp.Services;

internal sealed class OracleAccess : DelegatingHandler
{
#if ORACLE_DEVICE_PILOT
    internal const string Origin = "https://pilot-connector.tallyonmob.com";
#else
    internal const string Origin = "https://test.tallyonmob.com";
#endif
    internal const string ClientKey = "oracle-private-client";

    internal OracleAccess() : this(Environment.GetEnvironmentVariable("SYNCORA_PILOT_CERT_SHA256")) { }
    internal OracleAccess(string? fingerprint) : base(CreateHandler(fingerprint)) { }
    private static HttpClientHandler CreateHandler(string? fingerprint)
    {
        var handler = new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false };
#if ORACLE_DEVICE_PILOT
        // The fingerprint selects one enrolled device. No private key is exported.
        using var store = new System.Security.Cryptography.X509Certificates.X509Store(
            System.Security.Cryptography.X509Certificates.StoreName.My,
            System.Security.Cryptography.X509Certificates.StoreLocation.CurrentUser);
        store.Open(System.Security.Cryptography.X509Certificates.OpenFlags.ReadOnly);
        using var embedded = typeof(OracleAccess).Assembly.GetManifestResourceStream("OraclePilotDevice");
        if (embedded != null)
        {
            using var bytes = new System.IO.MemoryStream();
            embedded.CopyTo(bytes);
            using var leaf = new System.Security.Cryptography.X509Certificates.X509Certificate2(bytes.ToArray());
            fingerprint = leaf.GetCertHashString(System.Security.Cryptography.HashAlgorithmName.SHA256);
        }
        foreach (var cert in store.Certificates)
            if (cert.HasPrivateKey && string.Equals(fingerprint,
                cert.GetCertHashString(System.Security.Cryptography.HashAlgorithmName.SHA256),
                StringComparison.OrdinalIgnoreCase))
                handler.ClientCertificates.Add(cert);
        if (handler.ClientCertificates.Count != 1) handler.ClientCertificates.Clear();
#endif
        return handler;
    }

    private static volatile string? cachedToken;
    internal static volatile bool NeedsApproval;
    internal sealed class ApprovalRequiredException : HttpRequestException
    {
        internal ApprovalRequiredException() : base("Cloudflare Access needs renewal. Choose Sync Now to reconnect.") { }
    }

    internal static bool IsAccessChallenge(HttpResponseMessage response) =>
        (int)response.StatusCode is >= 300 and < 400 ||
        ((int)response.StatusCode is 401 or 403 &&
         string.Equals(response.Content.Headers.ContentType?.MediaType, "text/html", StringComparison.OrdinalIgnoreCase));

    private static ApprovalRequiredException RequireApproval()
    {
        cachedToken = null;
        NeedsApproval = true;
        return new ApprovalRequiredException();
    }
    internal static async Task EnsureLoginAsync(CancellationToken ct)
    {
#if ORACLE_DEVICE_PILOT
        await Task.CompletedTask;
        ct.ThrowIfCancellationRequested();
#else
        cachedToken = null;
        if (!string.IsNullOrEmpty(await ReadAccessToken(ct))) return;
        await RunHelper("access login --quiet " + Origin, ct);
        if (string.IsNullOrEmpty(await ReadAccessToken(ct)))
            throw new HttpRequestException("Browser approval did not finish. Select Send code to try again.");
#endif
    }

    private static async Task<string?> ReadAccessToken(CancellationToken ct)
    {
        if (cachedToken != null) return cachedToken;
        var value = await RunHelper("access token --app " + Origin, ct);
        return cachedToken = string.IsNullOrWhiteSpace(value) ? null : value;
    }

    private static async Task<string?> RunHelper(string arguments, CancellationToken ct)
    {
        // Single-file WPF builds extract managed assemblies to a temporary directory.
        // The verified helper ships next to the native executable.
        var folder = System.IO.Path.GetDirectoryName(Environment.ProcessPath);
        if (string.IsNullOrEmpty(folder))
            throw new HttpRequestException("Cannot locate the Oracle Connector installation.");
        var path = System.IO.Path.Combine(folder, "cloudflared.exe");
        if (!System.IO.File.Exists(path))
            throw new HttpRequestException("Extract all files from the Oracle Connector ZIP, then run Start-Oracle.cmd.");
        using var file = System.IO.File.OpenRead(path);
        var hash = await System.Security.Cryptography.SHA256.HashDataAsync(file, ct);
        if (Convert.ToHexString(hash) != "6957105ACAF646BD45A85F651057BDE93738A7124DC41D6324F8ABFE530A7264")
            throw new HttpRequestException("Cloudflare client verification failed.");
        using var process = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(
            path, arguments) {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true
        }) ?? throw new HttpRequestException("Cloudflare client could not start.");
        var output = process.StandardOutput.ReadToEndAsync(ct);
        var errors = process.StandardError.ReadToEndAsync(ct);
        try { await process.WaitForExitAsync(ct); }
        catch (OperationCanceledException)
        {
            if (!process.HasExited) process.Kill();
            throw;
        }
        await errors;
        if (process.ExitCode != 0) return null;
        return (await output).Trim();
    }
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var uri = request.RequestUri;
        if (uri is null || uri.GetLeftPart(UriPartial.Authority) != Origin || uri.UserInfo.Length != 0)
            throw new HttpRequestException("Only the Oracle test gateway is allowed.");
#if ORACLE_DEVICE_PILOT
        if (InnerHandler is not HttpClientHandler device || device.ClientCertificates.Count != 1)
            throw new HttpRequestException("Oracle pilot device certificate unavailable.");
        var pilot = await base.SendAsync(request, ct).ConfigureAwait(false);
        if (IsAccessChallenge(pilot))
        {
            pilot.Dispose();
            throw new HttpRequestException("Oracle pilot device approval unavailable.");
        }
        return pilot;
#else
        var token = await ReadAccessToken(ct);
        if (string.IsNullOrWhiteSpace(token) || !System.Text.RegularExpressions.Regex.IsMatch(token, @"\A[-\w]+\.[-\w]+\.[-\w]+\z"))
            throw RequireApproval();
        request.Headers.Add("Cookie", "CF_Authorization=" + token);
        var response = await base.SendAsync(request, ct).ConfigureAwait(false);
        if (IsAccessChallenge(response))
        {
            response.Dispose();
            throw RequireApproval();
        }
        if (response.IsSuccessStatusCode) NeedsApproval = false;
        return response;
#endif
    }
}
