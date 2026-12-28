using System;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

namespace TallySyncApp.Services;

public static class LicenseRequestRetry
{
    internal static async Task<HttpResponseMessage?> ValidateAsync(AuthService auth, string owner,
        Func<string, CancellationToken, Task<HttpResponseMessage>> send)
    {
        var session = auth.CurrentSession;
        if (session == null || session.UserId != owner) return null;
        string? rejected = null;
        for (int attempt = 0; attempt < 2; attempt++)
        {
            var token = await auth.RefreshTokenIfNeededAsync(rejected != null, rejected);
            if (string.IsNullOrEmpty(token) || !ReferenceEquals(session, auth.CurrentSession)) return null;
            var response = await SendAsync(ct => send(token, ct));
            if (!ReferenceEquals(session, auth.CurrentSession))
            {
                response.Dispose();
                return null;
            }
            if (response.StatusCode != HttpStatusCode.Unauthorized || attempt == 1) return response;
            response.Dispose();
            rejected = token;
        }
        return null;
    }

    public static async Task<HttpResponseMessage> SendAsync(Func<CancellationToken, Task<HttpResponseMessage>> send,
        CancellationToken cancellationToken = default, Func<int, CancellationToken, Task>? delay = null)
    {
        delay ??= (attempt, ct) => Task.Delay(500 * (attempt + 1), ct);
        for (var attempt = 0; ; attempt++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(15));
            try
            {
                var response = await send(timeout.Token);
                var transient = (int)response.StatusCode >= 500 || response.StatusCode == HttpStatusCode.RequestTimeout || (int)response.StatusCode == 429;
                if (!transient || attempt == 2) return response;
                response.Dispose();
            }
            catch (HttpRequestException) when (attempt < 2) { }
            catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested && attempt < 2) { }
            await delay(attempt, cancellationToken);
        }
    }
}
