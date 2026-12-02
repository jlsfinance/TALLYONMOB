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
