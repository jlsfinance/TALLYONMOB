using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using TallySyncApp.Models;

namespace TallySyncApp.Services;

/// <summary>Only collection objects are masters; CMPINFO/LEDGER is a numeric counter.</summary>
public static class LedgerMasterXml
{
    public const string LedgerFetch =
        "NAME, GUID, PARENT, OPENINGBALANCE, CLOSINGBALANCE, ADDRESS.LIST, MAILINGNAME, " +
        "LEDMAILINGDETAILS.LIST, LEDGSTREGDETAILS.LIST, LEDGERPHONE, LEDGERCONTACT, " +
        "LEDGEREMAIL, EMAIL, EMAILCC, LEDGERMOBILE, LEDGERFAX, WEBSITE, COUNTRYNAME, " +
        "COUNTRYOFRESIDENCE, LEDSTATENAME, PINCODE, GSTREGISTRATIONTYPE, PARTYGSTIN, " +
        "GSTREGISTRATIONNUMBER, PANNUMBER, INCOMETAXNUMBER, ISBILLWISEON, BILLCREDITPERIOD, " +
        "CREDITLIMIT, DESCRIPTION, NARRATION, PAYMENTDETAILS.LIST, LANGUAGENAME.LIST, " +
        "UDYAMREGNUMBER, MSMETYPE, ISCOSTCENTRESON, TDSDEDUCTEETYPE, BANKBRANCHNAME, SWIFTCODE, BSRCODE, " +
        "MASTERID, ALTERID";

    public static bool ValidIdentity(string? name, string? guid, string? parent, string? masterId, string? alterId) =>
        !string.IsNullOrWhiteSpace(name) && !string.IsNullOrWhiteSpace(guid) && !string.IsNullOrWhiteSpace(parent) &&
        long.TryParse(masterId?.Trim(), out var master) && master > 0 &&
        long.TryParse(alterId?.Trim(), out var alter) && alter >= 0;

