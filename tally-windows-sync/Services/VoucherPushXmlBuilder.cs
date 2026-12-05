using System.Globalization;
using System.Text;
using Newtonsoft.Json.Linq;
using TallySyncApp.Models;

namespace TallySyncApp.Services;

internal class VoucherPushContext
{
    public List<Ledger> Ledgers = new();
    public DateTime LedgersAt = DateTime.MinValue;
    public Dictionary<string, string> StockUnits = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, List<GstRateSlab>> StockGstSlabs = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, string> StockParents = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, List<GstRateSlab>> GroupGstSlabs = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, string> GroupParents = new(StringComparer.OrdinalIgnoreCase);
    public DateTime UnitsAt = DateTime.MinValue;
}

internal static class VoucherPushXmlBuilder
{
    private static readonly Dictionary<string, string> GstStateCodes = new(StringComparer.Ordinal)
    {
        ["01"] = "Jammu & Kashmir",
        ["02"] = "Himachal Pradesh",
        ["03"] = "Punjab",
        ["04"] = "Chandigarh",
        ["05"] = "Uttarakhand",
        ["06"] = "Haryana",
        ["07"] = "Delhi",
        ["08"] = "Rajasthan",
        ["09"] = "Uttar Pradesh",
        ["10"] = "Bihar",
        ["11"] = "Sikkim",
        ["12"] = "Arunachal Pradesh",
        ["13"] = "Nagaland",
        ["14"] = "Manipur",
        ["15"] = "Mizoram",
        ["16"] = "Tripura",
        ["17"] = "Meghalaya",
        ["18"] = "Assam",
        ["19"] = "West Bengal",
        ["20"] = "Jharkhand",
        ["21"] = "Odisha",
        ["22"] = "Chhattisgarh",
        ["23"] = "Madhya Pradesh",
        ["24"] = "Gujarat",
        ["25"] = "Daman & Diu",
        ["26"] = "Dadra & Nagar Haveli and Daman & Diu",
        ["27"] = "Maharashtra",
        ["28"] = "Andhra Pradesh",
        ["29"] = "Karnataka",
        ["30"] = "Goa",
        ["31"] = "Lakshadweep",
        ["32"] = "Kerala",
        ["33"] = "Tamil Nadu",
        ["34"] = "Puducherry",
        ["35"] = "Andaman & Nicobar Islands",
        ["36"] = "Telangana",
        ["37"] = "Andhra Pradesh",
        ["38"] = "Ladakh",
        ["97"] = "Other Territory",
        ["99"] = "Centre Jurisdiction",
    };

    private sealed class TaxLedgerNames
    {
        public string? Cgst;
        public string? Sgst;
        public string? Igst;
        public string? Error;
    }

    private sealed class MoneyEntry
    {
        public string Ledger = "";
        public decimal Amount;
        public bool IsDebit;
    }

    public static string Fmt(decimal value) => (value == 0m ? 0m : value).ToString(CultureInfo.InvariantCulture);

    public static string? StateNameFromGstin(string? gstin)
    {
        var trimmed = gstin?.Trim();
        if (string.IsNullOrEmpty(trimmed) || trimmed.Length < 2) return null;
        return GstStateCodes.TryGetValue(trimmed.Substring(0, 2), out var state) ? state : null;
    }

    private static string? FirstNonEmpty(params string?[] values)
    {
        foreach (var value in values)
        {
            if (!string.IsNullOrWhiteSpace(value)) return value.Trim();
        }
        return null;
    }

    private static decimal RoundMoney(decimal value) => Math.Round(value, 2, MidpointRounding.AwayFromZero);

    public static string TallyLedgerName(VoucherPushContext ctx, string name)
    {
        var trimmed = name.Trim();
        return ctx.Ledgers.FirstOrDefault(l =>
                   string.Equals(l.Name?.Trim(), trimmed, StringComparison.OrdinalIgnoreCase))?.Name ?? trimmed;
    }

    public static string? FindLedger(VoucherPushContext ctx, string? preferred, string? group,
        string[]? mustContain = null, string[]? mustNotContain = null)
    {
        if (!string.IsNullOrWhiteSpace(preferred))
        {
            var exact = ctx.Ledgers.FirstOrDefault(l =>
                string.Equals(l.Name?.Trim(), preferred.Trim(), StringComparison.OrdinalIgnoreCase));
            if (exact != null) return exact.Name!;
            if (ctx.Ledgers.Count == 0) return preferred.Trim();
        }

        var candidates = ctx.Ledgers.Where(l => !string.IsNullOrWhiteSpace(l.Name)).ToList();
        if (!string.IsNullOrWhiteSpace(group))
        {
            var inGroup = candidates
                .Where(l => string.Equals(l.ParentGroup?.Trim(), group, StringComparison.OrdinalIgnoreCase))
                .ToList();
            if (inGroup.Count > 0) candidates = inGroup;
            else if (mustContain == null) return null;
        }

        if (mustContain != null)
        {
            candidates = candidates
                .Where(l => mustContain.All(k => l.Name!.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0))
                .ToList();
        }

        if (mustNotContain != null)
        {
            candidates = candidates
                .Where(l => mustNotContain.All(k => l.Name!.IndexOf(k, StringComparison.OrdinalIgnoreCase) < 0))
                .ToList();
        }

        return candidates.OrderBy(l => l.Name!.Length).FirstOrDefault()?.Name;
    }

    public static bool IsUsableUnit(string? unit)
    {
        if (string.IsNullOrWhiteSpace(unit)) return false;
        var u = unit.Trim();
        return !u.Equals("Nos", StringComparison.OrdinalIgnoreCase)
            && !u.Equals("PC", StringComparison.OrdinalIgnoreCase)
            && u.IndexOf("Not Applicable", StringComparison.OrdinalIgnoreCase) < 0
            && u.IndexOf("&#4;", StringComparison.OrdinalIgnoreCase) < 0;
    }

    public static string ResolveUnit(VoucherPushContext ctx, string itemName, string? provided)
    {
        if (IsUsableUnit(provided)) return provided!.Trim();
        return ctx.StockUnits.TryGetValue(itemName.Trim(), out var masterUnit) && IsUsableUnit(masterUnit) ? masterUnit : "";
    }

    private static string Qty(decimal qty, string unit) => string.IsNullOrEmpty(unit) ? $" {Fmt(qty)}" : $" {Fmt(qty)} {unit}";
    private static string Rate(decimal rate, string unit) => string.IsNullOrEmpty(unit) ? Fmt(rate) : $"{Fmt(rate)}/{unit}";

    public static (string? Ledger, string? Error) ResolveCashBankLedger(VoucherPushContext ctx, JObject data)
    {
        var provided = data["cash_bank_ledger"]?.ToString()?.Trim();
        if (!string.IsNullOrWhiteSpace(provided))
        {
            if (ctx.Ledgers.Count == 0) return (provided, null);
            var exact = ctx.Ledgers.FirstOrDefault(l =>
                string.Equals(l.Name?.Trim(), provided, StringComparison.OrdinalIgnoreCase))?.Name?.Trim();
            if (exact != null) return (exact, null);
            return (null, $"Tally me Cash/Bank ledger '{provided}' nahi mila.");
        }

        var fallback = FindLedger(ctx, null, "Cash-in-Hand", new[] { "Cash" })
            ?? FindLedger(ctx, null, "Bank Accounts", new[] { "Bank" });
        return fallback != null
            ? (fallback, null)
            : (null, "Tally me Cash/Bank ledger nahi mila (Cash-in-Hand / Bank Accounts). Pehle Tally me ledger banao.");
    }

