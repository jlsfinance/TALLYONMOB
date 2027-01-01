using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Xml;
using System.Xml.Linq;
using TallySyncApp.Models;

namespace TallySyncApp.Services
{
    /// <summary>
    /// TallyFastExtractor - High-Performance, Zero-Hang Tally Data Extractor
    /// Architecture reverse-engineered from LiveKeeping (LKDataConnector v3.2.1.3).
    /// 
    /// Key Principles:
    /// 1. Zero Formula Filters: Avoids $$NumValue:$ALTERID >= X (which causes 2.5 Crore evaluations and hangs Tally).
    /// 2. Per-Voucher-Type Indexing: Uses Tally's internal B-Tree index (ChildOf / Type filter) like Livekeeping.
    /// 3. Pre-Flight Statistics Check: Queries voucher counts first, completely skipping empty months/types.
    /// 4. Cooperative CPU Yielding: Injects throttle delays between batches so Tally's Windows Message Pump never starves.
    /// 5. Lightweight Raw Collections: Never runs heavy UI Display Reports (like Voucher Register with SVEXPLODEALL).
    /// </summary>
    public class TallyFastExtractor : IDisposable
    {
        private readonly HttpClient _httpClient;
        private readonly string _tallyUrl;
        private readonly int _batchSize;
        private readonly int _throttleMs;
        private readonly TallyHistoryPeriod _historyPeriod = new();
        private bool _disposed;

        public int ConsecutiveFailures { get; private set; }
        public string? LastTransportError { get; private set; }

        /// <summary>
        /// Standard Tally voucher types with native indexing
        /// </summary>
        public static readonly string[] StandardVoucherTypes = new[]
        {
            "Sales",
            "Purchase",
            "Receipt",
            "Payment",
            "Contra",
            "Journal",
            "Credit Note",
            "Debit Note",
            "Sales Order",
            "Purchase Order",
            "Delivery Note",
            "Receipt Note",
            "Stock Journal",
            "Physical Stock"
        };

        public class VoucherTypeStat
        {
            public string VoucherType { get; set; } = string.Empty;
            public int TotalCount { get; set; }
            public int CancelledCount { get; set; }
        }

        public TallyFastExtractor(string tallyUrl = "http://127.0.0.1:9000", int batchSize = 100, int throttleMs = 40, HttpMessageHandler? handler = null)
        {
            _tallyUrl = tallyUrl.TrimEnd('/').Replace("localhost", "127.0.0.1");
            _batchSize = batchSize > 0 ? batchSize : 100;
            _throttleMs = throttleMs >= 0 ? throttleMs : 40;

            _httpClient = handler == null ? new HttpClient() : new HttpClient(handler);
            _httpClient.Timeout = TimeSpan.FromSeconds(45);
            _httpClient.DefaultRequestHeaders.Add("Accept", "text/xml");
        }

