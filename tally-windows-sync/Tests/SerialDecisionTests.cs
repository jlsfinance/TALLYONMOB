using TallySyncApp.Services;
namespace TallySyncApp.Tests;
public class SerialDecisionTests
{
    [Theory]
    [InlineData("[]")]
    [InlineData("null")]
    [InlineData("bad")]
    [InlineData("[{},{}]")]
    [InlineData("[{claim_result:'owned'}]")]
    [InlineData("[{claim_result:'owned',bound_user:'11111111-1111-1111-1111-111111111111'}]")]
    public void RejectInvalid(string body) => Assert.Equal("error",SerialDecision.Read(body,Guid.NewGuid().ToString()).Result);
    [Fact]
    public void CheckOwner()
    {
        var id=Guid.NewGuid().ToString();
        Assert.Equal("owned",SerialDecision.Read("[{claim_result:'owned',bound_user:'"+id+"'}]",id).Result);
        Assert.Equal("in_use",SerialDecision.Read("[{claim_result:'in_use'}]",id).Result);
    }

    [Fact]
    public async Task EveryRunReadsTallyAndRechecksOwnership()
    {
        string account = Guid.NewGuid().ToString();
        var reads = 0;
        var calls = 0;
        var serial = "123456789";
        Task<(string Decision,string Suffix)> Run() => SerialDecision.VerifyRunAsync(
            () => account, () => { reads++; return Task.FromResult(serial); },
            sn => {
                Assert.Equal(serial,sn);
                calls++;
                return Task.FromResult<(string,string?)>(calls switch
                {
                    1 => ("owned",account),
                    2 => ("in_use",null),
                    3 => ("owned",Guid.NewGuid().ToString()),
                    _ => ("error",null)
                });
            });
        Assert.Equal(("owned","6789"),await Run());
        Assert.Equal("in_use",(await Run()).Decision);
        serial = "987654321";
        Assert.Equal("error",(await Run()).Decision);
        Assert.Equal("error",(await Run()).Decision);
        serial = "";
        Assert.Equal("no_serial",(await Run()).Decision);
        Assert.Equal(5,reads);
        Assert.Equal(4,calls);
    }
    [Fact]
    public async Task RejectAccountChangeDuringVerification()
    {
        var id = Guid.NewGuid().ToString();
        var result = await SerialDecision.VerifyRunAsync(() => id, () => Task.FromResult("123456789"), sn => {
            var previous = id;
            id = Guid.NewGuid().ToString();
            return Task.FromResult<(string,string?)>(("owned",previous));
        });
        Assert.Equal("no_session",result.Decision);
    }
}
