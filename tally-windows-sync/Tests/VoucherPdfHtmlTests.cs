using TallySyncApp.Models;
using TallySyncApp.Services;
using System.Xml.Linq;

public class VoucherPdfHtmlTests
{
    [Fact]
    public void SalesRendersInvoiceWithItemsAndEscapesText()
    {
        var company = new Company { Name = "Mgs & Co", Gstin = "08ABCDE1234F1Z5", Address = "Nimbawas" };
        var voucher = new Voucher
        {
            VoucherType = "Sales",
            VoucherNumber = "42",
            VoucherDate = new DateTime(2026, 11, 10),
            PartyName = "<Ram>",
            TotalAmount = 1180m,
            InventoryEntries = new()
            {
                new() { StockItemName = "Shoe", HsnCode = "6403", Quantity = 2, Unit = "PCS", Rate = 500, Amount = 1000 }
            },
            LedgerEntries = new()
            {
                new() { LedgerName = "Ram", Amount = 1180, IsDebit = true },
                new() { LedgerName = "Sales", Amount = 1000, IsDebit = false },
                new() { LedgerName = "Output CGST", Amount = 90, IsDebit = false },
                new() { LedgerName = "Output SGST", Amount = 90, IsDebit = false }
            }
        };

        string html = VoucherPdfHtml.Build(company, voucher);

        Assert.Contains("TAX INVOICE", html);
        Assert.Contains("GSTIN: 08ABCDE1234F1Z5", html);
        Assert.Contains("Mgs &amp; Co", html);
        Assert.Contains("&lt;Ram&gt;", html);
        Assert.Contains("Shoe", html);
        Assert.Contains("6403", html);
        Assert.Contains("₹1,180.00", html);
        Assert.Contains("Output CGST", html);
    }

    [Fact]
    public void InvoiceSplitsTaxableValueFromTaxLines()
    {
        var voucher = new Voucher
        {
            VoucherType = "Purchase",
            VoucherNumber = "7",
            VoucherDate = new DateTime(2026, 11, 10),
            TotalAmount = 1180m,
            InventoryEntries = new()
            {
                new() { StockItemName = "Shoe", Quantity = 2, Rate = 500, Amount = 1000, TaxRate = 18 }
            },
            LedgerEntries = new()
            {
                new() { LedgerName = "Input IGST", Amount = 180, IsDebit = true }
            }
        };

        string html = VoucherPdfHtml.Build(new Company { Name = "Mgs" }, voucher);

        Assert.Contains("Taxable Value</td><td class='num'>1,000.00", html);
        Assert.Contains("Input IGST</td><td class='num'>180.00", html);
        Assert.Contains("One Thousand One Hundred Eighty Rupees Only", html);
    }

    [Fact]
    public void ReceiptStaysAVoucherWithDebitAndCreditColumns()
    {
        var voucher = new Voucher
        {
            VoucherType = "Receipt",
            VoucherNumber = "1",
            VoucherDate = new DateTime(2026, 11, 10),
            TotalAmount = 500m,
            LedgerEntries = new()
            {
                new() { LedgerName = "HDFC", Amount = 500, IsDebit = true },
                new() { LedgerName = "Ram", Amount = 500, IsDebit = false }
            }
        };

        string html = VoucherPdfHtml.Build(new Company { Name = "Mgs" }, voucher);

        Assert.DoesNotContain("TAX INVOICE", html);
        Assert.Contains("RECEIPT", html);
        Assert.Contains("<td class='num'>500.00</td><td class='num'></td>", html);
        Assert.Contains("<td class='num'></td><td class='num'>500.00</td>", html);
        Assert.Contains("Five Hundred Rupees Only", html);
    }

