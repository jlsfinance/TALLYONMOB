using TallySyncApp.Models;

namespace TallySyncApp.Services;

public static class EffectiveStockGst
{
    internal static void FillMissing(Voucher voucher, IReadOnlyDictionary<string, StockItem> masters)
    {
        foreach (var line in voucher.InventoryEntries)
        {
            if (!line.UsesMasterGst || line.InvoiceTaxRate.HasValue || line.TaxRate.HasValue ||
                !masters.TryGetValue(line.StockItemName.Trim(), out var master)) continue;
            var slab = master.GstHistory.Where(s => s.From != default && s.From.Date <= voucher.VoucherDate.Date)
                .OrderByDescending(s => s.From).FirstOrDefault();
            if (slab is { Inherits: false, Rate: > 0 }) line.InvoiceTaxRate = line.TaxRate = slab.Rate;
        }
    }

    public static List<GstRateSlab> Resolve(StockItem item, IEnumerable<StockGroup> groups)
    {
        var chain = new List<List<GstRateSlab>> { item.GstHistory };
        var lookup = groups.GroupBy(g => g.Name.Trim(), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
        var visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var parent = item.StockGroup;
        while (parent != null && visited.Add(parent.Trim()) && lookup.TryGetValue(parent.Trim(), out var group))
        {
            chain.Add(group.GstHistory);
            parent = group.Parent;
        }
        var result = new List<GstRateSlab>();
        foreach (var date in chain.SelectMany(h => h).Select(s => s.From.Date).Distinct().OrderBy(d => d))
        {
            foreach (var history in chain)
            {
                var slab = history.Where(s => s.From.Date <= date).OrderByDescending(s => s.From).FirstOrDefault();
                if (slab == null || slab.Inherits) continue;
                result.Add(new GstRateSlab { From = date, Rate = slab.Rate });
                break;
            }
        }
        return result;
    }
}
