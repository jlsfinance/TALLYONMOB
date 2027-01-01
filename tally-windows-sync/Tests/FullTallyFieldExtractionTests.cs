using System.Xml.Linq;
using TallySyncApp.Models;
using TallySyncApp.Services;

namespace TallySyncApp.Tests;

public class FullTallyFieldExtractionTests
{
    [Fact]
    public void PartyNameSurvivesEmptyPartyLedger()
    {
        var v = XElement.Parse("<VOUCHER><PARTYLEDGERNAME> </PARTYLEDGERNAME><PARTYNAME>Party A</PARTYNAME></VOUCHER>");
        Assert.Contains("PARTYNAME,", VoucherInvoiceXml.PartyFetch);
        Assert.Equal("Party A", VoucherInvoiceXml.ReadPartyName(v));
        v.SetElementValue("PARTYLEDGERNAME", "Party B");
        Assert.Equal("Party B", VoucherInvoiceXml.ReadPartyName(v));
    }

    [Fact]
    public void ParseLedgerExtractsEmailPanAliasCreditAndBankDetails()
    {
        var xml = XElement.Parse("""
            <LEDGER NAME="SYNCORA FULL DEMO PARTY">
              <GUID>1678a8ac-2a68-43e8-b044-54d95352050f-000000f9</GUID>
              <PARENT>Sundry Debtors</PARENT>
              <MASTERID>249</MASTERID>
              <ALTERID>288</ALTERID>
              <OPENINGBALANCE>-15000.00</OPENINGBALANCE>
              <CLOSINGBALANCE>-76660.00</CLOSINGBALANCE>
              <EMAIL>rajesh.demo@syncoratest.in</EMAIL>
              <EMAILCC>accounts.demo@syncoratest.in</EMAILCC>
              <WEBSITE>https://demo.syncoratest.in</WEBSITE>
              <INCOMETAXNUMBER>AABCS1234F</INCOMETAXNUMBER>
              <LEDGERCONTACT>Rajesh Sharma</LEDGERCONTACT>
              <LEDGERPHONE>0141-2771234</LEDGERPHONE>
              <LEDGERMOBILE>9829012345</LEDGERMOBILE>
              <LEDGERFAX>0141-2771235</LEDGERFAX>
              <BILLCREDITPERIOD>30 Days</BILLCREDITPERIOD>
              <CREDITLIMIT>250000.00</CREDITLIMIT>
              <ISBILLWISEON>Yes</ISBILLWISEON>
              <DESCRIPTION>Full demo customer</DESCRIPTION>
              <NARRATION>Demo party notes</NARRATION>
              <LANGUAGENAME.LIST>
                <NAME.LIST><NAME>SYNCORA FULL DEMO PARTY</NAME><NAME>DEMO-ALL-01</NAME></NAME.LIST>
              </LANGUAGENAME.LIST>
              <LEDMAILINGDETAILS.LIST>
                <APPLICABLEFROM>20250401</APPLICABLEFROM>
                <MAILINGNAME>Syncora Full Demo Enterprises Pvt Ltd</MAILINGNAME>
                <STATE>Rajasthan</STATE>
                <COUNTRY>India</COUNTRY>
                <PINCODE>302022</PINCODE>
                <ADDRESS.LIST><ADDRESS>Plot 88, RIICO Industrial Area</ADDRESS><ADDRESS>Jaipur</ADDRESS></ADDRESS.LIST>
              </LEDMAILINGDETAILS.LIST>
              <LEDGSTREGDETAILS.LIST>
                <APPLICABLEFROM>20250401</APPLICABLEFROM>
                <GSTREGISTRATIONTYPE>Regular</GSTREGISTRATIONTYPE>
                <GSTIN>08AABCS1234F1Z5</GSTIN>
              </LEDGSTREGDETAILS.LIST>
              <PAYMENTDETAILS.LIST>
                <BANKNAME>HDFC Bank</BANKNAME>
                <ACCOUNTNUMBER>50200012345678</ACCOUNTNUMBER>
                <IFSCODE>HDFC0001234</IFSCODE>
                <PAYMENTFAVOURING>Syncora Full Demo Enterprises Pvt Ltd</PAYMENTFAVOURING>
              </PAYMENTDETAILS.LIST>
            </LEDGER>
            """);

        var ledger = LedgerMasterXml.ParseLedger(xml);

        Assert.Equal("rajesh.demo@syncoratest.in", ledger.Email);
        Assert.Equal("AABCS1234F", ledger.Pan);
        Assert.Equal("DEMO-ALL-01", ledger.Alias);
        Assert.Equal(30, ledger.CreditPeriod);
        Assert.Equal(250000m, ledger.CreditLimit);
        Assert.Equal("08AABCS1234F1Z5", ledger.Gstin);
        Assert.Equal("9829012345", ledger.Phone);
        Assert.Equal("Plot 88, RIICO Industrial Area, Jaipur, Rajasthan", ledger.Address);
        Assert.Equal("HDFC Bank", ledger.PartyDetails["bank_name"]);
        Assert.Equal("50200012345678", ledger.PartyDetails["bank_account_number"]);
        Assert.Equal("HDFC0001234", ledger.PartyDetails["bank_ifsc"]);
        Assert.Equal("302022", ledger.PartyDetails["pincode"]);
        Assert.Equal("Demo party notes", ledger.PartyDetails["notes"]);
    }

