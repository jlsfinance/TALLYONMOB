using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace TallySyncApp.Services;

internal static class CompanyGstRegistration
{
    internal static readonly Regex GstinPattern = new(@"[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]", RegexOptions.Compiled);

    internal static (string? Gstin, string? Issue) ResolveRegistration(XDocument doc)
    {
        static IEnumerable<string> Values(XElement unit, string key) =>
            unit.Attributes(key).Select(a => a.Value).Concat(unit.Elements(key).Select(e => e.Value))
                .Select(v => v.Trim()).Where(v => v.Length > 0);
        static bool Has(XElement unit, string key, string value) =>
            Values(unit, key).Any(v => v.Equals(value, StringComparison.OrdinalIgnoreCase));

        var units = doc.Descendants("TAXUNIT").Where(u => Has(u, "TAXTYPE", "GST") || Has(u, "USEDFOR", "GST"))
            .Where(u => !Has(u, "ISINACTIVE", "Yes")).ToList();
        if (units.Count == 0) return (null, "No active GST registration returned by Tally.");
        var numbers = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var missing = false;
        foreach (var unit in units)
        {
            var details = unit.Elements("GSTREGISTRATIONDETAILS.LIST")
                .Where(d => d.HasElements && string.CompareOrdinal(d.Element("FROMDATE")?.Value ?? "", DateTime.Today.ToString("yyyyMMdd")) <= 0)
                .OrderByDescending(d => d.Element("FROMDATE")?.Value).FirstOrDefault();
            if (details != null && Has(details, "ISINACTIVE", "Yes")) continue;
            var current = details ?? unit;
            if (Has(current, "REGISTRATIONTYPE", "Unregistered") || Has(unit, "GSTREGISTRATIONTYPE", "Unregistered")) continue;
            var ids = new[] { "GSTREGNUMBER", "TAXREGISTRATION", "GSTREGISTRATIONNUMBER", "GSTIN" }
                .SelectMany(k => Values(unit,k).Concat(details == null ? Enumerable.Empty<string>() : Values(details,k)))
                .Select(v => v.ToUpperInvariant()).Where(v => v.Length == 15 && GstinPattern.IsMatch(v)).ToList();
            missing |= ids.Count == 0;
            numbers.UnionWith(ids);
        }
        if (numbers.Count > 1 || (numbers.Count == 1 && missing))
            return (null, "Multiple GST registrations. No unique company GSTIN selected.");
        if (missing) return (null, "GST registration found, but Tally returned no valid GSTIN. Check GST details in Tally.");
        return (numbers.FirstOrDefault(), null);
    }
}
