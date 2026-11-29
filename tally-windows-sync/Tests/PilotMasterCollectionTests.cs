using System.Xml.Linq;
using TallySyncApp.Services;

namespace TallySyncApp.Tests;

public class PilotMasterCollectionTests
{
    private static PilotMasterCollection Units => PilotMasterCollection.Masters.Single(m => m.Table == "units");

    private static XDocument Export(params XElement[] objects) => new(new XElement("ENVELOPE",
        new XElement("HEADER", new XElement("STATUS", "1")),
        new XElement("BODY", new XElement("DATA", new XElement("COLLECTION", objects)))));

    private static XElement Unit(string name, params XElement[] fields) =>
        new("UNIT", new XAttribute("NAME", name), fields);

    [Fact]
    public void IndependentNameExportValidates22DetailedUnits()
    {
        var names = Enumerable.Range(1, 22).Select(i => $"Unit {i}").ToArray();
        var index = Units.ReadNames(Export(names.Select(n => Unit(n)).ToArray()));
        var detail = Export(names.Reverse().Select(n => Unit(n, new XElement("DECIMALPLACES", 2),
            new XElement("ISSIMPLEUNIT", "Yes"))).ToArray());
        var rows = Units.ReadRows(detail, index);
        Assert.Equal(22, rows.Count);
        Assert.Equal(2, Assert.IsType<int>(rows[0]["number_of_decimal_places"]));
        Assert.Equal(true, rows[0]["is_simple_unit"]);
        Assert.Equal("Unit 22", rows[0]["symbol"]);
    }

    [Theory]
    [InlineData("units", "UNIT", "number_of_decimal_places", "2")]
    [InlineData("units", "UNIT", "number_of_decimal_places", "2.0")]
    [InlineData("currencies", "CURRENCY", "decimal_places", "2.00")]
    public void CloudPayloadWritesPrecisionAsJsonInteger(string table, string tag, string column, string source)
    {
        var master = PilotMasterCollection.Masters.Single(m => m.Table == table);
        var doc = Export(new XElement(tag, new XAttribute("NAME", "Example"),
            new XElement("DECIMALPLACES", source), new XElement("CONVERSION", "0.125")));
        var rows = master.ReadRows(doc, master.ReadNames(doc));
        var json = Newtonsoft.Json.JsonConvert.SerializeObject(rows);
        using var payload = System.Text.Json.JsonDocument.Parse(json);
        var record = payload.RootElement[0];
        Assert.Equal("2", record.GetProperty(column).GetRawText());
        if (table == "units") Assert.Equal(0.125m, record.GetProperty("conversion").GetDecimal());
    }

    [Theory]
    [InlineData("2.5")]
    [InlineData("-1")]
    [InlineData("2147483648")]
    public void InvalidPrecisionStopsBeforeUpload(string source)
    {
        var doc = Export(Unit("Nos", new XElement("DECIMALPLACES", source)));
        Assert.Throws<InvalidDataException>(() => Units.ReadRows(doc, Units.ReadNames(doc)));
    }

    [Theory]
    [InlineData("<ENVELOPE/>")]
    [InlineData("<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY><DATA/></BODY></ENVELOPE>")]
    [InlineData("<ENVELOPE><BODY><DESC><TDL><COLLECTION/></TDL></DESC></BODY></ENVELOPE>")]
    [InlineData("<ENVELOPE><BODY><DATA><COLLECTION/></DATA></BODY></ENVELOPE>")]
    [InlineData("<ENVELOPE><BODY><DATA><COLLECTION><GROUP NAME='x'/></COLLECTION></DATA></BODY></ENVELOPE>")]
    [InlineData("<ENVELOPE><HEADER><STATUS>0</STATUS></HEADER><BODY><DATA><COLLECTION/></DATA></BODY></ENVELOPE>")]
    [InlineData("<ENVELOPE><BODY><DATA><COLLECTION><UNIT NAME='Nos'/><UNIT NAME='nos'/></COLLECTION></DATA></BODY></ENVELOPE>")]
    public void AmbiguousOrIncompleteExportsCannotSupplyCount(string xml) =>
        Assert.Throws<InvalidDataException>(() => Units.ReadNames(XDocument.Parse(xml)));

    [Theory]
    [InlineData("Kg")]
    [InlineData("nos")]
    public void EqualCountsWithDifferentNamesStopWrites(string changed)
    {
        var names = Units.ReadNames(Export(Unit("Nos")));
        Assert.Throws<InvalidDataException>(() => Units.ReadRows(Export(Unit(changed)), names));
    }

    [Fact]
    public void EmptyStockGroupsRequireTwoExplicitMatchingExports()
    {
        var groups = PilotMasterCollection.Masters.Single(m => m.Table == "stock_groups");
        Assert.Empty(groups.ReadRows(Export(), groups.ReadNames(Export())));
        Assert.Throws<InvalidDataException>(() => groups.ReadRows(null, groups.ReadNames(Export())));
    }

    [Fact]
    public void DirectDataObjectsAndNestedAliasesDoNotInflateCount()
    {
        var xml = XDocument.Parse("<ENVELOPE><BODY><DATA><UNIT NAME='Nos'><NAME.LIST><NAME>alias</NAME></NAME.LIST></UNIT></DATA></BODY></ENVELOPE>");
        Assert.Equal(new[] { "Nos" }, Units.ReadNames(xml).ToArray());
    }

    [Fact]
    public void NameAndDetailRequestsUseSeparateNativeExportsForSameCompanyAndType()
    {
        foreach (var type in PilotMasterCollection.Masters)
        {
            var index = XDocument.Parse(type.Request("A & B", true));
            var detail = XDocument.Parse(type.Request("A & B", false));
            foreach (var xml in new[] { index, detail })
            {
                Assert.Equal("A & B", xml.Descendants("SVCURRENTCOMPANY").Single().Value);
                Assert.Equal("Collection", xml.Descendants("HEADER").Single().Element("TYPE")!.Value);
                var collection = xml.Descendants("COLLECTION").Single();
                Assert.Equal(type.Type, collection.Element("TYPE")!.Value);
                Assert.Equal(xml.Descendants("ID").Single().Value, (string?)collection.Attribute("NAME"));
            }
            Assert.NotEqual(index.Descendants("ID").Single().Value, detail.Descendants("ID").Single().Value);
            Assert.Equal("NAME", index.Descendants("NATIVEMETHOD").Single().Value);
            Assert.True(detail.Descendants("NATIVEMETHOD").Count() > 1);
        }
    }
}
