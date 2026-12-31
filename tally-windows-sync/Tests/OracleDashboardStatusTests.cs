using System.Xml.Linq;
using TallySyncApp.Services;
using TallySyncApp.Models;

namespace TallySyncApp.Tests;

public class OracleDashboardStatusTests
{
    private static (string? Gstin, string? Issue) Read(string xml) =>
        CompanyGstRegistration.ResolveRegistration(XDocument.Parse("<ROOT>" + xml + "</ROOT>"));

    [Fact]
    public void EmptyAttributeDoesNotHideGstinElement()
    {
        var r = Read("<TAXUNIT TAXTYPE='GST' TAXREGISTRATION=''><GSTREGNUMBER>08abcde1234f1z5</GSTREGNUMBER></TAXUNIT>");
        Assert.Equal("08ABCDE1234F1Z5", r.Gstin);
        Assert.Null(r.Issue);
    }

    [Fact]
    public void MultipleRegistrationsNeverPickFirst()
    {
        var r = Read("<TAXUNIT TAXTYPE='GST' TAXREGISTRATION='08ABCDE1234F1Z5'/><TAXUNIT USEDFOR='GST' GSTREGNUMBER='24ABCDE1234F1Z5'/>");
        Assert.Null(r.Gstin);
        Assert.Contains("Multiple",r.Issue);
    }

    [Fact]
    public void RegisteredWithoutNumberDiffersFromUnregistered()
    {
        var xml = "<TAXUNIT><USEDFOR>GST</USEDFOR><GSTREGISTRATIONDETAILS.LIST><REGISTRATIONTYPE>Regular</REGISTRATIONTYPE></GSTREGISTRATIONDETAILS.LIST></TAXUNIT>";
        Assert.Contains("no valid GSTIN",Read(xml).Issue);
        Assert.Null(Read(xml.Replace("Regular","Unregistered")).Issue);
        Assert.Contains("No active",Read("").Issue);
    }

    [Fact]
    public void AutoSendOnlyNotifiesWhenChanged()
    {
        var settings = new SyncSettings { AutoSendPartyWhatsApp = false };
        var count = 0;
        settings.PropertyChanged += (_, args) => { Assert.Equal("AutoSendPartyWhatsApp",args.PropertyName); count++; };
        settings.AutoSendPartyWhatsApp = true;
        settings.AutoSendPartyWhatsApp = true;
        settings.AutoSendPartyWhatsApp = false;
        Assert.Equal(2,count);
    }
}
