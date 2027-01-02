using System.Globalization;
using System.Xml.Linq;
using Newtonsoft.Json.Linq;

namespace TallySyncApp.Services;

internal static class VoucherEditXml
{
    private static readonly (string Tag, string[] JsonKeys)[] PreservedFieldMap =
    [
        ("REFERENCE", ["reference_number"]),
        ("REFERENCEDATE", ["reference_date"]),
        ("CONSIGNEEMAILINGNAME", ["consignee_name"]),
        ("CONSIGNEEGSTIN", ["consignee_gstin"]),
        ("CONSIGNEESTATENAME", ["consignee_state"]),
        ("CONSIGNEECOUNTRYNAME", ["consignee_country"]),
        ("CONSIGNEEPINCODE", ["consignee_pincode"]),
        ("BASICBUYERADDRESS.LIST", ["consignee_address"]),
        ("BASICSHIPDOCUMENTNO", ["dispatch_doc_no"]),
        ("BASICSHIPPEDBY", ["dispatch_through"]),
        ("BASICFINALDESTINATION", ["destination"]),
        ("BASICSHIPVESSELNO", ["vehicle_number"]),
        ("BILLOFLADINGNO", ["lr_number"]),
        ("BILLOFLADINGDATE", ["lr_date"]),
        ("CARRIERNAME", ["carrier_name"]),
        ("BASICDUEDATEOFPYMT", ["payment_terms"]),
        ("BASICORDERREF", ["other_references"]),
        ("BASICORDERTERMS.LIST", ["terms_of_delivery"]),
        ("INVOICEDELNOTES.LIST", ["delivery_note", "delivery_note_date"]),
        ("INVOICEORDERLIST.LIST", ["buyers_order_number", "buyers_order_date"]),
        ("EWAYBILLDETAILS.LIST", [
            "eway_bill_number", "eway_bill_date", "eway_doc_type", "eway_sub_type",
            "eway_distance_km", "eway_transport_mode", "eway_transporter_name",
            "eway_transporter_id", "eway_doc_no", "eway_doc_date", "eway_vehicle_number", "eway_vehicle_type",
            "eway_consignor_place", "eway_consignor_pincode", "eway_consignee_place", "eway_consignee_pincode"
        ]),
        ("IRN", ["irn"]),
        ("IRNACKNO", ["irn_ack_no"]),
        ("IRNACKDATE", ["irn_ack_date"]),
        ("IRNQRCODE", ["irn_qr_code"]),
        ("IRNCANCELLED", ["irn_cancelled"]),
        ("IRNCANCELDATE", ["irn_cancel_date"]),
        ("IRNCANCELREASON", ["irn_cancel_reason"]),
        ("IRNIRPSOURCE", ["irn_irp_source"]),
        ("ISOPTIONAL", ["is_optional"]),
        ("ISPOSTDATED", ["is_post_dated"]),
        ("VOUCHERNUMBERSERIES", ["voucher_number_series"]),
        ("CMPGSTIN", ["company_gstin"]),
        ("ORIGINALVCHNUMBER", ["original_invoice_number"]),
        ("ORIGINALVCHDATE", ["original_invoice_date"]),
        ("GSTNATUREOFRETURN", ["gst_nature_of_return"]),
        ("ISREVERSECHARGEAPPLICABLE", ["is_reverse_charge"]),
        ("ISECOMMERCESUPPLY", ["is_ecommerce_supply"]),
        ("ECOMMERCEGSTIN", ["ecommerce_gstin"]),
        ("GSTSUPPLYTYPE", ["gst_supply_type"]),
        ("SHIPPINGBILLNO", ["shipping_bill_no"]),
        ("SHIPPINGBILLDATE", ["shipping_bill_date"]),
        ("PORTCODE", ["port_code"]),
        ("LUTNUMBER", ["lut_number"]),
        ("LUTDATEOFISSUE", ["lut_date"]),
        ("LUTEXPIRYDATE", ["lut_expiry_date"]),
        ("BONDNUMBER", ["bond_number"]),
        ("BILLOFENTRYNO", ["bill_of_entry_no"]),
        ("BILLOFENTRYDATE", ["bill_of_entry_date"]),
        ("DISPATCHFROMNAME", ["dispatch_from_name"]),
        ("DISPATCHFROMPLACE", ["dispatch_from_place"]),
        ("DISPATCHFROMSTATENAME", ["dispatch_from_state"]),
        ("DISPATCHFROMPINCODE", ["dispatch_from_pincode"]),
        ("BILLTOPLACE", ["bill_to_place"]),
        ("SHIPTOPLACE", ["ship_to_place"]),
    ];