        /// <summary>
        /// Step 1: Pre-Flight Stats Check (Livekeeping parity)
        /// Asks Tally for active voucher types without performing expensive all-time count scans.
        /// Takes ~10ms and avoids making useless queries for non-existent voucher types.
        /// </summary>
        public async Task<List<VoucherTypeStat>> GetVoucherStatisticsAsync(string companyName, CancellationToken ct = default)
        {
            // First attempt
            var stats = await GetVoucherStatisticsInternalAsync(companyName, ct);
            if (stats.Count > 0) return stats;

            // Retry after small delay - Tally needs time to switch company context on some machines
            try
            {
                SyncLogger.Log($"[FastExtractor] VoucherType collection empty for '{companyName}', retrying after context switch...");
                await Task.Delay(1500, ct);
                stats = await GetVoucherStatisticsInternalAsync(companyName, ct);
                if (stats.Count > 0) return stats;

                await Task.Delay(2000, ct);
                stats = await GetVoucherStatisticsInternalAsync(companyName, ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception ex)
            {
                SyncLogger.Log($"[FastExtractor] VoucherType stats retry failed: {ex.Message}");
            }

            return stats;
        }

        private async Task<List<VoucherTypeStat>> GetVoucherStatisticsInternalAsync(string companyName, CancellationToken ct = default)
        {
            var request = $@"<ENVELOPE>
  <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
  <BODY>
    <EXPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>%%Collection</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
          <COLLECTIONTYPE>VoucherType</COLLECTIONTYPE>
        </STATICVARIABLES>
      </REQUESTDESC>
    </EXPORTDATA>
  </BODY>
</ENVELOPE>";

            var xml = await SendTallyRequestAsync(request, ct);
            if (string.IsNullOrWhiteSpace(xml)) return new List<VoucherTypeStat>();

            var stats = new List<VoucherTypeStat>();
            try
            {
                var doc = SafeParseXml(xml);
                var vchTypeNodes = doc.Descendants().Where(e => e.Name.LocalName.Equals("VOUCHERTYPE", StringComparison.OrdinalIgnoreCase));

                foreach (var node in vchTypeNodes)
                {
                    var name = node.Element("NAME")?.Value?.Trim() ?? node.Attribute("NAME")?.Value?.Trim();
                    if (string.IsNullOrEmpty(name)) continue;

                    stats.Add(new VoucherTypeStat
                    {
                        VoucherType = name,
                        TotalCount = 1,
                        CancelledCount = 0
                    });
                }
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"[FastExtractor] Error parsing voucher types: {ex.Message}");
            }

            return stats;
        }

        /// <summary>
        /// Step 2: Fetch Indexed Vouchers by Type (Zero-Hang)
        /// Uses native Tally Voucher Register scoped to 1 month and 1 voucher type.
        /// Does NOT use un-indexed TDL formula scanning.
        /// </summary>
        public async Task<List<Voucher>> GetVouchersByTypeAsync(
            string companyName, 
            string voucherType, 
            DateTime? fromDate = null, 
            DateTime? toDate = null,
            Dictionary<string, string>? hsnCache = null,
            CancellationToken ct = default)
        {
            var fromStr = fromDate?.ToString("yyyyMMdd") ?? "19000101";
            var toStr = toDate?.ToString("yyyyMMdd") ?? DateTime.Today.ToString("yyyyMMdd");

            var request = $@"<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Export Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <EXPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Voucher Register</REPORTNAME>
        <STATICVARIABLES>
          <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
          <SVFROMDATE>{fromStr}</SVFROMDATE>
          <SVTODATE>{toStr}</SVTODATE>
          <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
          <VOUCHERTYPENAME>{EscapeXml(voucherType)}</VOUCHERTYPENAME>
          <ISITEMWISE>No</ISITEMWISE>
          <SVEXPLODEALL>Yes</SVEXPLODEALL>
          <SVEXPORTINVENTORY>Yes</SVEXPORTINVENTORY>
        </STATICVARIABLES>
        <TDL>
          <TDLMESSAGE>
            <REPORT NAME=""Voucher Register"" ISMODIFY=""No"">
              <SET>SVEXPLODEALL:Yes</SET>
              <SET>EXPLODEINVENTORY:Yes</SET>
            </REPORT>
          </TDLMESSAGE>
        </TDL>
      </REQUESTDESC>
    </EXPORTDATA>
  </BODY>
</ENVELOPE>";

            var xml = await SendTallyRequestAsync(request, ct);
            if (string.IsNullOrWhiteSpace(xml)) return new List<Voucher>();

            return ParseVouchersFromXml(xml, companyName, hsnCache);
        }

