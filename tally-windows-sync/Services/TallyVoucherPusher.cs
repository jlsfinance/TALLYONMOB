using System.Net.Http;
using System.Text;
using System.Xml.Linq;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using TallySyncApp.Models;

namespace TallySyncApp.Services
{
    /// <summary>
    /// Two-Way Sync: Pushes pending transactions from Cloud to Tally
    /// Creates vouchers in Tally from transactions created on Phone/Web
    /// </summary>
    public class TallyVoucherPusher
    {
        private readonly TallyConnector _tallyConnector;
        private readonly ApiClient _apiClient;
        private readonly string _tallyUrl;
        private readonly HttpClient _httpClient;

        public TallyVoucherPusher(TallyConnector tallyConnector, ApiClient apiClient, string tallyUrl = "http://localhost:9000")
        {
            _tallyConnector = tallyConnector;
            _apiClient = apiClient;
            _tallyUrl = tallyUrl;
            _httpClient = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
        }

        /// <summary>Per-company masters cache: ledgers + stock item units, refreshed every 30 min.</summary>
        private sealed class CompanyContext : VoucherPushContext
        {
        }

        private readonly Dictionary<string, CompanyContext> _companyCache = new(StringComparer.OrdinalIgnoreCase);
        private static readonly TimeSpan CacheTtl = TimeSpan.FromMinutes(30);

        private async Task<CompanyContext> GetContextAsync(string companyName, bool freshMrp = false, bool freshLedgers = false)
        {
            if (!_companyCache.TryGetValue(companyName, out var ctx))
            {
                ctx = new CompanyContext();
                _companyCache[companyName] = ctx;
            }

            if (freshLedgers || (DateTime.UtcNow - ctx.LedgersAt) > CacheTtl)
            {
                try
                {
                    ctx.Ledgers = await _tallyConnector.GetLedgersAsync(companyName) ?? new List<Ledger>();
                    ctx.LedgersAt = DateTime.UtcNow;
                }
                catch (Exception ex)
                {
                    SyncLogger.Log($"⚠️ Ledger fetch failed for {companyName}: {ex.Message}");
                }
            }

            if (freshMrp || (DateTime.UtcNow - ctx.UnitsAt) > CacheTtl)
            {
                try
                {
                    var items = await _tallyConnector.GetStockItemsAsync(companyName) ?? new List<StockItem>();
                    if (freshMrp && items.Count == 0)
                        throw new InvalidOperationException("Tally returned no stock items for MRP verification.");
                    ctx.EditableMrpItems = items
                        .Where(i => !string.IsNullOrWhiteSpace(i.Name) && i.RawData?.GetValueOrDefault("allow_mrp_modification") is true)
                        .Select(i => i.Name!.Trim()).ToHashSet(StringComparer.OrdinalIgnoreCase);
                    ctx.StockUnits = items
                        .Where(i => !string.IsNullOrWhiteSpace(i.Name))
                        .GroupBy(i => i.Name!.Trim(), StringComparer.OrdinalIgnoreCase)
                        .ToDictionary(g => g.Key, g => g.First().BaseUnit?.Trim() ?? "", StringComparer.OrdinalIgnoreCase);

                    // Only items with GST details in the master — their rate (even 0 = exempt) wins
                    // over whatever the web form sent. Rates are date-wise, so the whole history
                    // is kept and resolved against the voucher date at push time.
                    var gstItems = items.Where(i => i.GstApplicable && !string.IsNullOrWhiteSpace(i.Name)).ToList();
                    ctx.StockGstSlabs = gstItems
                        .GroupBy(i => i.Name!.Trim(), StringComparer.OrdinalIgnoreCase)
                        .ToDictionary(g => g.Key, g => g.First().GstHistory, StringComparer.OrdinalIgnoreCase);
                    ctx.StockParents = items
                        .Where(i => !string.IsNullOrWhiteSpace(i.Name) && !string.IsNullOrWhiteSpace(i.StockGroup))
                        .GroupBy(i => i.Name!.Trim(), StringComparer.OrdinalIgnoreCase)
                        .ToDictionary(g => g.Key, g => g.First().StockGroup!.Trim(), StringComparer.OrdinalIgnoreCase);

                    // Items set to "As per Company/Stock Group" take the rate from here.
                    var groups = await _tallyConnector.GetStockGroupsWithGstAsync(companyName) ?? new List<StockGroup>();
                    ctx.GroupGstSlabs = groups
                        .GroupBy(g => g.Name.Trim(), StringComparer.OrdinalIgnoreCase)
                        .ToDictionary(g => g.Key, g => g.First().GstHistory, StringComparer.OrdinalIgnoreCase);
                    ctx.GroupParents = groups
                        .Where(g => !string.IsNullOrWhiteSpace(g.Parent))
                        .GroupBy(g => g.Name.Trim(), StringComparer.OrdinalIgnoreCase)
                        .ToDictionary(g => g.Key, g => g.First().Parent!.Trim(), StringComparer.OrdinalIgnoreCase);
                    ctx.UnitsAt = DateTime.UtcNow;
                }
                catch (Exception ex)
                {
                    SyncLogger.Log($"⚠️ Stock unit fetch failed for {companyName}: {ex.Message}");
                    if (freshMrp)
                    {
                        ctx.UnitsAt = DateTime.MinValue;
                        throw;
                    }
                }
            }

            return ctx;
        }

        private static string TallyLedgerName(CompanyContext ctx, string name) =>
            VoucherPushXmlBuilder.TallyLedgerName(ctx, name);

        private static string? FindLedger(CompanyContext ctx, string? preferred, string? group,
            string[]? mustContain = null, string[]? mustNotContain = null) =>
            VoucherPushXmlBuilder.FindLedger(ctx, preferred, group, mustContain, mustNotContain);

        private static string ResolveUnit(CompanyContext ctx, string itemName, string? provided) =>
            VoucherPushXmlBuilder.ResolveUnit(ctx, itemName, provided);

        private static bool IsUsableUnit(string? unit) =>
            VoucherPushXmlBuilder.IsUsableUnit(unit);

        /// <summary>
        /// Stable Tally identity for a pending transaction, so a retry alters the same voucher
        /// instead of creating a duplicate (same idea as LiveKeeping's Vouchers.guid).
        /// </summary>
        private static string ResolveVoucherGuid(PendingTransaction transaction)
        {
            if (Guid.TryParse(transaction.Id, out _)) return transaction.Id;
            SyncLogger.Log($"⚠️ Pending transaction id '{transaction.Id}' is not a GUID — using a random identity (retry may duplicate).");
            return Guid.NewGuid().ToString();
        }