    private static readonly string[] AllocationLists = ["BILLALLOCATIONS.LIST", "BANKALLOCATIONS.LIST", "CATEGORYALLOCATIONS.LIST"];

    internal const string EditFetch = "VOUCHERTYPENAME, ALLLEDGERENTRIES.LEDGERNAME, ALLLEDGERENTRIES.AMOUNT, " +
        "ALLLEDGERENTRIES.BILLALLOCATIONS.*, LEDGERENTRIES.BILLALLOCATIONS.*, ALLINVENTORYENTRIES.STOCKITEMNAME, ALLINVENTORYENTRIES.MRPRATE, " +
        "ALLINVENTORYENTRIES.AMOUNT, ALLINVENTORYENTRIES.ACTUALQTY, ALLINVENTORYENTRIES.BILLEDQTY, " +
        "ALLINVENTORYENTRIES.BATCHALLOCATIONS.*, ALLINVENTORYENTRIES.ACCOUNTINGALLOCATIONS.*, ALLINVENTORYENTRIES.RATEDETAILS.*";

    public static string Apply(string xml, string? guid, string? masterId, string? alterId, string? vchKey, string action = "Alter", string? originalDate = null)
        => Apply(xml, guid, masterId, alterId, vchKey, action, originalDate, null);

    internal static string Apply(string xml, string? guid, string? masterId, string? alterId, string? vchKey,
        string action, string? originalDate, XElement? original, JObject? editData = null)
    {
        if (string.IsNullOrWhiteSpace(guid) || string.IsNullOrWhiteSpace(masterId)
            || string.IsNullOrWhiteSpace(alterId) || string.IsNullOrWhiteSpace(vchKey))
            throw new InvalidOperationException("Existing Tally voucher identity is incomplete; edit blocked.");
        var doc = XDocument.Parse(xml);
        var voucher = doc.Descendants("VOUCHER").Single();
        if (action != "Alter" && action != "Delete") throw new ArgumentException("Unsupported existing-voucher action.", nameof(action));
        if (action == "Alter" && original != null)
        {
            PreserveOriginalFields(original, voucher, editData);
            ApplyReferenceChanges(voucher, editData);
            if (editData?.Value<string>("voucher_family") is "Sales" or "Purchase")
            {
                var type = Value(original, "VOUCHERTYPENAME");
                if (string.IsNullOrWhiteSpace(type) || !string.Equals(type,
                    editData.Value<string>("voucher_type_name")?.Trim(), StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("Original invoice type could not be confirmed.");
                voucher.SetAttributeValue("VCHTYPE", type);
                voucher.SetElementValue("VOUCHERTYPENAME", type);
                voucher.SetElementValue("VCHSTATUSVOUCHERTYPE", type);
                var number = editData.Value<string>("voucher_number")?.Trim();
                if (!string.IsNullOrWhiteSpace(number)) voucher.SetElementValue("VOUCHERNUMBER", number);
            }
        }
        voucher.Attributes().Where(a => a.Name.LocalName.Equals("ACTION", StringComparison.OrdinalIgnoreCase)).Remove();
        voucher.SetAttributeValue("Action", action);
        voucher.SetAttributeValue("TAGNAME", "Master ID");
        voucher.SetAttributeValue("TAGVALUE", masterId.Trim());
        // Exported internal GUID/VCHKEY are not the original external import identity.
        // Sending them as REMOTEID can make Tally create a second voucher. Address the
        // existing object exclusively through its live Master ID; keep GUID for verification.
        foreach (var name in new[] { "REMOTEID", "VCHKEY", "DATE" }) voucher.Attribute(name)?.Remove();
        foreach (var name in new[] { "GUID", "MASTERID", "ALTERID", "VOUCHERKEY", "VOUCHERRETAINKEY", "REUSEHOLEID" })
            voucher.Elements(name).Remove();
        var lookupDate = originalDate ?? voucher.Element("DATE")?.Value.Trim();
        if (string.IsNullOrWhiteSpace(lookupDate)) throw new InvalidOperationException("Original voucher date is missing; edit blocked.");
        voucher.SetAttributeValue("DATE", lookupDate);
        var company = doc.Descendants("SVCURRENTCOMPANY").Single().Value;
        return new XDocument(new XElement("ENVELOPE",
            new XElement("HEADER", new XElement("VERSION", "1"), new XElement("TALLYREQUEST", "Import"),
                new XElement("TYPE", "Data"), new XElement("ID", "Vouchers")),
            new XElement("BODY", new XElement("DESC", new XElement("STATICVARIABLES", new XElement("SVCURRENTCOMPANY", company))),
                new XElement("DATA", new XElement("TALLYMESSAGE", new XElement(voucher)))))).ToString();
    }

    internal static bool BillReferencesMatch(JObject data, XElement saved)
    {
        if (data["bill_allocations"] is not JArray requested || requested.Count == 0) return true;
        var bills = saved.Descendants("BILLALLOCATIONS.LIST").ToList();
        foreach (var row in requested.OfType<JObject>())
        {
            var name = (row.Value<string>("bill_name") ?? row.Value<string>("name"))?.Trim();
            if (string.IsNullOrEmpty(name) && row.Value<string>("bill_type") == "On Account") continue;
            var party = row.Value<string>("ledger_name")?.Trim();
            if (string.IsNullOrEmpty(party)) party = data.Value<string>("party_name")?.Trim();
            var amount = Math.Abs(row.Value<decimal?>("amount") ?? 0);
            var index = bills.FindIndex(b => string.Equals(Value(b, "NAME"), name, StringComparison.OrdinalIgnoreCase)
                && (string.IsNullOrEmpty(party) || string.Equals(b.Parent?.Element("LEDGERNAME")?.Value.Trim(), party, StringComparison.OrdinalIgnoreCase))
                && (amount == 0 || Math.Abs(Amount(b)) == amount));
            if (index < 0) return false;
            bills.RemoveAt(index);
        }
        return true;
    }

    internal static void ValidateOriginal(XElement original, string? requestedType, string? originalAlterId, string currentAlterId)
    {
        if (string.IsNullOrWhiteSpace(requestedType) || !string.Equals(original.Element("VOUCHERTYPENAME")?.Value.Trim(),
                requestedType.Trim(), StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("An existing voucher's type cannot be changed from Syncora.");
        if (!string.IsNullOrWhiteSpace(originalAlterId) && originalAlterId.Trim() != currentAlterId)
            throw new InvalidOperationException("This voucher changed in Tally. Sync it and reopen the edit before saving again.");
        if (string.Equals(original.Element("ISCANCELLED")?.Value.Trim(), "Yes", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Cancelled vouchers cannot be edited from Syncora.");
    }

    private static bool HasAnyKey(JObject? data, params string[] keys)
        => data != null && keys.Any(k => data.ContainsKey(k));

    private static bool HasExplicitBankEdit(JObject? data, XElement draft)
    {
        if (data == null) return false;
        if (data["bank_allocations"] is JArray arr && arr.Count > 0) return true;
        if (data.Value<bool?>("clear_bank_allocations") == true) return true;
        var hasTopLevelBank = new[] { "transaction_type", "instrument_number", "instrument_date", "bank_name", "payment_favouring", "transfer_mode", "ifsc_code", "account_number" }
            .Any(k => data.ContainsKey(k));
        return hasTopLevelBank && LedgerRows(draft).Any(r => r.Elements("BANKALLOCATIONS.LIST").Any(HasAllocation));
    }

    private static bool HasExplicitBillEdit(JObject? data)
        => data != null && ((data["bill_allocations"] is JArray arr && arr.Count > 0) || data.Value<bool?>("clear_bill_allocations") == true);

    private static bool HasExplicitCostCentreEdit(JObject? data)
        => data != null && ((data["cost_centre_allocations"] is JArray arr && arr.Count > 0) || data.Value<bool?>("clear_cost_centre_allocations") == true);

    private static JObject? FindDraftItem(JObject? editData, string stockItemName, int index)
    {
        if (editData == null) return null;
        var arr = editData["inventory_entries"] as JArray ?? editData["items"] as JArray ?? editData["stock_entries"] as JArray;
        if (arr == null) return null;
        var objs = arr.OfType<JObject>().ToList();
        var byName = objs.Where(o => Same(
            o["stock_item_name"]?.ToString() ?? o["stock_item"]?.ToString() ?? o["item_name"]?.ToString() ?? "",
            stockItemName)).ToList();
        if (byName.Count == 1) return byName[0];
        return index >= 0 && index < objs.Count ? objs[index] : null;
    }

    private static void PreserveOriginalFields(XElement original, XElement draft, JObject? editData = null)
    {
        var uneditedFields = PreservedFieldMap
            .Where(entry => !HasAnyKey(editData, entry.JsonKeys))
            .Select(entry => entry.Tag);
        CopyFields(original, draft, uneditedFields);

        if (editData != null)
        {
            foreach (var (tag, keys) in PreservedFieldMap)
            {
                if (tag is "REFERENCE" or "REFERENCEDATE" || tag.EndsWith(".LIST", StringComparison.Ordinal)) continue;
                if (HasAnyKey(editData, keys) && draft.Element(tag) == null && original.Element(tag) != null)
                    draft.SetElementValue(tag, "");
            }
        }

        if (!HasAnyKey(editData, "effective_date") && Value(original, "DATE") == Value(draft, "DATE"))
            CopyFields(original, draft, ["EFFECTIVEDATE"]);
        PreserveAllocations(original, draft, editData);

        var oldItems = ItemRows(original).ToArray();
        for (var idx = 0; idx < oldItems.Length; idx++)
        {
            var oldItem = oldItems[idx];
            var name = Value(oldItem, "STOCKITEMNAME");
            var draftItemJson = FindDraftItem(editData, name, idx);
            if (!string.IsNullOrWhiteSpace(Value(oldItem, "MRPRATE")))
            {
                var occurrence = oldItems.Take(idx).Count(x => Same(Value(x, "STOCKITEMNAME"), name));
                var match = ItemRows(draft).Where(x => Same(Value(x, "STOCKITEMNAME"), name)).ElementAtOrDefault(occurrence);
                if (match != null && match.Element("MRPRATE") == null) CopyFields(oldItem, match, ["MRPRATE"]);
            }
            var editDesc = draftItemJson?.ContainsKey("item_description") == true;
            var editCostCentre = draftItemJson?.ContainsKey("cost_centre") == true;
            var editQtySplit = draftItemJson != null && (draftItemJson.ContainsKey("actual_quantity") || draftItemJson.ContainsKey("billed_quantity"));
            var editBatch = draftItemJson != null && new[] { "godown_name", "batch_name", "mfg_date", "expiry_date", "tracking_number", "order_number" }
                .Any(k => draftItemJson.ContainsKey(k));

            var batches = oldItem.Elements("BATCHALLOCATIONS.LIST").Where(x => x.HasElements).ToArray();
            var splitQuantity = Quantity(Value(oldItem, "BILLEDQTY")) != Quantity(Value(oldItem, "ACTUALQTY"));
            var hasDetails = splitQuantity || batches.Length > 1 || batches.Any(IsNonDefaultBatch)
                || (!editCostCentre && oldItem.Elements("CATEGORYALLOCATIONS.LIST").Any(el => el.HasElements))
                || (!editDesc && oldItem.Elements("BASICUSERDESCRIPTION.LIST").Any(el => el.HasElements))
                || LedgerRows(oldItem).Any(row => AllocationLists.Any(n => row.Elements(n).Any(HasAllocation)));
            if (!hasDetails) continue;
            var targets = ItemRows(draft).Where(x => Same(Value(x, "STOCKITEMNAME"), name)).ToList();
            if (targets.Count != 1 || oldItems.Count(x => Same(Value(x, "STOCKITEMNAME"), name)) != 1)
                throw new InvalidOperationException($"Cannot identify the original allocations for item {name}. Edit its allocations in Tally.");
            var target = targets[0];
            if (!editDesc) CopyFields(oldItem, target, ["BASICUSERDESCRIPTION.LIST"]);
            if (!editCostCentre) PreserveAllocationList(oldItem, target, "CATEGORYALLOCATIONS.LIST");
            PreserveAllocations(oldItem, target, editData);

            var amountChanged = Amount(oldItem) != Amount(target);
            var oldBilled = Value(oldItem, "BILLEDQTY");
            var oldActual = Value(oldItem, "ACTUALQTY");
            var newBilled = Value(target, "BILLEDQTY");
            var qtyChanged = (Quantity(oldBilled) ?? Quantity(oldActual)) != Quantity(newBilled);
            if (!editBatch && (amountChanged || qtyChanged) && (batches.Length > 1 || splitQuantity) && !editQtySplit)
                throw new InvalidOperationException($"Item {name} has split batches or separate billed quantity. Edit its allocations in Tally.");
            if (!editQtySplit && !qtyChanged && oldBilled.Length > 0 && oldActual.Length > 0)
            {
                target.SetElementValue("BILLEDQTY", oldBilled);
                target.SetElementValue("ACTUALQTY", oldActual);
            }
            if (batches.Length == 0 || editBatch) continue;
            var replacement = batches.Select(x => new XElement(x)).ToArray();
            if (amountChanged) replacement[0].SetElementValue("AMOUNT", Value(target, "AMOUNT"));
            if (qtyChanged)
            {
                replacement[0].SetElementValue("ACTUALQTY", Value(target, "ACTUALQTY"));
                replacement[0].SetElementValue("BILLEDQTY", newBilled);
            }
            ReplaceFields(target, "BATCHALLOCATIONS.LIST", replacement);
        }
    }

    private static void ApplyReferenceChanges(XElement voucher, JObject? data)
    {
        if (data == null) return;
        if (data.TryGetValue("reference_number", out var number))
            voucher.SetElementValue("REFERENCE", number.Type == JTokenType.Null ? "" : number.ToString().Trim());
        if (!data.TryGetValue("reference_date", out var date)) return;
        var input = date.Type == JTokenType.Null ? "" : date.ToString().Trim();
        if (input.Length == 0)
            voucher.SetElementValue("REFERENCEDATE", "");
        else if (DateTime.TryParseExact(input, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
            voucher.SetElementValue("REFERENCEDATE", parsed.ToString("yyyyMMdd", CultureInfo.InvariantCulture));
        else throw new InvalidOperationException("Reference date must be a valid date.");
    }

    private static bool IsNonDefaultBatch(XElement batch) => batch.Elements().Any(x =>
        x.Name.LocalName is "TRACKINGNUMBER" or "ORDERNO" or "MFDON" or "EXPIRYPERIOD"
            && !string.IsNullOrWhiteSpace(x.Value) && !x.Value.Contains("Not Applicable", StringComparison.OrdinalIgnoreCase))
        || (Value(batch, "GODOWNNAME") is string godown && godown != "" && !Same(godown, "Main Location"))
        || (Value(batch, "BATCHNAME") is string name && name != "" && !Same(name, "Primary Batch"));

    private static void PreserveAllocations(XElement original, XElement draft, JObject? editData = null)
    {
        var skipBill = HasExplicitBillEdit(editData);
        var skipBank = HasExplicitBankEdit(editData, draft);
        var skipCostCentre = HasExplicitCostCentreEdit(editData);

        // Tally exports aliases of the same voucher ledger entries under both names.
        var expanded = original.Elements("ALLLEDGERENTRIES.LIST").ToArray();
        var source = expanded.Length > 0 ? expanded : LedgerRows(original).ToArray();
        foreach (var row in source)
        {
            var protectedLists = AllocationLists
                .Where(name => row.Elements(name).Any(HasAllocation))
                .Where(name => !((name == "BILLALLOCATIONS.LIST" && skipBill)
                    || (name == "BANKALLOCATIONS.LIST" && skipBank)
                    || (name == "CATEGORYALLOCATIONS.LIST" && skipCostCentre)))
                .ToArray();
            if (protectedLists.Length == 0) continue;
            var name = Value(row, "LEDGERNAME");
            var matches = LedgerRows(draft).Where(x => Same(Value(x, "LEDGERNAME"), name)
                && Math.Sign(Amount(x)) == Math.Sign(Amount(row))).ToList();
            if (matches.Count != 1 || source.Count(x => Same(Value(x, "LEDGERNAME"), name)
                    && Math.Sign(Amount(x)) == Math.Sign(Amount(row))) != 1)
                throw new InvalidOperationException($"Cannot safely match the allocations for ledger {name}. Edit its allocations in Tally.");
            foreach (var list in protectedLists) PreserveAllocationList(row, matches[0], list);
        }
    }

    private static void PreserveAllocationList(XElement original, XElement draft, string list)
    {
        var entries = original.Elements(list).Where(HasAllocation).Select(x => new XElement(x)).ToArray();
        if (entries.Length == 0) return;
        var before = Amount(original);
        var after = Amount(draft);
        if (before != after)
        {
            var entry = entries.Length == 1 ? entries[0] : null;
            var canResize = entry != null && Amount(entry) == before &&
                (list == "BANKALLOCATIONS.LIST" || (list == "BILLALLOCATIONS.LIST" &&
                  Value(entry, "BILLTYPE") is "New Ref" or "On Account"));
            if (!canResize)
                throw new InvalidOperationException($"Changing the amount would change an existing {list.Split('.')[0]} allocation. Edit it in Tally.");
            entry!.SetElementValue("AMOUNT", Value(draft, "AMOUNT"));
        }
        ReplaceFields(draft, list, entries);
    }

    private static void CopyFields(XElement from, XElement to, IEnumerable<string> fields)
    {
        foreach (var field in fields)
        {
            var originals = from.Elements(field).Where(x => x.HasElements || !string.IsNullOrWhiteSpace(x.Value)).ToArray();
            if (originals.Length != 0) ReplaceFields(to, field, originals.Select(x => new XElement(x)));
        }
    }

    private static void ReplaceFields(XElement target, string field, IEnumerable<XElement> replacement)
    {
        var existing = target.Elements(field).ToArray();
        if (existing.Length > 0) existing[0].AddBeforeSelf(replacement);
        else target.Add(replacement);
        foreach (var element in existing) element.Remove();
    }

    private static IEnumerable<XElement> LedgerRows(XElement node) => node.Elements().Where(x =>
        x.Name.LocalName is "ALLLEDGERENTRIES.LIST" or "LEDGERENTRIES.LIST" or "ACCOUNTINGALLOCATIONS.LIST");

    private static IEnumerable<XElement> ItemRows(XElement node) => node.Elements().Where(x =>
        x.Name.LocalName is "ALLINVENTORYENTRIES.LIST" or "INVENTORYENTRIES.LIST");

    private static string Value(XElement element, string name) => element.Element(name)?.Value.Trim() ?? "";
    private static bool Same(string left, string right) => string.Equals(left, right, StringComparison.OrdinalIgnoreCase);
    private static bool HasAllocation(XElement row) => row.Name.LocalName switch
    {
        "BILLALLOCATIONS.LIST" => Value(row, "NAME").Length > 0 || Amount(row) != 0m,
        "BANKALLOCATIONS.LIST" => Amount(row) != 0m || Value(row, "INSTRUMENTNUMBER").Length > 0
            || Value(row, "TRANSACTIONTYPE").Length > 0,
        "CATEGORYALLOCATIONS.LIST" => Value(row, "CATEGORY").Length > 0 || row.Elements("COSTCENTREALLOCATIONS.LIST").Any(x => x.HasElements),
        _ => false,
    };
    private static decimal Amount(XElement element) => decimal.TryParse(Value(element, "AMOUNT"), NumberStyles.Number,
        CultureInfo.InvariantCulture, out var amount) ? amount : 0m;
    private static decimal? Quantity(string raw) => decimal.TryParse(raw.Split(' ')[0], NumberStyles.Number,
        CultureInfo.InvariantCulture, out var quantity) ? quantity : null;

    // Imported sales get a new local GUID. Never broaden an edit or delete to a remote match.
    public static bool MatchesIdentity(XElement voucher, string guid, bool importedSale)
    {
        if (string.IsNullOrWhiteSpace(guid)) return false;
        var local = voucher.Element("GUID")?.Value.Trim();
        var remote = voucher.Attribute("REMOTEID")?.Value.Trim();
        return string.Equals(local ?? remote, guid, StringComparison.OrdinalIgnoreCase)
            || (importedSale && string.Equals(voucher.Element("REMOTEGUID")?.Value.Trim() ?? remote,
                guid, StringComparison.OrdinalIgnoreCase));
    }

    public static bool IsConfirmedCreateOrDelete(XDocument response, bool delete)
    {
        var expected = delete ? "DELETED" : "CREATED";
        var counts = response.Descendants(expected).ToArray();
        return counts.Length == 1 && counts[0].Value.Trim() == "1"
            && !response.Descendants("LINEERROR").Any(x => !string.IsNullOrWhiteSpace(x.Value))
            && new[] { delete ? "CREATED" : "DELETED", "ALTERED", "ERRORS", "EXCEPTIONS", "IGNORED" }
                .All(tag => response.Descendants(tag).All(x => x.Value.Trim() == "0"));
    }

    public static bool IsConfirmedAlter(XDocument response) =>
        response.Descendants("ALTERED").FirstOrDefault()?.Value.Trim() == "1"
        && response.Descendants("CREATED").FirstOrDefault()?.Value.Trim() == "0"
        && (response.Descendants("ERRORS").FirstOrDefault()?.Value.Trim() ?? "0") == "0"
        && (response.Descendants("EXCEPTIONS").FirstOrDefault()?.Value.Trim() ?? "0") == "0";

    public static string AuditNarration(JObject data)
    {
        var narration = data.Value<string>("narration") ?? "";
        var audit = data["edit_audit"] as JObject;
        if (audit == null) return narration;
        var changes = (audit["changes"] as JArray ?? new JArray()).OfType<JObject>()
            .Select(c => $"{c.Value<string>("label")}: before [{c.Value<string>("before")}] -> after [{c.Value<string>("after")}]");
        var record = $"Edited via Syncora at {audit.Value<string>("edited_at")} by {audit.Value<string>("edited_by")}. " + string.Join("; ", changes);
        return string.IsNullOrWhiteSpace(narration) ? record : narration + "\n" + record;
    }
}
