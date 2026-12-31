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
        var settings = local ?? new AppSettings();
        settings.AuthSettings = new() { SupabaseUrl = OracleAccess.Origin, SupabaseAnonKey = OracleAccess.ClientKey };
        settings.SyncSettings ??= new();
        settings.TallySettings ??= new();
        settings.SyncSettings.AutoSendPartyWhatsApp = false;
        settings.SyncSettings.StartWithWindows = false;
        return settings;
    }
}