        /// <summary>
        /// Party ledger must exist in Tally before the voucher can reference it. Creates it under
        /// Sundry Debtors / Creditors; never alters an existing ledger.
        /// </summary>
        private async Task<string> EnsurePartyLedgerAsync(string companyName, CompanyContext ctx, string partyName, string parentGroup)
        {
            if (string.IsNullOrWhiteSpace(partyName)) return partyName;

            var existing = ctx.Ledgers.FirstOrDefault(l =>
                string.Equals(l.Name?.Trim(), partyName.Trim(), StringComparison.OrdinalIgnoreCase));
            if (existing != null) return existing.Name!;

            // Ledger list unavailable — let Tally report the missing ledger instead of guessing.
            if (ctx.Ledgers.Count == 0) return partyName;

            var xml = $@"<?xml version=""1.0"" encoding=""utf-8""?>
<ENVELOPE>
  <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>All Masters</REPORTNAME>
        <STATICVARIABLES><SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY></STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        <TALLYMESSAGE xmlns:UDF=""TallyUDF"">
          <LEDGER NAME=""{EscapeXml(partyName)}"" ACTION=""Create"">
            <PARENT>{EscapeXml(parentGroup)}</PARENT>
            <ISBILLWISEON>Yes</ISBILLWISEON>
          </LEDGER>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>";

            var (doc, _, error) = await PostXmlToTallyAsync(xml);
            var created = doc?.Descendants("CREATED").FirstOrDefault()?.Value;

            if (string.IsNullOrEmpty(error) && created == "1")
            {
                ctx.Ledgers.Add(new Ledger { Name = partyName.Trim(), ParentGroup = parentGroup });
                SyncLogger.Log($"➕ Created ledger '{partyName}' under {parentGroup}");
            }
            else
            {
                SyncLogger.Log($"⚠️ Could not create ledger '{partyName}': {error ?? $"created={created}"}");
            }

            return partyName.Trim();
        }

