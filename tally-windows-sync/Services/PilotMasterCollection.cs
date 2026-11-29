using System.Globalization;
using System.IO;
using System.Xml.Linq;

namespace TallySyncApp.Services;

internal sealed record PilotMasterCollection(string Table, string Type, string Fields)
{
    internal const string CompanyId = "2110f8e1-adc3-697f-83c9-acf17b91ee64";
    internal const string Folder = @"G:\010000\010000";

    // Only methods explicitly exported by Tally are written. Missing optional methods
    // retain the database default on insert or the existing value on update.
    internal static readonly PilotMasterCollection[] Masters =
    {
        new("units", "Unit", "ORIGINALNAME=symbol FORMALNAME=formal_name ISSIMPLEUNIT=is_simple_unit BASEUNITS=base_units ADDITIONALUNITS=additional_units CONVERSION=conversion DECIMALPLACES=number_of_decimal_places MASTERID=master_id ALTERID=alter_id"),
        new("currencies", "Currency", "ORIGINALNAME=symbol FORMALNAME=formal_name ISOCURRENCYCODE=iso_code DECIMALPLACES=decimal_places INMILLIONS=in_millions MASTERID=master_id ALTERID=alter_id"),
        new("ledger_groups", "Group", "PARENT=parent_group ISREVENUE=is_revenue ISDEEMEDPOSITIVE=is_deemed_positive AFFECTSGROSSPROFIT=affects_gross_profit"),
        new("voucher_types", "Voucher Type", "PARENT=parent NUMBERINGMETHOD=numbering_method ISACTIVE=is_active ISTAXINVOICE=is_tax_invoice PREFIX=prefix SUFFIX=suffix MASTERID=master_id ALTERID=alter_id"),
        new("stock_groups", "Stock Group", "PARENT=parent_group ISADDABLE=is_addable")
    };

    private string Tag => Type.Replace(" ", "").ToUpperInvariant();
    private string Collection => $"SyncoraPilot{Tag}";
    private IEnumerable<string[]> Mappings => Fields.Split(' ', StringSplitOptions.RemoveEmptyEntries).Select(f => f.Split('='));

    internal string Request(string company, bool count)
    {
        var collection = new XElement("COLLECTION", new XAttribute("NAME", Collection),
            new XElement("TYPE", Type), new XElement("FETCH", count ? "NAME" : string.Join(",", Mappings.Select(m => m[0]).Prepend("NAME"))));
        var definitions = new XElement("TDLMESSAGE", collection);
        const string report = "SyncoraPilotCount";
        if (count)
        {
            XElement Def(string type, params XElement[] children) => new(type, new XAttribute("NAME", report), children);
            definitions.Add(Def("REPORT", new XElement("FORMS", report)),
                Def("FORM", new XElement("TOPPARTS", report)),
                Def("PART", new XElement("TOPLINES", report)),
                Def("LINE", new XElement("FIELDS", report)),
                Def("FIELD", new XElement("SET", $"$$NumItems:{Collection}"), new XElement("XMLTAG", "SYNCORACOUNT")));
        }
        return new XElement("ENVELOPE", new XElement("HEADER", new XElement("VERSION", 1),
            new XElement("TALLYREQUEST", "Export"), new XElement("TYPE", count ? "Data" : "Collection"),
            new XElement("ID", count ? report : Collection)),
            new XElement("BODY", new XElement("DESC", new XElement("STATICVARIABLES",
                new XElement("SVCURRENTCOMPANY", company), new XElement("SVEXPORTFORMAT", "$$SysName:XML")),
                new XElement("TDL", definitions)))).ToString();
    }

    private static XElement Response(XDocument? doc)
    {
        var root = doc?.Root ?? throw new InvalidDataException("Missing Tally response.");
        if (root.DescendantsAndSelf().Any(e => e.Name.LocalName == "LINEERROR" ||
            (e.Name.LocalName == "STATUS" && e.Value.Trim() == "0")))
            throw new InvalidDataException("Tally rejected the master export.");
        return root;
    }

    internal static int ReadCount(XDocument? doc)
    {
        var count = Response(doc).DescendantsAndSelf().SingleOrDefault(e => e.Name.LocalName == "SYNCORACOUNT");
        if (!int.TryParse(count?.Value.Trim(), NumberStyles.Integer | NumberStyles.AllowThousands, CultureInfo.InvariantCulture, out int result) || result < 0)
            throw new InvalidDataException("Tally did not return a valid master count.");
        return result;
    }

    internal List<Dictionary<string, object>> ReadRows(XDocument? doc, int expected)
    {
        var collection = Response(doc).DescendantsAndSelf().SingleOrDefault(e => e.Name.LocalName == "COLLECTION")
            ?? throw new InvalidDataException($"{Type}: missing Tally collection.");
        var rows = new List<Dictionary<string, object>>();
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in collection.Elements())
        {
            if (item.Name.LocalName != Tag) throw new InvalidDataException($"{Type}: unexpected object {item.Name.LocalName}.");
            string? Value(string field) => item.Elements().FirstOrDefault(e => e.Name.LocalName == field)?.Value.Trim();
            var name = ((string?)item.Attribute("NAME") ?? Value("NAME"))?.Trim();
            if (string.IsNullOrWhiteSpace(name) || !names.Add(name))
                throw new InvalidDataException($"{Type}: empty or duplicate master name.");
            var row = new Dictionary<string, object> { ["name"] = name };
            foreach (var map in Mappings)
            {
                var value = Value(map[0]);
                if (string.IsNullOrEmpty(value)) continue;
                row[map[1]] = map[1] switch
                {
                    "conversion" or "decimal_places" or "number_of_decimal_places" => decimal.Parse(value, CultureInfo.InvariantCulture),
                    "is_simple_unit" or "in_millions" or "is_revenue" or "is_deemed_positive" or "affects_gross_profit" or "is_active" or "is_tax_invoice" or "is_addable" =>
                        value.ToUpperInvariant() switch { "YES" => true, "NO" => false, _ => throw new InvalidDataException($"{Type}: invalid {map[0]}") },
                    _ => value
                };
            }
            if (Table is "units" or "currencies") row.TryAdd("symbol", name);
            rows.Add(row);
        }
        if (rows.Count != expected) throw new InvalidDataException($"{Type}: Tally count {expected}, parsed {rows.Count}.");
        return rows;
    }
}
