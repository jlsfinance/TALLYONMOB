using System.Net;
using TallySyncApp.Services;
namespace TallySyncApp.Tests;

public sealed class CustomerGatewayTests
{
    private sealed class Sink(HttpStatusCode status) : HttpMessageHandler
    {
        public int Calls;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct)
        {
            Calls++;
            return Task.FromResult(new HttpResponseMessage(status));
        }
    }

    [Theory]
    [InlineData("https://old.supabase.co/rest/v1/vouchers")]
    [InlineData("https://pilot-connector.tallyonmob.com/")]
    [InlineData("https://test.tallyonmob.com/")]
    [InlineData("https://tallyonmob.com.example.org/")]
    [InlineData("https://other@tallyonmob.com/")]
    [InlineData("http://tallyonmob.com/")]
    [InlineData("https://tallyonmob.com:444/")]
    public async Task RejectUnexpectedDestination(string address)
    {
        var sink = new Sink(HttpStatusCode.OK);
        using var client = new HttpClient(new CustomerGateway(sink));
        await Assert.ThrowsAsync<HttpRequestException>(() => client.PostAsync(address,new StringContent("test")));
        Assert.Equal(0,sink.Calls);
    }

    [Fact]
    public async Task NoRedirectOnVoucherUpload()
    {
        var sink = new Sink(HttpStatusCode.TemporaryRedirect);
        using var client = new HttpClient(new CustomerGateway(sink));
        await Assert.ThrowsAsync<HttpRequestException>(() =>
            client.PostAsync("https://tallyonmob.com/rest/v1/vouchers",new StringContent("test")));
        Assert.Equal(1,sink.Calls);
    }

    [Fact]
    public async Task MockCustomerGatewayDoesNotNeedPilotCertificate()
    {
        var sink = new Sink(HttpStatusCode.OK);
        using var client = new HttpClient(new CustomerGateway(sink));
        using var response = await client.GetAsync("https://tallyonmob.com/auth/v1/user");
        Assert.True(response.IsSuccessStatusCode);
        Assert.Equal(1,sink.Calls);
    }

    [Fact]
    public void LegacySettingsRemainIntact()
    {
        var dir=Directory.CreateTempSubdirectory();
        try {
            var path=Path.Combine(dir.FullName,"appsettings.json");
            const string legacy="""{"TallySettings":{"Port":9002},"SyncSettings":{"AutoSendPartyWhatsApp":true,"StartWithWindows":true},"AuthSettings":{"SupabaseUrl":"https://old.supabase.co","SupabaseAnonKey":"legacy"}}""";
            File.WriteAllText(path,legacy);
            var settings=ConnectorSettings.Load(dir.FullName);
            Assert.Equal(9002,settings.TallySettings.Port);
            Assert.True(settings.SyncSettings.StartWithWindows);
            Assert.True(settings.SyncSettings.AutoSendPartyWhatsApp);
            Assert.Equal("https://tallyonmob.com",settings.AuthSettings.SupabaseUrl);
            Assert.NotEqual("legacy",settings.AuthSettings.SupabaseAnonKey);
            Assert.Equal(legacy,File.ReadAllText(path));
        } finally {dir.Delete(true);}
    }
}
