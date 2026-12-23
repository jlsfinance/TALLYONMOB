using TallySyncApp.Models;
using TallySyncApp.Services;

namespace TallySyncApp.Tests;

public class WhatsAppVoucherReportTests
{
    [Fact]
    public async Task TwentyMixedVouchers_OnlyUnsentGoToOwner()
    {
        var report = new WhatsAppVoucherReport();
        var types = new[] { "Sales", "Receipt", "Payment", "Credit Note" };
        var copied = new List<int>();
        var attempted = new List<int>();
        for (int i = 1; i <= 20; i++)
        {
            var v = new Voucher { PartyName = $"Shop {i % 7}", VoucherType = types[(i-1)%4], VoucherNumber = i.ToString() };
            Assert.True(report.Begin($"A|{i}", "919876543210"));
            Assert.False(report.Begin($"A|{i}", "919876543210"));
            var sent = await report.RouteAsync(i <= 10 ? "A" : "B", v, true,
                () => Task.FromResult<string?>(i is 3 or 10 or 19 ? null : "9876543211"),
                phone => { attempted.Add(i); return Task.FromResult(i is not (6 or 14)); },
                reason => { copied.Add(i); return Task.FromResult(true); });
            Assert.Equal(!copied.Contains(i), sent);
        }
        Assert.Equal(new[] {3,6,10,14,19}, copied);
        Assert.Equal(17, attempted.Count);
        Assert.Equal(15, report.Sent);
        Assert.Equal(5, report.Failed);
        var message = Assert.Single(report.Messages());
        Assert.Contains("✅ Shop 2 · Receipt #2", message);
        Assert.Contains("❌ Shop 3 · Payment #3 · नंबर नहीं मिला", message);
        Assert.Contains("✅ Shop 4 · Credit Note #4", message);
        Assert.Contains("❌ Shop 6 · Receipt #6 · मैसेज नहीं भेजा गया", message);
        Assert.Contains("*B*", message);
    }

    [Theory]
    [InlineData(null, true)]
    [InlineData("919876543210", true)]
    [InlineData("9876543211", false)]
    public async Task NoPartySendWhenContactOrPdfUnavailable(string? phone, bool pdf)
    {
        var report = new WhatsAppVoucherReport();
        Assert.Empty(report.Messages());
        report.Begin("A|1", "919876543210");
        int calls = 0;
        Assert.False(await report.RouteAsync("Co", new Voucher {PartyName="ABC"}, pdf,
            () => Task.FromResult(phone), p => { calls++; return Task.FromResult(true); },
            reason => Task.FromResult(false)));
        Assert.Equal(0, calls);
        Assert.Equal(1, report.CopyFailures);
        Assert.Contains("❌ ABC", Assert.Single(report.Messages()));
    }
}
