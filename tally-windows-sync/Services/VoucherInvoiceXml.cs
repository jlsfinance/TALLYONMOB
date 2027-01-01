using System.Globalization;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using TallySyncApp.Models;

namespace TallySyncApp.Services;

internal static class VoucherInvoiceXml
{
    internal static string ReadPartyName(XElement voucher)
    {
        // Invoices can contain an empty PARTYLEDGERNAME even when PARTYNAME is present.
        foreach (var tag in new[] { "PARTYLEDGERNAME", "PARTYNAME", "DSPVCHPARTY", "PARTYMAILINGNAME" })
        {
            var value = voucher.Element(tag)?.Value.Trim();
            if (!string.IsNullOrEmpty(value)) return value;
        }
        return string.Empty;
    }

    internal const string PartyFetch =
        "PARTYNAME, PARTYGSTIN, STATENAME, PLACEOFSUPPLY, PARTYPINCODE, COUNTRYOFRESIDENCE, PARTYMAILINGNAME, GSTREGISTRATIONTYPE, ADDRESS.LIST, " +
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
        "ISCANCELLED, ISOPTIONAL, ISPOSTDATED, EFFECTIVEDATE, VOUCHERNUMBERSERIES, ENTEREDBY, ALTEREDBY, CMPGSTIN, " +
        "ORIGINALVCHNUMBER, ORIGINALVCHDATE, GSTNATUREOFRETURN, ISREVERSECHARGEAPPLICABLE, ISECOMMERCESUPPLY, ECOMMERCEGSTIN, GSTSUPPLYTYPE, " +
        "SHIPPINGBILLNO, SHIPPINGBILLDATE, PORTCODE, LUTNUMBER, LUTDATEOFISSUE, LUTEXPIRYDATE, BONDNUMBER, BILLOFENTRYNO, BILLOFENTRYDATE, " +
        "DISPATCHFROMNAME, DISPATCHFROMPLACE, DISPATCHFROMSTATENAME, DISPATCHFROMPINCODE, BILLTOPLACE, SHIPTOPLACE, " +
        "ALLLEDGERENTRIES.INVENTORYALLOCATIONS.*, ALLINVENTORYENTRIES.*, ALLINVENTORYENTRIES.MRPRATE, ALLINVENTORYENTRIES.GSTHSNNAME, ALLINVENTORYENTRIES.BASICUSERDESCRIPTION, " +
        "ALLINVENTORYENTRIES.RATEDETAILS.GSTRATEDUTYHEAD, ALLINVENTORYENTRIES.RATEDETAILS.GSTRATE, " +
        "ALLINVENTORYENTRIES.BATCHALLOCATIONS.GODOWNNAME, ALLINVENTORYENTRIES.BATCHALLOCATIONS.BATCHNAME, " +
        "ALLINVENTORYENTRIES.BATCHALLOCATIONS.MFDON, ALLINVENTORYENTRIES.BATCHALLOCATIONS.EXPIRYPERIOD, " +
        "ALLINVENTORYENTRIES.BATCHALLOCATIONS.TRACKINGNUMBER, ALLINVENTORYENTRIES.BATCHALLOCATIONS.ORDERNO, " +
        "ALLINVENTORYENTRIES.CATEGORYALLOCATIONS.*, " +
        "ALLLEDGERENTRIES.BANKALLOCATIONS.*, LEDGERENTRIES.BANKALLOCATIONS.*, " +
        "ALLLEDGERENTRIES.CATEGORYALLOCATIONS.*, LEDGERENTRIES.CATEGORYALLOCATIONS.*, " +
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

        var bills = voucher.Elements("EWAYBILLDETAILS.LIST");
        var ewb = bills
            .FirstOrDefault(x => !string.IsNullOrWhiteSpace(Value(x, "BILLNUMBER"))
                || !string.IsNullOrWhiteSpace(Value(x, "DOCUMENTTYPE")))
            ?? bills.FirstOrDefault(x => x.Descendants().Any(y => !y.HasElements && !string.IsNullOrWhiteSpace(y.Value)));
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
                details.EwayDocDate = ParseTallyIsoDate(Value(tr, "DOCUMENTDATE"));
                details.EwayVehicleNumber = Value(tr, "VEHICLENUMBER");
                details.EwayVehicleType = Value(tr, "VEHICLETYPE");
                details.LrNumber ??= details.EwayDocNo;
                details.LrDate ??= details.EwayDocDate;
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
        details.CompanyGstin = Value(voucher, "CMPGSTIN");

