using System.Globalization;
using System.Text;
using System.Xml.Linq;
using Newtonsoft.Json.Linq;

namespace TallySyncApp.Services;

internal static class MasterPushXmlBuilder
{
    public static bool IsPartyCreate(string? transactionType)
    {
        var t = transactionType?.Trim().ToUpperInvariant() ?? "";
        return t is "LEDGER_CREATE" or "PARTY_CREATE" or "CREATE_PARTY" or "CREATE_LEDGER";
    }

    public static bool IsStockItemCreate(string? transactionType)
    {
        var t = transactionType?.Trim().ToUpperInvariant() ?? "";
        return t is "STOCK_ITEM_CREATE" or "ITEM_CREATE" or "CREATE_STOCK_ITEM" or "CREATE_ITEM";
    }

    public static bool IsMasterCreate(string? transactionType) =>
        IsPartyCreate(transactionType) || IsStockItemCreate(transactionType);

    public static bool IsMasterCreateRequest(string? xmlRequest)
    {
        if (string.IsNullOrWhiteSpace(xmlRequest)) return false;
        try
        {
            var sanitized = TallyFastExtractor.SanitizeXml(xmlRequest);
            var doc = XDocument.Parse(sanitized);
            if (doc.Descendants("VOUCHER").Any()) return false;
            return doc.Descendants().Any(e =>
                (e.Name.LocalName.Equals("LEDGER", StringComparison.OrdinalIgnoreCase)
                 || e.Name.LocalName.Equals("STOCKITEM", StringComparison.OrdinalIgnoreCase))
                && e.Attributes().Any(a =>
                    a.Name.LocalName.Equals("Action", StringComparison.OrdinalIgnoreCase)
                    && a.Value.Equals("Create", StringComparison.OrdinalIgnoreCase)));
        }
        catch
        {
            return false;
        }
    }

    private static string? FirstNonEmpty(params JToken?[] tokens)
    {
        foreach (var tok in tokens)
        {
            if (tok == null || tok.Type == JTokenType.Null) continue;
            var s = tok.ToString().Trim();
            if (!string.IsNullOrWhiteSpace(s)) return s;
        }
        return null;
    }

    private static string? FirstNonEmpty(params string?[] values)
    {
        foreach (var s in values)
        {
            if (!string.IsNullOrWhiteSpace(s)) return s.Trim();
        }
        return null;
    }

    private static string Esc(string value) => VoucherPushXmlBuilder.EscapeXml(value);

