using System.Globalization;
using System.Text;
using Newtonsoft.Json.Linq;
using TallySyncApp.Models;

namespace TallySyncApp.Services;

internal class VoucherPushContext
{
    public List<Ledger> Ledgers = new();
    public DateTime LedgersAt = DateTime.MinValue;
    public HashSet<string> EditableMrpItems = new(StringComparer.OrdinalIgnoreCase);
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
        public string? Cess;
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

    // A selected posting account must never be substituted with a group default.
    public static string? SelectedSalesLedger(VoucherPushContext ctx, string? name)
    {
        if (string.IsNullOrWhiteSpace(name)) return null;
        return ctx.Ledgers.FirstOrDefault(l =>
            string.Equals(l.Name?.Trim(), name.Trim(), StringComparison.OrdinalIgnoreCase))?.Name;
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
        // Explicit posting choices must survive stale master caches. Only
        // unspecified accounts may use the connector's automatic lookup.
        if (voucherType is "Purchase" or "Credit Note" or "Debit Note")
        {
            var chosen = data.Value<string>(voucherType == "Credit Note" ? "sales_ledger" : "purchase_ledger");
            if (!string.IsNullOrWhiteSpace(chosen) &&
                !string.Equals(chosen.Trim(), accountLedger.Trim(), StringComparison.OrdinalIgnoreCase))
                return ("", $"Selected account '{chosen}' unavailable. Refresh ledgers before retrying.");
        }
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
        var cess = RoundMoney(data.Value<decimal?>("cess_amount") ??
            items.Sum(item => item.Value<decimal?>("cess_amount") ?? 0m));
        if (cess < 0m) return ("", "Cess amount cannot be negative.");

        var freight = RoundMoney(data["freight_amount"]?.Value<decimal?>() ?? data["freight"]?.Value<decimal?>() ?? data["freightAmount"]?.Value<decimal?>() ?? 0m);
        var packing = RoundMoney(data["packing_amount"]?.Value<decimal?>() ?? data["packing"]?.Value<decimal?>() ?? data["packingAmount"]?.Value<decimal?>() ?? 0m);
        var billDiscount = RoundMoney(Math.Abs(data["discount_amount"]?.Value<decimal?>() ?? data["discountAmount"]?.Value<decimal?>() ?? data["bill_discount"]?.Value<decimal?>() ?? 0m));
        var roundOff = RoundMoney(data["round_off"]?.Value<decimal?>() ?? data["roundUpAmount"]?.Value<decimal?>() ?? data["roundOff"]?.Value<decimal?>() ?? 0m);

        if (voucherType == "Sales" && (string.IsNullOrWhiteSpace(partyName) || partyName.Equals("Cash Customer", StringComparison.OrdinalIgnoreCase)))
        {
            partyName = "Cash";
        }

        var additional = new List<(string Name, decimal Amount)>();
        decimal extraHalf = 0, extraInter = 0;
        if (data["additional_ledgers"] is JArray rows)
        {
            foreach (var row in rows)
            {
                var requested = row.Value<string>("ledger_name")?.Trim();
                var matches = ctx.Ledgers.Where(l => string.Equals(l.Name?.Trim(), requested, StringComparison.OrdinalIgnoreCase)).ToArray();
                if (string.IsNullOrWhiteSpace(requested) || matches.Length != 1 ||
                    string.Equals(requested, partyName.Trim(), StringComparison.OrdinalIgnoreCase))
                    return ("", $"Check additional ledger '{requested}' in this company.");
                var signed = RoundMoney(row.Value<decimal?>("amount") ?? 0m);
                var rate = row.Value<decimal?>("gst_rate") ?? 0m;
                if (signed == 0 || rate < 0 || rate > 100)
                    return ("", $"Check amount and GST for '{requested}'.");
                additional.Add((matches[0].Name.Trim(), signed));
                if (data.Value<string>("tax_mode") == "inter" || igst > 0)
                    extraInter += RoundMoney(signed * rate / 100m);
                else extraHalf += RoundMoney(signed * rate / 200m);
            }
        }
        var (gstError, useExplicitItemRates) = ValidateItemGst(ctx, items, date, cgst-extraHalf, sgst-extraHalf, igst-extraInter,
            data.Value<decimal?>("charge_gst_rate"), freight + packing);
        if (gstError != null) return ("", gstError);

        var tax = ResolveTaxLedgers(ctx, data, isInputTax, cgst, sgst, igst, cess);
        if (tax.Error != null) return ("", tax.Error);

        var adjustmentError = ResolveAdjustments(ctx, data, freight, packing, billDiscount, roundOff,
            out var freightLedger, out var packingLedger, out var discountLedger, out var roundOffLedger);
        if (adjustmentError != null) return ("", adjustmentError);
        foreach (var (key, value, resolved) in new[] {
            ("freight_ledger", freight, freightLedger), ("packing_ledger", packing, packingLedger)
        })
        {
            var chosen = data.Value<string>(key);
            if (value != 0m && !string.IsNullOrWhiteSpace(chosen) &&
                !string.Equals(chosen.Trim(), resolved?.Trim(), StringComparison.OrdinalIgnoreCase))
                return ("", $"Selected charge ledger '{chosen}' unavailable. Refresh ledgers before retrying.");
        }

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
        var partyPincode = FirstNonEmpty(
            data["party_pincode"]?.ToString(),
            partyLedger?.PartyDetails?.GetValueOrDefault("pincode")?.ToString());
        var partyMailingName = FirstNonEmpty(
            data["party_mailing_name"]?.ToString(),
            partyName)!;
        var consigneeName = FirstNonEmpty(data["consignee_name"]?.ToString(), partyName)!;
        var consigneeGstin = FirstNonEmpty(data["consignee_gstin"]?.ToString());
        var consigneeState = FirstNonEmpty(data["consignee_state"]?.ToString(), partyState)!;
        var consigneePincode = FirstNonEmpty(data["consignee_pincode"]?.ToString());
        var consigneeCountry = FirstNonEmpty(data["consignee_country"]?.ToString(), country)!;
        var consigneeAddress = data.ContainsKey("consignee_address")
            ? data["consignee_address"]?.ToString()
            : null;
        var hasExplicitConsigneeAddress = data.ContainsKey("consignee_address");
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
            var actualQty = item["actual_quantity"]?.Value<decimal?>() ?? qty;
            var billedQty = item["billed_quantity"]?.Value<decimal?>() ?? qty;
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
            var godownName = FirstNonEmpty(item["godown_name"]?.ToString(), "Main Location")!;
            var batchName = FirstNonEmpty(item["batch_name"]?.ToString(), "Primary Batch")!;
            var mfgDate = TallyDate(item["mfg_date"]?.ToString());
            var expiryRaw = FirstNonEmpty(item["expiry_date"]?.ToString());
            var expiryDate = TallyDate(expiryRaw) ?? expiryRaw;
            var trackingNumber = FirstNonEmpty(item["tracking_number"]?.ToString());
            var orderNumber = FirstNonEmpty(item["order_number"]?.ToString());
            var itemDesc = item["item_description"]?.ToString();
            var itemCostCentre = FirstNonEmpty(item["cost_centre"]?.ToString());
            var itemCostCategory = FirstNonEmpty(item["cost_category"]?.ToString(), "Primary Cost Category")!;

            itemsXml.AppendLine("            <ALLINVENTORYENTRIES.LIST>");
            itemsXml.AppendLine($"              <STOCKITEMNAME>{EscapeXml(itemName)}</STOCKITEMNAME>");
            if (!string.IsNullOrEmpty(hsnCode))
            {
                itemsXml.AppendLine($"              <GSTHSNNAME>{EscapeXml(hsnCode)}</GSTHSNNAME>");
            }
            if (!string.IsNullOrWhiteSpace(itemDesc))
            {
                var descLines = itemDesc.Split(new[] { "\r\n", "\n" }, StringSplitOptions.RemoveEmptyEntries)
                    .Select(l => l.Trim()).Where(l => l.Length > 0).ToArray();
                if (descLines.Length > 0)
                {
                    itemsXml.AppendLine("              <BASICUSERDESCRIPTION.LIST TYPE=\"String\">");
                    foreach (var line in descLines)
                        itemsXml.AppendLine($"                <BASICUSERDESCRIPTION>{EscapeXml(line)}</BASICUSERDESCRIPTION>");
                    itemsXml.AppendLine("              </BASICUSERDESCRIPTION.LIST>");
                }
            }
            itemsXml.AppendLine($"              <ISDEEMEDPOSITIVE>{itemDeemedPositive}</ISDEEMEDPOSITIVE>");
            itemsXml.AppendLine($"              <RATE>{Rate(rate, unit)}</RATE>");
            // Snapshot a supplied MRP on editable lines even when it came from the item picker.
            var mrpEdited = item["mrp_modified"]?.Value<bool?>() == true;
            var canSetMrp = ctx.EditableMrpItems.Contains(itemName.Trim());
            if (mrpEdited || (canSetMrp && item["mrp_rate"]?.Value<decimal?>() > 0m))
            {
                if (!canSetMrp)
                    return ("", $"MRP modification is not enabled in Tally for {itemName}.");
                var mrp = item["mrp_rate"]?.Value<decimal?>() ?? 0m;
                if (mrp <= 0m) return ("", $"Check MRP for {itemName}.");
                itemsXml.AppendLine($"              <MRPRATE>{Rate(mrp, unit)}</MRPRATE>");
            }
            if (itemDiscountPct > 0m)
            {
                itemsXml.AppendLine($"              <DISCOUNT>{Fmt(itemDiscountPct)}</DISCOUNT>");
            }
            itemsXml.AppendLine($"              <AMOUNT>{Fmt(signedTaxable)}</AMOUNT>");
            itemsXml.AppendLine($"              <ACTUALQTY>{Qty(actualQty, unit)}</ACTUALQTY>");
            itemsXml.AppendLine($"              <BILLEDQTY>{Qty(billedQty, unit)}</BILLEDQTY>");
            itemsXml.AppendLine("              <BATCHALLOCATIONS.LIST>");
            itemsXml.AppendLine($"                <GODOWNNAME>{EscapeXml(godownName)}</GODOWNNAME>");
            itemsXml.AppendLine($"                <BATCHNAME>{EscapeXml(batchName)}</BATCHNAME>");
            if (!string.IsNullOrEmpty(mfgDate))
                itemsXml.AppendLine($"                <MFDON>{EscapeXml(mfgDate)}</MFDON>");
            if (!string.IsNullOrEmpty(expiryDate))
                itemsXml.AppendLine($"                <EXPIRYPERIOD>{EscapeXml(expiryDate)}</EXPIRYPERIOD>");
            if (!string.IsNullOrEmpty(trackingNumber))
                itemsXml.AppendLine($"                <TRACKINGNUMBER>{EscapeXml(trackingNumber)}</TRACKINGNUMBER>");
            if (!string.IsNullOrEmpty(orderNumber))
                itemsXml.AppendLine($"                <ORDERNO>{EscapeXml(orderNumber)}</ORDERNO>");
            itemsXml.AppendLine($"                <AMOUNT>{Fmt(signedTaxable)}</AMOUNT>");
            itemsXml.AppendLine($"                <ACTUALQTY>{Qty(actualQty, unit)}</ACTUALQTY>");
            itemsXml.AppendLine($"                <BILLEDQTY>{Qty(billedQty, unit)}</BILLEDQTY>");
            itemsXml.AppendLine("              </BATCHALLOCATIONS.LIST>");
            if (!string.IsNullOrEmpty(itemCostCentre))
            {
                var ccNames = itemCostCentre.Split(',').Select(c => c.Trim()).Where(c => c.Length > 0).ToArray();
                if (ccNames.Length > 0)
                {
                    itemsXml.AppendLine("              <CATEGORYALLOCATIONS.LIST>");
                    itemsXml.AppendLine($"                <CATEGORY>{EscapeXml(itemCostCategory)}</CATEGORY>");
                    foreach (var ccName in ccNames)
                    {
                        itemsXml.AppendLine("                <COSTCENTREALLOCATIONS.LIST>");
                        itemsXml.AppendLine($"                  <NAME>{EscapeXml(ccName)}</NAME>");
                        if (ccNames.Length == 1)
                            itemsXml.AppendLine($"                  <AMOUNT>{Fmt(signedTaxable)}</AMOUNT>");
                        itemsXml.AppendLine("                </COSTCENTREALLOCATIONS.LIST>");
                    }
                    itemsXml.AppendLine("              </CATEGORYALLOCATIONS.LIST>");
                }
            }
            itemsXml.AppendLine("              <ACCOUNTINGALLOCATIONS.LIST>");
            itemsXml.AppendLine($"                <LEDGERNAME>{EscapeXml(accountLedger)}</LEDGERNAME>");
            itemsXml.AppendLine($"                <ISDEEMEDPOSITIVE>{itemDeemedPositive}</ISDEEMEDPOSITIVE>");
            itemsXml.AppendLine($"                <AMOUNT>{Fmt(signedTaxable)}</AMOUNT>");
            itemsXml.AppendLine("              </ACCOUNTINGALLOCATIONS.LIST>");
            AppendItemGstRates(itemsXml, itemGstRate, isInterState, item.Value<decimal?>("cess_rate") ?? 0m);
            itemsXml.AppendLine("            </ALLINVENTORYENTRIES.LIST>");
        }