    [Fact]
    public void ReadVoucherExtendedFieldsIncludesEwayBillEinvoiceDispatchConsigneeAndSgstUtgst()
    {
        var xml = XElement.Parse("""
            <VOUCHER>
              <REFERENCE>REF-DEMO-2026-001</REFERENCE>
              <REFERENCEDATE>20261206</REFERENCEDATE>
              <PARTYGSTIN>08AABCS1234F1Z5</PARTYGSTIN>
              <STATENAME>Rajasthan</STATENAME>
              <PLACEOFSUPPLY>Rajasthan</PLACEOFSUPPLY>
              <PARTYPINCODE>302022</PARTYPINCODE>
              <ADDRESS.LIST><ADDRESS>Plot 88, Jaipur</ADDRESS></ADDRESS.LIST>
              <CONSIGNEEMAILINGNAME>Syncora Demo Warehouse</CONSIGNEEMAILINGNAME>
              <CONSIGNEEGSTIN>08AABCS1234F1Z5</CONSIGNEEGSTIN>
              <CONSIGNEESTATENAME>Rajasthan</CONSIGNEESTATENAME>
              <CONSIGNEEPINCODE>302029</CONSIGNEEPINCODE>
              <BASICBUYERADDRESS.LIST><BASICBUYERADDRESS>Warehouse 14, Jaipur</BASICBUYERADDRESS></BASICBUYERADDRESS.LIST>
              <BASICSHIPDOCUMENTNO>DN-DEMO-789</BASICSHIPDOCUMENTNO>
              <BASICSHIPPEDBY>VRL Logistics</BASICSHIPPEDBY>
              <BASICFINALDESTINATION>Jaipur Depot</BASICFINALDESTINATION>
              <BASICSHIPVESSELNO>RJ14GA9988</BASICSHIPVESSELNO>
              <BILLOFLADINGNO>LR-2026-4567</BILLOFLADINGNO>
              <BILLOFLADINGDATE>20261206</BILLOFLADINGDATE>
              <CARRIERNAME>VRL Logistics Ltd</CARRIERNAME>
              <BASICDUEDATEOFPYMT>30 Days Credit</BASICDUEDATEOFPYMT>
              <BASICORDERREF>OTHER-REF-99</BASICORDERREF>
              <INVOICEORDERLIST.LIST><BASICPURCHASEORDERNO>PO-DEMO-555</BASICPURCHASEORDERNO><BASICORDERDATE>20261205</BASICORDERDATE></INVOICEORDERLIST.LIST>
              <BASICORDERTERMS.LIST><BASICORDERTERMS>Ex-Warehouse Jaipur</BASICORDERTERMS></BASICORDERTERMS.LIST>
              <EWAYBILLDETAILS.LIST>
                <BILLNUMBER>181002345678</BILLNUMBER>
                <BILLDATE>20261206</BILLDATE>
                <DOCUMENTTYPE>Tax Invoice</DOCUMENTTYPE>
                <SUBTYPE>Supply</SUBTYPE>
                <TRANSPORTDETAILS.LIST>
                  <DISTANCE>45</DISTANCE>
                  <TRANSPORTMODE>1 - Road</TRANSPORTMODE>
                  <TRANSPORTERNAME>VRL Logistics Ltd</TRANSPORTERNAME>
                  <TRANSPORTERID>29AAACV2991F1Z1</TRANSPORTERID>
                  <DOCUMENTNUMBER>LR-2026-4567</DOCUMENTNUMBER>
                  <VEHICLENUMBER>RJ14GA9988</VEHICLENUMBER>
                </TRANSPORTDETAILS.LIST>
              </EWAYBILLDETAILS.LIST>
              <IRN>6b86b273ff34fce19d6b804eff5a3f5747ada4eaa22f1d49c01e52ddb7875b4b</IRN>
              <IRNACKNO>112610099887766</IRNACKNO>
              <IRNACKDATE>20261206</IRNACKDATE>
              <IRNQRCODE>eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.demo_irn_qr_payload.signature</IRNQRCODE>
              <ALLINVENTORYENTRIES.LIST>
                <STOCKITEMNAME>Shoe A</STOCKITEMNAME>
                <MRPRATE>1,299.50/pcs</MRPRATE>
                <GSTHSNNAME>6403</GSTHSNNAME>
                <ACTUALQTY>50 pcs</ACTUALQTY>
                <BILLEDQTY>50 pcs</BILLEDQTY>
                <RATE>1000/pcs</RATE>
                <DISCOUNT>5</DISCOUNT>
                <AMOUNT>47500</AMOUNT>
                <BASICUSERDESCRIPTION.LIST><BASICUSERDESCRIPTION>Premium Safety Shoes</BASICUSERDESCRIPTION></BASICUSERDESCRIPTION.LIST>
                <BATCHALLOCATIONS.LIST><GODOWNNAME>Main Location</GODOWNNAME><BATCHNAME>Primary Batch</BATCHNAME></BATCHALLOCATIONS.LIST>
                <RATEDETAILS.LIST><GSTRATEDUTYHEAD>CGST</GSTRATEDUTYHEAD><GSTRATE>9</GSTRATE></RATEDETAILS.LIST>
                <RATEDETAILS.LIST><GSTRATEDUTYHEAD>SGST/UTGST</GSTRATEDUTYHEAD><GSTRATE>9</GSTRATE></RATEDETAILS.LIST>
              </ALLINVENTORYENTRIES.LIST>
              <LEDGERENTRIES.LIST>
                <LEDGERNAME>SYNCORA FULL DEMO PARTY</LEDGERNAME>
                <AMOUNT>-61660.00</AMOUNT>
                <BILLALLOCATIONS.LIST><NAME>DEMO-BILL-001</NAME><BILLTYPE>New Ref</BILLTYPE><BILLCREDITPERIOD>30 Days</BILLCREDITPERIOD><AMOUNT>-61660.00</AMOUNT></BILLALLOCATIONS.LIST>
              </LEDGERENTRIES.LIST>
            </VOUCHER>
            """);

        var voucher = new Voucher
        {
            VoucherType = "Sales",
            VoucherNumber = "35",
            VoucherDate = new DateTime(2026, 12, 6),
            PartyName = "SYNCORA FULL DEMO PARTY",
            TotalAmount = 61660m
        };
        var item = new VoucherInventoryEntry { StockItemName = "Shoe A", Quantity = 50, Rate = 1000, Amount = 47500, DiscountPercent = 5 };
        VoucherInvoiceXml.ReadItem(xml.Element("ALLINVENTORYENTRIES.LIST")!, item, null);
        Assert.Equal(1299.50m, item.MrpRate);
        voucher.InventoryEntries.Add(item);
        voucher.LedgerEntries.Add(new VoucherLedgerEntry { LedgerName = "CGST", Amount = 4680m });
        voucher.LedgerEntries.Add(new VoucherLedgerEntry { LedgerName = "SGST", Amount = 4680m });
        VoucherInvoiceXml.ReadParty(xml, voucher.InvoiceDetails);
        VoucherInvoiceXml.ApplyTopLevelVoucherFields(voucher);

        Assert.Equal(18m, item.InvoiceTaxRate);
        Assert.Equal(9m, item.CgstRate);
        Assert.Equal(9m, item.SgstRate);
        Assert.Equal("Premium Safety Shoes", item.ItemDescription);
        Assert.Equal("Main Location", item.GodownName);
        Assert.Equal("Primary Batch", item.BatchName);

        Assert.Equal("REF-DEMO-2026-001", voucher.ReferenceNumber);
        Assert.Equal("2026-12-06", voucher.ReferenceDate);
        Assert.Equal("181002345678", voucher.EwayBillNumber);
        Assert.Equal("RJ14GA9988", voucher.VehicleNumber);
        Assert.Equal("VRL Logistics Ltd", voucher.TransporterName);
        Assert.Equal("29AAACV2991F1Z1", voucher.TransporterGstin);
        Assert.Equal("LR-2026-4567", voucher.LrNumber);
        Assert.Equal("6b86b273ff34fce19d6b804eff5a3f5747ada4eaa22f1d49c01e52ddb7875b4b", voucher.Irn);
        Assert.Equal("112610099887766", voucher.IrnAckNo);
        Assert.Equal("2026-12-06", voucher.IrnAckDate);
        Assert.Single(voucher.InvoiceDetails.BillAllocations);

        var html = VoucherPdfHtml.Build(new Company { Name = "Tyhu", State = "Rajasthan" }, voucher);
        Assert.Contains("Consignee (Ship To)", html);
        Assert.Contains("E-Way Bill No:", html);
        Assert.Contains("e-Invoice Details", html);
        Assert.Contains("<svg", html);
        Assert.Contains("Premium Safety Shoes", html);
        Assert.Contains("DEMO-BILL-001", html);
        Assert.Contains("PO-DEMO-555", html);
    }