    [Fact]
    public void RepeatedTallyLedgerLineIsPrintedOnlyOnce()
    {
        // Tally hands the same ledger line twice; the cloud stores one copy, so the PDF must too.
        var voucher = new Voucher
        {
            VoucherType = "Sales",
            VoucherNumber = "95",
            VoucherDate = new DateTime(2026, 12, 1),
            PartyName = "BAIRATHI SHOE COMPANY PVT. LTD.",
            TotalAmount = 9975m,
            InventoryEntries = new()
            {
                new() { StockItemName = "5star", Quantity = 100, Rate = 100, Amount = 9500 }
            },
            LedgerEntries = new()
            {
                new() { LedgerName = "BAIRATHI SHOE COMPANY PVT. LTD.", Amount = 9975m, IsDebit = true },
                new() { LedgerName = "CGST", Amount = 237.50m, IsDebit = false },
                new() { LedgerName = "SGST", Amount = 237.50m, IsDebit = false },
                new() { LedgerName = "BAIRATHI SHOE COMPANY PVT. LTD.", Amount = 9975m, IsDebit = true },
                new() { LedgerName = "SALE", Amount = 9500m, IsDebit = false },
                new() { LedgerName = "CGST", Amount = 237.50m, IsDebit = false },
                new() { LedgerName = "SGST", Amount = 237.50m, IsDebit = false },
            }
        };

        string html = VoucherPdfHtml.Build(new Company { Name = "MGS" }, voucher);

        Assert.Equal(1, CountOccurrences(html, "<td>CGST</td>"));
        Assert.Equal(1, CountOccurrences(html, "<td>SGST</td>"));
        Assert.Contains("237.50", html);
    }

    private static int CountOccurrences(string text, string needle)
    {
        int count = 0, index = 0;
        while ((index = text.IndexOf(needle, index, StringComparison.Ordinal)) >= 0)
        {
            count++;
            index += needle.Length;
        }
        return count;
    }

    [Fact]
    public void SalesAndStockCreditNotesPrintTheBilledFieldsAndSignedAdjustments()
    {
        var source = XElement.Parse("""
            <VOUCHER>
              <ADDRESS.LIST><ADDRESS>12 Demo Street</ADDRESS></ADDRESS.LIST>
              <PARTYPINCODE>302001</PARTYPINCODE><PARTYGSTIN>08TESTGST</PARTYGSTIN>
              <STATENAME>Rajasthan</STATENAME><PLACEOFSUPPLY>Rajasthan</PLACEOFSUPPLY>
              <ALLINVENTORYENTRIES.LIST>
                <ACTUALQTY>3 pcs</ACTUALQTY><BILLEDQTY>2 pcs</BILLEDQTY><RATE>100/pcs</RATE>
                <DISCOUNT>5%</DISCOUNT><GSTHSNNAME>6403</GSTHSNNAME>
                <RATEDETAILS.LIST><GSTRATEDUTYHEAD>Central Tax</GSTRATEDUTYHEAD><GSTRATE>9</GSTRATE></RATEDETAILS.LIST>
                <RATEDETAILS.LIST><GSTRATEDUTYHEAD>State Tax</GSTRATEDUTYHEAD><GSTRATE>9</GSTRATE></RATEDETAILS.LIST>
                <ACCOUNTINGALLOCATIONS.LIST><LEDGERNAME>Local Sales Master</LEDGERNAME></ACCOUNTINGALLOCATIONS.LIST>
              </ALLINVENTORYENTRIES.LIST>
            </VOUCHER>
            """);
        var stock = new VoucherInventoryEntry { StockItemName = "Test item", Rate = 100, Quantity = 3, Amount = 190 };
        var itemXml = source.Element("ALLINVENTORYENTRIES.LIST")!;
        VoucherInvoiceXml.ReadItem(itemXml, stock, null);
        var voucher = new Voucher
        {
            VoucherType = "Credit Note", VoucherNumber = "TEST-1", PartyName = "Test buyer",
            TotalAmount = 223.70m, InventoryEntries = [stock],
            LedgerEntries =
            [
                new() { LedgerName = "Test buyer", Amount = 223.70m },
                new() { LedgerName = "Local Sales Master", Amount = 190m, IsDebit = true },
                new() { LedgerName = "Bill Discount", Amount = 10m },
                new() { LedgerName = "Freight", Amount = 8m, IsDebit = true },
                new() { LedgerName = "Packing", Amount = 2m, IsDebit = true },
                new() { LedgerName = "CGST", Amount = 17.10m, IsDebit = true },
                new() { LedgerName = "SGST", Amount = 17.10m, IsDebit = true },
                new() { LedgerName = "Round Off", Amount = .50m }
            ]
        };
        VoucherInvoiceXml.ReadParty(source, voucher.InvoiceDetails);
        VoucherInvoiceXml.ReadItemLedgers(itemXml, voucher.InvoiceDetails);
        var html = VoucherPdfHtml.Build(new Company { Name = "Fixture Company" }, voucher,
            new VoucherInvoiceBankDetails("Fixture Bank", "00000001", "TEST0000001", "Fixture Branch"));
        Assert.Contains("CREDIT NOTE", html);
        Assert.Contains("Actual Qty", html);
        Assert.Contains("Billed Qty", html);
        Assert.Contains("<td class='num'>3</td><td class='num'>2</td>", html);
        Assert.Contains("<td>pcs</td><td class='num'>5</td><td class='num'>18</td>", html);
        Assert.Contains("<td>6403</td>", html);
        Assert.Contains("Bill Discount</td><td class='num'>-10.00", html);
        Assert.Contains("Freight</td><td class='num'>8.00", html);
        Assert.Contains("Packing</td><td class='num'>2.00", html);
        Assert.Contains("Round Off</td><td class='num'>-0.50", html);
        Assert.Contains("HSN-wise Tax Summary", html);
        Assert.Contains("12 Demo Street, 302001", html);
        Assert.Contains("Place of Supply: Rajasthan", html);
        Assert.Contains("Bank: Fixture Bank", html);
        Assert.Contains("IFSC: TEST0000001", html);
        Assert.Contains("Authorized Signatory", html);
        Assert.DoesNotContain("Unallocated voucher balance", html);
        Assert.DoesNotContain("GST without item allocation", html);

        stock.InvoiceTaxRate = null;
        var fromPostedTax = VoucherPdfHtml.Build(new Company { Name = "Fixture Company" }, voucher);
        Assert.Contains("<td>pcs</td><td class='num'>5</td><td class='num'>18</td>", fromPostedTax);
        Assert.DoesNotContain("GST without item allocation", fromPostedTax);

        voucher.LedgerEntries.Single(entry => entry.LedgerName == "Freight").Amount = 11;
        var ambiguousTaxBase = VoucherPdfHtml.Build(new Company { Name = "Fixture Company" }, voucher);
        Assert.Contains("<td>pcs</td><td class='num'>5</td><td class='num'>-</td>", ambiguousTaxBase);
        Assert.Contains("GST without item allocation", ambiguousTaxBase);
    }