    public static IReadOnlyList<XElement> Objects(XDocument document)
    {
        if (document.Descendants().Any(e => e.Name.LocalName == "LINEERROR"))
            throw new InvalidOperationException("Tally rejected the ledger export.");
        var collections = document.Descendants().Where(e => e.Name.LocalName == "COLLECTION" &&
            e.Ancestors().Any(a => a.Name.LocalName == "DATA")).ToList();
        if (collections.Count == 0)
            throw new InvalidOperationException("Tally ledger collection missing; master sync stopped.");
        var objects = collections.SelectMany(c => c.Elements().Where(e => e.Name.LocalName == "LEDGER")).ToList();
        var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var ledger in objects)
        {
            var name = ledger.Attribute("NAME")?.Value ?? ledger.Element("NAME")?.Value;
            var guid = ledger.Element("GUID")?.Value;
            if (!ValidIdentity(name, guid, ledger.Element("PARENT")?.Value,
                    ledger.Element("MASTERID")?.Value, ledger.Element("ALTERID")?.Value) || !ids.Add(guid!.Trim()))
                throw new InvalidOperationException("Incomplete/duplicate Tally ledger master; no placeholder will be uploaded.");
        }
        return objects;
    }

    public static string? ContactPhone(XElement ledger)
    {
        foreach (var field in new[] { "LEDGERMOBILE", "LEDGERPHONE", "PHONE", "LEDGERCONTACT" })
        {
            var value = ledger.Descendants(field).Select(e => e.Value.Trim())
                .FirstOrDefault(raw => WhatsAppMessageFormatter.ExtractPrimaryPhone(raw).Length != 0);
            if (value != null) return value;
        }
        return null;
    }

    public static Ledger ParseLedger(XElement ledgerElement)
    {
        static string? Val(XElement root, params string[] names)
        {
            foreach (var name in names)
            {
                var el = root.Elements().FirstOrDefault(e => e.Name.LocalName.Equals(name, StringComparison.OrdinalIgnoreCase))
                      ?? root.Descendants().FirstOrDefault(e => e.Name.LocalName.Equals(name, StringComparison.OrdinalIgnoreCase));
                var v = CleanText(el?.Value);
                if (!string.IsNullOrWhiteSpace(v)) return v;
            }
            return null;
        }

        static string? DirectVal(XElement root, string name) =>
            CleanText(root.Elements().FirstOrDefault(e => e.Name.LocalName.Equals(name, StringComparison.OrdinalIgnoreCase))?.Value);

        var name = (ledgerElement.Attributes().FirstOrDefault(a => a.Name.LocalName.Equals("NAME", StringComparison.OrdinalIgnoreCase))?.Value
            ?? DirectVal(ledgerElement, "NAME") ?? string.Empty).Trim();
        var guid = (DirectVal(ledgerElement, "GUID") ?? Val(ledgerElement, "GUID") ?? string.Empty).Trim();
        var parent = DirectVal(ledgerElement, "PARENT") ?? Val(ledgerElement, "PARENT");

        // Latest TallyPrime 4/5 stores mailing details inside LEDMAILINGDETAILS.LIST
        var mailingList = ledgerElement.Elements()
            .Where(e => e.Name.LocalName.Equals("LEDMAILINGDETAILS.LIST", StringComparison.OrdinalIgnoreCase))
            .OrderByDescending(e => DirectVal(e, "APPLICABLEFROM") ?? "")
            .FirstOrDefault();

        var addressParts = new List<string>();
        var rootAddrList = ledgerElement.Elements().FirstOrDefault(e => e.Name.LocalName.Equals("ADDRESS.LIST", StringComparison.OrdinalIgnoreCase));
        if (rootAddrList != null)
        {
            addressParts.AddRange(rootAddrList.Elements()
                .Where(e => e.Name.LocalName.Equals("ADDRESS", StringComparison.OrdinalIgnoreCase))
                .Select(a => CleanText(a.Value) ?? "")
                .Where(v => !string.IsNullOrWhiteSpace(v)));
        }
        if (addressParts.Count == 0 && mailingList != null)
        {
            var mAddrList = mailingList.Elements().FirstOrDefault(e => e.Name.LocalName.Equals("ADDRESS.LIST", StringComparison.OrdinalIgnoreCase));
            if (mAddrList != null)
            {
                addressParts.AddRange(mAddrList.Elements()
                    .Where(e => e.Name.LocalName.Equals("ADDRESS", StringComparison.OrdinalIgnoreCase))
                    .Select(a => CleanText(a.Value) ?? "")
                    .Where(v => !string.IsNullOrWhiteSpace(v)));
            }
        }
        if (addressParts.Count == 0)
        {
            addressParts.AddRange(ledgerElement.Descendants()
                .Where(e => e.Name.LocalName.Equals("ADDRESS", StringComparison.OrdinalIgnoreCase))
                .Select(a => CleanText(a.Value) ?? "")
                .Where(v => !string.IsNullOrWhiteSpace(v)));
        }

        var state = DirectVal(ledgerElement, "LEDSTATENAME")
            ?? (mailingList != null ? DirectVal(mailingList, "STATE") : null)
            ?? DirectVal(ledgerElement, "STATE");
        var country = DirectVal(ledgerElement, "COUNTRYNAME")
            ?? (mailingList != null ? DirectVal(mailingList, "COUNTRY") : null)
            ?? DirectVal(ledgerElement, "COUNTRYOFRESIDENCE");
        var stateOrCountry = state ?? country;
        if (!string.IsNullOrWhiteSpace(stateOrCountry) && !addressParts.Any(p => p.Contains(stateOrCountry, StringComparison.OrdinalIgnoreCase)))
            addressParts.Add(stateOrCountry);
        var fullAddress = string.Join(", ", addressParts);

        var mailingName = DirectVal(ledgerElement, "MAILINGNAME")
            ?? ledgerElement.Elements().FirstOrDefault(e => e.Name.LocalName.Equals("MAILINGNAME.LIST", StringComparison.OrdinalIgnoreCase))
                ?.Elements().Select(m => CleanText(m.Value)).FirstOrDefault(v => !string.IsNullOrWhiteSpace(v))
            ?? (mailingList != null ? DirectVal(mailingList, "MAILINGNAME") : null);
        var pincode = DirectVal(ledgerElement, "PINCODE")
            ?? (mailingList != null ? DirectVal(mailingList, "PINCODE") : null);

        var gstRegList = ledgerElement.Elements()
            .Where(e => e.Name.LocalName.Equals("LEDGSTREGDETAILS.LIST", StringComparison.OrdinalIgnoreCase))
            .OrderByDescending(e => DirectVal(e, "APPLICABLEFROM") ?? "")
            .FirstOrDefault();
        var gstin = DirectVal(ledgerElement, "PARTYGSTIN")
            ?? DirectVal(ledgerElement, "GSTREGISTRATIONNUMBER")
            ?? (gstRegList != null ? DirectVal(gstRegList, "GSTIN") : null);
        var gstRegType = DirectVal(ledgerElement, "GSTREGISTRATIONTYPE")
            ?? (gstRegList != null ? DirectVal(gstRegList, "GSTREGISTRATIONTYPE") : null);

        var phone = ContactPhone(ledgerElement);
        var mobilePhone = DirectVal(ledgerElement, "LEDGERMOBILE");
        var landlinePhone = DirectVal(ledgerElement, "LEDGERPHONE");
        var fax = DirectVal(ledgerElement, "LEDGERFAX");
        var contactPerson = DirectVal(ledgerElement, "LEDGERCONTACT");
        var email = DirectVal(ledgerElement, "EMAIL") ?? DirectVal(ledgerElement, "LEDGEREMAIL") ?? Val(ledgerElement, "EMAIL", "LEDGEREMAIL");
        var emailCc = DirectVal(ledgerElement, "EMAILCC");
        var website = DirectVal(ledgerElement, "WEBSITE");
        var pan = DirectVal(ledgerElement, "INCOMETAXNUMBER") ?? DirectVal(ledgerElement, "PANNUMBER") ?? Val(ledgerElement, "INCOMETAXNUMBER", "PANNUMBER");

        var alias = ledgerElement.Descendants()
            .Where(e => e.Name.LocalName.Equals("NAME.LIST", StringComparison.OrdinalIgnoreCase))
            .SelectMany(nl => nl.Elements().Where(e => e.Name.LocalName.Equals("NAME", StringComparison.OrdinalIgnoreCase)))
            .Select(e => CleanText(e.Value))
            .FirstOrDefault(v => !string.IsNullOrWhiteSpace(v) && !string.Equals(v, name, StringComparison.OrdinalIgnoreCase));

        var creditPeriodText = DirectVal(ledgerElement, "BILLCREDITPERIOD");
        int? creditPeriodDays = null;
        if (!string.IsNullOrWhiteSpace(creditPeriodText))
        {
            var m = Regex.Match(creditPeriodText, @"\d+");
            if (m.Success && int.TryParse(m.Value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var days))
                creditPeriodDays = days;
        }

        decimal? creditLimit = null;
        var creditLimitStr = DirectVal(ledgerElement, "CREDITLIMIT");
        if (!string.IsNullOrWhiteSpace(creditLimitStr) &&
            decimal.TryParse(creditLimitStr.Trim(), NumberStyles.Number | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var parsedLimit))
        {
            if (Math.Abs(parsedLimit) > 0) creditLimit = Math.Abs(parsedLimit);
        }

        var isBillwiseOn = DirectVal(ledgerElement, "ISBILLWISEON");
        var description = DirectVal(ledgerElement, "DESCRIPTION");
        var notes = DirectVal(ledgerElement, "NARRATION");

        var payNode = ledgerElement.Elements()
            .FirstOrDefault(e => e.Name.LocalName.Equals("PAYMENTDETAILS.LIST", StringComparison.OrdinalIgnoreCase));
        var bankName = payNode != null ? DirectVal(payNode, "BANKNAME") : DirectVal(ledgerElement, "BANKNAME");
        var bankAccount = payNode != null ? DirectVal(payNode, "ACCOUNTNUMBER") ?? DirectVal(payNode, "BANKACNO") : DirectVal(ledgerElement, "BANKACNO") ?? DirectVal(ledgerElement, "ACCOUNTNUMBER");
        var bankIfsc = payNode != null ? DirectVal(payNode, "IFSCODE") ?? DirectVal(payNode, "IFSC") : DirectVal(ledgerElement, "IFSCODE") ?? DirectVal(ledgerElement, "IFSC");
        var bankBranch = (payNode != null ? DirectVal(payNode, "BANKBRANCHNAME") ?? DirectVal(payNode, "BRANCHNAME") : null)
            ?? DirectVal(ledgerElement, "BANKBRANCHNAME") ?? DirectVal(ledgerElement, "BRANCHNAME");
        var swiftCode = (payNode != null ? DirectVal(payNode, "SWIFTCODE") : null) ?? DirectVal(ledgerElement, "SWIFTCODE");
        var bsrCode = (payNode != null ? DirectVal(payNode, "BSRCODE") : null) ?? DirectVal(ledgerElement, "BSRCODE");
        var bankFavouring = payNode != null ? DirectVal(payNode, "PAYMENTFAVOURING") : null;
        var udyamNumber = DirectVal(ledgerElement, "UDYAMREGNUMBER");
        var msmeType = DirectVal(ledgerElement, "MSMETYPE");
        var isCostCentresOn = DirectVal(ledgerElement, "ISCOSTCENTRESON");
        var tdsDeducteeType = DirectVal(ledgerElement, "TDSDEDUCTEETYPE");

        var partyDetails = new Dictionary<string, object>();
        void Put(string key, object? value)
        {
            if (value == null) return;
            if (value is string s && string.IsNullOrWhiteSpace(s)) return;
            partyDetails[key] = value;
        }
        Put("mailing_name", mailingName);
        Put("alias", alias);
        Put("contact_person", contactPerson);
        Put("mobile_phone", mobilePhone);
        Put("landline_phone", landlinePhone);
        Put("fax", fax);
        Put("email", email);
        Put("email_cc", emailCc);
        Put("website", website);
        Put("pan", pan);
        Put("gstin", gstin);
        Put("gst_registration_type", gstRegType);
        Put("state", state);
        Put("country", country);
        Put("pincode", pincode);
        if (addressParts.Count > 0) partyDetails["address"] = string.Join(", ", addressParts);
        Put("is_billwise_on", isBillwiseOn);
        Put("credit_period_text", creditPeriodText);
        if (creditPeriodDays.HasValue) Put("credit_period_days", creditPeriodDays.Value);
        if (creditLimit.HasValue) Put("credit_limit", creditLimit.Value);
        Put("description", description);
        Put("notes", notes);
        Put("bank_name", bankName);
        Put("bank_account_number", bankAccount);
        Put("bank_ifsc", bankIfsc);
        Put("bank_branch", bankBranch);
        Put("swift_code", swiftCode);
        Put("bsr_code", bsrCode);
        Put("bank_favouring", bankFavouring);
        Put("udyam_number", udyamNumber);
        Put("msme_type", msmeType);
        Put("cost_centres_enabled", isCostCentresOn);
        Put("tds_deductee_type", tdsDeducteeType);

        return new Ledger
        {
            Id = guid,
            Name = name,
            Alias = alias,
            ParentGroup = parent,
            LedgerGroup = parent,
            OpeningBalance = WebBalance(DirectVal(ledgerElement, "OPENINGBALANCE")),
            ClosingBalance = WebBalance(DirectVal(ledgerElement, "CLOSINGBALANCE")),
            CreditPeriod = creditPeriodDays,
            CreditLimit = creditLimit,
            Address = fullAddress,
            State = state ?? country,
            Phone = phone,
            Email = email,
            Gstin = gstin,
            Pan = pan,
            MasterId = (DirectVal(ledgerElement, "MASTERID") ?? Val(ledgerElement, "MASTERID"))?.Trim(),
            AlterId = (DirectVal(ledgerElement, "ALTERID") ?? Val(ledgerElement, "ALTERID"))?.Trim(),
            PartyDetails = partyDetails
        };
    }

    private static string? CleanText(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var s = raw.Trim();
        return s.Length == 0 ? null : s;
    }

    // Tally XML: negative = debit. The web statement uses positive = debit.
    public static decimal WebBalance(string? nativeAmount)
    {
        if (string.IsNullOrWhiteSpace(nativeAmount)) return 0;
        if (!decimal.TryParse(nativeAmount.Trim(), NumberStyles.Number | NumberStyles.AllowLeadingSign,
                CultureInfo.InvariantCulture, out var amount))
            throw new InvalidOperationException("Invalid Tally ledger balance; master sync stopped.");
        return -amount;
    }
}