        if (emittedItems == 0)
        {
            itemsTaxableSum = RoundMoney(totalAmount > 0m
                ? totalAmount
                : (data["subtotal"]?.Value<decimal?>() ?? data["taxable_amount"]?.Value<decimal?>() ?? 0m));
        }

        var expectedGrandTotal = RoundMoney(itemsTaxableSum + cgst + sgst + igst + cess + freight + packing + additional.Sum(x => x.Amount) - billDiscount + roundOff);
        var rawGrandTotal = data["grand_total"]?.Value<decimal?>();
        if (rawGrandTotal.HasValue && rawGrandTotal.Value != 0m && Math.Abs(rawGrandTotal.Value - expectedGrandTotal) > 0.01m)
        {
            return ("", $"Voucher Dr/Cr balance mismatch: grand_total ₹{Fmt(rawGrandTotal.Value)} != expected ₹{Fmt(expectedGrandTotal)}.");
        }
        var grandTotal = expectedGrandTotal;

        var effectiveDate = TallyDate(data["effective_date"]?.ToString()) ?? date.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var xml = new StringBuilder();
        // Keep Sales accounting semantics, but select the company's actual Tally type.
        var useSeries = voucherType == "Sales" && data.Value<string>("syncora_series") == "1";
        if (useSeries)
        {
            voucherType = data.Value<string>("voucher_type_name")?.Trim() ?? "";
            if (string.IsNullOrEmpty(voucherType)) return ("", "Choose an invoice type.");
            if (data.Value<bool?>("tally_auto_number") == true) voucherNumber = "";
        }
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
        if (!string.IsNullOrEmpty(partyPincode))
        {
            xml.AppendLine($"            <PARTYPINCODE>{EscapeXml(partyPincode)}</PARTYPINCODE>");
        }
        xml.AppendLine($"            <VOUCHERTYPENAME>{EscapeXml(voucherType)}</VOUCHERTYPENAME>");
        xml.AppendLine($"            <PARTYNAME>{EscapeXml(partyName)}</PARTYNAME>");
        xml.AppendLine($"            <PARTYLEDGERNAME>{EscapeXml(partyName)}</PARTYLEDGERNAME>");
        var manualNumber = data.Value<bool?>("manual_voucher_number") == true
            && data.Value<bool?>("tally_auto_number") != true && !voucherNumber.StartsWith("MOBILE-", StringComparison.OrdinalIgnoreCase);
        AppendIdentity(xml, guid, voucherType, voucherNumber, useSeries || manualNumber);
        xml.AppendLine($"            <BASICBUYERNAME>{EscapeXml(partyName)}</BASICBUYERNAME>");
        xml.AppendLine($"            <PARTYMAILINGNAME>{EscapeXml(partyMailingName)}</PARTYMAILINGNAME>");
        xml.AppendLine($"            <CONSIGNEEMAILINGNAME>{EscapeXml(consigneeName)}</CONSIGNEEMAILINGNAME>");
        if (!string.IsNullOrEmpty(consigneeGstin))
        {
            xml.AppendLine($"            <CONSIGNEEGSTIN>{EscapeXml(consigneeGstin)}</CONSIGNEEGSTIN>");
        }
        xml.AppendLine($"            <CONSIGNEESTATENAME>{EscapeXml(consigneeState)}</CONSIGNEESTATENAME>");
        if (!string.IsNullOrEmpty(consigneePincode))
        {
            xml.AppendLine($"            <CONSIGNEEPINCODE>{EscapeXml(consigneePincode)}</CONSIGNEEPINCODE>");
        }
        if (!string.IsNullOrEmpty(companyState))
        {
            xml.AppendLine($"            <CMPGSTSTATE>{EscapeXml(companyState)}</CMPGSTSTATE>");
        }
        xml.AppendLine($"            <CONSIGNEECOUNTRYNAME>{EscapeXml(consigneeCountry)}</CONSIGNEECOUNTRYNAME>");
        xml.AppendLine($"            <BASICBASEPARTYNAME>{EscapeXml(partyName)}</BASICBASEPARTYNAME>");
        AppendAddressLists(xml, partyAddress, hasExplicitConsigneeAddress ? consigneeAddress : partyAddress);
        AppendExtendedVoucherFields(xml, data, includeInvoiceFields: true);
        if (!string.IsNullOrWhiteSpace(narration))
        {
            xml.AppendLine($"            <NARRATION>{EscapeXml(narration)}</NARRATION>");
        }
        xml.AppendLine("            <PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW>");
        xml.AppendLine("            <VCHENTRYMODE>Item Invoice</VCHENTRYMODE>");
        xml.AppendLine($"            <EFFECTIVEDATE>{effectiveDate}</EFFECTIVEDATE>");
        xml.AppendLine("            <ISINVOICE>Yes</ISINVOICE>");