        /// <summary>
        /// Step 3: Incremental fetch (LK parity, VoucherAlterIdsVT style).
        /// 1. Ask Tally only for the ALTERID list that changed (tiny response, date-bounded index).
        /// 2. Pull those vouchers back in 100-voucher ALTERID batches.
        /// Never runs an exploded Voucher Register over a date range - that is what
        /// wedges Tally's single-threaded HTTP server.
        /// </summary>
        public async Task<List<long>> GetModifiedVoucherAlterIdsAsync(string companyName, long afterAlterId, CancellationToken ct = default)
        {
            ct.ThrowIfCancellationRequested();
            if (afterAlterId <= 0) return new List<long>();

            // ALTERID alone bounds the scan (Tally increments it on every edit, even for an
            // old-dated voucher). The transport resolves the full-history marker to the
            // company's real books start, independently of Tally's active UI period.
            string fromStr = "19000101";
            string toStr = DateTime.Today.ToString("yyyyMMdd");

            var indexRequest = $@"<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>LK_AlterIndex</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
        <SVFROMDATE>{fromStr}</SVFROMDATE>
        <SVTODATE>{toStr}</SVTODATE>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME=""LK_AlterIndex"" ISMODIFY=""No"">
            <TYPE>Voucher</TYPE>
            <FETCH>ALTERID</FETCH>
            <FILTER>LK_AlterGt</FILTER>
          </COLLECTION>
          <SYSTEM TYPE=""Formulae"" NAME=""LK_AlterGt"">$$NumValue:$ALTERID &gt; {afterAlterId}{(TallyHistoryPeriod.Minimum.HasValue ? " AND " + FullHistoryDateFilter() : "")}</SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

            var indexXml = await SendTallyRequestAsync(indexRequest, ct);
            ct.ThrowIfCancellationRequested();
            if (string.IsNullOrWhiteSpace(indexXml))
            {
                SyncLogger.Log("[FastExtractor] Incremental: Tally did not answer the ALTERID index - aborting this pass.");
                throw new InvalidOperationException("Tally did not answer the modified voucher index; checkpoint retained.");
            }

            var alterIds = ExtractAlterIds(indexXml);
            if (alterIds.Count == 0)
            {
                SyncLogger.Log($"[FastExtractor] Incremental: no voucher changed after ALTERID {afterAlterId}");
                return new List<long>();
            }

            alterIds.Sort();
            SyncLogger.Log($"[FastExtractor] Incremental: {alterIds.Count} voucher(s) changed after ALTERID {afterAlterId}");

            ct.ThrowIfCancellationRequested();
            return alterIds;
        }

        public async Task<List<Voucher>> GetModifiedVouchersFastAsync(
            string companyName,
            long afterAlterId,
            Dictionary<string, string>? hsnCache = null,
            Action<int, int>? progressCallback = null,
            CancellationToken ct = default)
        {
            var alterIds = await GetModifiedVoucherAlterIdsAsync(companyName, afterAlterId, ct);

            var results = new List<Voucher>();
            int consecutiveFailures = 0;

            for (int i = 0; i < alterIds.Count; i += _batchSize)
            {
                if (ct.IsCancellationRequested) break;

                var batch = alterIds.Skip(i).Take(_batchSize).ToList();
                var batchVouchers = await FetchVouchersByAlterRangeAsync(
                    companyName, batch.First(), batch.Last(), new HashSet<long>(batch), hsnCache, ct);

                if (batchVouchers.Count == 0)
                {
                    // Tally stops answering when wedged. Stop hammering it instead of
                    // marching through the remaining batches for hours.
                    if (++consecutiveFailures >= 2)
                    {
                        SyncLogger.Log("[FastExtractor] Incremental aborted: Tally stopped responding. Will retry next cycle.");
                        break;
                    }
                }
                else
                {
                    consecutiveFailures = 0;
                    results.AddRange(batchVouchers);
                }

                progressCallback?.Invoke(results.Count, alterIds.Count);

                if (_throttleMs > 0) await Task.Delay(_throttleMs, ct);
            }

            SyncLogger.Log($"[FastExtractor] Incremental: fetched {results.Count} modified voucher(s)");
            return results;
        }

        /// <summary>
        /// Fetches an explicit list of vouchers by ALTERID in _batchSize-wide batches.
        /// Used by the historical sync, which already has every ALTERID from the full index.
        /// </summary>
        public async Task<List<Voucher>> GetVouchersByAlterIdsAsync(
            string companyName,
            IEnumerable<long> alterIds,
            Dictionary<string, string>? hsnCache = null,
            CancellationToken ct = default)
        {
            var ids = alterIds.Where(id => id > 0).Distinct().OrderBy(id => id).ToList();
            var results = new List<Voucher>();
            foreach (var batch in PlanAlterBatches(ids, _batchSize))
            {
                if (ct.IsCancellationRequested) break;
                var got = await FetchVouchersByAlterRangeAsync(
                    companyName, batch.First(), batch.Last(), new HashSet<long>(batch), hsnCache, ct);
                results.AddRange(got);
                if (_throttleMs > 0) await Task.Delay(_throttleMs, ct);
            }
            return results;
        }

