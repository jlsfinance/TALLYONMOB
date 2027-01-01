using System.Xml.Linq;
using TallySyncApp.Models;
using TallySyncApp.Services;
using Xunit;
namespace TallySyncApp.Tests;
public class RaiFlatVoucherTests
{
    static XElement Bill(string id = "10") => XElement.Parse($"<VOUCHER><MASTERID>{id}</MASTERID><PARTYLEDGERNAME>Buyer</PARTYLEDGERNAME><ALLLEDGERENTRIES.LIST><LEDGERNAME>Sales</LEDGERNAME><AMOUNT>174</AMOUNT></ALLLEDGERENTRIES.LIST><RAI_HSNACS>620444</RAI_HSNACS><RAI_GSTRATE>5 %</RAI_GSTRATE><RAI_DESIGNCODE>D1</RAI_DESIGNCODE><RAI_SIZEINCM>16-22</RAI_SIZEINCM><RAI_QTYINPIECES>2</RAI_QTYINPIECES><RAI_RATE>100</RAI_RATE><RAI_DISCOUNT>13 %</RAI_DISCOUNT><RAI_NETRATE>87</RAI_NETRATE><RAI_TAXABLEVALUE>174</RAI_TAXABLEVALUE></VOUCHER>");
    [Fact]
    public void FlatLinesStayInTheirVoucher()
    {
        var rows = new List<VoucherInventoryEntry>();
        VoucherInvoiceXml.CompleteStock(Bill(), rows);
        Assert.Equal("D1", Assert.Single(rows).PrintFields!["design"]);
        Assert.Equal(5m, rows[0].InvoiceTaxRate);
        Assert.Throws<InvalidDataException>(()=>VoucherInvoiceXml.CompleteStock(Bill(""),new()));
        var broken=Bill();
        broken.Descendants("AMOUNT").Single().Value="175";
        Assert.Throws<InvalidDataException>(()=>VoucherInvoiceXml.CompleteStock(broken,new()));
        broken.Element("RAI_RATE")!.Remove();
        Assert.Throws<InvalidDataException>(()=>VoucherInvoiceXml.ReadFlatRows(broken));
        var report=new XElement("ENVELOPE",Bill().Elements());
        Assert.Throws<InvalidDataException>(()=>VoucherInvoiceXml.CompleteStock(report,new()));
    }
    [Fact]
    public void LedgerInventoryIsFallbackOnly()
    {
        var bill=XElement.Parse("<VOUCHER><ALLLEDGERENTRIES.LIST><INVENTORYALLOCATIONS.LIST><STOCKITEMNAME>Nested</STOCKITEMNAME></INVENTORYALLOCATIONS.LIST></ALLLEDGERENTRIES.LIST></VOUCHER>");
        Assert.Equal("Nested", Assert.Single(VoucherInvoiceXml.StockNodes(bill,Array.Empty<XElement>())).Value);
        var original=XElement.Parse("<ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>Original</STOCKITEMNAME></ALLINVENTORYENTRIES.LIST>");
        Assert.Same(original, Assert.Single(VoucherInvoiceXml.StockNodes(bill,new[]{original})));
    }
}
