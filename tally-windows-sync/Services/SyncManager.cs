using System;
using System.Collections.Generic;
using System.Linq;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Timers;
using Newtonsoft.Json;
using TallySyncApp.Models;
using TallySyncApp;

namespace TallySyncApp.Services
{
    /// <summary>
    /// SyncManager - Orchestrates the entire sync process
    /// Manages background sync, retry logic, and status updates
    /// </summary>
    public partial class SyncManager : IDisposable
    {
        private readonly AppSettings _settings;
        private TallyConnector? _tallyConnector;
        private ApiClient? _apiClient;
        private TallyVoucherPusher? _voucherPusher;
        private OfflineQueueService? _offlineQueue;
        private System.Timers.Timer? _syncTimer;
        private CancellationTokenSource? _cancellationTokenSource;
        private bool _isSyncing = false;
        private int _runGeneration;
        private VoucherBatchJournal? _voucherJournal;
        private CloudSyncProgress? _cloudHistoryProgress;
        // Set when a full-history index could not prove it covers the cloud data.
        // Drives "partial" sync history instead of "completed".
        private string? _historicalCoverageError;
        private readonly object _syncLock = new object();
        private readonly Dictionary<string, DateTime> _voucherTypeRefresh = new(StringComparer.OrdinalIgnoreCase);
        private Dictionary<string, string> _hsnCache = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        private Dictionary<string, StockItem> _invoiceStock = new(StringComparer.OrdinalIgnoreCase);

        // Vouchers created by the current incremental scan; each one gets a PDF sent to Telegram.
        private readonly List<Voucher> _vouchersToPdf = new List<Voucher>();

        // Local SQLite store for company identity mappings (GUID + path + source -> company_id).
        // Lazy-initialized on first use with the logged-in user's owner_id.
        private CompanyMappingStore? _mappingStore;
        private readonly object _mappingStoreLock = new object();
        private readonly HashSet<string> _declinedDataPathsThisSession = new(StringComparer.OrdinalIgnoreCase);
        private readonly LedgerSyncTracker _ledgerSyncTracker = new();

        /// <summary>
        /// UI prompt callback invoked when an open Tally company comes from a different folder
        /// whose latest voucher date is older than cloud data (protects live cloud data from old backups).
        /// Returns true to switch active folder & resync, false to skip cleanly.
        /// </summary>
        public Func<DataPathSwitchPrompt, Task<bool>>? ConfirmDataPathSwitchAsync { get; set; }

        // Vouchers per Tally request. Small batches keep Tally (and low-end PCs) alive.
        private const int TALLY_BATCH_SIZE = 100;

        public SyncStatus Status { get; private set; } = new();
        public Company? CurrentCompany { get; private set; }

        public bool IsSyncRunning { get { lock (_syncLock) return _isSyncing; } }
        public bool IsAutoSyncRunning => _syncTimer != null;

        // Last licence validation result, exposed so the UI can reflect it without
        // making a duplicate RPC call. One validation per sync cycle.
        public LicenseResult? LastLicenseResult { get; private set; }

        public event EventHandler<SyncStatus>? StatusChanged;
        public event EventHandler<SyncItemStatus>? ItemSynced;
        public event EventHandler<string>? SyncLogRequested;
        public event EventHandler? SyncFlagsChanged;
        public event EventHandler<CompanySyncProgressEventArgs>? CompanyProgressChanged;

        private void NotifySyncFlagsChanged() => SyncFlagsChanged?.Invoke(this, EventArgs.Empty);

        private void NotifyCompanyProgress(
            Company company,
            bool isSyncing,
            int progressPercent,
            string message,
            bool? success = null,
            string? error = null,
            DateTime? completedAt = null)
        {
            CompanyProgressChanged?.Invoke(this, new CompanySyncProgressEventArgs
            {
                CompanyName = company.Name,
                CompanyId = string.IsNullOrWhiteSpace(company.Id) ? null : company.Id,
                IsSyncing = isSyncing,
                ProgressPercent = progressPercent,
                Message = message,
                Success = success,
                Error = error,
                CompletedAt = completedAt,
            });
        }

        public SyncManager()
        {
            // DIAGNOSTIC TEST: Attempt to upload 1 dummy voucher
            // Note: Constructors cannot be async, so we run this as a fire-and-forget task.
            // This is for diagnostic purposes only and should not block the constructor.
            _settings = LoadSettings();
            InitializeServices();
        }

        /// <summary>
        /// Load settings from appsettings.json
        /// </summary>
        private AppSettings LoadSettings() => ConnectorSettings.Load(AppDomain.CurrentDomain.BaseDirectory);

        /// <summary>
        /// Save settings to appsettings.json
        /// </summary>
        public void SaveSettings(AppSettings settings) => PersistSettings(settings, true);

        // Discovery can run alongside license and history requests. Persisting the
        // executable path or serial must not dispose their active HTTP client.
        private void PersistSettings(AppSettings settings, bool rebuildClients)
        {
            try
            {
                var path = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "appsettings.json");
                var json = JsonConvert.SerializeObject(settings, Formatting.Indented);
                File.WriteAllText(path, json);
                
                if (rebuildClients) InitializeServices();
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Failed to save settings: {ex.Message}");
            }
        }