    [Fact]
    public void UsesOnlyAnUnambiguousCompanyBankOnCustomerDocuments()
    {
        var response = XDocument.Parse("""
            <ENVELOPE><BODY><DATA><COLLECTION>
              <LEDGER NAME="Customer"><PARENT>Sundry Debtors</PARENT><BANKACNO>123</BANKACNO><IFSCODE>CUST0000001</IFSCODE></LEDGER>
              <LEDGER NAME="Operating Bank"><PARENT>Bank Accounts</PARENT><BANKACNO>456</BANKACNO><IFSCODE>TEST0000001</IFSCODE></LEDGER>
            </COLLECTION></DATA></BODY></ENVELOPE>
            """);
        var bank = VoucherInvoiceXml.ReadCompanyBank(response);
        Assert.Equal("Operating Bank", bank?.Name);
        Assert.Equal("456", bank?.Account);

        response.Descendants("COLLECTION").Single().Add(XElement.Parse("""
            <LEDGER NAME="Second Bank"><PARENT>Bank Accounts</PARENT><BANKACNO>789</BANKACNO><IFSCODE>TEST0000002</IFSCODE></LEDGER>
            """));
        Assert.Null(VoucherInvoiceXml.ReadCompanyBank(response));
    }

    [Theory]
    [InlineData(0, "Zero Rupees Only")]
    [InlineData(20498.11, "Twenty Thousand Four Hundred Ninety Eight Rupees and Eleven Paise Only")]
    [InlineData(1500000, "Fifteen Lakh Rupees Only")]
    [InlineData(-75.5, "Minus Seventy Five Rupees and Fifty Paise Only")]
    public void AmountInWordsFollowsIndianGrouping(decimal amount, string expected)
    {
        Assert.Equal(expected, VoucherPdfHtml.AmountInWords(amount));
    }
}