    public static (string Xml, string? Error) BuildSalesVoucherXml(string companyName, JObject data, DateTime date,
        string partyName, string narration, string salesLedger, VoucherPushContext ctx, string guid) =>
        BuildInvoiceVoucherXml(companyName, "Sales", data, date, partyName, narration, salesLedger, ctx, guid,
            isPurchaseOrCreditNote: false, isInputTax: false);

    public static (string Xml, string? Error) BuildPurchaseVoucherXml(string companyName, JObject data, DateTime date,
        string partyName, string narration, string purchaseLedger, VoucherPushContext ctx, string guid) =>
        BuildInvoiceVoucherXml(companyName, "Purchase", data, date, partyName, narration, purchaseLedger, ctx, guid,
            isPurchaseOrCreditNote: true, isInputTax: true);

    public static (string Xml, string? Error) BuildCreditNoteVoucherXml(string companyName, JObject data, DateTime date,
        string partyName, string narration, string salesLedger, VoucherPushContext ctx, string guid) =>
        BuildInvoiceVoucherXml(companyName, "Credit Note", data, date, partyName, narration, salesLedger, ctx, guid,
            isPurchaseOrCreditNote: true, isInputTax: false);

    public static (string Xml, string? Error) BuildDebitNoteVoucherXml(string companyName, JObject data, DateTime date,
        string partyName, string narration, string purchaseLedger, VoucherPushContext ctx, string guid) =>
        BuildInvoiceVoucherXml(companyName, "Debit Note", data, date, partyName, narration, purchaseLedger, ctx, guid,
            isPurchaseOrCreditNote: false, isInputTax: true);

