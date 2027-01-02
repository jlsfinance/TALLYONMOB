using TallySyncApp.Services;
using System.Xml.Linq;
using Newtonsoft.Json.Linq;

namespace TallySyncApp.Tests;

public class VoucherEditXmlTests
{
    [Fact]
    public void VerifyBillOnCorrectPartyAndAmount()
    {
        var data = JObject.Parse("{party_name:'QA Buyer',bill_allocations:[{bill_name:'QA502',amount:502}]}");
        var voucher = XElement.Parse("<VOUCHER><LEDGERENTRIES.LIST><LEDGERNAME>QA Buyer</LEDGERNAME><BILLALLOCATIONS.LIST><NAME>QA502</NAME><AMOUNT>-502.00</AMOUNT></BILLALLOCATIONS.LIST></LEDGERENTRIES.LIST></VOUCHER>");
        Assert.True(VoucherEditXml.BillReferencesMatch(data, voucher));
        data["party_name"] = "Other party";
        Assert.False(VoucherEditXml.BillReferencesMatch(data, voucher));
        data["party_name"] = "QA Buyer";
        voucher.Descendants("AMOUNT").First().Value = "501";
        Assert.False(VoucherEditXml.BillReferencesMatch(data, voucher));
        Assert.False(VoucherEditXml.BillReferencesMatch(data, new XElement("VOUCHER")));
    }

    [Fact]
    public void KeepVoucherAddressLinesAndSeparatePincode()
    {
        var v = XElement.Parse("<VOUCHER><PARTYPINCODE>302001</PARTYPINCODE><ADDRESS.LIST><ADDRESS>A, B</ADDRESS><ADDRESS>Floor 2</ADDRESS></ADDRESS.LIST><BASICBUYERADDRESS.LIST><BASICBUYERADDRESS>Ship</BASICBUYERADDRESS><BASICBUYERADDRESS>Road</BASICBUYERADDRESS></BASICBUYERADDRESS.LIST></VOUCHER>");
        var details = new TallySyncApp.Models.VoucherInvoiceDetails();
        VoucherInvoiceXml.ReadParty(v,details);
        Assert.Equal("A, B\nFloor 2", details.PartyAddress);
        Assert.Equal("302001", details.PartyPincode);
        Assert.Equal("Ship\nRoad", details.ConsigneeAddress);
    }

    private const string ExistingGuid = "1678a8ac-2a68-43e8-b044-54d95352050f-00000035";

    private static string CreateXml() => string.Join("\n",
        "<ENVELOPE><BODY>",
        "<STATICVARIABLES><SVCURRENTCOMPANY>Tera Baap1</SVCURRENTCOMPANY></STATICVARIABLES>",
        "<VOUCHER VCHTYPE=\"Receipt\" ACTION=\"Create\" REMOTEID=\"new-guid\">",
        "<DATE>20261101</DATE><GUID>new-guid</GUID><VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME>",
        "<VOUCHERNUMBER>5</VOUCHERNUMBER>",
        "</VOUCHER></BODY></ENVELOPE>");

    [Fact]
    public void ReadImportedSaleNumberByRemoteGuidWithoutChangingEditIdentity()
    {
        var v = XElement.Parse("<VOUCHER REMOTEID='web'><GUID>local</GUID><REMOTEGUID>web</REMOTEGUID></VOUCHER>");
        Assert.True(VoucherEditXml.MatchesIdentity(v, "WEB", true));
        Assert.False(VoucherEditXml.MatchesIdentity(v, "web", false));
        Assert.True(VoucherEditXml.MatchesIdentity(v, "local", false));
        Assert.False(VoucherEditXml.MatchesIdentity(v, "other", true));
    }

