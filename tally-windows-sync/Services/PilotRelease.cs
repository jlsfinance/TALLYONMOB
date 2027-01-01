using System.IO;
using System.Net.Http;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TallySyncApp.Services;

internal static class PilotRelease
{
    internal static Version? Newer(string json, Version current)
    {
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;
        if (root.GetProperty("channel").GetString() != "oracle-test" ||
            root.GetProperty("product").GetString() != "SyncoraOracleConnector" ||
            root.GetProperty("path").GetString() != "/updates/oracle-test/setup.exe" ||
            !Regex.IsMatch(root.GetProperty("sha256").GetString() ?? "", @"\A[0-9a-fA-F]{64}\z") ||
            !Version.TryParse(root.GetProperty("version").GetString(), out var next) ||
            next.Build < 0) return null;
        return new Version(next.Major,next.Minor,next.Build,Math.Max(next.Revision,0)) >
               new Version(current.Major,current.Minor,current.Build,Math.Max(current.Revision,0)) ? next : null;
    }

    internal static (Version version,string hash)? Verify(string json,Version current,X509Certificate2 signer)
    {
        using var doc = JsonDocument.Parse(json);
        var signed = doc.RootElement.GetProperty("payload").GetBytesFromBase64();
        var signature = doc.RootElement.GetProperty("signature").GetBytesFromBase64();
        using var key = signer.GetRSAPublicKey();
        if (DateTime.Now < signer.NotBefore || DateTime.Now > signer.NotAfter || key == null ||
            !key.VerifyData(signed,signature,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1))
            throw new CryptographicException("Release not signed by this pilot.");
        var version = Newer(System.Text.Encoding.UTF8.GetString(signed),current);
        using var data = JsonDocument.Parse(signed);
        if (version == null) return null;
        return (version,data.RootElement.GetProperty("sha256").GetString()!);
    }

    private static readonly SemaphoreSlim Gate = new(1);
    internal static async Task<string> CheckAsync()
    {
        if (!await Gate.WaitAsync(0)) return "Already checking Oracle pilot";
        try
        {
            using var pin = typeof(PilotRelease).Assembly.GetManifestResourceStream("OraclePilotSigner");
            if (pin == null) return "Oracle pilot signer not configured";
            using var buffer = new MemoryStream();
            pin.CopyTo(buffer);
            using var signer = new X509Certificate2(buffer.ToArray());
            using var client = new HttpClient(new OracleAccess()) {
                Timeout = TimeSpan.FromSeconds(15), MaxResponseContentBufferSize = 16384 };
            var body = await client.GetStringAsync(OracleAccess.Origin + "/updates/oracle-test/latest.json");
            var release = Verify(body,typeof(PilotRelease).Assembly.GetName().Version!,signer);
            if (release == null) return "No eligible Oracle test update";
            var path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SyncoraOraclePilot");
            if (!string.Equals(Path.TrimEndingDirectorySeparator(AppContext.BaseDirectory),path,StringComparison.OrdinalIgnoreCase))
                return "Upgrades require the isolated pilot installation";
            return await DownloadAsync(client,Path.Combine(path,"updates"),body,release.Value);
        }
        catch (Exception ex) { return "Oracle test update unavailable ("+ex.GetType().Name+")"; }
        finally { Gate.Release(); }
    }

    internal static async Task<string> DownloadAsync(HttpClient client,string dir,string body,(Version version,string hash) release)
    {
            Directory.CreateDirectory(dir);
            using var limit = new CancellationTokenSource(TimeSpan.FromMinutes(5));
            using var response = await client.GetAsync(OracleAccess.Origin + "/updates/oracle-test/setup.exe",HttpCompletionOption.ResponseHeadersRead,limit.Token);
            response.EnsureSuccessStatusCode();
            var file = Path.Combine(dir,Guid.NewGuid().ToString("N")+".exe");
            try
            {
                using var input = await response.Content.ReadAsStreamAsync(limit.Token);
                using (var dest = new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                {
                    var chunk = new byte[81920];
                    int n;
                    while ((n=await input.ReadAsync(chunk,limit.Token))>0)
                    {
                        if (dest.Length+n > 250_000_000) throw new InvalidDataException();
                        await dest.WriteAsync(chunk.AsMemory(0,n),limit.Token);
                    }
                }
                using var locked = File.Open(file,FileMode.Open,FileAccess.Read,FileShare.Read);
                var digest = Convert.ToHexString(await SHA256.HashDataAsync(locked,limit.Token));
                if (!digest.Equals(release.hash,StringComparison.OrdinalIgnoreCase)) throw new CryptographicException();
                // Do not replace files while sync is running. Recheck on a controlled restart.
                var temp = file+".json.tmp";
                try
                {
                    File.WriteAllText(temp, JsonSerializer.Serialize(new {file=Path.GetFileName(file),body}));
                    File.Move(temp,Path.Combine(dir,"pending.json"),true);
                }
                finally { File.Delete(temp); }
                return $"Verified Oracle pilot {release.version} ready";
            }
            catch { File.Delete(file); throw; }
    }

    internal static bool ApplyPending()
    {
        try
        {
            var path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SyncoraOraclePilot");
            if (!string.Equals(Path.TrimEndingDirectorySeparator(AppContext.BaseDirectory),path,StringComparison.OrdinalIgnoreCase)) return false;
            var dir=Path.Combine(path,"updates");
            var marker=Path.Combine(dir,"pending.json");
            if (!File.Exists(marker) || new FileInfo(marker).Length>65536) return false;
            using var doc=JsonDocument.Parse(File.ReadAllBytes(marker));
            var file=doc.RootElement.GetProperty("file").GetString()!;
            if (!Regex.IsMatch(file,@"\A[a-f0-9]{32}\.exe\z")) return false;
            using var pin=typeof(PilotRelease).Assembly.GetManifestResourceStream("OraclePilotSigner")!;
            using var buffer=new MemoryStream();
            pin.CopyTo(buffer);
            using var signer=new X509Certificate2(buffer.ToArray());
            var release=Verify(doc.RootElement.GetProperty("body").GetString()!,typeof(PilotRelease).Assembly.GetName().Version!,signer);
            if (release==null) return false;
            using var locked=File.Open(Path.Combine(dir,file),FileMode.Open,FileAccess.Read,FileShare.Read);
            if (!Convert.ToHexString(SHA256.HashData(locked)).Equals(release.Value.hash,StringComparison.OrdinalIgnoreCase)) return false;
            var process=System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(locked.Name,
                $"/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /CURRENTUSER /DIR=\"{path}\"") {UseShellExecute=false,WorkingDirectory=dir});
            return process!=null;
        }
        catch { return false; }
    }
}
