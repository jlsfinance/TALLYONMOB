using System.Xml.Linq;
using TallySyncApp.Services;

namespace TallySyncApp.Tests;

public class PilotMasterCollectionTests
{
    private static PilotMasterCollection Units => PilotMasterCollection.Masters.Single(m => m.Table == "units");

    [Fact]
    public void UnitCollectionMatchesIndependentCountAndKeepsDecimalPlaces()
    {
        var xml = new XDocument(new XElement("ENVELOPE", new XElement("COLLECTION",
            Enumerable.Range(1, 22).Select(i => new XElement("UNIT", new XAttribute("NAME", $"Unit {i}"),
                new XElement("DECIMALPLACES", 2), new XElement("ISSIMPLEUNIT", "Yes"))))));
        var count = PilotMasterCollection.ReadCount(XDocument.Parse("<ENVELOPE><SYNCORACOUNT>22</SYNCORACOUNT></ENVELOPE>"));
        var rows = Units.ReadRows(xml, count);
        Assert.Equal(22, rows.Count);
        Assert.Equal(2m, rows[0]["number_of_decimal_places"]);
        Assert.Equal(true, rows[0]["is_simple_unit"]);
        Assert.Equal("Unit 22", rows[^1]["symbol"]);
    }

    [Theory]
    [InlineData("<ENVELOPE/>", 0)]
    [InlineData("<ENVELOPE><COLLECTION/></ENVELOPE>", 22)]
    [InlineData("<ENVELOPE><LINEERROR>Missing report</LINEERROR><COLLECTION/></ENVELOPE>", 0)]
    [InlineData("<ENVELOPE><COLLECTION><GROUP NAME='x'/></COLLECTION></ENVELOPE>", 0)]
    [InlineData("<ENVELOPE><COLLECTION><UNIT NAME='Nos'/><UNIT NAME='nos'/></COLLECTION></ENVELOPE>", 2)]
    public void IncompleteOrAmbiguousExportStopsWrites(string xml, int count) =>
        Assert.Throws<InvalidDataException>(() => Units.ReadRows(XDocument.Parse(xml), count));

    [Fact]
    public void EmptyStockGroupCollectionCanMatchZero()
    {
        var groups = PilotMasterCollection.Masters.Single(m => m.Table == "stock_groups");
        Assert.Empty(groups.ReadRows(XDocument.Parse("<ENVELOPE><COLLECTION/></ENVELOPE>"), 0));
        Assert.Throws<InvalidDataException>(() => PilotMasterCollection.ReadCount(XDocument.Parse("<ENVELOPE/>")));
    }

    [Fact]
    public void ExportAndCountExplicitlyTargetSelectedCompanyAndSameType()
    {
        foreach (var type in PilotMasterCollection.Masters)
        {
            var read = XDocument.Parse(type.Request("A & B", false));
            var count = XDocument.Parse(type.Request("A & B", true));
            Assert.Equal("A & B", read.Descendants("SVCURRENTCOMPANY").Single().Value);
            Assert.Equal("A & B", count.Descendants("SVCURRENTCOMPANY").Single().Value);
            Assert.Equal(type.Type, read.Descendants("COLLECTION").Single().Element("TYPE")!.Value);
            Assert.Equal("$$NumItems:" + read.Descendants("ID").Single().Value, count.Descendants("SET").Single().Value);
        }
    }
}
