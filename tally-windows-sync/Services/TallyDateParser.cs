using System.Globalization;

namespace TallySyncApp.Services;

/// <summary>
/// Parses Tally date strings without silently substituting DateTime.Today on missing or invalid values.
/// </summary>
public static class TallyDateParser
{
    public static DateTime? ParseOrNull(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;

        var trimmed = value.Trim();

        if (trimmed.Length == 8 && DateTime.TryParseExact(
                trimmed,
                "yyyyMMdd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var tallyDate))
        {
            return tallyDate;
        }

        if (DateTime.TryParse(trimmed, CultureInfo.InvariantCulture, DateTimeStyles.None, out var invariantDate))
        {
            return invariantDate;
        }

        if (DateTime.TryParse(trimmed, CultureInfo.CurrentCulture, DateTimeStyles.None, out var localDate))
        {
            return localDate;
        }

        return null;
    }

    public static DateTime ParseOrMinValue(string? value) => ParseOrNull(value) ?? DateTime.MinValue;
}
