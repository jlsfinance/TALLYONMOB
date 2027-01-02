using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using TallySyncApp.Models;

namespace TallySyncApp.Services
{
    /// <summary>
    /// ApiClient - Handles communication directly with Supabase via REST API (PostgREST)
    /// Uploads data to the cloud database
    /// </summary>
    public partial class ApiClient : IDisposable
    {
        private readonly HttpClient _httpClient;
        private readonly string _supabaseUrl;
        private readonly string _apiKey; // Anon Key
        private string? _userToken; // Bearer Token for Auth
        private string? _ownerId;   // auth.uid() - RLS on every sync table is `owner_id = auth.uid()`
        private readonly string _telegramBotToken;
        private readonly string _whatsappToken;
        private readonly string _whatsappPhoneNumberId;
        private readonly string _whatsappHelperUrl;
        public ApiClient(string supabaseUrl, string apiKey, int timeoutSeconds = 60, string telegramBotToken = "", string whatsappToken = "", string whatsappPhoneNumberId = "", string whatsappHelperUrl = "http://127.0.0.1:43001")
        {
            _supabaseUrl = supabaseUrl.TrimEnd('/');
            _apiKey = apiKey;
            _telegramBotToken = telegramBotToken ?? string.Empty;
            _whatsappToken = whatsappToken ?? string.Empty;
            _whatsappPhoneNumberId = whatsappPhoneNumberId ?? string.Empty;
            _whatsappHelperUrl = string.IsNullOrWhiteSpace(whatsappHelperUrl)
                ? "http://127.0.0.1:43001"
                : whatsappHelperUrl.TrimEnd('/');

            // FIX: Disable proxy to avoid intermittent DNS/connection issues (WSANO_DATA)
            _httpClient = new HttpClient(new OracleAccess())
            {
                Timeout = TimeSpan.FromSeconds(timeoutSeconds)
            };
            
            // Default headers for all requests
            _httpClient.DefaultRequestHeaders.Add("apikey", _apiKey);
            _httpClient.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        }

        public void SetUserToken(string token, string? ownerId = null)
        {
            _userToken = token;
            if (!string.IsNullOrEmpty(ownerId))
                _ownerId = ownerId;
        }

        /// <summary>
        /// Set by SyncManager: force-refresh the Supabase session, return the new access token or null.
        /// The JWT lives 60 minutes and a historical backfill runs longer, so the one refresh at the
        /// start of a cycle is not enough - without this every batch after the expiry died on PGRST303.
        /// </summary>
        public Func<Task<string?>>? TokenRefresher { get; set; }

        private void AddAuthHeader()
        {
            // Always prefer User Token if available (for RLS), otherwise Anon Key
            if (!string.IsNullOrEmpty(_userToken))
            {
                _httpClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", _userToken);
            }
            else
            {
                _httpClient.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", _apiKey);
            }
        }

        /// <summary>
        /// Test connection to Supabase
        /// </summary>
        public async Task<(bool Success, string? Message)> TestConnectionAsync()
        {
            var result = await CheckCloudAsync();
            return (result.Success, result.Message);
        }

        internal async Task<(bool Success, bool AuthFailed, string? Message)> CheckCloudAsync()
        {
            string url = $"{_supabaseUrl}/rest/v1/companies?select=count&limit=0";
            bool refreshed = false;
            int transientRetries = 0;
            while (true)
            {
                try
                {
                    using var request = new HttpRequestMessage(HttpMethod.Get, url);
                    request.Headers.Authorization = new AuthenticationHeaderValue("Bearer",
                        string.IsNullOrEmpty(_userToken) ? _apiKey : _userToken);
                    using var timeout = new System.Threading.CancellationTokenSource(TimeSpan.FromSeconds(12));
                    using var response = await _httpClient.SendAsync(request, timeout.Token);
                    if (response.IsSuccessStatusCode)
                        return (true, false, "Connected to Supabase successfully");

                    if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
                    {
                        if (refreshed || TokenRefresher == null)
                            return (false, true, "Session rejected. Please sign in again.");
                        refreshed = true;
                        var fresh = await TokenRefresher();
                        if (string.IsNullOrEmpty(fresh))
                            return (false, true, "Session refresh failed. Check connectivity or sign in again.");
                        SetUserToken(fresh);
                        continue;
                    }
                    if ((int)response.StatusCode < 500 || transientRetries >= 2)
                        return (false, false, $"Supabase error: {response.StatusCode}");
                }
                catch (Exception ex) when (ex is HttpRequestException || ex is OperationCanceledException)
                {
                    if (transientRetries >= 2) return (false, false, "Supabase unreachable. Check internet connection.");
                }
                catch (Exception ex)
                {
                    return (false, false, $"Connection error: {ex.Message}");
                }
                await Task.Delay(TimeSpan.FromSeconds(2 * ++transientRetries));
            }
        }

        /// <summary>
        /// Sync company information
        /// </summary>
        public async Task<ApiResponse<object>> SyncCompanyAsync(Company company)
        {
            // ACTUAL SUPABASE SCHEMA: id UUID, name TEXT (UNIQUE), gstin, address, phone, email
            // Generate deterministic UUID from Tally company name/id
            string companyUuid;
            if (Guid.TryParse(company.Id, out var existingGuid))
            {
                companyUuid = existingGuid.ToString();
            }
            else
            {
                try
                {
                    companyUuid = await ResolveCompanyCloudIdAsync(company);
                }
                catch (Exception error)
                {
                    return new ApiResponse<object> { Success = false, Error = error.Message };
                }
            }

            var companyData = new Dictionary<string, object?>
            {
                ["id"] = companyUuid,
                ["name"] = company.Name
            };

            // Tally me jo field khaali hai wo bhejna hi nahi, warna web app se daali hui
            // GSTIN/address next sync pe null ho jati hai (Tally me GST number set hi nahi hota).
            // Lekin Tally ke control characters (&#4;) ko saaf karne ke liye empty hone par
            // explicitly null bhejte hain, taki purana garbage overwrite ho sake.
            companyData["gstin"] = string.IsNullOrWhiteSpace(company.Gstin) ? null : company.Gstin.Trim();
            // Missing / state-only results must not overwrite a saved seller address.
            if (InvoiceMasters.HasStreet(company.Address, company.State))
                companyData["address"] = company.Address!.Trim();
            companyData["state"] = string.IsNullOrWhiteSpace(company.State) ? null : company.State.Trim();
            companyData["phone"] = string.IsNullOrWhiteSpace(company.Phone) ? null : company.Phone.Trim();
            companyData["email"] = string.IsNullOrWhiteSpace(company.Email) ? null : company.Email.Trim();
            if (!string.IsNullOrWhiteSpace(company.FormalName))
                companyData["formal_name"] = company.FormalName.Trim();
            if (company.CompanyDetails != null && company.CompanyDetails.Count > 0)
                companyData["tally_company_details"] = company.CompanyDetails;

            // RLS on companies is `owner_id = auth.uid()`; without it the insert is rejected (42501)
            var owner = !string.IsNullOrEmpty(company.OwnerId) ? company.OwnerId : _ownerId;
            if (!string.IsNullOrEmpty(owner))
            {
                companyData["owner_id"] = owner;
            }

            // Store the UUID back for other operations
            company.Id = companyUuid;

            var result = await UpsertAsync<object>("companies", new List<Dictionary<string, object?>> { companyData }, "id");
            if (!result.Success && result.Error != null && result.Error.Contains("42501"))
            {
                // 42501 = another account already owns this company name on cloud.
                // Show the owner's email instead of the raw PostgREST JSON.
                var ownerEmail = await GetCompanyOwnerEmailAsync(companyUuid);
                result.Error = ownerEmail == null
                    ? "⛔ This company is already synced by ANOTHER account on cloud. Rename the company in Tally, or delete it from that account's dashboard."
                    : $"⛔ This company is already synced by another account ({ownerEmail}). Rename it in Tally, or delete it from that account's dashboard.";
            }
            return result;
        }

        /// <summary>
        /// Stamp companies.last_sync_at after a finished cycle. The web dashboard shows
        /// "last synced N ago" from this column, so a null here looks like a dead connector.
        /// connector_version travels with it so the web "update available" card only nags
        /// users whose last sync really came from an older build.
        /// </summary>
        public async Task MarkCompanySyncedAsync(string companyId)
        {
            try
            {
                AddAuthHeader();
                using var request = new HttpRequestMessage(HttpMethod.Patch,
                    $"{_supabaseUrl}/rest/v1/companies?id=eq.{companyId}");
                request.Headers.Add("Prefer", "return=minimal");
                request.Content = new StringContent(
                    JsonConvert.SerializeObject(new
                    {
                        last_sync_at = DateTime.UtcNow.ToString("o"),
                        connector_version = typeof(ApiClient).Assembly.GetName().Version?.ToString(3),
                    }),
                    Encoding.UTF8, "application/json");
                using var response = await _httpClient.SendAsync(request);
                if (!response.IsSuccessStatusCode)
                    SyncLogger.Log($"⚠️ last_sync_at update: HTTP {(int)response.StatusCode} {await response.Content.ReadAsStringAsync()}");
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ last_sync_at update error: {ex.Message}");
            }
        }

        // Keep old cloud rows addressable when upgrading from the path-based ID scheme.
        // Lookup failures are errors, never interpreted as permission to create another row.
        private async Task<string> ResolveCompanyCloudIdAsync(Company company)
        {
            var generated = CompanyCloudIdentity.Generate(company.Name, company.TallyGuid ?? "");
            var owner = string.IsNullOrWhiteSpace(company.OwnerId) ? _ownerId : company.OwnerId;
            if (!Guid.TryParse(owner, out _)) throw new InvalidOperationException("Sign in before registering a company.");
            AddAuthHeader();
            var ownerFilter = Uri.EscapeDataString(owner);
            var rows = await ReadCompanyIdentityRowsAsync($"companies?owner_id=eq.{ownerFilter}&name=eq.{Uri.EscapeDataString(company.Name)}&select=id&limit=1001");
            if (rows.Count == 0) return generated;
            if (rows.Count >= 1000) throw new InvalidOperationException("Too many same-name cloud companies; resolve the company mapping before syncing.");

            // Recognition only: never use this old hash to create a new cloud row.
            var legacyId = GenerateDeterministicGuid($"{company.Name}|{company.TallyGuid ?? ""}|{company.DataPath ?? ""}").ToString();
            var candidates = rows.Select(row => new ExistingCompanyIdentity(row["id"]?.ToString() ?? "", null)).ToList();
            if (candidates.Any(row => row.Id == generated || row.Id == legacyId))
                return CompanyCloudIdentity.Resolve(company.Name, company.TallyGuid!, legacyId, candidates);

            var ids = string.Join(",", candidates.Select(row => Guid.Parse(row.Id).ToString()));
            var mappings = await ReadCompanyIdentityRowsAsync($"company_identities?owner_id=eq.{ownerFilter}&supabase_company_id=in.({ids})&select=supabase_company_id,tally_guid&limit=1001");
            if (mappings.Count >= 1000) throw new InvalidOperationException("Company identity mapping is incomplete; no new company was created.");
            var mappedCandidates = candidates.SelectMany(candidate =>
            {
                var matching = mappings.Where(row => string.Equals(row["supabase_company_id"]?.ToString(), candidate.Id, StringComparison.OrdinalIgnoreCase)).ToList();
                return matching.Count == 0 ? new[] { candidate }.AsEnumerable()
                    : matching.Select(row => new ExistingCompanyIdentity(candidate.Id, row["tally_guid"]?.ToString()));
            }).ToList();
            return CompanyCloudIdentity.Resolve(company.Name, company.TallyGuid!, legacyId, mappedCandidates);
        }

        internal async Task<DateTimeOffset> ReadCompanyCreatedAtAsync(string companyId)
        {
            AddAuthHeader();
            var rows = await ReadCompanyIdentityRowsAsync($"companies?id=eq.{Guid.Parse(companyId)}&select=created_at&limit=1");
            var stamp = rows.Count == 1 ? rows[0]["created_at"] : null;
            if (stamp == null || stamp.Type == Newtonsoft.Json.Linq.JTokenType.Null)
                throw new InvalidOperationException("Company creation date unavailable. Retry before reading vouchers.");
            return stamp.ToObject<DateTimeOffset>();
        }

        private async Task<List<Newtonsoft.Json.Linq.JObject>> ReadCompanyIdentityRowsAsync(string query)
        {
            using var response = await _httpClient.GetAsync($"{_supabaseUrl}/rest/v1/{query}");
            if (!response.IsSuccessStatusCode)
                throw new InvalidOperationException($"Could not verify the existing cloud company ({(int)response.StatusCode}); registration stopped to prevent duplicates.");
            return JsonConvert.DeserializeObject<List<Newtonsoft.Json.Linq.JObject>>(await response.Content.ReadAsStringAsync())
                ?? throw new InvalidOperationException("Cloud company identity response is invalid; registration stopped.");
        }

        /// <summary>
        /// Register company identity (Tally GUID + Data Path + Source ID) via Edge Function.
        /// Requires authenticated user JWT and company ownership verification server-side.
        /// </summary>
        public async Task<ApiResponse<object>> RegisterCompanyIdentityAsync(
            string companyId,
            string tallyGuid,
            string dataPath,
            string sourceId,
            bool switchMainPath = false
        )
        {
            try
            {
                AddAuthHeader();

                var requestBody = new Dictionary<string, object?>
                {
                    ["company_id"] = companyId,
                    ["tally_guid"] = tallyGuid,
                    ["data_path"] = dataPath,
                    ["source_id"] = sourceId,
                    ["switch_main_path"] = switchMainPath
                };

                var content = new StringContent(
                    JsonConvert.SerializeObject(requestBody),
                    Encoding.UTF8,
                    "application/json"
                );

                var response = await _httpClient.PostAsync(
                    $"{_supabaseUrl}/functions/v1/sync_company_identity",
                    content
                );

                var responseBody = await response.Content.ReadAsStringAsync();

                if (!response.IsSuccessStatusCode)
                {
                    return new ApiResponse<object>
                    {
                        Success = false,
                        Error = response.StatusCode == System.Net.HttpStatusCode.Unauthorized ? "unauthorized" : response.StatusCode.ToString(),
                        Message = responseBody
                    };
                }

                var result = JsonConvert.DeserializeObject<ApiResponse<object>>(responseBody);
                return result ?? new ApiResponse<object> { Success = true, Message = responseBody };
            }
            catch (Exception ex)
            {
                return new ApiResponse<object>
                {
                    Success = false,
                    Error = "network_error",
                    Message = ex.Message
                };
            }
        }