    [Fact]
    public void PcAutoPdfOmitsEmptyColumnsAndOptionalBoxesWhenAbsent()
    {
        var voucher = new Voucher
        {
            VoucherType = "Sales",
            VoucherNumber = "12",
            VoucherDate = new DateTime(2026, 12, 6),
            PartyName = "Walk-in",
            TotalAmount = 500m,
            InventoryEntries =
            [
                new VoucherInventoryEntry { StockItemName = "Service Fee", Amount = 500m }
            ],
            LedgerEntries =
            [
                new VoucherLedgerEntry { LedgerName = "Walk-in", Amount = 500m, IsDebit = true },
                new VoucherLedgerEntry { LedgerName = "Sales", Amount = 500m, IsDebit = false }
            ]
        };

        var html = VoucherPdfHtml.Build(new Company { Name = "Tyhu" }, voucher);

        Assert.DoesNotContain("HSN/SAC", html);
        Assert.DoesNotContain("<th>Disc %</th>", html);
        Assert.DoesNotContain("<th>GST%</th>", html);
        Assert.DoesNotContain("<th>Rate</th>", html);
        Assert.DoesNotContain("<th>Per</th>", html);
        Assert.DoesNotContain("Consignee (Ship To)", html);
        Assert.DoesNotContain("E-Way Bill", html);
        Assert.DoesNotContain("e-Invoice Details", html);
        Assert.DoesNotContain("Bank Details", html);
        Assert.DoesNotContain("Bill-by-Bill References", html);
    }

