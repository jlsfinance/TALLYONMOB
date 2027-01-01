using System.Net;
using System.Text.Json;
using TallySyncApp.Services;

namespace TallySyncApp.Services
{
    // This test assembly must not read or write the signed-in Windows user's session.
    internal sealed class SessionStore
    {
        internal SessionStore(string path) { }
        private string? _saved;
        internal bool FailWrite { get; set; }
        internal string? Load(out bool legacy) { legacy = false; return _saved; }
        internal void Delete() => _saved = null;
        internal void Save(string data)
        {
            if (FailWrite) throw new IOException("Simulated disk error");
            _saved = data;
        }
    }
}

namespace TallySyncApp.Tests
{
    public class ConnectorLoginTests
    {
        private const string Session = """{"access_token":"test","refresh_token":"refresh","expires_in":3600,"user":{"id":"same-account","email":"linked@example.test"}}""";
        private class Mock(Func<HttpRequestMessage,string> response, HttpStatusCode status = HttpStatusCode.OK) : HttpMessageHandler
        {
            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
                => Task.FromResult(new HttpResponseMessage(status) {Content = new StringContent(response(request))});
        }

        [Fact]
        public async Task LinkedEmailAndWhatsAppUseSameUser()
        {
            string? opened = null;
            var client = new HttpClient(new Mock(r => {
                var body = JsonSerializer.Deserialize<JsonElement>(r.Content!.ReadAsStringAsync().Result);
                if (r.RequestUri!.PathAndQuery == "/auth/v1/token?grant_type=password")
                {
                    Assert.Equal("linked@example.test", body.GetProperty("email").GetString());
                    Assert.Equal(" keep spaces ", body.GetProperty("password").GetString());
                }
                else
                {
                    Assert.Equal("/auth/v1/verify",r.RequestUri.AbsolutePath);
                    Assert.Equal("magiclink",body.GetProperty("type").GetString());
                    Assert.Equal("test-hash",body.GetProperty("token_hash").GetString());
                }
                return Session;
            }));
            var auth = new AuthService("https://test.invalid","test",client,url=>opened=url,() => new HttpClient(new Mock(r => {
                Assert.False(r.Headers.Contains("apikey"));
                Assert.Equal("https://tallyonmob.com", r.Headers.GetValues("Origin").Single());
                var payload = JsonSerializer.Deserialize<JsonElement>(r.Content!.ReadAsStringAsync().Result);
                if (payload.GetProperty("action").GetString()=="start")
                    return """{"url":"https://wa.me/123?text=demo","handle":"test-handle"}""";
                Assert.Equal("test-handle",payload.GetProperty("handle").GetString());
                return """{"status":"verified","tokenHash":"test-hash"}""";
            })));
            Assert.True((await auth.SignInAsync(" linked@example.test ", " keep spaces ")).Success);
            var previous = auth.CurrentSession;
            Assert.True((await auth.SignInWithWhatsAppAsync(default)).Success);
            Assert.Equal("https://wa.me/123?text=demo",opened);
            Assert.NotSame(previous,auth.CurrentSession);
            Assert.Equal(previous!.UserId,auth.CurrentSession!.UserId);
        }

        [Fact]
        public async Task GoogleRequiresMatchingChallengeAndSuccessfulPkceExchange()
        {
            string? challenge = null;
            var client = new HttpClient(new Mock(r => {
                Assert.Equal("/auth/v1/token?grant_type=pkce", r.RequestUri!.PathAndQuery);
                var body = JsonSerializer.Deserialize<JsonElement>(r.Content!.ReadAsStringAsync().Result);
                Assert.Equal("fake-code", body.GetProperty("auth_code").GetString());
                var verifier = body.GetProperty("code_verifier").GetString()!;
                var digest = System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.ASCII.GetBytes(verifier));
                Assert.Equal(challenge, Convert.ToBase64String(digest).TrimEnd('=').Replace('+','-').Replace('/','_'));
                return Session;
            }));
            var auth = new AuthService("https://test.invalid","test",client,
                url => challenge = url.Split("#connector=")[1], () => throw new Exception());
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            var login = auth.SignInWithGoogleAsync(timeout.Token);
            Assert.NotNull(challenge);
            using var browser = new HttpClient(new HttpClientHandler {UseProxy=false});
            const string path = "http://localhost:54321/auth/callback?code=fake-code&challenge=";
            Assert.Equal(HttpStatusCode.BadRequest, (await browser.GetAsync(path+"wrong",timeout.Token)).StatusCode);
            Assert.Null(auth.CurrentSession);
            Assert.Contains("Signed in", await browser.GetStringAsync(path+challenge,timeout.Token));
            Assert.True((await login).Success);
            Assert.Equal("same-account", auth.CurrentSession!.UserId);
        }

        [Theory]
        [InlineData(200,"{}","incomplete")]
        [InlineData(400,"{\"error_code\":\"email_not_confirmed\"}","verify")]
        [InlineData(400,"{\"error_code\":\"invalid_credentials\"}","WhatsApp")]
        [InlineData(429,"{}","Too many")]
        public async Task FailedLoginDoesNotCreateSession(int status,string response,string hint)
        {
            var auth = new AuthService("https://test.invalid","test",new HttpClient(new Mock(_=>response,(HttpStatusCode)status)),_=>{},()=>throw new Exception());
            var result = await auth.SignInAsync("linked@example.test","test-only");
            Assert.False(result.Success);
            Assert.Null(auth.CurrentSession);
            Assert.Contains(hint,result.Error);
        }

        [Fact]
        public void UpdatedConfigPreservesTallySettings()
        {
            var dir = Directory.CreateTempSubdirectory();
            try
            {
                File.WriteAllText(Path.Combine(dir.FullName,"appsettings.json"),"""{"TallySettings":{"Port":9789},"AuthSettings":{"SupabaseAnonKey":"old"}}""");
                File.WriteAllText(Path.Combine(dir.FullName,"connector.defaults.json"),"""{"AuthSettings":{"SupabaseUrl":"https://pfqmqpboomwtxgyfqnsn.supabase.co","SupabaseAnonKey":"new"}}""");
                var result = ConnectorSettings.Load(dir.FullName);
                Assert.Equal(9789,result.TallySettings.Port);
                Assert.Equal("https://tallyonmob.com", result.AuthSettings.SupabaseUrl);
                Assert.Equal(ConnectorSettings.ClientMarker, result.AuthSettings.SupabaseAnonKey);
                Assert.NotEqual("session.json", ConnectorSettings.SessionFile);
            }
            finally { dir.Delete(true); }
        }
    }
}
