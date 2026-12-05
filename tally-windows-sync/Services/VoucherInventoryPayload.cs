using Newtonsoft.Json.Linq;

namespace TallySyncApp.Services;

internal static class VoucherInventoryPayload
{
    public static JArray Read(JObject data)
    {
        var source = data["inventory_entries"] as JArray ?? data["items"] as JArray ?? data["stock_entries"] as JArray ?? new JArray();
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