    [Fact]
    public void SerializeUpsertPayloadAlignsMixedBatchKeysToAvoidPostgrestPgrst102()
    {
        var batch = new List<Dictionary<string, object>>
        {
            new()
            {
                ["id"] = "1",
                ["name"] = "SYNCORA FULL DEMO PARTY",
                ["credit_limit"] = 250000m,
                ["tally_party_details"] = new Dictionary<string, object?> { ["email_cc"] = "a@b.com" },
                ["unused_everywhere"] = null!
            },
            new()
            {
                ["id"] = "2",
                ["name"] = "Cash",
                ["unused_everywhere"] = null!
            }
        };

        var json = PostgrestBatchSerializer.Serialize(batch);
        var parsed = Newtonsoft.Json.Linq.JArray.Parse(json);
        Assert.Equal(2, parsed.Count);
        var keys0 = ((Newtonsoft.Json.Linq.JObject)parsed[0]).Properties().Select(p => p.Name).ToHashSet();
        var keys1 = ((Newtonsoft.Json.Linq.JObject)parsed[1]).Properties().Select(p => p.Name).ToHashSet();
        Assert.True(keys0.SetEquals(keys1));
        Assert.Contains("credit_limit", keys1);
        Assert.Contains("tally_party_details", keys1);
        Assert.DoesNotContain("unused_everywhere", keys0);
    }