        /// <summary>
        /// Fetch the latest synced voucher_date for a company from Supabase.
        /// Used before switching active DataPath to warn if an older backup copy is open.
        /// Returns null when the company has no cloud vouchers yet or on lookup error.
        /// </summary>
        public async Task<DateTime?> GetMaxVoucherDateAsync(string companyId)
        {
            try
            {
                if (!Guid.TryParse(companyId, out _)) return null;
                AddAuthHeader();
                var url = $"{_supabaseUrl}/rest/v1/vouchers?company_id=eq.{Uri.EscapeDataString(companyId)}&is_deleted=eq.false&select=voucher_date&order=voucher_date.desc&limit=1";
                using var response = await _httpClient.GetAsync(url);
                if (!response.IsSuccessStatusCode) return null;

                var body = await response.Content.ReadAsStringAsync();
                var rows = JsonConvert.DeserializeObject<List<Dictionary<string, object?>>>(body);
                var raw = rows != null && rows.Count > 0 && rows[0].TryGetValue("voucher_date", out var val)
                    ? val?.ToString()
                    : null;
                return DateTime.TryParse(raw, out var dt) ? dt.Date : null;
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ GetMaxVoucherDateAsync error: {ex.Message}");
                return null;
            }
        }

        /// <summary>
        /// Verify which candidate cloud company IDs actually exist under ownerId.
        /// Returns null on network/HTTP error so callers never purge local cache offline.
        /// </summary>
        public async Task<List<(string Id, DateTimeOffset? LastSyncAt)>?> GetExistingCloudCompaniesByIdsAsync(
            string ownerId,
            IReadOnlyList<string> candidateIds)
        {
            var validIds = candidateIds
                .Where(id => Guid.TryParse(id, out _))
                .Select(id => Guid.Parse(id).ToString())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();

            if (validIds.Count == 0)
                return new List<(string Id, DateTimeOffset? LastSyncAt)>();

            try
            {
                AddAuthHeader();
                var url = $"{_supabaseUrl}/rest/v1/companies?owner_id=eq.{Uri.EscapeDataString(ownerId)}&id=in.({string.Join(",", validIds)})&select=id,last_sync_at";
                using var response = await _httpClient.GetAsync(url);
                if (!response.IsSuccessStatusCode)
                    return null;

                var body = await response.Content.ReadAsStringAsync();
                var rows = JsonConvert.DeserializeObject<List<Newtonsoft.Json.Linq.JObject>>(body);
                if (rows == null) return null;

                var list = new List<(string Id, DateTimeOffset? LastSyncAt)>(rows.Count);
                foreach (var row in rows)
                {
                    var id = row["id"]?.ToString();
                    if (string.IsNullOrWhiteSpace(id)) continue;
                    DateTimeOffset? lastSync = null;
                    var rawSync = row["last_sync_at"]?.ToString();
                    if (!string.IsNullOrWhiteSpace(rawSync) && DateTimeOffset.TryParse(rawSync, out var dto))
                        lastSync = dto;
                    list.Add((id, lastSync));
                }
                return list;
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ GetExistingCloudCompaniesByIdsAsync error: {ex.Message}");
                return null;
            }
        }

        /// <summary>
        /// Sync a batch of data
        /// </summary>
        /// <summary>
        /// Sync a batch of data
        /// </summary>
        public async Task<ApiResponse<SyncResultDetails>> SyncDataAsync<T>(
            string companyId, 
            string dataType, 
            List<T> data, 
            string onConflict = "id")
        {
            // Map dataType to table name
            string tableName = dataType.ToLower();
            
            // These new master data tables use exact table names - check them FIRST
            var exactTableNames = new HashSet<string> {
                "ledger_groups", "cost_centres", "godowns", "stock_groups", "stock_categories",
                "currencies", "voucher_types", "units", "budgets", "budget_allocations",
                "bank_allocations", "bill_allocations", "gst_details", "price_lists", 
                "debit_credit_notes", "sales", "sales_items", "purchases", "purchase_items",
                "voucher_ledger_entries", "voucher_stock_entries"
            };
            
            if (!exactTableNames.Contains(tableName))
            {
                // Legacy mapping for old data types
                if (tableName.Contains("vouchers")) tableName = "vouchers";
                else if (tableName.Contains("ledgers")) tableName = "ledgers";
                else if (tableName.Contains("stock")) tableName = "stock_items";
            }
            
            // Convert company_id to UUID if it's a string name
            string companyUuid;
            if (Guid.TryParse(companyId, out var existingGuid))
            {
                companyUuid = existingGuid.ToString();
            }
            else
            {
                // Generate deterministic UUID from company name/id string
                companyUuid = GenerateDeterministicGuid(companyId).ToString();
            }

            // Explicit Log for Debugging
            SyncLogger.Log($"API CALL → table={tableName}, on_conflict={onConflict}, items={data.Count}");

            // Vouchers and voucher-derived tables share one id scheme (see CompanyScopedVoucherIdsAsync).
            bool companyScopedVoucherIds = tableName == "vouchers" || exactTableNames.Contains(tableName)
                ? await CompanyScopedVoucherIdsAsync(companyUuid)
                : false;

            // Assign company_id and convert to dictionary for Supabase
            var itemsWithCompanyId = new List<Dictionary<string, object>>();
            foreach (var item in data)
            {
                var json = JsonConvert.SerializeObject(item);
                var dict = JsonConvert.DeserializeObject<Dictionary<string, object>>(json);
                if (dict != null)
                {
                    dict["company_id"] = companyUuid;
                    if (!string.IsNullOrEmpty(_ownerId)) dict["owner_id"] = _ownerId;
                    
                    // =============================================
                    // VOUCHERS TABLE MAPPING
                    // Schema: id, company_id, voucher_number, voucher_type, voucher_date, party_name, 
                    //         party_ledger_id, narration, total_amount, grand_total, master_id, alter_id
                    // =============================================
                    if (tableName == "vouchers")
                    {
                        // Keep voucher_date as-is (correct column name)
                        // Keep total_amount as-is (correct column name)
                        // Keep party_name as-is (correct column name)

                        // Supabase `vouchers.vch_date` is NOT NULL, the model sends it as voucher_date
                        if (dict.ContainsKey("voucher_date") && !dict.ContainsKey("vch_date"))
                        {
                            dict["vch_date"] = dict["voucher_date"];
                        }
                        
                        // Remove nested data - will be synced separately to voucher_ledger_entries/voucher_stock_entries
                        dict.Remove("ledger_entries");
                        dict.Remove("inventory_entries");
                        if (item is Voucher voucher)
                        {
                            dict["tally_invoice_details"] = VoucherInvoiceXml.CloudPartyDetails(voucher.InvoiceDetails);
                        }
                        foreach (var optKey in new[]
                        {
                            "reference_number", "reference_date", "party_gstin", "company_gstin",
                            "bank_name", "bank_ifsc", "bank_account_number", "bank_instrument_number", "bank_instrument_date",
                            "effective_date", "eway_bill_number", "vehicle_number", "transporter_name",
                            "transporter_gstin", "transport_mode", "lr_number",
                            "irn", "irn_ack_no", "irn_ack_date", "irn_qr_code"
                        })
                        {
                            if (dict.TryGetValue(optKey, out var optVal) && (optVal == null || string.IsNullOrWhiteSpace(optVal.ToString())))
                                dict.Remove(optKey);
                        }

                        // Live vouchers uploaded from Tally must clear any stale soft-delete flag.
                        dict["is_deleted"] = false;
                        
                        // Generate deterministic UUID from voucher_id string
                        // This allows upsert to work correctly while maintaining UUID type in Supabase
                        if (dict.ContainsKey("voucher_id"))
                        {
                            string voucherId = dict["voucher_id"]?.ToString() ?? Guid.NewGuid().ToString();
                            dict["id"] = VoucherRowId(companyUuid, voucherId, companyScopedVoucherIds);
                        }
                        dict.Remove("voucher_id"); // Remove the string version
                    }
                    // =============================================
                    // LEDGERS TABLE MAPPING
                    // Schema: id, company_id, name, parent, ledger_type, opening_balance, current_balance,
                    //         gstin, email, phone, pan, master_id, alter_id
                    // =============================================
                    else if (tableName == "ledgers")
                    {
                        // Also protect retries of corrupt batches queued by older connectors.
                        string? Field(string key) => dict.TryGetValue(key, out var value) ? value?.ToString() : null;
                        if (!LedgerMasterXml.ValidIdentity(Field("name"), Field("id"),
                                Field("parent_group") ?? Field("parent"), Field("master_id"), Field("alter_id")))
                            return new ApiResponse<SyncResultDetails>
                            {
                                Success = false,
                                Error = "Incomplete ledger master blocked; refresh masters from Tally instead of uploading placeholders."
                            };
                        // Map parent_group -> parent (C# model uses ParentGroup, table uses parent)
                        if (dict.ContainsKey("parent_group"))
                        {
                            dict["parent"] = dict["parent_group"];
                            dict.Remove("parent_group");
                        }
                        
                        // Map ledger_group -> ledger_type
                        if (dict.ContainsKey("ledger_group"))
                        {
                            dict["ledger_type"] = dict["ledger_group"];
                            dict.Remove("ledger_group");
                        }
                        
                        // Tally ka closing balance dono columns me bhejo: web ke kuch screens
                        // current_balance padhte hain, kuch closing_balance (jo pehle 0 reh jaata tha).
                        if (dict.ContainsKey("closing_balance"))
                        {
                            dict["current_balance"] = dict["closing_balance"];
                        }
                        
                        // Ensure ID is a valid UUID (Tally GUIDs may not be valid UUIDs)
                        if (dict.ContainsKey("id"))
                        {
                            string ledgerId = dict["id"]?.ToString() ?? Guid.NewGuid().ToString();
                            // If it's not a valid UUID, generate deterministic one
                            if (!Guid.TryParse(ledgerId, out _))
                            {
                                dict["id"] = OwnerScopedGuid(ledgerId).ToString();
                            }
                        }
                        
                        // Upload alias, credit_period, credit_limit & extended party metadata
                        if (item is Ledger ledgerObj && ledgerObj.PartyDetails.Count > 0)
                        {
                            dict["tally_party_details"] = ledgerObj.PartyDetails;
                        }
                        else
                        {
                            dict["tally_party_details"] = null!;
                        }
                        // NOTE: address column now exists in ledgers table - DO NOT REMOVE
                    }
                    // =============================================
                    // STOCK ITEMS TABLE MAPPING
                    // Schema: id, company_id, name, unit, opening_stock, current_stock, rate,
                    //         master_id, alter_id, stock_group, hsn_code, gst_rate
                    // =============================================
                    else if (tableName == "stock_items")
                    {
                        // Map base_unit -> unit
                        if (dict.ContainsKey("base_unit"))
                        {
                            dict["unit"] = dict["base_unit"];
                            dict.Remove("base_unit");
                        }
                        
                        // Map opening_balance -> opening_stock
                        if (dict.ContainsKey("opening_balance"))
                        {
                            dict["opening_stock"] = dict["opening_balance"];
                            dict.Remove("opening_balance");
                        }
                        
                        // Map closing_balance -> current_stock
                        if (dict.ContainsKey("closing_balance"))
                        {
                            dict["current_stock"] = dict["closing_balance"];
                            dict.Remove("closing_balance");
                        }
                        
                        // Keep: stock_group, hsn_code, gst_rate (already match schema)
                        // Note: hsn_code uses snake_case which matches both model and DB
                        // Keep: opening_value, closing_value (stock valuation amounts)
                        
                        // Ensure ID is a valid UUID (Tally GUIDs may not be valid UUIDs)
                        if (dict.ContainsKey("id"))
                        {
                            string stockId = dict["id"]?.ToString() ?? Guid.NewGuid().ToString();
                            // If it's not a valid UUID, generate deterministic one
                            if (!Guid.TryParse(stockId, out _))
                            {
                                dict["id"] = OwnerScopedGuid(stockId).ToString();
                            }
                        }
                        
                        // Preserve alias, stock_category, additional_unit, alternate_unit_conversion,
                        // inward/outward totals, taxability and guarantee non-null jsonb columns.
                        if (!dict.ContainsKey("alternate_units") || dict["alternate_units"] == null)
                            dict["alternate_units"] = new Dictionary<string, object>();
                        if (!dict.ContainsKey("gst_details") || dict["gst_details"] == null)
                            dict["gst_details"] = new Dictionary<string, object>();
                        if (!dict.ContainsKey("raw_data") || dict["raw_data"] == null)
                            dict["raw_data"] = new Dictionary<string, object>();
                    }
                    // =============================================
                    // NEW MASTER DATA TABLES
                    // These use UPSERT on (company_id, name) composite key
                    // ID is auto-generated by Supabase via gen_random_uuid()
                    // =============================================
                    else if (exactTableNames.Contains(tableName))
                    {
                        // For master data tables, ensure ID is a valid UUID or let Supabase generate it
                        if (dict.ContainsKey("id"))
                        {
                            string itemId = dict["id"]?.ToString() ?? "";
                            if (!Guid.TryParse(itemId, out _))
                            {
                                // Generate deterministic UUID from the non-UUID ID string
                                dict["id"] = VoucherRowId(companyUuid, itemId, companyScopedVoucherIds);
                            }
                        }
                        
                        // For voucher-linked tables, convert voucher_id to UUID
                        if (dict.ContainsKey("voucher_id"))
                        {
                            string vId = dict["voucher_id"]?.ToString() ?? "";
                            if (!string.IsNullOrEmpty(vId) && !Guid.TryParse(vId, out _))
                            {
                                dict["voucher_id"] = VoucherRowId(companyUuid, vId, companyScopedVoucherIds);
                            }
                        }

                        // sales_items.sale_id / purchase_items.purchase_id are FK to
                        // sales.id / purchases.id, which the block above rewrites to a UUID.
                        foreach (var childKey in new[] { "sale_id", "purchase_id" })
                        {
                            if (!dict.ContainsKey(childKey)) continue;
                            string cId = dict[childKey]?.ToString() ?? "";
                            if (!string.IsNullOrEmpty(cId) && !Guid.TryParse(cId, out _))
                            {
                                dict[childKey] = VoucherRowId(companyUuid, cId, companyScopedVoucherIds);
                            }
                        }
                    }
                    
                    itemsWithCompanyId.Add(dict);
                }
            }

            // Perform Upsert
            // PostgREST batches need uniform keys. Omit unresolved HSN so a partial
            // Tally export cannot clear an existing code on conflict.
            var missingHsn = tableName == "stock_items"
                ? StockHsn.SplitMissing(itemsWithCompanyId) : null;
            var result = await UpsertAsync<object>(tableName, itemsWithCompanyId.Count > 0 ? itemsWithCompanyId : missingHsn!, onConflict);
            if (result.Success && itemsWithCompanyId.Count > 0 && missingHsn?.Count > 0)
                result = await UpsertAsync<object>(tableName, missingHsn, onConflict);
            if (!result.Success && result.Error != null && result.Error.Contains("42501"))
            {
                // friendly rewrite: raw PostgREST JSON confuses users
                result.Error = $"⛔ {tableName}: upload blocked (RLS) - company is owned by another account on cloud, or registration failed.";
            }
            
            return new ApiResponse<SyncResultDetails>
            {
                Success = result.Success,
                Message = result.Message,
                Error = result.Error,
                Details = new SyncResultDetails
                {
                    Total = data.Count,
                    Success = result.Success,
                    Count = result.Success ? data.Count : 0,
                    Failed = result.Success ? 0 : data.Count
                }
            };
        }

