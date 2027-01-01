using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Xml.Linq;

namespace TallySyncApp.Services;

internal static class VoucherAlterIndex
{
    internal static List<long> Read(XDocument? doc, CancellationToken token = default)
    {
        token.ThrowIfCancellationRequested();
        if (doc == null)
            throw new IOException("Tally voucher index request failed or timed out. Check Tally and retry.");
        var collection = doc.Root?.Element("BODY")?.Element("DATA")?.Element("COLLECTION");
        if (collection == null || doc.Root?.Element("HEADER")?.Element("STATUS")?.Value.Trim() != "1"
            || doc.Descendants("LINEERROR").Any())
            throw new IOException("Invalid response from Tally while reading voucher IDs.");
        var ids = new HashSet<long>();
        foreach (var voucher in collection.Elements())
        {
            token.ThrowIfCancellationRequested();
            if (voucher.Name != "VOUCHER" || !long.TryParse(voucher.Element("ALTERID")?.Value, out var id) || id <= 0)
                throw new IOException("Incomplete voucher index from Tally. Retry sync.");
            ids.Add(id);
        }
        return ids.OrderBy(id => id).ToList();
    }
}