        // Switches take effect at the next reconciliation; do not dispose services mid-sync.
        public bool SetSafeVoucherReconciliation(bool enabled)
        {
            var previous = _settings.SyncSettings.UseSafeVoucherReconciliation;
            try
            {
                _settings.SyncSettings.UseSafeVoucherReconciliation = enabled;
                var path = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "appsettings.json");
                var tempPath = path + ".reconcile-" + Guid.NewGuid().ToString("N") + ".tmp";
                File.WriteAllText(tempPath, JsonConvert.SerializeObject(_settings, Formatting.Indented));
                if (File.Exists(path)) File.Replace(tempPath, path, null);
                else File.Move(tempPath, path);
                return true;
            }
            catch (Exception ex)
            {
                _settings.SyncSettings.UseSafeVoucherReconciliation = previous;
                SyncLogger.Log($"[Reconcile] Could not save mode: {ex.Message}");
                return false;
            }
        }

        /// <summary>
        /// Initialize all services
        /// </summary>
        private void InitializeServices()
        {
            // Dispose existing services
            _tallyConnector?.Dispose();
            _apiClient?.Dispose();
            _offlineQueue?.Dispose();
            _voucherJournal?.Dispose();

            // Create new instances
            _tallyConnector = new TallyConnector(
                _settings.TallySettings.Host,
                _settings.TallySettings.Port,
                _settings.TallySettings.TimeoutSeconds
            );
            
            // Wire up Tally logs to UI
            _tallyConnector.LogReceived += (s, msg) => AddLog(msg);

            // Use Supabase URL and Key from AuthSettings
            string supabaseUrl = _settings.AuthSettings.SupabaseUrl;
            string supabaseKey = _settings.AuthSettings.SupabaseAnonKey;

            // Fallback to known values if empty (safety net) - Ensure these are empty for production/Git
            if (string.IsNullOrEmpty(supabaseUrl)) supabaseUrl = "";
            if (string.IsNullOrEmpty(supabaseKey)) supabaseKey = "";

            _apiClient = new ApiClient(
                supabaseUrl,
                supabaseKey,
                300,
                _settings.SyncSettings.TelegramBotToken,
                _settings.SyncSettings.WhatsAppToken,
                _settings.SyncSettings.WhatsAppPhoneNumberId
            );

            // Set User Token if logged in
            if (App.AuthService != null && App.AuthService.IsLoggedIn)
            {
                _apiClient.SetUserToken(App.AuthService.GetAccessToken() ?? "", App.AuthService.CurrentSession?.UserId);
            }

            // Long syncs outlive the 60-minute JWT (a full historical backfill takes ~1 hour).
            // Force a refresh on 401 so the run keeps going instead of failing every batch.
            _apiClient.TokenRefresher = async () =>
            {
                if (App.AuthService == null) return null;
                return await App.AuthService.RefreshTokenIfNeededAsync(force: true);
            };

            _offlineQueue = new OfflineQueueService(_settings.Database.Path);
            _voucherJournal = new VoucherBatchJournal();
        }

        private async Task<bool> PrepareCloudSessionAsync()
        {
            var auth = App.AuthService;
            var session = auth?.CurrentSession;
            if (auth == null || session == null) return false;
            var token = await auth.RefreshTokenIfNeededAsync();
            if (string.IsNullOrEmpty(token) || !ReferenceEquals(session, auth.CurrentSession)) return false;
            _apiClient!.SetUserToken(token, session.UserId);
            return true;
        }

        /// <summary>
        /// Test connections to Tally and Server independently
        /// </summary>
        public async Task<(bool TallyConnected, bool ServerConnected, string? Error)> TestConnectionsAsync()
        {
            var result = await CheckConnectionsAsync();
            return (result.Tally, result.Server, result.Error);
        }

        private async Task<(bool Tally, bool Server, bool AuthFailed, string? Error)> CheckConnectionsAsync()
        {
            UpdateStatus(SyncState.Connecting, "Testing connections...");
            StringBuilder errors = new StringBuilder();

            // 1. Test Tally
            var tallyResult = await _tallyConnector!.TestConnectionAsync();
            Status.IsTallyConnected = tallyResult.Success;
            if (!tallyResult.Success)
            {
                errors.AppendLine($"Tally: {tallyResult.Message}");
            }
            else
            {
                // Note: We don't fail the connection test just because a company isn't active/selected yet.
                // We'll handle company detection in the sync loop.
                try
                {
                    CurrentCompany = await _tallyConnector.GetActiveCompanyAsync();
                    if (CurrentCompany != null)
                    {
                        Status.CompanyName = CurrentCompany.Name;
                    }
                    if (string.IsNullOrWhiteSpace(_settings.TallySettings.ExecutablePath))
                    {
                        var detectedExe = TallyProcessLauncher.FindTallyExecutable(null);
                        if (!string.IsNullOrWhiteSpace(detectedExe))
                        {
                            _settings.TallySettings.ExecutablePath = detectedExe;
                            PersistSettings(_settings, false);
                        }
                    }
                }
                catch {}
            }

            // 2. Test Server (Always test server even if Tally is offline)
            (bool Success, bool AuthFailed, string? Message) serverResult = await PrepareCloudSessionAsync()
                ? await _apiClient!.CheckCloudAsync()
                : (false, true, App.AuthService?.IsLoggedIn == true
                    ? (OracleAccess.NeedsApproval
                        ? "Cloudflare Access required. Choose Sync Now to reconnect."
                        : "Session refresh unavailable. Will retry on the next sync.")
                    : "Session expired. Please sign in again.");
            Status.IsServerConnected = serverResult.Success;
            if (!serverResult.Success)
            {
                errors.AppendLine($"Cloud: {serverResult.Message}");
                AddLog($"❌ Cloud Connection Failed: {serverResult.Message}");
            }
            else 
            {
                 // AddLog("✅ Cloud Connected"); // Optional: prevent spam
            }

            // Update UI State
            if (Status.IsTallyConnected && Status.IsServerConnected)
            {
                UpdateStatus(SyncState.Idle, "All systems connected");
            }
            else if (!Status.IsTallyConnected && !Status.IsServerConnected)
            {
                UpdateStatus(SyncState.Error, "All systems offline", errors.ToString().Trim());
            }
            else
            {
                string msg = Status.IsTallyConnected ? "Cloud Offline" : "Tally Offline";
                UpdateStatus(SyncState.Error, msg, errors.ToString().Trim());
            }

            return (Status.IsTallyConnected, Status.IsServerConnected, serverResult.AuthFailed, errors.Length > 0 ? errors.ToString().Trim() : null);
        }

        /// <summary>
        /// Check Tally Serial Number against stored value
        /// </summary>
        public async Task<(bool IsValid, string? CurrentSerial, string? StoredSerial, string Message)> CheckTallySerialAsync()
        {
            try
            {
                if (_tallyConnector == null) return (false, null, null, "Tally connector not initialized");

                var currentSerial = await _tallyConnector.GetTallySerialNumberAsync();
                
                // If we can't get it, we default to valid to avoid blocking valid usage on errors
                if (string.IsNullOrEmpty(currentSerial))
                {
                    return (true, null, _settings.TallySettings.SerialNumber, "Could not fetch Tally Serial Number");
                }

                var storedSerial = _settings.TallySettings.SerialNumber;

                // First run: Valid (will need to be saved)
                if (string.IsNullOrEmpty(storedSerial))
                {
                    return (true, currentSerial, null, "First run");
                }

                // Verification
                if (!storedSerial.Equals(currentSerial, StringComparison.OrdinalIgnoreCase))
                {
                    return (false, currentSerial, storedSerial, "Serial number mismatch");
                }

                return (true, currentSerial, storedSerial, "Verified");
            }
            catch (Exception ex)
            {
                return (true, null, null, $"Error checking serial: {ex.Message}");
            }
        }

        /// <summary>
        /// Update stored Tally Serial Number
        /// </summary>
        public void UpdateTallySerial(string newSerial)
        {
            _settings.TallySettings.SerialNumber = newSerial;
            PersistSettings(_settings, false);
            SyncLogRequested?.Invoke(this, $"🔐 Tally License Serial updated to: {newSerial}");
        }

        /// <summary>
        /// P3: re-fetch vouchers that exist in Tally (VT+VN known) but are missing in cloud,
        /// through the standard voucher upload path (vouchers + entries + sales/purchases).
        /// </summary>
        private async Task RepairMissingVouchersAsync(Company company, List<(string VoucherType, string VoucherNumber)> missing, Dictionary<string, string> hsnCache)
        {
            const int VnsPerRequest = 60;
            int repaired = 0;

            foreach (var vtGroup in missing.GroupBy(m => m.VoucherType))
            {
                var vns = vtGroup.Select(m => m.VoucherNumber).Distinct(StringComparer.OrdinalIgnoreCase).ToList();

                for (int i = 0; i < vns.Count; i += VnsPerRequest)
                {
                    List<Voucher> fetched;
                    try
                    {
                        fetched = await _tallyConnector!.GetVouchersByTypeAndNumbersAsync(company.Name, vtGroup.Key, vns.Skip(i).Take(VnsPerRequest).ToList(), hsnCache);
                    }
                    catch (Exception ex)
                    {
                        AddLog($"   ⚠️ Repair fetch failed ({vtGroup.Key}): {ex.Message}");
                        break;
                    }
                    if (fetched.Count == 0) continue;

                    try
                    {
                        await PersistVoucherBatchesAsync(company, fetched, new List<string>(), _cancellationTokenSource?.Token ?? default);
                        repaired += fetched.Count;
                    }
                    catch (Exception ex)
                    {
                        AddLog($"   ⚠️ Repair upload failed: {ex.Message}");
                        throw;
                    }

                    await Task.Delay(300);
                }
            }

            AddLog($"🧩 P3 repair complete: {repaired} voucher(s) re-synced");
        }

        public ApiClient GetApiClient() => _apiClient!;

        /// <summary>
        /// Centralised licence gate. Returns the licence result; Allowed=true only when
        /// synchronisation is permitted. Enforced inside RunSyncAsync() so every entry
        /// point (manual, auto, background, tray, force_sync, pending-queue retry) passes
        /// through it. The decision is based solely on server-side data (validate_user_license
        /// RPC, server clock) — never the local PC clock or a client-side cached flag.
        /// </summary>
        public async Task<LicenseResult> ValidateLicenseBeforeSyncAsync()
        {
            var lic = await _apiClient!.GetLicenseValidationAsync();
            var previous = LastLicenseResult;
            LastLicenseResult = lic;
            Status.IsServerConnected = !lic.IsNetworkError;

            if (!lic.Allowed)
            {
                AddLog($"⛔ Sync blocked by licence: {lic.Status} ({lic.Message})");
                SyncLogger.Log($"[License] BLOCKED: {lic.Status} ({lic.Message})");
                UpdateStatus(SyncState.Error, lic.DisplayTitle, lic.DisplayMessage);
            }
            else
            {
                AddLog($"✅ Licence OK: {lic.Status} ({lic.Message})");
                SyncLogger.Log($"[License] OK: {lic.Status} ({lic.Message})");
                // Clear a previous licence-error state so the UI can return to idle
                if (Status.State == SyncState.Error
                    && !string.IsNullOrEmpty(Status.Error)
                    && Status.Error == previous?.DisplayMessage && Status.Message == previous?.DisplayTitle)
                {
                    UpdateStatus(SyncState.Idle, "Ready");
                }
            }

            return lic;
        }

        internal void ClearRecoveredLicenseError(LicenseResult current)
        {
            var previous = LastLicenseResult;
            if (!current.Allowed || previous?.IsNetworkError != true || _isSyncing ||
                Status.State != SyncState.Error || Status.Error != previous.DisplayMessage ||
                Status.Message != previous.DisplayTitle) return;
            LastLicenseResult = current;
            UpdateStatus(SyncState.Idle, "Ready");
        }

        /// <summary>
        /// Returns true if the current (cached) licence state permits synchronisation.
        /// Used by the UI to enable/disable sync controls without an extra RPC call.
        /// </summary>
        public bool IsSyncPermittedByLicense()
        {
            return LastLicenseResult?.Allowed == true;
        }

        /// <summary>
        /// Start background sync timer
        /// </summary>
        public async Task<List<Company>> GetOpenCompaniesAsync()
        {
            if (_tallyConnector == null) return new List<Company>();
            return await _tallyConnector.GetOpenCompaniesAsync();
        }

        public void StartSync()
        {
            if (_syncTimer != null) return;

            lock (_syncLock)
            {
                if (_isSyncing && _cancellationTokenSource?.IsCancellationRequested == true)
                    throw new InvalidOperationException("Previous sync is stopping. Please try again shortly.");
                if (!_isSyncing || _cancellationTokenSource == null)
                {
                    _cancellationTokenSource?.Dispose();
                    _cancellationTokenSource = new CancellationTokenSource();
                }
            }
            var startupToken = _cancellationTokenSource.Token;
            var generationBeforeStart = Volatile.Read(ref _runGeneration);

            _syncTimer = new System.Timers.Timer(_settings.SyncSettings.SyncIntervalMinutes * 60 * 1000);
            _syncTimer.Elapsed += async (s, e) => { if (!startupToken.IsCancellationRequested) await RunSyncAsync(); };
            _syncTimer.AutoReset = true;
            _syncTimer.Start();
            NotifySyncFlagsChanged();

            // Calculate next sync time
            Status.NextSyncTime = DateTime.Now.AddMinutes(_settings.SyncSettings.SyncIntervalMinutes);
            UpdateStatus(SyncState.Idle, $"Auto-sync every {_settings.SyncSettings.SyncIntervalMinutes} minutes");

            Console.WriteLine($"Background sync started (interval: {_settings.SyncSettings.SyncIntervalMinutes} min)");

            // FIX: Trigger immediate first sync when auto-sync is started
            _ = Task.Run(async () => 
            {
                try
                {
                    await Task.Delay(2000, startupToken); // Stop also cancels a not-yet-started pass.
                    startupToken.ThrowIfCancellationRequested();
                    lock (_syncLock)
                    {
                        if (_isSyncing || _runGeneration != generationBeforeStart) return;
                    }
                    await RunSyncAsync(isManual: false, forceResync: false);
                }
                catch (OperationCanceledException) when (startupToken.IsCancellationRequested) { }
            });
        }

        /// <summary>
        /// Stop background sync
        /// </summary>
        public void StopSync()
        {
            _syncTimer?.Stop();
            _syncTimer?.Dispose();
            _syncTimer = null;
            NotifySyncFlagsChanged();

            _cancellationTokenSource?.Cancel();
            Status.NextSyncTime = null;

            UpdateStatus(SyncState.Idle, "Sync stopped");
            Console.WriteLine("Background sync stopped");
        }

        public async Task<List<(string NotificationType, string CompanyId, string Description, int RetryCount)>> GetPendingNotificationsAsync()
        {
            if (_offlineQueue == null)
                return new List<(string, string, string, int)>();
            return await _offlineQueue.GetPendingNotificationsAsync();
        }

        /// <summary>
        /// Manual sync trigger (optionally scoped to a single company card)
        /// </summary>
        public async Task RunManualSyncAsync(bool forceResync = false, string? targetCompanyName = null)
        {
            await RunSyncAsync(isManual: true, forceResync: forceResync, targetCompanyName: targetCompanyName);
        }

        /// <summary>
        /// Main sync operation
        /// </summary>
        private async Task RunSyncAsync(bool isManual = false, bool forceResync = false, string? targetCompanyName = null, bool masterPilotOnly = false)
        {
            var scopeLabel = string.IsNullOrWhiteSpace(targetCompanyName) ? "" : $", Company: {targetCompanyName}";
            AddLog($"🚀 Sync requested (Manual: {isManual}, Force: {forceResync}{scopeLabel})");
            CancellationToken runToken;

            // FIX 4: Hard Lock + isSyncing flag
            lock (_syncLock)
            {
                if (_isSyncing)
                {
                     AddLog("⚠️ Sync already in progress, skipping request.");
                     Console.WriteLine("Sync already in progress, skipping...");
                     return;
                }
                var cancellation = SyncRunCancellation.Prepare(_cancellationTokenSource, isManual);
                if (cancellation == null) return;
                _cancellationTokenSource = cancellation;
                runToken = cancellation.Token;
                _isSyncing = true;
                _runGeneration++;
            }
            NotifySyncFlagsChanged();
            var overallStopwatch = Stopwatch.StartNew();

            bool hasMasterPilotWarning = false;
            try
            {
                // ===== LICENCE GATE (enforced for every sync entry point) =====
                // Manual, Auto-Sync, background timer, tray Sync Now, SignalR force_sync,
                // and pending-queue retry all funnel through RunSyncAsync(), so a single
                // check here blocks them all without touching the sync queue.
                var licence = await ValidateLicenseBeforeSyncAsync();
                if (!licence.Allowed)
                {
                    // Sync is blocked. Do NOT clear or touch the pending queue — queued
                    // transactions must resume safely once the licence is reactivated.
                    return;
                }

                (string Decision, string Suffix) verification = ("error", "");
                try
                {
                    verification = await SerialDecision.VerifyRunAsync(
                        () => App.AuthService?.CurrentSession?.UserId,
                        () => _tallyConnector!.GetTallySerialNumberAsync(),
                        serial => _apiClient!.TryClaimTallySerialAsync(serial,
                            DeviceIdentityService.Current.MachineId, DeviceIdentityService.Current.MachineName));
                }
                catch (Exception ex) { SyncLogger.Log("Serial verification failed: " + ex.GetType().Name); }
                if (verification.Decision != "owned")
                {
                    var reason = verification.Decision switch
                    {
                        "in_use" => "Tally serial is linked to a different account or licence. Ask the admin for a transfer.",
                        "no_serial" => "Tally serial unavailable. Open the licensed Tally company and retry.",
                        "no_session" => "Account changed or signed out. Sign in again before syncing.",
                        _ => "Could not verify the Tally serial and subscription. Check the connection and retry."
                    };
                    AddLog("Sync blocked: " + reason);
                    UpdateStatus(SyncState.Error, "Sync blocked", reason);
                    return;
                }
                AddLog($"Tally serial ****{verification.Suffix} verified for this sync");
                if (masterPilotOnly)
                {
                    try
                    {
                        if (!await PrepareCloudSessionAsync() || string.IsNullOrEmpty(App.AuthService.CurrentSession?.UserId))
                            throw new InvalidOperationException("Sign in to run the master pilot.");
                        UpdateStatus(SyncState.FetchingData, "Checking Mgs masters");
                        await RunMasterPilotOnlyAsync(runToken);
                    }
                    catch (Exception ex) when (!runToken.IsCancellationRequested)
                    {
                        SyncLogger.Log($"Mgs master verification stopped: {ex.Message}");
                        AddLog($"Mgs master verification stopped: {ex.Message}");
                        UpdateStatus(SyncState.Error, "Mgs master verification incomplete", ex.Message);
                    }
                    return;
                }

                // Test connections first
                AddLog("🔄 Testing connections...");
                var (tallyOk, serverOk, authFailed, error) = await CheckConnectionsAsync();
                if (!tallyOk)
                {
                    AddLog("❌ Tally not available. Ensure Tally Prime is open and running on localhost.");
                    Console.WriteLine("Tally not available, skipping sync");
                    return;
                }

                // Never send pending mappings or license requests with a rejected session.
                if (authFailed) return;

                // Retry any pending cloud identity mappings from a previous interrupted sync
                if (App.AuthService?.IsLoggedIn == true && !string.IsNullOrEmpty(App.AuthService.CurrentSession?.UserId))
                {
                    await SyncPendingMappingsAsync(App.AuthService.CurrentSession.UserId);
                }

                // 1. Get ALL Open Companies from Tally
                try
                {
                    var tallyProcCount = Process.GetProcessesByName("tally").Length;
                    if (tallyProcCount > 1)
                    {
                        AddLog($"⚠️ {tallyProcCount} Tally instances detected. Syncing the active company responding on port {_settings.TallySettings.Port}.");
                    }
                }
                catch { }

                AddLog("🔍 Fetching open companies from Tally...");
                var companies = await _tallyConnector!.GetOpenCompaniesAsync();
                
                AddLog($"🔍 Found {companies.Count} companies in Tally.");
                foreach (var c in companies)
                {
                    var pathHint = string.IsNullOrWhiteSpace(c.DataPath)
                        ? ""
                        : $", Folder: {CompanyDataPathPolicy.FormatPathForDisplay(c.DataPath)}";
                    AddLog($"   🏢 Discovered: {c.Name} (ID: {c.Id}{pathHint})");
                }

                // LK parity: notification retry ledger re-announce - prune closed companies first,
                // then re-announce active pending issues and advance retry count so alerts auto-stop.
                try
                {
                    if (companies.Count > 0)
                    {
                        var openNames = companies
                            .Select(c => c.Name)
                            .Where(n => !string.IsNullOrWhiteSpace(n))
                            .ToList();
                        var pruned = await _offlineQueue!.PruneClosedCompanyNotificationsAsync(openNames);
                        if (pruned > 0)
                            SyncLogger.Log($"🧹 Cleared {pruned} stale failure notification(s) for companies no longer open in Tally.");
                    }

                    var pendingNotifs = await _offlineQueue!.GetPendingNotificationsAsync();
                    if (pendingNotifs.Count > 0)
                    {
                        foreach (var (ntype, cid, desc, retry) in pendingNotifs)
                            AddLog($"🔔 Still failing: {cid} - {desc} (attempt {retry + 1}/{OfflineQueueService.MaxNotificationRetries})");

                        var tgUid = App.AuthService?.CurrentSession?.UserId;
                        if (!string.IsNullOrEmpty(tgUid))
                        {
                            var tgChat = await _apiClient!.GetTelegramChatIdAsync(tgUid);
                            if (!string.IsNullOrEmpty(tgChat))
                            {
                                var names = string.Join(", ", pendingNotifs.Select(p => p.CompanyId));
                                var withRetry = pendingNotifs.Max(p => p.RetryCount) + 1;
                                await _apiClient.SendTelegramNotificationAsync(tgChat,
                                    $"🔔 <b>Sync still failing</b>: {names}\n\n<i>Attempt {withRetry}/{OfflineQueueService.MaxNotificationRetries}</i>");
                            }
                        }

                        // WHATSAPP: Still-failing re-announce (mirrors Telegram)
                        try
                        {
                            var waUid = App.AuthService?.CurrentSession?.UserId;
                            if (!string.IsNullOrEmpty(waUid))
                            {
                                var waPhone = await _apiClient!.GetConnectedWhatsAppNumberAsync();
                                if (!string.IsNullOrEmpty(waPhone))
                                {
                                    var names = string.Join(", ", pendingNotifs.Select(p => p.CompanyId));
                                    var withRetry = pendingNotifs.Max(p => p.RetryCount) + 1;
                                    await _apiClient.SendWhatsAppNotificationAsync(waPhone,
                                        $"🔔 Sync still failing: {names}\n\nAttempt {withRetry}/{OfflineQueueService.MaxNotificationRetries}");
                                }
                            }
                        }
                        catch (Exception waEx) { SyncLogger.Log($"⚠️ WhatsApp re-announce failed: {waEx.Message}"); }

                        foreach (var (ntype, cid, _, _) in pendingNotifs)
                            await _offlineQueue!.IncrementNotificationRetryAsync(ntype, cid);
                    }
                }
                catch (Exception nEx) { SyncLogger.Log($"⚠️ Notification re-announce failed: {nEx.Message}"); }

                if (companies.Count == 0)
                {
                    UpdateStatus(SyncState.Idle, "No open companies found in Tally");
                    AddLog("❌ No companies returned by Tally. Check if Tally is open and companies are loaded.");
                    return;
                }

                if (!string.IsNullOrWhiteSpace(targetCompanyName))
                {
                    companies = companies
                        .Where(c => string.Equals(c.Name, targetCompanyName, StringComparison.OrdinalIgnoreCase) ||
                                    string.Equals(c.Id, targetCompanyName, StringComparison.OrdinalIgnoreCase))
                        .ToList();
                    if (companies.Count == 0)
                    {
                        AddLog($"⚠️ Company '{targetCompanyName}' is not open in Tally.");
                        UpdateStatus(SyncState.Idle, $"'{targetCompanyName}' is not open in Tally");
                        return;
                    }
                }

                Status.TotalRecords = 0;
                Status.ProcessedRecords = 0;

                // Pending uploads survive application restarts and manual syncs.

                var waReport = _settings.SyncSettings.AutoSendPartyWhatsApp ? new WhatsAppVoucherReport() : null;
                var failedCompanies = new List<string>();
                var partialCompanies = new List<string>();
                string? lastCompanyError = null;
                foreach (var company in companies)
                {
                    runToken.ThrowIfCancellationRequested();
                    // ===== SYNC HISTORY TRACKING - declare outside try for catch access =====
                    string syncType = "incremental"; // Default
                    string? syncHistoryId = null;
                    int ledgersSynced = 0, vouchersSynced = 0, salesSynced = 0, purchasesSynced = 0, stockSynced = 0;
                    int masterDataSynced = 0;
                    string? masterPilotError = null;
                    decimal totalSalesAmountFetched = 0;
                    var highValueAlerts = new List<string>();
                    var syncedVoucherIds = new List<string>();
                    _historicalCoverageError = null;
                    _cloudHistoryProgress = null;

                    try
                    {
                        SyncLogger.Log($"--- Starting Sync for {company.Name} ---");
                        
                        // TELEGRAM: Start Notification
                        try 
                        {
                            var uid = App.AuthService?.CurrentSession?.UserId;
                            if (!string.IsNullOrEmpty(uid)) 
                            {
                                var chatId = await _apiClient!.GetTelegramChatIdAsync(uid);
                                if (!string.IsNullOrEmpty(chatId)) 
                                {
                                    await _apiClient.SendTelegramNotificationAsync(chatId, $"🚀 <b>Sync Started: {company.Name}</b>\n\n<i>Time: {DateTime.Now:HH:mm:ss}</i>");
                                }
                            }
                        } 
                        catch (Exception tgEx) { SyncLogger.Log($"⚠️ Telegram Start notification failed: {tgEx.Message}"); }

                        // WHATSAPP: Start Notification (mirrors Telegram; never breaks sync)
                        try
                        {
                            var uid = App.AuthService?.CurrentSession?.UserId;
                            if (waReport == null && !string.IsNullOrEmpty(uid))
                            {
                                var waPhone = await _apiClient!.GetConnectedWhatsAppNumberAsync();
                                if (!string.IsNullOrEmpty(waPhone))
                                {
                                    var waMsg = $"🚀 Sync Started: {company.Name}\n\nTime: {DateTime.Now:HH:mm:ss}";
                                    await _apiClient.SendWhatsAppNotificationAsync(waPhone, waMsg);
                                }
                            }
                        }
                        catch (Exception waEx) { SyncLogger.Log($"⚠️ WhatsApp Start notification failed: {waEx.Message}"); }

                        CurrentCompany = company;
                        Status.CompanyName = company.Name;
                        UpdateStatus(SyncState.Syncing, $"Processing: {company.Name}");
                        NotifyCompanyProgress(company, true, 5, "Starting sync...");

                        // Sync company info first
                        // Declare ownerId here so it's in scope for the entire company processing block
                        string ownerId = CurrentCompany.OwnerId ?? App.AuthService.CurrentSession?.UserId ?? string.Empty;
                        CurrentCompany.DataPath = CompanyDataPathPolicy.NormalizeDataPath(CurrentCompany.DataPath);
                        if (!string.IsNullOrWhiteSpace(CurrentCompany.DataPath))
                        {
                            AddLog($"📂 Active folder: {CompanyDataPathPolicy.FormatPathForDisplay(CurrentCompany.DataPath)}");
                        }

                        bool companyForceResync = forceResync;
                        bool switchedDataPath = false;

                        if (serverOk)
                        {
                            // Inject OwnerId for RLS
                            if (!string.IsNullOrEmpty(App.AuthService?.CurrentSession?.UserId))
                            {
                                CurrentCompany.OwnerId = App.AuthService.CurrentSession.UserId;
                                AddLog($"👤 Assigned Owner ID: {CurrentCompany.OwnerId} to {CurrentCompany.Name}");
                            }
                            else
                            {
                                AddLog($"⚠️ Warning: No Owner ID assigned. Company might not be visible on website if RLS is enabled.");
                            }

                            // Keep previously synced rows/checkpoints when the folder moves, and heal
                            // any stale duplicate local GUID rows against Supabase before resolving ID.
                            await EnsureMappingStoreInitializedAsync(VoucherOwnerId);
                            if (!string.IsNullOrWhiteSpace(CurrentCompany.TallyGuid))
                            {
                                var knownMaps = _mappingStore!.GetByGuid(VoucherOwnerId, CurrentCompany.TallyGuid);
                                var distinctIds = knownMaps
                                    .Select(m => m.SupabaseCompanyId)
                                    .Where(id => !string.IsNullOrWhiteSpace(id))
                                    .Distinct(StringComparer.OrdinalIgnoreCase)
                                    .ToList();

                                if (distinctIds.Count > 1)
                                {
                                    var cloudMatches = await _apiClient!.GetExistingCloudCompaniesByIdsAsync(VoucherOwnerId, distinctIds);
                                    if (cloudMatches != null)
                                    {
                                        if (cloudMatches.Count == 1)
                                        {
                                            int pruned = _mappingStore.PruneStaleMappingsForGuid(VoucherOwnerId, CurrentCompany.TallyGuid, cloudMatches[0].Id);
                                            if (pruned > 0) AddLog($"🧹 Cleaned {pruned} stale local identity mapping(s) for '{CurrentCompany.Name}'.");
                                            knownMaps = _mappingStore.GetByGuid(VoucherOwnerId, CurrentCompany.TallyGuid);
                                        }
                                        else if (cloudMatches.Count == 0)
                                        {
                                            int cleared = _mappingStore.DeleteAllForGuid(VoucherOwnerId, CurrentCompany.TallyGuid);
                                            if (cleared > 0) AddLog($"🧹 Cleared {cleared} orphan local identity mapping(s) for '{CurrentCompany.Name}'.");
                                            knownMaps = _mappingStore.GetByGuid(VoucherOwnerId, CurrentCompany.TallyGuid);
                                        }
                                        else
                                        {
                                            var syncedOnes = cloudMatches.Where(c => c.LastSyncAt.HasValue).ToList();
                                            if (syncedOnes.Count == 1)
                                            {
                                                int pruned = _mappingStore.PruneStaleMappingsForGuid(VoucherOwnerId, CurrentCompany.TallyGuid, syncedOnes[0].Id);
                                                if (pruned > 0) AddLog($"🧹 Reconciled {pruned} duplicate local mapping(s) to synced cloud company for '{CurrentCompany.Name}'.");
                                                knownMaps = _mappingStore.GetByGuid(VoucherOwnerId, CurrentCompany.TallyGuid);
                                            }
                                        }
                                    }
                                }

                                var known = knownMaps
                                    .Select(map => new ExistingCompanyIdentity(map.SupabaseCompanyId, map.TallyGuid)).ToList();
                                if (known.Count > 0)
                                {
                                    var resolved = CompanyCloudIdentity.Resolve(CurrentCompany.Name, CurrentCompany.TallyGuid, null, known);
                                    if (!Guid.TryParse(resolved, out _)) throw new InvalidDataException("Saved company mapping has an invalid cloud ID.");
                                    CurrentCompany.Id = resolved;
                                }
                            }

                            var compResult = await _apiClient!.SyncCompanyAsync(CurrentCompany);
                            if (compResult.Success)
                            {
                                SyncLogger.Log($"✅ Company metadata synced: {company.Name}");
                                AddLog($"✅ Company registered in Cloud: {company.Name} (ID: {company.Id})");

                                // Livekeeping-parity folder path handling & older-backup guard
                                if (!string.IsNullOrWhiteSpace(company.TallyGuid))
                                {
                                    var activeMap = _mappingStore!.GetActiveMappingByGuid(VoucherOwnerId, company.TallyGuid);
                                    string currentPath = CompanyDataPathPolicy.NormalizeDataPath(company.DataPath);

                                    DateTime? cloudMaxVoucherDate = null;
                                    if (activeMap != null &&
                                        !string.IsNullOrWhiteSpace(activeMap.DataPath) &&
                                        !string.IsNullOrWhiteSpace(currentPath) &&
                                        !string.Equals(CompanyDataPathPolicy.NormalizeDataPath(activeMap.DataPath), currentPath, StringComparison.OrdinalIgnoreCase))
                                    {
                                        cloudMaxVoucherDate = await _apiClient.GetMaxVoucherDateAsync(company.Id);
                                    }

                                    var pathEval = CompanyDataPathPolicy.EvaluatePathChange(
                                        activeMap?.DataPath,
                                        currentPath,
                                        cloudMaxVoucherDate,
                                        company.LastVoucherDate);

                                    if (pathEval.Decision == DataPathDecision.SamePath)
                                    {
                                        if (activeMap == null && !string.IsNullOrWhiteSpace(currentPath))
                                        {
                                            var sid = GenerateSourceId(currentPath);
                                            var identity = new CompanyIdentityMap
                                            {
                                                SupabaseCompanyId = company.Id, TallyGuid = company.TallyGuid,
                                                DataPath = currentPath, SourceId = sid,
                                                OwnerId = VoucherOwnerId, RegisteredAt = DateTime.UtcNow, LastSeenAt = DateTime.UtcNow,
                                                IsActive = true, IsVerified = false, ConfirmationState = "pending"
                                            };
                                            if (_mappingStore.GetByGuidAndPath(VoucherOwnerId, company.TallyGuid, currentPath) == null &&
                                                !_mappingStore.SaveWithPendingState(identity))
                                                throw new IOException("Could not persist company identity; stopped before data sync.");

                                            var reg = await _apiClient.RegisterCompanyIdentityAsync(company.Id, company.TallyGuid, currentPath, sid, switchMainPath: false);
                                            if (reg.Success)
                                                _mappingStore.ConfirmCloudActivation(VoucherOwnerId, company.Id, company.TallyGuid, currentPath, sid);
                                        }
                                        else if (activeMap != null)
                                        {
                                            _mappingStore.UpdateLastSeen(VoucherOwnerId, activeMap.SupabaseCompanyId, activeMap.TallyGuid, activeMap.DataPath, activeMap.SourceId, DateTime.UtcNow);
                                            if (activeMap.ConfirmationState == "pending" && !string.IsNullOrWhiteSpace(activeMap.DataPath))
                                            {
                                                var reg = await _apiClient.RegisterCompanyIdentityAsync(company.Id, company.TallyGuid, activeMap.DataPath, activeMap.SourceId, switchMainPath: false);
                                                if (reg.Success)
                                                    _mappingStore.ConfirmCloudActivation(VoucherOwnerId, company.Id, company.TallyGuid, activeMap.DataPath, activeMap.SourceId);
                                            }
                                        }
                                    }
                                    else if (pathEval.Decision == DataPathDecision.AdoptInitialOrLegacyPath)
                                    {
                                        var sid = GenerateSourceId(pathEval.NormalizedCurrentPath);
                                        bool adopted = _mappingStore.AdoptLegacyEmptyPath(VoucherOwnerId, company.Id, company.TallyGuid, pathEval.NormalizedCurrentPath, sid);
                                        if (!adopted && _mappingStore.GetByGuidAndPath(VoucherOwnerId, company.TallyGuid, pathEval.NormalizedCurrentPath) == null)
                                        {
                                            var identity = new CompanyIdentityMap
                                            {
                                                SupabaseCompanyId = company.Id, TallyGuid = company.TallyGuid,
                                                DataPath = pathEval.NormalizedCurrentPath, SourceId = sid,
                                                OwnerId = VoucherOwnerId, RegisteredAt = DateTime.UtcNow, LastSeenAt = DateTime.UtcNow,
                                                IsActive = true, IsVerified = false, ConfirmationState = "pending"
                                            };
                                            if (!_mappingStore.SaveWithPendingState(identity))
                                                throw new IOException("Could not persist initial folder identity; stopped before data sync.");
                                        }

                                        var reg = await _apiClient.RegisterCompanyIdentityAsync(company.Id, company.TallyGuid, pathEval.NormalizedCurrentPath, sid, switchMainPath: false);
                                        if (reg.Success)
                                            _mappingStore.ConfirmCloudActivation(VoucherOwnerId, company.Id, company.TallyGuid, pathEval.NormalizedCurrentPath, sid);

                                        AddLog($"📂 Linked active folder for '{company.Name}': {CompanyDataPathPolicy.FormatPathForDisplay(pathEval.NormalizedCurrentPath)} (existing data preserved)");
                                    }
                                    else if (pathEval.Decision == DataPathDecision.AutoSwitchNewerOrEqualPath || pathEval.Decision == DataPathDecision.PromptOlderDataPath)
                                    {
                                        string declineKey = $"{VoucherOwnerId}|{company.TallyGuid}|{pathEval.NormalizedCurrentPath}";
                                        bool allowSwitch = true;

                                        if (pathEval.Decision == DataPathDecision.PromptOlderDataPath)
                                        {
                                            if (!isManual && _declinedDataPathsThisSession.Contains(declineKey))
                                            {
                                                AddLog($"⏭ Skipped older folder copy for '{company.Name}' ({CompanyDataPathPolicy.FormatPathForDisplay(pathEval.NormalizedCurrentPath)}) — already skipped this session.");
                                                NotifyCompanyProgress(company, false, 100, "Skipped (older folder open)", success: true);
                                                continue;
                                            }

                                            var promptInfo = new DataPathSwitchPrompt(
                                                company.Name,
                                                company.TallyGuid,
                                                pathEval.PreviousPath ?? "",
                                                pathEval.NormalizedCurrentPath,
                                                pathEval.DriveKind,
                                                pathEval.CloudLatestVoucherDate,
                                                pathEval.TallyLatestVoucherDate);

                                            allowSwitch = ConfirmDataPathSwitchAsync != null && await ConfirmDataPathSwitchAsync(promptInfo);
                                            if (!allowSwitch)
                                            {
                                                _declinedDataPathsThisSession.Add(declineKey);
                                                AddLog($"⏭ Cancelled switch to older folder for '{company.Name}'. Existing cloud data preserved.");
                                                NotifyCompanyProgress(company, false, 0, "Skipped older folder", success: false,
                                                    error: $"Older folder copy open ({CompanyDataPathPolicy.FormatPathForDisplay(pathEval.NormalizedCurrentPath)}). Open your latest folder or click Sync to switch.");
                                                continue;
                                            }
                                        }

                                        AddLog($"📂 Active folder changed for '{company.Name}': '{pathEval.PreviousPath}' → '{CompanyDataPathPolicy.FormatPathForDisplay(pathEval.NormalizedCurrentPath)}'. Switching active path and resyncing cleanly...");
                                        var newSid = GenerateSourceId(pathEval.NormalizedCurrentPath);
                                        var switchRes = await _apiClient.RegisterCompanyIdentityAsync(
                                            company.Id, company.TallyGuid, pathEval.NormalizedCurrentPath, newSid, switchMainPath: true);

                                        if (!switchRes.Success)
                                        {
                                            string errMsg = switchRes.Message ?? switchRes.Error ?? "Failed to switch active folder on cloud.";
                                            SyncLogger.Log($"[CompanyPath] Folder switch rejected for '{company.Name}': {errMsg}");
                                            AddLog($"❌ Folder switch rejected by cloud for '{company.Name}': {errMsg}");
                                            failedCompanies.Add(company.Name);
                                            lastCompanyError = errMsg;
                                            NotifyCompanyProgress(company, false, 0, "Folder switch failed", success: false, error: errMsg);
                                            continue;
                                        }

                                        _mappingStore.SwitchActivePath(
                                            VoucherOwnerId, company.Id, company.TallyGuid, pathEval.NormalizedCurrentPath, newSid, confirmed: true);
                                        _voucherJournal!.ResetCheckpoint(VoucherOwnerId, company.Id);
                                        _declinedDataPathsThisSession.Remove(declineKey);
                                        companyForceResync = true;
                                        switchedDataPath = true;
                                    }
                                }

                                if (company.FinancialYearStart != null)
                                {
                                    AddLog($"📅 Financial Year: {company.FinancialYearStart:dd-MMM-yyyy} to {company.FinancialYearEnd:dd-MMM-yyyy}");
                                }
                            }
                            else 
                            {
                                // FULL ERROR OUTPUT FOR DEBUGGING
                                Console.WriteLine($"=== COMPANY SYNC ERROR ===");
                                Console.WriteLine($"Company: {company.Name}");
                                Console.WriteLine($"Company ID: {company.Id}");
                                Console.WriteLine($"Owner ID: {CurrentCompany.OwnerId}");
                                Console.WriteLine($"Error: {compResult.Error}");
                                Console.WriteLine($"===========================");
                                
                                AddLog($"❌ Company registration FAILED: {compResult.Error}");
                                SyncLogger.Log($"⚠️ Company sync warning: {compResult.Error}");
                                failedCompanies.Add(company.Name);
                                lastCompanyError = compResult.Error;

                                // Company row is the membership anchor for ALL child-table RLS
                                // (child policies check company_id IN owned companies). If it could
                                // not be created/updated - usually: this company name is already
                                // owned by ANOTHER account on cloud - skip this company's data pass,
                                // otherwise every child batch dies with 42501 and floods the queue.
                                AddLog("⏭ Skipping data sync for this company (register failed).");
                                AddLog($"   ℹ️ {compResult.Error}");

                                // LK parity: remember this failure so later sync cycles
                                // re-announce it until the company syncs successfully.
                                await _offlineQueue!.UpsertNotificationAsync("not_synced", company.Name, compResult.Error ?? "register failed");
                                NotifyCompanyProgress(company, false, 0, "Sync failed", success: false, error: compResult.Error ?? "Company registration failed");
                                continue;                            }
                        }

                        // NOTE: ye check company sync ke BAAD hi hona chahiye — SyncCompanyAsync
                        // company.Id ko deterministic UUID me convert karta hai. Pehle karne se query
                        // purane (Tally wale) id pe chalti thi, 0 rows aati thi aur har sync
                        // "first sync" banke poora history dobara uthata tha.
                        var createdAt = await _apiClient!.ReadCompanyCreatedAtAsync(company.Id);
                        using var historyWindow = new TallyHistoryPeriod.CompanyWindow(createdAt, DateTime.Today);
                        if (TallyHistoryPeriod.Minimum is DateTime floor)
                            AddLog($"Voucher sync from {floor:dd-MMM-yyyy} (current FY + previous 2 FY).");
                        await _apiClient!.FailRunningSyncsAsync(company.Id);

                        long lastVoucherAlterId = _voucherJournal!.GetCheckpoint(VoucherOwnerId, company.Id)
                            ?? await _apiClient!.GetMaxAlterIdAsync(company.Id, "vouchers");
                        _voucherJournal.EnsureCheckpoint(VoucherOwnerId, company.Id, lastVoucherAlterId);
                        long lastLedgerAlterId = await _apiClient.GetMaxAlterIdAsync(company.Id, "ledgers");
                        bool repairLedgerMasters = await _apiClient.LedgerMasterRepairRequiredAsync(company.Id);
                        if (repairLedgerMasters)
                            AddLog("📒 Incomplete ledger masters detected; refreshing all masters without resetting vouchers.");

                        bool isFirstSync = lastVoucherAlterId == 0 || companyForceResync;

                        if (companyForceResync) syncType = "force";
                        else if (isFirstSync) syncType = "full";
                        else syncType = "incremental";

                        syncHistoryId = await _apiClient!.StartSyncHistoryAsync(company.Id, syncType);
                        if (!string.IsNullOrEmpty(syncHistoryId)) _cloudHistoryProgress = new CloudSyncProgress { HistoryId = syncHistoryId };
                        AddLog($"🔎 Sync type: {syncType} (last voucher ALTERID: {lastVoucherAlterId}, ledger: {lastLedgerAlterId})");

                        /* 
                        // FIX 2: Disable GetRecordCountsAsync - It hits Tally too hard for vouchers
                        var counts = await _tallyConnector.GetRecordCountsAsync(company.Name);
                        var companyTotal = counts.Values.Sum();
                        Status.TotalRecords += companyTotal;
                        
                        // Show breakdown to user
                        string breakdown = string.Join(", ", counts.Where(c => c.Value > 0).Select(c => $"{c.Value} {c.Key}"));
                        UpdateStatus(SyncState.FetchingData, $"Found: {breakdown}", company.Name);
                        await Task.Delay(1000); // Give user a moment to see the counts
                        */
                        // FIX 1: HSN Cache MUST be scoped per company to avoid cross-contamination
                        _hsnCache.Clear();
                        _invoiceStock.Clear();
                        _vouchersToPdf.Clear();

                        // FIX 2: Status.TotalRecords logic - Reset properly at start of company sync
                        Status.TotalRecords = 0; 
                        Status.ProcessedRecords = 0;
                        
                        // Complete interrupted batches BEFORE any new voucher work.
                        var resumed = await ReplayVoucherBatchesAsync(company, highValueAlerts, runToken);
                        vouchersSynced += resumed.Vouchers;
                        salesSynced += resumed.Sales;
                        purchasesSynced += resumed.Purchases;
                        totalSalesAmountFetched += resumed.SalesAmount;
                        await ProcessQueueAsync();
                        lastVoucherAlterId = _voucherJournal.GetCheckpoint(VoucherOwnerId, company.Id) ?? lastVoucherAlterId;
                        isFirstSync = lastVoucherAlterId == 0 || companyForceResync;

                        // ===========================================
                        // TWO-WAY SYNC: Push Cloud entries TO Tally
                        // ===========================================
                        await ProcessPendingTransactionsAsync(company);

                        // ===========================================
                        // ALTERID-BASED INCREMENTAL SYNC
                        // ===========================================
                        // CACHE STOCK HSN (Critical for HSN Fallback)
                        // ===========================================
                        // Optimization: Fetch stock items to populate cache for this company
                        // Since we cleared cache above, this will always run for usage in this session
                        if (_hsnCache.Count == 0)
                        {
                            UpdateStatus(SyncState.FetchingData, $"Caching Stock Items HSN...");
                            var stockItems = await _tallyConnector!.GetStockItemsAsync(company.Name);
                            _invoiceStock = stockItems.GroupBy(s => s.Name.Trim(), StringComparer.OrdinalIgnoreCase)
                                .Where(g => g.Count() == 1)
                                .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
                            _hsnCache = stockItems
                                .Where(s => !string.IsNullOrEmpty(s.HsnCode))
                                .GroupBy(s => s.Name)
                                .ToDictionary(g => g.Key, g => g.First().HsnCode, StringComparer.OrdinalIgnoreCase);
                            
                            SyncLogger.Log($"📦 Cached {_hsnCache.Count} HSN codes from {stockItems.Count} items");
                            AddLog($"📦 HSN Cache: {_hsnCache.Count} valid codes found in {stockItems.Count} items");
                            
                            // Sync Stock Items (Only if needed or force/first)
                            // GST and group changes do not change the item count.
                            if (stockItems.Any())
                            {
                                 if (!await UploadListAsync("stock_items", stockItems, "id"))
                                     throw new InvalidOperationException("Stock item sync failed. HSN refresh incomplete.");
                                 AddLog($"HSN refresh: {stockItems.Count(i => !string.IsNullOrEmpty(i.HsnCode))}/{stockItems.Count} available from Tally");
                                 stockSynced = stockItems.Count;
                                 AddLog($"📦 Synced {stockItems.Count} Stock Items");
                            }
                        }
                        else
                        {
                            AddLog($"📦 Using cached HSN ({_hsnCache.Count} items)");
                        }

                        // Refresh custom Sales types independently of the full master pass.
                        // The pilot company has its own verified master uploader.
                        if (!company.Id.Equals(PilotMasterCollection.CompanyId, StringComparison.OrdinalIgnoreCase)
                            && (isFirstSync || companyForceResync || isManual ||
                                !_voucherTypeRefresh.TryGetValue(company.Id, out var lastTypes) ||
                                DateTime.UtcNow - lastTypes >= TimeSpan.FromMinutes(5)))
                        {
                            try
                            {
                                var voucherTypes = await _tallyConnector!.GetVoucherTypesAsync(company.Name);
                                if (voucherTypes.Count > 0 && await UploadListAsync("voucher_types", voucherTypes, "company_id,name"))
                                {
                                    _voucherTypeRefresh[company.Id] = DateTime.UtcNow;
                                    masterDataSynced += voucherTypes.Count;
                                    AddLog($"Synced {voucherTypes.Count} voucher types");
                                }
                                else AddLog("Voucher types not refreshed. Retaining previously synced types.");
                            }
                            catch (Exception ex) when (!runToken.IsCancellationRequested)
                            {
                                AddLog($"Voucher type refresh failed: {ex.Message}");
                            }
                        }

                        // ===========================================
                        // MASTER DATA SYNC (All 8 collection types)
                        // Runs on first sync, force resync, or manual sync
                        // ===========================================
                        if (isFirstSync || companyForceResync || isManual)
                        {
                            AddLog($"📋 Syncing Master Data...");
                            UpdateStatus(SyncState.FetchingData, "Fetching master data...");

                            try
                            {
                                bool isPilotCompany = company.Id.Equals(PilotMasterCollection.CompanyId, StringComparison.OrdinalIgnoreCase);
                                if (isPilotCompany)
                                {
                                    try { masterDataSynced += await SyncPilotMastersAsync(company, runToken); }
                                    catch (Exception ex) when (!runToken.IsCancellationRequested)
                                    {
                                        hasMasterPilotWarning = true;
                                        masterPilotError = $"Master verification incomplete: {ex.Message}";
                                        AddLog(masterPilotError);
                                    }
                                }
                                if (!isPilotCompany)
                                {
                                    // 1. Ledger Groups
                                    var ledgerGroups = await _tallyConnector!.GetLedgerGroupsAsync(company.Name);
                                    if (ledgerGroups.Count > 0)
                                    {
                                        await UploadListAsync("ledger_groups", ledgerGroups, "company_id,name");
                                        masterDataSynced += ledgerGroups.Count;
                                        AddLog($"   📋 {ledgerGroups.Count} Ledger Groups");
                                    }
                                }

                                // 2. Cost Centres
                                var costCentres = await _tallyConnector!.GetCostCentresAsync(company.Name);
                                if (costCentres.Count > 0)
                                {
                                    await UploadListAsync("cost_centres", costCentres, "company_id,name");
                                    masterDataSynced += costCentres.Count;
                                    AddLog($"   🏭 {costCentres.Count} Cost Centres");
                                }

                                // 3. Godowns
                                var godowns = await _tallyConnector!.GetGodownsAsync(company.Name);
                                if (godowns.Count > 0)
                                {
                                    await UploadListAsync("godowns", godowns, "company_id,name");
                                    masterDataSynced += godowns.Count;
                                    AddLog($"   📦 {godowns.Count} Godowns");
                                }

                                if (!isPilotCompany)
                                {
                                    // 4. Stock Groups
                                    var stockGroups = await _tallyConnector!.GetStockGroupsAsync(company.Name);
                                    if (stockGroups.Count > 0)
                                    {
                                        await UploadListAsync("stock_groups", stockGroups, "company_id,name");
                                        masterDataSynced += stockGroups.Count;
                                        AddLog($"   📊 {stockGroups.Count} Stock Groups");
                                    }
                                }

                                // 5. Stock Categories
                                var stockCategories = await _tallyConnector!.GetStockCategoriesAsync(company.Name);
                                if (stockCategories.Count > 0)
                                {
                                    await UploadListAsync("stock_categories", stockCategories, "company_id,name");
                                    masterDataSynced += stockCategories.Count;
                                    AddLog($"   📂 {stockCategories.Count} Stock Categories");
                                }

                                if (!isPilotCompany)
                                {
                                    // 6. Currencies
                                    var currencies = await _tallyConnector!.GetCurrenciesAsync(company.Name);
                                    if (currencies.Count > 0)
                                    {
                                        await UploadListAsync("currencies", currencies, "company_id,name");
                                        masterDataSynced += currencies.Count;
                                        AddLog($"   💱 {currencies.Count} Currencies");
                                    }

                                    // 8. Units of Measure
                                    var units = await _tallyConnector!.GetUnitsAsync(company.Name);
                                    if (units.Count > 0)
                                    {
                                        await UploadListAsync("units", units, "company_id,name");
                                        masterDataSynced += units.Count;
                                        AddLog($"   📐 {units.Count} Units");
                                    }
                                }

                                // 9. Budgets
                                var budgets = await _tallyConnector!.GetBudgetsAsync(company.Name);
                                if (budgets.Count > 0)
                                {
                                    await UploadListAsync("budgets", budgets, "company_id,name");
                                    masterDataSynced += budgets.Count;
                                    AddLog($"   💰 {budgets.Count} Budgets");
                                }

                                // 10. Price Lists
                                var priceLists = await _tallyConnector!.GetPriceListsAsync(company.Name);
                                if (priceLists.Count > 0)
                                {
                                    await UploadListAsync("price_lists", priceLists, "id");
                                    masterDataSynced += priceLists.Count;
                                    AddLog($"   🏷️ {priceLists.Count} Price Lists (Levels)");
                                }

                                if (masterPilotError == null) AddLog($"✅ Master Data Sync Complete: {masterDataSynced} total items");
                            }
                            catch (Exception mdEx) when (!runToken.IsCancellationRequested)
                            {
                                AddLog($"⚠️ Master data sync partial failure: {mdEx.Message}");
                                SyncLogger.Log($"Master data error: {mdEx.Message}");
                            }
                        }
                        
                        var hsnCache = _hsnCache;

                        // ===========================================
                        // ALTERID-BASED INCREMENTAL SYNC
                        // Catches ALL modifications - even 6-month old entries!
                        // ===========================================
                        
                        // 1. Check if this is first sync (no data in cloud yet)
                        // Moved to top of loop
                        // lastVoucherAlterId/lastLedgerAlterId already fetched
                        
                        if (companyForceResync)
                        {
                            AddLog("⚠️ FORCE RESYNC ENABLED: Ignoring tracking IDs");
                            _ledgerSyncTracker.Clear(company.Id);
                        }
                        
                        if (isFirstSync)
                        {
                            // ======= FIRST TIME: FULL HISTORICAL SYNC =======
                            AddLog($"🆕 First sync detected - fetching ALL historical data");
                            UpdateStatus(SyncState.Syncing, "First Sync: Fetching all ledgers...");
                            
                            // Sync ALL ledgers first (reference data)
                            var allLedgers = await _tallyConnector!.GetLedgersAsync(company.Name);
                            if (allLedgers.Count > 0)
                            {
                                if (!await UploadListAsync("ledgers", allLedgers, "id"))
                                    throw new IOException("Ledger master upload incomplete; repair will retry next sync.");
                                _ledgerSyncTracker.MarkUploaded(company.Id, allLedgers);
                                if (repairLedgerMasters) await _apiClient.RetireLedgerPlaceholdersAsync(company.Id);
                                ledgersSynced += allLedgers.Count;
                                AddLog($"✅ Synced {allLedgers.Count} historical ledgers");
                            }

                            // FIX 3: Voucher sync protected by EnableVoucherSync flag
                            if (!_settings.SyncSettings.EnableVoucherSync && !companyForceResync)
                            {
                                AddLog("⏭ Historical voucher sync skipped (Flag disabled)");
                                continue;
                            }

                            if (_settings.SyncSettings.UseFastExtractor)
                            {
                                AddLog("⚡ [FastExtractor] Fast batch sync active");
                                var (fVouchers, fSales, fSalesAmt, fPurchases) = await SyncHistoricalVouchersFastAsync(
                                    company, hsnCache, highValueAlerts, runToken);
                                vouchersSynced += fVouchers;
                                purchasesSynced += fPurchases;
                                salesSynced += fSales;
                                totalSalesAmountFetched += fSalesAmt;
                            }
                            else
                            {
                            // Full historical voucher sync: 100 vouchers per Tally request.
                            // Small batches keep Tally memory low and let weak PCs keep up.
                            int totalVouchersFound = 0;

                            UpdateStatus(SyncState.Syncing, "First Sync: reading voucher index...");
                            AddLog("Reading voucher IDs from Tally in one request (90s timeout)...");
                            var alterIds = await _tallyConnector!.GetVoucherAlterIdsAsync(company.Name, runToken);
                            AddLog($"Tally returned {alterIds.Count} voucher IDs.");
                            UpdateStatus(SyncState.Syncing, "First Sync: checking company identity...");

                            if (!string.IsNullOrWhiteSpace(company.TallyGuid) && !string.IsNullOrWhiteSpace(company.DataPath))
                            {
                                var existingLegacy = _mappingStore!.GetByGuidAndPath(VoucherOwnerId, company.TallyGuid, company.DataPath);
                                if (existingLegacy == null || existingLegacy.ConfirmationState != "confirmed")
                                {
                                    string registerSourceId = GenerateSourceId(company.DataPath);
                                    var registerResult = await _apiClient!.RegisterCompanyIdentityAsync(
                                        company.Id,
                                        company.TallyGuid,
                                        company.DataPath,
                                        registerSourceId,
                                        false
                                    );
                                    if (registerResult.Success)
                                    {
                                        _mappingStore.ConfirmCloudActivation(VoucherOwnerId, company.Id, company.TallyGuid, company.DataPath, registerSourceId);
                                    }
                                    else
                                    {
                                        SyncLogger.Log($"[CompanyIdentity] Non-fatal deferred confirmation for {company.Name}: {registerResult.Error}");
                                    }
                                }
                            }

                            if (alterIds.Count == 0)
                            {
                                AddLog("⚠️ No vouchers found in Tally");
                                continue;
                            }

                            int totalBatches = (alterIds.Count + TALLY_BATCH_SIZE - 1) / TALLY_BATCH_SIZE;
                            Status.TotalRecords = alterIds.Count;
                            Status.ProcessedRecords = 0;

                            AddLog($"📚 Historical voucher sync: {alterIds.Count} vouchers in {totalBatches} batches of {TALLY_BATCH_SIZE}");

                            for (int batchNo = 0; batchNo < totalBatches; batchNo++)
                            {
                                var ids = alterIds.Skip(batchNo * TALLY_BATCH_SIZE).Take(TALLY_BATCH_SIZE).ToList();
                                string rangeDisplay = $"batch {batchNo + 1}/{totalBatches}";

                                try 
                                {
                                    var allVouchers = await _tallyConnector!.GetVouchersByAlterRangeAsync(company.Name, ids.First(), ids.Last(), hsnCache);
                                    if (ids.Except(allVouchers.Select(v => long.TryParse(v.AlterId, out var key) ? key : 0)).Any())
                                    {
                                        AddLog($"Incomplete Tally {rangeDisplay}: expected {ids.Count}, received {allVouchers.Count}. Retrying read once before upload.");
                                        await Task.Delay(1500, runToken);
                                        allVouchers = await _tallyConnector.GetVouchersByAlterRangeAsync(company.Name, ids.First(), ids.Last(), hsnCache);
                                    }
                                    if (allVouchers.Count == 0) throw new IOException("Tally did not return the requested batch; checkpoint retained.");

                                        if (ids.Except(allVouchers.Select(v => long.TryParse(v.AlterId, out var n) ? n : 0)).Any())
                                            throw new IOException("Tally returned an incomplete voucher batch; checkpoint retained.");
                                        var saved = await PersistVoucherBatchesAsync(company, allVouchers, highValueAlerts, runToken);
                                        totalVouchersFound += saved.Vouchers;
                                        vouchersSynced += saved.Vouchers;
                                        salesSynced += saved.Sales;
                                        purchasesSynced += saved.Purchases;
                                        totalSalesAmountFetched += saved.SalesAmount;
                                    // Track Progress
                                    Status.ProcessedRecords = totalVouchersFound;
                                    UpdateStatus(SyncState.Syncing, $"Synced {totalVouchersFound} vouchers...");
                                } 
                                catch (Exception ex) 
                                {
                                    AddLog($"❌ {rangeDisplay}: {ex.Message}");
                                    throw;
                                }

                                // Tally stops answering when it is overloaded (big company, huge export).
                                // Marching through the remaining batches then keeps it hung, so bail out.
                                if (_tallyConnector!.ConsecutiveFailures >= 3)
                                {
                                    AddLog("❌ Tally is not responding - historical sync aborted. Will retry on next cycle.");
                                    break;
                                }

                                // Short pause so Tally can release memory between batches
                                await Task.Delay(500);
                            }

                            AddLog($"📊 First sync complete: {totalVouchersFound} vouchers");
                        }
                        }
                    else
                    {
                        // ======= INCREMENTAL SYNC: ALTERID-BASED =======
                            // This catches ANY modification - even 6-month old entries!
                            AddLog($"🔄 Incremental sync (ALTERID > {lastVoucherAlterId})");
                            UpdateStatus(SyncState.Syncing, "Checking for modifications...");
                            
                            // 1. Check Ledgers - Snapshot diff catches party updates even when cloud ALTERID is higher than Tally
                            var allCurrentLedgers = await _tallyConnector!.GetLedgersAsync(company.Name);
                            List<Ledger> finalLedgers = _ledgerSyncTracker.SelectLedgersToUpload(
                                company.Id,
                                allCurrentLedgers,
                                forceAll: repairLedgerMasters || lastLedgerAlterId == 0);
                            
                            // Each indexed payload batch must have complete ALTERID coverage.
                            using var indexExtractor = new TallyFastExtractor($"http://{_settings.TallySettings.Host}:{_settings.TallySettings.Port}", TALLY_BATCH_SIZE, 40);
                            var changedIds = await indexExtractor.GetModifiedVoucherAlterIdsAsync(company.Name, lastVoucherAlterId,
                                runToken);
                            Status.TotalRecords = finalLedgers.Count + changedIds.Count;
                            Status.ProcessedRecords = 0;

                            // 1. Sync modified LEDGERS
                            if (finalLedgers.Count > 0)
                            {
                                if (!await UploadListAsync("ledgers", finalLedgers, "id"))
                                    throw new IOException("Ledger master upload incomplete; repair will retry next sync.");
                                _ledgerSyncTracker.MarkUploaded(company.Id, allCurrentLedgers);
                                if (repairLedgerMasters) await _apiClient.RetireLedgerPlaceholdersAsync(company.Id);
                                ledgersSynced += finalLedgers.Count;
                                Status.ProcessedRecords += finalLedgers.Count;
                                AddLog($"📝 Updated {finalLedgers.Count} party ledgers");
                                foreach (var l in finalLedgers.Take(3))
                                {
                                    AddLog($"   → {l.Name} (ALTERID: {l.AlterId})");
                                }
                            }
                            else if (allCurrentLedgers.Count > 0)
                            {
                                AddLog("✅ Party ledgers up to date (0 changes).");
                            }
                            
                            if (changedIds.Count > 0)
                            {
                                var saved = await SyncHistoricalVouchersFastAsync(company, hsnCache, highValueAlerts,
                                    runToken, changedIds, pdfForEachVoucher: true, phaseLabel: "Incremental vouchers",
                                    invoiceLedgers: allCurrentLedgers);
                                vouchersSynced += saved.VouchersSynced;
                                salesSynced += saved.SalesSynced;
                                purchasesSynced += saved.PurchasesSynced;
                                totalSalesAmountFetched += saved.TotalSalesAmount;
                            }
                            else AddLog("✅ No voucher modifications detected.");

                            // 3. OPTIMIZATION: Removed redundant "Last 7 Days" re-fetch.
                            // The AlterID logic above already captures ALL new and modified vouchers efficiently.
                            // Re-fetching recent days caused Tally hangs due to heavy XML generation.
                            /*
                            var recentDate = DateTime.Today.AddDays(-7);
                            UpdateStatus(SyncState.FetchingData, "Checking recent entries...");
                            
                            var recentVouchers = await _tallyConnector.GetVouchersAsync(recentDate, DateTime.Today, company.Name);
                            if (recentVouchers != null && recentVouchers.Count > 0)
                            {
                                // ...
                            }
                            */
                            
                            AddLog($"📊 Incremental sync complete: {Status.TotalRecords} total records processed");
                        }

                        // ===========================================
                        // LK PARITY: party-wise Outstanding snapshot (receivable/payable)
                        // ===========================================
                        if (serverOk)
                        {
                            try
                            {
                                var outstanding = await _tallyConnector!.GetOutstandingSummariesAsync(company.Name);
                                if (outstanding.Count > 0)
                                {
                                    var osResult = await _apiClient!.ReplaceOutstandingsAsync(company.Id, outstanding);
                                    AddLog(osResult.Success
                                        ? $"💰 Outstanding: {outstanding.Count} party bill(s) uploaded (snapshot)"
                                        : $"⚠️ Outstanding upload failed: {osResult.Error}");
                                }
                            }
                            catch (Exception osEx)
                            {
                                SyncLogger.Log($"⚠️ Outstanding sync error: {osEx.Message}");
                            }
                        }

                        // ===========================================
                        // SERVER PUSH: tally_push_queue consumer (web -> TallyLink).
                        // Poll-based for now; realtime ws subscriber is a transport
                        // swap on the same table/flow.
                        // ===========================================
                        if (serverOk)
                        {
                            try
                            {
                                var pushes = await _apiClient!.FetchPendingPushesAsync(company.Id);
                                foreach (var push in pushes)
                                {
                                    AddLog($"⚡ Server push: {push.Action} ({company.Name})");
                                    string status = "done";
                                    string? pushError = null;
                                    try
                                    {
                                        if (push.Action == "sync")
                                        {
                                            // current pass already syncs this company - ack.
                                        }
                                        else if (push.Action == "import_voucher")
                                        {
                                            var voucherPusher = new TallyVoucherPusher(_tallyConnector!, _apiClient!);
                                            var (synced, failed) = await voucherPusher.ProcessPendingTransactionsAsync(company.Id, company.Name);
                                            AddLog($"⚡ Import into Tally: {synced} pushed, {failed} failed");
                                        }
                                        else
                                        {
                                            status = "failed";
                                            pushError = $"unknown action: {push.Action}";
                                        }
                                    }
                                    catch (Exception pEx)
                                    {
                                        status = "failed";
                                        pushError = pEx.Message;
                                    }
                                    await _apiClient.AckPushAsync(push.Id, status, pushError);
                                }
                            }
                            catch (Exception pqEx)
                            {
                                SyncLogger.Log($"⚠️ Push queue processing failed: {pqEx.Message}");
                            }
                        }

                        // ===========================================
                        // P1/P3 RECONCILIATION (light: index-only fetch)
                        // First sync uploads everything fresh - nothing to purge/repair,
                        // EXCEPT after an active-folder switch so stale vouchers from the
                        // previous folder that are absent in the active folder are soft-deleted.
                        // ===========================================
                        if ((!isFirstSync || switchedDataPath) && serverOk && _settings.SyncSettings.UseSafeVoucherReconciliation)
                        {
                            var (repairVouchers, repairSales, repairSalesAmount, repairPurchases) = await ReconcileVoucherIdentitiesAsync(company, hsnCache, highValueAlerts, runToken);
                            vouchersSynced += repairVouchers;
                            purchasesSynced += repairPurchases;
                            salesSynced += repairSales;
                            totalSalesAmountFetched += repairSalesAmount;
                        }
                        else if (!isFirstSync && serverOk)
                        {
                            AddLog("Voucher reconciliation paused; no deletion or repair will run.");
                        }

                        /* Orphaned code removed */

                        // LK parity: company synced OK - clear its notification ledger rows.
                        await _offlineQueue!.ClearNotificationAsync("not_synced", company.Name);

                        // =====  SYNC SUMMARY =====
                        AddLog($"");
                        AddLog($"═══════════════════════════════════════════════════");
                        AddLog($"📊 SYNC SUMMARY - {company.Name}");
                        AddLog($"═══════════════════════════════════════════════════");
                        AddLog($"   📦 Stock Items:  {stockSynced}");
                        AddLog($"   📒 Ledgers:      {ledgersSynced}");
                        AddLog($"   📄 Vouchers:     {vouchersSynced}");
                        AddLog($"   💰 Sales:        {salesSynced}");
                        AddLog($"   🛒 Purchases:    {purchasesSynced}");
                        AddLog($"   📋 Master Data:  {masterDataSynced}");
                        AddLog($"───────────────────────────────────────────────────");
                        AddLog($"   ✅ Total:        {stockSynced + ledgersSynced + vouchersSynced + salesSynced + purchasesSynced + masterDataSynced}");
                        AddLog($"═══════════════════════════════════════════════════");
                        AddLog($"");

                        // ===== UPDATE SYNC HISTORY =====
                        var companySyncError = masterPilotError == null ? _historicalCoverageError :
                            string.Join(" | ", new[] { masterPilotError, _historicalCoverageError }.Where(e => e != null));
                        if (companySyncError != null)
                            partialCompanies.Add($"{company.Name}: {companySyncError}");
                        if (!string.IsNullOrEmpty(syncHistoryId))
                        {
                            string finalStatus = companySyncError == null ? "completed" : "partial";
                            await _apiClient!.UpdateSyncHistoryAsync(
                                syncHistoryId,
                                finalStatus,
                                _cloudHistoryProgress?.Ledgers ?? ledgersSynced,
                                _cloudHistoryProgress?.Vouchers ?? vouchersSynced,
                                _cloudHistoryProgress?.Sales ?? salesSynced,
                                _cloudHistoryProgress?.Purchases ?? purchasesSynced,
                                _cloudHistoryProgress?.Stock ?? stockSynced,
                                Math.Max(Status.TotalRecords, _cloudHistoryProgress?.Total ?? 0),
                                syncedVoucherIds,
                                companySyncError
                            );
                            AddLog($"📜 Sync history saved: {syncType} sync {finalStatus}" +
                                   (companySyncError != null ? $" - {companySyncError}" : ""));
                        }
                        // Web dashboard reads companies.last_sync_at for "last synced N ago".
                        if (companySyncError == null)
                        {
                            await _apiClient!.MarkCompanySyncedAsync(company.Id);
                            NotifyCompanyProgress(company, false, 100, "Up to date", success: true, completedAt: DateTime.Now);
                        }
                        else
                        {
                            NotifyCompanyProgress(company, false, 100, "Completed with warnings", success: false, error: companySyncError, completedAt: DateTime.Now);
                        }

                        // ===== PUSH SYNC (Cloud -> Tally) =====
                        await ProcessPendingTransactionsAsync(company);

                        // ===== TELEGRAM NOTIFICATION =====
                        try
                        {
                            var currentUserId = App.AuthService?.CurrentSession?.UserId;
                            if (!string.IsNullOrEmpty(currentUserId))
                            {
                                var tgChatId = await _apiClient!.GetTelegramChatIdAsync(currentUserId);
                                if (!string.IsNullOrEmpty(tgChatId))
                                {
                                    int totalSynced = vouchersSynced + ledgersSynced + stockSynced;
                                    string telegramMsg;
                                    
                                    if (totalSynced > 0 || masterDataSynced > 0)
                                    {
                                        var sb = new StringBuilder();
                                        sb.AppendLine($"✅ <b>Sync Completed: {company.Name}</b>");
                                        sb.AppendLine();
                                        
                                        sb.AppendLine("📊 <b>Performance Stats:</b>");
                                        if (vouchersSynced > 0) sb.AppendLine($"• Vouchers: <code>{vouchersSynced}</code>");
                                        if (ledgersSynced > 0) sb.AppendLine($"• Ledgers: <code>{ledgersSynced}</code>");
                                        if (stockSynced > 0) sb.AppendLine($"• Items: <code>{stockSynced}</code>");
                                        if (masterDataSynced > 0) sb.AppendLine($"• Master Data: <code>{masterDataSynced}</code>");
                                        sb.AppendLine();

                                        if (totalSalesAmountFetched > 0)
                                        {
                                            sb.AppendLine("💰 <b>Sales Summary:</b>");
                                            sb.AppendLine($"• Total Amount: <b>₹{totalSalesAmountFetched:N2}</b>");
                                            sb.AppendLine();
                                        }

                                        if (highValueAlerts.Count > 0)
                                        {
                                            sb.AppendLine("⚠️ <b>Smart Alerts:</b>");
                                            foreach (var alert in highValueAlerts.Take(5)) // Limit to 5 alerts
                                            {
                                                sb.AppendLine($"• {alert}");
                                            }
                                            if (highValueAlerts.Count > 5) sb.AppendLine($"<i>...and {highValueAlerts.Count - 5} more</i>");
                                            sb.AppendLine();
                                        }

                                        sb.AppendLine($"<i>Time: {DateTime.Now:HH:mm:ss}</i>");
                                        telegramMsg = sb.ToString();
                                    }
                                    else
                                    {
                                        telegramMsg = $"✅ <b>Sync Status: {company.Name}</b>\n\n" +
                                                     $"📊 No changes detected. All data is up to date.\n\n" +
                                                     $"<i>Time: {DateTime.Now:HH:mm:ss}</i>";
                                    }
                                    
                                    var telegramSent = await _apiClient.SendTelegramNotificationAsync(tgChatId, telegramMsg);
                                    
                                    // SEND DAILY CLOSING REPORT (If after 8 PM)
                                    if (DateTime.Now.Hour >= 20 && totalSynced > 0)
                                    {
                                        var reportSb = new StringBuilder();
                                        reportSb.AppendLine("📊 <b>Daily Closing Report</b>");
                                        reportSb.AppendLine($"<i>{DateTime.Now:dd MMM yyyy}</i>\n");
                                        reportSb.AppendLine($"💰 Total Sales: <b>₹{totalSalesAmountFetched:N0}</b>");
                                        reportSb.AppendLine($"📥 New Vouchers: <b>{vouchersSynced}</b>");
                                        
                                        if (highValueAlerts.Count > 0)
                                        {
                                            reportSb.AppendLine("\n🌟 <b>Top Deals:</b>");
                                            foreach(var alert in highValueAlerts.Take(3)) reportSb.AppendLine($"• {alert}");
                                        }

                                        reportSb.AppendLine("\n📈 <i>Data synced successfully to Cloud.</i>");
                                        await _apiClient.SendTelegramNotificationAsync(tgChatId, reportSb.ToString());
                                    }

                                    AddLog(telegramSent ? "📨 Telegram notification sent to user." : "⚠️ Telegram notification could not be sent.");
                                }
                            }
                        }
                        catch (Exception tgEx)
                        {
                            SyncLogger.Log($"⚠️ Telegram notification failed: {tgEx.Message}");
                        }

                        // ===== WHATSAPP NOTIFICATION (QR parity with Telegram) =====
                        try
                        {
                            var currentUserId = App.AuthService?.CurrentSession?.UserId;
                            if (waReport == null && !string.IsNullOrEmpty(currentUserId))
                            {
                                var waPhone = await _apiClient!.GetConnectedWhatsAppNumberAsync();
                                if (!string.IsNullOrEmpty(waPhone))
                                {
                                    int totalSynced = vouchersSynced + ledgersSynced + stockSynced;
                                    string waMsg;

                                    if (totalSynced > 0 || masterDataSynced > 0)
                                    {
                                        var sb = new StringBuilder();
                                        sb.AppendLine($"✅ <b>Sync Completed: {company.Name}</b>");
                                        sb.AppendLine();
                                        sb.AppendLine("📊 <b>Performance Stats:</b>");
                                        if (vouchersSynced > 0) sb.AppendLine($"• Vouchers: <code>{vouchersSynced}</code>");
                                        if (ledgersSynced > 0) sb.AppendLine($"• Ledgers: <code>{ledgersSynced}</code>");
                                        if (stockSynced > 0) sb.AppendLine($"• Items: <code>{stockSynced}</code>");
                                        if (masterDataSynced > 0) sb.AppendLine($"• Master Data: <code>{masterDataSynced}</code>");
                                        sb.AppendLine();

                                        if (totalSalesAmountFetched > 0)
                                        {
                                            sb.AppendLine("💰 <b>Sales Summary:</b>");
                                            sb.AppendLine($"• Total Amount: <b>₹{totalSalesAmountFetched:N2}</b>");
                                            sb.AppendLine();
                                        }

                                        if (highValueAlerts.Count > 0)
                                        {
                                            sb.AppendLine("⚠️ <b>Smart Alerts:</b>");
                                            foreach (var alert in highValueAlerts.Take(5))
                                            {
                                                sb.AppendLine($"• {alert}");
                                            }
                                            if (highValueAlerts.Count > 5) sb.AppendLine($"<i>...and {highValueAlerts.Count - 5} more</i>");
                                            sb.AppendLine();
                                        }

                                        sb.AppendLine($"<i>Time: {DateTime.Now:HH:mm:ss}</i>");
                                        waMsg = sb.ToString();
                                    }
                                    else
                                    {
                                        waMsg = $"✅ <b>Sync Status: {company.Name}</b>\n\n" +
                                                $"📊 No changes detected. All data is up to date.\n\n" +
                                                $"<i>Time: {DateTime.Now:HH:mm:ss}</i>";
                                    }

                                    var waSent = await _apiClient.SendWhatsAppNotificationAsync(waPhone, waMsg);

                                    if (DateTime.Now.Hour >= 20 && totalSynced > 0)
                                    {
                                        var reportSb = new StringBuilder();
                                        reportSb.AppendLine("📊 <b>Daily Closing Report</b>");
                                        reportSb.AppendLine($"<i>{DateTime.Now:dd MMM yyyy}</i>\n");
                                        reportSb.AppendLine($"💰 Total Sales: <b>₹{totalSalesAmountFetched:N0}</b>");
                                        reportSb.AppendLine($"📥 New Vouchers: <b>{vouchersSynced}</b>");

                                        if (highValueAlerts.Count > 0)
                                        {
                                            reportSb.AppendLine("\n🌟 <b>Top Deals:</b>");
                                            foreach (var alert in highValueAlerts.Take(3)) reportSb.AppendLine($"• {alert}");
                                        }

                                        reportSb.AppendLine("\n📈 <i>Data synced successfully to Cloud.</i>");
                                        await _apiClient.SendWhatsAppNotificationAsync(waPhone, reportSb.ToString());
                                    }

                                    AddLog(waSent ? "📲 WhatsApp notification sent to user." : "⚠️ WhatsApp notification could not be sent (check QR helper).");
                                }
                            }
                        }
                        catch (Exception waEx)
                        {
                            SyncLogger.Log($"⚠️ WhatsApp notification failed: {waEx.Message}");
                        }

                        // ===== NEW VOUCHER PDFs → TELEGRAM + WHATSAPP =====
                        if (!isFirstSync)
                        {
                            try
                            {
                                await SendNewVoucherPdfsAsync(company, waReport);
                            }
                            catch (Exception pdfEx)
                            {
                                SyncLogger.Log($"📄 Voucher PDF batch failed: {pdfEx.Message}");
                            }
                        }
                    }
                    catch (Exception) when (runToken.IsCancellationRequested)
                    {
                        await PublishCloudSyncProgressAsync("partial", "Stopped by user; checkpoint retained.");
                        throw new OperationCanceledException(runToken);
                    }
                    catch (Exception ex)
                    {
                        failedCompanies.Add(company.Name);
                        lastCompanyError = ex.GetBaseException().Message;
                        Console.WriteLine($"❌ Error processing company {company.Name}: {ex.Message}");
                        UpdateStatus(SyncState.Error, $"Failed: {company.Name}", ex.Message);
                        NotifyCompanyProgress(company, false, 0, "Sync failed", success: false, error: lastCompanyError);

                        // TELEGRAM: Error Notification
                        try 
                        {
                            var uid = App.AuthService?.CurrentSession?.UserId;
                            if (!string.IsNullOrEmpty(uid)) 
                            {
                                var chatId = await _apiClient!.GetTelegramChatIdAsync(uid);
                                if (!string.IsNullOrEmpty(chatId)) 
                                {
                                    await _apiClient.SendTelegramNotificationAsync(chatId, $"❌ <b>Sync Failed: {company.Name}</b>\n\nError: {ex.Message}\n\n<i>Time: {DateTime.Now:HH:mm:ss}</i>");
                                }
                            }
                        } 
                        catch (Exception tgEx) { SyncLogger.Log($"⚠️ Telegram Error notification failed: {tgEx.Message}"); }

                        // WHATSAPP: Error Notification (mirrors Telegram)
                        try
                        {
                            var uid = App.AuthService?.CurrentSession?.UserId;
                            if (!string.IsNullOrEmpty(uid))
                            {
                                var waPhone = await _apiClient!.GetConnectedWhatsAppNumberAsync();
                                if (!string.IsNullOrEmpty(waPhone))
                                {
                                    await _apiClient.SendWhatsAppNotificationAsync(waPhone,
                                        $"❌ Sync Failed: {company.Name}\n\nError: {ex.Message}\n\nTime: {DateTime.Now:HH:mm:ss}");
                                }
                            }
                        }
                        catch (Exception waEx) { SyncLogger.Log($"⚠️ WhatsApp Error notification failed: {waEx.Message}"); }

                        // Update sync history with error
                        if (!string.IsNullOrEmpty(syncHistoryId))
                        {
                            await PublishCloudSyncProgressAsync("failed", ex.Message);
                        }
                    }
                }

                runToken.ThrowIfCancellationRequested();

                if (waReport != null && waReport.Sent + waReport.Failed > 0)
                {
                    AddLog($"WhatsApp: {waReport.Sent} sent, {waReport.Failed} unsent, {waReport.CopyFailures} owner notifications failed.");
                    foreach (var message in waReport.Messages())
                    {
                        if (string.IsNullOrWhiteSpace(waReport.Owner) ||
                            !await _apiClient!.SendWhatsAppNotificationAsync(waReport.Owner, message))
                            AddLog("WhatsApp summary could not be sent. Check the linked device.");
                    }
                }

                // Update final status to avoid "1 records" confusion
                Status.NextSyncTime = DateTime.Now.AddMinutes(_settings.SyncSettings.SyncIntervalMinutes);

                if (failedCompanies.Count > 0)
                {
                    var failedNames = string.Join(", ", failedCompanies.Distinct());
                    AddLog($"❌ Sync failed for: {failedNames}");
                    UpdateStatus(SyncState.Error, $"Sync failed: {failedNames}", lastCompanyError);
                    return;
                }
                if (partialCompanies.Count > 0)
                {
                    var detail = string.Join("; ", partialCompanies);
                    AddLog($"⚠️ Sync incomplete: {detail}");
                    UpdateStatus(SyncState.Error, hasMasterPilotWarning ? "Sync incomplete: see company details" : "Sync incomplete: voucher reconciliation needs attention", detail);
                    return;
                }
                Status.LastSyncTime = DateTime.Now;
                
                string msg = Status.TotalRecords == 0 
                    ? "Sync completed. No changes found." 
                    : $"Sync completed! Processed {Status.TotalRecords} records.";
                
                UpdateStatus(SyncState.Completed, msg);

                // Session completed - clear the session-level notification ledger row.
                await _offlineQueue!.ClearNotificationAsync("sync_issue", "__session__");

                // Cleanup old queue items
                await _offlineQueue!.CleanupAsync();
            }
            catch (Exception) when (runToken.IsCancellationRequested)
            {
                AddLog("⏹ Sync stopped. Pending batches and checkpoint retained.");
                UpdateStatus(SyncState.Idle, "Sync stopped; pending batches will resume next time.");
            }
            catch (Exception ex)
            {
                AddLog($"🔥 CRITICAL SYNC FAILURE: {ex.Message}");
                Console.WriteLine($"Sync failed: {ex.Message}");

                // LK parity: remember the crash so the next sync start re-announces it.
                await _offlineQueue!.UpsertNotificationAsync("sync_issue", "__session__", ex.Message);
                UpdateStatus(SyncState.Error, "Sync crashed", ex.Message);
            }
            finally
            {
                overallStopwatch.Stop();
                AddLog($"🏁 Sync session ended. Duration: {overallStopwatch.Elapsed:mm\\:ss}");
                lock (_syncLock)
                {
                    _isSyncing = false;
                }
                NotifySyncFlagsChanged();
            }
        }

        /// <summary>
        /// Sync a specific data type by fetching and then uploading
        /// </summary>
        private async Task SyncDataTypeAsync<T>(string dataType, Func<Task<List<T>>> fetchFunc)
        {
            UpdateStatus(SyncState.FetchingData, $"Fetching {dataType}...", dataType);
            var data = await fetchFunc();
            await UploadListAsync(dataType, data);
        }

        /// <summary>
        /// Upload a pre-fetched list of data to the API with conflict resolution
        /// </summary>
        private async Task<bool> UploadListAsync<T>(string dataType, List<T> data, string onConflict = "id")
        {
            var stopwatch = Stopwatch.StartNew();
            
            try
            {
                if (data == null || data.Count == 0)
                {
                    await _offlineQueue!.LogSyncAsync(dataType, 0, true, null, (int)stopwatch.ElapsedMilliseconds);
                    return true;
                }

                UpdateStatus(SyncState.Uploading, $"Syncing {dataType}: 0/{data.Count}", dataType);

                // Upload in batches
                var batchSize = Math.Max(_settings.SyncSettings.BatchSize, 100); // Force at least 100
            var batches = ChunkList(data, batchSize);
                var successCount = 0;
                var failedCount = 0;

                foreach (var batch in batches)
                {
                    (_cancellationTokenSource?.Token ?? default).ThrowIfCancellationRequested();

                    var result = await _apiClient!.SyncDataAsync(CurrentCompany!.Id, dataType, batch, onConflict);

                    if (result.Success)
                    {
                        successCount += batch.Count;
                        _cloudHistoryProgress?.AddStandalone(dataType, batch.Count);
                    }
                    else
                    {
                        failedCount += batch.Count;
                        await _offlineQueue!.EnqueueAsync(CurrentCompany!.Id, dataType, batch);
                        UpdateStatus(SyncState.Uploading, $"Error: {result.Error}", dataType);
                        SyncLogger.Log($"❌ BATCH FAILED {dataType}: {result.Error}");
                    }

                    UpdateStatus(SyncState.Uploading, $"Syncing {dataType}: {successCount + failedCount}/{data.Count}", dataType);

                    // Sync Status page isi event se bharta hai (pehle kabhi raise hi nahi hota tha -> page hamesha khaali).
                    ItemSynced?.Invoke(this, new SyncItemStatus
                    {
                        Name = $"{dataType} ({batch.Count})",
                        Type = dataType,
                        Status = result.Success ? "Success" : "Error",
                        Error = result.Success ? null : result.Error
                    });
                }

                stopwatch.Stop();
                if (failedCount > 0) _historicalCoverageError = $"{dataType}: {failedCount} records remain queued for retry.";
                await PublishCloudSyncProgressAsync();
                await _offlineQueue!.LogSyncAsync(dataType, data.Count, failedCount == 0, failedCount > 0 ? $"{failedCount} failed" : null, (int)stopwatch.ElapsedMilliseconds);
                return failedCount == 0;
            }
            catch (OperationCanceledException) when (_cancellationTokenSource?.IsCancellationRequested == true)
            {
                throw;
            }
            catch (Exception ex)
            {
                stopwatch.Stop();
                await _offlineQueue!.LogSyncAsync(dataType, 0, false, ex.Message, (int)stopwatch.ElapsedMilliseconds);
                return false;
            }
        }

        /// <summary>
        /// Process pending queue items
        /// </summary>
        private async Task ProcessQueueAsync()
        {
            // Licence gate: never process the pending queue without a valid licence.
            // Uses the cached result from RunSyncAsync() so no duplicate RPC is made.
            if (!IsSyncPermittedByLicense())
            {
                SyncLogger.Log("⛔ Queue processing blocked: no valid licence");
                return;
            }

            var pendingItems = await _offlineQueue!.GetPendingItemsAsync(companyId: CurrentCompany!.Id);

            if (pendingItems.Count == 0) return;

            UpdateStatus(SyncState.Retrying, $"Retrying {pendingItems.Count} queued batches...");

            foreach (var item in pendingItems)
            {
                // SAFETY: Skip sales/purchases from queue as they might be poisoned with nested items
                if (item.DataType == "sales" || item.DataType == "purchases")
                {
                    SyncLogger.Log($"⚠️ Skipping queued {item.DataType} retry (preventing nested data issue)");
                    await _offlineQueue.MarkCompletedAsync(item.Id);
                    continue;
                }

                try
                {
                    bool success = false;
                    
                    // FIX: Strong Typing to prevent Type Erasure for Vouchers
                    if (item.DataType == "vouchers")
                    {
                        var data = JsonConvert.DeserializeObject<List<Voucher>>(item.JsonData);
                        if (data != null && data.Count > 0)
                        {
                            await PersistVoucherBatchesAsync(CurrentCompany!, data, new List<string>(), _cancellationTokenSource?.Token ?? default);
                            success = true;
                        }
                    }
                    else if (item.DataType == WhatsAppVoucherReceiptQueueType)
                    {
                        var receipt = JsonConvert.DeserializeObject<List<WhatsAppVoucherReceipt>>(item.JsonData)?.SingleOrDefault();
                        success = receipt != null
                            && string.Equals(receipt.OwnerId, VoucherOwnerId, StringComparison.OrdinalIgnoreCase)
                            && await _apiClient!.RecordVoucherWhatsAppSentAsync(item.CompanyId, receipt.VoucherId, receipt.SentAt);
                    }
                    else if (item.DataType.Contains("ledger"))
                    {
                        var data = JsonConvert.DeserializeObject<List<Ledger>>(item.JsonData);
                        if (data != null && data.Count > 0)
                        {
                            success = await ProcessTypedBatch(item, data, "id");
                        }
                    }
                    else if (item.DataType.Contains("stock"))
                    {
                         // Stock items
                        var data = JsonConvert.DeserializeObject<List<object>>(item.JsonData);
                         if (data != null && data.Count > 0)
                        {
                            success = await ProcessTypedBatch(item, data, "id");
                        }
                    }
                    else
                    {
                        // Fallback for others
                        var data = JsonConvert.DeserializeObject<List<object>>(item.JsonData);
                        if (data != null && data.Count > 0)
                        {
                             success = await ProcessTypedBatch(item, data, "id");
                        }
                    }

                    if (success)
                    {
                        await _offlineQueue.MarkCompletedAsync(item.Id);
                    }
                    else
                    {
                        await _offlineQueue.MarkFailedAsync(item.Id, "Queued batch could not be uploaded. See the sync log for details.");
                    }
                }
                catch (Exception ex)
                {
                    await _offlineQueue.MarkFailedAsync(item.Id, ex.Message);
                    SyncLogger.Log($"❌ QUEUE ITEM FAILED: {ex.Message}");
                    if (item.DataType == "vouchers") throw;
                }
            }
        }

        // Helper to process batches with correct type
        private async Task<bool> ProcessTypedBatch<T>(SyncQueueItem item, List<T> data, string pk)
        {
            var batchSize = Math.Max(_settings.SyncSettings.BatchSize, 100);
            var batches = ChunkList(data, batchSize);
            
            foreach (var batch in batches)
            {
                SyncLogger.Log($"QUEUE RETRY → {item.DataType} | PK={pk} | Batch={batch.Count}");
                var result = await _apiClient!.SyncDataAsync(item.CompanyId, item.DataType, batch, pk);
                
                if (!result.Success)
                {
                    SyncLogger.Log($"❌ RETRY FAILED: {result.Error}");
                    return false;
                }
            }
            return true;
        }

        /// <summary>
        /// Get queue statistics
        /// </summary>
        public async Task<(int Pending, int Failed, int Completed)> GetQueueStatsAsync()
        {
            return await _offlineQueue!.GetQueueStatsAsync();
        }

        /// <summary>
        /// Get recent sync logs
        /// </summary>
        public async Task<List<SyncLogEntry>> GetSyncLogsAsync(int limit = 50)
        {
            return await _offlineQueue!.GetRecentLogsAsync(limit);
        }

        /// <summary>
        /// Get current settings
        /// </summary>
        public AppSettings GetSettings() => _settings;

        /// <summary>
        /// Update status and notify listeners
        /// </summary>
        private void UpdateStatus(SyncState state, string message, string? entityName = null)
        {
            Status.State = state;
            Status.Message = message;
            Status.CurrentOperation = entityName;
            Status.Error = state == SyncState.Error ? entityName : null;

            StatusChanged?.Invoke(this, Status);
            if (_isSyncing && CurrentCompany != null && state is not (SyncState.Error or SyncState.Completed or SyncState.Idle))
            {
                var pct = Status.TotalRecords > 0 ? Math.Max(5, Status.ProgressPercentage) : 15;
                NotifyCompanyProgress(CurrentCompany, true, pct, message);
            }
        }

        private void AddLog(string message)
        {
            SyncLogRequested?.Invoke(this, message);
        }

        /// <summary>
        /// Split list into batches
        /// </summary>
        private static List<List<T>> ChunkList<T>(List<T> list, int chunkSize)
        {
            var chunks = new List<List<T>>();
            for (int i = 0; i < list.Count; i += chunkSize)
            {
                chunks.Add(list.GetRange(i, Math.Min(chunkSize, list.Count - i)));
            }
            return chunks;
        }

        /// <summary>
        /// Helper to get display name from any Tally model
        /// </summary>
        private string GetItemDisplayName(object item)
        {
            if (item == null) return "Unknown";
            
            // Try to find Name, VoucherNumber, or InvoiceNumber property
            var type = item.GetType();
            var nameProp = type.GetProperty("Name") ?? 
                           type.GetProperty("VoucherNumber") ?? 
                           type.GetProperty("InvoiceNumber");
            
            if (nameProp != null)
            {
                return nameProp.GetValue(item)?.ToString() ?? "Unnamed";
            }

            return item.ToString() ?? "Unnamed";
        }

        // ============================================
        // TWO-WAY SYNC: Push Cloud entries TO Tally
        // ============================================

        /// <summary>
        /// Process pending transactions from Cloud and push them to Tally
        /// Called when Tally is open and sync runs
        /// </summary>
        private async Task ProcessPendingTransactionsAsync(Company company)
        {
            // Two-way push delegates to TallyVoucherPusher: rich voucher XML (items,
            // GST split, resolved real Sales ledger) instead of the old stub push.
            if (_tallyConnector == null || _apiClient == null) return;
            _voucherPusher ??= new TallyVoucherPusher(_tallyConnector, _apiClient);
            await _voucherPusher.ProcessPendingTransactionsAsync(company.Id, company.Name);
        }

        /// <summary>
        /// Normalize voucher type from database format to valid Tally voucher type.
        /// Database may store table names like "VOUCHERS" or generic types.
        /// Tally requires exact type names: Sales, Purchase, Receipt, Payment, Journal, etc.
        /// </summary>
        private string NormalizeTallyVoucherType(string rawType, dynamic voucherData)
        {
            if (string.IsNullOrEmpty(rawType)) return "Receipt";

            // 1. First try to get the actual voucher type from the voucher data itself
            string? typeFromData = null;
            try
            {
                typeFromData = voucherData?.voucher_type_name?.ToString() ??
                               voucherData?.voucherTypeName?.ToString() ??
                               voucherData?.voucher_type?.ToString() ??
                               voucherData?.voucherType?.ToString() ??
                               voucherData?.type?.ToString();
            }
            catch { /* dynamic access may fail, ignore */ }

            // If we found a type in voucher data and it's a valid Tally type, use it
            if (!string.IsNullOrEmpty(typeFromData))
            {
                var normalizedFromData = MapToTallyType(typeFromData);
                if (normalizedFromData != null)
                {
                    SyncLogger.Log($"   📎 Resolved voucher type from data: '{rawType}' → '{normalizedFromData}'");
                    return normalizedFromData;
                }
            }

            // 2. Try to map the raw type directly
            var mapped = MapToTallyType(rawType);
            if (mapped != null) return mapped;

            // 3. If type is generic (VOUCHERS, TRANSACTION, etc.), try to infer from data shape
            var upperType = rawType.Trim().ToUpper();
            if (upperType == "VOUCHERS" || upperType == "TRANSACTION" || upperType == "ENTRY")
            {
                // Try to infer from amount sign or available fields
                try
                {
                    bool hasItems = voucherData?.items != null;
                    string? cashBankLedger = voucherData?.cash_bank_ledger?.ToString();

                    if (hasItems)
                    {
                        // Has inventory items → likely Sales or Purchase
                        return "Sales";
                    }
                    else if (!string.IsNullOrEmpty(cashBankLedger))
                    {
                        // Has cash/bank ledger → likely Receipt or Payment
                        return "Receipt";
                    }
                }
                catch { /* dynamic access may fail */ }

                // Default fallback for generic types
                SyncLogger.Log($"   ⚠️ Could not determine voucher type from '{rawType}', defaulting to 'Receipt'");
                return "Receipt";
            }

            // 4. Last resort: return as-is (may fail in Tally if not valid)
            SyncLogger.Log($"   ⚠️ Unknown voucher type: '{rawType}', passing as-is to Tally");
            return rawType;
        }

        /// <summary>
        /// Map common variations to exact Tally voucher type names.
        /// Returns null if no mapping found.
        /// </summary>
        private static string? MapToTallyType(string type)
        {
            if (string.IsNullOrEmpty(type)) return null;

            return type.Trim().ToUpper() switch
            {
                // Exact matches
                "SALES" => "Sales",
                "SALE" => "Sales",
                "SALES INVOICE" => "Sales",
                "PURCHASE" => "Purchase",
                "PURCHASES" => "Purchase",
                "PURCHASE INVOICE" => "Purchase",
                "RECEIPT" => "Receipt",
                "RECEIPTS" => "Receipt",
                "PAYMENT" => "Payment",
                "PAYMENTS" => "Payment",
                "JOURNAL" => "Journal",
                "JOURNALS" => "Journal",
                "CONTRA" => "Contra",
                "CREDIT NOTE" => "Credit Note",
                "CREDIT_NOTE" => "Credit Note",
                "CREDITNOTE" => "Credit Note",
                "DEBIT NOTE" => "Debit Note",
                "DEBIT_NOTE" => "Debit Note",
                "DEBITNOTE" => "Debit Note",
                "SALES ORDER" => "Sales Order",
                "PURCHASE ORDER" => "Purchase Order",
                "DELIVERY NOTE" => "Delivery Note",
                "RECEIPT NOTE" => "Receipt Note",
                _ => null // Unknown
            };
        }

        /// <summary>
        /// Every full index retrieval is logged with its real coverage. A partial index
        /// (missing dates, or fewer vouchers than the cloud) must not be treated as
        /// complete history and must never drive deletions.
        /// </summary>
        private bool VerifyIndexCoverage(Company company, List<VoucherIndexEntry> index, int cloudCount)
        {
            var dated = index.Where(e => e.Date.HasValue).ToList();
            string minDate = dated.Count > 0 ? dated.Min(e => e.Date)!.Value.ToString("yyyy-MM-dd") : "unknown";
            string maxDate = dated.Count > 0 ? dated.Max(e => e.Date)!.Value.ToString("yyyy-MM-dd") : "unknown";
            bool ok = (TallyHistoryPeriod.Minimum.HasValue && index.Count == 0 && cloudCount == 0)
                || index.Count > 0
                && (dated.Count == 0 || dated.Count >= index.Count * 9 / 10)
                // Cloud rows include soft-deleted ones, and Tally deletions are legitimate;
                // only a material shortfall (missing years) means coverage is unproven.
                && (cloudCount < 0 || index.Count >= cloudCount - Math.Max(5, cloudCount / 10));
            string line = $"[Completeness] {company.Name} ({company.Id}) requested={TallyHistoryPeriod.Minimum?.ToString("yyyy-MM-dd") ?? "company-books-start"}..including-future " +
                          $"index={index.Count} dates={minDate}..{maxDate} cloud={cloudCount} verified={ok}";
            SyncLogger.Log(line);
            AddLog(line);
            if (!ok)
            {
                _historicalCoverageError = $"Historical index incomplete: Tally {index.Count} ({minDate}..{maxDate}) vs cloud {cloudCount}.";
                AddLog("⚠️ Historical coverage not verified - sync will be marked partial and deletion is not allowed.");
            }
            return ok;
        }

        private async Task<(int, int, decimal, int)> ReconcileVoucherIdentitiesAsync(Company company, Dictionary<string, string> hsnCache, List<string> highValueAlerts, CancellationToken ct)
        {
            try
            {
                var tally = await _tallyConnector!.GetVoucherIndexFullAsync(company.Name);
                if (ct.IsCancellationRequested) ct.ThrowIfCancellationRequested();
                if (tally.Count == 0) { _historicalCoverageError = "Tally index empty; deletion could not be verified."; AddLog("⚠️ Reconciliation skipped: Tally index unavailable."); return (0, 0, 0, 0); }
                var cloud = await _apiClient!.GetVoucherIdentitySnapshotAsync(company.Id);
                if (ct.IsCancellationRequested) ct.ThrowIfCancellationRequested();
                if (cloud == null) { _historicalCoverageError = "Cloud identity snapshot incomplete; deletion could not be verified."; AddLog("⚠️ Reconciliation skipped: cloud identity snapshot incomplete."); return (0, 0, 0, 0); }
                var diff = VoucherReconciliation.Compare(tally, cloud);
                SyncLogger.Log($"[Reconcile] Tally={tally.Count}, cloud={cloud.Count}, restore={diff.RestoreCandidates.Count}, repair={diff.MissingAlterIds.Count}, possible_deleted={diff.PossibleDeletedIds.Count}, ambiguous={diff.AmbiguousRows}.");
                AddLog($"🔎 Reconcile: {diff.RestoreCandidates.Count} to restore, {diff.MissingAlterIds.Count} missing/changed, {diff.PossibleDeletedIds.Count} possible deleted, {diff.AmbiguousRows} ambiguous.");
                foreach (var suspect in cloud.Where(v => diff.PossibleDeletedIds.Contains(v.Id)).Take(20))
                {
                    var description = $"{suspect.PartyName ?? "Unknown party"} | {suspect.VoucherType ?? "Voucher"} #{suspect.VoucherNumber ?? "?"} | id {suspect.Id}".Replace("\r", " ").Replace("\n", " ");
                    SyncLogger.Log($"[Reconcile] Possible deleted (not yet confirmed): {description}");
                }

                // Phase 1: Restore any live Tally vouchers that were wrongly soft-deleted in cloud.
                if (diff.RestoreCandidates.Count > 0 && _settings.SyncSettings.UseSafeVoucherReconciliation && !ct.IsCancellationRequested)
                {
                    var toRestore = VoucherReconciliation.SafeRestoreCandidates(tally, cloud, diff, company.Id);
                    if (toRestore.Count > 0)
                    {
                        var restored = await _apiClient!.RestoreReconciledVouchersAsync(company.Id, toRestore);
                        AddLog($"♻️ Restored {restored}/{toRestore.Count} live Tally voucher(s) on web.");
                        SyncLogger.Log($"[Reconcile] Restored {restored}/{toRestore.Count} live vouchers.");
                        if (restored != toRestore.Count)
                        {
                            _historicalCoverageError = $"Voucher restore incomplete ({restored}/{toRestore.Count}); deletion skipped.";
                            AddLog("⚠️ Voucher restore incomplete; deletion checks skipped this cycle.");
                        }
                        else
                        {
                            cloud = await _apiClient!.GetVoucherIdentitySnapshotAsync(company.Id);
                            if (ct.IsCancellationRequested) ct.ThrowIfCancellationRequested();
                            if (cloud == null)
                            {
                                _historicalCoverageError = "Cloud identity snapshot incomplete after restore; deletion could not be verified.";
                                AddLog("⚠️ Reconciliation skipped: cloud identity snapshot incomplete after restore.");
                                return (0, 0, 0, 0);
                            }
                            diff = VoucherReconciliation.Compare(tally, cloud);
                        }
                    }
                }

                // Phase 2: Repair missing/edited vouchers before evaluating deletions.
                var repairResult = (0, 0, 0m, 0);
                if (diff.MissingAlterIds.Count > 0 && _settings.SyncSettings.UseSafeVoucherReconciliation && !ct.IsCancellationRequested)
                {
                    AddLog($"🧩 Repairing {diff.MissingAlterIds.Count} identified voucher(s) by ALTERID.");
                    repairResult = await SyncHistoricalVouchersFastAsync(company, hsnCache, highValueAlerts, ct,
                        diff.MissingAlterIds, pdfForEachVoucher: true, phaseLabel: "Reconciliation repair");
                    if (repairResult.Item1 > 0 && diff.PossibleDeletedIds.Count > 0 && _historicalCoverageError == null)
                    {
                        cloud = await _apiClient!.GetVoucherIdentitySnapshotAsync(company.Id);
                        if (ct.IsCancellationRequested) ct.ThrowIfCancellationRequested();
                        if (cloud == null)
                        {
                            _historicalCoverageError = "Cloud identity snapshot incomplete after repair; deletion could not be verified.";
                            AddLog("⚠️ Deletion verification skipped: cloud identity snapshot incomplete after repair.");
                            return repairResult;
                        }
                        diff = VoucherReconciliation.Compare(tally, cloud);
                    }
                }

                // Phase 3: Verified soft-deletions.
                // A smaller index is expected after deletions. Prove completeness using
                // two stable identity snapshots and the independent ALTERID export instead
                // of comparing counts with stale cloud records.
                if (diff.PossibleDeletedIds.Count > 0 && _historicalCoverageError == null && _settings.SyncSettings.UseSafeVoucherReconciliation && !ct.IsCancellationRequested)
                {
                    var secondIndex = await _tallyConnector!.GetVoucherIndexFullAsync(company.Name);
                    var tallyAlterIds = await _tallyConnector!.GetVoucherAlterIdsAsync(company.Name);
                    var candidates = VoucherReconciliation.SafeDeleteCandidates(tally, secondIndex, tallyAlterIds, cloud, diff, out var safetyReason, company.Id);
                    if (candidates.Count == 0)
                    {
                        _historicalCoverageError = $"Voucher deletion not verified: {safetyReason}";
                        AddLog("⚠️ Deletion skipped: identity or snapshot safety checks did not pass.");
                        SyncLogger.Log($"[Reconcile] Deletion skipped: {safetyReason}.");
                    }
                    foreach (var voucher in candidates)
                    {
                        if (ct.IsCancellationRequested || !_settings.SyncSettings.UseSafeVoucherReconciliation) break;
                        var label = $"{voucher.PartyName ?? "Unknown party"} | {voucher.VoucherType ?? "Voucher"} #{voucher.VoucherNumber ?? "?"} | id {voucher.Id}".Replace("\r", " ").Replace("\n", " ");
                        if (await _apiClient!.SoftDeleteReconciledVoucherAsync(company.Id, voucher))
                        {
                            AddLog($"🗑 Deleted in Tally; hidden on web: {label}");
                            SyncLogger.Log($"[Reconcile] Soft-deleted: {label}");
                        }
                        else
                        {
                            _historicalCoverageError = $"Web deletion not confirmed: {label}";
                            AddLog($"⚠️ Could not verify web deletion: {label}");
                            SyncLogger.Log($"[Reconcile] Delete not confirmed: {label}");
                        }
                    }
                }
                return repairResult;
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"[Reconcile] Aborted safely: {ex.Message}");
                AddLog("⚠️ Reconciliation stopped; pending batches will be retried first next cycle.");
                throw;
            }
        }

        private string VoucherOwnerId => App.AuthService?.CurrentSession?.UserId
            ?? throw new InvalidOperationException("Sign in before resuming voucher batches.");

        private async Task PublishCloudSyncProgressAsync(string status = "running", string? error = null)
        {
            var progress = _cloudHistoryProgress;
            if (progress == null) return;
            var saved = await _apiClient!.UpdateSyncHistoryAsync(progress.HistoryId, status,
                progress.Ledgers, progress.Vouchers, progress.Sales, progress.Purchases, progress.Stock,
                Math.Max(Status.TotalRecords, progress.Total), errorMessage: error);
            if (!saved) SyncLogger.Log("Cloud history progress update failed; voucher checkpoint is unaffected.");
        }

        private async Task UploadRequiredVoucherDataAsync<T>(string table, List<T> rows, string conflict = "id")
        {
            int sent = 0;
            UpdateStatus(SyncState.Uploading, $"Uploading {table.Replace('_', ' ')}: 0/{rows.Count}", table);
            foreach (var batch in rows.Chunk(TALLY_BATCH_SIZE))
            {
                (_cancellationTokenSource?.Token ?? default).ThrowIfCancellationRequested();
                var result = await _apiClient!.SyncDataAsync(CurrentCompany!.Id, table, batch.ToList(), conflict);
                if (!result.Success) throw new IOException($"{table} upload failed: {result.Error}");
                sent += batch.Length;
                UpdateStatus(SyncState.Uploading, $"Uploading {table.Replace('_', ' ')}: {sent}/{rows.Count}", table);
            }
        }

        private async Task<(int Vouchers, int Sales, decimal SalesAmount, int Purchases)> ReplayVoucherBatchesAsync(
            Company company, List<string> highValueAlerts, CancellationToken ct)
        {
            int voucherCount = 0, salesCount = 0, purchaseCount = 0;
            decimal salesAmount = 0;
            int batchVoucherCount = 0, batchSalesCount = 0, batchPurchaseCount = 0;
            await _voucherJournal!.ReplayAsync(VoucherOwnerId, company.Id, async (json, token) =>
            {
                var vouchers = VoucherBatchPayloadCodec.Deserialize(json);
                if (vouchers.Count == 0) throw new InvalidDataException("Empty voucher journal payload.");
                vouchers.RemoveAll(v => !TallyHistoryPeriod.Includes(v.VoucherDate));
                batchVoucherCount = vouchers.Count;
                batchSalesCount = 0;
                batchPurchaseCount = 0;
                if (vouchers.Count == 0) return; // Retry batch aged out at FY rollover.
                token.ThrowIfCancellationRequested();
                await UploadRequiredVoucherDataAsync("vouchers", vouchers);
                await _apiClient!.SyncVoucherEntriesAsync(company.Id, vouchers, requireComplete: true,
                    progress: (stage, done, total) => UpdateStatus(SyncState.Uploading, $"Uploading {stage}: {done}/{total}", stage));
                const decimal HighValueThreshold = 50000;
                var salesVouchers = vouchers.Where(v => v.VoucherType.Contains("Sales", StringComparison.OrdinalIgnoreCase)).ToList();
                if (salesVouchers.Count > 0)
                {
                    var sales = _tallyConnector!.MapVouchersToSales(salesVouchers, company.Name);
                    if (sales.Count > 0)
                    {
                        var salesFlat = sales.Select(s => new {
                            id = s.Id, voucher_id = s.VoucherId, company_id = s.CompanyId,
                            invoice_number = s.InvoiceNumber, invoice_date = s.InvoiceDate,
                            party_ledger_id = s.PartyLedgerId, party_ledger_name = s.PartyLedgerName,
                            party_gstin = s.PartyGstin, place_of_supply = s.PlaceOfSupply,
                            gross_amount = s.GrossAmount, discount_amount = s.DiscountAmount,
                            taxable_amount = s.TaxableAmount, cgst_amount = s.CgstAmount,
                            sgst_amount = s.SgstAmount, igst_amount = s.IgstAmount,
                            cess_amount = s.CessAmount, round_off = s.RoundOff,
                            net_amount = s.NetAmount, is_cancelled = s.IsCancelled,
                            narration = s.Narration, master_id = s.MasterId, alter_id = s.AlterId
                        }).ToList();
                        await UploadRequiredVoucherDataAsync("sales", salesFlat, "id");
                        salesCount += sales.Count;
                        batchSalesCount += sales.Count;

                        var salesIds = sales.Select(s => s.Id).ToList();
                        await _apiClient!.PruneVoucherChildRowsAsync(company.Id, "sales_items", "sale_id", salesIds);
                        var salesItems = sales.Where(s => s.Items != null).SelectMany(s => s.Items!).ToList();
                        if (salesItems.Any()) await UploadRequiredVoucherDataAsync("sales_items", salesItems, "id");

                        salesAmount += sales.Sum(s => s.NetAmount);
                        foreach (var s in sales.Where(s => s.NetAmount >= HighValueThreshold))
                        {
                            highValueAlerts.Add($"💰 High Value Sale: <b>{s.PartyLedgerName}</b> - ₹{s.NetAmount:N0}");
                        }
                    }
                }

                var purchaseVouchers = vouchers.Where(v => v.VoucherType.Contains("Purchase", StringComparison.OrdinalIgnoreCase)).ToList();
                if (purchaseVouchers.Count > 0)
                {
                    var purchases = _tallyConnector!.MapVouchersToPurchases(purchaseVouchers, company.Name);
                    if (purchases.Count > 0)
                    {
                        var purchasesFlat = purchases.Select(p => new {
                            id = p.Id, voucher_id = p.VoucherId, company_id = p.CompanyId,
                            invoice_number = p.InvoiceNumber, invoice_date = p.InvoiceDate,
                            party_ledger_id = p.PartyLedgerId, party_ledger_name = p.PartyLedgerName,
                            party_gstin = p.PartyGstin, gross_amount = p.GrossAmount,
                            discount_amount = p.DiscountAmount, taxable_amount = p.TaxableAmount,
                            cgst_amount = p.CgstAmount, sgst_amount = p.SgstAmount,
                            igst_amount = p.IgstAmount, cess_amount = p.CessAmount,
                            round_off = p.RoundOff, net_amount = p.NetAmount,
                            is_cancelled = p.IsCancelled, narration = p.Narration,
                            master_id = p.MasterId, alter_id = p.AlterId
                        }).ToList();
                        await UploadRequiredVoucherDataAsync("purchases", purchasesFlat, "id");
                        purchaseCount += purchases.Count;
                        batchPurchaseCount += purchases.Count;

                        var purchaseIds = purchases.Select(p => p.Id).ToList();
                        await _apiClient!.PruneVoucherChildRowsAsync(company.Id, "purchase_items", "purchase_id", purchaseIds);
                        var purchaseItems = purchases.Where(p => p.Items != null).SelectMany(p => p.Items!).ToList();
                        if (purchaseItems.Any()) await UploadRequiredVoucherDataAsync("purchase_items", purchaseItems, "id");
                    }
                }

                var voucherIdsInBatch = vouchers.Select(v => v.VoucherId).ToList();
                await _apiClient!.PruneVoucherChildRowsAsync(company.Id, "bill_allocations", "voucher_id", voucherIdsInBatch);
                var billAlloc = _tallyConnector!.ExtractBillAllocations(vouchers, company.Name);
                if (billAlloc.Count > 0) await UploadRequiredVoucherDataAsync("bill_allocations", billAlloc, "id");

                await _apiClient!.PruneVoucherChildRowsAsync(company.Id, "bank_allocations", "voucher_id", voucherIdsInBatch);
                var bankAlloc = _tallyConnector!.ExtractBankAllocations(vouchers, company.Name);
                if (bankAlloc.Count > 0) await UploadRequiredVoucherDataAsync("bank_allocations", bankAlloc, "id");

                var notes = _tallyConnector!.ExtractDebitCreditNotes(vouchers, company.Name);
                if (notes.Count > 0) await UploadRequiredVoucherDataAsync("debit_credit_notes", notes, "id");


                token.ThrowIfCancellationRequested();
                voucherCount += vouchers.Count;
            }, ct, async _ =>
            {
                // This runs only AFTER the durable batch checkpoint has committed.
                _cloudHistoryProgress?.AddCompletedVoucherBatch(batchVoucherCount, batchSalesCount, batchPurchaseCount);
                Status.ProcessedRecords += batchVoucherCount;
                UpdateStatus(SyncState.Syncing, $"Saved {Status.ProcessedRecords} vouchers with all dependent data.");
                await PublishCloudSyncProgressAsync();
            });
            if (voucherCount > 0) AddLog($"✅ Fully saved {voucherCount} vouchers with all dependent data; checkpoint committed.");
            return (voucherCount, salesCount, salesAmount, purchaseCount);
        }

        private async Task<(int Vouchers, int Sales, decimal SalesAmount, int Purchases)> PersistVoucherBatchesAsync(
            Company company, List<Voucher> vouchers, List<string> highValueAlerts, CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            foreach (var voucher in vouchers) EffectiveStockGst.FillMissing(voucher, _invoiceStock);
            var ordered = vouchers.Where(v => TallyHistoryPeriod.Includes(v.VoucherDate)).Select(v => new { Voucher = v, Alter = long.TryParse(v.AlterId, out var id) ? id : 0 })
                .OrderBy(v => v.Alter).ToList();
            if (ordered.Any(v => v.Alter <= 0)) throw new InvalidDataException("Cannot checkpoint vouchers without a valid ALTERID.");
            var batches = ordered.Chunk(TALLY_BATCH_SIZE).Select(batch => new VoucherBatchPayload(
                VoucherBatchPayloadCodec.Serialize(batch.Select(v => v.Voucher).ToList()), batch.Max(v => v.Alter))).ToList();
            _voucherJournal!.Enqueue(VoucherOwnerId, company.Id, batches);
            return await ReplayVoucherBatchesAsync(company, highValueAlerts, ct);
        }

        private async Task<(int VouchersSynced, int SalesSynced, decimal TotalSalesAmount, int PurchasesSynced)> SyncHistoricalVouchersFastAsync(
            Company company, 
            Dictionary<string, string> hsnCache,
            List<string> highValueAlerts,
            CancellationToken ct,
            IReadOnlyCollection<long>? onlyAlterIds = null,
            bool pdfForEachVoucher = false,
            string phaseLabel = "Historical sync",
            IReadOnlyCollection<Ledger>? invoiceLedgers = null)
        {
            int totalVouchers = 0;
            int totalSales = 0;
            int totalPurchases = 0;
            decimal salesAmount = 0;

            using var extractor = new TallyFastExtractor($"http://{_settings.TallySettings.Host}:{_settings.TallySettings.Port}", _settings.SyncSettings.BatchSize, 40);

            List<long> alterIds;
            int cloudBefore = -1;
            if (onlyAlterIds != null)
            {
                alterIds = onlyAlterIds.Where(n => n > 0).Distinct().OrderBy(n => n).ToList();
            }
            else
            {
                AddLog("⚡ [FastExtractor] Reading full voucher index...");
                SyncLogger.Log("[FastExtractor] Historical: reading full voucher index");
                var index = await _tallyConnector!.GetVoucherIndexFullAsync(company.Name);
                alterIds = index.Select(e => long.TryParse((e.AlterId ?? string.Empty).Trim(), out var n) ? n : 0)
                    .Where(n => n > 0).Distinct().OrderBy(n => n).ToList();

                cloudBefore = await _apiClient!.GetVoucherCountAsync(company.Id);
                VerifyIndexCoverage(company, index, cloudBefore);
            }

            if (alterIds.Count == 0)
            {
                AddLog("⚠️ [FastExtractor] Tally returned no voucher ALTERIDs. Skipping historical voucher sync.");
                return (0, 0, 0, 0);
            }

            int batchCount = (alterIds.Count + TALLY_BATCH_SIZE - 1) / TALLY_BATCH_SIZE;
            AddLog($"📚 [FastExtractor] {phaseLabel}: {alterIds.Count} vouchers in {batchCount} ALTERID batches ({alterIds[0]}..{alterIds[^1]})");
            SyncLogger.Log($"[FastExtractor] {phaseLabel}: {alterIds.Count} vouchers in {batchCount} ALTERID batches ({alterIds[0]}..{alterIds[^1]})");
            Status.TotalRecords = alterIds.Count;
            Status.ProcessedRecords = 0;

            var partyLedgers = invoiceLedgers?.GroupBy(l => l.Name.Trim(), StringComparer.OrdinalIgnoreCase)
                .Where(g => g.Count() == 1).ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
            for (int batchNo = 0; batchNo < batchCount; batchNo++)
            {
                ct.ThrowIfCancellationRequested();

                var batch = alterIds.Skip(batchNo * TALLY_BATCH_SIZE).Take(TALLY_BATCH_SIZE).ToList();
                string rangeDisplay = $"batch {batchNo + 1}/{batchCount}";
                try
                {
                    UpdateStatus(SyncState.FetchingData, $"Reading vouchers ({rangeDisplay})…", "vouchers");
                    var vouchers = _settings.SyncSettings.UseFastExtractor
                        ? await extractor.GetVouchersByAlterIdsAsync(company.Name, batch, hsnCache, ct)
                        : await _tallyConnector!.GetVouchersByAlterRangeAsync(company.Name, batch.First(), batch.Last(), hsnCache);
                    ct.ThrowIfCancellationRequested();
                    var missing = batch.Except(vouchers.Select(v => long.TryParse(v.AlterId, out var id) ? id : 0)).ToArray();
                    if (missing.Length > 0)
                    {
                        AddLog($"Retrying {rangeDisplay}: {missing.Length} missing ALTERIDs. Reading again before saving.");
                        await Task.Delay(1500, ct);
                        vouchers = await _tallyConnector!.GetVouchersByAlterRangeAsync(company.Name, batch.First(), batch.Last(), hsnCache);
                        ct.ThrowIfCancellationRequested();
                        missing = batch.Except(vouchers.Select(v => long.TryParse(v.AlterId, out var key) ? key : 0)).ToArray();
                    }
                    if (missing.Length > 0)
                    {
                        var transportDetail = _settings.SyncSettings.UseFastExtractor && !string.IsNullOrWhiteSpace(extractor.LastTransportError)
                            ? $" (Tally transport: {extractor.LastTransportError})"
                            : string.Empty;
                        throw new IOException($"Tally returned an incomplete {rangeDisplay}; missing ALTERIDs: {string.Join(", ", missing.Take(8))}{transportDetail}. Checkpoint retained.");
                    }
                    // A voucher is "new" only if the cloud did not have its id before this upload;
                    // re-synced (repaired) rows must not be sent to Telegram again.
                    List<Voucher>? newVouchers = null;
                    if (pdfForEachVoucher)
                    {
                        var existingIds = await _apiClient!.GetExistingVoucherIdsAsync(company.Id, vouchers);
                        newVouchers = vouchers.Where(v => TallyHistoryPeriod.Includes(v.VoucherDate) && !existingIds.Contains(v.Id)).ToList();
                    }

                    var saved = await PersistVoucherBatchesAsync(company, vouchers, highValueAlerts, ct);
                    totalVouchers += saved.Vouchers;
                    totalSales += saved.Sales;
                    totalPurchases += saved.Purchases;
                    salesAmount += saved.SalesAmount;

                    if (newVouchers != null)
                    {
                        foreach (var voucher in newVouchers.Where(VoucherPdfHtml.IsInvoice))
                        {
                            Ledger? party = null;
                            partyLedgers?.TryGetValue(voucher.PartyName?.Trim() ?? "", out party);
                            VoucherPdfHtml.EnrichFromMasters(voucher, party, _invoiceStock);
                        }
                        _vouchersToPdf.AddRange(newVouchers);
                    }

                    Status.ProcessedRecords = totalVouchers;
                    UpdateStatus(SyncState.Syncing, $"Saved {totalVouchers}/{alterIds.Count} vouchers with all dependent data.");
                    AddLog($"✅ [FastExtractor] {vouchers.Count} vouchers ({rangeDisplay})");
                }
                catch (Exception ex)
                {
                    AddLog($"❌ [FastExtractor] {rangeDisplay}: {ex.Message}");
                    throw;
                }

                var consecutiveFailures = _settings.SyncSettings.UseFastExtractor
                    ? extractor.ConsecutiveFailures
                    : _tallyConnector!.ConsecutiveFailures;
                if (consecutiveFailures >= 3)
                {
                    AddLog($"❌ Tally not responding - {phaseLabel.ToLowerInvariant()} aborted. Will retry next cycle.");
                    break;
                }
                await Task.Delay(500, ct);
            }

            AddLog($"📊 [FastExtractor] {phaseLabel} complete: {totalVouchers} vouchers");
            if (cloudBefore >= 0)
            {
                int cloudAfter = await _apiClient!.GetVoucherCountAsync(company.Id);
                string line = $"[Completeness] {company.Name} ({company.Id}) fetched={totalVouchers} " +
                              $"inserted={(cloudAfter >= 0 ? Math.Max(0, cloudAfter - cloudBefore) : -1)} cloudBefore={cloudBefore} cloudAfter={cloudAfter}";
                SyncLogger.Log(line);
                AddLog(line);
            }
            return (totalVouchers, totalSales, salesAmount, totalPurchases);
        }

        private const string WhatsAppVoucherReceiptQueueType = "voucher_whatsapp_receipt";

        private sealed record WhatsAppVoucherReceipt(string OwnerId, string VoucherId, DateTimeOffset SentAt);

        private async Task SaveWhatsAppVoucherReceiptAsync(Company company, Voucher voucher, string ownerId)
        {
            var receipt = new WhatsAppVoucherReceipt(ownerId, voucher.VoucherId, DateTimeOffset.UtcNow);
            var queueId = await _offlineQueue!.EnqueueAsync(company.Id, WhatsAppVoucherReceiptQueueType, new List<WhatsAppVoucherReceipt> { receipt });
            if (await _apiClient!.RecordVoucherWhatsAppSentAsync(company.Id, receipt.VoucherId, receipt.SentAt))
            {
                if (queueId > 0) await _offlineQueue.MarkCompletedAsync(queueId);
            }
            else
            {
                SyncLogger.Log(queueId > 0
                    ? $"WhatsApp sent status queued for {voucher.VoucherType} #{voucher.VoucherNumber}."
                    : $"Could not save WhatsApp sent status for {voucher.VoucherType} #{voucher.VoucherNumber}.");
            }
        }

        private static readonly string PartySentLogPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "SyncoraOracle",
            "party_wa_sent.txt");

        private static HashSet<string> LoadSentPartyVouchers()
        {
            var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            try
            {
                if (File.Exists(PartySentLogPath))
                {
                    foreach (var line in File.ReadAllLines(PartySentLogPath))
                    {
                        var trimmed = line.Trim();
                        if (!string.IsNullOrEmpty(trimmed)) set.Add(trimmed);
                    }
                }
            }
            catch
            {
                // Ignore read issues
            }
            return set;
        }

        private static void MarkPartyVoucherSent(HashSet<string> sentSet, string key)
        {
            if (!sentSet.Add(key)) return;
            try
            {
                var dir = Path.GetDirectoryName(PartySentLogPath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                if (sentSet.Count > 5000)
                {
                    File.WriteAllLines(PartySentLogPath, sentSet.Skip(sentSet.Count - 4000));
                }
                else
                {
                    File.AppendAllText(PartySentLogPath, key + Environment.NewLine);
                }
            }
            catch
            {
                // Non-fatal
            }
        }

        /// <summary>
        /// Telegram remains independent. In party mode the owner only gets exceptions.
        /// </summary>
        private async Task SendNewVoucherPdfsAsync(Company company, WhatsAppVoucherReport? report)
        {
            if (_vouchersToPdf.Count == 0) return;

            var userId = App.AuthService?.CurrentSession?.UserId;
            if (string.IsNullOrEmpty(userId))
            {
                AddLog("📄 Voucher PDFs skipped: not signed in.");
                _vouchersToPdf.Clear();
                return;
            }

            var chatId = await _apiClient!.GetTelegramChatIdAsync(userId);
            var waPhone = await _apiClient!.GetConnectedWhatsAppNumberAsync();
            bool sendToParties = report != null;
            string allowedPartyTypes = _settings.SyncSettings.PartyWhatsAppVoucherTypes;

            if (string.IsNullOrWhiteSpace(chatId) && string.IsNullOrWhiteSpace(waPhone) && !sendToParties)
            {
                AddLog("📄 Voucher PDFs skipped: neither Telegram nor WhatsApp is linked.");
                _vouchersToPdf.Clear();
                return;
            }

            int tgSent = 0, tgFailed = 0;
            int waSent = 0, waFailed = 0;
            int partyAttempts = 0;
            var partyPhoneCache = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
            var sentPartySet = sendToParties ? LoadSentPartyVouchers() : new HashSet<string>();
            var bankDetails = _vouchersToPdf.Any(VoucherPdfHtml.IsInvoice)
                ? await _tallyConnector!.GetInvoiceBankDetailsAsync(company.Name) : null;

            AddLog($"📄 Processing {_vouchersToPdf.Count} new voucher PDF(s) (Telegram={!string.IsNullOrWhiteSpace(chatId)}, OwnerWA={!string.IsNullOrWhiteSpace(waPhone)}, PartyWA={sendToParties})...");

            foreach (var voucher in _vouchersToPdf)
            {
                string key = $"{company.Id}|{voucher.VoucherId}";
                bool eligible = report != null &&
                    WhatsAppMessageFormatter.ShouldSendToParty(voucher.VoucherType, allowedPartyTypes) &&
                    !sentPartySet.Contains(key) && report.Begin(key, waPhone);
                if (!eligible && string.IsNullOrWhiteSpace(chatId) && report != null) continue;

                string? pdfPath = null;
                try
                {
                    try
                    {
                        pdfPath = await VoucherPdfRenderer.RenderAsync(company, voucher, CancellationToken.None, bankDetails);
                    }
                    catch (Exception ex)
                    {
                        SyncLogger.Log($"PDF failed for #{voucher.VoucherNumber}: {ex.Message}");
                    }
                    if (!string.IsNullOrWhiteSpace(chatId))
                    {
                        var caption = $"{company.Name}\n{voucher.VoucherType} #{voucher.VoucherNumber} · {voucher.VoucherDate:dd-MM-yyyy}" +
                            (string.IsNullOrWhiteSpace(voucher.PartyName) ? string.Empty : $"\n{voucher.PartyName}") +
                            $"\n₹{voucher.TotalAmount:N2}";
                        try
                        {
                            if (pdfPath != null && await _apiClient.SendTelegramDocumentAsync(chatId, pdfPath, caption)) tgSent++;
                            else tgFailed++;
                        }
                        catch (Exception ex) { tgFailed++; SyncLogger.Log($"Telegram PDF failed: {ex.Message}"); }
                    }

                    async Task<bool> SendOwnerAsync(string reason)
                    {
                        if (string.IsNullOrWhiteSpace(waPhone) || (report != null && waPhone != report.Owner)) return false;
                        var caption = WhatsAppMessageFormatter.BuildOwnerVoucherCaption(company.Name,
                            voucher.VoucherType, voucher.VoucherNumber, voucher.VoucherDate, voucher.PartyName, voucher.TotalAmount, pdfAttached: pdfPath != null);
                        if (reason.Length > 0) caption = $"❌ पार्टी को नहीं भेजा गया · {reason}\n\n" + caption;
                        if (pdfPath == null)
                            return await _apiClient.SendWhatsAppNotificationAsync(waPhone, caption);
                        return await _apiClient.SendWhatsAppDocumentAsync(waPhone, pdfPath, caption, ownerCopy: true);
                    }

                    if (report == null)
                    {
                        if (pdfPath != null && !string.IsNullOrWhiteSpace(waPhone))
                        {
                            if (await SendOwnerAsync(""))
                            {
                                waSent++;
                                await SaveWhatsAppVoucherReceiptAsync(company, voucher, userId);
                            }
                            else waFailed++;
                        }
                        continue;
                    }
                    if (!eligible) continue;

                    var party = voucher.PartyName?.Trim() ?? "";
                    async Task<string?> ResolvePhoneAsync()
                    {
                        if (!partyPhoneCache.TryGetValue(party, out var phone))
                        {
                            phone = await _apiClient.GetPartyPhoneAsync(company.Id, party);
                            if (string.IsNullOrWhiteSpace(phone))
                                phone = await _tallyConnector!.GetPartyPhoneAsync(company.Name, party);
                            partyPhoneCache[party] = phone;
                        }
                        return phone;
                    }

                    async Task<bool> SendPartyAsync(string phone)
                    {
                        if (partyAttempts++ > 0) await Task.Delay(2500);
                        var caption = WhatsAppMessageFormatter.BuildPartyVoucherCaption(company.Name,
                            voucher.VoucherType, voucher.VoucherNumber, voucher.VoucherDate, party, voucher.TotalAmount);
                        return await _apiClient.SendWhatsAppDocumentAsync(phone, pdfPath!, caption);
                    }

                    if (await report.RouteAsync(company.Name, voucher, pdfPath != null,
                        ResolvePhoneAsync, SendPartyAsync, SendOwnerAsync))
                    {
                        MarkPartyVoucherSent(sentPartySet, key);
                        LogPartyPdfOutcome(voucher, "Accepted by WhatsApp helper");
                        await SaveWhatsAppVoucherReceiptAsync(company, voucher, userId);
                    }
                    else LogPartyPdfOutcome(voucher, "Unsent to party. See owner summary.");
                }
                catch (Exception ex)
                {
                    SyncLogger.Log($"Voucher notification error for #{voucher.VoucherNumber}: {ex.Message}");
                }
                finally
                {
                    if (pdfPath != null) { try { File.Delete(pdfPath); } catch { } }
                }
            }
            _vouchersToPdf.Clear();
            if (!string.IsNullOrWhiteSpace(chatId))
                AddLog($"📄 Voucher PDFs → Telegram: {tgSent} sent, {tgFailed} failed.");
            if (report == null && !string.IsNullOrWhiteSpace(waPhone))
                AddLog($"📄 Voucher PDFs → Owner WhatsApp: {waSent} sent, {waFailed} failed.");
        }

        private void LogPartyPdfOutcome(Voucher voucher, string outcome)
        {
            string line = $"Party WhatsApp · {voucher.VoucherType} #{voucher.VoucherNumber} · {voucher.PartyName}: {outcome}.";
            AddLog(line);
            SyncLogger.Log(line);
        }

        // ============================================
        // MAIN PATH SWITCHING: Path conflict detection and transfer
        // ============================================

        /// <summary>
        /// Lazily initialize the CompanyMappingStore for the logged-in user.
        /// Uses the default LocalAppData\Syncora\company_mapping.db path.
        /// </summary>
        public async Task EnsureMappingStoreInitializedAsync(string ownerId)
        {
            if (_mappingStore != null) return;
            lock (_mappingStoreLock)
            {
                if (_mappingStore != null) return;
                _mappingStore = new CompanyMappingStore();
            }
        }

        /// <summary>
        /// Generate a stable source ID from machine ID + data path.
        /// Same PC + same path = same source ID; different path (copy) = different source ID.
        /// Prevents duplicate identity mappings on re-sync.
        /// </summary>
        private static string GenerateSourceId(string dataPath)
        {
            var machineId = DeviceIdentityService.Current?.MachineId ?? Environment.MachineName;
            var input = $"{machineId}|{dataPath}";
            using var md5 = MD5.Create();
            var hash = md5.ComputeHash(Encoding.UTF8.GetBytes(input));
            return BitConverter.ToString(hash).Replace("-", "").Substring(0, 16);
        }

        /// <summary>
        /// Retry all pending cloud identity mappings for the logged-in user.
        /// Called after network interruption to confirm previously-registered paths.
        /// Idempotent: re-registering an already-confirmed mapping returns the existing record.
        /// </summary>
        public async Task SyncPendingMappingsAsync(string ownerId)
        {
            try
            {
                await EnsureMappingStoreInitializedAsync(ownerId);
                var pending = _mappingStore!.GetPendingMappings(ownerId);
                if (pending.Count == 0) return;

                AddLog($"🔄 Retrying {pending.Count} pending company identity mapping(s)...");

                foreach (var map in pending)
                {
                    if (string.IsNullOrWhiteSpace(map.DataPath) || string.IsNullOrWhiteSpace(map.TallyGuid))
                    {
                        SyncLogger.Log($"[PendingMappings] Skipping legacy row without DataPath for {map.TallyGuid} (will auto-upgrade on open-company sync).");
                        continue;
                    }

                    var registerResult = await _apiClient!.RegisterCompanyIdentityAsync(
                        map.SupabaseCompanyId,
                        map.TallyGuid,
                        map.DataPath,
                        map.SourceId,
                        false  // switch_main_path = false for retry
                    );

                    if (registerResult.Success)
                    {
                        _mappingStore.ConfirmCloudActivation(
                            ownerId, map.SupabaseCompanyId, map.TallyGuid,
                            map.DataPath, map.SourceId);
                        AddLog($"✅ Pending mapping confirmed: {map.TallyGuid} → {map.DataPath}");
                    }
                    else
                    {
                        AddLog($"⚠️ Pending mapping retry failed: {map.TallyGuid} — {registerResult.Error}");
                    }
                }
            }
            catch (Exception ex)
            {
                AddLog($"❌ Sync pending mappings error: {ex.Message}");
                SyncLogger.Log($"[PendingMappings] Error: {ex.Message}");
            }
        }

        public void Dispose()
        {
            StopSync();
            _tallyConnector?.Dispose();
            _apiClient?.Dispose();
            _offlineQueue?.Dispose();
            _voucherJournal?.Dispose();
            _cancellationTokenSource?.Dispose();
        }
    }
}
