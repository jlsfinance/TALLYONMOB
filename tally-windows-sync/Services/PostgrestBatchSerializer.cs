using Newtonsoft.Json;

namespace TallySyncApp.Services;

internal static class PostgrestBatchSerializer
{
    private static readonly JsonSerializerSettings IncludeNullSettings = new()
    {
        NullValueHandling = NullValueHandling.Include,
        DateFormatString = "yyyy-MM-dd"
    };

    private static readonly JsonSerializerSettings IgnoreNullSettings = new()
    {
        NullValueHandling = NullValueHandling.Ignore,
        DateFormatString = "yyyy-MM-dd"
    };

    /// <summary>
    /// Serializes PostgREST bulk upsert arrays so every element shares identical keys
    /// (preventing PGRST102 "All object keys must match") while still dropping keys
    /// that are null across all rows in the batch.
    /// </summary>
    public static string Serialize(object payload)
    {
        if (payload is IEnumerable<Dictionary<string, object>> dictRows)
        {
            var rows = dictRows.ToList();
            var activeKeys = new List<string>();
            var seenKeys = new HashSet<string>(StringComparer.Ordinal);
            foreach (var row in rows)
            {
                foreach (var kv in row)
                {
                    if (kv.Value != null && seenKeys.Add(kv.Key))
                    {
                        activeKeys.Add(kv.Key);
                    }
                }
            }

            var normalized = rows.Select(row =>
            {
                var aligned = new Dictionary<string, object?>(activeKeys.Count, StringComparer.Ordinal);
                foreach (var key in activeKeys)
                {
                    aligned[key] = row.TryGetValue(key, out var val) ? val : null;
                }
                return aligned;
            }).ToList();

            return JsonConvert.SerializeObject(normalized, IncludeNullSettings);
        }

        return JsonConvert.SerializeObject(payload, IgnoreNullSettings);
    }
}
