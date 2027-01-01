using System.Xml.Linq;
using TallySyncApp.Models;
using TallySyncApp.Services;

public class MasterFallbackTests
{
    [Theory]
    [InlineData("<HSNCODE>012345</HSNCODE>", "7777", "012345")]
    [InlineData("<HSNDETAILS.LIST><HSNCODE>6404</HSNCODE></HSNDETAILS.LIST>", "7777", "6404")]
    [InlineData("", "7777", "7777")]
    [InlineData("", null, "620444")]
    public void ExistingHsnWinsBeforeFallback(string fields, string? groupCode, string expected)
    {
        var xml = XElement.Parse($"<STOCKITEM>{fields}<HSNDETAILS.LIST/><GSTDETAILS.LIST><HSNCODE>620444</HSNCODE></GSTDETAILS.LIST></STOCKITEM>");
        var code = StockHsn.Read(xml, new DateTime(2027,3,2), out var fallback);
        var item = new StockItem { StockGroup="Group", HsnCode=code, GstHsnFallback=fallback };
        StockHsn.Inherit(new(){item},new(){new(){Name="Group",HsnCode=groupCode}});
        Assert.Equal(expected,item.HsnCode);
    }

    [Fact]
    public void EmptyHsnPlaceholderAllowsGstCodeButExplicitGroupDoesNot()
    {
        var stock = XElement.Parse("<STOCKITEM><HSNDETAILS.LIST/><GSTDETAILS.LIST><APPLICABLEFROM>20260401</APPLICABLEFROM><HSNCODE>620444</HSNCODE></GSTDETAILS.LIST></STOCKITEM>");
        Assert.Null(StockHsn.Read(stock, new DateTime(2026,3,31)));
        Assert.Equal("620444",StockHsn.Read(stock,new DateTime(2026,4,1)));
        stock.Element("HSNDETAILS.LIST")!.Add(new XElement("SRCOFHSNDETAILS","As per Stock Group"));
        Assert.Null(StockHsn.Read(stock,new DateTime(2026,4,1)));
    }

    [Theory]
    [InlineData("As per Masters/Company","Taxable",2027,5)]
    [InlineData("As per Masters/Company","Taxable",2025,-1)]
    [InlineData("As per Masters/Company","Exempt",2027,0)]
    [InlineData("Override","Taxable",2027,-1)]
    public void OnlyUseRequestedMasterRateAtVoucherDate(string source,string taxability,int year,int expected)
    {
        var node = XElement.Parse($"<ROW><GSTRATEINFERAPPLICABILITY>{source}</GSTRATEINFERAPPLICABILITY><GSTOVRDNTAXABILITY>{taxability}</GSTOVRDNTAXABILITY></ROW>");
        var line = new VoucherInventoryEntry{StockItemName="Test"};
        VoucherInvoiceXml.ReadItem(node,line,null);
        var v = new Voucher{VoucherDate=new DateTime(year,3,2),InventoryEntries=new(){line}};
        var masters = new Dictionary<string,StockItem>{{"Test",new StockItem{GstHistory=new(){
            new(){From=new DateTime(2026,4,1),Rate=5},new(){From=new DateTime(2027,4,1),Rate=18}}}}};
        EffectiveStockGst.FillMissing(v,masters);
        Assert.Equal((decimal)expected,line.InvoiceTaxRate ?? -1m);
        line.InvoiceTaxRate=0m;
        EffectiveStockGst.FillMissing(v,masters);
        Assert.Equal(0m,line.InvoiceTaxRate);
    }
}
