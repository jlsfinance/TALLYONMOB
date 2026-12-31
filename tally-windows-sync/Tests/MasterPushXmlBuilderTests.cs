using System.Xml.Linq;
using Newtonsoft.Json.Linq;
using TallySyncApp.Services;

namespace TallySyncApp.Tests;

public class MasterPushXmlBuilderTests
{
    [Fact]
    public void BuildCreateLedgerXmlPopulatesAllPartyDetailsAndSignsOpeningBalance()
    {
        var data = new JObject
        {
            ["name"] = "SYNCORA UNIT PARTY",
            ["alias"] = "UNIT-P1",
            ["parent_group"] = "Sundry Debtors",
            ["gstin"] = "08AABCU9603R1ZM",
            ["address"] = "Plot 10, MI Road\nJaipur",
            ["pincode"] = "302001",
            ["contact_person"] = "Amit Jain",
            ["phone"] = "9829011223",
            ["email"] = "amit@example.com",
            ["credit_period_days"] = 30,
            ["credit_limit"] = 100000,
            ["opening_balance"] = 2500,
            ["opening_balance_type"] = "Dr",
            ["bank_name"] = "HDFC Bank",
            ["bank_account_number"] = "502000998877",
            ["bank_ifsc"] = "HDFC0000054",
            ["notes"] = "Line 1\nLine 2"
        };

        var (xml, resolvedName, error) = MasterPushXmlBuilder.BuildCreateLedgerXml("Tyhu", data);
        Assert.Null(error);
        Assert.Equal("SYNCORA UNIT PARTY", resolvedName);
        Assert.True(MasterPushXmlBuilder.IsMasterCreateRequest(xml));

        var doc = XDocument.Parse(xml);
        var ledger = doc.Descendants("LEDGER").Single();
        Assert.Equal("Create", ledger.Attribute("ACTION")?.Value);
        Assert.Equal("Sundry Debtors", ledger.Element("PARENT")?.Value);
        Assert.Equal("Rajasthan", ledger.Element("LEDSTATENAME")?.Value);
        Assert.Equal("AABCU9603R", ledger.Element("INCOMETAXNUMBER")?.Value);
        Assert.Equal("08AABCU9603R1ZM", ledger.Element("PARTYGSTIN")?.Value);
        Assert.Equal("-2500", ledger.Element("OPENINGBALANCE")?.Value);
        Assert.Equal("30 Days", ledger.Element("BILLCREDITPERIOD")?.Value);
        Assert.Equal(2, ledger.Element("ADDRESS.LIST")!.Elements("ADDRESS").Count());
        Assert.Equal("Line 1&#10;Line 2".Replace("&#10;", "\n"), ledger.Element("NARRATION")?.Value);
        Assert.Equal("HDFC0000054", ledger.Descendants("PAYMENTDETAILS.LIST").Single().Element("IFSCODE")?.Value);
    }

    [Fact]
    public void BuildCreateStockItemXmlBundlesMissingUnitAndGroupAndGstDetails()
    {
        var data = new JObject
        {
            ["name"] = "SYNCORA UNIT ITEM",
            ["alias"] = "UI-01",
            ["part_no"] = "PN-100",
            ["stock_group"] = "Electricals",
            ["stock_category"] = "Cables",
            ["unit"] = "BOX",
            ["additional_unit"] = "pcs",
            ["conversion"] = 10,
            ["hsn_code"] = "8544",
            ["hsn_description"] = "Insulated wire",
            ["gst_rate"] = 18,
            ["cess_rate"] = 1,
            ["is_batch_wise"] = true,
            ["has_mfg_date"] = true,
            ["is_perishable"] = true,
            ["mrp_rate"] = 500,
            ["allow_mrp_modification"] = true,
            ["opening_stock"] = 5,
            ["rate"] = 200,
            ["description"] = "Heavy duty coil",
        };

        var (xml, resolvedName, error) = MasterPushXmlBuilder.BuildCreateStockItemXml(
            "Tyhu",
            data,
            existingUnits: new[] { "pcs" },
            existingStockGroups: Array.Empty<string>(),
            existingCategories: Array.Empty<string>());

        Assert.Null(error);
        Assert.Equal("SYNCORA UNIT ITEM", resolvedName);
        Assert.True(MasterPushXmlBuilder.IsMasterCreateRequest(xml));

        var doc = XDocument.Parse(TallyFastExtractor.SanitizeXml(xml));
        Assert.Equal("BOX", doc.Descendants("UNIT").Single().Attribute("NAME")?.Value);
        Assert.Equal("Electricals", doc.Descendants("STOCKGROUP").Single().Attribute("NAME")?.Value);
        Assert.Equal("Electricals", doc.Descendants("STOCKGROUP").Single().Descendants("NAME").Single().Value);
        Assert.Equal("Cables", doc.Descendants("STOCKCATEGORY").Single().Attribute("NAME")?.Value);
        Assert.Equal("Cables", doc.Descendants("STOCKCATEGORY").Single().Descendants("NAME").Single().Value);
        Assert.False(LedgerPhoneEditXml.IsLedgerAlterRequest(xml));

        var item = doc.Descendants("STOCKITEM").Single();
        Assert.Equal("Yes", item.Element("MODIFYMRPRATE")?.Value);
        Assert.Equal("500/BOX", item.Element("MRPDETAILS.LIST")?.Element("MRPRATEDETAILS.LIST")?.Element("MRPRATE")?.Value);
        Assert.Equal("BOX", item.Element("BASEUNITS")?.Value);
        Assert.Equal("pcs", item.Element("ADDITIONALUNITS")?.Value);
        Assert.Equal("5 BOX", item.Element("OPENINGBALANCE")?.Value);
        Assert.Equal("-1000", item.Element("OPENINGVALUE")?.Value);
        Assert.Equal("8544", item.Descendants("HSNCODE").Single().Value);
        var heads = item.Descendants("RATEDETAILS.LIST")
            .ToDictionary(r => r.Element("GSTRATEDUTYHEAD")!.Value, r => r.Element("GSTRATE")!.Value);
        Assert.Equal("9", heads["CGST"]);
        Assert.Equal("9", heads["SGST/UTGST"]);
        Assert.Equal("18", heads["IGST"]);
        Assert.Equal("1", heads["Cess"]);
    }

    [Fact]
    public void BuildCreateMasterRejectsBlankNamesAndVoucherXmlIsNotMasterCreate()
    {
        var (_, _, err1) = MasterPushXmlBuilder.BuildCreateLedgerXml("Tyhu", new JObject());
        Assert.NotNull(err1);
        var (_, _, err2) = MasterPushXmlBuilder.BuildCreateStockItemXml("Tyhu", new JObject());
        Assert.NotNull(err2);
        Assert.False(MasterPushXmlBuilder.IsMasterCreateRequest("<ENVELOPE><BODY><VOUCHER ACTION=\"Create\"/></BODY></ENVELOPE>"));
    }
}