    private static (string Xml, string? Error) BuildInvoiceVoucherXml(string companyName, string voucherType,
        JObject data, DateTime date, string partyName, string narration, string accountLedger,
        VoucherPushContext ctx, string guid, bool isPurchaseOrCreditNote, bool isInputTax)
    {
        var items = VoucherInventoryPayload.Read(data);
        var totalAmount = data["total_amount"]?.Value<decimal?>() ?? 0m;
        var cgst = data["cgst_amount"]?.Value<decimal?>() ?? 0m;
        var sgst = data["sgst_amount"]?.Value<decimal?>() ?? 0m;
        var igst = data["igst_amount"]?.Value<decimal?>() ?? 0m;

        if (cgst == 0m && sgst == 0m && igst == 0m)
        {
            var totalCgst = data["totalCgst"]?.Value<decimal?>() ?? 0m;
            var totalSgst = data["totalSgst"]?.Value<decimal?>() ?? 0m;
            var totalIgst = data["totalIgst"]?.Value<decimal?>() ?? 0m;
            if (totalCgst > 0m || totalSgst > 0m || totalIgst > 0m)
            {
                cgst = totalCgst;
                sgst = totalSgst;
                igst = totalIgst;
            }
            else
            {
                var gstAmount = data["gst_amount"]?.Value<decimal?>() ?? 0m;
                if (gstAmount > 0m)
                {
                    if (string.Equals(data["tax_mode"]?.ToString()?.Trim(), "inter", StringComparison.OrdinalIgnoreCase))
                    {
                        igst = gstAmount;
                    }
                    else
                    {
                        cgst = RoundMoney(gstAmount / 2m);
                        sgst = gstAmount - cgst;
                    }
                }
            }
        }

        cgst = RoundMoney(cgst);
        sgst = RoundMoney(sgst);
        igst = RoundMoney(igst);

        var freight = RoundMoney(data["freight_amount"]?.Value<decimal?>() ?? data["freight"]?.Value<decimal?>() ?? data["freightAmount"]?.Value<decimal?>() ?? 0m);
        var packing = RoundMoney(data["packing_amount"]?.Value<decimal?>() ?? data["packing"]?.Value<decimal?>() ?? data["packingAmount"]?.Value<decimal?>() ?? 0m);
        var billDiscount = RoundMoney(Math.Abs(data["discount_amount"]?.Value<decimal?>() ?? data["discountAmount"]?.Value<decimal?>() ?? data["bill_discount"]?.Value<decimal?>() ?? 0m));
        var roundOff = RoundMoney(data["round_off"]?.Value<decimal?>() ?? data["roundUpAmount"]?.Value<decimal?>() ?? data["roundOff"]?.Value<decimal?>() ?? 0m);

        if (voucherType == "Sales" && (string.IsNullOrWhiteSpace(partyName) || partyName.Equals("Cash Customer", StringComparison.OrdinalIgnoreCase)))
        {
            partyName = "Cash";
        }

        var (gstError, useExplicitItemRates) = ValidateItemGst(ctx, items, date, cgst, sgst, igst);
        if (gstError != null) return ("", gstError);

        var tax = ResolveTaxLedgers(ctx, data, isInputTax, cgst, sgst, igst);
        if (tax.Error != null) return ("", tax.Error);

        var adjustmentError = ResolveAdjustments(ctx, data, freight, packing, billDiscount, roundOff,
            out var freightLedger, out var packingLedger, out var discountLedger, out var roundOffLedger);
        if (adjustmentError != null) return ("", adjustmentError);

        var partyLedger = ctx.Ledgers.FirstOrDefault(l =>
            string.Equals(l.Name?.Trim(), partyName.Trim(), StringComparison.OrdinalIgnoreCase));
        var country = FirstNonEmpty(data["country"]?.ToString(), "India")!;
        var ledgerState = !string.IsNullOrWhiteSpace(partyLedger?.State)
            && !string.Equals(partyLedger.State.Trim(), country, StringComparison.OrdinalIgnoreCase)
            && !string.Equals(partyLedger.State.Trim(), "India", StringComparison.OrdinalIgnoreCase)
            ? partyLedger.State
            : null;
        var partyGstin = FirstNonEmpty(
            data["party_gstin"]?.ToString(),
            data["customerGstin"]?.ToString(),
            data["gstin"]?.ToString(),
            partyLedger?.Gstin);
        var partyState = FirstNonEmpty(
            data["party_state"]?.ToString(),
            data["customerState"]?.ToString(),
            data["state"]?.ToString(),
            data["place_of_supply"]?.ToString(),
            ledgerState,
            StateNameFromGstin(partyGstin),
            "Rajasthan")!;
        var placeOfSupply = FirstNonEmpty(
            data["place_of_supply"]?.ToString(),
            data["party_state"]?.ToString(),
            data["customerState"]?.ToString(),
            data["state"]?.ToString(),
            ledgerState,
            StateNameFromGstin(partyGstin),
            partyState)!;
        var partyAddress = FirstNonEmpty(
            data["party_address"]?.ToString(),
            data["billing_address"]?.ToString(),
            data["customerAddress"]?.ToString(),
            partyLedger?.Address);
        var companyState = FirstNonEmpty(data["company_state"]?.ToString());
        var gstRegType = FirstNonEmpty(data["gst_registration_type"]?.ToString(), "Regular")!;
        var voucherNumber = data["voucher_number"]?.ToString() ?? data["invoiceNumber"]?.ToString() ?? "";
        var isInterState = igst > 0m || string.Equals(data["tax_mode"]?.ToString()?.Trim(), "inter", StringComparison.OrdinalIgnoreCase);

        var itemsXml = new StringBuilder();
        var itemsTaxableSum = 0m;
        var emittedItems = 0;

        foreach (var item in items)
        {
            var itemName = item["stock_item_name"]?.ToString() ?? item["description"]?.ToString() ?? item["item_name"]?.ToString() ?? "";
            if (string.IsNullOrWhiteSpace(itemName)) continue;

            var qty = item["quantity"]?.Value<decimal?>() ?? item["qty"]?.Value<decimal?>() ?? 0m;
            var rate = item["rate"]?.Value<decimal?>() ?? 0m;
            var gross = RoundMoney(qty * rate);
            var (itemDiscountPct, itemDiscountAmt) = ResolveItemDiscount(item, gross);
            var amount = item["amount"]?.Value<decimal?>() ?? gross;

            decimal taxable;
            if (item["taxable_amount"]?.Value<decimal?>() is decimal explicitTaxable)
            {
                taxable = RoundMoney(explicitTaxable);
            }
            else if (item["base_amount"]?.Value<decimal?>() is decimal explicitBase)
            {
                taxable = RoundMoney(explicitBase);
            }
            else if (qty > 0m && rate > 0m)
            {
                taxable = RoundMoney(Math.Max(0m, gross - itemDiscountAmt));
            }
            else
            {
                taxable = RoundMoney(amount);
            }

            if (taxable < 0m) taxable = 0m;
            if (taxable == 0m && amount > 0m && itemDiscountAmt == 0m) taxable = RoundMoney(amount);

            emittedItems++;
            itemsTaxableSum = RoundMoney(itemsTaxableSum + taxable);

            var unit = ResolveUnit(ctx, itemName, item["unit"]?.ToString());
            var hsnCode = FirstNonEmpty(
                item["hsn_code"]?.ToString(),
                item["hsn"]?.ToString(),
                item["hsnCode"]?.ToString());
            var itemGstRate = ItemGstRate(ctx, item, date, useExplicitItemRates);

            var itemDeemedPositive = isPurchaseOrCreditNote ? "Yes" : "No";
            var signedTaxable = isPurchaseOrCreditNote ? -taxable : taxable;

            itemsXml.AppendLine("            <ALLINVENTORYENTRIES.LIST>");
            itemsXml.AppendLine($"              <STOCKITEMNAME>{EscapeXml(itemName)}</STOCKITEMNAME>");
            if (!string.IsNullOrEmpty(hsnCode))
            {
                itemsXml.AppendLine($"              <GSTHSNNAME>{EscapeXml(hsnCode)}</GSTHSNNAME>");
            }
            itemsXml.AppendLine($"              <ISDEEMEDPOSITIVE>{itemDeemedPositive}</ISDEEMEDPOSITIVE>");
            itemsXml.AppendLine($"              <RATE>{Rate(rate, unit)}</RATE>");
            if (itemDiscountPct > 0m)
            {
                itemsXml.AppendLine($"              <DISCOUNT>{Fmt(itemDiscountPct)}</DISCOUNT>");
            }
            itemsXml.AppendLine($"              <AMOUNT>{Fmt(signedTaxable)}</AMOUNT>");
            itemsXml.AppendLine($"              <ACTUALQTY>{Qty(qty, unit)}</ACTUALQTY>");
            itemsXml.AppendLine($"              <BILLEDQTY>{Qty(qty, unit)}</BILLEDQTY>");
            itemsXml.AppendLine("              <BATCHALLOCATIONS.LIST>");
            itemsXml.AppendLine("                <GODOWNNAME>Main Location</GODOWNNAME>");
            itemsXml.AppendLine("                <BATCHNAME>Primary Batch</BATCHNAME>");
            itemsXml.AppendLine($"                <AMOUNT>{Fmt(signedTaxable)}</AMOUNT>");
            itemsXml.AppendLine($"                <ACTUALQTY>{Qty(qty, unit)}</ACTUALQTY>");
            itemsXml.AppendLine($"                <BILLEDQTY>{Qty(qty, unit)}</BILLEDQTY>");
            itemsXml.AppendLine("              </BATCHALLOCATIONS.LIST>");
            itemsXml.AppendLine("              <ACCOUNTINGALLOCATIONS.LIST>");
            itemsXml.AppendLine($"                <LEDGERNAME>{EscapeXml(accountLedger)}</LEDGERNAME>");
            itemsXml.AppendLine($"                <ISDEEMEDPOSITIVE>{itemDeemedPositive}</ISDEEMEDPOSITIVE>");
            itemsXml.AppendLine($"                <AMOUNT>{Fmt(signedTaxable)}</AMOUNT>");
            itemsXml.AppendLine("              </ACCOUNTINGALLOCATIONS.LIST>");
            AppendItemGstRates(itemsXml, itemGstRate, isInterState);
            itemsXml.AppendLine("            </ALLINVENTORYENTRIES.LIST>");
        }

        if (emittedItems == 0)
        {
            itemsTaxableSum = RoundMoney(totalAmount > 0m
                ? totalAmount
                : (data["subtotal"]?.Value<decimal?>() ?? data["taxable_amount"]?.Value<decimal?>() ?? 0m));
        }

        var expectedGrandTotal = RoundMoney(itemsTaxableSum + cgst + sgst + igst + freight + packing - billDiscount + roundOff);
        var rawGrandTotal = data["grand_total"]?.Value<decimal?>();
        if (rawGrandTotal.HasValue && rawGrandTotal.Value != 0m && Math.Abs(rawGrandTotal.Value - expectedGrandTotal) > 0.01m)
        {
            return ("", $"Voucher Dr/Cr balance mismatch: grand_total ₹{Fmt(rawGrandTotal.Value)} != expected ₹{Fmt(expectedGrandTotal)}.");
        }
        var grandTotal = expectedGrandTotal;

        var xml = new StringBuilder();
        AppendEnvelopeStart(xml, companyName, voucherType, "Invoice Voucher View", guid);
        xml.AppendLine($"            <DATE>{date:yyyyMMdd}</DATE>");
        xml.AppendLine($"            <VCHSTATUSDATE>{date:yyyyMMdd}</VCHSTATUSDATE>");
        xml.AppendLine($"            <GSTREGISTRATIONTYPE>{EscapeXml(gstRegType)}</GSTREGISTRATIONTYPE>");
        xml.AppendLine("            <VATDEALERTYPE>Regular</VATDEALERTYPE>");
        xml.AppendLine($"            <STATENAME>{EscapeXml(partyState)}</STATENAME>");
        xml.AppendLine($"            <COUNTRYOFRESIDENCE>{EscapeXml(country)}</COUNTRYOFRESIDENCE>");
        xml.AppendLine($"            <PLACEOFSUPPLY>{EscapeXml(placeOfSupply)}</PLACEOFSUPPLY>");
        if (!string.IsNullOrEmpty(partyGstin))
        {
            xml.AppendLine($"            <PARTYGSTIN>{EscapeXml(partyGstin)}</PARTYGSTIN>");
        }
        xml.AppendLine($"            <VOUCHERTYPENAME>{EscapeXml(voucherType)}</VOUCHERTYPENAME>");
        xml.AppendLine($"            <PARTYNAME>{EscapeXml(partyName)}</PARTYNAME>");
        xml.AppendLine($"            <PARTYLEDGERNAME>{EscapeXml(partyName)}</PARTYLEDGERNAME>");
        AppendIdentity(xml, guid, voucherType, voucherNumber);
        xml.AppendLine($"            <BASICBUYERNAME>{EscapeXml(partyName)}</BASICBUYERNAME>");
        xml.AppendLine($"            <PARTYMAILINGNAME>{EscapeXml(partyName)}</PARTYMAILINGNAME>");
        xml.AppendLine($"            <CONSIGNEEMAILINGNAME>{EscapeXml(partyName)}</CONSIGNEEMAILINGNAME>");
        xml.AppendLine($"            <CONSIGNEESTATENAME>{EscapeXml(partyState)}</CONSIGNEESTATENAME>");
        if (!string.IsNullOrEmpty(companyState))
        {
            xml.AppendLine($"            <CMPGSTSTATE>{EscapeXml(companyState)}</CMPGSTSTATE>");
        }
        xml.AppendLine($"            <CONSIGNEECOUNTRYNAME>{EscapeXml(country)}</CONSIGNEECOUNTRYNAME>");
        xml.AppendLine($"            <BASICBASEPARTYNAME>{EscapeXml(partyName)}</BASICBASEPARTYNAME>");
        AppendAddressLists(xml, partyAddress);
        if (!string.IsNullOrWhiteSpace(narration))
        {
            xml.AppendLine($"            <NARRATION>{EscapeXml(narration)}</NARRATION>");
        }
        xml.AppendLine("            <PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW>");
        xml.AppendLine("            <VCHENTRYMODE>Item Invoice</VCHENTRYMODE>");
        xml.AppendLine($"            <EFFECTIVEDATE>{date:yyyyMMdd}</EFFECTIVEDATE>");
        xml.AppendLine("            <ISINVOICE>Yes</ISINVOICE>");

        xml.Append(itemsXml);

        // Party entry
        var partySigned = isPurchaseOrCreditNote ? grandTotal : -grandTotal;
        xml.AppendLine("            <LEDGERENTRIES.LIST>");
        xml.AppendLine($"              <LEDGERNAME>{EscapeXml(partyName)}</LEDGERNAME>");
        xml.AppendLine($"              <ISDEEMEDPOSITIVE>{(partySigned < 0m ? "Yes" : "No")}</ISDEEMEDPOSITIVE>");
        xml.AppendLine("              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>");
        xml.AppendLine($"              <AMOUNT>{Fmt(partySigned)}</AMOUNT>");
        xml.AppendLine("            </LEDGERENTRIES.LIST>");

        // Itemless sales/purchase ledger entry
        if (emittedItems == 0)
        {
            var accountSigned = isPurchaseOrCreditNote ? -itemsTaxableSum : itemsTaxableSum;
            xml.AppendLine("            <LEDGERENTRIES.LIST>");
            xml.AppendLine($"              <LEDGERNAME>{EscapeXml(accountLedger)}</LEDGERNAME>");
            xml.AppendLine($"              <ISDEEMEDPOSITIVE>{(accountSigned < 0m ? "Yes" : "No")}</ISDEEMEDPOSITIVE>");
            xml.AppendLine($"              <AMOUNT>{Fmt(accountSigned)}</AMOUNT>");
            xml.AppendLine("            </LEDGERENTRIES.LIST>");
        }

        AppendTaxEntries(xml, tax, debit: isPurchaseOrCreditNote, cgst, sgst, igst);

        if (freight != 0m && freightLedger != null)
            AppendAdjustmentEntry(xml, freightLedger, isPurchaseOrCreditNote ? -freight : freight);
        if (packing != 0m && packingLedger != null)
            AppendAdjustmentEntry(xml, packingLedger, isPurchaseOrCreditNote ? -packing : packing);
        if (billDiscount != 0m && discountLedger != null)
            AppendAdjustmentEntry(xml, discountLedger, isPurchaseOrCreditNote ? billDiscount : -billDiscount);
        if (roundOff != 0m && roundOffLedger != null)
            AppendAdjustmentEntry(xml, roundOffLedger, isPurchaseOrCreditNote ? -roundOff : roundOff);

        AppendEnvelopeEnd(xml);
        return (xml.ToString(), null);
    }