        // Credit / Debit note origin & GST statutory / RCM / E-Commerce / Export / Import
        details.OriginalInvoiceNumber = Value(voucher, "ORIGINALVCHNUMBER");
        details.OriginalInvoiceDate = ParseTallyIsoDate(Value(voucher, "ORIGINALVCHDATE"));
        details.GstNatureOfReturn = CleanOptional(Value(voucher, "GSTNATUREOFRETURN"));
        if (IsYes(voucher, "ISREVERSECHARGEAPPLICABLE")) details.IsReverseCharge = true;
        if (IsYes(voucher, "ISECOMMERCESUPPLY")) details.IsEcommerceSupply = true;
        details.EcommerceGstin = CleanOptional(Value(voucher, "ECOMMERCEGSTIN"));
        details.GstSupplyType = CleanOptional(Value(voucher, "GSTSUPPLYTYPE"));
        details.ShippingBillNo = CleanOptional(Value(voucher, "SHIPPINGBILLNO"));
        details.ShippingBillDate = ParseTallyIsoDate(Value(voucher, "SHIPPINGBILLDATE"));
        details.PortCode = CleanOptional(Value(voucher, "PORTCODE"));
        details.LutNumber = CleanOptional(Value(voucher, "LUTNUMBER"));
        details.LutDate = ParseTallyIsoDate(Value(voucher, "LUTDATEOFISSUE"));
        details.LutExpiryDate = ParseTallyIsoDate(Value(voucher, "LUTEXPIRYDATE"));
        details.BondNumber = CleanOptional(Value(voucher, "BONDNUMBER"));
        details.BillOfEntryNo = CleanOptional(Value(voucher, "BILLOFENTRYNO"));
        details.BillOfEntryDate = ParseTallyIsoDate(Value(voucher, "BILLOFENTRYDATE"));

        details.DispatchFromName = CleanOptional(Value(voucher, "DISPATCHFROMNAME"));
        details.DispatchFromPlace = CleanOptional(Value(voucher, "DISPATCHFROMPLACE"));
        details.DispatchFromState = CleanOptional(Value(voucher, "DISPATCHFROMSTATENAME"));
        details.DispatchFromPincode = CleanOptional(Value(voucher, "DISPATCHFROMPINCODE"));
        details.BillToPlace = CleanOptional(Value(voucher, "BILLTOPLACE"));
        details.ShipToPlace = CleanOptional(Value(voucher, "SHIPTOPLACE"));

        if (IsYes(voucher, "ISCANCELLED")) details.IsCancelled = true;
        if (IsYes(voucher, "ISOPTIONAL")) details.IsOptional = true;
        if (IsYes(voucher, "ISPOSTDATED")) details.IsPostDated = true;
        details.EffectiveDate = ParseTallyIsoDate(Value(voucher, "EFFECTIVEDATE"));
        details.VoucherNumberSeries = CleanOptional(Value(voucher, "VOUCHERNUMBERSERIES"));
        details.EnteredBy = CleanOptional(Value(voucher, "ENTEREDBY"));
        details.AlteredBy = CleanOptional(Value(voucher, "ALTEREDBY"));

