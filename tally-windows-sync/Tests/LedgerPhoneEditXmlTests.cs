using System.Xml.Linq;
using TallySyncApp.Models;
using TallySyncApp.Services;

namespace TallySyncApp.Tests;

public class LedgerPhoneEditXmlTests
{
    [Theory]
    [InlineData("9876543210", "9876543210")]
    [InlineData("  +91  98765-43210 ", "+91 98765-43210")]
    [InlineData("(022) 2456-7890", "(022) 2456-7890")]
    public void NormalizePhoneAcceptsValidPhoneFormats(string input, string expected)
    {
        Assert.Equal(expected, LedgerPhoneEditXml.NormalizePhone(input));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("12345")]
    [InlineData("98765abcde")]
    [InlineData("+1234567890123456")]
    [InlineData("123+456789")]
    public void NormalizePhoneRejectsInvalidInputs(string? input)
    {
        Assert.Null(LedgerPhoneEditXml.NormalizePhone(input));
    }

    [Fact]
    public void ResolveTargetLedgerMatchesMasterIdGuidAndTrimmedNamePreservingCrlf()
    {
        var ledgers = new List<Ledger>
        {
            new() { Id = "guid-111", MasterId = "42", Name = "Satyam General Store" },
            new() { Id = "guid-222", MasterId = "77", Name = "Alpha\r\nTraders" },
        };

        Assert.Equal("guid-111", LedgerPhoneEditXml.ResolveTargetLedger(ledgers, null, "42", "Wrong Name")?.Id);
        Assert.Equal("guid-111", LedgerPhoneEditXml.ResolveTargetLedger(ledgers, "GUID-111", null, "Wrong Name")?.Id);
        Assert.Equal("guid-222", LedgerPhoneEditXml.ResolveTargetLedger(ledgers, null, null, "  alpha\r\ntraders ")?.Id);
        Assert.Equal("Alpha\r\nTraders", LedgerPhoneEditXml.ResolveTargetLedger(ledgers, null, null, "alpha\r\ntraders")?.Name);
        Assert.Null(LedgerPhoneEditXml.ResolveTargetLedger(ledgers, null, null, "Non Existent Party"));
    }

    [Fact]
    public void BuildAlterPhoneXmlCreatesMinimalSafeMasterAlterXmlWithoutTouchingOtherFields()
    {
        var xml = LedgerPhoneEditXml.BuildAlterPhoneXml(
            "Mgs & Co",
            "Satyam \"Store\"\r\nBikaner",
            "+91 98765 43210");

        Assert.Contains("<REPORTNAME>All Masters</REPORTNAME>", xml);
        Assert.Contains("<SVCURRENTCOMPANY>Mgs &amp; Co</SVCURRENTCOMPANY>", xml);
        Assert.Contains("NAME=\"Satyam &quot;Store&quot;&#13;&#10;Bikaner\" ACTION=\"Alter\"", xml);
        Assert.Contains("<NAME>Satyam &quot;Store&quot;&#13;&#10;Bikaner</NAME>", xml);
        Assert.Contains("<LEDGERMOBILE>+91 98765 43210</LEDGERMOBILE>", xml);
        Assert.Contains("<LEDGERPHONE>+91 98765 43210</LEDGERPHONE>", xml);

        Assert.DoesNotContain("<PARENT>", xml);
        Assert.DoesNotContain("<OPENINGBALANCE>", xml);
        Assert.DoesNotContain("<PARTYGSTIN>", xml);
        Assert.DoesNotContain("<ADDRESS.LIST>", xml);

        Assert.True(LedgerPhoneEditXml.IsLedgerAlterRequest(xml));
    }

    [Fact]
    public void BuildAlterPhoneXmlRejectsInvalidPhoneOrEmptyNames()
    {
        Assert.Throws<ArgumentException>(() => LedgerPhoneEditXml.BuildAlterPhoneXml("", "Party", "9876543210"));
        Assert.Throws<ArgumentException>(() => LedgerPhoneEditXml.BuildAlterPhoneXml("Company", "   ", "9876543210"));
        Assert.Throws<ArgumentException>(() => LedgerPhoneEditXml.BuildAlterPhoneXml("Company", "Party", "123"));
    }

    [Theory]
    [InlineData("0", "1", "0", "0", true)]
    [InlineData("1", "0", "0", "0", false)]
    [InlineData("1", "1", "0", "0", false)]
    [InlineData("0", "0", "0", "0", false)]
    [InlineData("0", "1", "1", "0", false)]
    [InlineData("0", "1", "0", "1", false)]
    public void IsConfirmedAlterRequiresAlteredWithoutCreatedOrErrors(
        string created, string altered, string errors, string exceptions, bool expected)
    {
        var response = XDocument.Parse(
            $"<RESPONSE><CREATED>{created}</CREATED><ALTERED>{altered}</ALTERED><ERRORS>{errors}</ERRORS><EXCEPTIONS>{exceptions}</EXCEPTIONS></RESPONSE>");
        Assert.Equal(expected, LedgerPhoneEditXml.IsConfirmedAlter(response));
    }

    [Fact]
    public void IsLedgerAlterRequestDetectsLedgerAlterOnly()
    {
        Assert.False(LedgerPhoneEditXml.IsLedgerAlterRequest(null));
        Assert.False(LedgerPhoneEditXml.IsLedgerAlterRequest("<ENVELOPE><LEDGER ACTION=\"Create\"/></ENVELOPE>"));
        Assert.True(LedgerPhoneEditXml.IsLedgerAlterRequest("<ENVELOPE><LEDGER NAME=\"Cash\" ACTION=\"Alter\"/></ENVELOPE>"));
    }
}