    private static (decimal Percent, decimal Amount) ResolveItemDiscount(JToken item, decimal gross)
    {
        var discountType = item["discount_type"]?.ToString() ?? item["discountType"]?.ToString();
        if (string.Equals(discountType, "AMOUNT", StringComparison.OrdinalIgnoreCase))
        {
            var discAmt = Math.Abs(item["discount_amount"]?.Value<decimal?>()
                ?? item["discountAmount"]?.Value<decimal?>()
                ?? item["discount_value"]?.Value<decimal?>()
                ?? item["discountValue"]?.Value<decimal?>()
                ?? 0m);
            var discPct = gross > 0m ? RoundMoney((discAmt / gross) * 100m) : 0m;
            return (discPct, RoundMoney(discAmt));
        }

        var pct = Math.Abs(item["discount_percent"]?.Value<decimal?>()
            ?? item["discountPercent"]?.Value<decimal?>()
            ?? item["discount_value"]?.Value<decimal?>()
            ?? item["discount"]?.Value<decimal?>()
            ?? 0m);
        var amt = Math.Abs(item["discount_amount"]?.Value<decimal?>()
            ?? item["discountAmount"]?.Value<decimal?>()
            ?? 0m);

        if (amt == 0m && pct > 0m && gross > 0m)
        {
            amt = RoundMoney((gross * pct) / 100m);
        }
        else if (amt > 0m && pct == 0m && gross > 0m)
        {
            pct = RoundMoney((amt / gross) * 100m);
        }

        return (RoundMoney(pct), RoundMoney(amt));
    }

    private static string? ResolveAdjustments(VoucherPushContext ctx, JObject data,
        decimal freight, decimal packing, decimal billDiscount, decimal roundOff,
        out string? freightLedger, out string? packingLedger, out string? discountLedger, out string? roundOffLedger)
    {
        freightLedger = null;
        packingLedger = null;
        discountLedger = null;
        roundOffLedger = null;

        if (freight != 0m)
        {
            freightLedger = FindLedger(ctx, data["freight_ledger"]?.ToString(), null, new[] { "Freight" })
                ?? FindLedger(ctx, null, null, new[] { "Shipping" })
                ?? FindLedger(ctx, null, null, new[] { "Carriage" })
                ?? FindLedger(ctx, null, null, new[] { "Transport" });
            if (freightLedger == null)
                return "Tally me 'Freight' ledger nahi mila; freight ke bina voucher balance nahi hoga.";
        }

        if (packing != 0m)
        {
            packingLedger = FindLedger(ctx, data["packing_ledger"]?.ToString(), null, new[] { "Packing" })
                ?? FindLedger(ctx, null, null, new[] { "Packaging" });
            if (packingLedger == null)
                return "Tally me 'Packing' ledger nahi mila; packing ke bina voucher balance nahi hoga.";
        }

        if (billDiscount != 0m)
        {
            discountLedger = FindLedger(ctx, data["discount_ledger"]?.ToString(), null, new[] { "Discount" });
            if (discountLedger == null)
                return "Tally me 'Discount' ledger nahi mila; bill discount ke bina voucher balance nahi hoga.";
        }

        if (roundOff != 0m)
        {
            roundOffLedger = FindLedger(ctx, data["round_off_ledger"]?.ToString(), null, new[] { "Round" });
            if (roundOffLedger == null)
                return "Tally me 'Round Off' ledger nahi mila; round off ke bina voucher balance nahi hoga.";
        }

        return null;
    }

