using System.Net;
using TallySyncApp.Services;

namespace TallySyncApp.Tests;

public class SessionRecoveryTests
{
    const string Login = """{"access_token":"old","refresh_token":"one","expires_in":3600,"user":{"id":"test"}}""";
    const string Fresh = """{"access_token":"new","refresh_token":"two","expires_in":3600,"user":{"id":"test"}}""";
    static HttpResponseMessage Reply(string body, HttpStatusCode status = HttpStatusCode.OK)
        => new(status) {Content = new StringContent(body)};

    sealed class Mock(Func<HttpRequestMessage,HttpResponseMessage> refresh) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage r,CancellationToken ct)
            => Task.FromResult(r.RequestUri!.Query.Contains("grant_type=password") ? Reply(Login) : refresh(r));
    }

    static async Task<AuthService> LoginAsync(Func<HttpRequestMessage,HttpResponseMessage> refresh)
    {
        var auth=new AuthService("https://test.invalid","test",new HttpClient(new Mock(refresh)),_=>{},()=>throw new Exception());
        Assert.True((await auth.SignInAsync("test@example.test","synthetic")).Success);
        return auth;
    }

    [Fact]
    public async Task ExpiredAfterSleepRefreshesBeforeLicence()
    {
        var auth=await LoginAsync(_=>Reply(Fresh));
        auth.CurrentSession!.ExpiresAt=DateTime.UtcNow.AddDays(-1);
        using var response=await LicenseRequestRetry.ValidateAsync(auth,"test",(token,_)=>{
            Assert.Equal("new",token);
            return Task.FromResult(Reply("[]"));
        });
        Assert.Equal(HttpStatusCode.OK,response!.StatusCode);
        Assert.Equal("two",auth.CurrentSession.RefreshToken);
    }

    [Fact]
    public async Task LateConcurrent401DoesNotRedeemRotatedTokenAgain()
    {
        int calls=0;
        var auth=await LoginAsync(_=>{calls++;return Reply(Fresh);});
        var first=new TaskCompletionSource<HttpResponseMessage>(TaskCreationOptions.RunContinuationsAsynchronously);
        var slow=LicenseRequestRetry.ValidateAsync(auth,"test",(token,_)=>token=="old"?first.Task:Task.FromResult(Reply("[]")));
        using var fast=await LicenseRequestRetry.ValidateAsync(auth,"test",(token,_)=>Task.FromResult(
            token=="old"?Reply("",HttpStatusCode.Unauthorized):Reply("[]")));
        first.SetResult(Reply("",HttpStatusCode.Unauthorized));
        using var retried=await slow;
        Assert.True(fast!.IsSuccessStatusCode && retried!.IsSuccessStatusCode);
        Assert.Equal(1,calls);
    }

    [Theory]
    [InlineData(400)]
    [InlineData(401)]
    [InlineData(503)]
    public async Task TemporaryErrorKeepsLogin(int status)
    {
        int calls=0;
        var auth=await LoginAsync(_=>++calls==1?Reply("{}",(HttpStatusCode)status):Reply(Fresh));
        Assert.Equal("new",await auth.RefreshTokenIfNeededAsync(true));
        Assert.Equal(2,calls);
    }

    [Fact]
    public async Task RejectedRefreshRequiresLoginWithoutSendingLicence()
    {
        var auth=await LoginAsync(_=>Reply("""{"error_code":"refresh_token_not_found"}""",HttpStatusCode.BadRequest));
        auth.CurrentSession!.ExpiresAt=DateTime.UtcNow;
        Assert.Null(await LicenseRequestRetry.ValidateAsync(auth,"test",(_,_)=>throw new Exception()));
        Assert.Null(auth.CurrentSession);
    }

    [Fact]
    public async Task WrongOwnerAndLogoutCannotUsePreviousResult()
    {
        var auth=await LoginAsync(_=>Reply(Fresh));
        Assert.Null(await LicenseRequestRetry.ValidateAsync(auth,"other",(_,_)=>throw new Exception()));
        Assert.Null(await LicenseRequestRetry.ValidateAsync(auth,"test",(_,_)=>{
            auth.SignOut();
            return Task.FromResult(Reply("[]"));
        }));
    }

    [Fact]
    public async Task Repeated401StopsAfterOneRefresh()
    {
        var auth=await LoginAsync(_=>Reply(Fresh));
        int calls=0;
        using var response=await LicenseRequestRetry.ValidateAsync(auth,"test",(_,_)=>{
            calls++;
            return Task.FromResult(Reply("",HttpStatusCode.Unauthorized));
        });
        Assert.Equal(HttpStatusCode.Unauthorized,response!.StatusCode);
        Assert.Equal(2,calls);
    }

    [Fact]
    public async Task RetryFailedSaveBeforeRestartDoesNotRotateAgain()
    {
        var store = new SessionStore("memory");
        var calls = 0;
        AuthService Start() => new AuthService("https://test.invalid","test",
            new HttpClient(new Mock(_=>{calls++; return Reply(Fresh);})),_=>{},()=>throw new Exception(),store);
        var auth=Start();
        Assert.True((await auth.SignInAsync("test@example.test","synthetic")).Success);
        store.FailWrite=true;
        Assert.Equal("new",await auth.RefreshTokenIfNeededAsync(true));
        store.FailWrite=false;
        Assert.Equal("new",await auth.RefreshTokenIfNeededAsync());
        var restarted=Start();
        Assert.Equal("two",restarted.CurrentSession!.RefreshToken);
        Assert.Equal("new",await restarted.RefreshTokenIfNeededAsync());
        Assert.Equal(1,calls);
        restarted.SignOut();
        Assert.Null(Start().CurrentSession);
    }
}