        /// <summary>
        /// Process all pending transactions for a company
        /// </summary>
        public async Task<(int synced, int failed)> ProcessPendingTransactionsAsync(string companyId, string companyName)
        {
            int synced = 0;
            int failed = 0;

            try
            {
                SyncLogger.Log($"🔄 Checking pending transactions for {companyName}...");
                
                var pendingTransactions = await _apiClient.GetPendingTransactionsAsync(companyId);
                
                if (pendingTransactions.Count == 0)
                {
                    SyncLogger.Log("✅ No pending transactions to sync.");
                    return (0, 0);
                }

                SyncLogger.Log($"📦 Found {pendingTransactions.Count} pending transactions to push to Tally");

                // Masters are fetched once per cycle; generators resolve real ledger/unit names from it.
                var freshLedgers = pendingTransactions.Any(t => t.VoucherData is JObject obj && obj["bill_allocations"] is JArray { Count: > 0 });
                var freshMrp = pendingTransactions.Any(t =>
                    VoucherInventoryPayload.RequiresFreshMrp((object?)t.VoucherData));
                var context = await GetContextAsync(companyName, freshMrp, freshLedgers);

                foreach (var transaction in pendingTransactions.OrderBy(InvoiceMasters.Priority))
                {
                    try
                    {
                        // Check cloud acknowledgements before claiming. A second connector may
                        // still be processing a master, or the user may need to retry it.
                        var dependencies = InvoiceMasters.Dependencies(transaction);
                        if (!await _apiClient.InvoiceMastersReadyAsync(companyId,dependencies))
                        {
                            SyncLogger.Log("Invoice waiting for party or stock item sync.");
                            continue;
                        }
                        // Update status to processing
                        if (!await _apiClient.TryClaimPendingTransactionAsync(companyId, transaction.Id))
                        {
                            SyncLogger.Log($"⚠️ Pending transaction {transaction.Id} was not claimed; import skipped.");
                            continue;
                        }

                        string? expectedEditGuid = null;
                        string? expectedEditMasterId = null;
                        JObject? parsedEditData = null;
                        (string? VchKey, string? MasterId, string? AlterId, string? Date, XElement? Voucher) identity = default;

                        if (IsVoucherEdit(transaction))
                        {
                            parsedEditData = transaction.VoucherData as JObject ?? JObject.Parse(transaction.VoucherData?.ToString() ?? "{}");
                            var editGuid = VoucherTallyGuid(parsedEditData);
                            identity = editGuid == null
                                ? default
                                : await LookupVoucherIdentityAsync(companyName, ParseVoucherDate(parsedEditData) ?? DateTime.Today, editGuid, includeEditFields: true);

                            // Alter without MASTERID/ALTERID silently creates a duplicate voucher, so stop here.
                            if (identity.Voucher == null || string.IsNullOrWhiteSpace(identity.MasterId)
                                || string.IsNullOrWhiteSpace(identity.AlterId) || string.IsNullOrWhiteSpace(identity.VchKey))
                            {
                                await _apiClient.UpdatePendingTransactionStatusAsync(
                                    transaction.Id, "failed", null,
                                    $"Tally me ye voucher (GUID {editGuid}) nahi mila; edit nahi kiya.");
                                failed++;
                                continue;
                            }

                            VoucherEditXml.ValidateOriginal(identity.Voucher,
                                parsedEditData.Value<string>("voucher_type_name") ?? parsedEditData.Value<string>("voucher_type"),
                                parsedEditData.Value<string>("original_alter_id"), identity.AlterId);
                            expectedEditGuid = editGuid;
                            expectedEditMasterId = identity.MasterId;
                        }
                        var (tallyXml, generateError) = await GenerateTallyVoucherXmlAsync(transaction, companyName, context);
                        if (parsedEditData?["bill_allocations"] is JArray requestedBills)
                        {
                            foreach (var bill in requestedBills.OfType<JObject>())
                            {
                                var name = bill.Value<string>("ledger_name")?.Trim();
                                if (string.IsNullOrEmpty(name)) name = parsedEditData.Value<string>("party_name")?.Trim();
                                var ledger = context.Ledgers?.FirstOrDefault(l => string.Equals(l.Name?.Trim(), name, StringComparison.OrdinalIgnoreCase));
                                if (ledger?.PartyDetails?.TryGetValue("is_billwise_on", out var flag) == true &&
                                    new[] { "No", "False", "0" }.Contains(flag?.ToString()?.Trim(), StringComparer.OrdinalIgnoreCase))
                                {
                                    tallyXml = "";
                                    generateError = $"Enable bill-wise details for {name} in Tally before saving a bill reference.";
                                    break;
                                }
                            }
                        }
                        if (expectedEditGuid != null && !string.IsNullOrEmpty(tallyXml))
                            tallyXml = VoucherEditXml.Apply(tallyXml, expectedEditGuid, identity.MasterId, identity.AlterId,
                                identity.VchKey, "Alter", identity.Date, identity.Voucher, parsedEditData);
                        
                        if (string.IsNullOrEmpty(tallyXml))
                        {
                            await _apiClient.UpdatePendingTransactionStatusAsync(
                                transaction.Id, "failed", null,
                                generateError ?? "Unsupported voucher type or edit; no voucher was sent to Tally. Verify the entry before retrying.");
                            failed++;
                            continue;
                        }

                        // Push to Tally
                        var (success, voucherNumber, errorMessage) = await PushVoucherToTallyAsync(tallyXml);
                        // LASTVCHID is an internal ID, not the final invoice number.
                        // An acknowledged import must never be retried just because read-back failed.
                        if (success && transaction.TransactionType?.Equals("Sales", StringComparison.OrdinalIgnoreCase) == true
                            && Guid.TryParse(transaction.Id, out _)
                            && JObject.Parse(transaction.VoucherData?.ToString() ?? "{}").Value<string>("syncora_series") == "1")
                        {
                            voucherNumber = null;
                            try
                            {
                                var saved = await LookupVoucherIdentityAsync(companyName, DateTime.Today, transaction.Id, importedSale: true);
                                voucherNumber = saved.Voucher?.Element("VOUCHERNUMBER")?.Value.Trim();
                            }
                            catch (Exception)
                            {
                                SyncLogger.Log("Tally accepted the invoice. Awaiting number from the next sync.");
                            }
                        }
                        if (success && expectedEditGuid != null)
                        {
                            var afterEdit = await LookupVoucherIdentityAsync(companyName, DateTime.Today, expectedEditGuid, includeEditFields: true);
                            if (afterEdit.MasterId != expectedEditMasterId || afterEdit.AlterId == null || afterEdit.AlterId == identity.AlterId)
                            {
                                success = false;
                                errorMessage = "Tally alteration response received, but original GUID/Master ID could not be verified afterwards. Check Tally before retrying.";
                            }
                            else
                            {
                                voucherNumber = afterEdit.Voucher?.Element("VOUCHERNUMBER")?.Value.Trim() ?? voucherNumber;
                                if (!VoucherEditXml.BillReferencesMatch(parsedEditData!, afterEdit.Voucher!))
                                {
                                    await _apiClient.UpdatePendingTransactionStatusAsync(transaction.Id, "failed", null,
                                        "Tally saved the edit but did not retain bill references. Check bill-wise settings and refresh before editing again.");
                                    failed++;
                                    continue;
                                }
                                parsedEditData!["syncora_saved_alter_id"] = afterEdit.AlterId;
                            }
                        }

                        if (success)
                        {
                            if (LedgerPhoneEditXml.IsLedgerPhoneUpdate(transaction.TransactionType))
                            {
                                var payload = transaction.VoucherData as JObject
                                    ?? JObject.Parse(transaction.VoucherData?.ToString() ?? "{}");
                                var updatedPhone = LedgerPhoneEditXml.NormalizePhone(payload.Value<string>("phone"));
                                var ledgerName = payload.Value<string>("ledger_name") ?? payload.Value<string>("party_name");
                                var target = LedgerPhoneEditXml.ResolveTargetLedger(
                                    context.Ledgers,
                                    payload.Value<string>("ledger_guid"),
                                    payload.Value<string>("master_id"),
                                    ledgerName);
                                if (target != null && updatedPhone != null)
                                    target.Phone = updatedPhone;
                                if (updatedPhone != null)
                                {
                                    await _apiClient.UpdateLedgerPhoneAsync(
                                        companyId,
                                        payload.Value<string>("ledger_id"),
                                        ledgerName,
                                        updatedPhone);
                                    voucherNumber = updatedPhone;
                                }
                            }
                            else if (MasterPushXmlBuilder.IsPartyCreate(transaction.TransactionType))
                            {
                                var payload = transaction.VoucherData as JObject
                                    ?? JObject.Parse(transaction.VoucherData?.ToString() ?? "{}");
                                var partyName = payload.Value<string>("name")
                                    ?? payload.Value<string>("party_name")
                                    ?? payload.Value<string>("ledger_name")
                                    ?? "";
                                try
                                {
                                    var refreshed = await _tallyConnector.GetLedgersAsync(companyName);
                                    if (refreshed != null && refreshed.Count > 0)
                                    {
                                        context.Ledgers = refreshed;
                                        context.LedgersAt = DateTime.UtcNow;
                                        var createdLedger = refreshed.FirstOrDefault(l =>
                                            string.Equals(l.Name?.Trim(), partyName.Trim(), StringComparison.OrdinalIgnoreCase));
                                        if (createdLedger != null)
                                        {
                                            await _apiClient.SyncDataAsync(companyId, "ledgers", new List<Ledger> { createdLedger }, "id");
                                            voucherNumber = createdLedger.Name ?? partyName;
                                        }
                                    }
                                }
                                catch (Exception syncEx)
                                {
                                    SyncLogger.Log($"⚠️ Created ledger '{partyName}' in Tally, cloud refresh will catch up: {syncEx.Message}");
                                }
                                if (string.IsNullOrWhiteSpace(voucherNumber) || voucherNumber == "OK" || voucherNumber == "MASTER_CREATED")
                                    voucherNumber = partyName;
                            }
                            else if (MasterPushXmlBuilder.IsStockItemCreate(transaction.TransactionType))
                            {
                                var payload = transaction.VoucherData as JObject
                                    ?? JObject.Parse(transaction.VoucherData?.ToString() ?? "{}");
                                var itemName = payload.Value<string>("name")
                                    ?? payload.Value<string>("stock_item_name")
                                    ?? payload.Value<string>("item_name")
                                    ?? "";
                                context.UnitsAt = DateTime.MinValue;
                                context = await GetContextAsync(companyName);
                                try
                                {
                                    var refreshed = await _tallyConnector.GetStockItemsAsync(companyName);
                                    if (refreshed != null && refreshed.Count > 0)
                                    {
                                        var createdItem = refreshed.FirstOrDefault(i =>
                                            string.Equals(i.Name?.Trim(), itemName.Trim(), StringComparison.OrdinalIgnoreCase));
                                        if (createdItem != null)
                                        {
                                            await _apiClient.SyncDataAsync(companyId, "stock_items", new List<StockItem> { createdItem }, "id");
                                            voucherNumber = createdItem.Name ?? itemName;
                                        }
                                    }
                                }
                                catch (Exception syncEx)
                                {
                                    SyncLogger.Log($"⚠️ Created stock item '{itemName}' in Tally, cloud refresh will catch up: {syncEx.Message}");
                                }
                                if (string.IsNullOrWhiteSpace(voucherNumber) || voucherNumber == "OK" || voucherNumber == "MASTER_CREATED")
                                    voucherNumber = itemName;
                            }

                            var acknowledged = false;
                            for (var attempt = 0; attempt < 3 && !acknowledged; attempt++)
                            {
                                if (attempt > 0) await Task.Delay(TimeSpan.FromSeconds(attempt));
                                acknowledged = await _apiClient.UpdatePendingTransactionStatusAsync(
                                    transaction.Id, "synced", voucherNumber, verifiedEdit: parsedEditData);
                            }
                            if (!acknowledged)
                            {
                                SyncLogger.Log($"Tally import succeeded but cloud acknowledgement failed for {transaction.Id}. Verify it in Tally before retrying.");
                                failed++;
                                continue;
                            }
                            SyncLogger.Log($"✅ Transaction synced: {transaction.TransactionType} → Tally #{voucherNumber}");
                            synced++;
                        }
                        else
                        {
                            transaction.RetryCount++;
                            // A failed/timeout response may still mean Tally imported the voucher.
                            // Never retry automatically until an operator has checked Tally.
                            var status = "failed";
                            await _apiClient.UpdatePendingTransactionStatusAsync(
                                transaction.Id, status, null, errorMessage, transaction.RetryCount);
                            SyncLogger.Log($"❌ Failed to push transaction: {errorMessage}");
                            failed++;
                        }

                        // Small delay between transactions
                        await Task.Delay(500);
                    }
                    catch (Exception ex)
                    {
                        await _apiClient.UpdatePendingTransactionStatusAsync(
                            transaction.Id, "failed", null, ex.Message);
                        failed++;
                    }
                }

                SyncLogger.Log($"📊 Push complete: {synced} synced, {failed} failed");
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ ProcessPendingTransactionsAsync error: {ex.Message}");
            }

            return (synced, failed);
        }

