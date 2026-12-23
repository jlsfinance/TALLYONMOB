using System.Net;
using TallySyncApp.Services;

public class ReleaseFeedTests
{
    const string Url = "https://github.com/jlsfinance/TALLYONMOB/releases/download/v3.2.54/SyncoraConnector-Setup-3.2.54.exe";
    static readonly string Hash = new('a', 64);
    sealed class Stub(Func<string, HttpResponseMessage> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
            => Task.FromResult(respond(request.RequestUri!.AbsoluteUri));
    }
    static HttpResponseMessage Ok(string text) => new(HttpStatusCode.OK) { Content = new StringContent(text) };
    static string Feed => Newtonsoft.Json.JsonConvert.SerializeObject(new { version = "3.2.54", downloadUrl = Url });

    [Fact]
    public async Task NoGithubApiRequiredAndAlternateWorksOn404()
    {
        using var client = new HttpClient(new Stub(url => url switch {
            GitHubAutoUpdater.SyncoraFeed => Ok(Feed),
            Url + ".sha256" => Ok(Hash + "\r\n"),
            Url => new(HttpStatusCode.NotFound),
            "https://github.com/jlsfinance/TALLYONMOB/releases/download/v3.2.54/TallyLinkSetup.exe" => Ok("alternate"),
            _ => new(HttpStatusCode.Forbidden)
        }));
        var release = await GitHubAutoUpdater.ResolveReleaseAsync(client, "3.2.52", default);
        Assert.Equal(Hash, release!.ExpectedSha256);
        using var response = await GitHubAutoUpdater.GetInstallerAsync(client, release, default);
        Assert.Equal("alternate", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task CurrentVersionOnlyNeedsWebsite()
    {
        using var client = new HttpClient(new Stub(url => { Assert.Equal(GitHubAutoUpdater.SyncoraFeed, url); return Ok(Feed); }));
        Assert.Equal("3.2.54", (await GitHubAutoUpdater.ResolveReleaseAsync(client, "3.2.54", default))!.Version);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task InvalidChecksumNeedsGithubDigest(bool hasDigest)
    {
        using var client = new HttpClient(new Stub(url => url switch {
            GitHubAutoUpdater.SyncoraFeed => Ok(Feed),
            Url + ".sha256" => Ok("invalid"),
            GitHubAutoUpdater.LatestReleaseApiUrl => Ok(Newtonsoft.Json.JsonConvert.SerializeObject(new {
                tag_name = "v3.2.54", assets = new[] { new { name = Path.GetFileName(Url), browser_download_url = Url, digest = hasDigest ? Hash : null } }
            })),
            _ => throw new Exception(url)
        }));
        var result = GitHubAutoUpdater.ResolveReleaseAsync(client, "3.2.53", default);
        if (hasDigest) Assert.Equal(Hash, (await result)!.ExpectedSha256);
        else await Assert.ThrowsAsync<InvalidDataException>(() => result);
    }
}