    [Fact]
    public void VoucherBatchPayloadCodecPreservesExtendedInventoryAndInvoiceDetails()
    {
        var voucher = new Voucher
        {
            VoucherType = "Sales",
            VoucherNumber = "35",
            VoucherDate = new DateTime(2026, 12, 6),
            PartyName = "SYNCORA FULL DEMO PARTY",
            TotalAmount = 61660m,
            InventoryEntries =
            [
                new VoucherInventoryEntry
                {
                    StockItemName = "SYNCORA PDF TEST ITEM 1205",
                    Quantity = 50,
                    BilledQuantity = 50,
                    ActualQuantity = 50,
                    BilledUnit = "pcs",
                    ActualUnit = "pcs",
                    GodownName = "Main Location",
                    BatchName = "Primary Batch",
                    ItemDescription = "Premium Leather Safety Shoes",
                    CgstRate = 9m,
                    SgstRate = 9m,
                    InvoiceTaxRate = 18m
                }
            ]
        };
        voucher.InvoiceDetails.Irn = "abc-irn-123";

        var json = VoucherBatchPayloadCodec.Serialize([voucher]);
        var restored = VoucherBatchPayloadCodec.Deserialize(json).Single();
        var item = Assert.Single(restored.InventoryEntries);

        Assert.Equal("abc-irn-123", restored.InvoiceDetails.Irn);
        Assert.Equal(50m, item.BilledQuantity);
        Assert.Equal(50m, item.ActualQuantity);
        Assert.Equal("Main Location", item.GodownName);
        Assert.Equal("Primary Batch", item.BatchName);
        Assert.Equal("Premium Leather Safety Shoes", item.ItemDescription);
        Assert.Equal(9m, item.CgstRate);
        Assert.Equal(9m, item.SgstRate);
        Assert.Equal(18m, item.InvoiceTaxRate);
    }

