using System.Globalization;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using TallySyncApp.Models;

namespace TallySyncApp.Services;

internal static class VoucherInvoiceXml
{
    internal const string PartyFetch =
        "PARTYGSTIN, STATENAME, PLACEOFSUPPLY, PARTYPINCODE, COUNTRYOFRESIDENCE, PARTYMAILINGNAME, GSTREGISTRATIONTYPE, ADDRESS.LIST, " +
        "REFERENCE, REFERENCEDATE, " +
        "CONSIGNEEMAILINGNAME, CONSIGNEEGSTIN, CONSIGNEESTATENAME, CONSIGNEECOUNTRYNAME, CONSIGNEEPINCODE, BASICBUYERADDRESS.LIST, " +
        "BASICSHIPDOCUMENTNO, BASICSHIPPEDBY, BASICFINALDESTINATION, BASICSHIPVESSELNO, BILLOFLADINGNO, BILLOFLADINGDATE, CARRIERNAME, " +
        "BASICDUEDATEOFPYMT, BASICORDERREF, BASICORDERTERMS.LIST, " +
        "INVOICEDELNOTES.BASICSHIPDELIVERYNOTE, INVOICEDELNOTES.BASICSHIPPINGDATE, " +
        "INVOICEORDERLIST.BASICPURCHASEORDERNO, INVOICEORDERLIST.BASICORDERDATE, " +
        "EWAYBILLDETAILS.BILLNUMBER, EWAYBILLDETAILS.BILLDATE, EWAYBILLDETAILS.DOCUMENTTYPE, EWAYBILLDETAILS.SUBTYPE, " +
        "EWAYBILLDETAILS.CONSIGNORPLACE, EWAYBILLDETAILS.CONSIGNORPINCODE, EWAYBILLDETAILS.CONSIGNEEPLACE, EWAYBILLDETAILS.CONSIGNEEPINCODE, " +
        "EWAYBILLDETAILS.TRANSPORTDETAILS.DISTANCE, EWAYBILLDETAILS.TRANSPORTDETAILS.TRANSPORTERNAME, " +
        "EWAYBILLDETAILS.TRANSPORTDETAILS.TRANSPORTERID, EWAYBILLDETAILS.TRANSPORTDETAILS.TRANSPORTMODE, " +
        "EWAYBILLDETAILS.TRANSPORTDETAILS.DOCUMENTNUMBER, EWAYBILLDETAILS.TRANSPORTDETAILS.DOCUMENTDATE, " +
        "EWAYBILLDETAILS.TRANSPORTDETAILS.VEHICLENUMBER, EWAYBILLDETAILS.TRANSPORTDETAILS.VEHICLETYPE, " +
        "IRN, IRNACKNO, IRNACKDATE, IRNQRCODE, IRNCANCELLED, IRNCANCELDATE, IRNCANCELREASON, IRNIRPSOURCE, " +
        "ALLINVENTORYENTRIES.GSTHSNNAME, ALLINVENTORYENTRIES.BASICUSERDESCRIPTION.LIST, " +
        "ALLINVENTORYENTRIES.RATEDETAILS.GSTRATEDUTYHEAD, ALLINVENTORYENTRIES.RATEDETAILS.GSTRATE, " +
        "ALLINVENTORYENTRIES.BATCHALLOCATIONS.GODOWNNAME, ALLINVENTORYENTRIES.BATCHALLOCATIONS.BATCHNAME, " +
        "LEDGERENTRIES.LIST, LEDGERENTRIES.BILLALLOCATIONS.NAME, LEDGERENTRIES.BILLALLOCATIONS.BILLTYPE, " +
        "LEDGERENTRIES.BILLALLOCATIONS.BILLCREDITPERIOD, LEDGERENTRIES.BILLALLOCATIONS.AMOUNT";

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
        details.PartyMailingName = Value(voucher, "PARTYMAILINGNAME");
        details.PartyCountry = Value(voucher, "COUNTRYOFRESIDENCE");
        details.GstRegistrationType = Value(voucher, "GSTREGISTRATIONTYPE");
        var pin = Value(voucher, "PARTYPINCODE");
        details.PartyPincode = pin;