        xml.Append(itemsXml);

        // Party entry
        var partySigned = isPurchaseOrCreditNote ? grandTotal : -grandTotal;
        xml.AppendLine("            <LEDGERENTRIES.LIST>");
        xml.AppendLine($"              <LEDGERNAME>{EscapeXml(partyName)}</LEDGERNAME>");
        xml.AppendLine($"              <ISDEEMEDPOSITIVE>{(partySigned < 0m ? "Yes" : "No")}</ISDEEMEDPOSITIVE>");
        xml.AppendLine("              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>");
        xml.AppendLine($"              <AMOUNT>{Fmt(partySigned)}</AMOUNT>");
        AppendBillAllocations(xml, data, partyName, partySigned, allowUnmatchedForParty: true);
        AppendCostCentreAllocations(xml, data, partyName, partySigned);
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

        AppendTaxEntries(xml, tax, debit: isPurchaseOrCreditNote, cgst, sgst, igst, cess);

        foreach (var charge in additional)
            AppendAdjustmentEntry(xml, charge.Name, isPurchaseOrCreditNote ? -charge.Amount : charge.Amount);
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

    private static void AppendAddressLists(StringBuilder xml, string? partyAddress, string? consigneeAddress)
    {
        static string[] SplitLines(string? raw) => string.IsNullOrWhiteSpace(raw)
            ? Array.Empty<string>()
            : raw.Split(new[] { "\r\n", "\n" }, StringSplitOptions.RemoveEmptyEntries)
                .Select(l => l.Trim())
                .Where(l => l.Length > 0)
                .ToArray();

        var partyLines = SplitLines(partyAddress);
        if (partyLines.Length > 0)
        {
            xml.AppendLine("            <ADDRESS.LIST TYPE=\"String\">");
            foreach (var line in partyLines)
                xml.AppendLine($"              <ADDRESS>{EscapeXml(line)}</ADDRESS>");
            xml.AppendLine("            </ADDRESS.LIST>");
        }

        var consigneeLines = SplitLines(consigneeAddress);
        if (consigneeLines.Length > 0)
        {
            xml.AppendLine("            <BASICBUYERADDRESS.LIST TYPE=\"String\">");
            foreach (var line in consigneeLines)
                xml.AppendLine($"              <BASICBUYERADDRESS>{EscapeXml(line)}</BASICBUYERADDRESS>");
            xml.AppendLine("            </BASICBUYERADDRESS.LIST>");
        }
    }