    [Theory]
    [InlineData("Sales", "Retail GST")]
    [InlineData("Purchase", "Local inward")]
    public void CustomInvoiceKeepsItsOriginalTypeAndManualNumber(string family, string type)
    {
        var original = new XElement("VOUCHER", new XElement("VOUCHERTYPENAME", type));
        var data = new JObject { ["voucher_family"] = family, ["voucher_type_name"] = type,
            ["voucher_number"] = "INV/26-27/03" };
        string Apply() => VoucherEditXml.Apply(CreateXml().Replace("Receipt", family), ExistingGuid,
            "53", "70", "key", "Alter", "20261101", original, data);
        var invoice = XDocument.Parse(Apply()).Descendants("VOUCHER").Single();
        Assert.Equal(type, invoice.Attribute("VCHTYPE")?.Value);
        Assert.Equal(type, invoice.Element("VOUCHERTYPENAME")?.Value);
        Assert.Equal(type, invoice.Element("VCHSTATUSVOUCHERTYPE")?.Value);
        Assert.Equal("INV/26-27/03", invoice.Element("VOUCHERNUMBER")?.Value);
        data["voucher_type_name"] = "Wrong";
        Assert.Throws<InvalidOperationException>(() => Apply());
    }

    [Theory]
    [InlineData("<CREATED>1</CREATED><LASTVCHID>0</LASTVCHID>", false, true)]
    [InlineData("<ALTERED>1</ALTERED>", false, false)]
    [InlineData("<CREATED>1</CREATED><EXCEPTIONS>1</EXCEPTIONS>", false, false)]
    [InlineData("<CREATED>1</CREATED>", true, false)]
    [InlineData("<DELETED>1</DELETED>", true, true)]
    [InlineData("<DELETED>1</DELETED>", false, false)]
    public void RequireRequestedOperation(string body, bool delete, bool expected)
    {
        Assert.Equal(expected, VoucherEditXml.IsConfirmedCreateOrDelete(XDocument.Parse($"<RESPONSE>{body}</RESPONSE>"), delete));
    }

    [Fact]
    public void Edit_Reuses_Existing_Voucher_Identity()
    {
        var xml = VoucherEditXml.Apply(CreateXml(), ExistingGuid, "53", "70", "existing-key");

        Assert.Contains("Action=\"Alter\"", xml);
        Assert.Contains("<TALLYREQUEST>Import</TALLYREQUEST>", xml);
        Assert.DoesNotContain("REMOTEID=", xml);
        Assert.DoesNotContain("<GUID>", xml);
        Assert.DoesNotContain("<MASTERID>", xml);
        Assert.DoesNotContain("<ALTERID>", xml);
        Assert.Contains("TAGNAME=\"Master ID\"", xml);
        Assert.Contains("TAGVALUE=\"53\"", xml);
        Assert.DoesNotContain("VCHKEY=", xml);
        Assert.Contains("DATE=\"20261101\"", xml);
        Assert.DoesNotContain("new-guid", xml);
    }

    [Fact]
    public void Edit_Does_Not_Inject_Identity_Into_Voucher_Prefixed_Tags()
    {
        // Live bug: "<VOUCHER[^>]*>" also matched <VOUCHERTYPENAME>/<VOUCHERNUMBER>, and Tally
        // answered "Unknown Request, cannot be processed" for the nested MASTERID.
        var xml = VoucherEditXml.Apply(CreateXml(), ExistingGuid, "53", "70", "existing-key");

        Assert.Contains("<VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME>", xml);
        Assert.Contains("<VOUCHERNUMBER>5</VOUCHERNUMBER>", xml);
        Assert.DoesNotContain("<VOUCHERTYPENAME><MASTERID>", xml);
        Assert.DoesNotContain("<VOUCHERNUMBER><MASTERID>", xml);
        Assert.DoesNotContain("SVFROMDATE", xml);
    }

    [Fact]
    public void Edit_Without_Guid_Is_Blocked()
    {
        Assert.Throws<InvalidOperationException>(() => VoucherEditXml.Apply(CreateXml(), null, "53", "70", "key"));
    }

    [Theory]
    [InlineData("1", "0", false)]
    [InlineData("1", "1", false)]
    [InlineData("0", "0", false)]
    [InlineData("0", "1", true)]
    public void EditRequiresAlterationAndMustNeverAcceptCreation(string created, string altered, bool expected)
    {
        var response = System.Xml.Linq.XDocument.Parse($"<RESPONSE><CREATED>{created}</CREATED><ALTERED>{altered}</ALTERED><ERRORS>0</ERRORS></RESPONSE>");
        Assert.Equal(expected, VoucherEditXml.IsConfirmedAlter(response));
    }

