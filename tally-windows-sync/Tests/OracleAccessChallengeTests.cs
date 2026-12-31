using System.Net;
using System.Net.Http;
using TallySyncApp.Services;
using Xunit;

public class OracleAccessChallengeTests
{
    [Theory]
    [InlineData(302, "text/html", true)]
    [InlineData(403, "text/html", true)]
    [InlineData(401, "text/html", true)]
    [InlineData(401, "application/json", false)]
    [InlineData(403, "application/json", false)]
    [InlineData(503, "text/html", false)]
    [InlineData(200, "application/json", false)]
    public void DistinguishesBrowserChallengeFromApiErrors(int status, string mime, bool expected)
    {
        using var response = new HttpResponseMessage((HttpStatusCode)status);
        response.Content = new StringContent("fixture", System.Text.Encoding.UTF8, mime);
        Assert.Equal(expected, OracleAccess.IsAccessChallenge(response));
    }
}
