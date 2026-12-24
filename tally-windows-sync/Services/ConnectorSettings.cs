using System.IO;
using Newtonsoft.Json;
using TallySyncApp.Models;

namespace TallySyncApp.Services;

internal static class ConnectorSettings
{
    // User settings survive upgrades. The installer refreshes the public project URL and key separately.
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
        if (shipped?.AuthSettings?.SupabaseUrl?.TrimEnd('/') == "https://pfqmqpboomwtxgyfqnsn.supabase.co" &&
            !string.IsNullOrWhiteSpace(shipped.AuthSettings.SupabaseAnonKey))
            settings.AuthSettings = shipped.AuthSettings;
        settings.AuthSettings ??= new();
        settings.SyncSettings ??= new();
        settings.TallySettings ??= new();
        return settings;
    }
}