        // Bill-by-bill, bank & cost centre allocations on face ledger entries (deduplicated)
        details.BillAllocations.Clear();
        details.BankAllocations.Clear();
        details.CostCentreAllocations.Clear();
        var seenBills = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenBanks = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var seenCostCentres = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var le in voucher.Elements("LEDGERENTRIES.LIST").Concat(voucher.Elements("ALLLEDGERENTRIES.LIST")))
        {
            var ledgerName = Value(le, "LEDGERNAME") ?? "";
            foreach (var ba in le.Elements("BILLALLOCATIONS.LIST"))
            {
                var billType = CleanOptional(Value(ba, "BILLTYPE"));
                var billName = CleanOptional(Value(ba, "NAME")) ?? billType;
                if (string.IsNullOrWhiteSpace(billName)) continue;
                billType ??= "New Ref";
                var creditPeriod = CleanOptional(Value(ba, "BILLCREDITPERIOD"));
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

            foreach (var bankNode in le.Elements("BANKALLOCATIONS.LIST"))
            {
                var row = ReadBankAllocationRow(bankNode, ledgerName);
                if (row == null) continue;
                var key = $"{ledgerName}|{row.GetValueOrDefault("transaction_type")}|{row.GetValueOrDefault("instrument_number")}|{row.GetValueOrDefault("bank_name")}|{row.GetValueOrDefault("amount")}";
                if (seenBanks.Add(key)) details.BankAllocations.Add(row);
            }

            foreach (var catNode in le.Elements("CATEGORYALLOCATIONS.LIST"))
            {
                var category = CleanOptional(Value(catNode, "CATEGORY"));
                foreach (var ccNode in catNode.Elements("COSTCENTREALLOCATIONS.LIST"))
                {
                    var ccName = CleanOptional(Value(ccNode, "NAME"));
                    if (string.IsNullOrWhiteSpace(ccName)) continue;
                    var amt = Math.Abs(Number(Value(ccNode, "AMOUNT")) ?? 0m);
                    var key = $"{ledgerName}|{category}|{ccName}|{amt:0.00}";
                    if (!seenCostCentres.Add(key)) continue;
                    var row = new Dictionary<string, object>
                    {
                        ["ledger_name"] = ledgerName,
                        ["cost_centre"] = ccName,
                        ["amount"] = amt
                    };
                    if (!string.IsNullOrWhiteSpace(category)) row["category"] = category;
                    details.CostCentreAllocations.Add(row);
                }
            }
        }
    }

    internal static void ReadLedgerEntryAllocations(XElement lNode, VoucherLedgerEntry entry)
    {
        var seenBills = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var bNode in lNode.Elements("BILLALLOCATIONS.LIST"))
        {
            var billType = CleanOptional(Value(bNode, "BILLTYPE"));
            var billName = CleanOptional(Value(bNode, "NAME")) ?? billType;
            var amt = Number(Value(bNode, "AMOUNT")) ?? 0m;
            if (string.IsNullOrWhiteSpace(billName) && amt == 0m) continue;
            billName ??= "Unknown Ref";
            var key = $"{billName}|{billType}|{Math.Abs(amt):0.00}";
            if (!seenBills.Add(key)) continue;
            entry.BillAllocations.Add(new BillAllocation
            {
                Name = billName,
                BillType = billType ?? "New Ref",
                Amount = Math.Abs(amt),
                BillCreditPeriod = CleanOptional(Value(bNode, "BILLCREDITPERIOD")),
                IsAdvance = string.Equals(billType, "Advance", StringComparison.OrdinalIgnoreCase)
            });
        }

        var seenBanks = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var bankNode in lNode.Elements("BANKALLOCATIONS.LIST"))
        {
            var txType = CleanOptional(Value(bankNode, "TRANSACTIONTYPE"));
            var instNo = CleanOptional(Value(bankNode, "INSTRUMENTNUMBER"));
            var bankName = CleanOptional(Value(bankNode, "BANKNAME"));
            var favouring = CleanOptional(Value(bankNode, "PAYMENTFAVOURING") ?? Value(bankNode, "TRANSACTIONNAME"));
            var ifsc = CleanOptional(Value(bankNode, "IFSCODE", "IFSC"));
            var acct = CleanOptional(Value(bankNode, "ACCOUNTNUMBER", "BANKACNO"));
            if (txType == null && instNo == null && bankName == null && favouring == null && ifsc == null && acct == null)
                continue;
            var amt = Math.Abs(Number(Value(bankNode, "AMOUNT")) ?? 0m);
            var key = $"{txType}|{instNo}|{bankName}|{amt:0.00}";
            if (!seenBanks.Add(key)) continue;
            var instDate = TallyDateParser.ParseOrNull(Value(bankNode, "INSTRUMENTDATE") ?? Value(bankNode, "DATE"));
            entry.BankAllocations.Add(new BankAllocation
            {
                BankPartyName = favouring,
                TransactionType = txType,
                InstrumentDate = instDate,
                InstrumentNumber = instNo,
                Amount = amt,
                BankName = bankName,
                IfscCode = ifsc,
                AccountNumber = acct
            });
        }
    }

    private static Dictionary<string, object>? ReadBankAllocationRow(XElement bankNode, string ledgerName)
    {
        var txType = CleanOptional(Value(bankNode, "TRANSACTIONTYPE"));
        var instNo = CleanOptional(Value(bankNode, "INSTRUMENTNUMBER"));
        var instDate = ParseTallyIsoDate(Value(bankNode, "INSTRUMENTDATE") ?? Value(bankNode, "DATE"));
        var bankName = CleanOptional(Value(bankNode, "BANKNAME"));
        var favouring = CleanOptional(Value(bankNode, "PAYMENTFAVOURING") ?? Value(bankNode, "TRANSACTIONNAME"));
        var cross = CleanOptional(Value(bankNode, "CHEQUECROSSCOMMENT"));
        var ifsc = CleanOptional(Value(bankNode, "IFSCODE", "IFSC"));
        var acct = CleanOptional(Value(bankNode, "ACCOUNTNUMBER", "BANKACNO"));
        var transferMode = CleanOptional(Value(bankNode, "TRANSFERMODE"));
        if (txType == null && instNo == null && bankName == null && favouring == null && ifsc == null && acct == null && transferMode == null)
            return null;
        var row = new Dictionary<string, object>
        {
            ["ledger_name"] = ledgerName,
            ["amount"] = Math.Abs(Number(Value(bankNode, "AMOUNT")) ?? 0m)
        };
        if (txType != null) row["transaction_type"] = txType;
        if (instNo != null) row["instrument_number"] = instNo;
        if (instDate != null) row["instrument_date"] = instDate;
        if (bankName != null) row["bank_name"] = bankName;
        if (favouring != null) row["payment_favouring"] = favouring;
        if (cross != null) row["cheque_cross_comment"] = cross;
        if (ifsc != null) row["ifsc_code"] = ifsc;
        if (acct != null) row["account_number"] = acct;
        if (transferMode != null) row["transfer_mode"] = transferMode;
        return row;
    }

    internal static void ApplyTopLevelVoucherFields(Voucher v)
    {
        var d = v.InvoiceDetails;
        v.ReferenceNumber = NullIfBlank(d.ReferenceNumber);
        v.ReferenceDate = NullIfBlank(d.ReferenceDate);
        v.PartyGstin = NullIfBlank(d.PartyGstin);
        v.CompanyGstin = NullIfBlank(d.CompanyGstin);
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
        v.IsCancelled = d.IsCancelled == true;
        v.IsOptional = d.IsOptional == true;
        v.IsPostDated = d.IsPostDated == true;
        v.EffectiveDate = NullIfBlank(d.EffectiveDate);

        var primaryBank = d.BankAllocations.FirstOrDefault();
        if (primaryBank != null)
        {
            v.BankName = primaryBank.TryGetValue("bank_name", out var bn) ? bn?.ToString()
                : primaryBank.TryGetValue("ledger_name", out var ln) ? ln?.ToString() : null;
            v.BankIfsc = primaryBank.TryGetValue("ifsc_code", out var ifsc) ? ifsc?.ToString() : null;
            v.BankAccountNumber = primaryBank.TryGetValue("account_number", out var acct) ? acct?.ToString() : null;
            v.BankInstrumentNumber = primaryBank.TryGetValue("instrument_number", out var inst) ? inst?.ToString() : null;
            v.BankInstrumentDate = primaryBank.TryGetValue("instrument_date", out var dt) ? dt?.ToString() : null;
        }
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
        Put("company_gstin", details.CompanyGstin);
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
        Put("original_invoice_number", details.OriginalInvoiceNumber);
        Put("original_invoice_date", details.OriginalInvoiceDate);
        Put("gst_nature_of_return", details.GstNatureOfReturn);
        if (details.IsReverseCharge == true) snapshot["is_reverse_charge"] = true;
        if (details.IsEcommerceSupply == true) snapshot["is_ecommerce_supply"] = true;
        Put("ecommerce_gstin", details.EcommerceGstin);
        Put("gst_supply_type", details.GstSupplyType);
        Put("shipping_bill_no", details.ShippingBillNo);
        Put("shipping_bill_date", details.ShippingBillDate);
        Put("port_code", details.PortCode);
        Put("lut_number", details.LutNumber);
        Put("lut_date", details.LutDate);
        Put("lut_expiry_date", details.LutExpiryDate);
        Put("bond_number", details.BondNumber);
        Put("bill_of_entry_no", details.BillOfEntryNo);
        Put("bill_of_entry_date", details.BillOfEntryDate);
        Put("dispatch_from_name", details.DispatchFromName);
        Put("dispatch_from_place", details.DispatchFromPlace);
        Put("dispatch_from_state", details.DispatchFromState);
        Put("dispatch_from_pincode", details.DispatchFromPincode);
        Put("bill_to_place", details.BillToPlace);
        Put("ship_to_place", details.ShipToPlace);
        if (details.IsCancelled == true) snapshot["is_cancelled"] = true;
        if (details.IsOptional == true) snapshot["is_optional"] = true;
        if (details.IsPostDated == true) snapshot["is_post_dated"] = true;
        Put("effective_date", details.EffectiveDate);
        Put("voucher_number_series", details.VoucherNumberSeries);
        Put("entered_by", details.EnteredBy);
        Put("altered_by", details.AlteredBy);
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
        Put("eway_doc_date", details.EwayDocDate);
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
        if (details.BankAllocations.Count > 0)
            snapshot["bank_allocations"] = details.BankAllocations;
        if (details.CostCentreAllocations.Count > 0)
            snapshot["cost_centre_allocations"] = details.CostCentreAllocations;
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
        item.MrpRate = Number(Value(node, "MRPRATE")?.Split('/')[0]);
        item.DiscountPercent = Math.Abs(Number(Value(node, "DISCOUNT", "DSPVCHDISCOUNT")) ?? item.DiscountPercent);
        var hsn = Value(node, "GSTHSNNAME", "HSNCODE", "HSN") ?? item.HsnCode;
        if (!IsHsn(hsn) && hsnCache != null && hsnCache.TryGetValue(item.StockItemName, out var fromMaster)) hsn = fromMaster;
        item.HsnCode = IsHsn(hsn) ? hsn : null;
        item.Taxability = Value(node, "GSTOVRDNTAXABILITY", "TAXABILITY") ?? item.Taxability;
        item.InvoiceTaxRate = ReadGstRate(node, item.Taxability, item);
        item.UsesMasterGst = string.Equals(Value(node, "GSTRATEINFERAPPLICABILITY"), "As per Masters/Company", StringComparison.OrdinalIgnoreCase)
            && string.Equals(item.Taxability, "Taxable", StringComparison.OrdinalIgnoreCase)
            && !node.Descendants("GSTRATE").Any(e => !string.IsNullOrWhiteSpace(e.Value))
            && !node.Descendants("RATEOFTAXCALCULATION").Any(e => !string.IsNullOrWhiteSpace(e.Value));
        if (string.Equals(Value(node, "ISGSTASSESSABLEVALUEOVERRIDDEN"), "Yes", StringComparison.OrdinalIgnoreCase)
            && Number(Value(node, "GSTOVRDNASSESSABLEVALUE")) is decimal taxable)
            item.InvoiceTaxableValue = Math.Abs(taxable);
        if (item.CessRate is > 0m)
        {
            var cessBase = item.InvoiceTaxableValue ?? item.Amount;
            if (cessBase > 0m)
                item.CessAmount = Math.Round(cessBase * item.CessRate.Value / 100m, 2, MidpointRounding.AwayFromZero);
        }

        var descLines = node.Elements("BASICUSERDESCRIPTION.LIST").Elements("BASICUSERDESCRIPTION")
            .Select(d => d.Value.Trim()).Where(d => d.Length > 0).ToList();
        if (descLines.Count > 0) item.ItemDescription = string.Join("\n", descLines);

        var batchNode = node.Elements("BATCHALLOCATIONS.LIST").FirstOrDefault();
        if (batchNode != null)
        {
            item.GodownName = CleanOptional(Value(batchNode, "GODOWNNAME"));
            item.BatchName = CleanOptional(Value(batchNode, "BATCHNAME"));
            item.MfgDate = ParseTallyIsoDate(Value(batchNode, "MFDON"));
            item.ExpiryDate = ParseTallyIsoDate(Value(batchNode, "EXPIRYPERIOD")) ?? CleanOptional(Value(batchNode, "EXPIRYPERIOD"));
            item.TrackingNumber = CleanOptional(Value(batchNode, "TRACKINGNUMBER"));
            item.OrderNumber = CleanOptional(Value(batchNode, "ORDERNO"));
        }

        var ccNames = node.Elements("CATEGORYALLOCATIONS.LIST")
            .Elements("COSTCENTREALLOCATIONS.LIST")
            .Select(c => CleanOptional(Value(c, "NAME")))
            .Where(n => !string.IsNullOrWhiteSpace(n))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        if (ccNames.Count > 0) item.CostCentre = string.Join(", ", ccNames);
        ReadRaiDetails(node,item);
        if (item.PrintFields == null && !node.Ancestors("VOUCHER").Any(v => v.Elements("RAI_DESIGNCODE").Any(d => !string.IsNullOrWhiteSpace(d.Value))))
            ReadGarmentUdf(node,item);
    }

    // Tally exports the print report's design and size as two indexed UDF lists.
    // Match both IDs on the same stock row. Never join repeated stock names.
    private static void ReadGarmentUdf(XElement node, VoucherInventoryEntry item)
    {
        string? Field(string name, string index)
        {
            bool Matches(XElement e, string key) => e.Name.LocalName == "UDF_" + key ||
                (e.Name.NamespaceName == "TallyUDF" && e.Name.LocalName == key);
            var lists = node.Elements().Where(e => Matches(e,name+".LIST")).ToArray();
            if (lists.Length != 1 || (string?)lists[0].Attribute("INDEX") != index) return null;
            var fields = lists[0].Elements().Where(e => Matches(e,name)).ToArray();
            return fields.Length == 1 ? CleanOptional(fields[0].Value) : null;
        }
        var design = Field("UDERPRODUCT","6050");
        if (string.IsNullOrWhiteSpace(design)) return;
        var size = Field("UDERNAME","7050");
        if (string.IsNullOrWhiteSpace(size) || item.DiscountPercent is < 0 or > 100) return;
        var qty = Math.Abs(item.BilledQuantity ?? item.Quantity);
        var rate = Math.Abs(item.Rate);
        var net = Math.Round(rate * (100 - item.DiscountPercent) / 100, 2, MidpointRounding.AwayFromZero);
        if (qty <= 0 || rate <= 0 || Math.Round(net * qty, 2, MidpointRounding.AwayFromZero) != Math.Abs(item.Amount)) return;
        SetGarmentFields(item,design,size,net);
    }

    private static void SetGarmentFields(VoucherInventoryEntry item,string design,string size,decimal net)
    {
        var formatted = net.ToString("0.00",CultureInfo.InvariantCulture);
        var text = $"Design: {design} | Size (cm): {size} | Net rate: {formatted}";
        item.ItemDescription = string.IsNullOrWhiteSpace(item.ItemDescription) ? text : item.ItemDescription + "\n" + text;
        item.PrintFields = new Dictionary<string,string> {
            ["format"]="rai-v1", ["design"]=design, ["size_cm"]=size, ["net_rate"]=formatted
        };
    }

    // Only bind extensions within the same real stock row, never by report position.
    // Accounting vouchers can keep stock inside ledger allocations. Prefer the
    // native inventory list when both views of the same postings are exported.
    internal static IEnumerable<XElement> StockNodes(XElement voucher, IEnumerable<XElement> native)
    {
        var rows = native.ToList();
        if (rows.Any(r => !string.IsNullOrWhiteSpace(r.Element("STOCKITEMNAME")?.Value)
            || !string.IsNullOrWhiteSpace(r.Element("DSPVCHITEMNAME")?.Value)
            || !string.IsNullOrWhiteSpace(r.Element("ITEMNAME")?.Value))) return rows;
        var allocations = voucher.Elements().Where(l => l.Name.LocalName is "ALLLEDGERENTRIES.LIST" or "LEDGERENTRIES.LIST")
            .SelectMany(l => l.Elements("INVENTORYALLOCATIONS.LIST"))
            .Where(r => !string.IsNullOrWhiteSpace(r.Element("STOCKITEMNAME")?.Value)).ToList();
        return allocations.Count > 0 ? allocations : rows;
    }

    private static readonly string[] RaiNames = "HSNACS GSTRATE DESIGNCODE SIZEINCM QTYINPIECES RATE DISCOUNT NETRATE TAXABLEVALUE".Split(' ');

    internal static List<VoucherInventoryEntry> ReadFlatRows(XElement report)
    {
        var fields = report.Elements().Where(e => e.Name.LocalName.StartsWith("RAI_", StringComparison.Ordinal)).ToArray();
        var result = new List<VoucherInventoryEntry>();
        if (fields.Length == 0 || fields.Length % RaiNames.Length != 0)
            throw new System.IO.InvalidDataException("Incomplete RAI report.");
        foreach (var group in fields.Chunk(RaiNames.Length))
        {
            if (!group.Select(f => f.Name.LocalName).SequenceEqual(RaiNames.Select(n => "RAI_" + n)) || group.Any(f => f.HasElements))
                throw new System.IO.InvalidDataException("Ambiguous RAI row order.");
            decimal Read(int i) => decimal.TryParse(group[i].Value.Trim(), NumberStyles.AllowDecimalPoint,
                CultureInfo.InvariantCulture, out var n) ? n : throw new System.IO.InvalidDataException("Invalid RAI number.");
            var item = new VoucherInventoryEntry {
                StockItemName = group[2].Value.Trim(), Quantity = Read(4), BilledQuantity = Read(4),
                Rate = Read(5), Amount = Read(8), Unit = "Pcs", BilledUnit = "Pcs"
            };
            ReadRaiDetails(new XElement("ROW",group), item);
            item.TaxRate = item.InvoiceTaxRate;
            result.Add(item);
        }
        return result;
    }

    internal static void CompleteStock(XElement voucher, List<VoucherInventoryEntry> items)
    {
        // Never associate a standalone report by filename, voucher number or batch position.
        if (voucher.Elements("RAI_DESIGNCODE").Any(x => !string.IsNullOrWhiteSpace(x.Value)))
        {
            if (voucher.Name != "VOUCHER" ||
                !new[] { "GUID", "MASTERID", "ALTERID" }.Any(k => !string.IsNullOrWhiteSpace(voucher.Element(k)?.Value))
                || voucher.Descendants("RAI_DESIGNCODE").Any(d => d.Parent != voucher))
                throw new System.IO.InvalidDataException("Missing or ambiguous RAI voucher identity.");
            var rows = ReadFlatRows(voucher);
            if (items.Count == 0)
            {
                var taxable = rows.Sum(r => r.Amount);
                var party = voucher.Element("PARTYLEDGERNAME")?.Value.Trim();
                if (taxable <= 0 || !voucher.Elements().Any(l => (l.Name.LocalName is "ALLLEDGERENTRIES.LIST" or "LEDGERENTRIES.LIST")
                    && !string.IsNullOrWhiteSpace(l.Element("LEDGERNAME")?.Value)
                    && !string.Equals(l.Element("LEDGERNAME")?.Value.Trim(),party,StringComparison.OrdinalIgnoreCase)
                    && decimal.TryParse(l.Element("AMOUNT")?.Value, NumberStyles.Number, CultureInfo.InvariantCulture,out var amt)
                    && Math.Abs(amt) == taxable))
                    throw new System.IO.InvalidDataException("RAI taxable total does not match a voucher ledger.");
                items.AddRange(rows);
            }
            else
            {
                if (items.Count != rows.Count) throw new System.IO.InvalidDataException("RAI row count mismatch.");
                var groups = voucher.Elements().Where(e => e.Name.LocalName.StartsWith("RAI_", StringComparison.Ordinal)).Chunk(RaiNames.Length);
                int index = 0;
                foreach (var group in groups) ReadRaiDetails(new XElement("ROW",group),items[index++]);
            }
        }
        CheckPrintCoverage(voucher, items);
    }

    internal static void CheckPrintCoverage(XElement voucher, IEnumerable<VoucherInventoryEntry> items)
    {
        var designs = voucher.Descendants().Count(x => x.Name.LocalName == "RAI_DESIGNCODE" && !string.IsNullOrWhiteSpace(x.Value));
        if (designs > 0 && designs != items.Count(x => x.PrintFields != null))
            throw new System.IO.InvalidDataException("Unmatched RAI stock lines. Check inventory export.");
    }

    internal static string PrintFetch(string? companyName)
    {
        if (string.IsNullOrWhiteSpace(companyName)) return "";
        return ", ALLINVENTORYENTRIES.RAI_HSNACS, ALLINVENTORYENTRIES.RAI_GSTRATE, " +
            "ALLINVENTORYENTRIES.RAI_DESIGNCODE, ALLINVENTORYENTRIES.RAI_SIZEINCM, " +
            "ALLINVENTORYENTRIES.RAI_QTYINPIECES, ALLINVENTORYENTRIES.RAI_RATE, " +
            "ALLINVENTORYENTRIES.RAI_DISCOUNT, ALLINVENTORYENTRIES.RAI_NETRATE, ALLINVENTORYENTRIES.RAI_TAXABLEVALUE, " +
            string.Join(", ", RaiNames.Select(n => "RAI_" + n));
    }

    // Shared by the short-lived fast extractors and the regular connector, for this process only.
    private sealed class PrintSupport
    {
        internal readonly System.Threading.SemaphoreSlim Probe = new(1, 1);
        internal volatile int Mode; // 0 unknown, 1 standard, 2 RAI
    }

    private static readonly System.Collections.Concurrent.ConcurrentDictionary<(string, string), PrintSupport>
        PrintModes = new();

    internal static async Task<XDocument?> ReadCollectionAsync(string request, string? companyName,
        Func<string, Task<XDocument?>> send, string endpoint, System.Threading.CancellationToken ct = default)
    {
        var extra = PrintFetch(companyName);
        if (extra.Length == 0 || !request.Contains(extra + "</FETCH>")) return await send(request);
        var key = (endpoint.TrimEnd('/').ToUpperInvariant().Replace("LOCALHOST", "127.0.0.1"),
                   companyName!.Trim().ToUpperInvariant());
        var support = PrintModes.GetOrAdd(key, _ => new PrintSupport());
        var ordinary = request.Replace(extra + "</FETCH>", "</FETCH>");
        bool probing = support.Mode == 0;
        if (probing) await support.Probe.WaitAsync(ct);
        try
        {
            int mode = support.Mode;
            var doc = await send(mode == 1 ? ordinary : request);
            static bool Error(XDocument d) => d.Descendants().Any(e =>
                (e.Name.LocalName is "LINEERROR" or "ERRORMSG") && !string.IsNullOrWhiteSpace(e.Value))
                || d.Descendants("STATUS").Any(e => e.Parent?.Name.LocalName == "HEADER" && e.Value.Trim() == "0");
            static bool HasStock(XDocument d) => d.Descendants().Any(e =>
                e.Name.LocalName == "STOCKITEMNAME" && !string.IsNullOrWhiteSpace(e.Value)
                && e.Ancestors().Any(a => a.Name.LocalName is "VOUCHER" or "DSPVCH"));
            bool design = doc?.Descendants().Any(e => e.Name.LocalName == "RAI_DESIGNCODE"
                && !string.IsNullOrWhiteSpace(e.Value)) == true;
            if (doc != null && !Error(doc) && doc.Descendants().Any(e => e.Name.LocalName is "VOUCHER" or "DSPVCH"))
            {
                if (design) support.Mode = 2;
                else if (mode == 0 && HasStock(doc)) support.Mode = 1;
                return doc;
            }
            if (design || mode == 2)
            {
                if (doc != null && !Error(doc) && !design && doc.Descendants("COLLECTION").Any()) return doc;
                throw new System.IO.InvalidDataException("RAI response lacks a usable voucher collection.");
            }
            if (mode == 1)
            {
                if (doc == null || Error(doc)) throw new System.IO.InvalidDataException("Tally collection unavailable.");
                return doc;
            }
            // An unsupported FETCH may return an empty/error envelope. Retry the identical range.
            var standard = await send(ordinary);
            if (standard == null || Error(standard))
                throw new System.IO.InvalidDataException("Tally voucher collection unavailable after standard retry.");
            if (doc != null && HasStock(standard)) support.Mode = 1;
            return standard;
        }
        finally { if (probing) support.Probe.Release(); }
    }

    internal static void ReadRaiDetails(XElement node, VoucherInventoryEntry item)
    {
        var designs = node.Elements().Where(x => x.Name.LocalName == "RAI_DESIGNCODE").ToList();
        if (designs.Count == 0 || designs.All(x => string.IsNullOrWhiteSpace(x.Value))) return;
        string Field(string name)
        {
            var values = node.Elements().Where(x => x.Name.LocalName == "RAI_" + name).ToList();
            if (values.Count != 1 || string.IsNullOrWhiteSpace(values[0].Value))
                throw new System.IO.InvalidDataException("Incomplete or ambiguous RAI " + name);
            return values[0].Value.Trim();
        }
        decimal Number(string name) => decimal.TryParse(Field(name).TrimEnd('%').Trim(),
            NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var value)
            ? value : throw new System.IO.InvalidDataException("Invalid RAI " + name);
        var q=Number("QTYINPIECES");
        var rate=Number("RATE");
        var discount=Number("DISCOUNT");
        var net=Number("NETRATE");
        var taxable=Number("TAXABLEVALUE");
        var gst=Number("GSTRATE");
        var hsn=Field("HSNACS");
        if (string.IsNullOrWhiteSpace(item.StockItemName) || q<=0 || discount>100 || gst>100 ||
            Math.Round(rate*(100-discount)/100,2,MidpointRounding.AwayFromZero)!=net ||
            Math.Round(net*q,2,MidpointRounding.AwayFromZero)!=taxable ||
            Math.Abs(item.BilledQuantity ?? item.Quantity)!=q || Math.Abs(item.Rate)!=rate ||
            Math.Abs(item.Amount)!=taxable || (item.DiscountPercent!=0 && item.DiscountPercent!=discount) ||
            (item.InvoiceTaxRate ?? item.TaxRate ?? gst)!=gst ||
            (!string.IsNullOrWhiteSpace(item.HsnCode) && item.HsnCode!=hsn))
            throw new System.IO.InvalidDataException("RAI report and Tally stock line do not match.");
        SetGarmentFields(item, Field("DESIGNCODE"), Field("SIZEINCM"), net);
        item.HsnCode=hsn;
        item.InvoiceTaxRate=gst;
        item.DiscountPercent=discount;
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

    private static bool IsYes(XElement element, string tag) =>
        string.Equals(Value(element, tag), "Yes", StringComparison.OrdinalIgnoreCase);

    private static string? CleanOptional(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var clean = Regex.Replace(value, @"[\x00-\x1F\x7F]", "").Trim();
        if (string.IsNullOrWhiteSpace(clean) ||
            clean.Equals("Not Applicable", StringComparison.OrdinalIgnoreCase))
            return null;
        return clean;
    }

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
        var cess = rates.Where(r => r.Duty != null && r.Duty.Contains("CESS") && r.Rate is > 0).Select(r => r.Rate!.Value).DefaultIfEmpty(0m).Sum();
        if (item != null)
        {
            item.IgstRate = integrated;
            item.CgstRate = central;
            item.SgstRate = state;
            if (cess > 0m) item.CessRate = cess;
        }
        return integrated ?? (central.HasValue && state.HasValue ? central + state : null) ?? Number(Value(node, "GSTRATE"));
    }
}
