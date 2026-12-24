using System.Net;
using System.Text;
using TallySyncApp.Services;

namespace TallySyncApp.Tests;

// Synthetic test — nakli server jawab, asal number/OTP kabhi nahi.
public class WhatsAppOtpLoginTests
{
    private sealed class FakeHandler : HttpMessageHandler
    {
        private readonly Queue<(HttpStatusCode Code, string Body)> _replies;
        public List<string> Urls { get; } = new();
        public List<string> Bodies { get; } = new();
        public FakeHandler(params (HttpStatusCode, string)[] replies) => _replies = new(replies);
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Urls.Add(request.RequestUri!.ToString());
            Bodies.Add(request.Content == null ? "" : await request.Content.ReadAsStringAsync(ct));
            var (code, body) = _replies.Dequeue();
            return new HttpResponseMessage(code) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        }
    }

    private static WhatsAppOtpLogin Client(FakeHandler h) =>
        new(new HttpClient(h), "https://synthetic.supabase.co", "anon-test", "https://synthetic.example");

    [Theory]
    [InlineData("9876543210", "9876543210")]
    [InlineData("+91 98765 43210", "9876543210")]
    [InlineData("919876543210", "9876543210")]
    [InlineData("1234567890", null)]
    [InlineData("98765", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void Normalize(string? input, string? expected) =>
        Assert.Equal(expected, WhatsAppOtpLogin.NormalizeIndianMobile(input));

    [Fact]
    public async Task SendOtp_PostsActionSend()
    {
        var h = new FakeHandler((HttpStatusCode.OK, """{"ok":true,"sent":true}"""));
        var (ok, error) = await Client(h).SendOtpAsync("+91 98765 43210");
        Assert.True(ok); Assert.Null(error);
        Assert.Equal("https://synthetic.example/api/whatsapp-otp", h.Urls[0]);
        Assert.Contains("\"action\":\"send\"", h.Bodies[0]);
        Assert.Contains("\"phone\":\"9876543210\"", h.Bodies[0]);
    }

    [Fact]
    public async Task SendOtp_ServerError_SaafMessage()
    {
        var h = new FakeHandler((HttpStatusCode.BadRequest, """{"ok":false,"error":"Thodi der baad koshish karein"}"""));
        var (ok, error) = await Client(h).SendOtpAsync("9876543210");
        Assert.False(ok); Assert.Equal("Thodi der baad koshish karein", error);
    }

    [Fact]
    public async Task Verify_GalatOtp_SessionNahi()
    {
        var h = new FakeHandler((HttpStatusCode.BadRequest, """{"ok":false,"error":"OTP sahi nahi hai"}"""));
        var (ok, error, session, _) = await Client(h).VerifyOtpAsync("9876543210", "000000");
        Assert.False(ok); Assert.Null(session); Assert.Equal("OTP sahi nahi hai", error);
        Assert.Single(h.Urls);
    }

    [Fact]
    public async Task Verify_SahiOtp_TokenHashSeSession()
    {
        var h = new FakeHandler(
            (HttpStatusCode.OK, """{"ok":true,"token_hash":"synthetic-hash","is_new":true}"""),
            (HttpStatusCode.OK, """{"access_token":"synthetic-access","refresh_token":"synthetic-refresh","expires_in":3600,"user":{"id":"synthetic-user","email":"x@example.invalid"}}"""));
        var (ok, error, session, isNew) = await Client(h).VerifyOtpAsync("9876543210", "123456");
        Assert.True(ok); Assert.Null(error); Assert.True(isNew);
        Assert.Equal("synthetic-user", session!.User!.Id);
        Assert.Equal("https://synthetic.supabase.co/auth/v1/verify", h.Urls[1]);
        Assert.Contains("\"type\":\"magiclink\"", h.Bodies[1]);
        Assert.Contains("synthetic-hash", h.Bodies[1]);
    }

    [Fact]
    public async Task Verify_AdhuraOtp_ServerTakNahiJata()
    {
        var h = new FakeHandler();
        var (ok, _, session, _) = await Client(h).VerifyOtpAsync("9876543210", "123");
        Assert.False(ok); Assert.Null(session); Assert.Empty(h.Urls);
    }
}