    private static string? TallyDate(string? raw)
    {
        var s = raw?.Trim();
        if (string.IsNullOrWhiteSpace(s)) return null;
        if (s.Length >= 8 && System.Text.RegularExpressions.Regex.IsMatch(s, @"^\d{8}$")) return s;
        if (DateTime.TryParseExact(s.Length >= 10 ? s[..10] : s, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var iso))
            return iso.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        if (DateTime.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
            return parsed.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        return null;
    }

    private static void AppendTagIfPresent(StringBuilder xml, string tag, string? value)
    {
        if (!string.IsNullOrWhiteSpace(value))
            xml.AppendLine($"            <{tag}>{EscapeXml(value.Trim())}</{tag}>");
    }

    private static void AppendExtendedVoucherFields(StringBuilder xml, JObject data, bool includeInvoiceFields)
    {
        AppendTagIfPresent(xml, "REFERENCE", data["reference_number"]?.ToString());
        AppendTagIfPresent(xml, "REFERENCEDATE", TallyDate(data["reference_date"]?.ToString()));
        if (data["is_optional"] != null && data["is_optional"]!.Type != JTokenType.Null)
            xml.AppendLine($"            <ISOPTIONAL>{(data.Value<bool?>("is_optional") == true ? "Yes" : "No")}</ISOPTIONAL>");
        if (data["is_post_dated"] != null && data["is_post_dated"]!.Type != JTokenType.Null)
            xml.AppendLine($"            <ISPOSTDATED>{(data.Value<bool?>("is_post_dated") == true ? "Yes" : "No")}</ISPOSTDATED>");
        AppendTagIfPresent(xml, "VOUCHERNUMBERSERIES", data["voucher_number_series"]?.ToString());

        if (!includeInvoiceFields) return;

        // Dispatch & Transport
        AppendTagIfPresent(xml, "BASICSHIPDOCUMENTNO", data["dispatch_doc_no"]?.ToString());
        AppendTagIfPresent(xml, "BASICSHIPPEDBY", data["dispatch_through"]?.ToString());
        AppendTagIfPresent(xml, "BASICFINALDESTINATION", data["destination"]?.ToString());
        AppendTagIfPresent(xml, "CARRIERNAME", data["carrier_name"]?.ToString());
        AppendTagIfPresent(xml, "BILLOFLADINGNO", data["lr_number"]?.ToString());
        AppendTagIfPresent(xml, "BILLOFLADINGDATE", TallyDate(data["lr_date"]?.ToString()));
        AppendTagIfPresent(xml, "BASICSHIPVESSELNO", data["vehicle_number"]?.ToString());
        AppendTagIfPresent(xml, "DISPATCHFROMNAME", data["dispatch_from_name"]?.ToString());
        AppendTagIfPresent(xml, "DISPATCHFROMPLACE", data["dispatch_from_place"]?.ToString());
        AppendTagIfPresent(xml, "DISPATCHFROMSTATENAME", data["dispatch_from_state"]?.ToString());
        AppendTagIfPresent(xml, "DISPATCHFROMPINCODE", data["dispatch_from_pincode"]?.ToString());
        AppendTagIfPresent(xml, "BILLTOPLACE", data["bill_to_place"]?.ToString());
        AppendTagIfPresent(xml, "SHIPTOPLACE", data["ship_to_place"]?.ToString());

        var delNote = FirstNonEmpty(data["delivery_note"]?.ToString());
        var delDate = TallyDate(data["delivery_note_date"]?.ToString());
        if (delNote != null || delDate != null)
        {
            xml.AppendLine("            <INVOICEDELNOTES.LIST>");
            if (delNote != null) xml.AppendLine($"              <BASICSHIPDELIVERYNOTE>{EscapeXml(delNote)}</BASICSHIPDELIVERYNOTE>");
            if (delDate != null) xml.AppendLine($"              <BASICSHIPPINGDATE>{EscapeXml(delDate)}</BASICSHIPPINGDATE>");
            xml.AppendLine("            </INVOICEDELNOTES.LIST>");
        }

        // Order & Delivery Terms
        AppendTagIfPresent(xml, "BASICDUEDATEOFPYMT", data["payment_terms"]?.ToString());
        AppendTagIfPresent(xml, "BASICORDERREF", data["other_references"]?.ToString());
        var orderNo = FirstNonEmpty(data["buyers_order_number"]?.ToString());
        var orderDate = TallyDate(data["buyers_order_date"]?.ToString());
        if (orderNo != null || orderDate != null)
        {
            xml.AppendLine("            <INVOICEORDERLIST.LIST>");
            if (orderNo != null) xml.AppendLine($"              <BASICPURCHASEORDERNO>{EscapeXml(orderNo)}</BASICPURCHASEORDERNO>");
            if (orderDate != null) xml.AppendLine($"              <BASICORDERDATE>{EscapeXml(orderDate)}</BASICORDERDATE>");
            xml.AppendLine("            </INVOICEORDERLIST.LIST>");
        }
        var termsRaw = data["terms_of_delivery"]?.ToString();
        if (!string.IsNullOrWhiteSpace(termsRaw))
        {
            var termLines = termsRaw.Split(new[] { ";", "\r\n", "\n" }, StringSplitOptions.RemoveEmptyEntries)
                .Select(l => l.Trim()).Where(l => l.Length > 0).ToArray();
            if (termLines.Length > 0)
            {
                xml.AppendLine("            <BASICORDERTERMS.LIST TYPE=\"String\">");
                foreach (var term in termLines)
                    xml.AppendLine($"              <BASICORDERTERMS>{EscapeXml(term)}</BASICORDERTERMS>");
                xml.AppendLine("            </BASICORDERTERMS.LIST>");
            }
        }

        // Credit/Debit Note Origin, GST Statutory, Export/Import & e-Invoice
        AppendTagIfPresent(xml, "ORIGINALVCHNUMBER", data["original_invoice_number"]?.ToString());
        AppendTagIfPresent(xml, "ORIGINALVCHDATE", TallyDate(data["original_invoice_date"]?.ToString()));
        AppendTagIfPresent(xml, "GSTNATUREOFRETURN", data["gst_nature_of_return"]?.ToString());
        if (data["is_reverse_charge"] != null && data["is_reverse_charge"]!.Type != JTokenType.Null)
            xml.AppendLine($"            <ISREVERSECHARGEAPPLICABLE>{(data.Value<bool?>("is_reverse_charge") == true ? "Yes" : "No")}</ISREVERSECHARGEAPPLICABLE>");
        if (data["is_ecommerce_supply"] != null && data["is_ecommerce_supply"]!.Type != JTokenType.Null)
            xml.AppendLine($"            <ISECOMMERCESUPPLY>{(data.Value<bool?>("is_ecommerce_supply") == true ? "Yes" : "No")}</ISECOMMERCESUPPLY>");
        AppendTagIfPresent(xml, "ECOMMERCEGSTIN", data["ecommerce_gstin"]?.ToString());
        AppendTagIfPresent(xml, "GSTSUPPLYTYPE", data["gst_supply_type"]?.ToString());
        AppendTagIfPresent(xml, "SHIPPINGBILLNO", data["shipping_bill_no"]?.ToString());
        AppendTagIfPresent(xml, "SHIPPINGBILLDATE", TallyDate(data["shipping_bill_date"]?.ToString()));
        AppendTagIfPresent(xml, "PORTCODE", data["port_code"]?.ToString());
        AppendTagIfPresent(xml, "LUTNUMBER", data["lut_number"]?.ToString());
        AppendTagIfPresent(xml, "LUTDATEOFISSUE", TallyDate(data["lut_date"]?.ToString()));
        AppendTagIfPresent(xml, "LUTEXPIRYDATE", TallyDate(data["lut_expiry_date"]?.ToString()));
        AppendTagIfPresent(xml, "BONDNUMBER", data["bond_number"]?.ToString());
        AppendTagIfPresent(xml, "BILLOFENTRYNO", data["bill_of_entry_no"]?.ToString());
        AppendTagIfPresent(xml, "BILLOFENTRYDATE", TallyDate(data["bill_of_entry_date"]?.ToString()));
        AppendTagIfPresent(xml, "IRN", data["irn"]?.ToString());
        AppendTagIfPresent(xml, "IRNACKNO", data["irn_ack_no"]?.ToString());
        AppendTagIfPresent(xml, "IRNACKDATE", TallyDate(data["irn_ack_date"]?.ToString()));
        AppendTagIfPresent(xml, "IRNQRCODE", data["irn_qr_code"]?.ToString());
        if (data["irn_cancelled"] != null && data["irn_cancelled"]!.Type != JTokenType.Null)
            xml.AppendLine($"            <IRNCANCELLED>{(data.Value<bool?>("irn_cancelled") == true ? "Yes" : "No")}</IRNCANCELLED>");
        AppendTagIfPresent(xml, "IRNCANCELDATE", TallyDate(data["irn_cancel_date"]?.ToString()));
        AppendTagIfPresent(xml, "IRNCANCELREASON", data["irn_cancel_reason"]?.ToString());
        AppendTagIfPresent(xml, "IRNIRPSOURCE", data["irn_irp_source"]?.ToString());

        // E-Way Bill
        var ewbNo = FirstNonEmpty(data["eway_bill_number"]?.ToString());
        var ewbDate = TallyDate(data["eway_bill_date"]?.ToString());
        var ewbDocType = FirstNonEmpty(data["eway_doc_type"]?.ToString());
        var ewbSubType = FirstNonEmpty(data["eway_sub_type"]?.ToString());
        var ewbConsignorPlace = FirstNonEmpty(data["eway_consignor_place"]?.ToString());
        var ewbConsignorPin = FirstNonEmpty(data["eway_consignor_pincode"]?.ToString());
        var ewbConsigneePlace = FirstNonEmpty(data["eway_consignee_place"]?.ToString());
        var ewbConsigneePin = FirstNonEmpty(data["eway_consignee_pincode"]?.ToString());
        var ewbDistance = FirstNonEmpty(data["eway_distance_km"]?.ToString());
        var ewbMode = FirstNonEmpty(data["eway_transport_mode"]?.ToString());
        var ewbTrName = FirstNonEmpty(data["eway_transporter_name"]?.ToString());
        var ewbTrId = FirstNonEmpty(data["eway_transporter_id"]?.ToString());
        var ewbDocNo = FirstNonEmpty(data["eway_doc_no"]?.ToString());
        var ewbVehNo = FirstNonEmpty(data["eway_vehicle_number"]?.ToString());
        var ewbVehType = FirstNonEmpty(data["eway_vehicle_type"]?.ToString());
        var ewbDocDate = TallyDate(data["eway_doc_date"]?.ToString());

        var hasTransport = ewbDistance != null || ewbMode != null || ewbTrName != null || ewbTrId != null
            || ewbDocNo != null || ewbDocDate != null || ewbVehNo != null || ewbVehType != null;
        // Older clients only sent LR date. An explicit empty document date clears it on edit.
        if (hasTransport && data["eway_doc_date"] == null)
            ewbDocDate = TallyDate(data["lr_date"]?.ToString());
        if (ewbNo != null || ewbDate != null || ewbDocType != null || ewbSubType != null
            || ewbConsignorPlace != null || ewbConsignorPin != null || ewbConsigneePlace != null || ewbConsigneePin != null
            || hasTransport)
        {
            xml.AppendLine("            <EWAYBILLDETAILS.LIST>");
            if (ewbNo != null) xml.AppendLine($"              <BILLNUMBER>{EscapeXml(ewbNo)}</BILLNUMBER>");
            if (ewbDate != null) xml.AppendLine($"              <BILLDATE>{EscapeXml(ewbDate)}</BILLDATE>");
            if (ewbDocType != null) xml.AppendLine($"              <DOCUMENTTYPE>{EscapeXml(ewbDocType)}</DOCUMENTTYPE>");
            if (ewbSubType != null) xml.AppendLine($"              <SUBTYPE>{EscapeXml(ewbSubType)}</SUBTYPE>");
            if (ewbConsignorPlace != null) xml.AppendLine($"              <CONSIGNORPLACE>{EscapeXml(ewbConsignorPlace)}</CONSIGNORPLACE>");
            if (ewbConsignorPin != null) xml.AppendLine($"              <CONSIGNORPINCODE>{EscapeXml(ewbConsignorPin)}</CONSIGNORPINCODE>");
            if (ewbConsigneePlace != null) xml.AppendLine($"              <CONSIGNEEPLACE>{EscapeXml(ewbConsigneePlace)}</CONSIGNEEPLACE>");
            if (ewbConsigneePin != null) xml.AppendLine($"              <CONSIGNEEPINCODE>{EscapeXml(ewbConsigneePin)}</CONSIGNEEPINCODE>");
            if (hasTransport)
            {
                xml.AppendLine("              <TRANSPORTDETAILS.LIST>");
                if (ewbDistance != null) xml.AppendLine($"                <DISTANCE>{EscapeXml(ewbDistance)}</DISTANCE>");
                if (ewbMode != null) xml.AppendLine($"                <TRANSPORTMODE>{EscapeXml(ewbMode)}</TRANSPORTMODE>");
                if (ewbTrName != null) xml.AppendLine($"                <TRANSPORTERNAME>{EscapeXml(ewbTrName)}</TRANSPORTERNAME>");
                if (ewbTrId != null) xml.AppendLine($"                <TRANSPORTERID>{EscapeXml(ewbTrId)}</TRANSPORTERID>");
                if (ewbDocNo != null) xml.AppendLine($"                <DOCUMENTNUMBER>{EscapeXml(ewbDocNo)}</DOCUMENTNUMBER>");
                if (ewbDocDate != null) xml.AppendLine($"                <DOCUMENTDATE>{EscapeXml(ewbDocDate)}</DOCUMENTDATE>");
                if (ewbVehNo != null) xml.AppendLine($"                <VEHICLENUMBER>{EscapeXml(ewbVehNo)}</VEHICLENUMBER>");
                if (ewbVehType != null) xml.AppendLine($"                <VEHICLETYPE>{EscapeXml(ewbVehType)}</VEHICLETYPE>");
                xml.AppendLine("              </TRANSPORTDETAILS.LIST>");
            }
            xml.AppendLine("            </EWAYBILLDETAILS.LIST>");
        }
    }

    private static void AppendBillAllocations(StringBuilder xml, JObject data, string ledgerName, decimal signedAmount, bool allowUnmatchedForParty = false)
    {
        var bills = data["bill_allocations"] as JArray;
        if (bills == null || bills.Count == 0) return;

        var matched = bills.OfType<JObject>().Where(b =>
        {
            var ln = b["ledger_name"]?.ToString()?.Trim();
            if (string.IsNullOrEmpty(ln)) return allowUnmatchedForParty;
            return string.Equals(ln, ledgerName.Trim(), StringComparison.OrdinalIgnoreCase);
        }).ToList();

        foreach (var b in matched)
        {
            var billName = FirstNonEmpty(b["bill_name"]?.ToString(), b["name"]?.ToString());
            var billType = FirstNonEmpty(b["bill_type"]?.ToString(), "New Ref")!;
            if (billName == null && billType == "On Account") billName = "On Account";
            if (string.IsNullOrWhiteSpace(billName)) continue;

            var rawAmt = b["amount"]?.Value<decimal?>() ?? 0m;
            var absAmt = rawAmt > 0m ? RoundMoney(rawAmt) : (matched.Count == 1 ? Math.Abs(signedAmount) : 0m);
            if (absAmt <= 0m) continue;

            var creditPeriod = FirstNonEmpty(b["credit_period"]?.ToString(), b["bill_credit_period"]?.ToString());
            xml.AppendLine("              <BILLALLOCATIONS.LIST>");
            xml.AppendLine($"                <NAME>{EscapeXml(billName)}</NAME>");
            xml.AppendLine($"                <BILLTYPE>{EscapeXml(billType)}</BILLTYPE>");
            if (!string.IsNullOrEmpty(creditPeriod))
                xml.AppendLine($"                <BILLCREDITPERIOD>{EscapeXml(creditPeriod)}</BILLCREDITPERIOD>");
            xml.AppendLine($"                <AMOUNT>{(signedAmount < 0m ? "-" : "")}{Fmt(absAmt)}</AMOUNT>");
            xml.AppendLine("              </BILLALLOCATIONS.LIST>");
        }
    }

    private static void AppendCostCentreAllocations(StringBuilder xml, JObject data, string ledgerName, decimal signedAmount)
    {
        var rows = data["cost_centre_allocations"] as JArray;
        if (rows == null || rows.Count == 0) return;

        var matched = rows.OfType<JObject>().Where(c =>
        {
            var ln = c["ledger_name"]?.ToString()?.Trim();
            var cc = c["cost_centre"]?.ToString()?.Trim();
            return !string.IsNullOrEmpty(cc) && (string.IsNullOrEmpty(ln) || string.Equals(ln, ledgerName.Trim(), StringComparison.OrdinalIgnoreCase));
        }).ToList();

        if (matched.Count == 0) return;

        foreach (var group in matched.GroupBy(c => FirstNonEmpty(c["category"]?.ToString(), "Primary Cost Category")!))
        {
            xml.AppendLine("              <CATEGORYALLOCATIONS.LIST>");
            xml.AppendLine($"                <CATEGORY>{EscapeXml(group.Key)}</CATEGORY>");
            foreach (var c in group)
            {
                var ccName = c["cost_centre"]!.ToString().Trim();
                var rawAmt = c["amount"]?.Value<decimal?>() ?? 0m;
                var absAmt = rawAmt > 0m ? RoundMoney(rawAmt) : Math.Abs(signedAmount);
                xml.AppendLine("                <COSTCENTREALLOCATIONS.LIST>");
                xml.AppendLine($"                  <NAME>{EscapeXml(ccName)}</NAME>");
                xml.AppendLine($"                  <AMOUNT>{(signedAmount < 0m ? "-" : "")}{Fmt(absAmt)}</AMOUNT>");
                xml.AppendLine("                </COSTCENTREALLOCATIONS.LIST>");
            }
            xml.AppendLine("              </CATEGORYALLOCATIONS.LIST>");
        }
    }

    private static void AppendBankAllocations(StringBuilder xml, JObject data, DateTime date, string ledgerName, decimal signedAmount, bool allowFallbackFromTopLevel)
    {
        var rows = data["bank_allocations"] as JArray;
        var matched = rows?.OfType<JObject>().Where(b =>
        {
            var ln = b["ledger_name"]?.ToString()?.Trim();
            return string.IsNullOrEmpty(ln) || string.Equals(ln, ledgerName.Trim(), StringComparison.OrdinalIgnoreCase);
        }).ToList() ?? new List<JObject>();

        if (matched.Count == 0 && allowFallbackFromTopLevel)
        {
            var topTx = FirstNonEmpty(data["transaction_type"]?.ToString());
            var topInst = FirstNonEmpty(data["instrument_number"]?.ToString());
            var topDate = TallyDate(data["instrument_date"]?.ToString());
            var topBank = FirstNonEmpty(data["bank_name"]?.ToString());
            var topFav = FirstNonEmpty(data["payment_favouring"]?.ToString());
            var topMode = FirstNonEmpty(data["transfer_mode"]?.ToString());
            var topIfsc = FirstNonEmpty(data["ifsc_code"]?.ToString());
            var topAcct = FirstNonEmpty(data["account_number"]?.ToString());
            var topCross = FirstNonEmpty(data["cheque_cross_comment"]?.ToString());
            if (topTx != null || topInst != null || topDate != null || topBank != null || topFav != null || topMode != null || topIfsc != null || topAcct != null || topCross != null)
            {
                var synthetic = new JObject();
                if (topTx != null) synthetic["transaction_type"] = topTx;
                if (topInst != null) synthetic["instrument_number"] = topInst;
                if (topDate != null) synthetic["instrument_date"] = topDate;
                if (topBank != null) synthetic["bank_name"] = topBank;
                if (topFav != null) synthetic["payment_favouring"] = topFav;
                if (topMode != null) synthetic["transfer_mode"] = topMode;
                if (topIfsc != null) synthetic["ifsc_code"] = topIfsc;
                if (topAcct != null) synthetic["account_number"] = topAcct;
                if (topCross != null) synthetic["cheque_cross_comment"] = topCross;
                matched.Add(synthetic);
            }
        }

        foreach (var b in matched)
        {
            var txType = FirstNonEmpty(b["transaction_type"]?.ToString(), "Inter Bank Transfer")!;
            var instNo = FirstNonEmpty(b["instrument_number"]?.ToString());
            var instDate = TallyDate(b["instrument_date"]?.ToString());
            var bankName = FirstNonEmpty(b["bank_name"]?.ToString());
            var favouring = FirstNonEmpty(b["payment_favouring"]?.ToString());
            var transferMode = FirstNonEmpty(b["transfer_mode"]?.ToString());
            var ifsc = FirstNonEmpty(b["ifsc_code"]?.ToString());
            var acct = FirstNonEmpty(b["account_number"]?.ToString());
            var cross = FirstNonEmpty(b["cheque_cross_comment"]?.ToString());
            var rawAmt = b["amount"]?.Value<decimal?>() ?? 0m;
            var absAmt = rawAmt > 0m ? RoundMoney(rawAmt) : Math.Abs(signedAmount);

            xml.AppendLine("              <BANKALLOCATIONS.LIST>");
            xml.AppendLine($"                <DATE>{date:yyyyMMdd}</DATE>");
            xml.AppendLine($"                <TRANSACTIONTYPE>{EscapeXml(txType)}</TRANSACTIONTYPE>");
            if (instDate != null) xml.AppendLine($"                <INSTRUMENTDATE>{EscapeXml(instDate)}</INSTRUMENTDATE>");
            if (instNo != null) xml.AppendLine($"                <INSTRUMENTNUMBER>{EscapeXml(instNo)}</INSTRUMENTNUMBER>");
            if (bankName != null) xml.AppendLine($"                <BANKNAME>{EscapeXml(bankName)}</BANKNAME>");
            if (favouring != null) xml.AppendLine($"                <PAYMENTFAVOURING>{EscapeXml(favouring)}</PAYMENTFAVOURING>");
            if (cross != null) xml.AppendLine($"                <CHEQUECROSSCOMMENT>{EscapeXml(cross)}</CHEQUECROSSCOMMENT>");
            if (ifsc != null) xml.AppendLine($"                <IFSCODE>{EscapeXml(ifsc)}</IFSCODE>");
            if (acct != null) xml.AppendLine($"                <ACCOUNTNUMBER>{EscapeXml(acct)}</ACCOUNTNUMBER>");
            if (transferMode != null) xml.AppendLine($"                <TRANSFERMODE>{EscapeXml(transferMode)}</TRANSFERMODE>");
            xml.AppendLine($"                <AMOUNT>{(signedAmount < 0m ? "-" : "")}{Fmt(absAmt)}</AMOUNT>");
            xml.AppendLine("              </BANKALLOCATIONS.LIST>");
        }
    }

    private static TaxLedgerNames ResolveTaxLedgers(VoucherPushContext ctx, JObject data, bool isInput,
        decimal cgst, decimal sgst, decimal igst, decimal cess)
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

        if (cess > 0m)
        {
            result.Cess = Resolve(data.Value<string>("cess_ledger"), "Cess");
            if (result.Cess == null) result.Error = "No Cess tax ledger found in Tally (Duties & Taxes).";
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
        DateTime date, decimal cgst, decimal sgst, decimal igst, decimal? chargeRate, decimal charges)
    {
        if (chargeRate is decimal rateOnCharges)
        {
            if (items.Count == 0 || rateOnCharges <= 0m || rateOnCharges > 100m ||
                items.Any(i => ExplicitItemGstRate(i) != rateOnCharges))
                return ("GST on charges requires one matching item GST rate.", false);
            var taxable = RoundMoney(items.Sum(i => ItemLineTaxable(i)) + charges);
            var half = RoundMoney(taxable * rateOnCharges / 200m);
            var valid = igst > 0m
                ? cgst == 0m && sgst == 0m && igst == RoundMoney(taxable * rateOnCharges / 100m)
                : cgst == half && sgst == half;
            if (taxable <= 0m || !valid) return ("GST does not match items plus charges.", false);
            return (null, true);
        }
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

    private static void AppendItemGstRates(StringBuilder xml, decimal itemGstRate, bool interState, decimal cessRate)
    {
        void RateEntry(string head, decimal rate)
        {
            xml.AppendLine("              <RATEDETAILS.LIST>");
            xml.AppendLine($"                <GSTRATEDUTYHEAD>{head}</GSTRATEDUTYHEAD>");
            xml.AppendLine("                <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>");
            xml.AppendLine($"                <GSTRATE>{Fmt(rate)}</GSTRATE>");
            xml.AppendLine("              </RATEDETAILS.LIST>");
        }

        if (itemGstRate > 0m && interState)
        {
            RateEntry("IGST", itemGstRate);
        }
        else if (itemGstRate > 0m)
        {
            RateEntry("CGST", itemGstRate / 2m);
            RateEntry("SGST/UTGST", itemGstRate / 2m);
        }
        if (cessRate > 0m) RateEntry("Cess", cessRate);
    }

    private static void AppendTaxEntries(StringBuilder xml, TaxLedgerNames tax, bool debit,
        decimal cgst, decimal sgst, decimal igst, decimal cess)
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
        if (cess > 0m && tax.Cess != null) Entry(tax.Cess, cess);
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

        var effectiveDate = TallyDate(data["effective_date"]?.ToString()) ?? date.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var xml = new StringBuilder();
        AppendEnvelopeStart(xml, companyName, voucherType, "Accounting Voucher View", guid);
        xml.AppendLine($"            <DATE>{date:yyyyMMdd}</DATE>");
        xml.AppendLine($"            <VCHSTATUSDATE>{date:yyyyMMdd}</VCHSTATUSDATE>");
        xml.AppendLine($"            <VOUCHERTYPENAME>{EscapeXml(voucherType)}</VOUCHERTYPENAME>");
        xml.AppendLine($"            <PARTYLEDGERNAME>{EscapeXml(party)}</PARTYLEDGERNAME>");
        AppendIdentity(xml, guid, voucherType, data["voucher_number"]?.ToString());
        AppendExtendedVoucherFields(xml, data, includeInvoiceFields: false);
        xml.AppendLine("            <PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>");
        xml.AppendLine("            <HASCASHFLOW>Yes</HASCASHFLOW>");
        xml.AppendLine("            <ISINVOICE>No</ISINVOICE>");
        xml.AppendLine($"            <EFFECTIVEDATE>{effectiveDate}</EFFECTIVEDATE>");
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
                var signedAmt = entry.IsDebit ? -entry.Amount : entry.Amount;
                var ledgerMeta = ctx.Ledgers.FirstOrDefault(l =>
                    string.Equals(l.Name?.Trim(), entry.Ledger.Trim(), StringComparison.OrdinalIgnoreCase));
                var isCashOrBank = string.Equals(ledgerMeta?.ParentGroup?.Trim(), "Bank Accounts", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(ledgerMeta?.ParentGroup?.Trim(), "Cash-in-Hand", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(ledgerMeta?.ParentGroup?.Trim(), "Bank OD Accounts", StringComparison.OrdinalIgnoreCase)
                    || string.Equals(ledgerMeta?.ParentGroup?.Trim(), "Bank OCC A/c", StringComparison.OrdinalIgnoreCase)
                    || (!string.IsNullOrWhiteSpace(cashBankLedger) && string.Equals(entry.Ledger, cashBankLedger.Trim(), StringComparison.OrdinalIgnoreCase));

                xml.AppendLine("            <ALLLEDGERENTRIES.LIST>");
                xml.AppendLine($"              <LEDGERNAME>{EscapeXml(entry.Ledger)}</LEDGERNAME>");
                xml.AppendLine($"              <ISDEEMEDPOSITIVE>{(entry.IsDebit ? "Yes" : "No")}</ISDEEMEDPOSITIVE>");
                xml.AppendLine("              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>");
                xml.AppendLine($"              <AMOUNT>{(entry.IsDebit ? "-" : "")}{Fmt(entry.Amount)}</AMOUNT>");
                if (string.Equals(entry.Ledger, party, StringComparison.OrdinalIgnoreCase))
                    AppendBillAllocations(xml, data, entry.Ledger, signedAmt, allowUnmatchedForParty: true);
                if (isCashOrBank)
                    AppendBankAllocations(xml, data, date, entry.Ledger, signedAmt, allowFallbackFromTopLevel: true);
                AppendCostCentreAllocations(xml, data, entry.Ledger, signedAmt);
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
            AppendBillAllocations(xml, data, party, amount, allowUnmatchedForParty: true);
            AppendCostCentreAllocations(xml, data, party, amount);
            xml.AppendLine("            </ALLLEDGERENTRIES.LIST>");

            xml.AppendLine("            <ALLLEDGERENTRIES.LIST>");
            xml.AppendLine($"              <LEDGERNAME>{EscapeXml(cashBankLedger)}</LEDGERNAME>");
            xml.AppendLine("              <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>");
            xml.AppendLine("              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>");
            xml.AppendLine($"              <AMOUNT>-{Fmt(amount)}</AMOUNT>");
            AppendBankAllocations(xml, data, date, cashBankLedger, -amount, allowFallbackFromTopLevel: true);
            AppendCostCentreAllocations(xml, data, cashBankLedger, -amount);
            xml.AppendLine("            </ALLLEDGERENTRIES.LIST>");
        }
        else
        {
            xml.AppendLine("            <ALLLEDGERENTRIES.LIST>");
            xml.AppendLine($"              <LEDGERNAME>{EscapeXml(party)}</LEDGERNAME>");
            xml.AppendLine("              <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>");
            xml.AppendLine("              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>");
            xml.AppendLine($"              <AMOUNT>-{Fmt(amount)}</AMOUNT>");
            AppendBillAllocations(xml, data, party, -amount, allowUnmatchedForParty: true);
            AppendCostCentreAllocations(xml, data, party, -amount);
            xml.AppendLine("            </ALLLEDGERENTRIES.LIST>");

            xml.AppendLine("            <ALLLEDGERENTRIES.LIST>");
            xml.AppendLine($"              <LEDGERNAME>{EscapeXml(cashBankLedger)}</LEDGERNAME>");
            xml.AppendLine("              <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>");
            xml.AppendLine("              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>");
            xml.AppendLine($"              <AMOUNT>{Fmt(amount)}</AMOUNT>");
            AppendBankAllocations(xml, data, date, cashBankLedger, amount, allowFallbackFromTopLevel: true);
            AppendCostCentreAllocations(xml, data, cashBankLedger, amount);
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

        var isEdit = data.Value<bool?>("is_modification") == true;
        var transferMode = data.Value<string>("transfer_mode") ?? (isEdit ? null : "NEFT");
        var favouring = data.Value<string>("payment_favouring") ?? (isEdit ? null : "Self");

        var effectiveDate = TallyDate(data["effective_date"]?.ToString()) ?? date.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var xml = new StringBuilder();
        AppendEnvelopeStart(xml, companyName, "Contra", "Accounting Voucher View", guid);
        xml.AppendLine($"            <DATE>{date:yyyyMMdd}</DATE>");
        xml.AppendLine($"            <VCHSTATUSDATE>{date:yyyyMMdd}</VCHSTATUSDATE>");
        xml.AppendLine("            <VOUCHERTYPENAME>Contra</VOUCHERTYPENAME>");
        if (!string.IsNullOrWhiteSpace(partyName))
            xml.AppendLine($"            <PARTYLEDGERNAME>{EscapeXml(partyName)}</PARTYLEDGERNAME>");
        AppendIdentity(xml, guid, "Contra", data["voucher_number"]?.ToString());
        AppendExtendedVoucherFields(xml, data, includeInvoiceFields: false);
        xml.AppendLine("            <PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>");
        xml.AppendLine($"            <EFFECTIVEDATE>{effectiveDate}</EFFECTIVEDATE>");
        if (!string.IsNullOrWhiteSpace(narration))
        {
            xml.AppendLine($"            <NARRATION>{EscapeXml(narration)}</NARRATION>");
        }

        var hasExplicitBankAllocations = (data["bank_allocations"] as JArray)?.Count > 0;
        foreach (var entry in entries)
        {
            var ledgerName = TallyLedgerName(ctx, entry["ledger_name"]?.ToString() ?? "");
            var amount = Math.Abs(entry["amount"]?.Value<decimal?>() ?? 0m);
            var isDebit = entry["is_debit"]?.Value<bool?>() ??
                          string.Equals(entry["type"]?.ToString(), "Dr", StringComparison.OrdinalIgnoreCase);

            var ledger = ctx.Ledgers.FirstOrDefault(l =>
                string.Equals(l.Name?.Trim(), ledgerName.Trim(), StringComparison.OrdinalIgnoreCase));
            var isBank = string.Equals(ledger?.ParentGroup?.Trim(), "Bank Accounts", StringComparison.OrdinalIgnoreCase);
            var signedAmt = isDebit ? -amount : amount;

            xml.AppendLine("            <ALLLEDGERENTRIES.LIST>");
            xml.AppendLine($"              <LEDGERNAME>{EscapeXml(ledgerName)}</LEDGERNAME>");
            xml.AppendLine($"              <ISDEEMEDPOSITIVE>{(isDebit ? "Yes" : "No")}</ISDEEMEDPOSITIVE>");
            xml.AppendLine($"              <AMOUNT>{(isDebit ? "-" : "")}{Fmt(amount)}</AMOUNT>");
            if (hasExplicitBankAllocations)
            {
                AppendBankAllocations(xml, data, date, ledgerName, signedAmt, allowFallbackFromTopLevel: isBank);
            }
            else if (isBank && !string.IsNullOrWhiteSpace(transferMode))
            {
                xml.AppendLine("              <BANKALLOCATIONS.LIST>");
                xml.AppendLine($"                <DATE>{date:yyyyMMdd}</DATE>");
                xml.AppendLine($"                <TRANSACTIONTYPE>{EscapeXml(FirstNonEmpty(data["transaction_type"]?.ToString(), "Inter Bank Transfer")!)}</TRANSACTIONTYPE>");
                if (!string.IsNullOrWhiteSpace(data["instrument_number"]?.ToString()))
                    xml.AppendLine($"                <INSTRUMENTNUMBER>{EscapeXml(data["instrument_number"]!.ToString().Trim())}</INSTRUMENTNUMBER>");
                if (TallyDate(data["instrument_date"]?.ToString()) is string instDate)
                    xml.AppendLine($"                <INSTRUMENTDATE>{EscapeXml(instDate)}</INSTRUMENTDATE>");
                if (!string.IsNullOrWhiteSpace(data["bank_name"]?.ToString()))
                    xml.AppendLine($"                <BANKNAME>{EscapeXml(data["bank_name"]!.ToString().Trim())}</BANKNAME>");
                if (!string.IsNullOrWhiteSpace(favouring))
                    xml.AppendLine($"                <PAYMENTFAVOURING>{EscapeXml(favouring)}</PAYMENTFAVOURING>");
                if (!string.IsNullOrWhiteSpace(data["ifsc_code"]?.ToString()))
                    xml.AppendLine($"                <IFSCODE>{EscapeXml(data["ifsc_code"]!.ToString().Trim())}</IFSCODE>");
                if (!string.IsNullOrWhiteSpace(data["account_number"]?.ToString()))
                    xml.AppendLine($"                <ACCOUNTNUMBER>{EscapeXml(data["account_number"]!.ToString().Trim())}</ACCOUNTNUMBER>");
                xml.AppendLine($"                <TRANSFERMODE>{EscapeXml(transferMode)}</TRANSFERMODE>");
                xml.AppendLine($"                <AMOUNT>{(isDebit ? "-" : "")}{Fmt(amount)}</AMOUNT>");
                xml.AppendLine("              </BANKALLOCATIONS.LIST>");
            }
            AppendCostCentreAllocations(xml, data, ledgerName, signedAmt);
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

        var effectiveDate = TallyDate(data["effective_date"]?.ToString()) ?? date.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var xml = new StringBuilder();
        AppendEnvelopeStart(xml, companyName, "Journal", "Accounting Voucher View", guid);
        xml.AppendLine($"            <DATE>{date:yyyyMMdd}</DATE>");
        xml.AppendLine($"            <VCHSTATUSDATE>{date:yyyyMMdd}</VCHSTATUSDATE>");
        xml.AppendLine("            <VOUCHERTYPENAME>Journal</VOUCHERTYPENAME>");
        AppendIdentity(xml, guid, "Journal", data["voucher_number"]?.ToString());
        AppendTagIfPresent(xml, "PARTYGSTIN", data.Value<string>("party_gstin"));
        AppendTagIfPresent(xml, "STATENAME", data.Value<string>("party_state"));
        AppendTagIfPresent(xml, "PLACEOFSUPPLY", data.Value<string>("place_of_supply"));
        AppendAddressLists(xml, data.Value<string>("party_address"), null);
        AppendExtendedVoucherFields(xml, data, includeInvoiceFields: false);
        xml.AppendLine("            <PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>");
        xml.AppendLine($"            <EFFECTIVEDATE>{effectiveDate}</EFFECTIVEDATE>");
        if (!string.IsNullOrWhiteSpace(narration))
        {
            xml.AppendLine($"            <NARRATION>{EscapeXml(narration)}</NARRATION>");
        }

        foreach (var entry in resolved)
        {
            var signedAmt = entry.IsDebit ? -entry.Amount : entry.Amount;
            xml.AppendLine("            <ALLLEDGERENTRIES.LIST>");
            xml.AppendLine($"              <LEDGERNAME>{EscapeXml(entry.Ledger)}</LEDGERNAME>");
            xml.AppendLine($"              <ISDEEMEDPOSITIVE>{(entry.IsDebit ? "Yes" : "No")}</ISDEEMEDPOSITIVE>");
            xml.AppendLine($"              <AMOUNT>{(entry.IsDebit ? "-" : "")}{Fmt(entry.Amount)}</AMOUNT>");
            AppendBillAllocations(xml, data, entry.Ledger, signedAmt);
            AppendCostCentreAllocations(xml, data, entry.Ledger, signedAmt);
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

    public static void AppendIdentity(StringBuilder xml, string guid, string voucherType, string? voucherNumber, bool invoiceSeries = false)
    {
        if (!string.IsNullOrWhiteSpace(voucherNumber) && (invoiceSeries || voucherNumber.Trim().All(char.IsDigit)))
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
