using System.Globalization;
using System.Xml.Linq;
using Newtonsoft.Json.Linq;
using TallySyncApp.Models;
using TallySyncApp.Services;

namespace TallySyncApp.Tests;

public class VoucherPushXmlBuilderTests
{
    [Theory]
    [InlineData("items")]
    [InlineData("inventory_entries")]
    [InlineData("stock_entries")]
    public void RecheckLiveMrpForDefaultsAndOverrides(string field)
    {
        var item = new JObject { ["stock_item_name"] = "New GST item", ["mrp_rate"] = 1040 };
        var data = new JObject { ["inventory_entries"] = new JArray(), [field] = new JArray(item) };
        Assert.True(VoucherInventoryPayload.RequiresFreshMrp(data));
        item["mrp_modified"] = true;
        Assert.True(VoucherInventoryPayload.RequiresFreshMrp(data));
        Assert.True(VoucherInventoryPayload.RequiresFreshMrp(data.ToString()));
        Assert.Single(VoucherInventoryPayload.Read(data));
        item["mrp_modified"] = false;
        Assert.True(VoucherInventoryPayload.RequiresFreshMrp(data));
    }

    private static VoucherPushContext CreateContext()
    {
        var ctx = new VoucherPushContext
        {
            Ledgers = new List<Ledger>
            {
                new() { Name = "Jaipur Customer", ParentGroup = "Sundry Debtors", Gstin = "08AAAAA0000A1Z5", State = "Rajasthan", Address = "MI Road\nJaipur, Rajasthan" },
                new() { Name = "Gujarat Buyer", ParentGroup = "Sundry Debtors", Gstin = "24BBBBB0000B1Z5", State = "Gujarat", Address = "Ring Road\nSurat, Gujarat" },
                new() { Name = "Supplier Co", ParentGroup = "Sundry Creditors", Gstin = "08CCCCC0000C1Z5", State = "Rajasthan", Address = "Industrial Area, Kota" },
                new() { Name = "Sales", ParentGroup = "Sales Accounts" },
                new() { Name = "Purchase", ParentGroup = "Purchase Accounts" },
                new() { Name = "CGST", ParentGroup = "Duties & Taxes" },
                new() { Name = "SGST", ParentGroup = "Duties & Taxes" },
                new() { Name = "IGST", ParentGroup = "Duties & Taxes" },
                new() { Name = "Test Freight", ParentGroup = "Direct Incomes" },
                new() { Name = "Test Packing", ParentGroup = "Direct Incomes" },
                new() { Name = "Test Bill Discount", ParentGroup = "Indirect Expenses" },
                new() { Name = "Round Off", ParentGroup = "Indirect Expenses" },
                new() { Name = "Cash", ParentGroup = "Cash-in-Hand" },
                new() { Name = "HDFC Bank", ParentGroup = "Bank Accounts" },
                new() { Name = "Office Rent", ParentGroup = "Indirect Expenses" },
            },
            StockUnits = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["Shoe A"] = "PCS",
                ["Shoe B"] = "PCS",
                ["Steel Rod"] = "KG",
            },
            StockGstSlabs = new Dictionary<string, List<GstRateSlab>>(StringComparer.OrdinalIgnoreCase)
            {
                ["Steel Rod"] = new() { new() { From = new DateTime(2020, 1, 1), Rate = 18m } },
                ["Exempt Item"] = new() { new() { From = new DateTime(2020, 1, 1), Rate = 0m } },
            },
        };
        return ctx;
    }

    [Theory]
    [InlineData("PUR/26/001", "PUR/26/001")]
    [InlineData("MOBILE-123456789", null)]
    public void EditedPurchaseRespectsManualNumbers(string number, string? expected)
    {
        var data = JObject.Parse("""
            {"grand_total":100,"inventory_entries":[{"stock_item_name":"Shoe A","quantity":1,"rate":100,"taxable_amount":100}]}
            """);
        data["voucher_number"] = number;
        data["manual_voucher_number"] = true;
        var (xml, error) = VoucherPushXmlBuilder.BuildPurchaseVoucherXml("Demo", data, new DateTime(2026,12,24),
            "Supplier Co", "Test", "Purchase", CreateContext(), "manual-test");
        Assert.Null(error);
        Assert.Equal(expected, XDocument.Parse(xml).Descendants("VOUCHER").Single().Element("VOUCHERNUMBER")?.Value);
    }

    [Fact]
    public void SelectedSalesAccountNeverFallsBackToAnotherLedger()
    {
        var ctx = CreateContext();
        ctx.Ledgers.Add(new Ledger { Name = "Export Sales", ParentGroup = "Exports" });
        Assert.Equal("Export Sales", VoucherPushXmlBuilder.SelectedSalesLedger(ctx, " export sales "));
        Assert.Null(VoucherPushXmlBuilder.SelectedSalesLedger(ctx, "Deleted Sales"));
        Assert.Null(VoucherPushXmlBuilder.SelectedSalesLedger(ctx, null));
        Assert.Null(VoucherPushXmlBuilder.SelectedSalesLedger(new VoucherPushContext(), "Sales"));
    }

    [Theory]
    [InlineData("TAX INVOICE", "GST/2026-27/0141", false)]
    [InlineData("RETAIL INVOICE", "RTL/26-27/00382", false)]
    [InlineData("B2B", "B2B/0100", true)]
    [InlineData("B2C", "POS-022", false)]
    [InlineData("Sales & Services", "S-001", true)]
    public void SelectedInvoiceSeriesSurvivesSalesPush(string kind, string number, bool automatic)
    {
        var data = JObject.Parse("""
            {"grand_total":100,"inventory_entries":[{"stock_item_name":"Shoe A","quantity":1,"rate":100,"taxable_amount":100}]}
            """);
        data["voucher_type_name"] = kind;
        data["syncora_series"] = "1";
        data["party_address"] = "Billing Road";
        data["consignee_address"] = "Shipping Road";
        data["consignee_name"] = "Demo delivery";
        data["consignee_pincode"] = "123456";
        data["voucher_number_series"] = "Default";
        data["voucher_number"] = number;
        data["tally_auto_number"] = automatic;
        var (xml, error) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo", data, new DateTime(2026,12,24),
            "Jaipur Customer", "Test", "Sales", CreateContext(), "series-test");
        Assert.Null(error);
        var voucher = XDocument.Parse(xml).Descendants("VOUCHER").Single();
        Assert.Equal("Billing Road", voucher.Descendants("ADDRESS").Single().Value);
        Assert.Equal("Shipping Road", voucher.Descendants("BASICBUYERADDRESS").Single().Value);
        Assert.Equal("Demo delivery", voucher.Element("CONSIGNEEMAILINGNAME")?.Value);
        Assert.Equal("123456",voucher.Element("CONSIGNEEPINCODE")?.Value);
        Assert.Equal(kind, voucher.Attribute("VCHTYPE")?.Value);
        Assert.Equal(kind, voucher.Element("VOUCHERTYPENAME")?.Value);
        Assert.Equal(automatic ? null : number, voucher.Element("VOUCHERNUMBER")?.Value);
        Assert.Equal("Default", voucher.Element("VOUCHERNUMBERSERIES")?.Value);
    }

    [Fact]
    public void InvoiceCessIsPostedAndBalancesWithThePartyTotal()
    {
        var context = CreateContext();
        context.Ledgers.Add(new Ledger { Name = "GST Cess", ParentGroup = "Duties & Taxes" });
        var data = JObject.Parse("""
          {"grand_total":130,"cgst_amount":9,"sgst_amount":9,"cess_amount":12,
           "inventory_entries":[{"stock_item_name":"Shoe A","quantity":1,"rate":100,"taxable_amount":100,"gst_rate":18,"cess_rate":12}]}
          """);
        var (xml, error) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", data, new DateTime(2026, 12, 6),
            "Jaipur Customer", "Cess test", "Sales", context, "cess-test");
        Assert.Null(error);
        var document = AssertBalancedVoucher(xml, true);
        Assert.Contains(document.Descendants("RATEDETAILS.LIST"), row =>
            row.Element("GSTRATEDUTYHEAD")?.Value == "Cess" && row.Element("GSTRATE")?.Value == "12");
        Assert.Contains(document.Descendants("LEDGERENTRIES.LIST"), row =>
            row.Element("LEDGERNAME")?.Value == "GST Cess" && row.Element("AMOUNT")?.Value == "12");
    }

    private static XDocument AssertBalancedVoucher(string xml, bool isInvoiceView)
    {
        Assert.False(string.IsNullOrWhiteSpace(xml));
        var doc = XDocument.Parse(xml);
        var voucher = doc.Descendants("VOUCHER").Single();

        if (isInvoiceView)
        {
            Assert.Empty(voucher.Elements("ALLLEDGERENTRIES.LIST"));
        }

        var entries = voucher.Elements(isInvoiceView ? "LEDGERENTRIES.LIST" : "ALLLEDGERENTRIES.LIST").ToList();
        Assert.True(entries.Count >= (isInvoiceView ? 1 : 2), "Expected face ledger entries");

        decimal sum = 0m;
        foreach (var entry in entries)
        {
            var elements = entry.Elements().Select(e => e.Name.LocalName).ToList();
            var deemedIdx = elements.IndexOf("ISDEEMEDPOSITIVE");
            var amtIdx = elements.IndexOf("AMOUNT");
            Assert.True(deemedIdx >= 0 && amtIdx > deemedIdx, "ISDEEMEDPOSITIVE must precede AMOUNT");

            var deemed = entry.Element("ISDEEMEDPOSITIVE")!.Value.Trim();
            var amount = decimal.Parse(entry.Element("AMOUNT")!.Value.Trim(), CultureInfo.InvariantCulture);
            if (amount < 0m) Assert.Equal("Yes", deemed);
            else if (amount > 0m) Assert.Equal("No", deemed);

            sum += amount;
        }

        if (isInvoiceView)
        {
            foreach (var alloc in voucher.Elements("ALLINVENTORYENTRIES.LIST").Elements("ACCOUNTINGALLOCATIONS.LIST"))
            {
                var deemed = alloc.Element("ISDEEMEDPOSITIVE")!.Value.Trim();
                var amount = decimal.Parse(alloc.Element("AMOUNT")!.Value.Trim(), CultureInfo.InvariantCulture);
                if (amount < 0m) Assert.Equal("Yes", deemed);
                else if (amount > 0m) Assert.Equal("No", deemed);
                sum += amount;
            }
        }

        Assert.Equal(0m, sum);
        return doc;
    }

    [Fact]
    public void TenVoucherCreateAndEditMatrixProducesBalancedValidXml()
    {
        var ctx = CreateContext();
        var d = new DateTime(2026, 12, 1);

        // 1. Sales #1: 2 items with per-item % (10%) and ₹ (₹25) discount
        var sales1 = JObject.Parse("""
        {
          "voucher_date": "2026-12-01",
          "party_name": "Jaipur Customer",
          "cgst_amount": 18.30,
          "sgst_amount": 18.30,
          "grand_total": 341.60,
          "stock_entries": [
            { "item_name": "Shoe A", "hsn_code": "6403", "quantity": 2, "rate": 100, "discount_type": "PERCENTAGE", "discount_value": 10, "discount_amount": 20, "taxable_amount": 180, "amount": 180, "gst_rate": 12 },
            { "item_name": "Shoe B", "hsn_code": "6404", "quantity": 1, "rate": 150, "discount_type": "AMOUNT", "discount_value": 25, "discount_amount": 25, "taxable_amount": 125, "amount": 125, "gst_rate": 12 }
          ]
        }
        """);
        var (xml1, err1) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", sales1, d, "Jaipur Customer", "", "Sales", ctx, "g-1");
        Assert.Null(err1);
        var doc1 = AssertBalancedVoucher(xml1, isInvoiceView: true);
        var inv1 = doc1.Descendants("ALLINVENTORYENTRIES.LIST").ToList();
        Assert.Equal(2, inv1.Count);
        Assert.Equal("10", inv1[0].Element("DISCOUNT")?.Value);
        Assert.Equal("180", inv1[0].Element("AMOUNT")?.Value);
        Assert.Equal("16.67", inv1[1].Element("DISCOUNT")?.Value);
        Assert.Equal("125", inv1[1].Element("AMOUNT")?.Value);

        Assert.Null(inv1[0].Element("MRPRATE"));
        var mrpSale = (JObject)sales1.DeepClone();
        var first = (JObject)mrpSale["stock_entries"]![0]!;
        first["mrp_rate"] = 389;
        first["mrp_modified"] = true;
        var mrpCtx = CreateContext();
        Assert.Contains("MRP modification", VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", mrpSale, d, "Jaipur Customer", "", "Sales", mrpCtx, "mrp-1").Item2);
        mrpCtx.EditableMrpItems.Add("Shoe A");
        var (mrpXml, mrpError) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", mrpSale, d, "Jaipur Customer", "", "Sales", mrpCtx, "mrp-2");
        Assert.Null(mrpError);
        first["mrp_modified"] = false;
        var snapshot = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", mrpSale, d, "Jaipur Customer", "", "Sales", mrpCtx, "mrp-3");
        Assert.Contains("<MRPRATE>389/", snapshot.Item1);
        var locked = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", mrpSale, d, "Jaipur Customer", "", "Sales", CreateContext(), "mrp-4");
        Assert.Null(locked.Item2);
        Assert.DoesNotContain("<MRPRATE>", locked.Item1);
        first.Remove("mrp_rate");
        Assert.False(VoucherInventoryPayload.RequiresFreshMrp(mrpSale));
        var mrpDoc = AssertBalancedVoucher(mrpXml, isInvoiceView: true);
        Assert.StartsWith("389", mrpDoc.Descendants("MRPRATE").Single().Value);

        // 2. Sales #2: Edited HSN persists into Tally XML and VoucherEditXml.Apply
        var sales2 = JObject.Parse("""
        {
          "voucher_date": "2026-12-01",
          "party_name": "Jaipur Customer",
          "cgst_amount": 9,
          "sgst_amount": 9,
          "grand_total": 118,
          "inventory_entries": [
            { "stock_item_name": "Shoe A", "hsn_code": "640399", "quantity": 1, "rate": 100, "taxable_amount": 100, "amount": 100, "gst_rate": 18 }
          ]
        }
        """);
        var (xml2, err2) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", sales2, d, "Jaipur Customer", "", "Sales", ctx, "g-2");
        Assert.Null(err2);
        var altered2 = VoucherEditXml.Apply(xml2, "1678a8ac-2a68-43e8-b044-54d95352050f-00000035", "53", "70", "k1", "Alter", "20261201");
        var doc2 = AssertBalancedVoucher(altered2, isInvoiceView: true);
        Assert.Equal("Alter", doc2.Descendants("VOUCHER").Single().Attribute("Action")?.Value);
        Assert.Equal("640399", doc2.Descendants("ALLINVENTORYENTRIES.LIST").Single().Element("GSTHSNNAME")?.Value);

        // 3. Sales #3: Saved 12% line on an 18% stock master is honored (not rejected or overwritten)
        var sales3 = JObject.Parse("""
        {
          "voucher_date": "2026-12-01",
          "party_name": "Jaipur Customer",
          "cgst_amount": 6,
          "sgst_amount": 6,
          "grand_total": 112,
          "inventory_entries": [
            { "stock_item_name": "Steel Rod", "hsn_code": "7214", "quantity": 1, "rate": 100, "taxable_amount": 100, "amount": 100, "gst_rate": 12 }
          ]
        }
        """);
        var (xml3, err3) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", sales3, d, "Jaipur Customer", "", "Sales", ctx, "g-3");
        Assert.Null(err3);
        var doc3 = AssertBalancedVoucher(xml3, isInvoiceView: true);
        var rates3 = doc3.Descendants("RATEDETAILS.LIST").Select(r => r.Element("GSTRATE")?.Value).ToList();
        Assert.Equal(new[] { "6", "6" }, rates3);

        // 4. Sales #4: Party changed to Gujarat -> Place of Supply, State, GSTIN, Billing Address, IGST, company state intact
        var sales4 = JObject.Parse("""
        {
          "voucher_date": "2026-12-01",
          "party_name": "Gujarat Buyer",
          "company_state": "Rajasthan",
          "place_of_supply": "Gujarat",
          "party_state": "Gujarat",
          "party_gstin": "24BBBBB0000B1Z5",
          "party_address": "Ring Road\nSurat, Gujarat",
          "igst_amount": 18,
          "grand_total": 118,
          "inventory_entries": [
            { "stock_item_name": "Steel Rod", "hsn_code": "7214", "quantity": 1, "rate": 100, "taxable_amount": 100, "amount": 100, "gst_rate": 18 }
          ]
        }
        """);
        var (xml4, err4) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", sales4, d, "Gujarat Buyer", "", "Sales", ctx, "g-4");
        Assert.Null(err4);
        var doc4 = AssertBalancedVoucher(xml4, isInvoiceView: true);
        var v4 = doc4.Descendants("VOUCHER").Single();
        Assert.Equal("Gujarat", v4.Element("PLACEOFSUPPLY")?.Value);
        Assert.Equal("Gujarat", v4.Element("STATENAME")?.Value);
        Assert.Equal("Gujarat", v4.Element("CONSIGNEESTATENAME")?.Value);
        Assert.Equal("Rajasthan", v4.Element("CMPGSTSTATE")?.Value);
        Assert.Equal("24BBBBB0000B1Z5", v4.Element("PARTYGSTIN")?.Value);
        Assert.Equal(new[] { "Ring Road", "Surat, Gujarat" }, v4.Element("ADDRESS.LIST")!.Elements("ADDRESS").Select(e => e.Value).ToArray());
        Assert.Equal(new[] { "Ring Road", "Surat, Gujarat" }, v4.Element("BASICBUYERADDRESS.LIST")!.Elements("BASICBUYERADDRESS").Select(e => e.Value).ToArray());
        Assert.Equal("IGST", doc4.Descendants("RATEDETAILS.LIST").Single().Element("GSTRATEDUTYHEAD")?.Value);

        // 5. Sales #5: Freight ₹8 + Packing ₹2 preserved across date-only edit (total ₹364)
        var sales5 = JObject.Parse("""
        {
          "voucher_date": "2026-12-02",
          "party_name": "Jaipur Customer",
          "cgst_amount": 27,
          "sgst_amount": 27,
          "freight_amount": 8,
          "packing_amount": 2,
          "grand_total": 364,
          "inventory_entries": [
            { "stock_item_name": "Steel Rod", "quantity": 3, "rate": 100, "taxable_amount": 300, "amount": 300, "gst_rate": 18 }
          ]
        }
        """);
        var (xml5, err5) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", sales5, new DateTime(2026, 12, 2), "Jaipur Customer", "", "Sales", ctx, "g-5");
        Assert.Null(err5);
        var altered5 = VoucherEditXml.Apply(xml5, "1678a8ac-2a68-43e8-b044-54d95352050f-00000035", "54", "71", "k2", "Alter", "20261201");
        var doc5 = AssertBalancedVoucher(altered5, isInvoiceView: true);
        Assert.Equal("20261201", doc5.Descendants("VOUCHER").Single().Attribute("DATE")?.Value);
        Assert.Equal("20261202", doc5.Descendants("VOUCHER").Single().Element("DATE")?.Value);
        Assert.Contains(doc5.Descendants("LEDGERENTRIES.LIST"), e => e.Element("LEDGERNAME")?.Value == "Test Freight" && e.Element("AMOUNT")?.Value == "8");
        Assert.Contains(doc5.Descendants("LEDGERENTRIES.LIST"), e => e.Element("LEDGERNAME")?.Value == "Test Packing" && e.Element("AMOUNT")?.Value == "2");
        Assert.Contains(doc5.Descendants("LEDGERENTRIES.LIST"), e => e.Element("LEDGERNAME")?.Value == "Jaipur Customer" && e.Element("AMOUNT")?.Value == "-364");

        // 6. Sales #6: Round-off deduction -₹0.25 uses ISDEEMEDPOSITIVE=Yes and balances cleanly
        var sales6 = JObject.Parse("""
        {
          "voucher_date": "2026-12-01",
          "party_name": "Jaipur Customer",
          "cgst_amount": 27,
          "sgst_amount": 27,
          "round_off": -0.25,
          "grand_total": 353.75,
          "inventory_entries": [
            { "stock_item_name": "Steel Rod", "quantity": 3, "rate": 100, "taxable_amount": 300, "amount": 300, "gst_rate": 18 }
          ]
        }
        """);
        var (xml6, err6) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", sales6, d, "Jaipur Customer", "", "Sales", ctx, "g-6");
        Assert.Null(err6);
        var doc6 = AssertBalancedVoucher(xml6, isInvoiceView: true);
        var round6 = doc6.Descendants("LEDGERENTRIES.LIST").Single(e => e.Element("LEDGERNAME")?.Value == "Round Off");
        Assert.Equal("Yes", round6.Element("ISDEEMEDPOSITIVE")?.Value);
        Assert.Equal("-0.25", round6.Element("AMOUNT")?.Value);

        // 7. Sales #7: Combined Freight ₹8 + Packing ₹2 + Bill Discount ₹10 + Round Off -₹0.50 (total ₹223.70)
        var sales7 = JObject.Parse("""
        {
          "voucher_date": "2026-12-01",
          "party_name": "Jaipur Customer",
          "cgst_amount": 17.10,
          "sgst_amount": 17.10,
          "freight_amount": 8,
          "packing_amount": 2,
          "discount_amount": 10,
          "round_off": -0.50,
          "grand_total": 223.70,
          "inventory_entries": [
            { "stock_item_name": "Steel Rod", "quantity": 1, "rate": 190, "taxable_amount": 190, "amount": 190, "gst_rate": 18 }
          ]
        }
        """);
        var (xml7, err7) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", sales7, d, "Jaipur Customer", "", "Sales", ctx, "g-7");
        Assert.Null(err7);
        AssertBalancedVoucher(xml7, isInvoiceView: true);

        // 8. Sales #8: Mixed rates (5% + 12%) + positive round off +₹0.25 + item discount
        var sales8 = JObject.Parse("""
        {
          "voucher_date": "2026-12-01",
          "party_name": "Jaipur Customer",
          "cgst_amount": 7.75,
          "sgst_amount": 7.75,
          "round_off": 0.25,
          "grand_total": 195.75,
          "inventory_entries": [
            { "stock_item_name": "Shoe A", "quantity": 1, "rate": 100, "discount_type": "PERCENTAGE", "discount_value": 10, "taxable_amount": 90, "amount": 90, "gst_rate": 5 },
            { "stock_item_name": "Shoe B", "quantity": 1, "rate": 90, "taxable_amount": 90, "amount": 90, "gst_rate": 12 }
          ]
        }
        """);
        var (xml8, err8) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", sales8, d, "Jaipur Customer", "", "Sales", ctx, "g-8");
        Assert.Null(err8);
        var doc8 = AssertBalancedVoucher(xml8, isInvoiceView: true);
        var round8 = doc8.Descendants("LEDGERENTRIES.LIST").Single(e => e.Element("LEDGERNAME")?.Value == "Round Off");
        Assert.Equal("No", round8.Element("ISDEEMEDPOSITIVE")?.Value);
        Assert.Equal("0.25", round8.Element("AMOUNT")?.Value);

        // 9. Receipt #9: Changed Cash/Bank account to HDFC Bank
        var receipt9 = JObject.Parse("""
        {
          "voucher_date": "2026-12-01",
          "party_name": "Jaipur Customer",
          "cash_bank_ledger": "HDFC Bank",
          "amount": 2500
        }
        """);
        var (cashBank9, cashBankErr9) = VoucherPushXmlBuilder.ResolveCashBankLedger(ctx, receipt9);
        Assert.Null(cashBankErr9);
        Assert.Equal("HDFC Bank", cashBank9);
        var (xml9, err9) = VoucherPushXmlBuilder.BuildMoneyVoucherXml("Demo Co", "Receipt", receipt9, d, "Jaipur Customer", "Edited receipt", cashBank9, ctx, "g-9");
        Assert.Null(err9);
        var doc9 = AssertBalancedVoucher(xml9, isInvoiceView: false);
        Assert.Contains(doc9.Descendants("ALLLEDGERENTRIES.LIST"), e => e.Element("LEDGERNAME")?.Value == "HDFC Bank" && e.Element("AMOUNT")?.Value == "-2500");

        // 10. Journal #10: 1 Dr + 1 Cr entry edited and balanced
        var journal10 = JObject.Parse("""
        {
          "voucher_date": "2026-12-01",
          "entries": [
            { "ledger_name": "Office Rent", "is_debit": true, "amount": 1500 },
            { "ledger_name": "Cash", "is_debit": false, "amount": 1500 }
          ]
        }
        """);
        var (xml10, err10) = VoucherPushXmlBuilder.BuildJournalVoucherXml("Demo Co", journal10, d, "Edited journal", ctx, "g-10");
        Assert.Null(err10);
        AssertBalancedVoucher(xml10, isInvoiceView: false);
        Assert.DoesNotContain("<PARTYGSTIN>", xml10);
        journal10["party_gstin"] = "08ABCDE1234F1Z5";
        journal10["party_state"] = "Rajasthan";
        journal10["place_of_supply"] = "Gujarat";
        journal10["party_address"] = "A & B\nSecond line";
        var (withParty, partyError) = VoucherPushXmlBuilder.BuildJournalVoucherXml("Demo Co", journal10, d, "Edited journal", ctx, "g-10");
        Assert.Null(partyError);
        var partyDoc = AssertBalancedVoucher(withParty, isInvoiceView: false);
        Assert.Equal("08ABCDE1234F1Z5", partyDoc.Descendants("PARTYGSTIN").Single().Value);
        Assert.Equal("Rajasthan", partyDoc.Descendants("STATENAME").Single().Value);
        Assert.Equal("Gujarat", partyDoc.Descendants("PLACEOFSUPPLY").Single().Value);
        Assert.Equal(new[] {"A & B", "Second line"}, partyDoc.Descendants("ADDRESS").Select(e => e.Value));
    }

    [Fact]
    public void PurchaseCreditNoteAndDebitNoteSupportHsnAdjustmentsAndPolarity()
    {
        var ctx = CreateContext();
        var d = new DateTime(2026, 12, 1);
        var payload = JObject.Parse("""
        {
          "voucher_date": "2026-12-01",
          "party_name": "Supplier Co",
          "cgst_amount": 9,
          "sgst_amount": 9,
          "freight_amount": 8,
          "packing_amount": 2,
          "discount_amount": 10,
          "round_off": -0.50,
          "grand_total": 117.50,
          "inventory_entries": [
            { "stock_item_name": "Shoe A", "hsn_code": "6403", "quantity": 1, "rate": 100, "taxable_amount": 100, "amount": 100, "gst_rate": 18 }
          ]
        }
        """);

        var (pXml, pErr) = VoucherPushXmlBuilder.BuildPurchaseVoucherXml("Demo Co", payload, d, "Supplier Co", "", "Purchase", ctx, "p-1");
        Assert.Null(pErr);
        var pDoc = AssertBalancedVoucher(pXml, isInvoiceView: true);
        Assert.Equal("6403", pDoc.Descendants("ALLINVENTORYENTRIES.LIST").Single().Element("GSTHSNNAME")?.Value);

        var (cnXml, cnErr) = VoucherPushXmlBuilder.BuildCreditNoteVoucherXml("Demo Co", payload, d, "Jaipur Customer", "", "Sales", ctx, "cn-1");
        Assert.Null(cnErr);
        AssertBalancedVoucher(cnXml, isInvoiceView: true);

        var (dnXml, dnErr) = VoucherPushXmlBuilder.BuildDebitNoteVoucherXml("Demo Co", payload, d, "Supplier Co", "", "Purchase", ctx, "dn-1");
        Assert.Null(dnErr);
        AssertBalancedVoucher(dnXml, isInvoiceView: true);
    }

    [Fact]
    public void RejectsMismatchedMasterGstUnbalancedTotalsAndUnknownExplicitCashBank()
    {
        var ctx = CreateContext();
        var d = new DateTime(2026, 12, 1);

        // Exempt 0% master item with 18% GST mismatch (when gst_rate doesn't match sent tax)
        var badGst = JObject.Parse("""
        {
          "voucher_date": "2026-12-01",
          "party_name": "Jaipur Customer",
          "cgst_amount": 9,
          "sgst_amount": 9,
          "grand_total": 118,
          "inventory_entries": [
            { "stock_item_name": "Exempt Item", "quantity": 1, "rate": 100, "taxable_amount": 100, "amount": 100 }
          ]
        }
        """);
        var (_, gstErr) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", badGst, d, "Jaipur Customer", "", "Sales", ctx, "bad-gst");
        Assert.NotNull(gstErr);

        // Unbalanced grand_total (e.g. freight omitted in grand_total) is blocked instead of posting unbalanced XML
        var badTotal = JObject.Parse("""
        {
          "voucher_date": "2026-12-01",
          "party_name": "Jaipur Customer",
          "cgst_amount": 27,
          "sgst_amount": 27,
          "freight_amount": 8,
          "packing_amount": 2,
          "grand_total": 354,
          "inventory_entries": [
            { "stock_item_name": "Steel Rod", "quantity": 3, "rate": 100, "taxable_amount": 300, "amount": 300, "gst_rate": 18 }
          ]
        }
        """);
        var (_, totalErr) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", badTotal, d, "Jaipur Customer", "", "Sales", ctx, "bad-tot");
        Assert.Contains("balance mismatch", totalErr, StringComparison.OrdinalIgnoreCase);

        // Unknown explicit Cash/Bank ledger is rejected rather than silently falling back to Cash
        var badBank = JObject.Parse("""{ "cash_bank_ledger": "Missing Bank", "amount": 100 }""");
        var (bank, bankErr) = VoucherPushXmlBuilder.ResolveCashBankLedger(ctx, badBank);
        Assert.Null(bank);
        Assert.NotNull(bankErr);

        // Unbalanced Journal is rejected
        var badJournal = JObject.Parse("""
        {
          "voucher_date": "2026-12-01",
          "entries": [
            { "ledger_name": "Office Rent", "is_debit": true, "amount": 1500 },
            { "ledger_name": "Cash", "is_debit": false, "amount": 1000 }
          ]
        }
        """);
        var (_, journalErr) = VoucherPushXmlBuilder.BuildJournalVoucherXml("Demo Co", badJournal, d, "", ctx, "bad-j");
        Assert.Contains("balance nahi", journalErr, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void TransportWithoutBillNumberOrDocumentTypeSurvivesReadback()
    {
        var voucher = XElement.Parse("""
            <VOUCHER>
              <EWAYBILLDETAILS.LIST />
              <EWAYBILLDETAILS.LIST>
                <TRANSPORTDETAILS.LIST>
                  <VEHICLENUMBER>RJ14AB1234</VEHICLENUMBER>
                  <DISTANCE>135</DISTANCE>
                </TRANSPORTDETAILS.LIST>
              </EWAYBILLDETAILS.LIST>
            </VOUCHER>
            """);
        var details = new VoucherInvoiceDetails();
        VoucherInvoiceXml.ReadParty(voucher, details);
        Assert.Equal("RJ14AB1234", details.EwayVehicleNumber);
        Assert.Equal("135", details.EwayDistanceKm);
    }

    [Fact]
    public void ExtendedTallyFieldsPopulateAcrossInvoiceMoneyContraAndJournal()
    {
        var ctx = CreateContext();
        var d = new DateTime(2026, 12, 6);

        var salesFull = JObject.Parse("""
        {
          "voucher_date": "2026-12-06",
          "effective_date": "2026-12-06",
          "reference_number": "REF-EXT-01",
          "reference_date": "2026-12-05",
          "is_optional": true,
          "is_post_dated": false,
          "party_name": "Jaipur Customer",
          "party_mailing_name": "Jaipur Customer Pvt Ltd",
          "party_pincode": "302022",
          "party_country": "India",
          "party_gstin": "08AAAAA0000A1Z5",
          "party_state": "Rajasthan",
          "place_of_supply": "Rajasthan",
          "gst_registration_type": "Regular",
          "party_address": "Plot 88, RIICO\nJaipur",
          "consignee_name": "Jaipur Warehouse",
          "consignee_gstin": "08AAAAA0000A1Z5",
          "consignee_state": "Rajasthan",
          "consignee_pincode": "302029",
          "consignee_country": "India",
          "consignee_address": "Warehouse 14\nSitapura, Jaipur",
          "delivery_note": "DN-101",
          "delivery_note_date": "2026-12-05",
          "dispatch_doc_no": "DOC-202",
          "dispatch_through": "VRL Roadways",
          "destination": "Jaipur Depot",
          "carrier_name": "VRL Logistics",
          "lr_number": "LR-555",
          "lr_date": "2026-12-05",
          "vehicle_number": "RJ14GA1122",
          "dispatch_from_name": "Factory A",
          "dispatch_from_place": "Sitapura",
          "dispatch_from_state": "Rajasthan",
          "dispatch_from_pincode": "302022",
          "bill_to_place": "Jaipur",
          "ship_to_place": "Sitapura",
          "buyers_order_number": "PO-888",
          "buyers_order_date": "2026-12-04",
          "payment_terms": "30 Days",
          "other_references": "REF-OTHER-9",
          "terms_of_delivery": "Ex-Factory; Freight Paid",
          "eway_bill_number": "181002345678",
          "eway_bill_date": "2026-12-06",
          "eway_doc_type": "Tax Invoice",
          "eway_sub_type": "Supply",
          "eway_distance_km": "45",
          "eway_transport_mode": "1 - Road",
          "eway_transporter_name": "VRL Logistics",
          "eway_transporter_id": "29AAACV2991F1Z1",
          "eway_doc_no": "TR-51",
          "eway_doc_date": "2026-12-04",
          "eway_vehicle_number": "RJ14GA1122",
          "eway_vehicle_type": "R - Regular",
          "eway_consignor_place": "Jaipur",
          "eway_consignor_pincode": "302022",
          "eway_consignee_place": "Jaipur",
          "eway_consignee_pincode": "302029",
          "is_reverse_charge": true,
          "is_ecommerce_supply": true,
          "ecommerce_gstin": "29ABCDE1234F1Z2",
          "gst_supply_type": "Regular",
          "shipping_bill_no": "SB-001",
          "shipping_bill_date": "2026-12-05",
          "port_code": "INNSA1",
          "lut_number": "LUT-99",
          "lut_date": "2026-04-01",
          "lut_expiry_date": "2027-03-31",
          "bond_number": "BND-77",
          "bill_of_entry_no": "BOE-12",
          "bill_of_entry_date": "2026-12-03",
          "irn": "irn-hash-123",
          "irn_ack_no": "11260001",
          "irn_ack_date": "2026-12-06",
          "irn_qr_code": "qr-payload",
          "bill_allocations": [
            { "bill_name": "BILL-EXT-01", "bill_type": "New Ref", "credit_period": "30 Days", "amount": 118 }
          ],
          "cgst_amount": 9,
          "sgst_amount": 9,
          "grand_total": 118,
          "inventory_entries": [
            {
              "stock_item_name": "Shoe A",
              "hsn_code": "6403",
              "quantity": 1,
              "actual_quantity": 2,
              "billed_quantity": 1,
              "rate": 100,
              "taxable_amount": 100,
              "amount": 100,
              "gst_rate": 18,
              "item_description": "Line 1 desc\nLine 2 desc",
              "godown_name": "Main Location",
              "batch_name": "BATCH-A",
              "mfg_date": "2026-12-01",
              "expiry_date": "2027-12-01",
              "tracking_number": "TRK-01",
              "order_number": "ORD-01"
            }
          ]
        }
        """);

        var (sXml, sErr) = VoucherPushXmlBuilder.BuildSalesVoucherXml("Demo Co", salesFull, d, "Jaipur Customer", "Line A\nLine B", "Sales", ctx, "g-full-1");
        Assert.Null(sErr);
        var sDoc = AssertBalancedVoucher(sXml, isInvoiceView: true);
        var sv = sDoc.Descendants("VOUCHER").Single();
        Assert.Equal("REF-EXT-01", sv.Element("REFERENCE")?.Value);
        Assert.Equal("20261205", sv.Element("REFERENCEDATE")?.Value);
        Assert.Equal("Yes", sv.Element("ISOPTIONAL")?.Value);
        Assert.Equal("No", sv.Element("ISPOSTDATED")?.Value);
        Assert.Equal("Jaipur Warehouse", sv.Element("CONSIGNEEMAILINGNAME")?.Value);
        Assert.Equal("302029", sv.Element("CONSIGNEEPINCODE")?.Value);
        Assert.Equal(new[] { "Warehouse 14", "Sitapura, Jaipur" }, sv.Element("BASICBUYERADDRESS.LIST")!.Elements("BASICBUYERADDRESS").Select(x => x.Value).ToArray());
        Assert.Equal("DN-101", sv.Element("INVOICEDELNOTES.LIST")?.Element("BASICSHIPDELIVERYNOTE")?.Value);
        Assert.Equal("PO-888", sv.Element("INVOICEORDERLIST.LIST")?.Element("BASICPURCHASEORDERNO")?.Value);
        Assert.Equal("181002345678", sv.Element("EWAYBILLDETAILS.LIST")?.Element("BILLNUMBER")?.Value);
        var transport = sv.Element("EWAYBILLDETAILS.LIST")!.Element("TRANSPORTDETAILS.LIST")!;
        Assert.Equal("TR-51", transport.Element("DOCUMENTNUMBER")?.Value);
        Assert.Equal("20261204", transport.Element("DOCUMENTDATE")?.Value);
        var details = new VoucherInvoiceDetails();
        VoucherInvoiceXml.ReadParty(sv, details);
        Assert.Equal("2026-12-05", details.LrDate);
        Assert.Equal("2026-12-04", VoucherInvoiceXml.CloudPartyDetails(details)["eway_doc_date"]);
        Assert.Equal("45", sv.Element("EWAYBILLDETAILS.LIST")?.Element("TRANSPORTDETAILS.LIST")?.Element("DISTANCE")?.Value);
        Assert.Equal("irn-hash-123", sv.Element("IRN")?.Value);
        Assert.Equal("SB-001", sv.Element("SHIPPINGBILLNO")?.Value);
        Assert.Contains("Line A\nLine B", sv.Element("NARRATION")?.Value);

        var inv = sv.Elements("ALLINVENTORYENTRIES.LIST").Single();
        Assert.Equal(" 2 PCS", inv.Element("ACTUALQTY")?.Value);
        Assert.Equal(" 1 PCS", inv.Element("BILLEDQTY")?.Value);
        Assert.Equal(new[] { "Line 1 desc", "Line 2 desc" }, inv.Element("BASICUSERDESCRIPTION.LIST")!.Elements("BASICUSERDESCRIPTION").Select(x => x.Value).ToArray());
        Assert.Equal("BATCH-A", inv.Element("BATCHALLOCATIONS.LIST")?.Element("BATCHNAME")?.Value);
        Assert.Equal("TRK-01", inv.Element("BATCHALLOCATIONS.LIST")?.Element("TRACKINGNUMBER")?.Value);

        var bill = sv.Descendants("BILLALLOCATIONS.LIST").Single();
        Assert.Equal("BILL-EXT-01", bill.Element("NAME")?.Value);
        Assert.Equal("30 Days", bill.Element("BILLCREDITPERIOD")?.Value);
        Assert.Equal("-118", bill.Element("AMOUNT")?.Value);

        var receiptFull = JObject.Parse("""
        {
          "voucher_date": "2026-12-06",
          "reference_number": "RCP-REF-1",
          "reference_date": "2026-12-06",
          "party_name": "Jaipur Customer",
          "cash_bank_ledger": "HDFC Bank",
          "amount": 500,
          "bill_allocations": [{ "bill_name": "BILL-EXT-01", "bill_type": "Agst Ref", "amount": 500 }],
          "bank_allocations": [{ "transaction_type": "e-Fund Transfer", "instrument_number": "UTR-77", "instrument_date": "2026-12-06", "bank_name": "HDFC Bank", "transfer_mode": "IMPS", "ifsc_code": "HDFC0000001", "account_number": "123456", "amount": 500 }]
        }
        """);
        var (rXml, rErr) = VoucherPushXmlBuilder.BuildMoneyVoucherXml("Demo Co", "Receipt", receiptFull, d, "Jaipur Customer", "R1\nR2", "HDFC Bank", ctx, "g-full-2");
        Assert.Null(rErr);
        var rDoc = AssertBalancedVoucher(rXml, isInvoiceView: false);
        Assert.Equal("RCP-REF-1", rDoc.Descendants("VOUCHER").Single().Element("REFERENCE")?.Value);
        Assert.Equal("UTR-77", rDoc.Descendants("BANKALLOCATIONS.LIST").Single().Element("INSTRUMENTNUMBER")?.Value);
        Assert.Equal("IMPS", rDoc.Descendants("BANKALLOCATIONS.LIST").Single().Element("TRANSFERMODE")?.Value);
        Assert.Equal("BILL-EXT-01", rDoc.Descendants("BILLALLOCATIONS.LIST").Single().Element("NAME")?.Value);
    }
    private sealed class MockRegister(XDocument posted) : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            var query = XDocument.Parse(await request.Content!.ReadAsStringAsync(token));
            var voucher = new XElement(posted.Descendants("VOUCHER").Single());
            Assert.Equal(voucher.Element("VOUCHERTYPENAME")!.Value,query.Descendants("VOUCHERTYPENAME").Single().Value);
            voucher.SetElementValue("MASTERID","51");
            voucher.SetElementValue("ALTERID","75");
            return new HttpResponseMessage(System.Net.HttpStatusCode.OK) {
                Content = new StringContent(new XElement("ENVELOPE",voucher).ToString())
            };
        }
    }

    private static async Task<Voucher> ReadBack(XDocument posted,string type)
    {
        using var extractor = new TallyFastExtractor(handler:new MockRegister(posted));
        return Assert.Single(await extractor.GetVouchersByTypeAsync("Demo",type,
            new DateTime(2026,1,1),new DateTime(2026,12,31)));
    }

    [Fact]
    public void MultipleCompanyLedgersAreSignedAndValidated()
    {
        var ctx = CreateContext();
        foreach (var name in new[]{"Handling & Labour","Insurance","Rebate"})
            ctx.Ledgers.Add(new Ledger { Name = name });
        var payload = JObject.Parse("""
        {"voucher_number":"L1","total_amount":100,"taxable_amount":100,"igst_amount":19.80,
         "grand_total":131.80,"additional_ledgers":[{"ledger_name":"Handling & Labour","amount":10,"gst_rate":18},
         {"ledger_name":"Insurance","amount":5},{"ledger_name":"Rebate","amount":-3}],
         "inventory_entries":[{"stock_item_name":"Steel Rod","quantity":1,"rate":100,
         "unit":"pcs","taxable_amount":100,"gst_rate":18}]}
        """);
        (string Xml,string? Error) Build() => VoucherPushXmlBuilder.BuildPurchaseVoucherXml("Demo",payload,
            new DateTime(2026,12,27),"Supplier Co","","Purchase",ctx,"named");
        var result = Build();
        Assert.Null(result.Error);
        var doc = AssertBalancedVoucher(result.Xml,true);
        decimal Amount(string name) => decimal.Parse(doc.Descendants("LEDGERENTRIES.LIST")
            .Single(e=>e.Element("LEDGERNAME")?.Value==name).Element("AMOUNT")!.Value,CultureInfo.InvariantCulture);
        Assert.Equal(-10m,Amount("Handling & Labour"));
        Assert.Equal(3m,Amount("Rebate"));
        Assert.Equal(-5m,Amount("Insurance"));
        ctx.Ledgers.RemoveAll(l=>l.Name=="Rebate");
        Assert.Contains("Rebate",Build().Error);
    }

    [Fact]
    public async Task PurchaseWithTaxableNamedChargesBalancesAndRejectsWrongGst()
    {
        var ctx = CreateContext();
        ctx.Ledgers.Add(new Ledger { Name = "Freight Insurance" });
        ctx.Ledgers.Add(new Ledger { Name = "Additional Fuel & Input Cost" });
        ctx.StockGstSlabs["IVORY PRM"] = ctx.StockGstSlabs["Steel Rod"];
        var payload = JObject.Parse("""
        {"voucher_number":"2926442311","total_amount":193685.76,"taxable_amount":215184.88,
         "freight_amount":1936.86,"packing_amount":19562.26,"freight_ledger":"Freight Insurance",
         "packing_ledger":"Additional Fuel & Input Cost","charge_gst_rate":18,
         "igst_amount":38733.28,"round_off":-0.16,"grand_total":253918,
         "inventory_entries":[{"stock_item_name":"IVORY PRM","quantity":500,"rate":387.37152,
         "unit":"BOX","taxable_amount":193685.76,"gst_rate":18,"hsn_code":"69072100"}]}
        """);
        (string Xml,string? Error) Build() => VoucherPushXmlBuilder.BuildPurchaseVoucherXml("Demo",payload,
            new DateTime(2026,12,27),"Supplier Co","","Purchase",ctx,"purchase-with-cost");
        var result = Build();
        Assert.Null(result.Error);
        var doc = AssertBalancedVoucher(result.Xml,true);
        decimal Amount(string name) => decimal.Parse(doc.Descendants("LEDGERENTRIES.LIST")
            .Single(e=>e.Element("LEDGERNAME")?.Value==name).Element("AMOUNT")!.Value,CultureInfo.InvariantCulture);
        Assert.Equal(-1936.86m, Amount("Freight Insurance"));
        Assert.Equal(-19562.26m, Amount("Additional Fuel & Input Cost"));
        Assert.Equal(253918m, Amount("Supplier Co"));
        Assert.Equal(-38733.28m, Amount("IGST"));
        var read = await ReadBack(doc,"Purchase");
        Assert.Equal(253918m,read.TotalAmount);
        Assert.Equal("69072100",Assert.Single(read.InventoryEntries).HsnCode);
        Assert.Contains(read.LedgerEntries,e=>e.LedgerName=="Additional Fuel & Input Cost" && e.Amount==19562.26m);
        payload["packing_ledger"]="Removed charge";
        Assert.Contains("Removed charge",Build().Error);
        payload["packing_ledger"]="Additional Fuel & Input Cost";
        payload["purchase_ledger"]="Missing purchase account";
        Assert.Contains("Missing purchase account",Build().Error);
        payload["purchase_ledger"]="Purchase";
        payload["igst_amount"]=38732.28m;
        payload["grand_total"]=253917m;
        Assert.NotNull(Build().Error);
    }

    [Theory]
    [InlineData(true,true)]
    [InlineData(true,false)]
    [InlineData(false,true)]
    [InlineData(false,false)]
    public async Task NotePostingWithAndWithoutStock(bool credit,bool stock)
    {
        var ctx = CreateContext();
        const string ledger = "CD ON CEMENT WITH GST@18%";
        ctx.Ledgers.Add(new Ledger { Name=ledger });
        var net = credit ? 400m : 173.57m;
        var tax = credit ? 30.51m : 13.24m;
        var amount = net-tax*2;
        var data = new JObject { ["total_amount"]=amount,["taxable_amount"]=amount,
            ["cgst_amount"]=tax,["sgst_amount"]=tax,["grand_total"]=net,
            ["original_invoice_number"]="INV-42",["original_invoice_date"]="2026-09-01",
            ["inventory_entries"]=new JArray() };
        var account = stock ? (credit ? "Sales" : "Purchase") : ledger;
        if (stock) {
            foreach (var part in new[]{100m,amount-100m})
                ((JArray)data["inventory_entries"]!).Add(new JObject {["stock_item_name"]=part==100m?"Cement A":"Cement B",
                    ["quantity"]=1,["rate"]=part,["unit"]="BAG",["hsn_code"]="25232930",["gst_rate"]=18,["taxable_amount"]=part});
        }
        var date = new DateTime(2026,10,8);
        var result = credit
            ? VoucherPushXmlBuilder.BuildCreditNoteVoucherXml("Demo",data,date,"Jaipur Customer","",account,ctx,"cn")
            : VoucherPushXmlBuilder.BuildDebitNoteVoucherXml("Demo",data,date,"Supplier Co","",account,ctx,"dn");
        Assert.Null(result.Error);
        var doc = AssertBalancedVoucher(result.Xml,true);
        Assert.Equal(stock ? 2 : 0,doc.Descendants("ALLINVENTORYENTRIES.LIST").Count());
        Assert.Equal("INV-42",doc.Descendants("ORIGINALVCHNUMBER").Single().Value);
        Assert.Equal("20260901",doc.Descendants("ORIGINALVCHDATE").Single().Value);
        var read = await ReadBack(doc,credit?"Credit Note":"Debit Note");
        Assert.Equal(net,read.TotalAmount);
        Assert.Equal("INV-42",read.InvoiceDetails.OriginalInvoiceNumber);
        Assert.Equal(stock?2:0,read.InventoryEntries.Count);
        if (stock) {
            Assert.Equal(amount,read.InventoryEntries.Sum(i=>i.Amount));
            Assert.All(read.InventoryEntries,i=>{
                Assert.Equal("25232930",i.HsnCode);
                Assert.Equal(18m,i.InvoiceTaxRate);
                Assert.Equal(1m,i.Quantity);
            });
        } else Assert.Contains(read.LedgerEntries,e=>e.LedgerName==ledger && e.Amount==amount && e.IsDebit==credit);
        var rows = doc.Descendants(stock?"ACCOUNTINGALLOCATIONS.LIST":"LEDGERENTRIES.LIST")
            .Where(x=>x.Element("LEDGERNAME")?.Value==account);
        Assert.Equal(credit ? -amount : amount,rows.Sum(x=>decimal.Parse(x.Element("AMOUNT")!.Value,CultureInfo.InvariantCulture)));
    }
}
