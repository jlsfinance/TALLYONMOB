using System.Text.RegularExpressions;
using System.Xml.Linq;
using TallySyncApp.Models;

namespace TallySyncApp.Services;

/// <summary>
/// Helpers for validating, addressing, and building safe TallyPrime XML to update an
/// existing ledger's phone number without altering balances, GSTIN, or address fields.
/// </summary>
public static class LedgerPhoneEditXml
{
    public const string TransactionType = "LEDGER_PHONE_UPDATE";

    private static readonly Regex StripFormattingRegex = new(@"[().\s-]", RegexOptions.Compiled);
    private static readonly Regex ValidPhoneRegex = new(@"^\+?[0-9]{7,15}$", RegexOptions.Compiled);
    private static readonly Regex CollapseSpacesRegex = new(@"\s+", RegexOptions.Compiled);

    public static bool IsLedgerPhoneUpdate(string? transactionType) =>
        string.Equals(transactionType?.Trim(), TransactionType, StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// Validates and normalizes a ledger phone input (7-15 digits, optional leading '+').
    /// Returns the trimmed display phone (with collapsed internal spaces) or null if invalid.
    /// </summary>
    public static string? NormalizePhone(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var display = CollapseSpacesRegex.Replace(raw.Trim(), " ");
        var dialable = StripFormattingRegex.Replace(display, "");
        return ValidPhoneRegex.IsMatch(dialable) ? display : null;
    }

    /// <summary>
    /// Resolves an existing ledger from Tally's synced masters so ACTION="Alter" always targets
    /// the real Tally ledger name and never silently creates a duplicate.
    /// </summary>
    public static Ledger? ResolveTargetLedger(
        IEnumerable<Ledger>? ledgers,
        string? ledgerGuid,
        string? masterId,
        string? ledgerName)
    {
        if (ledgers == null) return null;
        var list = ledgers as IList<Ledger> ?? ledgers.ToList();

        if (!string.IsNullOrWhiteSpace(masterId))
        {
            var trimmedMasterId = masterId.Trim();
            var byMasterId = list.FirstOrDefault(l =>
                !string.IsNullOrWhiteSpace(l.MasterId) &&
                string.Equals(l.MasterId.Trim(), trimmedMasterId, StringComparison.OrdinalIgnoreCase));
            if (byMasterId != null) return byMasterId;
        }

        if (!string.IsNullOrWhiteSpace(ledgerGuid))
        {
            var trimmedGuid = ledgerGuid.Trim();
            var byGuid = list.FirstOrDefault(l =>
                !string.IsNullOrWhiteSpace(l.Id) &&
                string.Equals(l.Id.Trim(), trimmedGuid, StringComparison.OrdinalIgnoreCase));
            if (byGuid != null) return byGuid;
        }

        if (!string.IsNullOrWhiteSpace(ledgerName))
        {
            var trimmedName = ledgerName.Trim();
            var byName = list.FirstOrDefault(l =>
                !string.IsNullOrWhiteSpace(l.Name) &&
                string.Equals(l.Name.Trim(), trimmedName, StringComparison.OrdinalIgnoreCase));
            if (byName != null) return byName;
        }

        return null;
    }

    /// <summary>
    /// Builds minimal TallyPrime All Masters XML to alter an existing ledger's phone fields only.
    /// Preserves CR/LF in Tally ledger names via numeric XML character references.
    /// </summary>
    public static string BuildAlterPhoneXml(string companyName, string exactTallyLedgerName, string phone)
    {
        if (string.IsNullOrWhiteSpace(companyName))
            throw new ArgumentException("Company name is required.", nameof(companyName));
        if (string.IsNullOrWhiteSpace(exactTallyLedgerName))
            throw new ArgumentException("Exact Tally ledger name is required.", nameof(exactTallyLedgerName));

        var normalizedPhone = NormalizePhone(phone)
            ?? throw new ArgumentException("Invalid phone number.", nameof(phone));

        var escapedCompany = EscapeXml(companyName.Trim());
        var escapedLedgerName = EscapeXml(exactTallyLedgerName);
        var escapedPhone = EscapeXml(normalizedPhone);

        return $@"<?xml version=""1.0"" encoding=""utf-8""?>
<ENVELOPE>
  <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>All Masters</REPORTNAME>
        <STATICVARIABLES><SVCURRENTCOMPANY>{escapedCompany}</SVCURRENTCOMPANY></STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        <TALLYMESSAGE xmlns:UDF=""TallyUDF"">
          <LEDGER NAME=""{escapedLedgerName}"" ACTION=""Alter"">
            <NAME>{escapedLedgerName}</NAME>
            <LEDGERMOBILE>{escapedPhone}</LEDGERMOBILE>
            <LEDGERPHONE>{escapedPhone}</LEDGERPHONE>
          </LEDGER>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>";
    }

    public static bool IsLedgerAlterRequest(string? xmlRequest)
    {
        if (string.IsNullOrWhiteSpace(xmlRequest)) return false;
        try
        {
            var doc = XDocument.Parse(TallyFastExtractor.SanitizeXml(xmlRequest));
            return doc.Descendants("LEDGER").Any(l => l.Attributes().Any(a =>
                a.Name.LocalName.Equals("ACTION", StringComparison.OrdinalIgnoreCase) &&
                string.Equals(a.Value.Trim(), "Alter", StringComparison.OrdinalIgnoreCase)));
        }
        catch
        {
            return false;
        }
    }

    public static bool IsConfirmedAlter(XDocument? response) =>
        response != null && VoucherEditXml.IsConfirmedAlter(response);

    private static string EscapeXml(string value)
    {
        if (string.IsNullOrEmpty(value)) return "";
        return value
            .Replace("&", "&amp;")
            .Replace("<", "&lt;")
            .Replace(">", "&gt;")
            .Replace("\"", "&quot;")
            .Replace("'", "&apos;")
            .Replace("\r", "&#13;")
            .Replace("\n", "&#10;");
    }
}