    [Fact]
    public void NarrationPreservesUserTextAndIncludesBeforeAfter()
    {
        var data = Newtonsoft.Json.Linq.JObject.Parse("{\"narration\":\"Original note\",\"edit_audit\":{\"edited_at\":\"2026-11-15T16:00:00Z\",\"edited_by\":\"tester\",\"changes\":[{\"label\":\"Amount\",\"before\":\"10000\",\"after\":\"1000\"}]}}");
        var result = VoucherEditXml.AuditNarration(data);
        Assert.StartsWith("Original note", result);
        Assert.Contains("Edited via Syncora", result);
        Assert.Contains("before [10000] -> after [1000]", result);
    }

    [Fact]
    public void DateChangeTargetsOldDateButImportsNewDate()
    {
        var xml = VoucherEditXml.Apply(CreateXml().Replace("20261101", "20261102"), ExistingGuid, "53", "70", "key", "Alter", "20261101");
        Assert.Contains("DATE=\"20261101\"", xml);
        Assert.Contains("<DATE>20261102</DATE>", xml);
    }

    [Fact]
    public void DeleteUsesTheSameExplicitMasterIdTarget()
    {
        var doc = System.Xml.Linq.XDocument.Parse(VoucherEditXml.Apply(CreateXml(), ExistingGuid, "53", "70", "key", "Delete"));
        var voucher = doc.Descendants("VOUCHER").Single();
        Assert.Equal("Delete", voucher.Attribute("Action")?.Value);
        Assert.Equal("53", voucher.Attribute("TAGVALUE")?.Value);
        Assert.Null(voucher.Attribute("REMOTEID"));
    }

    [Fact]
    public void EditPreservesReferenceMetadataAndResizesASingleNewBillAllocation()
    {
        const string allocation = """
            <LEDGERNAME>Party</LEDGERNAME><AMOUNT>-118</AMOUNT>
            <BILLALLOCATIONS.LIST><NAME>Bill 7</NAME><BILLTYPE>New Ref</BILLTYPE><AMOUNT>-118</AMOUNT></BILLALLOCATIONS.LIST>
            """;
        var original = XElement.Parse($"""
            <VOUCHER><DATE>20261101</DATE><REFERENCE>OLD</REFERENCE><IRN>existing-irn</IRN>
              <DISPATCHFROMPLACE>Jaipur</DISPATCHFROMPLACE><ORIGINALVCHNUMBER>20</ORIGINALVCHNUMBER>
              <EWAYBILLDETAILS.LIST><BILLNUMBER>1234</BILLNUMBER></EWAYBILLDETAILS.LIST>
              <LEDGERENTRIES.LIST>{allocation}</LEDGERENTRIES.LIST>
              <ALLLEDGERENTRIES.LIST>{allocation}</ALLLEDGERENTRIES.LIST>
            </VOUCHER>
            """);
        var draft = CreateXml().Replace("</VOUCHER>", "<LEDGERENTRIES.LIST><LEDGERNAME>Party</LEDGERNAME><AMOUNT>-130</AMOUNT></LEDGERENTRIES.LIST></VOUCHER>");
        var edits = JObject.Parse("""{"reference_number":"NEW","reference_date":"2026-11-02"}""");
        var result = XDocument.Parse(VoucherEditXml.Apply(draft, ExistingGuid, "53", "70", "key", "Alter", "20261101", original, edits));
        var voucher = result.Descendants("VOUCHER").Single();
        Assert.Equal("NEW", voucher.Element("REFERENCE")?.Value);
        Assert.Equal("20261102", voucher.Element("REFERENCEDATE")?.Value);
        Assert.Equal("existing-irn", voucher.Element("IRN")?.Value);
        Assert.Equal("Jaipur", voucher.Element("DISPATCHFROMPLACE")?.Value);
        Assert.Equal("20", voucher.Element("ORIGINALVCHNUMBER")?.Value);
        Assert.Equal("1234", voucher.Descendants("BILLNUMBER").Single().Value);
        Assert.Equal("-130", voucher.Descendants("BILLALLOCATIONS.LIST").Single().Element("AMOUNT")?.Value);
    }