        var address = voucher.Elements("ADDRESS.LIST").Elements("ADDRESS")
            .Select(line => line.Value.Trim()).Where(line => line.Length > 0).ToList();
        if (address.Count > 0 && pin != null && !address.Any(line => line.Contains(pin))) address.Add(pin);
        if (address.Count > 0) details.PartyAddress = string.Join(", ", address);

        details.ReferenceNumber = Value(voucher, "REFERENCE");
        details.ReferenceDate = ParseTallyIsoDate(Value(voucher, "REFERENCEDATE"));

        details.ConsigneeName = Value(voucher, "CONSIGNEEMAILINGNAME", "CONSIGNEENAME");
        details.ConsigneeGstin = Value(voucher, "CONSIGNEEGSTIN");
        details.ConsigneeState = Value(voucher, "CONSIGNEESTATENAME");
        details.ConsigneeCountry = Value(voucher, "CONSIGNEECOUNTRYNAME");
        details.ConsigneePincode = Value(voucher, "CONSIGNEEPINCODE");
        var consigneeLines = voucher.Elements("BASICBUYERADDRESS.LIST").Elements("BASICBUYERADDRESS")
            .Select(line => line.Value.Trim()).Where(line => line.Length > 0).ToList();
        if (consigneeLines.Count > 0 && details.ConsigneePincode != null
            && !consigneeLines.Any(l => l.Contains(details.ConsigneePincode)))
            consigneeLines.Add(details.ConsigneePincode);
        if (consigneeLines.Count > 0) details.ConsigneeAddress = string.Join(", ", consigneeLines);

        var delNote = voucher.Elements("INVOICEDELNOTES.LIST").FirstOrDefault();
        details.DeliveryNote = (delNote != null ? Value(delNote, "BASICSHIPDELIVERYNOTE") : null)
            ?? Value(voucher, "BASICSHIPDOCUMENTNO");
        details.DeliveryNoteDate = ParseTallyIsoDate(delNote != null ? Value(delNote, "BASICSHIPPINGDATE") : null);
        details.DispatchDocNo = Value(voucher, "BASICSHIPDOCUMENTNO");
        details.DispatchThrough = Value(voucher, "BASICSHIPPEDBY");
        details.Destination = Value(voucher, "BASICFINALDESTINATION");
        details.CarrierName = Value(voucher, "CARRIERNAME");
        details.LrNumber = Value(voucher, "BILLOFLADINGNO");
        details.LrDate = ParseTallyIsoDate(Value(voucher, "BILLOFLADINGDATE"));
        details.VehicleNumber = Value(voucher, "BASICSHIPVESSELNO");

        var orderNode = voucher.Elements("INVOICEORDERLIST.LIST").FirstOrDefault();
        details.BuyersOrderNumber = orderNode != null ? Value(orderNode, "BASICPURCHASEORDERNO") : null;
        details.BuyersOrderDate = ParseTallyIsoDate(orderNode != null ? Value(orderNode, "BASICORDERDATE") : null);
        details.PaymentTerms = Value(voucher, "BASICDUEDATEOFPYMT");
        details.OtherReferences = Value(voucher, "BASICORDERREF");
        var terms = voucher.Elements("BASICORDERTERMS.LIST").Elements("BASICORDERTERMS")
            .Select(line => line.Value.Trim()).Where(line => line.Length > 0).ToList();
        if (terms.Count > 0) details.TermsOfDelivery = string.Join("; ", terms);

