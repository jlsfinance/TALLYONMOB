using System;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
namespace TallySyncApp.Services;
internal static class SerialDecision
{
    internal static (string Result,string? BoundUser) Read(string body,string? account)
    {
        try
        {
            if (JToken.Parse(body) is JArray {Count: 1} rows && rows[0] is JObject row)
            {
                var status = (string?)row["claim_result"];
                if (status == "in_use") return ("in_use",null);
                if (status == "owned" && System.Guid.TryParse(account,out var id) && id != System.Guid.Empty &&
                    System.Guid.TryParse((string?)row["bound_user"],out var owner) && owner == id)
                    return ("owned",account);
            }
        }
        catch (Newtonsoft.Json.JsonException) {}
        catch (System.ArgumentException) {}
        return ("error",null);
    }

    // Call both sources for each run. An earlier success cannot authorize the next sync.
    internal static async Task<(string Decision, string Suffix)> VerifyRunAsync(
        Func<string?> currentAccount, Func<Task<string>> readSerial,
        Func<string,Task<(string Result,string? BoundUser)>> claim)
    {
        var account = currentAccount();
        if (string.IsNullOrWhiteSpace(account)) return ("no_session","");
        var serial = (await readSerial())?.Trim();
        if (string.IsNullOrEmpty(serial) || serial.Length > 20 || serial[0] == '0' ||
            !System.Linq.Enumerable.All(serial, char.IsAsciiDigit)) return ("no_serial","");
        if (account != currentAccount()) return ("no_session","");
        var result = await claim(serial);
        if (account != currentAccount()) return ("no_session","");
        var suffix = serial.Length > 4 ? serial[^4..] : "****";
        if (result.Result == "owned" && result.BoundUser == account) return ("owned",suffix);
        return (result.Result == "in_use" ? "in_use" : "error",suffix);
    }
}