    private static void AppendAdjustmentEntry(StringBuilder xml, string ledgerName, decimal signedAmount)
    {
        xml.AppendLine("            <LEDGERENTRIES.LIST>");
        xml.AppendLine($"              <LEDGERNAME>{EscapeXml(ledgerName)}</LEDGERNAME>");
        xml.AppendLine($"              <ISDEEMEDPOSITIVE>{(signedAmount < 0m ? "Yes" : "No")}</ISDEEMEDPOSITIVE>");
        xml.AppendLine($"              <AMOUNT>{Fmt(signedAmount)}</AMOUNT>");
        xml.AppendLine("            </LEDGERENTRIES.LIST>");
    }

    private static void AppendAddressLists(StringBuilder xml, string? partyAddress)
    {
        if (string.IsNullOrWhiteSpace(partyAddress)) return;
        var lines = partyAddress
            .Split(new[] { "\r\n", "\n" }, StringSplitOptions.RemoveEmptyEntries)
            .Select(l => l.Trim())
            .Where(l => l.Length > 0)
            .ToArray();
        if (lines.Length == 0) return;

        xml.AppendLine("            <ADDRESS.LIST TYPE=\"String\">");
        foreach (var line in lines)
        {
            xml.AppendLine($"              <ADDRESS>{EscapeXml(line)}</ADDRESS>");
        }
        xml.AppendLine("            </ADDRESS.LIST>");
        xml.AppendLine("            <BASICBUYERADDRESS.LIST TYPE=\"String\">");
        foreach (var line in lines)
        {
            xml.AppendLine($"              <BASICBUYERADDRESS>{EscapeXml(line)}</BASICBUYERADDRESS>");
        }
        xml.AppendLine("            </BASICBUYERADDRESS.LIST>");
    }

    private static TaxLedgerNames ResolveTaxLedgers(VoucherPushContext ctx, JObject data, bool isInput,
        decimal cgst, decimal sgst, decimal igst)
    {
        var result = new TaxLedgerNames();

        string? Resolve(string? preferred, string duty)
        {
            return FindLedger(ctx, preferred, "Duties & Taxes", new[] { duty }, new[] { "Input", "Output" })
                   ?? FindLedger(ctx, preferred, "Duties & Taxes", new[] { duty, isInput ? "Input" : "Output" })
                   ?? FindLedger(ctx, preferred, "Duties & Taxes", new[] { duty });
        }

        if (cgst > 0m)
        {
            result.Cgst = Resolve(data["cgst_ledger"]?.ToString(), "CGST");
            if (result.Cgst == null)
            {
                ctx.LedgersAt = DateTime.MinValue;
                result.Error = "Tally me CGST ledger nahi mila (Duties & Taxes group). " +
                               "Pehle Tally me GST ledger banao, phir retry karo.";
                return result;
            }
        }

        if (sgst > 0m)
        {
            result.Sgst = Resolve(data["sgst_ledger"]?.ToString(), "SGST");
            if (result.Sgst == null)
            {
                ctx.LedgersAt = DateTime.MinValue;
                result.Error = "Tally me SGST ledger nahi mila (Duties & Taxes group). " +
                               "Pehle Tally me GST ledger banao, phir retry karo.";
                return result;
            }
        }

        if (igst > 0m)
        {
            result.Igst = Resolve(data["igst_ledger"]?.ToString(), "IGST");
            if (result.Igst == null)
            {
                ctx.LedgersAt = DateTime.MinValue;
                result.Error = "Tally me IGST ledger nahi mila (Duties & Taxes group). " +
                               "Pehle Tally me GST ledger banao, phir retry karo.";
                return result;
            }
        }

        return result;
    }

    private static decimal? SlabRate(List<GstRateSlab>? slabs, DateTime date)
    {
        var slab = slabs?.Where(s => s.From <= date).OrderByDescending(s => s.From).FirstOrDefault();
        return slab == null || slab.Inherits ? null : slab.Rate;
    }

    private static decimal? MasterGstRate(VoucherPushContext ctx, string itemName, DateTime date)
    {
        var rate = SlabRate(ctx.StockGstSlabs.GetValueOrDefault(itemName), date);
        if (rate != null) return rate;

        var group = ctx.StockParents.GetValueOrDefault(itemName);
        for (var guard = 0; group != null && guard < 20; guard++)
        {
            rate = SlabRate(ctx.GroupGstSlabs.GetValueOrDefault(group), date);
            if (rate != null) return rate;
            group = ctx.GroupParents.GetValueOrDefault(group);
        }
        return null;
    }

    private static decimal? ExplicitItemGstRate(JToken item)
    {
        foreach (var key in new[] { "gst_rate", "gstRate", "tax_rate" })
        {
            var token = item[key];
            if (token == null || token.Type == JTokenType.Null) continue;
            var str = token.ToString().Trim();
            if (string.IsNullOrEmpty(str)) continue;
            if (decimal.TryParse(str, NumberStyles.Number, CultureInfo.InvariantCulture, out var parsed))
                return parsed;
        }
        return null;
    }

    private static decimal ItemLineTaxable(JToken item)
    {
        if (item["taxable_amount"]?.Value<decimal?>() is decimal explicitTaxable) return explicitTaxable;
        if (item["base_amount"]?.Value<decimal?>() is decimal explicitBase) return explicitBase;
        var qty = item["quantity"]?.Value<decimal?>() ?? item["qty"]?.Value<decimal?>() ?? 0m;
        var rate = item["rate"]?.Value<decimal?>() ?? 0m;
        var gross = RoundMoney(qty * rate);
        var (_, discAmt) = ResolveItemDiscount(item, gross);
        if (qty > 0m && rate > 0m) return RoundMoney(Math.Max(0m, gross - discAmt));
        return item["amount"]?.Value<decimal?>() ?? 0m;
    }

    private static decimal ItemGstRate(VoucherPushContext ctx, JToken item, DateTime date, bool preferExplicit)
    {
        var explicitRate = ExplicitItemGstRate(item);
        if (preferExplicit && explicitRate.HasValue)
            return explicitRate.Value;

        var name = item["stock_item_name"]?.ToString() ?? item["item_name"]?.ToString() ?? item["description"]?.ToString() ?? "";
        if (!string.IsNullOrWhiteSpace(name))
        {
            var masterRate = MasterGstRate(ctx, name.Trim(), date);
            if (masterRate != null) return masterRate.Value;
        }

        if (explicitRate.HasValue && explicitRate.Value > 0m) return explicitRate.Value;

        var amount = item["amount"]?.Value<decimal?>() ?? 0m;
        var taxable = item["taxable_amount"]?.Value<decimal?>() ?? amount;
        return taxable > 0m && amount > taxable ? RoundMoney((amount - taxable) / taxable * 100m) : 0m;
    }

