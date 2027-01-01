using Newtonsoft.Json.Linq;

namespace TallySyncApp.Services;

internal static class VoucherInventoryPayload
{
    // A cached allow flag can be stale in either direction. Check once per
    // pending batch, before claiming any voucher or sending XML to Tally.
    internal static bool RequiresFreshMrp(object? payload)
    {
        JObject data;
        if (payload is JObject json) data = json;
        else
        {
            try { data = JObject.Parse(payload?.ToString() ?? "{}"); }
            catch (Newtonsoft.Json.JsonException) { return false; }
        }
        return Rows(data).OfType<JObject>().Any(item =>
            (bool.TryParse(item["mrp_modified"]?.ToString(), out var modified) && modified)
            || (decimal.TryParse(item["mrp_rate"]?.ToString(), out var value) && value > 0));
    }

    private static JArray Rows(JObject data) =>
        new[] { "inventory_entries", "items", "stock_entries" }
            .Select(key => data[key] as JArray).FirstOrDefault(rows => rows?.Count > 0) ?? new JArray();

    public static JArray Read(JObject data)
    {
        var source = Rows(data);
        return new JArray(source.OfType<JObject>().Select(original =>
        {
            var item = (JObject)original.DeepClone();
            item["stock_item_name"] ??= item["stock_item"] ?? item["item_name"] ?? item["name"] ?? item["description"];
            item["hsn_code"] ??= item["hsn"] ?? item["hsnCode"];
            item["gst_rate"] ??= item["gstRate"] ?? item["tax_rate"];
            var discountType = item["discount_type"]?.ToString() ?? item["discountType"]?.ToString();
            if (string.Equals(discountType, "AMOUNT", StringComparison.OrdinalIgnoreCase))
            {
                item["discount_amount"] ??= item["discount_value"] ?? item["discountValue"];
                item["discount_value"] ??= item["discount_amount"] ?? item["discountAmount"];
            }
            else
            {
                item["discount_value"] ??= item["discountPercent"] ?? item["discount_percent"] ?? item["discount"];
            }
            return item;
        }));
    }
}
