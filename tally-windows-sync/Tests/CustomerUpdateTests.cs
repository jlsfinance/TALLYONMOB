using System.Net;
using TallySyncApp.Services;

public class CustomerUpdateTests
{
    private const string V = "3.2.72";
    private const string Url = "https://github.com/jlsfinance/TALLYONMOB/releases/download/v3.2.72/SyncoraConnector-Setup-3.2.72.exe";
    private sealed class LocalFeed(byte[] data,string hash) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken ct)
        {
            HttpContent content = request.RequestUri!.AbsoluteUri switch
            {
                GitHubAutoUpdater.SyncoraFeed => new StringContent(Newtonsoft.Json.JsonConvert.SerializeObject(new {version=V,downloadUrl=Url})),
                Url+".sha256" => new StringContent(hash+"\r\n"),
                Url => new ByteArrayContent(data),
                _ => throw new InvalidOperationException("Unexpected network request")
            };
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK){Content=content});
        }
    }

    [Theory]
    [InlineData("3.2.67")]
    [InlineData("3.2.69")]
    public async Task ResolveAndStageWithoutLaunching(string installed)
    {
        var file=Environment.GetEnvironmentVariable("SYNCORA_QA_SETUP_FILE");
        var bytes=string.IsNullOrEmpty(file)? "test package"u8.ToArray():File.ReadAllBytes(file);
        var hash=Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes));
        if(!string.IsNullOrEmpty(file)) Assert.Equal(Environment.GetEnvironmentVariable("SYNCORA_QA_SHA256"),hash);
        using var client=new HttpClient(new LocalFeed(bytes,hash));
        var release=await GitHubAutoUpdater.ResolveReleaseAsync(client,installed,default);
        Assert.Equal(V,release!.Version);
        Assert.Equal(Url,release.DownloadUrl);
        Assert.False(string.IsNullOrEmpty(release.ExpectedSha256));
        using var response=await GitHubAutoUpdater.GetInstallerAsync(client,release,default);
        response.EnsureSuccessStatusCode();
        var dir=Directory.CreateTempSubdirectory();
        try
        {
            var target=Path.Combine(dir.FullName,release.AssetName);
            await using(var stream=File.Create(target)) await response.Content.CopyToAsync(stream);
            Assert.True(GitHubAutoUpdater.VerifyFileSha256(target,release.ExpectedSha256));
            var info=GitHubAutoUpdater.CreateInstallerStartInfo(target,false);
            Assert.Contains("/VERYSILENT",info.ArgumentList);
            Assert.Contains("/SYNCORARESTART=0",info.ArgumentList);
            await File.AppendAllTextAsync(target,"changed");
            Assert.False(GitHubAutoUpdater.VerifyFileSha256(target,release.ExpectedSha256));
        }
        finally { dir.Delete(true); }
    }
}
