using System.IO;
using Newtonsoft.Json;
using TallySyncApp.Models;

namespace TallySyncApp.Services;

internal static class ConnectorSettings
{
    // This build targets the Oracle gateway only. Neither settings file may redirect cloud traffic.
    internal const string Origin = "https://tallyonmob.com";
    internal const string SessionFile = "session.oracle.json";
    // Public gateway marker, never an authorization credential.
    internal const string ClientMarker = "oracle-private-client";
    internal static AppSettings Load(string folder)
    {
        AppSettings? Read(string file)
        {
            try
            {
                string path = Path.Combine(folder, file);
                if (File.Exists(path)) return JsonConvert.DeserializeObject<AppSettings>(File.ReadAllText(path));
            }
            catch (Exception e) { SyncLogger.Log($"Could not read {file}: {e.GetType().Name}"); }
            return null;
        }
        var local = Read("appsettings.json");
        var shipped = Read("connector.defaults.json");
        var settings = local ?? shipped ?? new AppSettings();
        settings.AuthSettings = new() { SupabaseUrl = Origin, SupabaseAnonKey = ClientMarker };
        settings.SyncSettings ??= new();
        settings.SyncSettings.ApiBaseUrl = Origin;
        settings.SyncSettings.ApiKey = ClientMarker;
        settings.TallySettings ??= new();
        return settings;
    }
}

// Block redirects and reject requests to other origins before attaching data to a connection.
internal sealed class CustomerGateway : System.Net.Http.DelegatingHandler
{
    internal CustomerGateway() : this(new System.Net.Http.HttpClientHandler { AllowAutoRedirect = false }) { }
    internal CustomerGateway(System.Net.Http.HttpMessageHandler handler) : base(handler) { }

    protected override async Task<System.Net.Http.HttpResponseMessage> SendAsync(
        System.Net.Http.HttpRequestMessage request, CancellationToken ct)
    {
        var uri = request.RequestUri;
        if (uri is not { IsAbsoluteUri: true } || uri.UserInfo.Length != 0 ||
            uri.GetLeftPart(UriPartial.Authority) != ConnectorSettings.Origin)
            throw new System.Net.Http.HttpRequestException("Unexpected connector destination.");
        var response = await base.SendAsync(request, ct).ConfigureAwait(false);
        if ((int)response.StatusCode is >= 300 and < 400)
        {
            response.Dispose();
            throw new System.Net.Http.HttpRequestException("Connector gateway redirected. Sync paused.");
        }
        return response;
    }
}
