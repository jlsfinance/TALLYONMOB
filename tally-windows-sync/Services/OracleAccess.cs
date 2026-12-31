using System.Net.Http;

namespace TallySyncApp.Services;

internal sealed class OracleAccess : DelegatingHandler
{
    internal const string Origin = "https://test.tallyonmob.com";
    internal const string ClientKey = "oracle-private-client";

    internal OracleAccess() : base(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }) { }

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
        cachedToken = null;
        if (!string.IsNullOrEmpty(await ReadAccessToken(ct))) return;
        await RunHelper("access login --quiet " + Origin, ct);
        if (string.IsNullOrEmpty(await ReadAccessToken(ct)))
            throw new HttpRequestException("Browser approval did not finish. Select Send code to try again.");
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
    }
}
