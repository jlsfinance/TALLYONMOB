using Xunit;
using System.Xml.Linq;
using TallySyncApp.Services;
using TallySyncApp.Models;
namespace TallySyncApp.Tests;
public class GarmentUdfTests
{
    [Theory]
    [InlineData("7050",174,true)]
    [InlineData("7051",174,false)]
    [InlineData("7050",170,false)]
    public void RequiresBothIndexesAndMatchingTaxableAmount(string sizeIndex, int amount, bool matches)
    {
        var xml = $"<ROW><BILLEDQTY>2 PCS</BILLEDQTY><DISCOUNT>13</DISCOUNT><UDF:UDERPRODUCT.LIST INDEX='6050'><UDF:UDERPRODUCT>AC - 52</UDF:UDERPRODUCT></UDF:UDERPRODUCT.LIST><UDF:UDERNAME.LIST INDEX='{sizeIndex}'><UDF:UDERNAME>16-22</UDF:UDERNAME></UDF:UDERNAME.LIST></ROW>";
        var item = new VoucherInventoryEntry { StockItemName="Original", Quantity=2,Rate=100,Amount=amount };
        VoucherInvoiceXml.ReadItem(XElement.Parse(TallyFastExtractor.SanitizeXml(xml)),item,null);
        Assert.Equal("Original",item.StockItemName);
        Assert.Equal(matches,item.PrintFields!=null);
        if (!matches) return;
        Assert.Equal("AC - 52",item.PrintFields!["design"]);
        Assert.Equal("16-22",item.PrintFields["size_cm"]);
        Assert.Equal("87.00",item.PrintFields["net_rate"]);
    }
}