    [Fact]
    public void NativeControlMarkersAreRemovedWithoutChangingValidReferences()
    {
        var cleaned = TallyFastExtractor.SanitizeXml("<TYPE>&#4; Not Applicable &#40;legacy&#41;&#10;Line 2&#xA;Line 3&#x1F;</TYPE>");
        Assert.Equal(" Not Applicable (legacy)\nLine 2\nLine 3", XElement.Parse(cleaned).Value);
    }

    [Fact]
    public void EditKeepsDistinctQuantitiesEvenWithoutABatchAllocation()
    {
        const string originalItem = "<STOCKITEMNAME>Oil</STOCKITEMNAME><AMOUNT>100</AMOUNT><ACTUALQTY>3 pcs</ACTUALQTY><BILLEDQTY>2 pcs</BILLEDQTY>";
        var original = XElement.Parse($"<VOUCHER><ALLINVENTORYENTRIES.LIST>{originalItem}</ALLINVENTORYENTRIES.LIST></VOUCHER>");
        var draft = CreateXml().Replace("</VOUCHER>", $"<ALLINVENTORYENTRIES.LIST>{originalItem.Replace("3 pcs", "2 pcs")}</ALLINVENTORYENTRIES.LIST></VOUCHER>");
        var result = XDocument.Parse(VoucherEditXml.Apply(draft, ExistingGuid, "53", "70", "key", "Alter", "20261101", original));

        Assert.Equal("3 pcs", result.Descendants("ACTUALQTY").Single().Value);
        Assert.Equal("2 pcs", result.Descendants("BILLEDQTY").Single().Value);
        Assert.Throws<InvalidOperationException>(() => VoucherEditXml.Apply(draft.Replace("2 pcs", "3 pcs"),
            ExistingGuid, "53", "70", "key", "Alter", "20261101", original));
    }

    [Fact]
    public void EditValidatesOriginalTypeAndAlterIdAndDoesNotResizeAppliedBills()
    {
        var original = XElement.Parse("""
            <VOUCHER><VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME><ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>Party</LEDGERNAME><AMOUNT>118</AMOUNT>
              <BILLALLOCATIONS.LIST><NAME>Bill 7</NAME><BILLTYPE>Agst Ref</BILLTYPE><AMOUNT>118</AMOUNT></BILLALLOCATIONS.LIST>
            </ALLLEDGERENTRIES.LIST></VOUCHER>
            """);
        VoucherEditXml.ValidateOriginal(original, "Receipt", "70", "70");
        Assert.Throws<InvalidOperationException>(() => VoucherEditXml.ValidateOriginal(original, "Payment", "70", "70"));
        Assert.Throws<InvalidOperationException>(() => VoucherEditXml.ValidateOriginal(original, "Receipt", "69", "70"));
        var draft = CreateXml().Replace("</VOUCHER>", "<ALLLEDGERENTRIES.LIST><LEDGERNAME>Party</LEDGERNAME><AMOUNT>130</AMOUNT></ALLLEDGERENTRIES.LIST></VOUCHER>");
        Assert.Throws<InvalidOperationException>(() => VoucherEditXml.Apply(draft, ExistingGuid, "53", "70", "key", "Alter", "20261101", original));
    }

