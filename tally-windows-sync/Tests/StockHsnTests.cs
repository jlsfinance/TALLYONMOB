using System.Xml.Linq;
using TallySyncApp.Models;
using TallySyncApp.Services;
public class StockHsnTests
{
    [Fact] public void Refresh()
    {
        var date = new DateTime(2026,12,30);
        string? Read(string xml) => StockHsn.Read(XElement.Parse("<STOCKITEM>"+xml+"</STOCKITEM>"),date);
        Assert.Null(Read(""));
        Assert.Equal("01234567",Read("<HSNCODE> 01234567 </HSNCODE>"));
        Assert.Equal("6404",Read("<GSTDETAILS.LIST><HSNORSACCODE>6404</HSNORSACCODE></GSTDETAILS.LIST>"));
        Assert.Equal("84818020",Read(string.Concat(new[]{"20200101","20300101","20260201"}.Zip(new[]{"0000","2222","84818020"},(d,h)=>$"<HSNDETAILS.LIST><APPLICABLEFROM>{d}</APPLICABLEFROM><HSNCODE>{h}</HSNCODE></HSNDETAILS.LIST>"))));
        Assert.Equal("732",Read("<HSNCODE>732</HSNCODE>"));
        Assert.Null(Read("<HSNCODE>Stock Group</HSNCODE>"));
        var item = new StockItem {Name="RTA",StockGroup="TDHD",
            HsnCode=Read("<HSNDETAILS.LIST><SRCOFHSNDETAILS>As per Company/Stock Group</SRCOFHSNDETAILS></HSNDETAILS.LIST>")};
        StockHsn.Inherit(new(){item},new(){new(){Name="TDHD",
            HsnCode=Read("<HSNDETAILS.LIST><APPLICABLEFROM>20250401</APPLICABLEFROM><HSNCODE>11000</HSNCODE></HSNDETAILS.LIST>")}});
        Assert.Equal("11000",item.HsnCode);
    }
    [Fact] public void Groups()
    {
        var items = new List<StockItem>{new(){StockGroup="a"},new(){StockGroup="A",HsnCode="0101"},new(){StockGroup="cycle"}};
        StockHsn.Inherit(items,new(){new(){Name="A",Parent="B"},new(){Name="B",HsnCode="1234"},new(){Name="cycle",Parent="cycle"}});
        Assert.Equal("1234",items[0].HsnCode);
        Assert.Equal("0101",items[1].HsnCode);
        Assert.Null(items[2].HsnCode);
    }
    [Fact] public void Preserve()
    {
        var rows = new List<Dictionary<string,object>>{new(){{"hsn_code","6404"}},new(){{"hsn_code",""}}};
        var missing = StockHsn.SplitMissing(rows);
        Assert.False(Assert.Single(missing).ContainsKey("hsn_code"));
        Assert.Equal("6404",Assert.Single(rows)["hsn_code"]);
    }
}