        /// <summary>
        /// Post an XML request to Tally and return the parsed response plus any LINEERROR.
        /// </summary>
        private async Task<(XDocument? Doc, string? Body, string? Error)> PostXmlToTallyAsync(string xmlRequest)
        {
            try
            {
                using (var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30)))
                {
                    var content = new StringContent(xmlRequest, Encoding.UTF8, "text/xml");
                    var response = await _httpClient.PostAsync(_tallyUrl, content, cts.Token);

                    if (!response.IsSuccessStatusCode)
                    {
                        return (null, null, $"Tally HTTP Error: {response.StatusCode}");
                    }

                    var body = await response.Content.ReadAsStringAsync();
                    var doc = XDocument.Parse(TallyFastExtractor.SanitizeXml(body));

                    var error = doc.Descendants("LINEERROR").FirstOrDefault()?.Value ??
                               doc.Descendants("ERROR").FirstOrDefault()?.Value;

                    return (doc, body, string.IsNullOrEmpty(error) ? null : error);
                }
            }
            catch (TaskCanceledException)
            {
                return (null, null, "Tally request timeout");
            }
            catch (Exception ex)
            {
                return (null, null, $"Error: {ex.Message}");
            }
        }

        /// <summary>
        /// Push a voucher XML to Tally and return the result
        /// </summary>
        private async Task<(bool success, string? voucherNumber, string? error)> PushVoucherToTallyAsync(string xmlRequest)
        {
            try
            {
                SyncLogger.Log($">>> Pushing voucher to Tally...");
                SyncLogger.SaveFile("last_push_request.xml", xmlRequest);

                var (doc, body, error) = await PostXmlToTallyAsync(xmlRequest);

                if (doc == null)
                {
                    return (false, null, error);
                }

                if (body != null) SyncLogger.SaveFile("last_push_response.xml", body);

                // Check for errors in response
                if (!string.IsNullOrEmpty(error))
                {
                    // Educational-mode Tally rejects mid-month imports with this misleading
                    // "date missing" LINEERROR even when DATE is correct and present.
                    if (error.Contains("Voucher date is missing", StringComparison.OrdinalIgnoreCase))
                    {
                        return (false, null,
                            "Tally EDUCATIONAL MODE: import sirf 1st / 2nd / last day of month ko allow karta hai. " +
                            "Tally me license karo, ya dashboard order ki date month ke 1/2/last day pe rakho. " +
                            $"(Tally Error: {error})");
                    }
                    return (false, null, $"Tally Error: {error}");
                }

                // Check for success indicators — Tally returns LASTVCHID "0" even on
                // rejection, so it must never be treated as proof of success.
                var created = doc.Descendants("CREATED").FirstOrDefault()?.Value;
                var altered = doc.Descendants("ALTERED").FirstOrDefault()?.Value;
                var deleted = doc.Descendants("DELETED").FirstOrDefault()?.Value;

                if (XDocument.Parse(TallyFastExtractor.SanitizeXml(xmlRequest)).Descendants("VOUCHER").Any(v => v.Attributes().Any(a =>
                    a.Name.LocalName.Equals("Action", StringComparison.OrdinalIgnoreCase) && a.Value.Equals("Alter", StringComparison.OrdinalIgnoreCase))))
                {
                    if (!VoucherEditXml.IsConfirmedAlter(doc))
                        return (false, null, $"Edit not confirmed by Tally (created={created}, altered={altered}). Do not retry before checking the original voucher.");
                    return (true, doc.Descendants("LASTVCHID").FirstOrDefault()?.Value ?? "OK", null);
                }

                if (LedgerPhoneEditXml.IsLedgerAlterRequest(xmlRequest))
                {
                    if (!LedgerPhoneEditXml.IsConfirmedAlter(doc))
                        return (false, null, $"Ledger phone update not confirmed by Tally (created={created}, altered={altered}). Check the ledger in Tally before retrying.");
                    return (true, "LEDGER_UPDATED", null);
                }

                if (MasterPushXmlBuilder.IsMasterCreateRequest(xmlRequest))
                {
                    var createdCount = int.TryParse(created, out var cVal) ? cVal : 0;
                    var alteredCount = int.TryParse(altered, out var aVal) ? aVal : 0;
                    if (createdCount >= 1 || alteredCount >= 1)
                        return (true, "MASTER_CREATED", null);
                    var masterExceptions = doc.Descendants("EXCEPTIONS").FirstOrDefault()?.Value ?? "0";
                    return (false, null, $"Tally master create not confirmed (created={created}, altered={altered}, exceptions={masterExceptions})");
                }

                var deleteRequest = XDocument.Parse(TallyFastExtractor.SanitizeXml(xmlRequest))
                    .Descendants("VOUCHER").Attributes().Any(a =>
                        a.Name.LocalName.Equals("Action", StringComparison.OrdinalIgnoreCase)
                        && a.Value.Equals("Delete", StringComparison.OrdinalIgnoreCase));
                if (!VoucherEditXml.IsConfirmedCreateOrDelete(doc, deleteRequest))
                    return (false, null, $"Tally did not confirm the requested operation (created={created}, altered={altered}, deleted={deleted}). Check Tally before retrying.");
                if (deleteRequest) return (true, "DELETED", null);
                var voucherNumber = doc.Descendants("LASTVCHID").FirstOrDefault()?.Value;
                return (true, string.IsNullOrWhiteSpace(voucherNumber) || voucherNumber == "0" ? "OK" : voucherNumber, null);
            }
            catch (Exception ex)
            {
                return (false, null, $"Error: {ex.Message}");
            }
        }

        /// <summary>
        /// Generate Tally-compatible XML for a voucher
        /// </summary>
        private async Task<(string Xml, string? Error)> GenerateTallyVoucherXmlAsync(
            PendingTransaction transaction, string companyName, CompanyContext ctx)
        {
            try
            {
                JObject voucherData = transaction.VoucherData as JObject ?? JObject.Parse(transaction.VoucherData?.ToString() ?? "{}");
                var isVoucherEdit = string.Equals(transaction.TransactionType, "VOUCHER_EDIT", StringComparison.OrdinalIgnoreCase) || voucherData.Value<bool?>("is_modification") == true;
                if (string.Equals(transaction.TransactionType, "VOUCHER_DELETE", StringComparison.OrdinalIgnoreCase))
                {
                    return await GenerateDeleteVoucherXmlAsync(transaction, companyName, voucherData);
                }
                if (LedgerPhoneEditXml.IsLedgerPhoneUpdate(transaction.TransactionType))
                {
                    return await GenerateLedgerPhoneAlterXmlAsync(companyName, voucherData, ctx);
                }
                if (MasterPushXmlBuilder.IsPartyCreate(transaction.TransactionType))
                {
                    return await GeneratePartyCreateXmlAsync(companyName, voucherData, ctx);
                }
                if (MasterPushXmlBuilder.IsStockItemCreate(transaction.TransactionType))
                {
                    return await GenerateStockItemCreateXmlAsync(companyName, voucherData);
                }
                if (isVoucherEdit && string.IsNullOrWhiteSpace(VoucherTallyGuid(voucherData)))
                {
                    return ("", "Original Tally GUID is missing; edit blocked to prevent creating a duplicate.");
                }
                if (isVoucherEdit)
                {
                    var inventory = VoucherInventoryPayload.Read(voucherData);
                    foreach (var item in inventory.OfType<JObject>())
                        if (ctx.StockUnits.TryGetValue(item.Value<string>("stock_item_name") ?? "", out var masterUnit))
                            item["unit"] = IsUsableUnit(masterUnit) ? masterUnit : "";
                    voucherData["inventory_entries"] = inventory;
                }
                
                // Log raw data for debugging
                SyncLogger.Log($">>> GenerateTallyVoucherXml for ID={transaction.Id}, Type={transaction.TransactionType}");
                SyncLogger.Log($"    Company: {companyName}");
                
                // Normalize voucher type - database may store table names like "VOUCHERS"
                var rawType = transaction.TransactionType?.Trim().ToUpper() ?? "";
                
                // Try to get actual type from voucher data first
                var typeFromData = voucherData["voucher_type_name"]?.ToString() ??
                                   voucherData["voucher_type"]?.ToString() ??
                                   voucherData["type"]?.ToString();
                
                if (!string.IsNullOrEmpty(typeFromData))
                {
                    rawType = typeFromData.Trim().ToUpper();
                }
                
                // ValidateOriginal already checked the exact custom type against the live voucher.
                // Use its family only to select the appropriate invoice writer.
                if (isVoucherEdit && voucherData.Value<string>("voucher_family") is "Sales" or "Purchase")
                    rawType = voucherData.Value<string>("voucher_family")!.ToUpperInvariant();

                if (!isVoucherEdit && transaction.TransactionType?.Equals("Sales", StringComparison.OrdinalIgnoreCase) == true
                    && voucherData.Value<string>("syncora_series") == "1")
                    rawType = "SALES";

                var voucherDate = DateTime.Parse(voucherData["voucher_date"]?.ToString() ?? DateTime.Now.ToString("yyyy-MM-dd"));
                var partyName = TallyLedgerName(ctx, voucherData["party_name"]?.ToString() ?? "");
                var narration = isVoucherEdit ? VoucherEditXml.AuditNarration(voucherData) : voucherData["narration"]?.ToString() ?? "";
                // This queue serves multiple Syncora clients. The marker survives the Tally read-back.
                const string syncoraMarker = "[Sent from SYNCORA]";
                if (!narration.Split('\n').Any(line => line.Trim() == syncoraMarker))
                    narration = string.IsNullOrWhiteSpace(narration) ? syncoraMarker : narration + "\n" + syncoraMarker;
                var guid = ResolveVoucherGuid(transaction);

                SyncLogger.Log($"    Resolved Type: {rawType}, Party: {partyName}, Date: {voucherDate:yyyy-MM-dd}");

                // Build the XML based on normalized voucher type
                switch (rawType)
                {
                    case "SALES":
                    case "SALE":
                    case "SALES INVOICE":
                    {
                        var selected = voucherData["sales_ledger"]?.ToString();
                        var seriesInvoice = !isVoucherEdit && voucherData.Value<string>("syncora_series") == "1";
                        var salesLedger = seriesInvoice
                            ? VoucherPushXmlBuilder.SelectedSalesLedger(ctx, selected)
                            : FindLedger(ctx, selected, "Sales Accounts");
                        if (seriesInvoice && salesLedger == null)
                            return ("", "Selected Sales Ledger unavailable in Tally. Sync ledgers and check the selected account before retrying.");
                        if (salesLedger == null)
                            return ("", "Tally me 'Sales Accounts' group me koi ledger nahi mila. Pehle Tally me sales ledger banao.");
                        var party = await EnsurePartyLedgerAsync(companyName, ctx, partyName, "Sundry Debtors");
                        return GenerateSalesVoucherXml(companyName, voucherData, voucherDate, party, narration, salesLedger, ctx, guid);
                    }
                    case "PURCHASE":
                    case "PURCHASES":
                    case "PURCHASE INVOICE":
                    {
                        var purchaseLedger = FindLedger(ctx, voucherData["purchase_ledger"]?.ToString(), "Purchase Accounts");
                        if (purchaseLedger == null)
                            return ("", "Tally me 'Purchase Accounts' group me koi ledger nahi mila. Pehle Tally me purchase ledger banao.");
                        var party = await EnsurePartyLedgerAsync(companyName, ctx, partyName, "Sundry Creditors");
                        return GeneratePurchaseVoucherXml(companyName, voucherData, voucherDate, party, narration, purchaseLedger, ctx, guid);
                    }
                    case "CREDIT NOTE":
                    case "CREDITNOTE":
                    case "CREDIT MEMO":
                    {
                        var salesLedger = FindLedger(ctx, voucherData["sales_ledger"]?.ToString(), "Sales Accounts");
                        if (salesLedger == null)
                            return ("", "Tally me 'Sales Accounts' group me koi ledger nahi mila. Pehle Tally me sales ledger banao.");
                        var party = await EnsurePartyLedgerAsync(companyName, ctx, partyName, "Sundry Debtors");
                        return GenerateCreditNoteVoucherXml(companyName, voucherData, voucherDate, party, narration, salesLedger, ctx, guid);
                    }
                    case "DEBIT NOTE":
                    case "DEBITNOTE":
                    case "DEBIT MEMO":
                    {
                        var purchaseLedger = FindLedger(ctx, voucherData["purchase_ledger"]?.ToString(), "Purchase Accounts");
                        if (purchaseLedger == null)
                            return ("", "Tally me 'Purchase Accounts' group me koi ledger nahi mila. Pehle Tally me purchase ledger banao.");
                        var party = await EnsurePartyLedgerAsync(companyName, ctx, partyName, "Sundry Creditors");
                        return GenerateDebitNoteVoucherXml(companyName, voucherData, voucherDate, party, narration, purchaseLedger, ctx, guid);
                    }
                    case "RECEIPT":
                    case "RECEIPTS":
                    {
                        var (cashBank, cashBankError) = VoucherPushXmlBuilder.ResolveCashBankLedger(ctx, voucherData);
                        if (cashBankError != null && !string.IsNullOrWhiteSpace(voucherData["cash_bank_ledger"]?.ToString()))
                            return ("", cashBankError);
                        var party = await EnsurePartyLedgerAsync(companyName, ctx, partyName, "Sundry Debtors");
                        return GenerateMoneyVoucherXml(companyName, "Receipt", voucherData, voucherDate, party, narration, cashBank, ctx, guid);
                    }
                    case "PAYMENT":
                    case "PAYMENTS":
                    {
                        var (cashBank, cashBankError) = VoucherPushXmlBuilder.ResolveCashBankLedger(ctx, voucherData);
                        if (cashBankError != null && !string.IsNullOrWhiteSpace(voucherData["cash_bank_ledger"]?.ToString()))
                            return ("", cashBankError);
                        var party = await EnsurePartyLedgerAsync(companyName, ctx, partyName, "Sundry Creditors");
                        return GenerateMoneyVoucherXml(companyName, "Payment", voucherData, voucherDate, party, narration, cashBank, ctx, guid);
                    }
                    case "CONTRA":
                        return GenerateContraVoucherXml(companyName, voucherData, voucherDate, narration, string.Empty, ctx, guid);
                    case "JOURNAL":
                    case "JOURNALS":
                        return GenerateJournalVoucherXml(companyName, voucherData, voucherDate, narration, ctx, guid);
                    case "VOUCHERS":
                    case "TRANSACTION":
                    case "ENTRY":
                        // Generic type - try to infer from data
                        if (VoucherInventoryPayload.Read(voucherData).Count > 0)
                        {
                            var salesLedger = FindLedger(ctx, voucherData["sales_ledger"]?.ToString(), "Sales Accounts");
                            if (salesLedger == null)
                                return ("", "Tally me 'Sales Accounts' group me koi ledger nahi mila. Pehle Tally me sales ledger banao.");
                            var party = await EnsurePartyLedgerAsync(companyName, ctx, partyName, "Sundry Debtors");
                            return GenerateSalesVoucherXml(companyName, voucherData, voucherDate, party, narration, salesLedger, ctx, guid);
                        }
                        else if (voucherData["cash_bank_ledger"] != null)
                        {
                            var (cashBank, cashBankError) = VoucherPushXmlBuilder.ResolveCashBankLedger(ctx, voucherData);
                            if (cashBankError != null && !string.IsNullOrWhiteSpace(voucherData["cash_bank_ledger"]?.ToString()))
                                return ("", cashBankError);
                            var party = await EnsurePartyLedgerAsync(companyName, ctx, partyName, "Sundry Debtors");
                            return GenerateMoneyVoucherXml(companyName, "Receipt", voucherData, voucherDate, party, narration, cashBank, ctx, guid);
                        }
                        else
                        {
                            SyncLogger.Log("⚠️ Cannot infer voucher type safely; import skipped.");
                            return ("", "Voucher type infer nahi ho paya; Tally me kuch nahi bheja gaya.");
                        }
                    default:
                        SyncLogger.Log($"⚠️ Unsupported voucher type: {transaction.TransactionType}; import skipped.");
                        return ("", $"Voucher type '{transaction.TransactionType}' Tally push ke liye supported nahi hai.");
                }
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ GenerateTallyVoucherXml error: {ex.Message}");
                return ("", $"Voucher XML banate waqt error: {ex.Message}");
            }
        }

        private static string? ResolveCashBankLedger(CompanyContext ctx, JObject data) =>
            VoucherPushXmlBuilder.ResolveCashBankLedger(ctx, data).Ledger;

        // ---------------------------------------------------------------- envelope & generator delegates

        private static void AppendEnvelopeStart(StringBuilder xml, string companyName, string voucherType, string? objView, string guid) =>
            VoucherPushXmlBuilder.AppendEnvelopeStart(xml, companyName, voucherType, objView, guid);

        private static void AppendEnvelopeEnd(StringBuilder xml) =>
            VoucherPushXmlBuilder.AppendEnvelopeEnd(xml);

        private static void AppendIdentity(StringBuilder xml, string guid, string voucherType, string? voucherNumber) =>
            VoucherPushXmlBuilder.AppendIdentity(xml, guid, voucherType, voucherNumber);

        private (string Xml, string? Error) GenerateSalesVoucherXml(string companyName, JObject data, DateTime date,
            string partyName, string narration, string salesLedger, CompanyContext ctx, string guid) =>
            VoucherPushXmlBuilder.BuildSalesVoucherXml(companyName, data, date, partyName, narration, salesLedger, ctx, guid);

        private (string Xml, string? Error) GeneratePurchaseVoucherXml(string companyName, JObject data, DateTime date,
            string partyName, string narration, string purchaseLedger, CompanyContext ctx, string guid) =>
            VoucherPushXmlBuilder.BuildPurchaseVoucherXml(companyName, data, date, partyName, narration, purchaseLedger, ctx, guid);

        private (string Xml, string? Error) GenerateCreditNoteVoucherXml(string companyName, JObject data, DateTime date,
            string partyName, string narration, string salesLedger, CompanyContext ctx, string guid) =>
            VoucherPushXmlBuilder.BuildCreditNoteVoucherXml(companyName, data, date, partyName, narration, salesLedger, ctx, guid);

        private (string Xml, string? Error) GenerateDebitNoteVoucherXml(string companyName, JObject data, DateTime date,
            string partyName, string narration, string purchaseLedger, CompanyContext ctx, string guid) =>
            VoucherPushXmlBuilder.BuildDebitNoteVoucherXml(companyName, data, date, partyName, narration, purchaseLedger, ctx, guid);

        // ---------------------------------------------------------------- edit / delete

        private static bool IsVoucherEdit(PendingTransaction transaction)
        {
            var data = transaction.VoucherData as JObject;
            return string.Equals(transaction.TransactionType, "VOUCHER_EDIT", StringComparison.OrdinalIgnoreCase)
                   || data?.Value<bool?>("is_modification") == true;
        }

        private static string? VoucherTallyGuid(JObject data)
        {
            foreach (var key in new[] { "tally_guid", "original_guid", "guid" })
            {
                var value = data[key]?.ToString()?.Trim();
                if (!string.IsNullOrWhiteSpace(value)) return value;
            }
            return null;
        }

        private static DateTime? ParseVoucherDate(JObject data)
        {
            var raw = data["voucher_date"]?.ToString() ?? data["date"]?.ToString();
            return DateTime.TryParse(raw, out var parsed) ? parsed : null;
        }

        /// <summary>
        /// Web delete → Tally. This import needs VCHKEY + MASTERID + ALTERID + OBJVIEW, none of which
        /// the cloud row stores, so they are read live from Tally for the voucher's date.
        /// </summary>
        private async Task<(string Xml, string? Error)> GenerateDeleteVoucherXmlAsync(
            PendingTransaction transaction, string companyName, JObject data)
        {
            var guid = VoucherTallyGuid(data);
            if (string.IsNullOrWhiteSpace(guid))
                return ("", "Delete ke liye Tally GUID nahi mila. Voucher pehle Tally se sync hone do.");

            var date = ParseVoucherDate(data) ?? DateTime.Today;
            var voucherType = data["voucher_type_name"]?.ToString() ?? data["voucher_type"]?.ToString()
                              ?? transaction.TransactionType ?? "Voucher";
            var voucherNumber = data["voucher_number"]?.ToString() ?? "";

            var identity = await LookupVoucherIdentityAsync(companyName, date, guid);
            if (string.IsNullOrWhiteSpace(identity.VchKey) || string.IsNullOrWhiteSpace(identity.MasterId)
                || string.IsNullOrWhiteSpace(identity.AlterId))
                return ("", $"Tally me ye voucher (GUID {guid}) nahi mila; delete nahi kiya.");

            var xml = new StringBuilder();
            xml.AppendLine("<?xml version=\"1.0\" encoding=\"utf-8\"?>");
            xml.AppendLine("<ENVELOPE>");
            xml.AppendLine("  <HEADER>");
            xml.AppendLine("    <TALLYREQUEST>Import Data</TALLYREQUEST>");
            xml.AppendLine("  </HEADER>");
            xml.AppendLine("  <BODY>");
            xml.AppendLine("    <IMPORTDATA>");
            xml.AppendLine("      <REQUESTDESC>");
            xml.AppendLine("        <REPORTNAME>Vouchers</REPORTNAME>");
            xml.AppendLine("        <STATICVARIABLES>");
            xml.AppendLine($"          <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>");
            xml.AppendLine("        </STATICVARIABLES>");
            xml.AppendLine("      </REQUESTDESC>");
            xml.AppendLine("      <REQUESTDATA>");
            xml.AppendLine("        <TALLYMESSAGE xmlns:UDF=\"TallyUDF\">");
            xml.AppendLine($"          <VOUCHER VCHTYPE=\"{EscapeXml(voucherType)}\" ACTION=\"Delete\" REMOTEID=\"{EscapeXml(guid)}\" VCHKEY=\"{EscapeXml(identity.VchKey)}\" OBJVIEW=\"Accounting Voucher View\"><MASTERID>{EscapeXml(identity.MasterId)}</MASTERID><ALTERID>{EscapeXml(identity.AlterId)}</ALTERID>");
            xml.AppendLine($"            <DATE>{date:yyyyMMdd}</DATE>");
            xml.AppendLine($"            <VOUCHERTYPENAME>{EscapeXml(voucherType)}</VOUCHERTYPENAME>");
            if (!string.IsNullOrWhiteSpace(voucherNumber))
                xml.AppendLine($"            <VOUCHERNUMBER>{EscapeXml(voucherNumber)}</VOUCHERNUMBER>");
            xml.AppendLine($"            <GUID>{EscapeXml(guid)}</GUID>");
            AppendEnvelopeEnd(xml);
            return (VoucherEditXml.Apply(xml.ToString(), guid, identity.MasterId, identity.AlterId, identity.VchKey, "Delete", identity.Date), null);
        }

        /// <summary>
        /// Tally's alter and delete imports both address the voucher by VCHKEY + MASTERID + ALTERID,
        /// none of which the cloud stores — so they are read live from Tally for the voucher's date.
        /// </summary>
        private async Task<(string? VchKey, string? MasterId, string? AlterId, string? Date, XElement? Voucher)> LookupVoucherIdentityAsync(
            string companyName, DateTime date, string guid, bool includeEditFields = false, bool importedSale = false)
        {
            if (!System.Text.RegularExpressions.Regex.IsMatch(guid, @"\A[0-9a-fA-F-]+\z")) return default;
            var remoteFilter = importedSale ? $" OR $RemoteGUID = \"{EscapeXml(guid)}\"" : "";
            var editFields = includeEditFields ? ", " + VoucherEditXml.EditFetch + ", " + VoucherInvoiceXml.PartyFetch : "";
            var request = $@"<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>SyncoraVoucherIdentity</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVFROMDATE>19000101</SVFROMDATE>
        <SVTODATE>20991231</SVTODATE>
        <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME=""SyncoraVoucherIdentity"" ISMODIFY=""No"">
            <TYPE>Voucher</TYPE>
            <FETCH>GUID, REMOTEGUID, VCHKEY, MASTERID, ALTERID, DATE, VOUCHERNUMBER{editFields}</FETCH>
            <FILTER>SyncoraIdentityGuid</FILTER>
          </COLLECTION>
          <SYSTEM TYPE=""Formulae"" NAME=""SyncoraIdentityGuid"">$GUID = ""{EscapeXml(guid)}""{remoteFilter}</SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

            var (doc, _, _) = await PostXmlToTallyAsync(request);
            if (doc == null) return default;

            var matches = doc.Descendants("VOUCHER")
                .Where(v => VoucherEditXml.MatchesIdentity(v, guid, importedSale)).ToList();
            if (matches.Count != 1) return default;
            var voucher = matches[0];
            return (
                (voucher.Attribute("VCHKEY")?.Value ?? voucher.Element("VCHKEY")?.Value)?.Trim(),
                voucher.Element("MASTERID")?.Value?.Trim(),
                voucher.Element("ALTERID")?.Value?.Trim(),
                voucher.Element("DATE")?.Value?.Trim(),
                voucher);
        }

        private (string Xml, string? Error) GenerateMoneyVoucherXml(string companyName, string voucherType, JObject data,
            DateTime date, string partyName, string narration, string? cashBankLedger, CompanyContext ctx, string guid) =>
            VoucherPushXmlBuilder.BuildMoneyVoucherXml(companyName, voucherType, data, date, partyName, narration, cashBankLedger, ctx, guid);

        private (string Xml, string? Error) GenerateContraVoucherXml(string companyName, JObject data, DateTime date,
            string narration, string partyName, CompanyContext ctx, string guid) =>
            VoucherPushXmlBuilder.BuildContraVoucherXml(companyName, data, date, narration, partyName, ctx, guid);

        private (string Xml, string? Error) GenerateJournalVoucherXml(string companyName, JObject data, DateTime date,
            string narration, CompanyContext ctx, string guid) =>
            VoucherPushXmlBuilder.BuildJournalVoucherXml(companyName, data, date, narration, ctx, guid);

        private async Task<(string Xml, string? Error)> GenerateLedgerPhoneAlterXmlAsync(
            string companyName, JObject voucherData, CompanyContext ctx)
        {
            var normalizedPhone = LedgerPhoneEditXml.NormalizePhone(voucherData.Value<string>("phone"));
            if (normalizedPhone == null)
                return ("", "Invalid phone number; skipped Tally ledger update.");

            var ledgerName = voucherData.Value<string>("ledger_name") ?? voucherData.Value<string>("party_name");
            var ledgerGuid = voucherData.Value<string>("ledger_guid");
            var masterId = voucherData.Value<string>("master_id");

            var target = LedgerPhoneEditXml.ResolveTargetLedger(ctx.Ledgers, ledgerGuid, masterId, ledgerName);
            if (target == null)
            {
                try
                {
                    var refreshed = await _tallyConnector.GetLedgersAsync(companyName);
                    if (refreshed != null)
                    {
                        ctx.Ledgers = refreshed;
                        ctx.LedgersAt = DateTime.UtcNow;
                    }
                    target = LedgerPhoneEditXml.ResolveTargetLedger(ctx.Ledgers, ledgerGuid, masterId, ledgerName);
                }
                catch (Exception ex)
                {
                    SyncLogger.Log($"⚠️ Ledger refresh failed while resolving '{ledgerName}': {ex.Message}");
                }
            }

            if (target == null || string.IsNullOrWhiteSpace(target.Name))
                return ("", $"Ledger '{ledgerName ?? "Unknown"}' Tally me nahi mila; phone update nahi kiya taaki duplicate ledger na bane.");

            return (LedgerPhoneEditXml.BuildAlterPhoneXml(companyName, target.Name, normalizedPhone), null);
        }

        private async Task<(string Xml, string? Error)> GeneratePartyCreateXmlAsync(
            string companyName, JObject voucherData, CompanyContext ctx)
        {
            var (_, resolvedName, buildError) = MasterPushXmlBuilder.BuildCreateLedgerXml(companyName, voucherData);
            if (buildError != null || string.IsNullOrWhiteSpace(resolvedName))
                return ("", buildError ?? "Party name is required.");

            try
            {
                var refreshed = await _tallyConnector.GetLedgersAsync(companyName);
                if (refreshed != null && refreshed.Count > 0)
                {
                    ctx.Ledgers = refreshed;
                    ctx.LedgersAt = DateTime.UtcNow;
                }
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ Could not refresh ledgers before create check: {ex.Message}");
            }

            if (ctx.Ledgers.Any(l => string.Equals(l.Name?.Trim(), resolvedName.Trim(), StringComparison.OrdinalIgnoreCase)))
                return ("", $"Party '{resolvedName}' already exists in Tally.");

            var (xml, _, err) = MasterPushXmlBuilder.BuildCreateLedgerXml(companyName, voucherData);
            return (xml, err);
        }

        private async Task<(string Xml, string? Error)> GenerateStockItemCreateXmlAsync(
            string companyName, JObject voucherData)
        {
            var existingItems = await _tallyConnector.GetStockItemsAsync(companyName) ?? new List<StockItem>();
            var existingUnits = await _tallyConnector.GetUnitsAsync(companyName) ?? new List<UnitOfMeasure>();
            var existingGroups = await _tallyConnector.GetStockGroupsAsync(companyName) ?? new List<TallyStockGroup>();
            var existingCats = await _tallyConnector.GetStockCategoriesAsync(companyName) ?? new List<TallyStockCategory>();

            var (xml, resolvedName, buildError) = MasterPushXmlBuilder.BuildCreateStockItemXml(
                companyName,
                voucherData,
                existingUnits.Select(u => u.Name),
                existingGroups.Select(g => g.Name),
                existingCats.Select(c => c.Name));

            if (buildError != null || string.IsNullOrWhiteSpace(resolvedName))
                return ("", buildError ?? "Stock item name is required.");

            if (existingItems.Any(i => string.Equals(i.Name?.Trim(), resolvedName.Trim(), StringComparison.OrdinalIgnoreCase)))
                return ("", $"Stock item '{resolvedName}' already exists in Tally.");

            return (xml, null);
        }

        private static string EscapeXml(string value) =>
            VoucherPushXmlBuilder.EscapeXml(value);
    }
}
