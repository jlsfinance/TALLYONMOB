using System.Globalization;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using TallySyncApp.Models;

namespace TallySyncApp.Services;

internal static class VoucherInvoiceXml
{
    internal const string PartyFetch = "PARTYGSTIN, STATENAME, PLACEOFSUPPLY, PARTYPINCODE, ADDRESS.LIST";

    internal static VoucherInvoiceBankDetails? ReadCompanyBank(XDocument? response)
    {
        var candidates = response?.Descendants("COLLECTION").Elements("LEDGER")
            .Where(ledger => string.Equals(Value(ledger, "PARENT"), "Bank Accounts", StringComparison.OrdinalIgnoreCase))
            .Select(ledger =>
        {
            var bank = ledger.Element("BANKDETAILS.LIST");
            string? Read(params string[] names) => Value(ledger, names) ?? (bank == null ? null : Value(bank, names));
            return new VoucherInvoiceBankDetails(Read("BANKNAME") ?? Value(ledger, "NAME") ?? (string?)ledger.Attribute("NAME"),
                Read("BANKACNO", "BANKACCOUNTNUMBER", "ACCOUNTNUMBER"), Read("IFSCODE", "IFSC"),
                Read("BANKBRANCH", "BANKBRANCHNAME", "BRANCHNAME"));
        }).Where(bank => !string.IsNullOrWhiteSpace(bank.Account) && !string.IsNullOrWhiteSpace(bank.Ifsc))
            .Distinct().Take(2).ToList();
        // A customer PDF must never pick one of several possible payment accounts arbitrarily.
        return candidates?.Count == 1 ? candidates[0] : null;
    }

    internal static void ReadParty(XElement voucher, VoucherInvoiceDetails details)
    {
        details.PartyGstin = Value(voucher, "PARTYGSTIN");
        details.PartyState = Value(voucher, "STATENAME");
        details.PlaceOfSupply = Value(voucher, "PLACEOFSUPPLY");
        var address = voucher.Elements("ADDRESS.LIST").Elements("ADDRESS")
            .Select(line => line.Value.Trim()).Where(line => line.Length > 0).ToList();
        var pin = Value(voucher, "PARTYPINCODE");
        if (address.Count > 0 && pin != null && !address.Any(line => line.Contains(pin))) address.Add(pin);
        if (address.Count > 0) details.PartyAddress = string.Join(", ", address);
    }

    internal static Dictionary<string, string> CloudPartyDetails(VoucherInvoiceDetails details)
    {
        var snapshot = new Dictionary<string, string>();
        if (details.PartyAddress is string address) snapshot["party_address"] = address;
        if (details.PartyGstin is string gstin) snapshot["party_gstin"] = gstin;
        if (details.PartyState is string state) snapshot["party_state"] = state;
        if (details.PlaceOfSupply is string place) snapshot["place_of_supply"] = place;
        return snapshot;
    }

    internal static void ReadItem(XElement node, VoucherInventoryEntry item, Dictionary<string, string>? hsnCache)
    {
        var billed = Value(node, "BILLEDQTY");
        var actual = Value(node, "ACTUALQTY");
        item.BilledQuantity = ReadQuantity(billed);
        item.ActualQuantity = ReadQuantity(actual);
        item.BilledUnit = QuantityUnit(billed);
        item.Unit = Value(node, "UNIT", "DSPVCHUNIT") ?? QuantityUnit(actual) ?? item.BilledUnit ?? item.Unit;
        var rate = Value(node, "RATE", "DSPVCHRATE");
        var separator = rate?.IndexOf('/') ?? -1;
        if (separator >= 0) item.RateUnit = rate![(separator + 1)..].Trim();
        item.DiscountPercent = Math.Abs(Number(Value(node, "DISCOUNT", "DSPVCHDISCOUNT")) ?? item.DiscountPercent);
        var hsn = Value(node, "GSTHSNNAME", "HSNCODE", "HSN") ?? item.HsnCode;
        if (!IsHsn(hsn) && hsnCache != null && hsnCache.TryGetValue(item.StockItemName, out var fromMaster)) hsn = fromMaster;
        item.HsnCode = IsHsn(hsn) ? hsn : null;
        item.Taxability = Value(node, "GSTOVRDNTAXABILITY", "TAXABILITY") ?? item.Taxability;
        item.InvoiceTaxRate = ReadGstRate(node, item.Taxability);
        if (string.Equals(Value(node, "ISGSTASSESSABLEVALUEOVERRIDDEN"), "Yes", StringComparison.OrdinalIgnoreCase)
            && Number(Value(node, "GSTOVRDNASSESSABLEVALUE")) is decimal taxable)
            item.InvoiceTaxableValue = Math.Abs(taxable);
    }

    internal static void ReadItemLedgers(XElement item, VoucherInvoiceDetails details)
    {
        foreach (var allocation in item.Elements("ACCOUNTINGALLOCATIONS.LIST"))
        {
            var name = Value(allocation, "LEDGERNAME");
            if (name != null) details.ItemLedgerNames.Add(name);
        }
    }

    internal static bool IsHsn(string? value) => value != null && Regex.IsMatch(value, @"\A[0-9]{4,8}\z");

    private static string? Value(XElement element, params string[] names)
    {
        foreach (var name in names)
        {
            var value = element.Element(name)?.Value.Trim();
            if (!string.IsNullOrEmpty(value)) return value;
        }
        return null;
    }

    private static decimal? Number(string? value) => decimal.TryParse(value?.Replace("%", "").Trim(),
        NumberStyles.Number, CultureInfo.InvariantCulture, out var number) ? number : null;

    private static Match QuantityParts(string? value) => Regex.Match(value ?? "", @"\A\s*(?<number>[+-]?[\d,]*\.?\d+)\s*(?<unit>.*)\z");

    private static decimal? ReadQuantity(string? value) => Number(QuantityParts(value).Groups["number"].Value);

    private static string? QuantityUnit(string? value)
    {
        var unit = QuantityParts(value).Groups["unit"].Value.Trim();
        return unit.Length > 0 ? unit : null;
    }

    private static decimal? ReadGstRate(XElement node, string? taxability)
    {
        if (taxability?.ToUpperInvariant() is "NIL RATED" or "EXEMPT" or "NON GST" or "NON-GST") return 0;
        var rates = node.Descendants("RATEDETAILS.LIST")
            .Select(rate => (Duty: Value(rate, "GSTRATEDUTYHEAD")?.ToUpperInvariant(),
                Rate: Number(Value(rate, "GSTRATE", "RATEOFTAXCALCULATION")))).ToList();
        var integrated = rates.FirstOrDefault(r => r.Duty is "IGST" or "INTEGRATED TAX" && r.Rate > 0).Rate;
        var central = rates.FirstOrDefault(r => r.Duty is "CGST" or "CENTRAL TAX" && r.Rate.HasValue).Rate;
        var state = rates.FirstOrDefault(r => r.Duty is "SGST" or "UTGST" or "STATE TAX" or "UT TAX" && r.Rate.HasValue).Rate;
        return integrated ?? (central.HasValue && state.HasValue ? central + state : null) ?? Number(Value(node, "GSTRATE"));
    }
}