        /// <summary>
        /// Sync voucher line items (ledger entries and stock/inventory entries) to their respective tables
        /// </summary>
        public async Task<(int LedgerEntriesSynced, int StockEntriesSynced)> SyncVoucherEntriesAsync(
            string companyId, 
            List<Voucher> vouchers,
            bool requireComplete = false,
            Action<string, int, int>? progress = null)
        {
            int ledgerEntriesSynced = 0;
            int stockEntriesSynced = 0;
            
            try
            {
                // Convert company_id to UUID if it's a string name
                string companyUuid;
                if (Guid.TryParse(companyId, out var existingGuid))
                {
                    companyUuid = existingGuid.ToString();
                }
                else
                {
                    companyUuid = GenerateDeterministicGuid(companyId).ToString();
                }

                // Vouchers and voucher-derived tables share one id scheme (see CompanyScopedVoucherIdsAsync).
                bool companyScopedVoucherIds = await CompanyScopedVoucherIdsAsync(companyUuid);

                var batchVoucherRowIds = vouchers
                    .Select(v => VoucherRowId(companyUuid, v.VoucherId, companyScopedVoucherIds))
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToList();
                await DeleteByForeignKeyAsync("voucher_ledger_entries", "voucher_id", companyUuid, batchVoucherRowIds);
                await DeleteByForeignKeyAsync("voucher_stock_entries", "voucher_id", companyUuid, batchVoucherRowIds);

                // 1. Extract and sync Ledger Entries to voucher_ledger_entries
                var allLedgerEntries = new List<Dictionary<string, object>>();
                foreach (var voucher in vouchers)
                {
                    if (voucher.LedgerEntries != null && voucher.LedgerEntries.Count > 0)
                    {
                        int ledgerIdx = 0;
                        // Tally XML kabhi ek hi ledger line do baar deta hai (voucher phir bhi balance hota hai
                        // aur duplicate hataane pe hee debit=credit milta hai) -> identical lines ek hi baar bhejo.
                        var seenEntries = new HashSet<string>();
                        foreach (var entry in voucher.LedgerEntries)
                        {
                            if (!seenEntries.Add($"{entry.LedgerName}|{entry.Amount}|{entry.IsDebit}")) continue;
                            // Generate deterministic ID from voucher+ledger+index for uniqueness
                            string entryKey = $"{voucher.VoucherId}|ledger|{entry.LedgerName}|{ledgerIdx}";
                            var ledgerRow = new Dictionary<string, object>
                            {
                                ["id"] = VoucherRowId(companyUuid, entryKey, companyScopedVoucherIds),
                                ["company_id"] = companyUuid,
                                ["voucher_id"] = VoucherRowId(companyUuid, voucher.VoucherId, companyScopedVoucherIds),
                                ["ledger_name"] = entry.LedgerName ?? "",
                                ["amount"] = entry.Amount,
                                ["is_debit"] = entry.IsDebit
                            };
                            AddOwnerId(ledgerRow);
                            allLedgerEntries.Add(ledgerRow);
                            ledgerIdx++;
                        }
                    }
                }
                
                if (allLedgerEntries.Count > 0)
                {
                    progress?.Invoke("voucher ledger entries", 0, allLedgerEntries.Count);
                    SyncLogger.Log($"📝 Syncing {allLedgerEntries.Count} voucher ledger entries...");
                    // ~9k rows in one request blows Supabase's 8s statement timeout (57014), so send 100 at a time.
                    foreach (var batch in allLedgerEntries.Chunk(100))
                    {
                        var ledgerResult = await UpsertAsync<object>("voucher_ledger_entries", batch.ToList(), "id");
                        if (ledgerResult.Success) { ledgerEntriesSynced += batch.Length; progress?.Invoke("voucher ledger entries", ledgerEntriesSynced, allLedgerEntries.Count); }
                        else if (requireComplete) throw new InvalidOperationException($"Ledger entries upload failed: {ledgerResult.Error}");
                        else SyncLogger.Log($"⚠️ Ledger entries sync failed: {ledgerResult.Error}");
                    }
                }
                
                // 2. Extract and sync Inventory/Stock Entries to voucher_stock_entries
                var allStockEntries = new List<Dictionary<string, object>>();
                foreach (var voucher in vouchers)
                {
                    if (voucher.InventoryEntries != null && voucher.InventoryEntries.Count > 0)
                    {
                        int stockIdx = 0;
                        foreach (var entry in voucher.InventoryEntries)
                        {
                            bool isInward = voucher.VoucherType.Contains("Purchase", StringComparison.OrdinalIgnoreCase);
                            
                            // Generate deterministic ID from voucher+item+index for uniqueness
                            string entryKey = $"{voucher.VoucherId}|stock|{entry.StockItemName}|{stockIdx}";
                            var stockRow = new Dictionary<string, object>
                            {
                                ["id"] = VoucherRowId(companyUuid, entryKey, companyScopedVoucherIds),
                                ["company_id"] = companyUuid,
                                ["voucher_id"] = VoucherRowId(companyUuid, voucher.VoucherId, companyScopedVoucherIds),
                                ["stock_item_name"] = entry.StockItemName ?? "",
                                ["quantity"] = entry.Quantity,
                                ["rate"] = entry.Rate,
                                ["amount"] = entry.Amount,
                                ["unit"] = entry.Unit ?? "",
                                ["hsn_code"] = entry.HsnCode ?? "",
                                ["is_inward"] = isInward,
                                ["discount_percent"] = entry.DiscountPercent,
                                ["tax_rate"] = entry.InvoiceTaxRate ?? entry.TaxRate ?? 0m
                            };
                            if (entry.BilledQuantity.HasValue) stockRow["billed_quantity"] = entry.BilledQuantity.Value;
                            if (entry.ActualQuantity.HasValue) stockRow["actual_quantity"] = entry.ActualQuantity.Value;
                            if (!string.IsNullOrWhiteSpace(entry.BilledUnit)) stockRow["billed_unit"] = entry.BilledUnit;
                            if (!string.IsNullOrWhiteSpace(entry.ActualUnit)) stockRow["actual_unit"] = entry.ActualUnit;
                            if (!string.IsNullOrWhiteSpace(entry.GodownName)) stockRow["godown_name"] = entry.GodownName;
                            if (!string.IsNullOrWhiteSpace(entry.BatchName)) stockRow["batch_name"] = entry.BatchName;
                            if (!string.IsNullOrWhiteSpace(entry.Taxability)) stockRow["taxability"] = entry.Taxability;
                            if (entry.CgstRate.HasValue) stockRow["cgst_rate"] = entry.CgstRate.Value;
                            if (entry.SgstRate.HasValue) stockRow["sgst_rate"] = entry.SgstRate.Value;
                            if (entry.IgstRate.HasValue) stockRow["igst_rate"] = entry.IgstRate.Value;
                            if (entry.CessRate.HasValue) stockRow["cess_rate"] = entry.CessRate.Value;
                            if (entry.CessAmount.HasValue) stockRow["cess_amount"] = entry.CessAmount.Value;
                            if (!string.IsNullOrWhiteSpace(entry.CostCentre)) stockRow["cost_centre"] = entry.CostCentre;
                            if (!string.IsNullOrWhiteSpace(entry.ItemDescription))
                            {
                                stockRow["item_description"] = entry.ItemDescription;
                            }
                            stockRow["gst_details"] = new Dictionary<string, object>();
                            // raw_data is NOT NULL in Supabase (default '{}'), so mixed batches must never emit null.
                            var rawStockMeta = new Dictionary<string, string>
                            {
                                ["line_index"] = stockIdx.ToString(System.Globalization.CultureInfo.InvariantCulture)
                            };
                            if (entry.MrpRate is > 0m) rawStockMeta["mrp_rate"] = entry.MrpRate.Value.ToString(System.Globalization.CultureInfo.InvariantCulture);
                            if (!string.IsNullOrWhiteSpace(entry.ItemDescription)) rawStockMeta["description"] = entry.ItemDescription;
                            if (!string.IsNullOrWhiteSpace(entry.MfgDate)) rawStockMeta["mfg_date"] = entry.MfgDate;
                            if (!string.IsNullOrWhiteSpace(entry.ExpiryDate)) rawStockMeta["expiry_date"] = entry.ExpiryDate;
                            if (!string.IsNullOrWhiteSpace(entry.TrackingNumber)) rawStockMeta["tracking_number"] = entry.TrackingNumber;
                            if (!string.IsNullOrWhiteSpace(entry.OrderNumber)) rawStockMeta["order_number"] = entry.OrderNumber;
                            if (!string.IsNullOrWhiteSpace(entry.CostCentre)) rawStockMeta["cost_centre"] = entry.CostCentre;
                            if (entry.PrintFields != null)
                                foreach (var pair in entry.PrintFields)
                                    rawStockMeta["print_" + pair.Key] = pair.Value;
                            stockRow["raw_data"] = rawStockMeta;
                            AddOwnerId(stockRow);
                            allStockEntries.Add(stockRow);
                            stockIdx++;
                        }
                    }
                }
                
                if (allStockEntries.Count > 0)
                {
                    progress?.Invoke("voucher stock entries", 0, allStockEntries.Count);
                    SyncLogger.Log($"📦 Syncing {allStockEntries.Count} voucher stock entries...");
                    foreach (var batch in allStockEntries.Chunk(100))
                    {
                        var stockResult = await UpsertAsync<object>("voucher_stock_entries", batch.ToList(), "id");
                        if (stockResult.Success) { stockEntriesSynced += batch.Length; progress?.Invoke("voucher stock entries", stockEntriesSynced, allStockEntries.Count); }
                        else if (requireComplete) throw new InvalidOperationException($"Stock entries upload failed: {stockResult.Error}");
                        else SyncLogger.Log($"⚠️ Stock entries sync failed: {stockResult.Error}");
                    }
                }
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"❌ SyncVoucherEntriesAsync error: {ex.Message}");
                if (requireComplete) throw;
            }
            
            return (ledgerEntriesSynced, stockEntriesSynced);
        }

        /// <summary>
        /// Get all application settings from app_settings table
        /// </summary>
        public async Task<Dictionary<string, string>> GetAppSettingsAsync()
        {
            try
            {
                AddAuthHeader();
                var url = $"{_supabaseUrl}/rest/v1/app_settings?select=key,value";
                var response = await _httpClient.GetStringAsync(url);
                var items = JsonConvert.DeserializeObject<List<Dictionary<string, string>>>(response);
                
                var settings = new Dictionary<string, string>();
                if (items != null)
                {
                    foreach (var item in items)
                    {
                        if (item.ContainsKey("key") && item.ContainsKey("value"))
                        {
                            settings[item["key"]] = item["value"];
                        }
                    }
                }
                return settings;
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ GetAppSettingsAsync error: {ex.Message}");
                return new Dictionary<string, string>();
            }
        }

        /// <summary>
        /// Get metadata value from Supabase
        /// </summary>
        public async Task<string?> GetMetadataAsync(string companyId, string key)
        {
            try
            {
                AddAuthHeader();
                var url = $"{_supabaseUrl}/rest/v1/sync_metadata?company_id=eq.{companyId}&sync_key=eq.{key}&select=sync_value";
                var response = await _httpClient.GetStringAsync(url);
                var items = JsonConvert.DeserializeObject<List<Dictionary<string, string>>>(response);
                return items != null && items.Count > 0 ? items[0]["sync_value"] : null;
            }
            catch { return null; }
        }

        /// <summary>
        /// Set metadata value in Supabase
        /// </summary>
        public async Task SetMetadataAsync(string companyId, string key, string value)
        {
            try
            {
                var payload = new { company_id = companyId, sync_key = key, sync_value = value };
                await UpsertAsync<object>("sync_metadata", payload, "company_id,sync_key");
            }
            catch { }
        }

        /// <summary>
        /// Get maximum ALTERID from a table for incremental sync
        /// This allows us to fetch only records modified after last sync
        /// </summary>
        public async Task<long> GetMaxAlterIdAsync(string companyId, string tableName)
        {
            try
            {
                AddAuthHeader();
                // alter_id is TEXT in the schema, so a plain desc sort ranks "99999" above "105426"
                // and every sync re-fetches the same vouchers. Inside one digit count text order
                // equals numeric order, and more digits always means a bigger number, so the
                // longest length that still has rows holds the true max.
                for (int digits = 10; digits >= 1; digits--)
                {
                    var url = $"{_supabaseUrl}/rest/v1/{tableName}?company_id=eq.{companyId}" +
                              (tableName == "vouchers" ? TallyHistoryPeriod.CloudFilter : "") +
                              $"&alter_id=match.%5E%20%2A%5B0-9%5D%7B{digits}%7D%24&select=alter_id&order=alter_id.desc&limit=1";
                    var page = await _httpClient.GetStringAsync(url);
                    var found = JsonConvert.DeserializeObject<List<Dictionary<string, object>>>(page);
                    if (found == null || found.Count == 0) continue;
                    if (found[0].TryGetValue("alter_id", out var raw) && raw != null &&
                        long.TryParse(raw.ToString()!.Trim(), out long maxId))
                    {
                        SyncLogger.Log($"[DEBUG] {tableName} max alter_id = {maxId}");
                        return maxId;
                    }
                }
                SyncLogger.Log($"[DEBUG] {tableName} max alter_id = 0 (no data or null found)");
                return 0; // No records yet, start from beginning
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ GetMaxAlterIdAsync error: {ex.Message}");
                return 0;
            }
        }

        // Older parsers uploaded CMPINFO/LEDGER counters as random Unknown/zero rows.
        // Such rows prove the master snapshot is incomplete, even if one newer ledger
        // already advanced ALTERID. Recover masters independently of voucher history.
        private static string LedgerPlaceholderFilter(string companyId) =>
            $"company_id=eq.{Uri.EscapeDataString(companyId)}&name=eq.Unknown&parent=is.null" +
            "&master_id=is.null&alter_id=is.null&opening_balance=eq.0&current_balance=eq.0&is_deleted=eq.false";

