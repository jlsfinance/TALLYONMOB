using System.Xml.Linq;
using TallySyncApp.Services;
using Xunit;

namespace TallySyncApp.Tests;

public class VoucherAlterIndexTests
{
    static XDocument Response(string rows) => XDocument.Parse($"<ENVELOPE><HEADER><STATUS>1</STATUS></HEADER><BODY><DATA><COLLECTION>{rows}</COLLECTION></DATA></BODY></ENVELOPE>");

    [Fact]
    public void SparseIdsAcrossLargeGaps()
    {
        var rows = string.Concat(new[] { 3000001, 79412, 79412 }.Select(i => $"<VOUCHER><ALTERID>{i}</ALTERID></VOUCHER>"));
        Assert.Equal(new long[] { 79412, 3000001 }, VoucherAlterIndex.Read(Response(rows)));
    }

    [Fact]
    public void EmptyAndFailureAreDistinct()
    {
        Assert.Empty(VoucherAlterIndex.Read(Response("")));
        Assert.Throws<IOException>(() => VoucherAlterIndex.Read(null));
        Assert.Throws<IOException>(() => VoucherAlterIndex.Read(Response("<VOUCHER/>")));
        Assert.Throws<IOException>(() => VoucherAlterIndex.Read(Response("<LINEERROR>error</LINEERROR>")));
        Assert.Throws<IOException>(() => VoucherAlterIndex.Read(XDocument.Parse("<RESPONSE/>")));
        Assert.Throws<OperationCanceledException>(() => VoucherAlterIndex.Read(null, new CancellationToken(true)));
    }
}
