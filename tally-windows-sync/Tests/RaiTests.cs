using Xunit;
using System.Xml.Linq;
using TallySyncApp.Models;
using TallySyncApp.Services;
public class RaiTests
{
    [Fact] public void NestedReportRequiresMatchingStock()
    {
        var node=XElement.Parse("<ROW><RAI_DESIGNCODE>ABC</RAI_DESIGNCODE><RAI_SIZEINCM>16-22</RAI_SIZEINCM><RAI_RATE>100</RAI_RATE><RAI_DISCOUNT>13 %</RAI_DISCOUNT><RAI_NETRATE>87</RAI_NETRATE><RAI_QTYINPIECES>2</RAI_QTYINPIECES><RAI_TAXABLEVALUE>174</RAI_TAXABLEVALUE><RAI_GSTRATE>5 %</RAI_GSTRATE><RAI_HSNACS>620444</RAI_HSNACS></ROW>");
        var line=new VoucherInventoryEntry {StockItemName="Sample",Rate=100,Amount=174,Quantity=2};
        VoucherInvoiceXml.ReadRaiDetails(node,line);
        Assert.Contains("ABC",line.ItemDescription);
        Assert.Equal(13m,line.DiscountPercent);
        Assert.Equal(5m,line.InvoiceTaxRate);
        line.Quantity=3;
        Assert.Throws<InvalidDataException>(()=>VoucherInvoiceXml.ReadRaiDetails(node,line));
        Assert.Throws<InvalidDataException>(()=>VoucherInvoiceXml.ReadRaiDetails(node,new VoucherInventoryEntry()));
    }
}