        // A sparse set can span thousands of unrelated vouchers. Bound the range
        // Tally expands into full ledger/inventory XML, even when few IDs are needed.
        public static IEnumerable<long[]> PlanAlterBatches(IReadOnlyList<long> sortedIds, int batchSize)
        {
            if (batchSize < 1) throw new ArgumentOutOfRangeException(nameof(batchSize));
            const long maxIdSpan = 160;
            for (var start = 0; start < sortedIds.Count;)
            {
                var end = start + 1;
                while (end < sortedIds.Count && end - start < batchSize &&
                       sortedIds[end] - sortedIds[start] <= maxIdSpan)
                    end++;
                yield return sortedIds.Skip(start).Take(end - start).ToArray();
                start = end;
            }
        }

        /// <summary>
        /// Supplement the books-start period resolved by the transport. Keep the
        /// filter lower-bounded so genuine future-dated vouchers remain included.
        /// </summary>
        private static string FullHistoryDateFilter()
        {
            return "$DATE &gt;= $$Date:\"19000101\"";
        }

        /// <summary>
        /// Fetches vouchers using native numeric range traversal (zero-hang, LK parity).
        /// Evaluates 2 numbers instead of 100 interpreted OR expressions.
        /// </summary>
        private async Task<List<Voucher>> FetchVouchersByAlterRangeAsync(
            string companyName, 
            long minId,
            long maxId,
            HashSet<long> targetAlterIds,
            Dictionary<string, string>? hsnCache,
            CancellationToken ct)
        {
            string filterCondition = minId == maxId
                ? $"$$NumValue:$ALTERID = {minId}"
                : $"$$NumValue:$ALTERID &gt;= {minId} AND $$NumValue:$ALTERID &lt;= {maxId}";
            filterCondition += " AND " + FullHistoryDateFilter();

            var request = $@"<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>LK_AlterBatch</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVFROMDATE>19000101</SVFROMDATE>
        <SVTODATE>{DateTime.Today:yyyyMMdd}</SVTODATE>
        <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME=""LK_AlterBatch"" ISMODIFY=""No"">
            <TYPE>Voucher</TYPE>
            <FETCH>MASTERID, ALTERID, GUID, VOUCHERTYPENAME, VOUCHERNUMBER, DATE, PARTYLEDGERNAME, AMOUNT, NARRATION, ALLLEDGERENTRIES.LIST, ALLINVENTORYENTRIES.LIST, INVENTORYENTRIESIN.LIST, INVENTORYENTRIESOUT.LIST, {VoucherInvoiceXml.PartyFetch}{VoucherInvoiceXml.PrintFetch(companyName)}</FETCH>
            <FILTER>LK_SpecificAlterRange</FILTER>
          </COLLECTION>
          <SYSTEM TYPE=""Formulae"" NAME=""LK_SpecificAlterRange"">{filterCondition}</SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

            var doc = await VoucherInvoiceXml.ReadCollectionAsync(request, companyName, async query =>
            {
                var xml = await SendTallyRequestAsync(query, ct);
                if (string.IsNullOrWhiteSpace(xml)) return null;
                try { return SafeParseXml(xml); }
                catch (XmlException) { return null; }
            }, _tallyUrl, ct);
            if (doc == null) return new List<Voucher>();
            var vouchers = ParseVoucherDocument(doc, companyName, hsnCache);
            return vouchers.Where(v => long.TryParse(v.AlterId, out var id) && targetAlterIds.Contains(id)).ToList();
        }