        var ewb = voucher.Elements("EWAYBILLDETAILS.LIST")
            .FirstOrDefault(x => !string.IsNullOrWhiteSpace(Value(x, "BILLNUMBER"))
                || !string.IsNullOrWhiteSpace(Value(x, "DOCUMENTTYPE")));
        if (ewb != null)
        {
            details.EwayBillNumber = Value(ewb, "BILLNUMBER");
            details.EwayBillDate = ParseTallyIsoDate(Value(ewb, "BILLDATE"));
            details.EwayDocType = Value(ewb, "DOCUMENTTYPE");
            details.EwaySubType = Value(ewb, "SUBTYPE");
            details.EwayConsignorPlace = Value(ewb, "CONSIGNORPLACE");
            details.EwayConsignorPincode = Value(ewb, "CONSIGNORPINCODE");
            details.EwayConsigneePlace = Value(ewb, "CONSIGNEEPLACE");
            details.EwayConsigneePincode = Value(ewb, "CONSIGNEEPINCODE");

            var tr = ewb.Elements("TRANSPORTDETAILS.LIST").FirstOrDefault();
            if (tr != null)
            {
                details.EwayDistanceKm = Value(tr, "DISTANCE");
                details.EwayTransportMode = Value(tr, "TRANSPORTMODE");
                details.EwayTransporterName = Value(tr, "TRANSPORTERNAME");
                details.EwayTransporterId = Value(tr, "TRANSPORTERID");
                details.EwayDocNo = Value(tr, "DOCUMENTNUMBER");
                details.EwayVehicleNumber = Value(tr, "VEHICLENUMBER");
                details.EwayVehicleType = Value(tr, "VEHICLETYPE");
                details.LrNumber ??= details.EwayDocNo;
                details.LrDate ??= ParseTallyIsoDate(Value(tr, "DOCUMENTDATE"));
                details.VehicleNumber ??= details.EwayVehicleNumber;
                details.CarrierName ??= details.EwayTransporterName;
            }
        }

        // e-Invoice (IRN / Ack / Signed QR)
        details.Irn = Value(voucher, "IRN");
        details.IrnAckNo = Value(voucher, "IRNACKNO");
        details.IrnAckDate = ParseTallyIsoDate(Value(voucher, "IRNACKDATE"));
        details.IrnQrCode = Value(voucher, "IRNQRCODE");
        var irnCancelled = Value(voucher, "IRNCANCELLED");
        if (string.Equals(irnCancelled, "Yes", StringComparison.OrdinalIgnoreCase))
            details.IrnCancelled = true;
        details.IrnCancelDate = ParseTallyIsoDate(Value(voucher, "IRNCANCELDATE"));
        details.IrnCancelReason = Value(voucher, "IRNCANCELREASON");
        details.IrnIrpSource = Value(voucher, "IRNIRPSOURCE");

