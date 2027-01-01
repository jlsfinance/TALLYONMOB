using Xunit;
using System.Xml.Linq;
using TallySyncApp.Models;
using TallySyncApp.Services;

public class RaiBatchTests
{
    [Fact]
    public void Reads250VouchersInThreeChunksWithoutMixingStockLines()
    {
        var sizes = new List<int>();
        foreach(var batch in Enumerable.Range(1,250).Chunk(100))
        {
            sizes.Add(batch.Length);
            var queue = new List<Voucher>();
            foreach(var id in batch)
            {
                var voucher = new XElement("VOUCHER");
                var items = new List<VoucherInventoryEntry>();
                for(int i=1;i<=13;i++)
                {
                    var xml = XElement.Parse($"<ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>Item{i}</STOCKITEMNAME><RAI_DESIGNCODE>D{id}-{i}</RAI_DESIGNCODE><RAI_SIZEINCM>16-22</RAI_SIZEINCM><RAI_RATE>100</RAI_RATE><RAI_DISCOUNT>13 %</RAI_DISCOUNT><RAI_NETRATE>87</RAI_NETRATE><RAI_QTYINPIECES>2</RAI_QTYINPIECES><RAI_TAXABLEVALUE>174</RAI_TAXABLEVALUE><RAI_GSTRATE>5 %</RAI_GSTRATE><RAI_HSNACS>620444</RAI_HSNACS></ALLINVENTORYENTRIES.LIST>");
                    voucher.Add(xml);
                    var item=new VoucherInventoryEntry { StockItemName=$"Item{i}", Quantity=2, Rate=100, Amount=174 };
                    VoucherInvoiceXml.ReadItem(xml,item,null);
                    Assert.Equal($"D{id}-{i}",item.PrintFields!["design"]);
                    Assert.Equal("87.00",item.PrintFields["net_rate"]);
                    items.Add(item);
                }
                queue.Add(new Voucher { InventoryEntries = items, AlterId=id.ToString() });
                VoucherInvoiceXml.CheckPrintCoverage(voucher,items);
                Assert.Throws<InvalidDataException>(()=>VoucherInvoiceXml.CheckPrintCoverage(voucher,items.Skip(1)));
            }
            var restored = VoucherBatchPayloadCodec.Deserialize(VoucherBatchPayloadCodec.Serialize(queue));
            Assert.Equal(batch.Length,restored.Count);
            foreach(var bill in restored)
            {
                Assert.Equal(13,bill.InventoryEntries.Count);
                for(int index=0;index<13;index++)
                    Assert.Equal($"D{bill.AlterId}-{index+1}",bill.InventoryEntries[index].PrintFields!["design"]);
            }
        }
        Assert.Equal(new[]{100,100,50},sizes);
    }
    [Fact]
    public void ExportedReportIsNotAVoucher()
    {
        var report=XElement.Parse("<ENVELOPE><RAI_DESIGNCODE>123</RAI_DESIGNCODE></ENVELOPE>");
        Assert.Throws<InvalidDataException>(()=>VoucherInvoiceXml.CheckPrintCoverage(report,Array.Empty<VoucherInventoryEntry>()));
    }

    [Fact]
    public void StandardItemUnchanged()
    {
        var item=new VoucherInventoryEntry {StockItemName="Shirt",Rate=100,Quantity=1,Amount=100};
        VoucherInvoiceXml.ReadItem(XElement.Parse("<ROW><RAI_DESIGNCODE/></ROW>"),item,null);
        Assert.Null(item.PrintFields);
        Assert.Empty(VoucherInvoiceXml.PrintFetch(null));
    }
    [Fact]
    public async Task AutoDetectsWithoutACompanySetting()
    {
        foreach (var company in new[] { "Test Garments", "Other Store" })
        {
            var extra = VoucherInvoiceXml.PrintFetch(company);
            Assert.Contains("ALLINVENTORYENTRIES.RAI_DESIGNCODE", extra);
            Assert.DoesNotContain(company, extra);
            var count = 0;
            var response = XDocument.Parse("<ENVELOPE><VOUCHER><ALLINVENTORYENTRIES.LIST><RAI_DESIGNCODE>D</RAI_DESIGNCODE></ALLINVENTORYENTRIES.LIST></VOUCHER></ENVELOPE>");
            var doc = await VoucherInvoiceXml.ReadCollectionAsync("<FETCH>GUID"+extra+"</FETCH>",company,
                _ => { count++; return Task.FromResult<XDocument?>(response); }, "auto");
            Assert.Same(response, doc);
            Assert.Equal(1,count);
        }
    }

    [Theory]
    [InlineData("<ENVELOPE><LINEERROR>Unknown method</LINEERROR></ENVELOPE>")]
    [InlineData("<ENVELOPE/>")]
    [InlineData(null)]
    public async Task UnsupportedMethodsRetryExactStandardBatch(string? xml)
    {
        const string company = "Ordinary";
        var extra = VoucherInvoiceXml.PrintFetch(company);
        var original = "<FETCH>GUID, ALTERID</FETCH><FILTER>Batch42</FILTER>";
        var query = original.Replace("</FETCH>",extra+"</FETCH>");
        var calls = new List<string>();
        var doc = await VoucherInvoiceXml.ReadCollectionAsync(query,company,q=>{
            calls.Add(q);
            return Task.FromResult<XDocument?>(calls.Count==1 ?
                (xml==null?null:XDocument.Parse(xml)) : XDocument.Parse("<ENVELOPE><VOUCHER/></ENVELOPE>"));
        }, Guid.NewGuid().ToString());
        Assert.Equal(new[]{query,original},calls);
        Assert.Single(doc!.Descendants("VOUCHER"));
    }

    [Fact]
    public async Task FlatReportDoesNotBecomeASyncedBill()
    {
        var query = "<FETCH>GUID"+VoucherInvoiceXml.PrintFetch("A")+"</FETCH>";
        await Assert.ThrowsAsync<InvalidDataException>(()=>VoucherInvoiceXml.ReadCollectionAsync(query,"A",
            _=>Task.FromResult<XDocument?>(XDocument.Parse("<ENVELOPE><RAI_DESIGNCODE>D</RAI_DESIGNCODE></ENVELOPE>")), "flat"));
    }

    [Fact]
    public async Task FirstStockBatchDecidesPerEndpointAndCompany()
    {
        var endpoint=Guid.NewGuid().ToString();
        var extra=VoucherInvoiceXml.PrintFetch("A");
        var query="<FETCH>GUID"+extra+"</FETCH>";
        async Task Check(string host,string company,bool ask,string body)
        {
            await VoucherInvoiceXml.ReadCollectionAsync(query,company,q=>{
                Assert.Equal(ask,q.Contains("RAI_DESIGNCODE"));
                return Task.FromResult<XDocument?>(XDocument.Parse("<VOUCHER>"+body+"</VOUCHER>"));
            },host);
        }
        const string stock="<STOCKITEMNAME>Test</STOCKITEMNAME>";
        await Check(endpoint,"A",true,"<VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME>");
        await Check(endpoint,"A",true,stock);
        await Check(endpoint," a ",false,stock);
        await Check(endpoint,"B",true,stock+"<RAI_DESIGNCODE>1</RAI_DESIGNCODE>");
        await Check(endpoint,"B",true,stock);
        await Check(endpoint,"B",true,stock);
        await Check(endpoint+"2","A",true,stock);
    }
}