    private static (string? Error, bool UseExplicitRates) ValidateItemGst(VoucherPushContext ctx, JArray items,
        DateTime date, decimal cgst, decimal sgst, decimal igst)
    {
        if (items.Count == 0) return (null, false);

        var sent = cgst + sgst + igst;
        var allExplicit = true;
        var explicitTax = 0m;
        foreach (var item in items)
        {
            var explicitRate = ExplicitItemGstRate(item);
            if (!explicitRate.HasValue)
            {
                allExplicit = false;
                break;
            }
            if (explicitRate.Value > 0m)
            {
                explicitTax += RoundMoney(ItemLineTaxable(item) * explicitRate.Value / 100m);
            }
        }

        if (allExplicit && Math.Abs(explicitTax - sent) <= 1m)
        {
            return (null, true);
        }

        var usedMasterRate = false;
        var tax = 0m;
        foreach (var item in items)
        {
            var name = item["stock_item_name"]?.ToString() ?? item["item_name"]?.ToString() ?? item["description"]?.ToString() ?? "";
            usedMasterRate |= !string.IsNullOrWhiteSpace(name) &&
                              MasterGstRate(ctx, name.Trim(), date) != null;

            var rate = ItemGstRate(ctx, item, date, preferExplicit: false);
            if (rate <= 0m) continue;

            tax += RoundMoney(ItemLineTaxable(item) * rate / 100m);
        }

        if (!usedMasterRate) return (null, allExplicit);

        return Math.Abs(tax - sent) > 1m
            ? ($"Item master ke GST rate se tax ₹{Fmt(tax)} banta hai, voucher me ₹{Fmt(sent)} hai. " +
               "Item ka GST rate Tally me ya form ka GST% theek karo.", false)
            : (null, false);
    }

    private static void AppendItemGstRates(StringBuilder xml, decimal itemGstRate, bool interState)
    {
        if (itemGstRate <= 0m) return;

        void RateEntry(string head, decimal rate)
        {
            xml.AppendLine("              <RATEDETAILS.LIST>");
            xml.AppendLine($"                <GSTRATEDUTYHEAD>{head}</GSTRATEDUTYHEAD>");
            xml.AppendLine("                <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>");
            xml.AppendLine($"                <GSTRATE>{Fmt(rate)}</GSTRATE>");
            xml.AppendLine("              </RATEDETAILS.LIST>");
        }

        if (interState)
        {
            RateEntry("IGST", itemGstRate);
        }
        else
        {
            RateEntry("CGST", itemGstRate / 2m);
            RateEntry("SGST/UTGST", itemGstRate / 2m);
        }
    }

    private static void AppendTaxEntries(StringBuilder xml, TaxLedgerNames tax, bool debit,
        decimal cgst, decimal sgst, decimal igst)
    {
        void Entry(string name, decimal amount)
        {
            xml.AppendLine("            <LEDGERENTRIES.LIST>");
            xml.AppendLine($"              <LEDGERNAME>{EscapeXml(name)}</LEDGERNAME>");
            xml.AppendLine("              <METHODTYPE>GST</METHODTYPE>");
            xml.AppendLine($"              <ISDEEMEDPOSITIVE>{(debit ? "Yes" : "No")}</ISDEEMEDPOSITIVE>");
            xml.AppendLine($"              <AMOUNT>{(debit ? "-" : "")}{Fmt(amount)}</AMOUNT>");
            xml.AppendLine("            </LEDGERENTRIES.LIST>");
        }

        if (cgst > 0m && tax.Cgst != null) Entry(tax.Cgst, cgst);
        if (sgst > 0m && tax.Sgst != null) Entry(tax.Sgst, sgst);
        if (igst > 0m && tax.Igst != null) Entry(tax.Igst, igst);
    }

    public static (string Xml, string? Error) BuildMoneyVoucherXml(string companyName, string voucherType, JObject data,
        DateTime date, string partyName, string narration, string? cashBankLedger, VoucherPushContext ctx, string guid)
    {
        var entries = ResolveLedgerEntries(ctx, data);
        if (entries.Error != null) return ("", entries.Error);

        var amount = entries.List.Count >= 2
            ? entries.List.Where(e => e.IsDebit).Sum(e => e.Amount)
            : data["amount"]?.Value<decimal?>() ?? data["grand_total"]?.Value<decimal?>() ?? data["total_amount"]?.Value<decimal?>() ?? 0m;

        if (amount <= 0m)
            return ("", $"{voucherType} amount 0 hai. Ledger entries me debit/credit amount daalo, phir retry karo.");

        var party = partyName;
        if (entries.List.Count >= 2)
        {
            party = entries.List
                .FirstOrDefault(e => string.Equals(e.Ledger, partyName?.Trim(), StringComparison.OrdinalIgnoreCase))?.Ledger
                ?? entries.List.FirstOrDefault(e => e.IsDebit == (voucherType == "Payment"))?.Ledger
                ?? partyName ?? "";
        }

        var xml = new StringBuilder();
        AppendEnvelopeStart(xml, companyName, voucherType, "Accounting Voucher View", guid);
        xml.AppendLine($"            <DATE>{date:yyyyMMdd}</DATE>");
        xml.AppendLine($"            <VCHSTATUSDATE>{date:yyyyMMdd}</VCHSTATUSDATE>");
        xml.AppendLine($"            <VOUCHERTYPENAME>{EscapeXml(voucherType)}</VOUCHERTYPENAME>");
        xml.AppendLine($"            <PARTYLEDGERNAME>{EscapeXml(party)}</PARTYLEDGERNAME>");
        AppendIdentity(xml, guid, voucherType, data["voucher_number"]?.ToString());
        xml.AppendLine("            <PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>");
        xml.AppendLine("            <HASCASHFLOW>Yes</HASCASHFLOW>");
        xml.AppendLine("            <ISINVOICE>No</ISINVOICE>");
        xml.AppendLine($"            <EFFECTIVEDATE>{date:yyyyMMdd}</EFFECTIVEDATE>");
        if (!string.IsNullOrWhiteSpace(narration))
        {
            xml.AppendLine($"            <NARRATION>{EscapeXml(narration)}</NARRATION>");
        }

        if (entries.List.Count >= 2)
        {
            var lines = voucherType == "Receipt"
                ? entries.List.OrderByDescending(e => string.Equals(e.Ledger, party, StringComparison.OrdinalIgnoreCase)).ToList()
                : entries.List;
            foreach (var entry in lines)
            {
                xml.AppendLine("            <ALLLEDGERENTRIES.LIST>");
                xml.AppendLine($"              <LEDGERNAME>{EscapeXml(entry.Ledger)}</LEDGERNAME>");
                xml.AppendLine($"              <ISDEEMEDPOSITIVE>{(entry.IsDebit ? "Yes" : "No")}</ISDEEMEDPOSITIVE>");
                xml.AppendLine("              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>");
                xml.AppendLine($"              <AMOUNT>{(entry.IsDebit ? "-" : "")}{Fmt(entry.Amount)}</AMOUNT>");
                xml.AppendLine("            </ALLLEDGERENTRIES.LIST>");
            }
        }
        else if (string.IsNullOrWhiteSpace(cashBankLedger))
        {
            return ("", "Tally me Cash/Bank ledger nahi mila (Cash-in-Hand / Bank Accounts). Pehle Tally me ledger banao.");
        }
        else if (voucherType == "Receipt")
        {
            xml.AppendLine("            <ALLLEDGERENTRIES.LIST>");
            xml.AppendLine($"              <LEDGERNAME>{EscapeXml(party)}</LEDGERNAME>");
            xml.AppendLine("              <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>");
            xml.AppendLine("              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>");
            xml.AppendLine($"              <AMOUNT>{Fmt(amount)}</AMOUNT>");
            xml.AppendLine("            </ALLLEDGERENTRIES.LIST>");

            xml.AppendLine("            <ALLLEDGERENTRIES.LIST>");
            xml.AppendLine($"              <LEDGERNAME>{EscapeXml(cashBankLedger)}</LEDGERNAME>");
            xml.AppendLine("              <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>");
            xml.AppendLine("              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>");
            xml.AppendLine($"              <AMOUNT>-{Fmt(amount)}</AMOUNT>");
            xml.AppendLine("            </ALLLEDGERENTRIES.LIST>");
        }
        else
        {
            xml.AppendLine("            <ALLLEDGERENTRIES.LIST>");
            xml.AppendLine($"              <LEDGERNAME>{EscapeXml(party)}</LEDGERNAME>");
            xml.AppendLine("              <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>");
            xml.AppendLine("              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>");
            xml.AppendLine($"              <AMOUNT>-{Fmt(amount)}</AMOUNT>");
            xml.AppendLine("            </ALLLEDGERENTRIES.LIST>");

            xml.AppendLine("            <ALLLEDGERENTRIES.LIST>");
            xml.AppendLine($"              <LEDGERNAME>{EscapeXml(cashBankLedger)}</LEDGERNAME>");
            xml.AppendLine("              <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>");
            xml.AppendLine("              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>");
            xml.AppendLine($"              <AMOUNT>{Fmt(amount)}</AMOUNT>");
            xml.AppendLine("            </ALLLEDGERENTRIES.LIST>");
        }

        AppendEnvelopeEnd(xml);
        return (xml.ToString(), null);
    }