    [Fact]
    public void ReadAllRemainingVoucherFieldsAndRenderDynamicPdfSections()
    {
        var xml = XElement.Parse("""
            <VOUCHER>
              <CMPGSTIN>08CMPGT1234A1Z5</CMPGSTIN>
              <ORIGINALVCHNUMBER>SLS-OLD-099</ORIGINALVCHNUMBER>
              <ORIGINALVCHDATE>20261125</ORIGINALVCHDATE>
              <GSTNATUREOFRETURN>01-Sales Return</GSTNATUREOFRETURN>
              <ISREVERSECHARGEAPPLICABLE>Yes</ISREVERSECHARGEAPPLICABLE>
              <ISECOMMERCESUPPLY>Yes</ISECOMMERCESUPPLY>
              <ECOMMERCEGSTIN>29ABCDE1234F1Z2</ECOMMERCEGSTIN>
              <GSTSUPPLYTYPE>Export With Payment</GSTSUPPLYTYPE>
              <SHIPPINGBILLNO>SB-778899</SHIPPINGBILLNO>
              <SHIPPINGBILLDATE>20261205</SHIPPINGBILLDATE>
              <PORTCODE>INNSA1</PORTCODE>
              <LUTNUMBER>LUT-2026-RJ</LUTNUMBER>
              <LUTDATEOFISSUE>20260401</LUTDATEOFISSUE>
              <LUTEXPIRYDATE>20270331</LUTEXPIRYDATE>
              <BONDNUMBER>BND-55</BONDNUMBER>
              <BILLOFENTRYNO>BOE-4455</BILLOFENTRYNO>
              <BILLOFENTRYDATE>20261204</BILLOFENTRYDATE>
              <DISPATCHFROMNAME>Jaipur Factory</DISPATCHFROMNAME>
              <DISPATCHFROMPLACE>Sitapura</DISPATCHFROMPLACE>
              <DISPATCHFROMSTATENAME>Rajasthan</DISPATCHFROMSTATENAME>
              <DISPATCHFROMPINCODE>302022</DISPATCHFROMPINCODE>
              <ISCANCELLED>No</ISCANCELLED>
              <ISOPTIONAL>Yes</ISOPTIONAL>
              <ISPOSTDATED>No</ISPOSTDATED>
              <EFFECTIVEDATE>20261207</EFFECTIVEDATE>
              <VOUCHERNUMBERSERIES>ExportSeries</VOUCHERNUMBERSERIES>
              <ENTEREDBY>operator1</ENTEREDBY>
              <ALTEREDBY>manager2</ALTEREDBY>
              <ALLINVENTORYENTRIES.LIST>
                <STOCKITEMNAME>Export Widget</STOCKITEMNAME>
                <GSTHSNNAME>6403</GSTHSNNAME>
                <ACTUALQTY>10 pcs</ACTUALQTY>
                <BILLEDQTY>10 pcs</BILLEDQTY>
                <RATE>1000/pcs</RATE>
                <AMOUNT>10000</AMOUNT>
                <BATCHALLOCATIONS.LIST>
                  <GODOWNNAME>Export Godown</GODOWNNAME>
                  <BATCHNAME>B-900</BATCHNAME>
                  <MFDON>20261201</MFDON>
                  <EXPIRYPERIOD>20271201</EXPIRYPERIOD>
                  <TRACKINGNUMBER>TRK-101</TRACKINGNUMBER>
                  <ORDERNO>ORD-202</ORDERNO>
                </BATCHALLOCATIONS.LIST>
                <RATEDETAILS.LIST><GSTRATEDUTYHEAD>IGST</GSTRATEDUTYHEAD><GSTRATE>18</GSTRATE></RATEDETAILS.LIST>
                <RATEDETAILS.LIST><GSTRATEDUTYHEAD>Cess</GSTRATEDUTYHEAD><GSTRATE>1</GSTRATE></RATEDETAILS.LIST>
                <CATEGORYALLOCATIONS.LIST>
                  <CATEGORY>Primary Cost Category</CATEGORY>
                  <COSTCENTREALLOCATIONS.LIST><NAME>Export Division</NAME></COSTCENTREALLOCATIONS.LIST>
                </CATEGORYALLOCATIONS.LIST>
              </ALLINVENTORYENTRIES.LIST>
              <ALLLEDGERENTRIES.LIST>
                <LEDGERNAME>HDFC Bank</LEDGERNAME>
                <AMOUNT>-11900.00</AMOUNT>
                <BANKALLOCATIONS.LIST>
                  <TRANSACTIONTYPE>e-Fund Transfer</TRANSACTIONTYPE>
                  <INSTRUMENTNUMBER>UTR99887766</INSTRUMENTNUMBER>
                  <INSTRUMENTDATE>20261206</INSTRUMENTDATE>
                  <BANKNAME>HDFC Bank</BANKNAME>
                  <PAYMENTFAVOURING>Export Party</PAYMENTFAVOURING>
                  <IFSCODE>HDFC0000123</IFSCODE>
                  <ACCOUNTNUMBER>0011223344</ACCOUNTNUMBER>
                  <TRANSFERMODE>NEFT</TRANSFERMODE>
                  <AMOUNT>11900.00</AMOUNT>
                </BANKALLOCATIONS.LIST>
                <CATEGORYALLOCATIONS.LIST>
                  <CATEGORY>Primary Cost Category</CATEGORY>
                  <COSTCENTREALLOCATIONS.LIST><NAME>Export Division</NAME><AMOUNT>11900.00</AMOUNT></COSTCENTREALLOCATIONS.LIST>
                </CATEGORYALLOCATIONS.LIST>
              </ALLLEDGERENTRIES.LIST>
            </VOUCHER>
            """);

        var voucher = new Voucher
        {
            VoucherType = "Credit Note",
            VoucherNumber = "CN-10",
            VoucherDate = new DateTime(2026, 12, 6),
            PartyName = "Export Party",
            TotalAmount = 11900m
        };
        var item = new VoucherInventoryEntry { StockItemName = "Export Widget", Quantity = 10, Rate = 1000, Amount = 10000 };
        VoucherInvoiceXml.ReadItem(xml.Element("ALLINVENTORYENTRIES.LIST")!, item, null);
        voucher.InventoryEntries.Add(item);
        var bankLedger = new VoucherLedgerEntry { LedgerName = "HDFC Bank", Amount = 11900m, IsDebit = true };
        VoucherInvoiceXml.ReadLedgerEntryAllocations(xml.Element("ALLLEDGERENTRIES.LIST")!, bankLedger);
        voucher.LedgerEntries.Add(bankLedger);
        voucher.LedgerEntries.Add(new VoucherLedgerEntry { LedgerName = "IGST", Amount = 1800m, IsDebit = false });
        voucher.LedgerEntries.Add(new VoucherLedgerEntry { LedgerName = "GST Cess", Amount = 100m, IsDebit = false });
        VoucherInvoiceXml.ReadParty(xml, voucher.InvoiceDetails);
        VoucherInvoiceXml.ApplyTopLevelVoucherFields(voucher);

        Assert.Equal(1m, item.CessRate);
        Assert.Equal(100m, item.CessAmount);
        Assert.Equal("Export Division", item.CostCentre);
        Assert.Equal("2026-12-01", item.MfgDate);
        Assert.Equal("2027-12-01", item.ExpiryDate);
        Assert.Equal("TRK-101", item.TrackingNumber);
        Assert.Equal("ORD-202", item.OrderNumber);
        Assert.True(voucher.IsOptional);
        Assert.False(voucher.IsCancelled);
        Assert.Equal("2026-12-07", voucher.EffectiveDate);
        Assert.Equal("08CMPGT1234A1Z5", voucher.CompanyGstin);
        Assert.Equal("SLS-OLD-099", voucher.InvoiceDetails.OriginalInvoiceNumber);
        Assert.Equal("01-Sales Return", voucher.InvoiceDetails.GstNatureOfReturn);
        Assert.True(voucher.InvoiceDetails.IsReverseCharge);
        Assert.Equal("29ABCDE1234F1Z2", voucher.InvoiceDetails.EcommerceGstin);
        Assert.Equal("SB-778899", voucher.InvoiceDetails.ShippingBillNo);
        Assert.Equal("INNSA1", voucher.InvoiceDetails.PortCode);
        Assert.Equal("UTR99887766", voucher.BankInstrumentNumber);
        Assert.Single(bankLedger.BankAllocations);
        Assert.Equal("HDFC0000123", bankLedger.BankAllocations[0].IfscCode);
        Assert.Single(voucher.InvoiceDetails.BankAllocations);
        Assert.Single(voucher.InvoiceDetails.CostCentreAllocations);

        var codecJson = VoucherBatchPayloadCodec.Serialize([voucher]);
        var roundtripped = VoucherBatchPayloadCodec.Deserialize(codecJson).Single();
        Assert.Single(roundtripped.LedgerEntries[0].BankAllocations);
        Assert.Equal(1m, roundtripped.InventoryEntries[0].CessRate);
        Assert.Equal("Export Division", roundtripped.InventoryEntries[0].CostCentre);

        var html = VoucherPdfHtml.Build(new Company
        {
            Name = "Tyhu",
            FormalName = "Tyhu International LLP",
            CompanyDetails = new() { ["pan"] = "AAUPM7741E", ["cin"] = "U12345RJ2020PTC000111" }
        }, voucher);
        Assert.Contains("OPTIONAL", html);
        Assert.Contains("REVERSE CHARGE (RCM)", html);
        Assert.Contains("<th class='num'>Cess%</th>", html);
        Assert.Contains("SLS-OLD-099", html);
        Assert.Contains("SB-778899", html);
        Assert.Contains("Bank / Instrument Details:", html);
        Assert.Contains("UTR99887766", html);
        Assert.Contains("Cost Centre Allocations:", html);
        Assert.Contains("Export Division", html);
    }

