using Xunit;
using TallySyncApp.Services;
namespace TallySyncApp.Tests;
public class TallyProbeTests
{
    sealed class Handler(string xml) : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Assert.Equal("http://example.test:9555/", request.RequestUri!.AbsoluteUri);
            Assert.Contains("SyncoraPing",await request.Content!.ReadAsStringAsync(token));
            return new HttpResponseMessage { Content = new StringContent(xml) };
        }
    }

    [Theory]
    [InlineData("<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY><DATA><COLLECTION/></DATA></BODY></ENVELOPE>", true)]
    [InlineData("<ENVELOPE><HEADER><STATUS>0</STATUS></HEADER><BODY><DATA><COLLECTION/></DATA></BODY></ENVELOPE>", false)]
    [InlineData("<html>Other service</html>", false)]
    [InlineData("broken xml", false)]
    public async Task UsesConfiguredAddressAndChecksResponse(string xml,bool expected)
    {
        using var client = new HttpClient(new Handler(xml));
        Assert.Equal(expected,(await TallyProbe.CheckAsync(client,"http://example.test:9555")).Success);
    }
}