        // Bill-by-bill allocations on face ledger entries (deduplicated)
        details.BillAllocations.Clear();
        var seenBills = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var le in voucher.Elements("LEDGERENTRIES.LIST").Concat(voucher.Elements("ALLLEDGERENTRIES.LIST")))
        {
            var ledgerName = Value(le, "LEDGERNAME") ?? "";
            foreach (var ba in le.Elements("BILLALLOCATIONS.LIST"))
            {
                var billName = Value(ba, "NAME");
                if (string.IsNullOrWhiteSpace(billName)) continue;
                var billType = Value(ba, "BILLTYPE") ?? "New Ref";
                var creditPeriod = Value(ba, "BILLCREDITPERIOD");
                var amt = Math.Abs(Number(Value(ba, "AMOUNT")) ?? 0m);
                var key = $"{ledgerName}|{billName}|{billType}|{amt:0.00}";
                if (!seenBills.Add(key)) continue;
                var row = new Dictionary<string, object>
                {
                    ["ledger_name"] = ledgerName,
                    ["bill_name"] = billName,
                    ["bill_type"] = billType,
                    ["amount"] = amt
                };
                if (!string.IsNullOrWhiteSpace(creditPeriod)) row["credit_period"] = creditPeriod;
                details.BillAllocations.Add(row);
            }
        }
    }

    internal static void ApplyTopLevelVoucherFields(Voucher v)
    {
        var d = v.InvoiceDetails;
        v.ReferenceNumber = NullIfBlank(d.ReferenceNumber);
        v.ReferenceDate = NullIfBlank(d.ReferenceDate);
        v.PartyGstin = NullIfBlank(d.PartyGstin);
        v.EwayBillNumber = NullIfBlank(d.EwayBillNumber);
        v.VehicleNumber = NullIfBlank(d.EwayVehicleNumber ?? d.VehicleNumber);
        v.TransporterName = NullIfBlank(d.EwayTransporterName ?? d.CarrierName ?? d.DispatchThrough);
        v.TransporterGstin = NullIfBlank(d.EwayTransporterId);
        v.TransportMode = NullIfBlank(d.EwayTransportMode ?? d.DispatchThrough);
        v.LrNumber = NullIfBlank(d.LrNumber ?? d.EwayDocNo);
        v.Irn = NullIfBlank(d.Irn);
        v.IrnAckNo = NullIfBlank(d.IrnAckNo);
        v.IrnAckDate = NullIfBlank(d.IrnAckDate);
        v.IrnQrCode = NullIfBlank(d.IrnQrCode);
    }

    internal static Dictionary<string, object> CloudPartyDetails(VoucherInvoiceDetails details)
    {
        var snapshot = new Dictionary<string, object>();
        void Put(string key, object? value)
        {
            if (value == null) return;
            if (value is string s && string.IsNullOrWhiteSpace(s)) return;
            snapshot[key] = value;
        }
        Put("party_address", details.PartyAddress);
        Put("party_gstin", details.PartyGstin);
        Put("party_state", details.PartyState);
        Put("place_of_supply", details.PlaceOfSupply);
        Put("party_mailing_name", details.PartyMailingName);
        Put("party_pincode", details.PartyPincode);
        Put("party_country", details.PartyCountry);
        Put("gst_registration_type", details.GstRegistrationType);
        Put("reference_number", details.ReferenceNumber);
        Put("reference_date", details.ReferenceDate);
        Put("consignee_name", details.ConsigneeName);
        Put("consignee_gstin", details.ConsigneeGstin);
        Put("consignee_state", details.ConsigneeState);
        Put("consignee_country", details.ConsigneeCountry);
        Put("consignee_pincode", details.ConsigneePincode);
        Put("consignee_address", details.ConsigneeAddress);
        Put("delivery_note", details.DeliveryNote);
        Put("delivery_note_date", details.DeliveryNoteDate);
        Put("dispatch_doc_no", details.DispatchDocNo);
        Put("dispatch_through", details.DispatchThrough);
        Put("destination", details.Destination);
        Put("carrier_name", details.CarrierName);
        Put("lr_number", details.LrNumber);
        Put("lr_date", details.LrDate);
        Put("vehicle_number", details.VehicleNumber);
        Put("buyers_order_number", details.BuyersOrderNumber);
        Put("buyers_order_date", details.BuyersOrderDate);
        Put("payment_terms", details.PaymentTerms);
        Put("other_references", details.OtherReferences);
        Put("terms_of_delivery", details.TermsOfDelivery);
        Put("eway_bill_number", details.EwayBillNumber);
        Put("eway_bill_date", details.EwayBillDate);
        Put("eway_doc_type", details.EwayDocType);
        Put("eway_sub_type", details.EwaySubType);
        Put("eway_distance_km", details.EwayDistanceKm);
        Put("eway_transport_mode", details.EwayTransportMode);
        Put("eway_transporter_name", details.EwayTransporterName);
        Put("eway_transporter_id", details.EwayTransporterId);
        Put("eway_doc_no", details.EwayDocNo);
        Put("eway_vehicle_number", details.EwayVehicleNumber);
        Put("eway_vehicle_type", details.EwayVehicleType);
        Put("eway_consignor_place", details.EwayConsignorPlace);
        Put("eway_consignor_pincode", details.EwayConsignorPincode);
        Put("eway_consignee_place", details.EwayConsigneePlace);
        Put("eway_consignee_pincode", details.EwayConsigneePincode);
        Put("irn", details.Irn);
        Put("irn_ack_no", details.IrnAckNo);
        Put("irn_ack_date", details.IrnAckDate);
        Put("irn_qr_code", details.IrnQrCode);
        if (details.IrnCancelled == true) snapshot["irn_cancelled"] = true;
        Put("irn_cancel_date", details.IrnCancelDate);
        Put("irn_cancel_reason", details.IrnCancelReason);
        Put("irn_irp_source", details.IrnIrpSource);
        if (details.BillAllocations.Count > 0)
            snapshot["bill_allocations"] = details.BillAllocations;
        return snapshot;
    }

    internal static void ReadItem(XElement node, VoucherInventoryEntry item, Dictionary<string, string>? hsnCache)
    {
        var billed = Value(node, "BILLEDQTY");
        var actual = Value(node, "ACTUALQTY");
        item.BilledQuantity = ReadQuantity(billed);
        item.ActualQuantity = ReadQuantity(actual);
        item.BilledUnit = QuantityUnit(billed);
        item.ActualUnit = QuantityUnit(actual);
        item.Unit = Value(node, "UNIT", "DSPVCHUNIT") ?? QuantityUnit(actual) ?? item.BilledUnit ?? item.Unit;
        var rate = Value(node, "RATE", "DSPVCHRATE");
        var separator = rate?.IndexOf('/') ?? -1;
        if (separator >= 0) item.RateUnit = rate![(separator + 1)..].Trim();
        item.DiscountPercent = Math.Abs(Number(Value(node, "DISCOUNT", "DSPVCHDISCOUNT")) ?? item.DiscountPercent);
        var hsn = Value(node, "GSTHSNNAME", "HSNCODE", "HSN") ?? item.HsnCode;
        if (!IsHsn(hsn) && hsnCache != null && hsnCache.TryGetValue(item.StockItemName, out var fromMaster)) hsn = fromMaster;
        item.HsnCode = IsHsn(hsn) ? hsn : null;
        item.Taxability = Value(node, "GSTOVRDNTAXABILITY", "TAXABILITY") ?? item.Taxability;
        item.InvoiceTaxRate = ReadGstRate(node, item.Taxability, item);
        if (string.Equals(Value(node, "ISGSTASSESSABLEVALUEOVERRIDDEN"), "Yes", StringComparison.OrdinalIgnoreCase)
            && Number(Value(node, "GSTOVRDNASSESSABLEVALUE")) is decimal taxable)
            item.InvoiceTaxableValue = Math.Abs(taxable);

        var descLines = node.Elements("BASICUSERDESCRIPTION.LIST").Elements("BASICUSERDESCRIPTION")
            .Select(d => d.Value.Trim()).Where(d => d.Length > 0).ToList();
        if (descLines.Count > 0) item.ItemDescription = string.Join(", ", descLines);

        var batchNode = node.Elements("BATCHALLOCATIONS.LIST").FirstOrDefault();
        if (batchNode != null)
        {
            var godown = Value(batchNode, "GODOWNNAME");
            if (!string.IsNullOrWhiteSpace(godown) && !godown.Equals("Not Applicable", StringComparison.OrdinalIgnoreCase))
                item.GodownName = godown;
            var batch = Value(batchNode, "BATCHNAME");
            if (!string.IsNullOrWhiteSpace(batch) && !batch.Equals("Not Applicable", StringComparison.OrdinalIgnoreCase))
                item.BatchName = batch;
        }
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

    private static string? NullIfBlank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static string? ParseTallyIsoDate(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var s = raw.Trim();
        if (DateTime.TryParseExact(s, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var dt))
            return dt.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        if (DateTime.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
            return parsed.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        return null;
    }

    private static string? Value(XElement element, params string[] names)
    {
        foreach (var name in names)
        {
            var el = element.Elements().FirstOrDefault(e => e.Name.LocalName.Equals(name, StringComparison.OrdinalIgnoreCase));
            var value = el?.Value.Trim();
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

    private static decimal? ReadGstRate(XElement node, string? taxability, VoucherInventoryEntry? item = null)
    {
        if (taxability?.ToUpperInvariant() is "NIL RATED" or "EXEMPT" or "NON GST" or "NON-GST") return 0;
        var rates = node.Descendants("RATEDETAILS.LIST")
            .Select(rate => (Duty: Value(rate, "GSTRATEDUTYHEAD")?.ToUpperInvariant(),
                Rate: Number(Value(rate, "GSTRATE", "RATEOFTAXCALCULATION")))).ToList();
        var integrated = rates.FirstOrDefault(r => r.Duty is "IGST" or "INTEGRATED TAX" && r.Rate > 0).Rate;
        var central = rates.FirstOrDefault(r => r.Duty is "CGST" or "CENTRAL TAX" && r.Rate.HasValue).Rate;
        var state = rates.FirstOrDefault(r =>
            r.Duty is "SGST" or "UTGST" or "SGST/UTGST" or "STATE TAX" or "UT TAX" or "STATE/UT TAX" && r.Rate.HasValue).Rate;
        if (item != null)
        {
            item.IgstRate = integrated;
            item.CgstRate = central;
            item.SgstRate = state;
        }
        return integrated ?? (central.HasValue && state.HasValue ? central + state : null) ?? Number(Value(node, "GSTRATE"));
    }
}
