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
}