    private static (List<MoneyEntry> List, string? Error) ResolveLedgerEntries(VoucherPushContext ctx, JObject data)
    {
        var arr = data["ledger_entries"] as JArray ?? data["entries"] as JArray ?? new JArray();
        var list = new List<MoneyEntry>();

        foreach (var e in arr)
        {
            var name = e["ledger_name"]?.ToString()?.Trim();
            if (!string.IsNullOrWhiteSpace(name)) name = TallyLedgerName(ctx, name);
            var amount = Math.Abs(e["amount"]?.Value<decimal?>() ?? 0m);
            if (string.IsNullOrWhiteSpace(name) || amount <= 0m) continue;

            list.Add(new MoneyEntry
            {
                Ledger = name,
                Amount = amount,
                IsDebit = e["is_debit"]?.Value<bool?>() ??
                          string.Equals(e["type"]?.ToString(), "Dr", StringComparison.OrdinalIgnoreCase),
            });
        }

        if (list.Count >= 2)
        {
            var missing = list.Select(x => x.Ledger)
                .Where(n => ctx.Ledgers.Count > 0 &&
                            !ctx.Ledgers.Any(l => string.Equals(l.Name?.Trim(), n, StringComparison.OrdinalIgnoreCase)))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();

            if (missing.Count > 0)
                return (list, $"Tally me ye ledger nahi mile: {string.Join(", ", missing)}");

            var dr = list.Where(x => x.IsDebit).Sum(x => x.Amount);
            var cr = list.Where(x => !x.IsDebit).Sum(x => x.Amount);
            if (Math.Abs(dr - cr) > 0.01m)
                return (list, $"Ledger entries balance nahi hain (Dr {Fmt(dr)} vs Cr {Fmt(cr)}).");
        }

        return (list, null);
    }

    public static (string Xml, string? Error) BuildContraVoucherXml(string companyName, JObject data, DateTime date,
        string narration, string partyName, VoucherPushContext ctx, string guid)
    {
        var entries = data["ledger_entries"] as JArray ?? data["entries"] as JArray ?? new JArray();
        if (entries.Count < 2)
            return ("", "Contra ke liye do ledger entries chahiye (jisme se paisa gaya aur jisme aaya).");

        var missing = entries
            .Select(e => e["ledger_name"]?.ToString())
            .Where(n => !string.IsNullOrWhiteSpace(n))
            .Where(n => ctx.Ledgers.Count > 0 &&
                        !ctx.Ledgers.Any(l => string.Equals(l.Name?.Trim(), n!.Trim(), StringComparison.OrdinalIgnoreCase)))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (missing.Count > 0)
            return ("", $"Tally me ye ledger nahi mile: {string.Join(", ", missing)}");

        var transferMode = data["transfer_mode"]?.ToString() ?? "NEFT";
        var favouring = data["payment_favouring"]?.ToString() ?? "Self";

        var xml = new StringBuilder();
        AppendEnvelopeStart(xml, companyName, "Contra", "Accounting Voucher View", guid);
        xml.AppendLine($"            <DATE>{date:yyyyMMdd}</DATE>");
        xml.AppendLine($"            <VCHSTATUSDATE>{date:yyyyMMdd}</VCHSTATUSDATE>");
        xml.AppendLine("            <VOUCHERTYPENAME>Contra</VOUCHERTYPENAME>");
        if (!string.IsNullOrWhiteSpace(partyName))
            xml.AppendLine($"            <PARTYLEDGERNAME>{EscapeXml(partyName)}</PARTYLEDGERNAME>");
        AppendIdentity(xml, guid, "Contra", data["voucher_number"]?.ToString());
        xml.AppendLine("            <PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>");
        xml.AppendLine($"            <EFFECTIVEDATE>{date:yyyyMMdd}</EFFECTIVEDATE>");
        if (!string.IsNullOrWhiteSpace(narration))
        {
            xml.AppendLine($"            <NARRATION>{EscapeXml(narration)}</NARRATION>");
        }

        foreach (var entry in entries)
        {
            var ledgerName = TallyLedgerName(ctx, entry["ledger_name"]?.ToString() ?? "");
            var amount = Math.Abs(entry["amount"]?.Value<decimal?>() ?? 0m);
            var isDebit = entry["is_debit"]?.Value<bool?>() ??
                          string.Equals(entry["type"]?.ToString(), "Dr", StringComparison.OrdinalIgnoreCase);

            var ledger = ctx.Ledgers.FirstOrDefault(l =>
                string.Equals(l.Name?.Trim(), ledgerName.Trim(), StringComparison.OrdinalIgnoreCase));
            var isBank = string.Equals(ledger?.ParentGroup?.Trim(), "Bank Accounts", StringComparison.OrdinalIgnoreCase);

            xml.AppendLine("            <ALLLEDGERENTRIES.LIST>");
            xml.AppendLine($"              <LEDGERNAME>{EscapeXml(ledgerName)}</LEDGERNAME>");
            xml.AppendLine($"              <ISDEEMEDPOSITIVE>{(isDebit ? "Yes" : "No")}</ISDEEMEDPOSITIVE>");
            xml.AppendLine($"              <AMOUNT>{(isDebit ? "-" : "")}{Fmt(amount)}</AMOUNT>");
            if (isBank)
            {
                xml.AppendLine("              <BANKALLOCATIONS.LIST>");
                xml.AppendLine($"                <DATE>{date:yyyyMMdd}</DATE>");
                xml.AppendLine("                <TRANSACTIONTYPE>Inter Bank Transfer</TRANSACTIONTYPE>");
                xml.AppendLine($"                <PAYMENTFAVOURING>{EscapeXml(favouring)}</PAYMENTFAVOURING>");
                xml.AppendLine($"                <TRANSFERMODE>{EscapeXml(transferMode)}</TRANSFERMODE>");
                xml.AppendLine($"                <AMOUNT>{(isDebit ? "-" : "")}{Fmt(amount)}</AMOUNT>");
                xml.AppendLine("              </BANKALLOCATIONS.LIST>");
            }
            xml.AppendLine("            </ALLLEDGERENTRIES.LIST>");
        }

        AppendEnvelopeEnd(xml);
        return (xml.ToString(), null);
    }