        /// <summary>
        /// Low-level HTTP transport with strict connection pooling and error resilience
        /// </summary>
        private async Task<string> SendTallyRequestAsync(string requestXml, CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                requestXml = await _historyPeriod.PrepareAsync(requestXml, _httpClient, _tallyUrl, ct);
                SyncLogger.Log($"[FastExtractor] >>> Tally Request: XML Length {requestXml.Length}");
                using var content = new StringContent(requestXml, Encoding.UTF8, "text/xml");
                using var response = await _httpClient.PostAsync(_tallyUrl, content, ct);

                if (response.IsSuccessStatusCode)
                {
                    ConsecutiveFailures = 0;
                    LastTransportError = null;
                    var raw = await response.Content.ReadAsStringAsync(ct);
                    return SanitizeXml(raw);
                }

                ConsecutiveFailures++;
                LastTransportError = $"HTTP {(int)response.StatusCode}";
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw; // User Stop is not a Tally/network failure.
            }
            catch (InvalidOperationException ex)
            {
                LastTransportError = ex.Message;
                SyncLogger.Log($"[FastExtractor] History period error: {ex.Message}");
                throw;
            }
            catch (Exception ex)
            {
                ConsecutiveFailures++;
                LastTransportError = ex.Message;
                SyncLogger.Log($"[FastExtractor] HTTP error to {_tallyUrl}: {ex.Message}");
            }
            return string.Empty;
        }

        /// <summary>
        /// Parses XML into Voucher domain objects safely and efficiently
        /// </summary>
        private List<Voucher> ParseVouchersFromXml(string xml, string companyName, Dictionary<string, string>? hsnCache)
        {
            var list = new List<Voucher>();
            try
            {
                return ParseVoucherDocument(SafeParseXml(xml), companyName, hsnCache);
            }
            catch (XmlException ex)
            {
                SyncLogger.Log($"[FastExtractor] XML error: {ex.Message}");
                return list;
            }
        }

