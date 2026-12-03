using System.Globalization;

namespace TallySyncApp.Services;

/// <summary>
/// Parses Tally date strings with Indian dd/MM priority and without silently substituting DateTime.Today on missing or invalid values.
/// </summary>
public static class TallyDateParser
{
    private static readonly string[] ExactFormats =
    {
        "yyyyMMdd",
        "yyyy-MM-dd",
        "yyyy/MM/dd",
        "dd-MMM-yyyy",
        "d-MMM-yyyy",
        "dd-MMM-yy",
        "d-MMM-yy",
        "dd MMM yyyy",
        "d MMM yyyy",
        "dd/MM/yyyy",
        "d/M/yyyy",
        "dd-MM-yyyy",
        "d-M-yyyy",
        "dd.MM.yyyy",
        "d.M.yyyy",
        "dd/MM/yy",
        "d/M/yy",
        "dd-MM-yy",
        "d-M-yy",
    };

    private static readonly CultureInfo IndianCulture = CultureInfo.GetCultureInfo("en-IN");

    public static DateTime? ParseOrNull(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;

        var trimmed = value.Trim();

        if (DateTime.TryParseExact(
                trimmed,
                ExactFormats,
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var exactDate))
        {
            return exactDate;
        }

        if (DateTime.TryParse(trimmed, IndianCulture, DateTimeStyles.None, out var indianDate))
        {
            return indianDate;
        }

        if (DateTime.TryParse(trimmed, CultureInfo.InvariantCulture, DateTimeStyles.None, out var invariantDate))
        {
            return invariantDate;
        }

        return null;
    }

    public static DateTime? ResolveVoucherDate(params string?[] candidates)
    {
        foreach (var candidate in candidates)
        {
            var parsed = ParseOrNull(candidate);
            if (parsed.HasValue) return parsed.Value;
        }

        return null;
    }

    public static DateTime ParseOrMinValue(string? value) => ParseOrNull(value) ?? DateTime.MinValue;
}