    public static (string Xml, string? Error) BuildJournalVoucherXml(string companyName, JObject data, DateTime date,
        string narration, VoucherPushContext ctx, string guid)
    {
        var entries = data["entries"] as JArray ?? data["ledger_entries"] as JArray ?? new JArray();
        if (entries.Count < 2)
            return ("", "Journal ke liye kam se kam do ledger entries chahiye.");

        var resolved = new List<MoneyEntry>();
        foreach (var entry in entries)
        {
            var ledgerName = TallyLedgerName(ctx, entry["ledger_name"]?.ToString() ?? "");
            var amount = Math.Abs(entry["amount"]?.Value<decimal?>() ?? 0m);
            var isDebit = entry["is_debit"]?.Value<bool?>()
                ?? string.Equals(entry["type"]?.ToString(), "Dr", StringComparison.OrdinalIgnoreCase);
            if (string.IsNullOrWhiteSpace(ledgerName) || amount <= 0m)
                return ("", "Journal ke sabhi ledger entries me valid naam aur positive amount hona chahiye.");
            resolved.Add(new MoneyEntry { Ledger = ledgerName, Amount = amount, IsDebit = isDebit });
        }

        var missing = resolved
            .Select(e => e.Ledger)
            .Where(n => ctx.Ledgers.Count > 0 &&
                        !ctx.Ledgers.Any(l => string.Equals(l.Name?.Trim(), n.Trim(), StringComparison.OrdinalIgnoreCase)))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (missing.Count > 0)
            return ("", $"Tally me ye ledger nahi mile: {string.Join(", ", missing)}");

        var dr = resolved.Where(x => x.IsDebit).Sum(x => x.Amount);
        var cr = resolved.Where(x => !x.IsDebit).Sum(x => x.Amount);
        if (Math.Abs(dr - cr) > 0.01m)
            return ("", $"Journal entries balance nahi hain (Dr {Fmt(dr)} vs Cr {Fmt(cr)}).");

        var xml = new StringBuilder();
        AppendEnvelopeStart(xml, companyName, "Journal", "Accounting Voucher View", guid);
        xml.AppendLine($"            <DATE>{date:yyyyMMdd}</DATE>");
        xml.AppendLine($"            <VCHSTATUSDATE>{date:yyyyMMdd}</VCHSTATUSDATE>");
        xml.AppendLine("            <VOUCHERTYPENAME>Journal</VOUCHERTYPENAME>");
        AppendIdentity(xml, guid, "Journal", data["voucher_number"]?.ToString());
        xml.AppendLine("            <PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>");
        xml.AppendLine($"            <EFFECTIVEDATE>{date:yyyyMMdd}</EFFECTIVEDATE>");
        if (!string.IsNullOrWhiteSpace(narration))
        {
            xml.AppendLine($"            <NARRATION>{EscapeXml(narration)}</NARRATION>");
        }

        foreach (var entry in resolved)
        {
            xml.AppendLine("            <ALLLEDGERENTRIES.LIST>");
            xml.AppendLine($"              <LEDGERNAME>{EscapeXml(entry.Ledger)}</LEDGERNAME>");
            xml.AppendLine($"              <ISDEEMEDPOSITIVE>{(entry.IsDebit ? "Yes" : "No")}</ISDEEMEDPOSITIVE>");
            xml.AppendLine($"              <AMOUNT>{(entry.IsDebit ? "-" : "")}{Fmt(entry.Amount)}</AMOUNT>");
            xml.AppendLine("            </ALLLEDGERENTRIES.LIST>");
        }

        AppendEnvelopeEnd(xml);
        return (xml.ToString(), null);
    }

    public static void AppendEnvelopeStart(StringBuilder xml, string companyName, string voucherType, string? objView, string guid)
    {
        xml.AppendLine("<?xml version=\"1.0\" encoding=\"utf-8\"?>");
        xml.AppendLine("<ENVELOPE>");
        xml.AppendLine("  <HEADER>");
        xml.AppendLine("    <TALLYREQUEST>Import Data</TALLYREQUEST>");
        xml.AppendLine("  </HEADER>");
        xml.AppendLine("  <BODY>");
        xml.AppendLine("    <IMPORTDATA>");
        xml.AppendLine("      <REQUESTDESC>");
        xml.AppendLine("        <REPORTNAME>Vouchers</REPORTNAME>");
        xml.AppendLine("        <STATICVARIABLES>");
        xml.AppendLine($"          <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>");
        xml.AppendLine("        </STATICVARIABLES>");
        xml.AppendLine("      </REQUESTDESC>");
        xml.AppendLine("      <REQUESTDATA>");
        xml.AppendLine("        <TALLYMESSAGE xmlns:UDF=\"TallyUDF\">");
        var view = string.IsNullOrEmpty(objView) ? "" : $" OBJVIEW=\"{objView}\"";
        xml.AppendLine($"          <VOUCHER VCHTYPE=\"{EscapeXml(voucherType)}\" ACTION=\"Create\" REMOTEID=\"{EscapeXml(guid)}\"{view}>");
    }

    public static void AppendEnvelopeEnd(StringBuilder xml)
    {
        xml.AppendLine("          </VOUCHER>");
        xml.AppendLine("        </TALLYMESSAGE>");
        xml.AppendLine("      </REQUESTDATA>");
        xml.AppendLine("    </IMPORTDATA>");
        xml.AppendLine("  </BODY>");
        xml.AppendLine("</ENVELOPE>");
    }

    public static void AppendIdentity(StringBuilder xml, string guid, string voucherType, string? voucherNumber)
    {
        if (!string.IsNullOrWhiteSpace(voucherNumber) && voucherNumber.Trim().All(char.IsDigit))
        {
            xml.AppendLine($"            <VOUCHERNUMBER>{EscapeXml(voucherNumber.Trim())}</VOUCHERNUMBER>");
        }
        xml.AppendLine("            <NUMBERINGSTYLE>Auto Retain</NUMBERINGSTYLE>");
        xml.AppendLine($"            <GUID>{guid}</GUID>");
        xml.AppendLine($"            <VCHSTATUSVOUCHERTYPE>{EscapeXml(voucherType)}</VCHSTATUSVOUCHERTYPE>");
    }

    public static string EscapeXml(string value)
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
