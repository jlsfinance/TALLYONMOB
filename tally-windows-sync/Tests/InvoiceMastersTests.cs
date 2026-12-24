using System.Xml.Linq;
using Newtonsoft.Json.Linq;
using TallySyncApp.Models;
using TallySyncApp.Services;

namespace TallySyncApp.Tests;
public class InvoiceMastersTests
{
    [Theory]
    [InlineData("<ADDRESS.LIST><ADDRESS>Test lane</ADDRESS><ADDRESS>Demo City</ADDRESS></ADDRESS.LIST>", "Test lane, Demo City")]
    [InlineData("<ADDRESS>Test lane</ADDRESS>", "Test lane")]
    [InlineData("<ADDRESS.LIST><ADDRESS>Demo State</ADDRESS></ADDRESS.LIST><MAILINGADDRESS>Test lane</MAILINGADDRESS>", "Test lane")]
    [InlineData("<ADDRESS>Demo State, 123456</ADDRESS>", null)]
    [InlineData("<ADDRESS>Demo State</ADDRESS><LEDGER><ADDRESS>Buyer road</ADDRESS></LEDGER>", null)]
    public void ReadsOnlySellerAddress(string fields,string? expected) =>
        Assert.Equal(expected,InvoiceMasters.Address(XElement.Parse("<COMPANY>"+fields+"</COMPANY>"),"Demo State","123456"));

    [Fact]
    public void RegistrationFallbackRequiresOneMatchingSeller()
    {
        var doc=XDocument.Parse("<R><TAXUNIT><GSTREGNUMBER>TEST</GSTREGNUMBER><ADDRESS>A lane</ADDRESS></TAXUNIT></R>");
        Assert.Null(InvoiceMasters.RegistrationAddress(doc,"OTHER",null,null));
        Assert.Equal("A lane",InvoiceMasters.RegistrationAddress(doc,"TEST",null,null));
        doc.Root!.Add(new XElement(doc.Descendants("TAXUNIT").First()));
        Assert.Null(InvoiceMasters.RegistrationAddress(doc,"TEST",null,null));
    }

    [Fact]
    public void FailedMasterWaitsForRetryAndCrossCompanyRowsCannotReleaseInvoice()
    {
        var party = new PendingTransaction { CompanyId="A",Id="party", TransactionType="LEDGER_CREATE",Status="synced" };
        var stock = new PendingTransaction { CompanyId="A",Id="stock",TransactionType="STOCK_ITEM_CREATE",Status="failed" };
        var bill = new PendingTransaction { CompanyId="A",Id="bill",TransactionType="Sales",
            VoucherData=JObject.Parse("""{"master_dependencies":["party","stock"]}""") };
        var rows=new[]{bill,stock,party};
        Assert.Equal(new[]{party,stock,bill},rows.OrderBy(InvoiceMasters.Priority));
        var ids=InvoiceMasters.Dependencies(bill);
        Assert.False(InvoiceMasters.Ready("A",ids,rows));
        stock.Status="processing";
        Assert.False(InvoiceMasters.Ready("A",ids,rows));
        stock.Status="synced";
        Assert.True(InvoiceMasters.Ready("A",ids,rows));
        stock.CompanyId="B";
        Assert.False(InvoiceMasters.Ready("A",ids,rows));
        Assert.False(InvoiceMasters.Ready("A",ids,new[]{party}));
    }
}
