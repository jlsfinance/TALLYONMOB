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

    internal string Request(string company, bool namesOnly)
    {
        var id = namesOnly ? Collection + "Names" : Collection;
        var methods = namesOnly ? new[] { "NAME" } : Mappings.Select(m => m[0]).Prepend("NAME");
        var collection = new XElement("COLLECTION", new XAttribute("NAME", id), new XAttribute("ISINITIALIZE", "Yes"),
            new XElement("TYPE", Type), methods.Select(m => new XElement("NATIVEMETHOD", m)));
        return new XElement("ENVELOPE", new XElement("HEADER", new XElement("VERSION", 1),
            new XElement("TALLYREQUEST", "Export"), new XElement("TYPE", "Collection"), new XElement("ID", id)),
            new XElement("BODY", new XElement("DESC", new XElement("STATICVARIABLES",
                new XElement("SVCURRENTCOMPANY", company), new XElement("SVEXPORTFORMAT", "$$SysName:XML")),
                new XElement("TDL", new XElement("TDLMESSAGE", collection))))).ToString();
    }

    private Dictionary<string, XElement> ReadObjects(XDocument? doc)
    {
        var root = doc?.Root ?? throw new InvalidDataException($"{Type}: missing Tally export response.");
        XElement? Child(XElement? parent, string name) => parent?.Elements().SingleOrDefault(e => e.Name.LocalName == name);
        var status = Child(Child(root, "HEADER"), "STATUS")?.Value.Trim();
        if (root.DescendantsAndSelf().Any(e => e.Name.LocalName == "LINEERROR") || (status != null && status != "1"))
            throw new InvalidDataException($"{Type}: Tally rejected the collection export.");
        var data = Child(Child(root, "BODY"), "DATA");
        var collection = Child(data, "COLLECTION");
        // Some exports put the objects directly in DATA. A bare empty DATA or a
        // TDL definition echoed under DESC cannot establish an empty collection.
        var objects = collection ?? (data?.Elements().Any() == true ? data : null)
            ?? throw new InvalidDataException($"{Type}: expected a Tally collection in BODY/DATA (root {root.Name.LocalName}).");
        var result = new Dictionary<string, XElement>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in objects.Elements())
        {
            if (item.Name.LocalName != Tag)
                throw new InvalidDataException($"{Type}: unexpected object {item.Name.LocalName}.");
            var name = ((string?)item.Attribute("NAME") ?? Child(item, "NAME")?.Value)?.Trim();
            if (string.IsNullOrWhiteSpace(name) || !result.TryAdd(name, item))
                throw new InvalidDataException($"{Type}: empty or duplicate master name.");
        }
        if (result.Count == 0 && status != "1")
            throw new InvalidDataException($"{Type}: Tally did not confirm an empty collection.");
        return result;
    }

    internal HashSet<string> ReadNames(XDocument? doc) =>
        ReadObjects(doc).Keys.ToHashSet(StringComparer.Ordinal);

    internal List<Dictionary<string, object>> ReadRows(XDocument? doc, IReadOnlySet<string> expected)
    {
        var objects = ReadObjects(doc);
        if (!expected.SetEquals(objects.Keys))
            throw new InvalidDataException($"{Type}: name index and detail export differ (index {expected.Count}, detail {objects.Count}). Retry after Tally changes finish.");
        var rows = new List<Dictionary<string, object>>(objects.Count);
        foreach (var (name, item) in objects)
        {
            string? Value(string field) => item.Elements().FirstOrDefault(e => e.Name.LocalName == field)?.Value.Trim();
            var row = new Dictionary<string, object> { ["name"] = name };
            foreach (var map in Mappings)
            {
                var value = Value(map[0]);
                if (string.IsNullOrEmpty(value)) continue;
                row[map[1]] = map[1] switch
                {
                    "conversion" => decimal.Parse(value, CultureInfo.InvariantCulture),
                    "decimal_places" or "number_of_decimal_places" =>
                        int.TryParse(value, NumberStyles.AllowDecimalPoint | NumberStyles.AllowLeadingSign,
                            CultureInfo.InvariantCulture, out int places) && places >= 0
                            ? places : throw new InvalidDataException($"{Type}: invalid DECIMALPLACES '{value}'."),
                    "is_simple_unit" or "in_millions" or "is_revenue" or "is_deemed_positive" or "affects_gross_profit" or "is_active" or "is_tax_invoice" or "is_addable" =>
                        value.ToUpperInvariant() switch { "YES" => true, "NO" => false, _ => throw new InvalidDataException($"{Type}: invalid {map[0]}") },
                    _ => value
                };
            }
            if (Table is "units" or "currencies") row.TryAdd("symbol", name);
            rows.Add(row);
        }
        return rows;
    }
}