    [Fact]
    public void ParseLedgerExtractsMsmeBranchSwiftBsrAndTdsFields()
    {
        var xml = XElement.Parse("""
            <LEDGER NAME="MSME SUPPLIER">
              <GUID>guid-msme-1</GUID>
              <PARENT>Sundry Creditors</PARENT>
              <MASTERID>501</MASTERID>
              <ALTERID>502</ALTERID>
              <UDYAMREGNUMBER>UDYAM-RJ-17-0012345</UDYAMREGNUMBER>
              <MSMETYPE>Small</MSMETYPE>
              <ISCOSTCENTRESON>Yes</ISCOSTCENTRESON>
              <TDSDEDUCTEETYPE>Company - Resident</TDSDEDUCTEETYPE>
              <PAYMENTDETAILS.LIST>
                <BANKNAME>SBI</BANKNAME>
                <BANKBRANCHNAME>Sitapura Branch</BANKBRANCHNAME>
                <SWIFTCODE>SBININBB123</SWIFTCODE>
                <BSRCODE>0001234</BSRCODE>
              </PAYMENTDETAILS.LIST>
            </LEDGER>
            """);

        var ledger = LedgerMasterXml.ParseLedger(xml);
        Assert.Equal("UDYAM-RJ-17-0012345", ledger.PartyDetails["udyam_number"]);
        Assert.Equal("Small", ledger.PartyDetails["msme_type"]);
        Assert.Equal("Sitapura Branch", ledger.PartyDetails["bank_branch"]);
        Assert.Equal("SBININBB123", ledger.PartyDetails["swift_code"]);
        Assert.Equal("0001234", ledger.PartyDetails["bsr_code"]);
        Assert.Equal("Company - Resident", ledger.PartyDetails["tds_deductee_type"]);
    }

    [Fact]
    public void PartyFetchUsesWildcardForBankAndCategoryAllocations()
    {
        Assert.Contains("ALLLEDGERENTRIES.BANKALLOCATIONS.*", VoucherInvoiceXml.PartyFetch);
        Assert.Contains("LEDGERENTRIES.BANKALLOCATIONS.*", VoucherInvoiceXml.PartyFetch);
        Assert.Contains("ALLLEDGERENTRIES.CATEGORYALLOCATIONS.*", VoucherInvoiceXml.PartyFetch);
        Assert.DoesNotContain(".BANKALLOCATIONS.LIST", VoucherInvoiceXml.PartyFetch);
        Assert.DoesNotContain(".CATEGORYALLOCATIONS.LIST", VoucherInvoiceXml.PartyFetch);
    }
}