        public async Task<bool> LedgerMasterRepairRequiredAsync(string companyId)
        {
            AddAuthHeader();
            using var response = await _httpClient.GetAsync($"{_supabaseUrl}/rest/v1/ledgers?{LedgerPlaceholderFilter(companyId)}&select=id&limit=1");
            response.EnsureSuccessStatusCode();
            return Newtonsoft.Json.Linq.JArray.Parse(await response.Content.ReadAsStringAsync()).Count > 0;
        }

        /// <summary>Call only after a complete validated master snapshot was uploaded.</summary>
        public async Task RetireLedgerPlaceholdersAsync(string companyId)
        {
            AddAuthHeader();
            using var request = new HttpRequestMessage(HttpMethod.Patch,
                $"{_supabaseUrl}/rest/v1/ledgers?{LedgerPlaceholderFilter(companyId)}")
            {
                Content = new StringContent("{\"is_deleted\":true}", Encoding.UTF8, "application/json")
            };
            using var response = await _httpClient.SendAsync(request);
            response.EnsureSuccessStatusCode();
        }

        /// <summary>
        /// Email of the account that owns this company on cloud (friendly 42501 errors).
        /// Null if company not found or owned by nobody.
        /// </summary>
        public async Task<string?> GetCompanyOwnerEmailAsync(string companyId)
        {
            try
            {
                AddAuthHeader();
                var payload = JsonConvert.SerializeObject(new { p_company_id = companyId });
                var content = new StringContent(payload, Encoding.UTF8, "application/json");
                using var request = new HttpRequestMessage(HttpMethod.Post, $"{_supabaseUrl}/rest/v1/rpc/get_company_owner_email")
                {
                    Content = content
                };
                var response = await _httpClient.SendAsync(request);
                var body = await response.Content.ReadAsStringAsync();
                if (!response.IsSuccessStatusCode) return null;
                return JsonConvert.DeserializeObject<string>(body);
            }
            catch
            {
                return null;
            }
        }

        /// <summary>License plan/status for the logged-in user (null when not logged in or unreachable).</summary>
        public async Task<LicenseInfo?> GetLicenseInfoAsync()
        {
            if (string.IsNullOrEmpty(_ownerId)) return null;
            try
            {
                AddAuthHeader();
                var payload = JsonConvert.SerializeObject(new { p_user_id = _ownerId });
                var content = new StringContent(payload, Encoding.UTF8, "application/json");
                using var request = new HttpRequestMessage(HttpMethod.Post, $"{_supabaseUrl}/rest/v1/rpc/validate_user_license")
                {
                    Content = content
                };
                var response = await _httpClient.SendAsync(request);
                if (!response.IsSuccessStatusCode) return null;
                var rows = JsonConvert.DeserializeObject<List<LicenseInfo>>(await response.Content.ReadAsStringAsync());
                return rows != null && rows.Count > 0 ? rows[0] : null;
            }
            catch
            {
                return null;
            }
        }