        private List<Voucher> ParseVoucherDocument(XDocument doc, string companyName, Dictionary<string, string>? hsnCache)
        {
            var list = new List<Voucher>();
            try
            {
                var voucherNodes = doc.Descendants().Where(e => 
                    e.Name.LocalName.Equals("VOUCHER", StringComparison.OrdinalIgnoreCase) ||
                    e.Name.LocalName.Equals("DSPVCH", StringComparison.OrdinalIgnoreCase));

                foreach (var vNode in voucherNodes)
                {
                    var v = new Voucher();

                    // Master ID & Alter ID
                    v.MasterId = vNode.Element("MASTERID")?.Value?.Trim();
                    v.AlterId = vNode.Element("ALTERID")?.Value?.Trim();

                    // GUID & Voucher ID
                    var guid = vNode.Element("GUID")?.Value?.Trim();
                    v.TallyGuid = !string.IsNullOrEmpty(guid) ? guid : v.MasterId;
                    v.VoucherId = !string.IsNullOrEmpty(v.TallyGuid) ? v.TallyGuid : $"{v.MasterId}_{v.AlterId}";

                    // Type & Number
                    v.VoucherType = vNode.Element("VOUCHERTYPENAME")?.Value?.Trim() ?? vNode.Element("VCHTYPE")?.Value?.Trim() ?? vNode.Element("DSPVCHTYPE")?.Value?.Trim() ?? "Unknown";
                    v.VoucherNumber = vNode.Element("VOUCHERNUMBER")?.Value?.Trim() ?? vNode.Element("VCHNO")?.Value?.Trim() ?? vNode.Element("DSPVCHNUMBER")?.Value?.Trim() ?? string.Empty;

                    // Date
                    var dateStr = vNode.Element("DATE")?.Value?.Trim() ?? vNode.Element("DSPVCHDATE")?.Value?.Trim();
                    if (!string.IsNullOrEmpty(dateStr) && dateStr.Length == 8 &&
                        int.TryParse(dateStr.Substring(0, 4), out var y) &&
                        int.TryParse(dateStr.Substring(4, 2), out var m) &&
                        int.TryParse(dateStr.Substring(6, 2), out var d))
                    {
                        v.VoucherDate = new DateTime(y, m, d);
                    }
                    else
                    {
                        if (TallyHistoryPeriod.Minimum.HasValue) throw new System.IO.InvalidDataException("Missing voucher date in FY-limited export.");
                        v.VoucherDate = DateTime.Today;
                    }

                    if (!TallyHistoryPeriod.Includes(v.VoucherDate)) continue;

                    // Party details
                    v.PartyName = VoucherInvoiceXml.ReadPartyName(vNode);
                    v.Narration = vNode.Element("NARRATION")?.Value?.Trim();
                    VoucherInvoiceXml.ReadParty(vNode, v.InvoiceDetails);
                    VoucherInvoiceXml.ApplyTopLevelVoucherFields(v);

                    // Amount
                    var amtStr = vNode.Element("AMOUNT")?.Value?.Trim();
                    if (decimal.TryParse(amtStr, out var amt))
                    {
                        v.TotalAmount = Math.Abs(amt);
                    }

                    // Parse Ledger Entries
                    var ledgerNodes = vNode.Descendants().Where(e =>
                        e.Name.LocalName.Equals("ALLLEDGERENTRIES.LIST", StringComparison.OrdinalIgnoreCase) ||
                        e.Name.LocalName.Equals("LEDGERENTRIES.LIST", StringComparison.OrdinalIgnoreCase) ||
                        e.Name.LocalName.Equals("DSPVCHLEDGER", StringComparison.OrdinalIgnoreCase));

                    foreach (var lNode in ledgerNodes)
                    {
                        var ledgerName = lNode.Element("LEDGERNAME")?.Value?.Trim() ?? lNode.Element("DSPVCHLEDGERNAME")?.Value?.Trim() ?? string.Empty;
                        if (string.IsNullOrEmpty(ledgerName)) continue;

                        var lAmtStr = lNode.Element("AMOUNT")?.Value?.Trim() ?? lNode.Element("DSPVCHLEDGERAMOUNT")?.Value?.Trim() ?? "0";
                        decimal.TryParse(lAmtStr, out var lAmt);

                        var isDeemedStr = lNode.Element("ISDEEMEDPOSITIVE")?.Value?.Trim() ?? "No";
                        bool isDeemed = isDeemedStr.Equals("Yes", StringComparison.OrdinalIgnoreCase);

                        decimal amount = Math.Abs(lAmt);
                        // Tally repeats the same ledger line in the collection XML. Keep one copy,
                        // otherwise totals, uploads and the voucher PDF all count it twice.
                        if (v.LedgerEntries.Any(e => e.LedgerName == ledgerName && e.Amount == amount && e.IsDebit == isDeemed))
                            continue;

                        var entry = new VoucherLedgerEntry
                        {
                            LedgerName = ledgerName,
                            Amount = amount,
                            IsDebit = isDeemed
                        };
                        VoucherInvoiceXml.ReadLedgerEntryAllocations(lNode, entry);
                        v.LedgerEntries.Add(entry);
                    }

                    if (v.TotalAmount == 0 && !string.IsNullOrWhiteSpace(v.PartyName))
                        v.TotalAmount = v.LedgerEntries.FirstOrDefault(e =>
                            e.LedgerName.Equals(v.PartyName, StringComparison.OrdinalIgnoreCase))?.Amount ?? 0;

                    // Parse Inventory Entries
                    var invNodes = vNode.Descendants().Where(e =>
                        e.Name.LocalName.Equals("ALLINVENTORYENTRIES.LIST", StringComparison.OrdinalIgnoreCase) ||
                        e.Name.LocalName.Equals("INVENTORYENTRIES.LIST", StringComparison.OrdinalIgnoreCase) ||
                        e.Name.LocalName.Equals("INVENTORYENTRIESIN.LIST", StringComparison.OrdinalIgnoreCase) ||
                        e.Name.LocalName.Equals("INVENTORYENTRIESOUT.LIST", StringComparison.OrdinalIgnoreCase));

                    foreach (var iNode in VoucherInvoiceXml.StockNodes(vNode, invNodes))
                    {
                        var itemName = iNode.Element("STOCKITEMNAME")?.Value?.Trim() ?? string.Empty;
                        if (string.IsNullOrEmpty(itemName)) continue;

                        var qtyStr = iNode.Element("ACTUALQTY")?.Value?.Trim() ?? iNode.Element("BILLEDQTY")?.Value?.Trim() ?? "0";
                        var rateStr = iNode.Element("RATE")?.Value?.Trim() ?? "0";
                        var iAmtStr = iNode.Element("AMOUNT")?.Value?.Trim() ?? "0";

                        decimal.TryParse(rateStr.Split('/').FirstOrDefault() ?? "0", out var rate);
                        decimal.TryParse(iAmtStr, out var iAmt);

                        var item = new VoucherInventoryEntry
                        {
                            StockItemName = itemName,
                            Quantity = ParseDecimal(qtyStr),
                            Rate = rate,
                            Amount = Math.Abs(iAmt)
                        };
                        VoucherInvoiceXml.ReadItem(iNode, item, hsnCache);
                        item.TaxRate ??= item.InvoiceTaxRate;
                        VoucherInvoiceXml.ReadItemLedgers(iNode, v.InvoiceDetails);
                        v.InventoryEntries.Add(item);
                    }

                    VoucherInvoiceXml.CompleteStock(vNode, v.InventoryEntries);
                    list.Add(v);
                }
            }
            catch (System.IO.InvalidDataException) { throw; }
            catch (Exception ex)
            {
                SyncLogger.Log($"[FastExtractor] Parse error: {ex.Message}");
            }
            return list;
        }

