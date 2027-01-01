using System.Globalization;
using System.Xml.Linq;
using System.Text.RegularExpressions;
using TallySyncApp.Models;

namespace TallySyncApp.Services;

internal static class StockHsn
{
    static string? Value(XElement row) => row.Elements()
        .Where(x => x.Name.LocalName.ToUpperInvariant() is "HSNCODE" or "HSNORSACCODE" or "HSN")
        .Select(x => x.Value.Trim()).FirstOrDefault(v => Regex.IsMatch(v, @"^[0-9]{1,8}$"));

    public static string? Read(XElement master, DateTime today)
    {
        var original = Read(master, today, out var fallback);
        return original ?? fallback;
    }

    // Retain the original result first. Resolve group inheritance before using the fallback.
    internal static string? Read(XElement master, DateTime today, out string? fallback)
    {
        fallback = null;
        var original = ReadCore(master, today, false);
        if (original == null && master.Elements().Any(x =>
            x.Name.LocalName.Equals("HSNDETAILS.LIST", StringComparison.OrdinalIgnoreCase)
            && !x.HasElements && string.IsNullOrWhiteSpace(x.Value)))
            fallback = ReadCore(master, today, true);
        return original;
    }

    private static string? ReadCore(XElement master, DateTime today, bool skipEmpty)
    {
        foreach (var tag in new[] { "HSNDETAILS.LIST", "GSTDETAILS.LIST" })
        {
            var rows = master.Elements().Where(x => x.Name.LocalName.Equals(tag,StringComparison.OrdinalIgnoreCase))
                // An empty HSNDETAILS.LIST is a Tally placeholder, not an HSN override.
                .Where(x => !skipEmpty || tag != "HSNDETAILS.LIST" || x.HasElements || !string.IsNullOrWhiteSpace(x.Value))
                .Select(x => (Row:x, Date:x.Element("APPLICABLEFROM")?.Value.Trim()))
                .Select(x => (x.Row, From:string.IsNullOrEmpty(x.Date) ? DateTime.MinValue :
                    DateTime.TryParseExact(x.Date,new[]{"yyyyMMdd","yyyy-MM-dd"},CultureInfo.InvariantCulture,
                        DateTimeStyles.None,out var d) ? d : DateTime.MaxValue))
                .Where(x => x.From <= today.Date).OrderByDescending(x => x.From).ToList();
            if (rows.Count == 0) continue;
            var current = rows.Where(x => x.From == rows[0].From).Select(x => x.Row).ToList();
            if (current.Any(x => x.Element("SRCOFHSNDETAILS")?.Value.Contains("Stock Group",StringComparison.OrdinalIgnoreCase)==true))
                return null;
            var code = current.Select(Value).FirstOrDefault(x => x != null);
            if (code != null) return code;
            if (tag == "HSNDETAILS.LIST") break;
        }
        return Value(master);
    }

    public static void Inherit(List<StockItem> items,List<StockGroup> groups)
    {
        var map = groups.GroupBy(g => g.Name.Trim(),StringComparer.OrdinalIgnoreCase)
            .Where(g => g.Count()==1).ToDictionary(g=>g.Key,g=>g.Single(),StringComparer.OrdinalIgnoreCase);
        foreach (var item in items.Where(i => string.IsNullOrEmpty(i.HsnCode)))
        {
            var name = item.StockGroup?.Trim();
            var visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            while (!string.IsNullOrEmpty(name) && visited.Add(name) && map.TryGetValue(name,out var group))
            {
                if (!string.IsNullOrEmpty(group.HsnCode)) { item.HsnCode = group.HsnCode; break; }
                name = group.Parent?.Trim();
            }
            if (string.IsNullOrEmpty(item.HsnCode)) item.HsnCode = item.GstHsnFallback;
        }
    }

    public static List<Dictionary<string,object>> SplitMissing(List<Dictionary<string,object>> rows)
    {
        var missing = new List<Dictionary<string,object>>();
        rows.RemoveAll(row => {
            if (row.TryGetValue("hsn_code",out var value) && !string.IsNullOrWhiteSpace(value?.ToString())) return false;
            row.Remove("hsn_code");
            missing.Add(row);
            return true;
        });
        return missing;
    }
}
