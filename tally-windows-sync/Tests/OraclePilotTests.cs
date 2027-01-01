using Xunit;
using TallySyncApp.Services;
public class OraclePilotTests
{
    [Theory]
    [InlineData("oracle-test","3.2.65",true)]
    [InlineData("production","3.2.65",false)]
    [InlineData("oracle-test","3.2.64",false)]
    [InlineData("oracle-test","3.2.61",false)]
    public void Feed(string channel,string version,bool eligible)
    {
        var json=System.Text.Json.JsonSerializer.Serialize(new {channel,version,product="SyncoraOracleConnector",path="/updates/oracle-test/setup.exe",sha256=new string('a',64)});
        Assert.Equal(eligible,PilotRelease.Newer(json,new Version("3.2.64"))!=null);
        Assert.Null(PilotRelease.Newer(json.Replace("/updates/","https://example.invalid/"),new Version("3.2.64")));
    }
#if ORACLE_DEVICE_PILOT
    [Fact]
    public async Task NoCertificateStopsBeforeNetwork()
    {
        Assert.Equal("https://pilot-connector.tallyonmob.com",WhatsAppOtpLogin.DefaultApiBaseUrl);
        using var handler=new OracleAccess("invalid-test-only");
        using var client=new System.Net.Http.HttpClient(handler);
        var error=await Assert.ThrowsAsync<System.Net.Http.HttpRequestException>(()=>client.GetAsync(OracleAccess.Origin));
        Assert.Contains("certificate unavailable",error.Message);
    }
#endif
}
