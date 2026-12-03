using TallySyncApp.Services;

namespace TallySyncApp.Tests;

public class TallyDateParserTests
{
    [Fact]
    public void ParseOrNullParsesTallyIsoAndNamedMonthFormats()
    {
        Assert.Equal(new DateTime(2026, 4, 30), TallyDateParser.ParseOrNull("20260430"));
        Assert.Equal(new DateTime(2026, 4, 30), TallyDateParser.ParseOrNull(" 2026-04-30 "));
        Assert.Equal(new DateTime(2026, 4, 30), TallyDateParser.ParseOrNull("30-Apr-2026"));
    }

    [Fact]
    public void ParseOrNullPrioritizesIndianDayMonthOrderOverUsMonthDay()
    {
        Assert.Equal(new DateTime(2026, 1, 4), TallyDateParser.ParseOrNull("04/01/2026"));
        Assert.Equal(new DateTime(2026, 1, 4), TallyDateParser.ParseOrNull("4-1-2026"));
        Assert.Equal(new DateTime(2026, 1, 4), TallyDateParser.ParseOrNull("04/01/26"));
        Assert.Equal(new DateTime(2026, 4, 30), TallyDateParser.ParseOrNull("30-Apr-2026"));
    }

    [Fact]
    public void ResolveVoucherDateFallsBackAcrossDateFieldsAndReturnsNullWhenAllInvalid()
    {
        Assert.Equal(new DateTime(2026, 1, 4), TallyDateParser.ResolveVoucherDate("", "04/01/2026", "20260430"));
        Assert.Equal(new DateTime(2026, 4, 30), TallyDateParser.ResolveVoucherDate(null, "bad-date", "20260430"));
        Assert.Null(TallyDateParser.ResolveVoucherDate(null, "", "not-a-date"));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("not-a-date")]
    [InlineData("99999999")]
    [InlineData("20261345")]
    public void ParseOrNullAndMinValueNeverFallbackToToday(string? raw)
    {
        var nullable = TallyDateParser.ParseOrNull(raw);
        var orMin = TallyDateParser.ParseOrMinValue(raw);

        Assert.Null(nullable);
        Assert.Equal(DateTime.MinValue, orMin);
        Assert.NotEqual(DateTime.Today, orMin);
    }
}