        /// <summary>
        /// Authoritative license validation for the PC Connector.
        /// Calls the server-side validate_user_license RPC (server clock, never the local PC clock).
        /// Distinguishes a real licence outcome from a network failure so the UI can show
        /// "Network Verification Failed" separately from "Licence Expired".
        /// </summary>
        public async Task<LicenseResult> GetLicenseValidationAsync()
        {
            var notAvailable = new LicenseResult
            {
                Allowed = false,
                Status = LicenseStatus.NetworkError,
                IsNetworkError = true,
                Message = "License server unreachable",
                DisplayTitle = "Licence Verification Temporarily Unavailable",
                DisplayMessage = "Verification could not complete after retries. Sync is paused; your licence has not been marked expired. Please retry.",
                DisplayAction = "Refresh License Status"
            };

            var auth = App.AuthService;
            var session = auth?.CurrentSession;
            var owner = _ownerId;
            if (auth == null || session == null || string.IsNullOrEmpty(owner) || session.UserId != owner)
                return SignInRequired();

            HttpResponseMessage? response = null;
            try
            {
                response = await LicenseRequestRetry.ValidateAsync(auth, owner,
                    (token, ct) => PostValidateLicenseAsync(owner, token, ct));
                if (response == null)
                {
                    if (!ReferenceEquals(auth.CurrentSession, session) || string.IsNullOrEmpty(session.RefreshToken))
                        return SignInRequired();
                    notAvailable.DisplayMessage = "Session refresh unavailable. Sync paused. Retry without signing out.";
                    return notAvailable;
                }
                if (!ReferenceEquals(auth.CurrentSession, session) || _ownerId != owner) return SignInRequired();
                SetUserToken(session.AccessToken);

                // Network / transport failure -> distinct from licence expiry
                if (!response.IsSuccessStatusCode)
                {
                    SyncLogger.Log($"[License] validate_user_license HTTP {(int)response.StatusCode}");
                    notAvailable.Message = $"Server returned {(int)response.StatusCode}";
                    if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
                        notAvailable.DisplayMessage = "Server rejected the refreshed session (401). Sync paused. Retry or sign in again.";
                    return notAvailable;
                }

                var json = await response.Content.ReadAsStringAsync();
                if (!ReferenceEquals(session, auth.CurrentSession) || owner != _ownerId) return SignInRequired();
                var rows = JsonConvert.DeserializeObject<List<LicenseInfo>>(json) ?? new List<LicenseInfo>();
                var lic = rows.Count > 0 ? rows[0] : null;

                if (lic == null)
                {
                    return new LicenseResult
                    {
                        Allowed = false,
                        Status = LicenseStatus.NoLicense,
                        Message = "No licence row",
                        DisplayTitle = "No Active Licence Found",
                        DisplayMessage = "No valid licence is associated with your account. Please contact the administrator or activate a licence.",
                        DisplayAction = "Refresh License Status"
                    };
                }

                return MapLicenseResult(lic);
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"[License] validate_user_license exception: {ex.GetType().Name}: {ex.GetBaseException().Message}");
                notAvailable.Message = ex.Message;
                return notAvailable;
            }
            finally { response?.Dispose(); }
        }

        private static LicenseResult SignInRequired() => new LicenseResult
        {
            Allowed = false, Status = LicenseStatus.SignInRequired,
            Message = "Sign-in required",
            DisplayTitle = "Sign in again",
            DisplayMessage = "Your session is no longer valid. Sign in again to resume sync. Your licence has not been marked expired.",
            DisplayAction = "Sign in again"
        };

        private async Task<HttpResponseMessage> PostValidateLicenseAsync(string owner, string token, System.Threading.CancellationToken ct)
        {
            var payload = JsonConvert.SerializeObject(new { p_user_id = owner });
            using var request = new HttpRequestMessage(HttpMethod.Post, $"{_supabaseUrl}/rest/v1/rpc/validate_user_license")
            {
                Content = new StringContent(payload, Encoding.UTF8, "application/json")
            };
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            return await _httpClient.SendAsync(request, ct);
        }

        private static LicenseResult MapLicenseResult(LicenseInfo lic)
        {
            var result = new LicenseResult
            {
                PlanName = lic.PlanName,
                ExpiryDate = lic.ExpiryDate,
                DaysLeft = lic.DaysLeft,
                Message = lic.Status ?? "unknown"
            };

            bool isTrial = !string.IsNullOrWhiteSpace(lic.PlanName)
                && lic.PlanName.IndexOf("trial", StringComparison.OrdinalIgnoreCase) >= 0;

            switch ((lic.Status ?? "").ToLowerInvariant())
            {
                case "trial":
                case "active":
                    result.Allowed = true;
                    result.Status = isTrial ? LicenseStatus.TrialActive : LicenseStatus.Active;
                    result.Message = $"Active · {lic.DaysLeft} days left";
                    result.DisplayTitle = isTrial ? "Free Trial Active" : "Licence Active";
                    result.DisplayMessage = isTrial
                        ? $"Your free trial is active. {lic.DaysLeft} day(s) remaining."
                        : $"Your licence is active. {lic.DaysLeft} day(s) remaining.";
                    result.DisplayAction = "Refresh License Status";
                    break;

                case "expired":
                    result.Allowed = false;
                    result.Status = LicenseStatus.Expired;
                    result.Message = $"Expired · {lic.ExpiryDate:dd MMM yyyy}";
                    result.DisplayTitle = isTrial ? "Your Free Trial Has Expired" : "Licence Expired";
                    result.DisplayMessage = isTrial
                        ? "Your 30-day free trial has ended. Upgrade or contact the administrator to continue syncing your Tally data."
                        : "Your licence has expired. Please renew or contact the administrator to restore synchronisation.";
                    result.DisplayAction = "Refresh License Status";
                    break;

                case "blocked":
                case "revoked":
                case "cancelled":
                    result.Allowed = false;
                    result.Status = LicenseStatus.Revoked;
                    result.Message = "Access revoked";
                    result.DisplayTitle = "Licence Access Restricted";
                    result.DisplayMessage = "Access was revoked by the administrator. Contact support to restore it.";
                    break;

                case "suspended":
                    result.Allowed = false;
                    result.Status = LicenseStatus.Suspended;
                    result.Message = "Suspended";
                    result.DisplayTitle = "Licence Access Restricted";
                    result.DisplayMessage = "Your licence has been suspended. Please contact the administrator for assistance.";
                    result.DisplayAction = "Refresh License Status";
                    break;

                case "no_license":
                    result.Allowed = false;
                    result.Status = LicenseStatus.NoLicense;
                    result.Message = "No licence";
                    result.DisplayTitle = "No Active Licence Found";
                    result.DisplayMessage = "No valid licence is associated with your account. Please contact the administrator or activate a licence.";
                    result.DisplayAction = "Refresh License Status";
                    break;

                case "tally_mismatch":
                    result.Allowed = false;
                    result.Status = LicenseStatus.TallyMismatch;
                    result.Message = "Tally serial mismatch";
                    result.DisplayTitle = "Licence Access Restricted";
                    result.DisplayMessage = "Your licence is bound to a different Tally serial or account. Please contact support.";
                    result.DisplayAction = "Refresh License Status";
                    break;

                default:
                    result.Allowed = false;
                    result.Status = LicenseStatus.Unknown;
                    result.Message = $"Unknown status: {lic.Status}";
                    result.DisplayTitle = "Licence Verification Failed";
                    result.DisplayMessage = "Unable to determine your licence status. Please contact support.";
                    result.DisplayAction = "Refresh License Status";
                    break;
            }

            if (result.Allowed && !lic.Valid)
            {
                result.Allowed = false;
                result.Status = LicenseStatus.Unknown;
                result.DisplayTitle = "Licence Verification Failed";
                result.DisplayMessage = "The server did not authorize subscription access. Please retry.";
            }
            return result;
        }

        /// <summary>
        /// Merged licence history for the logged-in user: trial activations, licence creations,
        /// extensions and payments. Read via the existing user_read_own_* RLS policies — no
        /// schema change required. Returned newest-first.
        /// </summary>
        public async Task<List<LicenseHistoryEntry>> GetLicenseHistoryAsync(string userId)
        {
            var history = new List<LicenseHistoryEntry>();
            try
            {
                AddAuthHeader();

                // 1. Licence rows from user_licenses (user_read_own)
                var licRows = await GetJsonRowsAsync(
                    $"user_licenses?user_id=eq.{userId}&order=created_at.asc" +
                    $"&select=id,plan_id,status,activation_date,expiry_date,license_key,created_at," +
                    $"plan:subscription_plans(name)");
                foreach (var r in licRows)
                {
                    var status = r["status"]?.ToString() ?? "";
                    var planName = ExtractPlanName(r);
                    history.Add(new LicenseHistoryEntry
                    {
                        EventType = status == "active" ? "license_activated" : $"license_{status}",
                        Title = status == "active" ? "Licence Activated" : $"Licence {status.Replace('_', ' ')}",
                        Description = $"Plan: {planName}",
                        CreatedAt = ParseDate(r, "created_at") ?? DateTime.MinValue,
                        PlanName = planName,
                        Status = status,
                        ExpiryDate = ParseDate(r, "expiry_date"),
                        Icon = "🪪",
                        Color = status == "active" ? "#0B8968" : "#DC2626"
                    });
                }

                // 2. Trial activations from trial_history (user_read_own_trials)
                var trialRows = await GetJsonRowsAsync(
                    $"trial_history?user_id=eq.{userId}&order=created_at.asc" +
                    $"&select=id,trial_start,trial_end,status,license_id,created_at");
                foreach (var r in trialRows)
                {
                    history.Add(new LicenseHistoryEntry
                    {
                        EventType = "trial_activated",
                        Title = "Free Trial Activated",
                        Description = "30-day free trial started",
                        CreatedAt = ParseDate(r, "trial_start") ?? ParseDate(r, "created_at") ?? DateTime.MinValue,
                        PlanName = "Trial",
                        Status = r["status"]?.ToString() ?? "trial",
                        ExpiryDate = ParseDate(r, "trial_end"),
                        Icon = "🎁",
                        Color = "#2563EB"
                    });
                }

                // 3. Paid purchases from payments (user_read_own_payments)
                var payRows = await GetJsonRowsAsync(
                    $"payments?user_id=eq.{userId}&order=created_at.asc" +
                    $"&select=id,plan_id,status,total_amount,created_at,paid_at,expires_at");
                foreach (var r in payRows)
                {
                    var status = r["status"]?.ToString() ?? "";
                    if (!status.Equals("paid", StringComparison.OrdinalIgnoreCase)) continue;
                    history.Add(new LicenseHistoryEntry
                    {
                        EventType = "license_purchased",
                        Title = "Licence Purchased",
                        Description = "Payment received",
                        CreatedAt = ParseDate(r, "paid_at") ?? ParseDate(r, "created_at") ?? DateTime.MinValue,
                        PlanName = "",
                        Status = "paid",
                        Amount = ParseDecimal(r, "total_amount"),
                        Icon = "💳",
                        Color = "#059669"
                    });
                }

                // 4. Licence lifecycle events from activity_logs (trial_activated, extended,
                // suspended, reactivated, etc.) — each event is its own row.
                var logRows = await GetJsonRowsAsync(
                    $"activity_logs?user_id=eq.{userId}&order=created_at.asc" +
                    $"&action=in.(trial_activated,license_created,license_extended," +
                    $"trial_extended,user_suspended,user_reactivated,license_reactivated," +
                    $"license_revoked)" +
                    $"&select=id,action,entity_type,entity_id,metadata,created_at");
                foreach (var r in logRows)
                {
                    var action = r["action"]?.ToString() ?? "";
                    var meta = r["metadata"] as Newtonsoft.Json.Linq.JObject;
                    var planName = meta?["plan"]?.ToString() ?? meta?["plan_name"]?.ToString() ?? "";
                    var days = meta?["days_added"]?.ToString() ?? meta?["duration"]?.ToString() ?? "";
                    var reason = meta?["reason"]?.ToString() ?? "";

                    var entry = new LicenseHistoryEntry
                    {
                        EventType = action,
                        CreatedAt = ParseDate(r, "created_at") ?? DateTime.MinValue,
                        PlanName = planName,
                        Status = action,
                        Icon = "📝",
                        Color = "#6B7280"
                    };

                    switch (action.ToLowerInvariant())
                    {
                        case "trial_activated":
                            entry.Title = "Free Trial Activated";
                            entry.Description = string.IsNullOrWhiteSpace(days)
                                ? "30-day free trial started"
                                : $"Free trial activated for {days} day(s)";
                            entry.Color = "#2563EB";
                            break;
                        case "license_created":
                        case "license_activated":
                            entry.Title = "Licence Created";
                            entry.Description = string.IsNullOrWhiteSpace(planName)
                                ? "New licence assigned"
                                : $"Licence assigned — Plan: {planName}";
                            entry.Color = "#0B8968";
                            break;
                        case "license_extended":
                        case "trial_extended":
                            entry.Title = "Licence Extended";
                            entry.Description = string.IsNullOrWhiteSpace(reason)
                                ? $"Extended by {days} day(s)"
                                : $"Extended by {days} day(s) — {reason}";
                            entry.Color = "#059669";
                            break;
                        case "user_suspended":
                            entry.Title = "Licence Suspended";
                            entry.Description = string.IsNullOrWhiteSpace(reason)
                                ? "Licence suspended by admin"
                                : $"Licence suspended — {reason}";
                            entry.Color = "#DC2626";
                            break;
                        case "user_reactivated":
                        case "license_reactivated":
                            entry.Title = "Licence Reactivated";
                            entry.Description = "Licence reactivated by admin";
                            entry.Color = "#0B8968";
                            break;
                        case "license_revoked":
                            entry.Title = "Licence Revoked";
                            entry.Description = "Licence revoked by admin";
                            entry.Color = "#DC2626";
                            break;
                        default:
                            entry.Title = action.Replace('_', ' ');
                            entry.Description = "Licence event recorded";
                            break;
                    }
                    history.Add(entry);
                }

                history.Sort((a, b) => b.CreatedAt.CompareTo(a.CreatedAt));
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"[LicenseHistory] {ex.Message}");
            }
            return history;
        }

        private async Task<List<Dictionary<string, object>>> GetJsonRowsAsync(string path)
        {
            AddAuthHeader();
            var url = $"{_supabaseUrl}/rest/v1/{path}";
            var response = await _httpClient.GetAsync(url);
            if (!response.IsSuccessStatusCode) return new List<Dictionary<string, object>>();
            var body = await response.Content.ReadAsStringAsync();
            return JsonConvert.DeserializeObject<List<Dictionary<string, object>>>(body)
                ?? new List<Dictionary<string, object>>();
        }

        private static DateTime? ParseDate(Dictionary<string, object> r, string key)
        {
            if (!r.TryGetValue(key, out var v) || v == null) return null;
            var s = v.ToString();
            if (string.IsNullOrWhiteSpace(s)) return null;
            return DateTime.TryParse(s, out var d) ? d : (DateTime?)null;
        }

        private static decimal? ParseDecimal(Dictionary<string, object> r, string key)
        {
            if (!r.TryGetValue(key, out var v) || v == null) return null;
            return decimal.TryParse(v.ToString(), out var d) ? d : (decimal?)null;
        }

        private static string ExtractPlanName(Dictionary<string, object> r)
        {
            if (r.TryGetValue("plan", out var p) && p != null)
            {
                var plan = p as Newtonsoft.Json.Linq.JObject;
                if (plan != null)
                {
                    var name = plan["name"]?.ToString();
                    if (!string.IsNullOrWhiteSpace(name)) return name;
                }
            }
            if (r.TryGetValue("plan_id", out var pid) && pid != null)
                return $"Plan {pid}";
            return "Unknown";
        }

        /// <summary>Fetch pending server pushes (web -> TallyLink channel).</summary>
        public async Task<List<PushQueueItem>> FetchPendingPushesAsync(string companyId)
        {
            var list = new List<PushQueueItem>();
            try
            {
                AddAuthHeader();
                var url = $"{_supabaseUrl}/rest/v1/tally_push_queue" +
                          $"?company_id=eq.{companyId}&status=eq.pending&order=created_at.asc&limit=20";
                var response = await _httpClient.GetAsync(url);
                if (!response.IsSuccessStatusCode) return list;
                var body = await response.Content.ReadAsStringAsync();
                var items = JsonConvert.DeserializeObject<List<PushQueueItem>>(body);
                if (items != null) list.AddRange(items);
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ Push queue fetch failed: {ex.Message}");
            }
            return list;
        }

        /// <summary>Ack a processed push (done/failed) so the web side sees the outcome.</summary>
        public async Task AckPushAsync(string pushId, string status, string? error)
        {
            try
            {
                AddAuthHeader();
                var patch = new Dictionary<string, object?>
                {
                    ["status"] = status,
                    ["error"] = error,
                    ["processed_at"] = DateTime.UtcNow.ToString("o"),
                    ["retry_count"] = status == "failed" ? 1 : 0
                };
                var json = JsonConvert.SerializeObject(patch);
                var content = new StringContent(json, Encoding.UTF8, "application/json");
                using var request = new HttpRequestMessage(HttpMethod.Patch,
                    $"{_supabaseUrl}/rest/v1/tally_push_queue?id=eq.{pushId}")
                {
                    Content = content
                };
                await _httpClient.SendAsync(request);
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ Push ack failed ({pushId}): {ex.Message}");
            }
        }

        /// <summary>
        /// P1 (LK parity): post Tally's voucher index as identity keys [{g,t,v,a}] -
        /// guid + type/number + alterId. Server backfills NULL-guid rows, then deletes every
        /// cloud voucher absent from the index by any identity. Returns purged count, -1 = safety skip.
        /// </summary>
        /// <summary>
        /// Which of these vouchers already exist in the cloud. Used to tell a genuinely new
        /// voucher (send its PDF) from a re-synced one (stay quiet).
        /// </summary>
        public async Task<HashSet<string>> GetExistingVoucherIdsAsync(string companyId, IReadOnlyCollection<Voucher> vouchers)
        {
            var existing = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (vouchers.Count == 0) return existing;

            try
            {
                bool companyScoped = await CompanyScopedVoucherIdsAsync(companyId);
                var byRowId = new Dictionary<Guid, string>();
                foreach (var voucher in vouchers)
                    byRowId[Guid.Parse(VoucherRowId(companyId, voucher.VoucherId, companyScoped))] = voucher.VoucherId;

                AddAuthHeader();
                var list = string.Join(",", byRowId.Keys.Select(id => id.ToString()));
                var response = await _httpClient.GetAsync(
                    $"{_supabaseUrl}/rest/v1/vouchers?company_id=eq.{companyId}&id=in.({list})&select=id");
                if (!response.IsSuccessStatusCode)
                {
                    SyncLogger.Log($"⚠️ GetExistingVoucherIds: HTTP {(int)response.StatusCode}");
                    return existing;
                }

                var rows = JsonConvert.DeserializeObject<List<Dictionary<string, object?>>>(
                    await response.Content.ReadAsStringAsync()) ?? new();
                foreach (var row in rows)
                {
                    if (row.TryGetValue("id", out var id) && id != null &&
                        Guid.TryParse(id.ToString(), out var rowId) && byRowId.TryGetValue(rowId, out var raw))
                    {
                        existing.Add(raw);
                    }
                }
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ GetExistingVoucherIds error: {ex.Message}");
            }
            return existing;
        }

        /// <summary>
        /// Voucher row count for a company. One request; PostgREST returns the total in Content-Range.
        /// </summary>
        public async Task<int> GetVoucherCountAsync(string companyId)
        {
            try
            {
                AddAuthHeader();
                using var request = new HttpRequestMessage(HttpMethod.Get,
                    $"{_supabaseUrl}/rest/v1/vouchers?company_id=eq.{companyId}{TallyHistoryPeriod.CloudFilter}&select=id&limit=1");
                request.Headers.Add("Prefer", "count=exact");
                var response = await _httpClient.SendAsync(request);
                if (!response.IsSuccessStatusCode)
                {
                    SyncLogger.Log($"⚠️ GetVoucherCount: HTTP {(int)response.StatusCode}");
                    return -1;
                }
                // PostgREST sends "Content-Range: 0-0/3998"; .NET sometimes keeps it on the
                // response instead of the content, so read both.
                string? rawRange = response.Content.Headers.TryGetValues("Content-Range", out var cv)
                    ? cv.FirstOrDefault()
                    : response.Headers.TryGetValues("Content-Range", out var rv) ? rv.FirstOrDefault() : null;
                if (rawRange != null && rawRange.Contains('/') &&
                    int.TryParse(rawRange.Split('/').Last(), out var total))
                {
                    return total;
                }
                SyncLogger.Log($"⚠️ GetVoucherCount: no usable Content-Range ({rawRange ?? "null"})");
                return -1;
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ GetVoucherCount error: {ex.Message}");
                return -1;
            }
        }

        /// <summary>Read a complete company-scoped identity snapshot; null means unsafe/incomplete.</summary>
        public async Task<List<CloudVoucherIdentity>?> GetVoucherIdentitySnapshotAsync(string companyId)
        {
            try
            {
                var before = await GetVoucherCountAsync(companyId);
                if (before < 0) return null;
                const int pageSize = 1000;
                var rows = new List<CloudVoucherIdentity>();
                var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                for (int offset = 0; ; offset = rows.Count)
                {
                    AddAuthHeader();
                    var url = $"{_supabaseUrl}/rest/v1/vouchers?company_id=eq.{Uri.EscapeDataString(companyId)}{TallyHistoryPeriod.CloudFilter}&select=id,guid,alter_id,is_deleted,party_name,voucher_number,voucher_type&order=id.asc&limit={pageSize}&offset={offset}";
                    using var response = await _httpClient.GetAsync(url);
                    if (!response.IsSuccessStatusCode) { SyncLogger.Log($"[Reconcile] Identity page failed: HTTP {(int)response.StatusCode}"); return null; }
                    var text = await response.Content.ReadAsStringAsync();
                    var page = Newtonsoft.Json.Linq.JArray.Parse(text);
                    foreach (var item in page)
                    {
                        var id = item["id"]?.ToString() ?? "";
                        if (string.IsNullOrWhiteSpace(id) || !seen.Add(id)) return null;
                        rows.Add(new CloudVoucherIdentity { Id = id, Guid = item["guid"]?.ToString(), AlterId = item["alter_id"]?.ToString(), IsDeleted = item["is_deleted"]?.Type == Newtonsoft.Json.Linq.JTokenType.Boolean ? item["is_deleted"]!.ToObject<bool>() : null, PartyName = item["party_name"]?.ToString(), VoucherNumber = item["voucher_number"]?.ToString(), VoucherType = item["voucher_type"]?.ToString() });
                    }
                    if (page.Count == 0 || rows.Count >= before) break;
                    if (rows.Count > 1000000) return null;
                }
                var after = await GetVoucherCountAsync(companyId);
                if (before != after || after != rows.Count) { SyncLogger.Log($"[Reconcile] Snapshot changed or incomplete: before={before}, rows={rows.Count}, after={after}"); return null; }
                return rows;
            }
            catch (Exception ex) { SyncLogger.Log($"[Reconcile] Identity snapshot failed: {ex.Message}"); return null; }
        }

        /// <summary>Soft-delete one unchanged, company-scoped voucher and verify the returned row.</summary>
        public async Task<bool> SoftDeleteReconciledVoucherAsync(string companyId, CloudVoucherIdentity voucher)
        {
            if (!Guid.TryParse(voucher.Id, out _) || string.IsNullOrWhiteSpace(voucher.Guid) || string.IsNullOrWhiteSpace(voucher.AlterId) || voucher.IsDeleted != false) return false;
            try
            {
                for (var attempt = 0; attempt < 2; attempt++)
                {
                    AddAuthHeader();
                    var url = $"{_supabaseUrl}/rest/v1/vouchers?company_id=eq.{Uri.EscapeDataString(companyId)}{TallyHistoryPeriod.CloudFilter}&id=eq.{Uri.EscapeDataString(voucher.Id)}&guid=eq.{Uri.EscapeDataString(voucher.Guid)}&alter_id=eq.{Uri.EscapeDataString(voucher.AlterId)}&is_deleted=eq.false&select=id,is_deleted";
                    using var request = new HttpRequestMessage(HttpMethod.Patch, url);
                    request.Headers.Add("Prefer", "return=representation");
                    request.Content = new StringContent("{\"is_deleted\":true}", Encoding.UTF8, "application/json");
                    using var response = await _httpClient.SendAsync(request);
                    if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized && attempt == 0 && TokenRefresher != null)
                    {
                        var token = await TokenRefresher();
                        if (!string.IsNullOrEmpty(token)) { SetUserToken(token); continue; }
                    }
                    if (!response.IsSuccessStatusCode) { SyncLogger.Log($"[Reconcile] Soft-delete failed for {voucher.Id}: HTTP {(int)response.StatusCode}"); return false; }
                    var rows = Newtonsoft.Json.Linq.JArray.Parse(await response.Content.ReadAsStringAsync());
                    return rows.Count == 1 && string.Equals(rows[0]?["id"]?.ToString(), voucher.Id, StringComparison.OrdinalIgnoreCase) && rows[0]?["is_deleted"]?.ToObject<bool>() == true;
                }
            }
            catch (Exception ex) { SyncLogger.Log($"[Reconcile] Soft-delete failed for {voucher.Id}: {ex.Message}"); }
            return false;
        }

        /// <summary>Restore wrongly soft-deleted, company-scoped vouchers and verify the returned count.</summary>
        public async Task<int> RestoreReconciledVouchersAsync(string companyId, IReadOnlyList<CloudVoucherIdentity> vouchers)
        {
            var valid = vouchers
                .Where(v => Guid.TryParse(v.Id, out _) && !string.IsNullOrWhiteSpace(v.Guid) && v.IsDeleted == true)
                .ToList();
            if (valid.Count == 0) return 0;

            int restoredCount = 0;
            foreach (var chunk in valid.Chunk(50))
            {
                var chunkIds = chunk.Select(v => v.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
                int chunkRestored = 0;
                try
                {
                    for (var attempt = 0; attempt < 2; attempt++)
                    {
                        AddAuthHeader();
                        var idList = string.Join(",", chunk.Select(v => Uri.EscapeDataString(v.Id)));
                        var url = $"{_supabaseUrl}/rest/v1/vouchers?company_id=eq.{Uri.EscapeDataString(companyId)}{TallyHistoryPeriod.CloudFilter}&id=in.({idList})&is_deleted=eq.true&select=id,is_deleted";
                        using var request = new HttpRequestMessage(HttpMethod.Patch, url);
                        request.Headers.Add("Prefer", "return=representation");
                        request.Content = new StringContent("{\"is_deleted\":false}", Encoding.UTF8, "application/json");
                        using var response = await _httpClient.SendAsync(request);
                        if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized && attempt == 0 && TokenRefresher != null)
                        {
                            var token = await TokenRefresher();
                            if (!string.IsNullOrEmpty(token)) { SetUserToken(token); continue; }
                        }
                        if (!response.IsSuccessStatusCode)
                        {
                            SyncLogger.Log($"[Reconcile] Restore chunk failed ({chunk.Length} rows): HTTP {(int)response.StatusCode}");
                            break;
                        }
                        var rows = Newtonsoft.Json.Linq.JArray.Parse(await response.Content.ReadAsStringAsync());
                        chunkRestored = rows.Count(r =>
                            chunkIds.Contains(r?["id"]?.ToString() ?? "")
                            && r?["is_deleted"]?.ToObject<bool>() == false);
                        if (chunkRestored != chunk.Length)
                            SyncLogger.Log($"[Reconcile] Restore chunk mismatch: expected {chunk.Length}, confirmed {chunkRestored}");
                        break;
                    }
                }
                catch (Exception ex)
                {
                    SyncLogger.Log($"[Reconcile] Restore chunk failed ({chunk.Length} rows): {ex.Message}");
                }
                restoredCount += chunkRestored;
            }
            return restoredCount;
        }

        public async Task<int> PurgeDeletedVouchersAsync(string companyId, List<VoucherIndexEntry> tallyIndex)
        {
            try
            {
                AddAuthHeader();
                var keys = tallyIndex
                    .Select(e => new
                    {
                        g = string.IsNullOrWhiteSpace(e.Guid) ? null : e.Guid.Trim(),
                        t = e.VoucherType,
                        v = e.VoucherNumber,
                        a = string.IsNullOrWhiteSpace(e.AlterId) ? null : e.AlterId.Trim()
                    })
                    .ToList();
                var payload = JsonConvert.SerializeObject(new { p_company_id = companyId, p_keys = keys });
                var content = new StringContent(payload, Encoding.UTF8, "application/json");
                using var request = new HttpRequestMessage(HttpMethod.Post, $"{_supabaseUrl}/rest/v1/rpc/purge_deleted_vouchers")
                {
                    Content = content
                };
                var response = await _httpClient.SendAsync(request);
                var body = await response.Content.ReadAsStringAsync();
                if (!response.IsSuccessStatusCode)
                {
                    SyncLogger.Log($"⚠️ PurgeDeletedVouchers failed ({(int)response.StatusCode}): {body}");
                    return 0;
                }
                return JsonConvert.DeserializeObject<int>(body);
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ PurgeDeletedVouchers error: {ex.Message}");
                return 0;
            }
        }

        /// <summary>
        /// LK parity (outstanding): full snapshot replace of party-wise outstanding for a
        /// company. Delete-then-upsert, so cleared/zero balances do not linger as stale rows.
        /// </summary>
        public async Task<ApiResponse<object>> ReplaceOutstandingsAsync(
            string companyId, List<(string LedgerName, decimal Amount, bool Receivable)> summaries)
        {
            var empty = new ApiResponse<object> { Success = true };
            if (summaries.Count == 0) return empty;

            try
            {
                AddAuthHeader();
                await _httpClient.DeleteAsync($"{_supabaseUrl}/rest/v1/outstanding_bills?company_id=eq.{companyId}");
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ Outstanding delete-then-insert delete failed: {ex.Message}");
            }

            var rows = summaries.Select(s =>
            {
                var r = new Dictionary<string, object?>
                {
                    ["id"] = GenerateDeterministicGuid(companyId + "|" + s.LedgerName).ToString(),
                    ["company_id"] = companyId,
                    ["ledger_name"] = s.LedgerName,
                    ["direction"] = s.Receivable ? "receivable" : "payable",
                    ["amount"] = s.Amount
                };
                if (!string.IsNullOrEmpty(_ownerId)) r["owner_id"] = _ownerId;
                return r;
            }).ToList();

            var result = await UpsertAsync<object>("outstanding_bills", rows, "id");
            if (!result.Success && result.Error != null)
                SyncLogger.Log($"⚠️ Outstanding upload failed: {result.Error}");
            else
                SyncLogger.Log($"Outstanding snapshot uploaded: {rows.Count} rows");
            return result;
        }

        /// <summary>
        /// P3: ask the server which (voucher_type, voucher_number) pairs from Tally's index are
        /// missing in cloud, so the client can re-fetch just those.
        /// </summary>
        public async Task<List<(string VoucherType, string VoucherNumber)>> FindMissingVouchersAsync(string companyId, List<VoucherIndexEntry> tallyIndex)
        {
            var missing = new List<(string VoucherType, string VoucherNumber)>();
            try
            {
                AddAuthHeader();
                var keys = tallyIndex
                    .Where(e => !string.IsNullOrWhiteSpace(e.VoucherType) && !string.IsNullOrWhiteSpace(e.VoucherNumber))
                    .Select(e => new { t = e.VoucherType, v = e.VoucherNumber })
                    .ToList();
                if (keys.Count == 0) return missing;

                var payload = JsonConvert.SerializeObject(new { p_company_id = companyId, p_keys = keys });
                var content = new StringContent(payload, Encoding.UTF8, "application/json");
                using var request = new HttpRequestMessage(HttpMethod.Post, $"{_supabaseUrl}/rest/v1/rpc/find_missing_vouchers")
                {
                    Content = content
                };
                var response = await _httpClient.SendAsync(request);
                var body = await response.Content.ReadAsStringAsync();
                if (!response.IsSuccessStatusCode)
                {
                    SyncLogger.Log($"⚠️ FindMissingVouchers failed ({(int)response.StatusCode}): {body}");
                    return missing;
                }

                var items = JsonConvert.DeserializeObject<List<Dictionary<string, string>>>(body) ?? new List<Dictionary<string, string>>();
                foreach (var it in items)
                {
                    if (it.TryGetValue("voucher_type", out var t) && it.TryGetValue("voucher_number", out var n) &&
                        !string.IsNullOrWhiteSpace(t) && !string.IsNullOrWhiteSpace(n))
                    {
                        missing.Add((t, n));
                    }
                }
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ FindMissingVouchers error: {ex.Message}");
            }
            return missing;
        }

        /// <summary>
        /// P2: register/verify this Tally serial against the logged-in user (server-side license
        /// guard). claim_result: owned | in_use | no_serial | no_auth | error.
        /// 'in_use' = another user account already holds this serial - caller must block sync.
        /// </summary>
        public async Task<(string Result, string? BoundUser)> TryClaimTallySerialAsync(string? tallySerial, string deviceId, string? deviceName)
        {
            try
            {
                AddAuthHeader();
                var payload = JsonConvert.SerializeObject(new { p_tally_serial = tallySerial ?? "", p_device_id = deviceId ?? "", p_device_name = deviceName ?? "" });
                var content = new StringContent(payload, Encoding.UTF8, "application/json");
                using var request = new HttpRequestMessage(HttpMethod.Post, $"{_supabaseUrl}/rest/v1/rpc/try_claim_tally_serial")
                {
                    Content = content
                };
                var response = await _httpClient.SendAsync(request);
                var body = await response.Content.ReadAsStringAsync();
                if (!response.IsSuccessStatusCode)
                {
                    SyncLogger.Log($"⚠️ TryClaimTallySerial failed ({(int)response.StatusCode}): {body}");
                    return ("error", null);
                }

                return SerialDecision.Read(body, _ownerId);
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ TryClaimTallySerial error: {ex.Message}");
                return ("error", null);
            }
        }

        /// <summary>
        /// Get sync state for incremental sync
        /// </summary>
        public async Task<SyncStateInfo?> GetSyncStateAsync(string companyId, string dataType)
        {
            try
            {
                AddAuthHeader();
                // Fetch from sync_state table
                var request = new HttpRequestMessage(HttpMethod.Get, $"{_supabaseUrl}/rest/v1/sync_state?company_id=eq.{companyId}&data_type=eq.{dataType}&select=last_sync_at,last_alter_id,is_initial_sync_complete");
                var response = await _httpClient.SendAsync(request);
                
                if (!response.IsSuccessStatusCode) return null;

                var content = await response.Content.ReadAsStringAsync();
                var states = JsonConvert.DeserializeObject<List<SyncStateInfo>>(content); // Returns array
                return states != null && states.Count > 0 ? states[0] : null;
            }
            catch
            {
                return null;
            }
        }

        /// <summary>
        /// Generic Upsert to Supabase
        /// </summary>
        /// <summary>
        /// Deletes stale child rows owned by the vouchers/invoices in a batch before re-upserting,
        /// so voucher edits (removed lines, renamed ledgers/items, changed cheque numbers) leave no orphans.
        /// </summary>
        public async Task PruneVoucherChildRowsAsync(string companyId, string table, string fkColumn, IReadOnlyCollection<string> rawParentIds)
        {
            if (rawParentIds.Count == 0) return;
            string companyUuid = Guid.TryParse(companyId, out var existingGuid)
                ? existingGuid.ToString()
                : GenerateDeterministicGuid(companyId).ToString();
            bool companyScoped = await CompanyScopedVoucherIdsAsync(companyUuid);
            var resolvedIds = rawParentIds
                .Where(id => !string.IsNullOrWhiteSpace(id))
                .Select(id => Guid.TryParse(id, out _) ? id : VoucherRowId(companyUuid, id, companyScoped))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
            await DeleteByForeignKeyAsync(table, fkColumn, companyUuid, resolvedIds);
        }

        private async Task DeleteByForeignKeyAsync(string table, string fkColumn, string companyUuid, IReadOnlyList<string> ids)
        {
            if (ids.Count == 0) return;
            foreach (var chunk in ids.Chunk(40))
            {
                try
                {
                    var idList = string.Join(",", chunk.Select(Uri.EscapeDataString));
                    var url = $"{_supabaseUrl}/rest/v1/{table}?company_id=eq.{Uri.EscapeDataString(companyUuid)}&{fkColumn}=in.({idList})";
                    for (var attempt = 0; attempt < 2; attempt++)
                    {
                        AddAuthHeader();
                        using var request = new HttpRequestMessage(HttpMethod.Delete, url);
                        using var response = await _httpClient.SendAsync(request);
                        if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized && attempt == 0 && TokenRefresher != null)
                        {
                            var fresh = await TokenRefresher();
                            if (!string.IsNullOrWhiteSpace(fresh)) { SetUserToken(fresh); continue; }
                        }
                        if (!response.IsSuccessStatusCode)
                        {
                            var body = await response.Content.ReadAsStringAsync();
                            SyncLogger.Log($"⚠️ Child cleanup ({table}.{fkColumn}): HTTP {(int)response.StatusCode} {body}");
                        }
                        break;
                    }
                }
                catch (Exception ex)
                {
                    SyncLogger.Log($"⚠️ Child cleanup failed ({table}): {ex.Message}");
                }
            }
        }

        private async Task<ApiResponse<T>> UpsertAsync<T>(string table, object payload, string onConflict = "id")
        {
            try
            {
                AddAuthHeader();

                var json = PostgrestBatchSerializer.Serialize(payload);

                var content = new StringContent(json, Encoding.UTF8, "application/json");
                
                // Header for Upsert (Merge)
                content.Headers.Add("Prefer", "resolution=merge-duplicates,return=minimal");

                // PostgREST needs ?on_conflict=column_name for upsert to work correctly on non-primary-key unique constraints
                string url = $"{_supabaseUrl}/rest/v1/{table}?on_conflict={onConflict}";
                
                // Voucher payloads include customer billing and tax details.
                if (table == "vouchers") 
                {
                    SyncLogger.Log($"DEBUG UPLOAD VOUCHERS: {Encoding.UTF8.GetByteCount(json)} bytes");
                }
                
                var response = await _httpClient.PostAsync(url, content);

                // JWT expired mid-run: refresh once and resend the same payload.
                if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized && TokenRefresher != null)
                {
                    var fresh = await TokenRefresher();
                    if (!string.IsNullOrEmpty(fresh))
                    {
                        SetUserToken(fresh);
                        AddAuthHeader();
                        content = new StringContent(json, Encoding.UTF8, "application/json");
                        content.Headers.Add("Prefer", "resolution=merge-duplicates,return=minimal");
                        response = await _httpClient.PostAsync(url, content);
                        SyncLogger.Log($"[AUTH] token refreshed on 401, retried table={table}");
                    }
                }

                if (!response.IsSuccessStatusCode)
                {
                    var responseContent = await response.Content.ReadAsStringAsync();
                    return new ApiResponse<T>
                    {
                        Success = false,
                        Error = $"Supabase HTTP {(int)response.StatusCode}: {responseContent}"
                    };
                }

                return new ApiResponse<T> { Success = true, Message = "Sync successful" };
            }
            catch (Exception ex)
            {
                return new ApiResponse<T>
                {
                    Success = false,
                    Error = $"Request failed: {ex.GetBaseException().Message}"
                };
            }
        }

        // ============================================
        // TWO-WAY SYNC: Cloud -> Tally
        // ============================================

        /// <summary>
        /// Get pending transactions from cloud that need to be pushed to Tally
        /// </summary>
        public async Task<bool> InvoiceMastersReadyAsync(string companyId, string[] ids)
        {
            if (ids.Length == 0) return true;
            if (ids.Any(id=>!Guid.TryParseExact(id,"D",out _))) return false;
            try
            {
                AddAuthHeader();
                foreach (var batch in ids.Distinct().Chunk(50))
                {
                    var url = $"{_supabaseUrl}/rest/v1/pending_transactions?company_id=eq.{Uri.EscapeDataString(companyId)}" +
                        $"&id=in.({string.Join(",",batch)})&select=id,company_id,status,transaction_type";
                    var rows = JsonConvert.DeserializeObject<List<PendingTransaction>>(await _httpClient.GetStringAsync(url));
                    if (rows == null || !InvoiceMasters.Ready(companyId,batch,rows)) return false;
                }
                return true;
            }
            catch (Exception) { return false; } // A read failure leaves the invoice pending.
        }

        public async Task<List<PendingTransaction>> GetPendingTransactionsAsync(string companyId)
        {
            try
            {
                AddAuthHeader();
                var url = $"{_supabaseUrl}/rest/v1/pending_transactions?company_id=eq.{companyId}&status=eq.pending&order=created_at.asc";
                var response = await _httpClient.GetStringAsync(url);
                
                var transactions = JsonConvert.DeserializeObject<List<PendingTransaction>>(response);
                return transactions ?? new List<PendingTransaction>();
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ GetPendingTransactionsAsync error: {ex.Message}");
                return new List<PendingTransaction>();
            }
        }

        /// <summary>Atomically claim a pending row; only the connector that receives the row may import it.</summary>
        public async Task<bool> TryClaimPendingTransactionAsync(string companyId, string transactionId)
        {
            try
            {
                AddAuthHeader();
                var url = $"{_supabaseUrl}/rest/v1/pending_transactions?id=eq.{Uri.EscapeDataString(transactionId)}&company_id=eq.{Uri.EscapeDataString(companyId)}&status=eq.pending&select=id";
                using var request = new HttpRequestMessage(HttpMethod.Patch, url);
                request.Headers.Add("Prefer", "return=representation");
                request.Content = new StringContent("{\"status\":\"processing\"}", Encoding.UTF8, "application/json");
                using var response = await _httpClient.SendAsync(request);
                if (!response.IsSuccessStatusCode) return false;
                var rows = Newtonsoft.Json.Linq.JArray.Parse(await response.Content.ReadAsStringAsync());
                return rows.Count == 1 && string.Equals(rows[0]?["id"]?.ToString(), transactionId, StringComparison.Ordinal);
            }
            catch (Exception ex) { SyncLogger.Log($"⚠️ Pending transaction claim failed: {ex.Message}"); return false; }
        }

        /// <summary>
        /// Update pending transaction status after Tally sync attempt
        /// </summary>
        public async Task<bool> UpdatePendingTransactionStatusAsync(string transactionId, string status, string? tallyVoucherNumber = null, string? errorMessage = null, int? retryCount = null, Newtonsoft.Json.Linq.JObject? verifiedEdit = null)
        {
            try
            {
                AddAuthHeader();
                
                var updates = new Dictionary<string, object?>
                {
                    { "status", status }
                };
                if (retryCount.HasValue) updates["retry_count"] = retryCount.Value;
                if (verifiedEdit != null && status == "synced") updates["voucher_data"] = verifiedEdit;
                
                if (!string.IsNullOrEmpty(tallyVoucherNumber))
                {
                    updates["tally_voucher_number"] = tallyVoucherNumber;
                    updates["synced_at"] = DateTime.UtcNow.ToString("o");
                }
                
                if (!string.IsNullOrEmpty(errorMessage))
                {
                    updates["error_message"] = errorMessage;
                }
                
                var json = JsonConvert.SerializeObject(updates);
                var content = new StringContent(json, Encoding.UTF8, "application/json");
                
                var url = $"{_supabaseUrl}/rest/v1/pending_transactions?id=eq.{Uri.EscapeDataString(transactionId)}&select=id";
                
                var request = new HttpRequestMessage(HttpMethod.Patch, url)
                {
                    Content = content
                };
                request.Headers.Add("Prefer", "return=representation");
                
                using var response = await _httpClient.SendAsync(request);
                if (!response.IsSuccessStatusCode) return false;
                var rows = Newtonsoft.Json.Linq.JArray.Parse(await response.Content.ReadAsStringAsync());
                return rows.Count == 1 && string.Equals(rows[0]?["id"]?.ToString(), transactionId, StringComparison.Ordinal);
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ UpdatePendingTransactionStatusAsync error: {ex.Message}");
                return false;
            }
        }

        /// <summary>
        /// Best-effort sync of an updated ledger phone number back to cloud ledgers table.
        /// </summary>
        public async Task<bool> UpdateLedgerPhoneAsync(string companyId, string? ledgerId, string? ledgerName, string phone)
        {
            try
            {
                AddAuthHeader();
                string filter;
                if (Guid.TryParse(ledgerId, out var parsedId))
                {
                    filter = $"company_id=eq.{Uri.EscapeDataString(companyId)}&id=eq.{Uri.EscapeDataString(parsedId.ToString())}";
                }
                else if (!string.IsNullOrWhiteSpace(ledgerName))
                {
                    filter = $"company_id=eq.{Uri.EscapeDataString(companyId)}&name=eq.{Uri.EscapeDataString(ledgerName.Trim())}&is_deleted=not.is.true";
                }
                else
                {
                    return false;
                }

                var url = $"{_supabaseUrl}/rest/v1/ledgers?{filter}";
                var json = JsonConvert.SerializeObject(new { phone });
                using var request = new HttpRequestMessage(HttpMethod.Patch, url)
                {
                    Content = new StringContent(json, Encoding.UTF8, "application/json")
                };

                using var response = await _httpClient.SendAsync(request);
                if (!response.IsSuccessStatusCode)
                {
                    SyncLogger.Log($"⚠️ UpdateLedgerPhoneAsync HTTP {(int)response.StatusCode} for '{ledgerName ?? ledgerId}'");
                    return false;
                }
                return true;
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ UpdateLedgerPhoneAsync error: {ex.Message}");
                return false;
            }
        }

        // ============================================
        // VOUCHER DELETE DETECTION
        // ============================================

        /// <summary>
        /// Get all voucher IDs from cloud for a company
        /// </summary>
        public async Task<List<string>> GetCloudVoucherIdsAsync(string companyId)
        {
            try
            {
                AddAuthHeader();
                
                var url = $"{_supabaseUrl}/rest/v1/vouchers?company_id=eq.{companyId}&select=voucher_id";
                var response = await _httpClient.GetAsync(url);
                
                if (response.IsSuccessStatusCode)
                {
                    var content = await response.Content.ReadAsStringAsync();
                    var items = JsonConvert.DeserializeObject<List<Dictionary<string, object>>>(content);
                    return items?.Select(i => i["voucher_id"]?.ToString() ?? "").Where(id => !string.IsNullOrEmpty(id)).ToList() ?? new List<string>();
                }
                return new List<string>();
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ GetCloudVoucherIdsAsync error: {ex.Message}");
                return new List<string>();
            }
        }

        /// <summary>
        /// Mark vouchers as deleted (soft delete)
        /// </summary>
        public async Task<int> MarkVouchersAsDeletedAsync(string companyId, List<string> voucherIds)
        {
            if (voucherIds.Count == 0) return 0;

            try
            {
                AddAuthHeader();
                
                int deleted = 0;
                
                // Process in batches of 100
                foreach (var batch in voucherIds.Chunk(100))
                {
                    var idsParam = string.Join(",", batch.Select(id => $"\"{id}\""));
                    var url = $"{_supabaseUrl}/rest/v1/vouchers?company_id=eq.{companyId}&voucher_id=in.({idsParam})";
                    
                    var updates = new { is_deleted = true, deleted_at = DateTime.UtcNow.ToString("o") };
                    var json = JsonConvert.SerializeObject(updates);
                    var content = new StringContent(json, Encoding.UTF8, "application/json");
                    
                    var request = new HttpRequestMessage(HttpMethod.Patch, url) { Content = content };
                    var response = await _httpClient.SendAsync(request);
                    
                    if (response.IsSuccessStatusCode)
                    {
                        deleted += batch.Length;
                    }
                }
                
                return deleted;
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ MarkVouchersAsDeletedAsync error: {ex.Message}");
                return 0;
            }
        }

        /// <summary>
        /// Hard delete vouchers from cloud
        /// </summary>
        public async Task<int> DeleteVouchersAsync(string companyId, List<string> voucherIds)
        {
            if (voucherIds.Count == 0) return 0;

            try
            {
                AddAuthHeader();
                
                int deleted = 0;
                
                // Process in batches of 100
                foreach (var batch in voucherIds.Chunk(100))
                {
                    var idsParam = string.Join(",", batch.Select(id => $"\"{id}\""));
                    var url = $"{_supabaseUrl}/rest/v1/vouchers?company_id=eq.{companyId}&voucher_id=in.({idsParam})";
                    
                    var request = new HttpRequestMessage(HttpMethod.Delete, url);
                    var response = await _httpClient.SendAsync(request);
                    
                    if (response.IsSuccessStatusCode)
                    {
                        deleted += batch.Length;
                    }
                }
                
                return deleted;
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ DeleteVouchersAsync error: {ex.Message}");
                return 0;
            }
        }

        // ============================================
        // SYNC HISTORY METHODS
        // ============================================

        public async Task<CloudSyncOverview> GetCloudSyncOverviewAsync(System.Threading.CancellationToken ct = default)
        {
            using var timeout = System.Threading.CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(25));
            AddAuthHeader();
            try
            {
                return await new CloudSyncReader(_httpClient, _supabaseUrl, _ownerId ?? "").ReadAsync(timeout.Token);
            }
            catch (HttpRequestException error) when (error.StatusCode == System.Net.HttpStatusCode.Unauthorized && TokenRefresher != null)
            {
                var token = await TokenRefresher();
                if (string.IsNullOrWhiteSpace(token)) throw;
                SetUserToken(token);
                AddAuthHeader();
                return await new CloudSyncReader(_httpClient, _supabaseUrl, _ownerId ?? "").ReadAsync(timeout.Token);
            }
        }

        /// <summary>
        /// Start a new sync history record
        /// </summary>
        public async Task<string?> StartSyncHistoryAsync(string companyId, string syncType)
        {
            try
            {
                AddAuthHeader();
                
                var record = new Dictionary<string, object>
                {
                    ["company_id"] = companyId,
                    ["sync_type"] = syncType,
                    ["started_at"] = DateTime.UtcNow.ToString("o"),
                    ["status"] = "running"
                };
                AddOwnerId(record);
                
                var json = JsonConvert.SerializeObject(record);
                var content = new StringContent(json, Encoding.UTF8, "application/json");
                
                var request = new HttpRequestMessage(HttpMethod.Post, $"{_supabaseUrl}/rest/v1/sync_history")
                {
                    Content = content
                };
                request.Headers.Add("Prefer", "return=representation");
                
                var response = await _httpClient.SendAsync(request);
                if (response.IsSuccessStatusCode)
                {
                    var responseBody = await response.Content.ReadAsStringAsync();
                    var items = JsonConvert.DeserializeObject<List<Dictionary<string, object>>>(responseBody);
                    if (items != null && items.Count > 0 && items[0].ContainsKey("id"))
                    {
                        return items[0]["id"]?.ToString();
                    }
                }
                return null;
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ StartSyncHistoryAsync error: {ex.Message}");
                return null;
            }
        }

        /// <summary>
        /// Update sync history record with counts and status
        /// </summary>
        public async Task<bool> UpdateSyncHistoryAsync(
            string syncHistoryId, 
            string status,
            int? ledgersSynced = null,
            int? vouchersSynced = null,
            int? salesSynced = null,
            int? purchasesSynced = null,
            int? stockSynced = null,
            int? totalRecords = null,
            List<string>? voucherIds = null,
            string? errorMessage = null)
        {
            try
            {
                AddAuthHeader();
                
                var updates = new Dictionary<string, object>
                {
                    ["status"] = status
                };
                if (ledgersSynced.HasValue) updates["ledgers_synced"] = ledgersSynced.Value;
                if (vouchersSynced.HasValue) updates["vouchers_synced"] = vouchersSynced.Value;
                if (salesSynced.HasValue) updates["sales_synced"] = salesSynced.Value;
                if (purchasesSynced.HasValue) updates["purchases_synced"] = purchasesSynced.Value;
                if (stockSynced.HasValue) updates["stock_synced"] = stockSynced.Value;
                if (totalRecords.HasValue) updates["total_records"] = totalRecords.Value;
                
                if (status == "completed" || status == "failed" || status == "partial")
                {
                    updates["completed_at"] = DateTime.UtcNow.ToString("o");
                }
                
                if (voucherIds != null && voucherIds.Count > 0)
                {
                    // Store voucher IDs for rollback capability (limit to prevent huge arrays)
                    updates["voucher_ids"] = voucherIds.Take(10000).ToArray();
                }
                
                if (!string.IsNullOrEmpty(errorMessage))
                {
                    updates["error_message"] = errorMessage;
                }
                
                var json = JsonConvert.SerializeObject(updates);
                var content = new StringContent(json, Encoding.UTF8, "application/json");
                
                var url = $"{_supabaseUrl}/rest/v1/sync_history?id=eq.{syncHistoryId}";
                
                var request = new HttpRequestMessage(HttpMethod.Patch, url)
                {
                    Content = content
                };
                
                var response = await _httpClient.SendAsync(request);
                return response.IsSuccessStatusCode;
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ UpdateSyncHistoryAsync error: {ex.Message}");
                return false;
            }
        }

        /// <summary>
        /// Mark all 'running' syncs for a company as failed (used on app startup)
        /// </summary>
        public async Task FailRunningSyncsAsync(string companyId)
        {
            try
            {
                AddAuthHeader();
                
                var updates = new 
                { 
                    status = "failed", 
                    error_message = "App restarted/crashed during sync",
                    completed_at = DateTime.UtcNow.ToString("o")
                };
                
                var json = JsonConvert.SerializeObject(updates);
                var content = new StringContent(json, Encoding.UTF8, "application/json");
                
                var url = $"{_supabaseUrl}/rest/v1/sync_history?company_id=eq.{companyId}&status=eq.running";
                
                var request = new HttpRequestMessage(HttpMethod.Patch, url)
                {
                    Content = content
                };
                
                await _httpClient.SendAsync(request);
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ FailRunningSyncsAsync error: {ex.Message}");
            }
        }

        /// <summary>
        /// Every sync table has RLS `owner_id = auth.uid()`. Tally data has no owner, so the
        /// logged-in user is stamped on each row here - omitting it gets the insert rejected (42501).
        /// </summary>
        private void AddOwnerId(Dictionary<string, object> row)
        {
            if (!string.IsNullOrEmpty(_ownerId))
                row["owner_id"] = _ownerId;
        }

        /// <summary>
        /// Generate a deterministic GUID from a string using MD5 hash
        /// This ensures the same input always produces the same UUID
        /// </summary>
        /// <summary>
        /// Master rows are keyed per owner. Tally GUIDs repeat across accounts (demo companies),
        /// so a global deterministic id hits another owner's row and the upsert dies with RLS 403.
        /// </summary>
        private Guid OwnerScopedGuid(string raw) =>
            GenerateDeterministicGuid(string.IsNullOrEmpty(_ownerId) ? raw : $"{_ownerId}|{raw}");

        /// <summary>
        /// Voucher rows (and everything derived from a voucher: sales, entries) are keyed by
        /// md5(Tally GUID). That is global, so a company copied from another Tally company
        /// reuses the GUIDs, the upsert lands on the other owner's row and RLS kills the whole
        /// batch with 42501. New companies therefore key by company too. A company that already
        /// has rows keeps the old scheme - re-keying it would duplicate every voucher.
        /// </summary>
        private readonly Dictionary<string, bool> _voucherIdScheme = new();

        private async Task<bool> CompanyScopedVoucherIdsAsync(string companyUuid)
        {
            if (_voucherIdScheme.TryGetValue(companyUuid, out var cached)) return cached;

            bool scoped = true;
            try
            {
                AddAuthHeader();
                var url = $"{_supabaseUrl}/rest/v1/vouchers?company_id=eq.{companyUuid}&select=id,guid&limit=5";
                var response = await _httpClient.GetAsync(url);
                if (response.IsSuccessStatusCode)
                {
                    var rows = JsonConvert.DeserializeObject<List<CloudVoucherIdentity>>(
                        await response.Content.ReadAsStringAsync()) ?? new List<CloudVoucherIdentity>();
                    scoped = rows.Count == 0 ||
                             rows.All(r => r.Guid != null && r.Id == VoucherRowId(companyUuid, r.Guid, true));
                }
            }
            catch
            {
                // Network hiccup: assume the scheme the company already uses is unknown; the
                // upsert itself will report the real error.
            }

            _voucherIdScheme[companyUuid] = scoped;
            return scoped;
        }

        private static string VoucherRowId(string companyUuid, string raw, bool companyScoped) =>
            GenerateDeterministicGuid(companyScoped ? $"{companyUuid}|{raw}" : raw).ToString();

        private static Guid GenerateDeterministicGuid(string input)
        {
            using (var md5 = System.Security.Cryptography.MD5.Create())
            {
                byte[] hash = md5.ComputeHash(Encoding.UTF8.GetBytes(input));
                return new Guid(hash);
            }
        }

        public void Dispose()
        {
            _httpClient?.Dispose();
        }

        /// <summary>
        /// Fetch Telegram Chat ID for the current user
        /// </summary>
        public async Task<string?> GetTelegramChatIdAsync(string userId)
        {
            try
            {
                AddAuthHeader();
                var url = $"{_supabaseUrl}/rest/v1/user_profiles?id=eq.{userId}&select=telegram_chat_id";
                var response = await _httpClient.GetAsync(url);
                
                if (response.IsSuccessStatusCode)
                {
                    var content = await response.Content.ReadAsStringAsync();
                    var users = JsonConvert.DeserializeObject<List<dynamic>>(content);
                    if (users != null && users.Count > 0)
                    {
                        return users[0].telegram_chat_id?.ToString();
                    }
                }
                return null;
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ Failed to fetch Telegram Chat ID: {ex.Message}");
                return null;
            }
        }

        /// <summary>
        /// Only the WhatsApp account currently linked to this connector receives owner messages.
        /// </summary>
        public async Task<string?> GetConnectedWhatsAppNumberAsync()
        {
            try
            {
                using var helperClient = new HttpClient { Timeout = TimeSpan.FromSeconds(3) };
                using var statusResp = await helperClient.GetAsync($"{_whatsappHelperUrl}/status");
                if (statusResp.IsSuccessStatusCode)
                {
                    var statusJson = await statusResp.Content.ReadAsStringAsync();
                    var statusObj = Newtonsoft.Json.Linq.JObject.Parse(statusJson);
                    bool ready = (bool?)statusObj["ready"] == true;
                    string? connected = WhatsAppMessageFormatter.NormalizePhone((string?)statusObj["connectedPhone"]);
                    if (ready && !string.IsNullOrEmpty(connected))
                        return connected;
                }
            }
            catch
            {
                // Local QR helper not running
            }
            return null;
        }

        /// <summary>
        /// Lookup a party ledger's synced phone number from Supabase (ledgers.phone).
        /// </summary>
        public async Task<string?> GetPartyPhoneAsync(string companyId, string partyName)
        {
            if (string.IsNullOrWhiteSpace(companyId) || string.IsNullOrWhiteSpace(partyName))
                return null;

            try
            {
                AddAuthHeader();
                var url = $"{_supabaseUrl}/rest/v1/ledgers?company_id=eq.{Uri.EscapeDataString(companyId)}&name=eq.{Uri.EscapeDataString(partyName.Trim())}&is_deleted=not.is.true&select=phone&limit=2";
                var response = await _httpClient.GetAsync(url);

                if (response.IsSuccessStatusCode)
                {
                    var content = await response.Content.ReadAsStringAsync();
                    var rows = Newtonsoft.Json.Linq.JArray.Parse(content);
                    if (rows.Count == 1)
                    {
                        var extracted = WhatsAppMessageFormatter.ExtractPrimaryPhone((string?)rows[0]["phone"]);
                        if (!string.IsNullOrEmpty(extracted)) return extracted;
                    }
                }
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ Failed to fetch party phone for {partyName}: {ex.Message}");
            }
            return null;
        }

        /// <summary>
        /// Send Telegram notification through the authenticated Supabase Edge Function.
        /// The bot token stays server-side and the function only sends to this user's linked chat.
        /// </summary>
        public async Task<bool> SendTelegramNotificationAsync(string chatId, string message)
        {
            if (string.IsNullOrWhiteSpace(chatId) || string.IsNullOrWhiteSpace(message))
                return false;

            // Direct bot call first: the edge function returned HTTP 500 in the field.
            // shortcut: bot token ships in appsettings; remove the direct path once the edge function is stable.
            if (await SendTelegramDirectAsync(chatId, message)) return true;

            if (string.IsNullOrWhiteSpace(_userToken))
                return false;

            try
            {
                for (var attempt = 0; attempt < 2; attempt++)
                {
                    AddAuthHeader();
                    var payload = JsonConvert.SerializeObject(new { chat_id = chatId, message });
                    using var content = new StringContent(payload, Encoding.UTF8, "application/json");
                    using var response = await _httpClient.PostAsync(
                        $"{_supabaseUrl}/functions/v1/desktop-telegram-notify", content);

                    if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized && attempt == 0 && TokenRefresher != null)
                    {
                        var freshToken = await TokenRefresher();
                        if (!string.IsNullOrWhiteSpace(freshToken))
                        {
                            SetUserToken(freshToken);
                            continue;
                        }
                    }

                    if (!response.IsSuccessStatusCode)
                    {
                        SyncLogger.Log($"⚠️ Telegram notification service returned HTTP {(int)response.StatusCode}");
                        return false;
                    }

                    var body = await response.Content.ReadAsStringAsync();
                    var result = JsonConvert.DeserializeObject<Dictionary<string, bool>>(body);
                    return result != null && result.TryGetValue("sent", out var sent) && sent;
                }
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ Failed to send Telegram notification: {ex.Message}");
            }
            return false;
        }

        /// <summary>
        /// Send a WhatsApp notification via the local QR-authenticated WhatsApp Web helper.
        /// Mirrors SendTelegramNotificationAsync: converts HTML tags to WhatsApp formatting, never throws.
        /// </summary>
        public async Task<bool> SendWhatsAppNotificationAsync(string phone, string message)
        {
            if (string.IsNullOrWhiteSpace(phone) || string.IsNullOrWhiteSpace(message))
                return false;

            var formatted = WhatsAppMessageFormatter.ConvertHtmlToWhatsApp(message);
            return await SendWhatsAppDirectAsync(phone, formatted);
        }

        // Free WhatsApp Web notifier: posts directly to local Node/whatsapp-web.js QR helper (127.0.0.1:43001).
        private async Task<bool> SendWhatsAppDirectAsync(string phone, string message)
        {
            var digits = WhatsAppMessageFormatter.NormalizePhone(phone);
            if (string.IsNullOrEmpty(digits))
                return false;

            try
            {
                using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
                var payload = JsonConvert.SerializeObject(new { phone = digits, message, ownerCopy = true });
                using var content = new StringContent(payload, Encoding.UTF8, "application/json");
                using var response = await client.PostAsync($"{_whatsappHelperUrl}/send", content);
                if (response.IsSuccessStatusCode) return true;
                var errBody = await response.Content.ReadAsStringAsync();
                SyncLogger.Log($"⚠️ WhatsApp QR helper returned HTTP {(int)response.StatusCode}: {errBody}");
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ WhatsApp QR helper not reachable ({_whatsappHelperUrl}/qr): {ex.Message}");
            }
            return false;
        }

        /// <summary>
        /// Send a generated PDF document to WhatsApp via the local QR WhatsApp Web helper.
        /// Mirrors SendTelegramDocumentAsync: never throws to the caller.
        /// </summary>
        public async Task<bool> SendWhatsAppDocumentAsync(string phone, string filePath, string caption, bool ownerCopy = false)
        {
            var digits = WhatsAppMessageFormatter.NormalizePhone(phone);
            if (string.IsNullOrEmpty(digits) || string.IsNullOrWhiteSpace(filePath) || !File.Exists(filePath))
                return false;

            try
            {
                var bytes = await File.ReadAllBytesAsync(filePath);
                var payload = JsonConvert.SerializeObject(new
                {
                    phone = digits,
                    ownerCopy,
                    filename = Path.GetFileName(filePath),
                    caption = WhatsAppMessageFormatter.ConvertHtmlToWhatsApp(caption),
                    pdfBase64 = Convert.ToBase64String(bytes),
                    mimeType = "application/pdf",
                });
                using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
                using var content = new StringContent(payload, Encoding.UTF8, "application/json");
                using var response = await client.PostAsync($"{_whatsappHelperUrl}/send-document", content);
                var body = await response.Content.ReadAsStringAsync();
                if (response.IsSuccessStatusCode && JObject.Parse(body)["ok"] is JValue { Type: JTokenType.Boolean, Value: true })
                    return true;
                SyncLogger.Log($"⚠️ WhatsApp PDF send was not acknowledged (HTTP {(int)response.StatusCode}).");
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ Failed to send WhatsApp document ({_whatsappHelperUrl}/qr): {ex.Message}");
            }
            return false;
        }

        internal async Task<bool> RecordVoucherWhatsAppSentAsync(string companyId, string voucherId, DateTimeOffset sentAt)
        {
            if (string.IsNullOrWhiteSpace(_userToken) || !Guid.TryParse(companyId, out var companyGuid)
                || string.IsNullOrWhiteSpace(voucherId))
                return false;

            try
            {
                var scopedIds = await CompanyScopedVoucherIdsAsync(companyGuid.ToString());
                var rowId = VoucherRowId(companyGuid.ToString(), voucherId, scopedIds);
                var url = $"{_supabaseUrl}/rest/v1/vouchers?company_id=eq.{companyGuid}&id=eq.{rowId}&select=id";
                AddAuthHeader();
                using var request = new HttpRequestMessage(HttpMethod.Patch, url + "&whatsapp_sent_at=is.null")
                {
                    Content = new StringContent(JsonConvert.SerializeObject(new { whatsapp_sent_at = sentAt }),
                        Encoding.UTF8, "application/json")
                };
                request.Headers.Add("Prefer", "return=representation");
                using var response = await _httpClient.SendAsync(request);
                if (!response.IsSuccessStatusCode) return false;
                if (JArray.Parse(await response.Content.ReadAsStringAsync()).Count == 1) return true;

                // A repeated acknowledgment is complete if the same voucher is already marked.
                using var existing = await _httpClient.GetAsync(url + "&whatsapp_sent_at=not.is.null");
                return existing.IsSuccessStatusCode && JArray.Parse(await existing.Content.ReadAsStringAsync()).Count == 1;
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"WhatsApp sent status update failed: {ex.GetType().Name}");
                return false;
            }
        }

        /// <summary>
        /// Send a generated PDF to the user's linked Telegram chat through the edge function.
        /// The file is uploaded as multipart by the function; the caller deletes the local copy.
        /// </summary>
        public async Task<bool> SendTelegramDocumentAsync(string chatId, string filePath, string caption)
        {
            if (string.IsNullOrWhiteSpace(chatId) || string.IsNullOrWhiteSpace(filePath) || !File.Exists(filePath))
                return false;
            if (string.IsNullOrWhiteSpace(_userToken))
                return false;

            try
            {
                var bytes = await File.ReadAllBytesAsync(filePath);
                var payload = JsonConvert.SerializeObject(new
                {
                    chat_id = chatId,
                    document_base64 = Convert.ToBase64String(bytes),
                    filename = Path.GetFileName(filePath),
                    caption
                });

                AddAuthHeader();
                using var content = new StringContent(payload, Encoding.UTF8, "application/json");
                using var response = await _httpClient.PostAsync(
                    $"{_supabaseUrl}/functions/v1/desktop-telegram-notify", content);

                if (!response.IsSuccessStatusCode)
                {
                    var detail = await response.Content.ReadAsStringAsync();
                    SyncLogger.Log($"⚠️ Telegram document service returned HTTP {(int)response.StatusCode}: {detail}");
                    return false;
                }

                var body = await response.Content.ReadAsStringAsync();
                var result = JsonConvert.DeserializeObject<Dictionary<string, bool>>(body);
                return result != null && result.TryGetValue("sent", out var sent) && sent;
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"⚠️ Failed to send Telegram document: {ex.Message}");
                return false;
            }
        }

        /// <summary>
        /// Send straight to the Telegram Bot API when a bot token is configured locally.
        /// </summary>
        private async Task<bool> SendTelegramDirectAsync(string chatId, string message)
        {
            if (string.IsNullOrWhiteSpace(_telegramBotToken)) return false;

            try
            {
                var payload = JsonConvert.SerializeObject(new
                {
                    chat_id = chatId,
                    text = message,
                    parse_mode = "HTML",
                    disable_web_page_preview = true,
                });

                using var tgClient = new HttpClient { Timeout = TimeSpan.FromSeconds(20) };
                using var content = new StringContent(payload, Encoding.UTF8, "application/json");
                using var response = await tgClient.PostAsync(
                    $"https://api.telegram.org/bot{_telegramBotToken}/sendMessage", content);

                if (response.IsSuccessStatusCode) return true;

                var error = await response.Content.ReadAsStringAsync();
                SyncLogger.Log($"Telegram direct send returned HTTP {(int)response.StatusCode}: {error}");
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"Telegram direct send failed: {ex.Message}");
            }
            return false;
        }
    }
}