    [Fact]
    public void EditUpdatesExplicitExtendedFieldsWithoutClobberingUnchangedOnes()
    {
        var original = XElement.Parse("""
            <VOUCHER>
              <DATE>20261201</DATE>
              <CONSIGNEEMAILINGNAME>Old Consignee</CONSIGNEEMAILINGNAME>
              <BASICSHIPPEDBY>Old Carrier</BASICSHIPPEDBY>
              <IRN>keep-existing-irn</IRN>
              <EWAYBILLDETAILS.LIST><BILLNUMBER>111111</BILLNUMBER></EWAYBILLDETAILS.LIST>
              <INVOICEORDERLIST.LIST><BASICPURCHASEORDERNO>PO-OLD</BASICPURCHASEORDERNO></INVOICEORDERLIST.LIST>
              <ALLINVENTORYENTRIES.LIST>
                <STOCKITEMNAME>Shoe A</STOCKITEMNAME>
                <AMOUNT>100</AMOUNT>
                <ACTUALQTY>1 pcs</ACTUALQTY>
                <BILLEDQTY>1 pcs</BILLEDQTY>
                <BASICUSERDESCRIPTION.LIST><BASICUSERDESCRIPTION>Old desc</BASICUSERDESCRIPTION></BASICUSERDESCRIPTION.LIST>
                <BATCHALLOCATIONS.LIST><GODOWNNAME>Main Location</GODOWNNAME><BATCHNAME>OLD-BATCH</BATCHNAME><TRACKINGNUMBER>OLD-TRK</TRACKINGNUMBER></BATCHALLOCATIONS.LIST>
              </ALLINVENTORYENTRIES.LIST>
            </VOUCHER>
            """);

        var draft = CreateXml().Replace("</VOUCHER>", """
              <CONSIGNEEMAILINGNAME>New Consignee</CONSIGNEEMAILINGNAME>
              <BASICSHIPPEDBY>BlueDart</BASICSHIPPEDBY>
              <EWAYBILLDETAILS.LIST><BILLNUMBER>999999</BILLNUMBER></EWAYBILLDETAILS.LIST>
              <INVOICEORDERLIST.LIST><BASICPURCHASEORDERNO>PO-NEW</BASICPURCHASEORDERNO></INVOICEORDERLIST.LIST>
              <ALLINVENTORYENTRIES.LIST>
                <STOCKITEMNAME>Shoe A</STOCKITEMNAME>
                <AMOUNT>100</AMOUNT>
                <ACTUALQTY>1 pcs</ACTUALQTY>
                <BILLEDQTY>1 pcs</BILLEDQTY>
                <BASICUSERDESCRIPTION.LIST><BASICUSERDESCRIPTION>New desc</BASICUSERDESCRIPTION></BASICUSERDESCRIPTION.LIST>
                <BATCHALLOCATIONS.LIST><GODOWNNAME>Main Location</GODOWNNAME><BATCHNAME>NEW-BATCH</BATCHNAME><TRACKINGNUMBER>NEW-TRK</TRACKINGNUMBER></BATCHALLOCATIONS.LIST>
              </ALLINVENTORYENTRIES.LIST>
            </VOUCHER>
            """);

        var edits = JObject.Parse("""
            {
              "consignee_name": "New Consignee",
              "dispatch_through": "BlueDart",
              "eway_bill_number": "999999",
              "buyers_order_number": "PO-NEW",
              "inventory_entries": [
                { "stock_item_name": "Shoe A", "item_description": "New desc", "batch_name": "NEW-BATCH", "tracking_number": "NEW-TRK" }
              ]
            }
            """);

        var doc = XDocument.Parse(VoucherEditXml.Apply(draft, ExistingGuid, "53", "70", "key", "Alter", "20261201", original, edits));
        var v = doc.Descendants("VOUCHER").Single();
        Assert.Equal("New Consignee", v.Element("CONSIGNEEMAILINGNAME")?.Value);
        Assert.Equal("BlueDart", v.Element("BASICSHIPPEDBY")?.Value);
        Assert.Equal("keep-existing-irn", v.Element("IRN")?.Value);
        Assert.Equal("999999", v.Element("EWAYBILLDETAILS.LIST")?.Element("BILLNUMBER")?.Value);
        Assert.Equal("PO-NEW", v.Element("INVOICEORDERLIST.LIST")?.Element("BASICPURCHASEORDERNO")?.Value);
        Assert.Equal("New desc", v.Descendants("BASICUSERDESCRIPTION").Single().Value);
        Assert.Equal("NEW-BATCH", v.Descendants("BATCHNAME").Single().Value);
        Assert.Equal("NEW-TRK", v.Descendants("TRACKINGNUMBER").Single().Value);
    }
}