    private static string? TallyDate(string? raw)
    {
        var s = raw?.Trim();
        if (string.IsNullOrWhiteSpace(s)) return null;
        if (System.Text.RegularExpressions.Regex.IsMatch(s, @"^\d{8}$")) return s;
        if (DateTime.TryParseExact(s.Length >= 10 ? s[..10] : s, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var iso))
            return iso.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        if (DateTime.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
            return parsed.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        return null;
    }

    private static string[] SplitLines(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return Array.Empty<string>();
        return raw.Split(new[] { "\r\n", "\n" }, StringSplitOptions.RemoveEmptyEntries)
            .Select(l => l.Trim())
            .Where(l => l.Length > 0)
            .ToArray();
    }

    private static bool? ReadBool(JObject data, string key)
    {
        var tok = data[key];
        if (tok == null || tok.Type == JTokenType.Null) return null;
        if (tok.Type == JTokenType.Boolean) return tok.Value<bool>();
        var s = tok.ToString().Trim();
        if (string.IsNullOrEmpty(s)) return null;
        if (s.Equals("true", StringComparison.OrdinalIgnoreCase) || s.Equals("yes", StringComparison.OrdinalIgnoreCase) || s == "1")
            return true;
        if (s.Equals("false", StringComparison.OrdinalIgnoreCase) || s.Equals("no", StringComparison.OrdinalIgnoreCase) || s == "0")
            return false;
        return null;
    }

    private static decimal? ReadDecimal(JObject data, params string[] keys)
    {
        foreach (var key in keys)
        {
            var tok = data[key];
            if (tok == null || tok.Type == JTokenType.Null) continue;
            var s = tok.ToString().Trim();
            if (string.IsNullOrEmpty(s)) continue;
            if (decimal.TryParse(s, NumberStyles.Number | NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var parsed))
                return parsed;
        }
        return null;
    }

    public static (string Xml, string? ResolvedName, string? Error) BuildCreateLedgerXml(
        string companyName, JObject data)
    {
        var name = FirstNonEmpty(data["name"], data["party_name"], data["ledger_name"]);
        if (string.IsNullOrWhiteSpace(name))
            return ("", null, "Party / ledger name is required.");

        var parentGroup = FirstNonEmpty(data["parent_group"], data["ledger_group"], data["parent"], "Sundry Debtors")!;
        var alias = FirstNonEmpty(data["alias"]);
        var mailingName = FirstNonEmpty(data["mailing_name"], name)!;
        var gstin = FirstNonEmpty(data["gstin"], data["party_gstin"])?.ToUpperInvariant();
        var state = FirstNonEmpty(data["state"], data["party_state"], VoucherPushXmlBuilder.StateNameFromGstin(gstin));
        var country = FirstNonEmpty(data["country"], "India")!;
        var pincode = FirstNonEmpty(data["pincode"], data["party_pincode"]);
        var addressLines = SplitLines(FirstNonEmpty(data["address"], data["party_address"]));
        var contactPerson = FirstNonEmpty(data["contact_person"]);
        var mobile = FirstNonEmpty(data["phone"], data["mobile_phone"]);
        var landline = FirstNonEmpty(data["landline_phone"]);
        var fax = FirstNonEmpty(data["fax"]);
        var email = FirstNonEmpty(data["email"]);
        var emailCc = FirstNonEmpty(data["email_cc"]);
        var website = FirstNonEmpty(data["website"]);

        var pan = FirstNonEmpty(data["pan"])?.ToUpperInvariant();
        if (string.IsNullOrWhiteSpace(pan) && !string.IsNullOrWhiteSpace(gstin) && gstin.Length == 15)
            pan = gstin.Substring(2, 10);

        var gstRegType = FirstNonEmpty(
            data["gst_registration_type"],
            !string.IsNullOrWhiteSpace(gstin) ? "Regular" : "Unregistered/Consumer")!;

        var isPartyGroup = parentGroup.Contains("Sundry", StringComparison.OrdinalIgnoreCase);
        var isBillwise = ReadBool(data, "is_billwise_on") ?? isPartyGroup;
        var isCostCentres = ReadBool(data, "cost_centres_enabled") ?? false;

        var creditDays = ReadDecimal(data, "credit_period_days", "credit_period");
        var creditText = FirstNonEmpty(
            data["credit_period_text"],
            creditDays.HasValue && creditDays.Value > 0 ? $"{VoucherPushXmlBuilder.Fmt(creditDays.Value)} Days" : null);
        var creditLimit = ReadDecimal(data, "credit_limit");
        var description = FirstNonEmpty(data["description"]);
        var notes = FirstNonEmpty(data["notes"], data["narration"]);
        var udyam = FirstNonEmpty(data["udyam_number"]);
        var msmeType = FirstNonEmpty(data["msme_type"]);
        var tdsDeducteeType = FirstNonEmpty(data["tds_deductee_type"]);

        var openingBal = ReadDecimal(data, "opening_balance");
        var openingType = FirstNonEmpty(data["opening_balance_type"])?.ToUpperInvariant();
        if (string.IsNullOrWhiteSpace(openingType))
        {
            openingType = parentGroup.Contains("Creditor", StringComparison.OrdinalIgnoreCase)
                || parentGroup.Contains("Liabilit", StringComparison.OrdinalIgnoreCase)
                || parentGroup.Contains("Income", StringComparison.OrdinalIgnoreCase)
                || parentGroup.Contains("Sales", StringComparison.OrdinalIgnoreCase)
                ? "CR"
                : "DR";
        }

        var bankName = FirstNonEmpty(data["bank_name"]);
        var bankAcc = FirstNonEmpty(data["bank_account_number"]);
        var bankIfsc = FirstNonEmpty(data["bank_ifsc"])?.ToUpperInvariant();
        var bankBranch = FirstNonEmpty(data["bank_branch"]);
        var bankFavouring = FirstNonEmpty(data["bank_favouring"]);
        var swiftCode = FirstNonEmpty(data["swift_code"]);
        var bsrCode = FirstNonEmpty(data["bsr_code"]);

        var xml = new StringBuilder();
        xml.AppendLine("<?xml version=\"1.0\" encoding=\"utf-8\"?>");
        xml.AppendLine("<ENVELOPE>");
        xml.AppendLine("  <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>");
        xml.AppendLine("  <BODY>");
        xml.AppendLine("    <IMPORTDATA>");
        xml.AppendLine("      <REQUESTDESC>");
        xml.AppendLine("        <REPORTNAME>All Masters</REPORTNAME>");
        xml.AppendLine("        <STATICVARIABLES>");
        xml.AppendLine($"          <SVCURRENTCOMPANY>{Esc(companyName)}</SVCURRENTCOMPANY>");
        xml.AppendLine("        </STATICVARIABLES>");
        xml.AppendLine("      </REQUESTDESC>");
        xml.AppendLine("      <REQUESTDATA>");
        xml.AppendLine("        <TALLYMESSAGE xmlns:UDF=\"TallyUDF\">");
        xml.AppendLine($"          <LEDGER NAME=\"{Esc(name)}\" ACTION=\"Create\">");
        xml.AppendLine($"            <PARENT>{Esc(parentGroup)}</PARENT>");
        xml.AppendLine($"            <MAILINGNAME>{Esc(mailingName)}</MAILINGNAME>");

        if (addressLines.Length > 0)
        {
            xml.AppendLine("            <ADDRESS.LIST TYPE=\"String\">");
            foreach (var line in addressLines)
                xml.AppendLine($"              <ADDRESS>{Esc(line)}</ADDRESS>");
            xml.AppendLine("            </ADDRESS.LIST>");
        }

        xml.AppendLine($"            <COUNTRYNAME>{Esc(country)}</COUNTRYNAME>");
        xml.AppendLine($"            <COUNTRYOFRESIDENCE>{Esc(country)}</COUNTRYOFRESIDENCE>");
        if (!string.IsNullOrWhiteSpace(state))
            xml.AppendLine($"            <LEDSTATENAME>{Esc(state)}</LEDSTATENAME>");
        if (!string.IsNullOrWhiteSpace(pincode))
            xml.AppendLine($"            <PINCODE>{Esc(pincode)}</PINCODE>");

        if (!string.IsNullOrWhiteSpace(contactPerson))
            xml.AppendLine($"            <LEDGERCONTACT>{Esc(contactPerson)}</LEDGERCONTACT>");
        if (!string.IsNullOrWhiteSpace(mobile))
            xml.AppendLine($"            <LEDGERMOBILE>{Esc(mobile)}</LEDGERMOBILE>");
        if (!string.IsNullOrWhiteSpace(landline))
            xml.AppendLine($"            <LEDGERPHONE>{Esc(landline)}</LEDGERPHONE>");
        if (!string.IsNullOrWhiteSpace(fax))
            xml.AppendLine($"            <LEDGERFAX>{Esc(fax)}</LEDGERFAX>");
        if (!string.IsNullOrWhiteSpace(email))
            xml.AppendLine($"            <EMAIL>{Esc(email)}</EMAIL>");
        if (!string.IsNullOrWhiteSpace(emailCc))
            xml.AppendLine($"            <EMAILCC>{Esc(emailCc)}</EMAILCC>");
        if (!string.IsNullOrWhiteSpace(website))
            xml.AppendLine($"            <WEBSITE>{Esc(website)}</WEBSITE>");
        if (!string.IsNullOrWhiteSpace(pan))
            xml.AppendLine($"            <INCOMETAXNUMBER>{Esc(pan)}</INCOMETAXNUMBER>");

        xml.AppendLine($"            <GSTREGISTRATIONTYPE>{Esc(gstRegType)}</GSTREGISTRATIONTYPE>");
        if (!string.IsNullOrWhiteSpace(gstin))
            xml.AppendLine($"            <PARTYGSTIN>{Esc(gstin)}</PARTYGSTIN>");

        xml.AppendLine($"            <ISBILLWISEON>{(isBillwise ? "Yes" : "No")}</ISBILLWISEON>");
        if (!string.IsNullOrWhiteSpace(creditText))
            xml.AppendLine($"            <BILLCREDITPERIOD>{Esc(creditText)}</BILLCREDITPERIOD>");
        if (creditLimit.HasValue && creditLimit.Value > 0m)
            xml.AppendLine($"            <CREDITLIMIT>{VoucherPushXmlBuilder.Fmt(creditLimit.Value)}</CREDITLIMIT>");

        xml.AppendLine($"            <ISCOSTCENTRESON>{(isCostCentres ? "Yes" : "No")}</ISCOSTCENTRESON>");
        if (!string.IsNullOrWhiteSpace(description))
            xml.AppendLine($"            <DESCRIPTION>{Esc(description)}</DESCRIPTION>");
        if (!string.IsNullOrWhiteSpace(notes))
            xml.AppendLine($"            <NARRATION>{Esc(notes)}</NARRATION>");
        if (!string.IsNullOrWhiteSpace(udyam))
            xml.AppendLine($"            <UDYAMREGNUMBER>{Esc(udyam)}</UDYAMREGNUMBER>");
        if (!string.IsNullOrWhiteSpace(msmeType))
            xml.AppendLine($"            <MSMETYPE>{Esc(msmeType)}</MSMETYPE>");
        if (!string.IsNullOrWhiteSpace(tdsDeducteeType))
            xml.AppendLine($"            <TDSDEDUCTEETYPE>{Esc(tdsDeducteeType)}</TDSDEDUCTEETYPE>");

        if (openingBal.HasValue && openingBal.Value != 0m)
        {
            var absBal = Math.Abs(openingBal.Value);
            var tallyBal = openingType == "CR" ? absBal : -absBal;
            xml.AppendLine($"            <OPENINGBALANCE>{VoucherPushXmlBuilder.Fmt(tallyBal)}</OPENINGBALANCE>");
        }

        xml.AppendLine("            <LANGUAGENAME.LIST>");
        xml.AppendLine("              <NAME.LIST TYPE=\"String\">");
        xml.AppendLine($"                <NAME>{Esc(name)}</NAME>");
        if (!string.IsNullOrWhiteSpace(alias) && !string.Equals(alias, name, StringComparison.OrdinalIgnoreCase))
            xml.AppendLine($"                <NAME>{Esc(alias)}</NAME>");
        xml.AppendLine("              </NAME.LIST>");
        xml.AppendLine("              <LANGUAGEID>1033</LANGUAGEID>");
        xml.AppendLine("            </LANGUAGENAME.LIST>");

        if (addressLines.Length > 0 || !string.IsNullOrWhiteSpace(state) || !string.IsNullOrWhiteSpace(pincode))
        {
            xml.AppendLine("            <LEDMAILINGDETAILS.LIST>");
            if (addressLines.Length > 0)
            {
                xml.AppendLine("              <ADDRESS.LIST TYPE=\"String\">");
                foreach (var line in addressLines)
                    xml.AppendLine($"                <ADDRESS>{Esc(line)}</ADDRESS>");
                xml.AppendLine("              </ADDRESS.LIST>");
            }
            xml.AppendLine("              <APPLICABLEFROM>20250401</APPLICABLEFROM>");
            if (!string.IsNullOrWhiteSpace(pincode))
                xml.AppendLine($"              <PINCODE>{Esc(pincode)}</PINCODE>");
            xml.AppendLine($"              <MAILINGNAME>{Esc(mailingName)}</MAILINGNAME>");
            if (!string.IsNullOrWhiteSpace(state))
                xml.AppendLine($"              <STATE>{Esc(state)}</STATE>");
            xml.AppendLine($"              <COUNTRY>{Esc(country)}</COUNTRY>");
            xml.AppendLine("            </LEDMAILINGDETAILS.LIST>");
        }

        if (!string.IsNullOrWhiteSpace(gstin) || !string.IsNullOrWhiteSpace(state))
        {
            xml.AppendLine("            <LEDGSTREGDETAILS.LIST>");
            xml.AppendLine("              <APPLICABLEFROM>20250401</APPLICABLEFROM>");
            xml.AppendLine($"              <GSTREGISTRATIONTYPE>{Esc(gstRegType)}</GSTREGISTRATIONTYPE>");
            if (!string.IsNullOrWhiteSpace(state))
                xml.AppendLine($"              <PLACEOFSUPPLY>{Esc(state)}</PLACEOFSUPPLY>");
            if (!string.IsNullOrWhiteSpace(gstin))
                xml.AppendLine($"              <GSTIN>{Esc(gstin)}</GSTIN>");
            xml.AppendLine("            </LEDGSTREGDETAILS.LIST>");
        }

        if (!string.IsNullOrWhiteSpace(bankName) || !string.IsNullOrWhiteSpace(bankAcc) || !string.IsNullOrWhiteSpace(bankIfsc))
        {
            xml.AppendLine("            <PAYMENTDETAILS.LIST>");
            if (!string.IsNullOrWhiteSpace(bankIfsc))
                xml.AppendLine($"              <IFSCODE>{Esc(bankIfsc)}</IFSCODE>");
            if (!string.IsNullOrWhiteSpace(bankName))
                xml.AppendLine($"              <BANKNAME>{Esc(bankName)}</BANKNAME>");
            if (!string.IsNullOrWhiteSpace(bankAcc))
                xml.AppendLine($"              <ACCOUNTNUMBER>{Esc(bankAcc)}</ACCOUNTNUMBER>");
            if (!string.IsNullOrWhiteSpace(bankBranch))
                xml.AppendLine($"              <BANKBRANCHNAME>{Esc(bankBranch)}</BANKBRANCHNAME>");
            if (!string.IsNullOrWhiteSpace(bankFavouring))
                xml.AppendLine($"              <PAYMENTFAVOURING>{Esc(bankFavouring)}</PAYMENTFAVOURING>");
            if (!string.IsNullOrWhiteSpace(swiftCode))
                xml.AppendLine($"              <SWIFTCODE>{Esc(swiftCode)}</SWIFTCODE>");
            if (!string.IsNullOrWhiteSpace(bsrCode))
                xml.AppendLine($"              <BSRCODE>{Esc(bsrCode)}</BSRCODE>");
            xml.AppendLine("            </PAYMENTDETAILS.LIST>");
        }

        xml.AppendLine("          </LEDGER>");
        xml.AppendLine("        </TALLYMESSAGE>");
        xml.AppendLine("      </REQUESTDATA>");
        xml.AppendLine("    </IMPORTDATA>");
        xml.AppendLine("  </BODY>");
        xml.AppendLine("</ENVELOPE>");
        return (xml.ToString(), name, null);
    }

    public static (string Xml, string? ResolvedName, string? Error) BuildCreateStockItemXml(
        string companyName,
        JObject data,
        IEnumerable<string>? existingUnits = null,
        IEnumerable<string>? existingStockGroups = null,
        IEnumerable<string>? existingCategories = null)
    {
        var name = FirstNonEmpty(data["name"], data["stock_item_name"], data["item_name"]);
        if (string.IsNullOrWhiteSpace(name))
            return ("", null, "Stock item name is required.");

        var baseUnit = FirstNonEmpty(data["unit"], data["base_unit"], "pcs")!;
        var additionalUnit = FirstNonEmpty(data["additional_unit"]);
        var conversion = ReadDecimal(data, "alternate_unit_conversion", "conversion");
        var denominator = ReadDecimal(data, "denominator") ?? 1m;
        var stockGroup = FirstNonEmpty(data["stock_group"], data["parent"]);
        if (string.Equals(stockGroup, "Primary", StringComparison.OrdinalIgnoreCase))
            stockGroup = null;
        var stockCategory = FirstNonEmpty(data["stock_category"], data["category"]);
        var alias = FirstNonEmpty(data["alias"]);
        var partNo = FirstNonEmpty(data["part_no"]);
        var description = FirstNonEmpty(data["description"]);
        var narration = FirstNonEmpty(data["narration"]);
        var costingMethod = FirstNonEmpty(data["costing_method"]);
        var valuationMethod = FirstNonEmpty(data["valuation_method"]);
        var isBatchWise = ReadBool(data, "is_batch_wise") ?? false;
        var hasMfgDate = ReadBool(data, "has_mfg_date") ?? false;
        var isPerishable = ReadBool(data, "is_perishable") ?? false;
        var reorderLevel = ReadDecimal(data, "reorder_level");
        var hsnCode = FirstNonEmpty(data["hsn_code"], data["hsn"]);
        var hsnDescription = FirstNonEmpty(data["hsn_description"]);
        var gstRate = ReadDecimal(data, "gst_rate") ?? 0m;
        var cessRate = ReadDecimal(data, "cess_rate") ?? 0m;
        var mrpRate = ReadDecimal(data, "mrp_rate");
        var openingStock = ReadDecimal(data, "opening_stock", "opening_balance") ?? 0m;
        var openingRate = ReadDecimal(data, "rate", "opening_rate") ?? 0m;
        var explicitOpeningVal = ReadDecimal(data, "opening_value");

        var gstApplicableBool = ReadBool(data, "gst_applicable");
        var gstApplicableRaw = FirstNonEmpty(data["gst_applicable"]);
        var isGstApplicable = gstApplicableBool ?? (gstApplicableRaw == null
            || !gstApplicableRaw.Contains("Not Applicable", StringComparison.OrdinalIgnoreCase));

        var taxability = FirstNonEmpty(data["taxability"]);
        if (string.IsNullOrWhiteSpace(taxability))
            taxability = gstRate > 0m ? "Taxable" : "Exempt";
        var applicableFrom = TallyDate(FirstNonEmpty(data["applicable_from"])) ?? "20250401";

        var unitSet = existingUnits != null
            ? new HashSet<string>(existingUnits.Where(u => !string.IsNullOrWhiteSpace(u)).Select(u => u.Trim()), StringComparer.OrdinalIgnoreCase)
            : null;
        var groupSet = existingStockGroups != null
            ? new HashSet<string>(existingStockGroups.Where(g => !string.IsNullOrWhiteSpace(g)).Select(g => g.Trim()), StringComparer.OrdinalIgnoreCase)
            : null;
        var catSet = existingCategories != null
            ? new HashSet<string>(existingCategories.Where(c => !string.IsNullOrWhiteSpace(c)).Select(c => c.Trim()), StringComparer.OrdinalIgnoreCase)
            : null;

        var xml = new StringBuilder();
        xml.AppendLine("<?xml version=\"1.0\" encoding=\"utf-8\"?>");
        xml.AppendLine("<ENVELOPE>");
        xml.AppendLine("  <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>");
        xml.AppendLine("  <BODY>");
        xml.AppendLine("    <IMPORTDATA>");
        xml.AppendLine("      <REQUESTDESC>");
        xml.AppendLine("        <REPORTNAME>All Masters</REPORTNAME>");
        xml.AppendLine("        <STATICVARIABLES>");
        xml.AppendLine($"          <SVCURRENTCOMPANY>{Esc(companyName)}</SVCURRENTCOMPANY>");
        xml.AppendLine("        </STATICVARIABLES>");
        xml.AppendLine("      </REQUESTDESC>");
        xml.AppendLine("      <REQUESTDATA>");

        void AppendUnitCreateIfMissing(string? unitName)
        {
            if (string.IsNullOrWhiteSpace(unitName)) return;
            var u = unitName.Trim();
            if (unitSet == null || unitSet.Contains(u)) return;
            unitSet.Add(u);
            xml.AppendLine("        <TALLYMESSAGE xmlns:UDF=\"TallyUDF\">");
            xml.AppendLine($"          <UNIT NAME=\"{Esc(u)}\" ACTION=\"Create\">");
            xml.AppendLine($"            <NAME>{Esc(u)}</NAME>");
            xml.AppendLine("            <ISSIMPLEUNIT>Yes</ISSIMPLEUNIT>");
            xml.AppendLine("            <DECIMALPLACES>0</DECIMALPLACES>");
            xml.AppendLine("          </UNIT>");
            xml.AppendLine("        </TALLYMESSAGE>");
        }

        AppendUnitCreateIfMissing(baseUnit);
        AppendUnitCreateIfMissing(additionalUnit);

        if (!string.IsNullOrWhiteSpace(stockGroup) && groupSet != null && !groupSet.Contains(stockGroup))
        {
            xml.AppendLine("        <TALLYMESSAGE xmlns:UDF=\"TallyUDF\">");
            xml.AppendLine($"          <STOCKGROUP NAME=\"{Esc(stockGroup)}\" ACTION=\"Create\">");
            xml.AppendLine("            <PARENT/>");
            xml.AppendLine("            <LANGUAGENAME.LIST>");
            xml.AppendLine("              <NAME.LIST TYPE=\"String\">");
            xml.AppendLine($"                <NAME>{Esc(stockGroup)}</NAME>");
            xml.AppendLine("              </NAME.LIST>");
            xml.AppendLine("              <LANGUAGEID>1033</LANGUAGEID>");
            xml.AppendLine("            </LANGUAGENAME.LIST>");
            xml.AppendLine("          </STOCKGROUP>");
            xml.AppendLine("        </TALLYMESSAGE>");
        }

        if (!string.IsNullOrWhiteSpace(stockCategory) && catSet != null && !catSet.Contains(stockCategory))
        {
            xml.AppendLine("        <TALLYMESSAGE xmlns:UDF=\"TallyUDF\">");
            xml.AppendLine($"          <STOCKCATEGORY NAME=\"{Esc(stockCategory)}\" ACTION=\"Create\">");
            xml.AppendLine("            <PARENT/>");
            xml.AppendLine("            <LANGUAGENAME.LIST>");
            xml.AppendLine("              <NAME.LIST TYPE=\"String\">");
            xml.AppendLine($"                <NAME>{Esc(stockCategory)}</NAME>");
            xml.AppendLine("              </NAME.LIST>");
            xml.AppendLine("              <LANGUAGEID>1033</LANGUAGEID>");
            xml.AppendLine("            </LANGUAGENAME.LIST>");
            xml.AppendLine("          </STOCKCATEGORY>");
            xml.AppendLine("        </TALLYMESSAGE>");
        }

        xml.AppendLine("        <TALLYMESSAGE xmlns:UDF=\"TallyUDF\">");
        xml.AppendLine($"          <STOCKITEM NAME=\"{Esc(name)}\" ACTION=\"Create\">");
        if (!string.IsNullOrWhiteSpace(stockGroup))
            xml.AppendLine($"            <PARENT>{Esc(stockGroup)}</PARENT>");
        if (!string.IsNullOrWhiteSpace(stockCategory))
            xml.AppendLine($"            <CATEGORY>{Esc(stockCategory)}</CATEGORY>");

        if (!string.IsNullOrWhiteSpace(partNo))
        {
            xml.AppendLine("            <MAILINGNAME.LIST TYPE=\"String\">");
            xml.AppendLine($"              <MAILINGNAME>{Esc(partNo)}</MAILINGNAME>");
            xml.AppendLine("            </MAILINGNAME.LIST>");
        }

        if (!string.IsNullOrWhiteSpace(description))
            xml.AppendLine($"            <DESCRIPTION>{Esc(description)}</DESCRIPTION>");
        if (!string.IsNullOrWhiteSpace(narration))
            xml.AppendLine($"            <NARRATION>{Esc(narration)}</NARRATION>");

        xml.AppendLine($"            <BASEUNITS>{Esc(baseUnit)}</BASEUNITS>");
        if (!string.IsNullOrWhiteSpace(additionalUnit) && conversion.HasValue && conversion.Value > 0m)
        {
            xml.AppendLine($"            <ADDITIONALUNITS>{Esc(additionalUnit)}</ADDITIONALUNITS>");
            xml.AppendLine($"            <DENOMINATOR>{VoucherPushXmlBuilder.Fmt(denominator)}</DENOMINATOR>");
            xml.AppendLine($"            <CONVERSION>{VoucherPushXmlBuilder.Fmt(conversion.Value)}</CONVERSION>");
        }

        if (!string.IsNullOrWhiteSpace(costingMethod))
            xml.AppendLine($"            <COSTINGMETHOD>{Esc(costingMethod)}</COSTINGMETHOD>");
        if (!string.IsNullOrWhiteSpace(valuationMethod))
            xml.AppendLine($"            <VALUATIONMETHOD>{Esc(valuationMethod)}</VALUATIONMETHOD>");

        xml.AppendLine($"            <ISBATCHWISEON>{(isBatchWise ? "Yes" : "No")}</ISBATCHWISEON>");
        xml.AppendLine($"            <HASMFGDATE>{(hasMfgDate ? "Yes" : "No")}</HASMFGDATE>");
        xml.AppendLine($"            <ISPERISHABLEON>{(isPerishable ? "Yes" : "No")}</ISPERISHABLEON>");
        if (reorderLevel.HasValue && reorderLevel.Value > 0m)
            xml.AppendLine($"            <REORDERBASE>{VoucherPushXmlBuilder.Fmt(reorderLevel.Value)}</REORDERBASE>");

        xml.AppendLine($"            <GSTAPPLICABLE>{(isGstApplicable ? "&#4; Applicable" : "&#4; Not Applicable")}</GSTAPPLICABLE>");

        if (isGstApplicable)
        {
            xml.AppendLine("            <GSTDETAILS.LIST>");
            xml.AppendLine($"              <APPLICABLEFROM>{applicableFrom}</APPLICABLEFROM>");
            xml.AppendLine($"              <TAXABILITY>{Esc(taxability)}</TAXABILITY>");
            xml.AppendLine("              <SRCOFGSTDETAILS>Specify Details Here</SRCOFGSTDETAILS>");
            if (gstRate > 0m || cessRate > 0m)
            {
                xml.AppendLine("              <STATEWISEDETAILS.LIST>");
                xml.AppendLine("                <STATENAME>&#4; Any</STATENAME>");
                void AppendHead(string head, decimal r)
                {
                    xml.AppendLine("                <RATEDETAILS.LIST>");
                    xml.AppendLine($"                  <GSTRATEDUTYHEAD>{Esc(head)}</GSTRATEDUTYHEAD>");
                    xml.AppendLine("                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>");
                    xml.AppendLine($"                  <GSTRATE>{VoucherPushXmlBuilder.Fmt(r)}</GSTRATE>");
                    xml.AppendLine("                </RATEDETAILS.LIST>");
                }
                if (gstRate > 0m)
                {
                    AppendHead("CGST", gstRate / 2m);
                    AppendHead("SGST/UTGST", gstRate / 2m);
                    AppendHead("IGST", gstRate);
                }
                if (cessRate > 0m)
                    AppendHead("Cess", cessRate);
                xml.AppendLine("              </STATEWISEDETAILS.LIST>");
            }
            xml.AppendLine("            </GSTDETAILS.LIST>");
        }

        if (!string.IsNullOrWhiteSpace(hsnCode) || !string.IsNullOrWhiteSpace(hsnDescription))
        {
            xml.AppendLine("            <HSNDETAILS.LIST>");
            xml.AppendLine($"              <APPLICABLEFROM>{applicableFrom}</APPLICABLEFROM>");
            if (!string.IsNullOrWhiteSpace(hsnCode))
                xml.AppendLine($"              <HSNCODE>{Esc(hsnCode)}</HSNCODE>");
            if (!string.IsNullOrWhiteSpace(hsnDescription))
                xml.AppendLine($"              <HSNDESCRIPTION>{Esc(hsnDescription)}</HSNDESCRIPTION>");
            xml.AppendLine("              <SRCOFHSNDETAILS>Specify Details Here</SRCOFHSNDETAILS>");
            xml.AppendLine("            </HSNDETAILS.LIST>");
        }

        if (mrpRate.HasValue && mrpRate.Value > 0m)
        {
            var modifyMrp = ReadBool(data, "allow_mrp_modification") == true ? "Yes" : "No";
            xml.AppendLine($"            <MODIFYMRPRATE>{modifyMrp}</MODIFYMRPRATE>");
            xml.AppendLine("            <MRPDETAILS.LIST>");
            xml.AppendLine($"              <FROMDATE>{applicableFrom}</FROMDATE>");
            xml.AppendLine("              <STATEWISEDETAILS.LIST>");
            xml.AppendLine("                <STATENAME>&#4; Any</STATENAME>");
            xml.AppendLine($"                <MRPRATE>{VoucherPushXmlBuilder.Fmt(mrpRate.Value)}/{Esc(baseUnit)}</MRPRATE>");
            xml.AppendLine("              </STATEWISEDETAILS.LIST>");
            xml.AppendLine("            </MRPDETAILS.LIST>");
        }

        if (openingStock > 0m)
        {
            var openVal = explicitOpeningVal.HasValue && explicitOpeningVal.Value > 0m
                ? explicitOpeningVal.Value
                : Math.Round(openingStock * Math.Max(0m, openingRate), 2, MidpointRounding.AwayFromZero);
            xml.AppendLine($"            <OPENINGBALANCE>{VoucherPushXmlBuilder.Fmt(openingStock)} {Esc(baseUnit)}</OPENINGBALANCE>");
            if (openingRate > 0m)
                xml.AppendLine($"            <OPENINGRATE>{VoucherPushXmlBuilder.Fmt(openingRate)}/{Esc(baseUnit)}</OPENINGRATE>");
            if (openVal > 0m)
                xml.AppendLine($"            <OPENINGVALUE>-{VoucherPushXmlBuilder.Fmt(openVal)}</OPENINGVALUE>");
        }

        xml.AppendLine("            <LANGUAGENAME.LIST>");
        xml.AppendLine("              <NAME.LIST TYPE=\"String\">");
        xml.AppendLine($"                <NAME>{Esc(name)}</NAME>");
        if (!string.IsNullOrWhiteSpace(alias) && !string.Equals(alias, name, StringComparison.OrdinalIgnoreCase))
            xml.AppendLine($"                <NAME>{Esc(alias)}</NAME>");
        xml.AppendLine("              </NAME.LIST>");
        xml.AppendLine("              <LANGUAGEID>1033</LANGUAGEID>");
        xml.AppendLine("            </LANGUAGENAME.LIST>");
        xml.AppendLine("          </STOCKITEM>");
        xml.AppendLine("        </TALLYMESSAGE>");
        xml.AppendLine("      </REQUESTDATA>");
        xml.AppendLine("    </IMPORTDATA>");
        xml.AppendLine("  </BODY>");
        xml.AppendLine("</ENVELOPE>");

        return (xml.ToString(), name, null);
    }
}
