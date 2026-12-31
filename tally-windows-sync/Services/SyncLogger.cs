using System;
using System.IO;
using System.Text.Json;
using System.Text;

namespace TallySyncApp.Services
{
    /// <summary>
    /// Production-Tested Sync Debug Logger
    /// Saves XML requests/responses and JSON payloads for troubleshooting.
    /// </summary>
    public static class SyncLogger
    {
        // Not BaseDirectory: the shipped exe is a single-file bundle, so BaseDirectory is a
        // random %TEMP%\.net\... folder that gets wiped on update/cleanup.
        private static readonly string LogDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "TallySyncOracle", "Logs");

        static SyncLogger()
        {
            try
            {
                if (!Directory.Exists(LogDir))
                    Directory.CreateDirectory(LogDir);
            }
            catch { /* Ignore logging directory creation errors */ }
        }

        private static readonly object LogLock = new();

        public static void Log(string message)
        {
            try
            {
                // Concurrent appends made File.AppendAllText throw, and the swallow below then
                // dropped real errors from the log. Serialise them instead.
                lock (LogLock)
                {
                    File.AppendAllText(
                        Path.Combine(LogDir, "sync.log"),
                        $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {message}\n"
                    );
                }
            }
            catch { }
        }

        public static void SaveFile(string fileName, string content)
        {
            try
            {
                File.WriteAllText(Path.Combine(LogDir, fileName), content);
            }
            catch { }
        }

        public static void SaveJson(string fileName, object data)
        {
            try
            {
                var json = JsonSerializer.Serialize(data, new JsonSerializerOptions { WriteIndented = true });
                SaveFile(fileName, json);
            }
            catch { }
        }
    }
}
