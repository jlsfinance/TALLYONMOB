using System.Xml.Linq;
using Newtonsoft.Json.Linq;
using TallySyncApp.Models;

namespace TallySyncApp.Services;

internal static class InvoiceMasters
{
    public static bool HasStreet(string? value, string? state, string? pin = null)
    {
        return (value ?? "").Split(new[]{',','\n','\r'},StringSplitOptions.TrimEntries)
            .Any(line => line.Length > 0 && !line.Equals(state,StringComparison.OrdinalIgnoreCase)
                && !line.Equals("India",StringComparison.OrdinalIgnoreCase)
                && !line.Equals("Not Applicable",StringComparison.OrdinalIgnoreCase)
                && line != pin && !line.All(char.IsDigit));
    }

    // Keep separate addresses separate. Never collect unrelated nested address lists.
    public static string? Address(XElement master, string? state, string? pin)
    {
        foreach (var tag in new[]{"ADDRESS","MAILINGADDRESS","BASICCOMPANYADDRESS"})
        {
            var lists = master.Elements().Where(x=>x.Name.LocalName.Equals(tag+".LIST",StringComparison.OrdinalIgnoreCase));
            var direct = master.Elements().Where(x=>x.Name.LocalName.Equals(tag,StringComparison.OrdinalIgnoreCase));
            foreach (var group in lists.Select(x=>x.Elements().Where(e=>!e.HasElements)).Append(direct))
            {
                var lines = group.SelectMany(e=>e.Value.Split(new[]{'\n','\r'},StringSplitOptions.TrimEntries))
                    .Select(line=>new string(line.Where(c=>!char.IsControl(c)).ToArray()).Trim())
                    .Where(line=>line.Length>0 && !line.Equals("Not Applicable",StringComparison.OrdinalIgnoreCase))
                    .Distinct(StringComparer.OrdinalIgnoreCase);
                var address = string.Join(", ",lines);
                if (HasStreet(address,state,pin)) return address;
            }
        }
        return null;
    }

    public static string? RegistrationAddress(XDocument doc,string gstin,string? state,string? pin)
    {
        var units = doc.Descendants("TAXUNIT").Where(u=>new[]{u.Attribute("TAXREGISTRATION")?.Value,
            u.Element("GSTREGNUMBER")?.Value,u.Element("TAXREGISTRATION")?.Value}
            .Any(id=>!string.IsNullOrWhiteSpace(id) && id.Trim().Equals(gstin,StringComparison.OrdinalIgnoreCase))).ToList();
        return units.Count==1 ? Address(units[0],state,pin) : null;
    }

    public static int Priority(PendingTransaction row) =>
        MasterPushXmlBuilder.IsPartyCreate(row.TransactionType) ? 0 :
        MasterPushXmlBuilder.IsStockItemCreate(row.TransactionType) ? 1 : 2;

    public static bool Ready(string company, IReadOnlyCollection<string> ids, IEnumerable<PendingTransaction> rows)
    {
        var completed = rows.Where(r=>r.CompanyId==company && r.Status=="synced" && Priority(r)<2)
            .Select(r=>r.Id).ToHashSet(StringComparer.Ordinal);
        return ids.All(completed.Contains);
    }

    public static string[] Dependencies(PendingTransaction row)
    {
        if (row.TransactionType != "Sales") return Array.Empty<string>();
        var data = row.VoucherData as JObject ?? JObject.Parse(row.VoucherData?.ToString() ?? "{}");
        return data["master_dependencies"]?.ToObject<string[]>() ?? Array.Empty<string>();
    }
}
