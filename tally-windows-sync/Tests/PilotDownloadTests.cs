using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.Json;
using TallySyncApp.Services;
using Xunit;

public class PilotDownloadTests
{
    private sealed class Fixture(byte[] bytes) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage req,CancellationToken ct)
        {
            Assert.Equal(OracleAccess.Origin+"/updates/oracle-test/setup.exe",req.RequestUri!.AbsoluteUri);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK){Content=new ByteArrayContent(bytes)});
        }
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task OnlyCompleteDownloadReplacesMarker(bool complete)
    {
        var dir=Directory.CreateTempSubdirectory("pilot-test-").FullName;
        try
        {
            var marker=Path.Combine(dir,"pending.json");
            File.WriteAllText(marker,"previous");
            byte[] bytes=new byte[65536];
            var hash=Convert.ToHexString(SHA256.HashData(bytes));
            using var client=new HttpClient(new Fixture(complete?bytes:bytes[..500])){MaxResponseContentBufferSize=16384};
            Task<string> Run()=>PilotRelease.DownloadAsync(client,dir,"fixture",(new Version("3.2.67"),hash));
            if (complete)
            {
                await Run();
                using var data=JsonDocument.Parse(File.ReadAllText(marker));
                var file=data.RootElement.GetProperty("file").GetString()!;
                Assert.Equal(bytes,File.ReadAllBytes(Path.Combine(dir,file)));
            }
            else
            {
                await Assert.ThrowsAsync<CryptographicException>(Run);
                Assert.Equal("previous",File.ReadAllText(marker));
                Assert.Single(Directory.GetFiles(dir));
            }
        }
        finally {Directory.Delete(dir,true);}
    }
}