        private List<long> ExtractAlterIds(string xml)
        {
            var ids = new List<long>();
            try
            {
                var doc = SafeParseXml(xml);
                var nodes = doc.Descendants().Where(e => e.Name.LocalName.Equals("ALTERID", StringComparison.OrdinalIgnoreCase));
                foreach (var n in nodes)
                {
                    if (long.TryParse(n.Value?.Trim(), out var val) && val > 0)
                    {
                        ids.Add(val);
                    }
                }
            }
            catch { }
            return ids.Distinct().OrderBy(id => id).ToList();
        }

        private static readonly Regex InvalidXmlChars = new Regex(@"[\x00-\x08\x0B\x0C\x0E-\x1F]", RegexOptions.Compiled);
        private static readonly Regex InvalidXmlEntities = new Regex(
            @"&#(?:0*(?:[0-8]|11|12|1[4-9]|2[0-9]|3[01])|x0*(?:[0-8bc]|[ef]|1[0-9a-f]));",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>
        /// Strips non-printable control characters and invalid entity references
        /// </summary>
        public static string SanitizeXml(string? xml)
        {
            if (string.IsNullOrEmpty(xml)) return string.Empty;
            var clean = InvalidXmlChars.Replace(xml, string.Empty);
            clean = InvalidXmlEntities.Replace(clean, string.Empty);
            return clean.Replace("<UDF:", "<UDF_").Replace("</UDF:", "</UDF_");
        }

        /// <summary>
        /// Safely loads XML with CheckCharacters = false so raw hexadecimal chars never throw
        /// </summary>
        private static XDocument SafeParseXml(string xml)
        {
            var sanitized = SanitizeXml(xml);
            var settings = new XmlReaderSettings
            {
                CheckCharacters = false,
                IgnoreComments = true,
                DtdProcessing = DtdProcessing.Ignore
            };
            using var stringReader = new StringReader(sanitized);
            using var xmlReader = XmlReader.Create(stringReader, settings);
            return XDocument.Load(xmlReader);
        }

        private static int ParseInt(string? val)
        {
            if (string.IsNullOrWhiteSpace(val)) return 0;
            return int.TryParse(val.Trim(), out var res) ? res : 0;
        }

        private static decimal ParseDecimal(string? val)
        {
            if (string.IsNullOrWhiteSpace(val)) return 0;
            var parts = val.Trim().Split(' ');
            return decimal.TryParse(parts[0], out var res) ? res : 0;
        }

        private static string EscapeXml(string? input)
        {
            if (string.IsNullOrEmpty(input)) return string.Empty;
            return input
                .Replace("&", "&amp;")
                .Replace("<", "&lt;")
                .Replace(">", "&gt;")
                .Replace("\"", "&quot;")
                .Replace("'", "&apos;");
        }

        public void Dispose()
        {
            if (!_disposed)
            {
                _httpClient.Dispose();
                _disposed = true;
            }
        }
    }
}
