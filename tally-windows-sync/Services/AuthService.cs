using System;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using System.IO;
using TallySyncApp.Models;

namespace TallySyncApp.Services
{
    /// <summary>
    /// Handles authentication with Supabase
    /// </summary>
    public class AuthService
    {
        private readonly HttpClient _httpClient;
        private readonly string _supabaseUrl;
        private readonly string _supabaseAnonKey;
        private readonly string _sessionFilePath;
        private readonly SessionStore _sessionStore;
        
        public UserSession? CurrentSession { get; private set; }
        public event EventHandler<UserSession?>? SessionChanged;

        private readonly Action<string> _openBrowser;
        private readonly Func<HttpClient> _brokerFactory;

        public AuthService(string supabaseUrl, string supabaseAnonKey)
            : this(supabaseUrl, supabaseAnonKey, new HttpClient(new OracleAccess()), OpenBrowser,
                () => new HttpClient(new HttpClientHandler { AllowAutoRedirect = false })) { }

        internal AuthService(string supabaseUrl, string supabaseAnonKey, HttpClient client,
            Action<string> openBrowser, Func<HttpClient> brokerFactory, SessionStore? sessionStore = null)
        {
            _openBrowser = openBrowser;
            _brokerFactory = brokerFactory;
            _supabaseUrl = supabaseUrl.TrimEnd('/');
            _supabaseAnonKey = supabaseAnonKey;
            _sessionFilePath = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "TallySyncOracle",
                "session.json"
            );
            _sessionStore = sessionStore ?? new SessionStore(_sessionFilePath);
            
            _httpClient = client;
            _httpClient.DefaultRequestHeaders.Add("apikey", _supabaseAnonKey);
            
            // Try to load existing session
            LoadSession();
        }

        private async Task<(bool Success, string? Error)> ExchangeAsync(string endpoint, object body, CancellationToken cancel)
        {
            if (!Uri.TryCreate(_supabaseUrl, UriKind.Absolute, out var uri) || uri.Scheme != "https" ||
                string.IsNullOrWhiteSpace(_supabaseAnonKey))
                return (false, "Missing sign-in settings. Reinstall the latest Syncora Connector.");
            using var content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
            using var response = await _httpClient.PostAsync(_supabaseUrl + "/auth/v1/" + endpoint, content, cancel);
            var json = await response.Content.ReadAsStringAsync(cancel);
            if (!response.IsSuccessStatusCode)
            {
                if ((int)response.StatusCode == 429) return (false, "Too many attempts. Please wait and try again.");
                if ((int)response.StatusCode >= 500) return (false, "Sign-in service unavailable. Try again in a moment.");
                if ((int)response.StatusCode == 401) return (false, "Sign-in configuration rejected. Update Syncora Connector.");
                var error = JsonSerializer.Deserialize<SupabaseErrorResponse>(json);
                if (error?.error_code == "email_not_confirmed" || error?.msg == "Email not confirmed")
                    return (false, "Please verify your email before signing in.");
                if (error?.error_code == "user_banned") return (false, "Account unavailable. Contact support@tallyonmob.com.");
                return (false, endpoint.EndsWith("=password")
                    ? "Check your email and Syncora password. Linking WhatsApp does not set a password. Use Forgot password or continue with WhatsApp."
                    : "Verification failed or expired. Please start again.");
            }
            var result = JsonSerializer.Deserialize<SupabaseAuthResponse>(json);
            if (result == null || string.IsNullOrWhiteSpace(result.user?.id) ||
                string.IsNullOrWhiteSpace(result.access_token) || string.IsNullOrWhiteSpace(result.refresh_token) || result.expires_in <= 0)
                return (false, "Sign-in returned an incomplete session. Please try again.");
            cancel.ThrowIfCancellationRequested();
            var email = result.user.email ?? "";
            CurrentSession = new UserSession
            {
                UserId = result.user.id,
                Email = email,
                AccessToken = result.access_token, RefreshToken = result.refresh_token,
                ExpiresAt = DateTime.UtcNow.AddSeconds(result.expires_in)
            };
            SaveSession();
            SessionChanged?.Invoke(this, CurrentSession);
            return (true, null);
        }

        public async Task<(bool Success, string? Error)> SignInAsync(string email, string password)
        {
            try
            {
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
                return await ExchangeAsync("token?grant_type=password", new { email = email.Trim(), password }, timeout.Token);
            }
            catch (OperationCanceledException) { return (false, "Sign-in timed out. Check your connection and retry."); }
            catch (Exception) { return (false, "Could not reach Syncora. Check your internet connection and try again."); }
        }

        /// <summary>WhatsApp par OTP bhejo (website wala hi system).</summary>
        public Task<(bool Success, string? Error)> SendWhatsAppOtpAsync(string phone) =>
            new WhatsAppOtpLogin(_httpClient, _supabaseUrl, _supabaseAnonKey).SendOtpAsync(phone);

        /// <summary>WhatsApp OTP verify karke wahi account kholo; naya number ho to account + 90 din trial server banata hai.</summary>
        public async Task<(bool Success, string? Error, bool IsNew)> SignInWithWhatsAppOtpAsync(string phone, string otp)
        {
            var (success, error, session, isNew) =
                await new WhatsAppOtpLogin(_httpClient, _supabaseUrl, _supabaseAnonKey).VerifyOtpAsync(phone, otp);
            if (!success || session == null) return (false, error, false);
            CurrentSession = new UserSession
            {
                UserId = session.User?.Id ?? "",
                Email = session.User?.Email ?? "",
                AccessToken = session.AccessToken ?? "",
                RefreshToken = session.RefreshToken ?? "",
                ExpiresAt = DateTime.UtcNow.AddSeconds(session.ExpiresIn)
            };
            SaveSession();
            SessionChanged?.Invoke(this, CurrentSession);
            return (true, null, isNew);
        }

        /// <summary>
        /// Sign up new user
        /// </summary>
        public async Task<(bool Success, string? Error)> SignUpAsync(string email, string password, string fullName)
        {
            try
            {
                var requestBody = new
                {
                    email = email,
                    password = password,
                    data = new { full_name = fullName }
                };

                using var content = new StringContent(
                    JsonSerializer.Serialize(requestBody),
                    Encoding.UTF8,
                    "application/json"
                );

                var response = await _httpClient.PostAsync(
                    $"{_supabaseUrl}/auth/v1/signup",
                    content
                );

                var responseBody = await response.Content.ReadAsStringAsync();

                if (response.IsSuccessStatusCode)
                {
                    return (true, null);
                }

                var errorResponse = JsonSerializer.Deserialize<SupabaseErrorResponse>(responseBody);
                return (false, errorResponse?.error_description ?? errorResponse?.msg ?? "Signup failed");
            }
            catch (Exception ex)
            {
                return (false, $"Connection error: {ex.Message}");
            }
        }

        private static string Base64Url(byte[] bytes) =>
            Convert.ToBase64String(bytes).TrimEnd('=').Replace('+','-').Replace('/','_');

        public async Task<(bool Success, string? Error)> SignInWithGoogleAsync(CancellationToken cancel = default)
        {
            using var timer = CancellationTokenSource.CreateLinkedTokenSource(cancel);
            timer.CancelAfter(TimeSpan.FromMinutes(3));
            using var listener = new System.Net.HttpListener();
            try
            {
                string verifier = Base64Url(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32));
                string challenge = Base64Url(System.Security.Cryptography.SHA256.HashData(Encoding.ASCII.GetBytes(verifier)));
                listener.Prefixes.Add("http://localhost:54321/auth/");
                listener.Start();
                _openBrowser("https://test.tallyonmob.com/auth/callback#connector=" + challenge);
                while (true)
                {
                    var context = await listener.GetContextAsync().WaitAsync(timer.Token);
                    var request = context.Request;
                    using var reply = context.Response;
                    reply.Headers["Cache-Control"] = "no-store";
                    reply.Headers["Referrer-Policy"] = "no-referrer";
                    if (!request.IsLocal || request.HttpMethod != "GET" || request.Url?.AbsolutePath != "/auth/callback" ||
                        request.QueryString["challenge"] != challenge)
                    {
                        reply.StatusCode = 400;
                        continue;
                    }
                    string? code = request.QueryString["code"];
                    (bool Success, string? Error) result = (false, "Google sign-in cancelled. Please try again.");
                    if (!string.IsNullOrWhiteSpace(code))
                        result = await ExchangeAsync("token?grant_type=pkce", new { auth_code = code, code_verifier = verifier }, timer.Token);
                    try
                    {
                        reply.ContentType = "text/plain; charset=utf-8";
                        var bytes = Encoding.UTF8.GetBytes(result.Success
                            ? "Signed in to Syncora. Return to the Windows app."
                            : "Sign-in did not complete. Return to Syncora and try again.");
                        reply.ContentLength64 = bytes.Length;
                        await reply.OutputStream.WriteAsync(bytes);
                    }
                    catch (Exception) { /* The user may already have closed the browser tab. */ }
                    return result;
                }
            }
            catch (OperationCanceledException) { return (false, "Google sign-in stopped. Try again or choose WhatsApp."); }
            catch (System.Net.HttpListenerException) { return (false, "Cannot open the Google callback on port 54321. Close other sign-in windows and retry."); }
            catch (Exception) { return (false, "Google sign-in could not finish. Check your browser and connection."); }
        }

        private static void OpenBrowser(string url) =>
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url) { UseShellExecute = true });

        public async Task<(bool Success, string? Error)> SignInWithWhatsAppAsync(CancellationToken cancel)
        {
            using var timer = CancellationTokenSource.CreateLinkedTokenSource(cancel);
            timer.CancelAfter(TimeSpan.FromMinutes(5));
            try
            {
                // Keep the broker cookie private to this one login attempt.
                using var broker = _brokerFactory();
                broker.DefaultRequestHeaders.Add("Origin", "https://test.tallyonmob.com");
                async Task<JsonElement> Request(string action, string? handle)
                {
                    using var body = new StringContent(JsonSerializer.Serialize(new { action, handle }), Encoding.UTF8, "application/json");
                    using var response = await broker.PostAsync("https://test.tallyonmob.com/api/whatsapp", body, timer.Token);
                    response.EnsureSuccessStatusCode();
                    return JsonSerializer.Deserialize<JsonElement>(await response.Content.ReadAsStringAsync(timer.Token));
                }
                var start = await Request("start", null);
                string? handle = start.GetProperty("handle").GetString();
                var url = new Uri(start.GetProperty("url").GetString()!);
                if (string.IsNullOrWhiteSpace(handle) || url.Scheme != "https" || url.Host != "wa.me" || !url.IsDefaultPort || url.UserInfo != "")
                    return (false, "Invalid WhatsApp sign-in link. Please retry.");
                _openBrowser(url.AbsoluteUri);
                while (true)
                {
                    await Task.Delay(3000, timer.Token);
                    var result = await Request("status", handle);
                    var status = result.GetProperty("status").GetString();
                    if (status == "pending") continue;
                    if (status != "verified" || !result.TryGetProperty("tokenHash", out var hash) || string.IsNullOrWhiteSpace(hash.GetString()))
                        return (false, "WhatsApp verification expired. Start again.");
                    return await ExchangeAsync("verify", new { type = "magiclink", token_hash = hash.GetString() }, timer.Token);
                }
            }
            catch (OperationCanceledException) { return (false, "WhatsApp sign-in stopped. Start again when ready."); }
            catch (HttpRequestException e) when ((int?)e.StatusCode == 409) { return (false, "That number belongs to another account. Use your original login."); }
            catch (HttpRequestException e) when ((int?)e.StatusCode == 429) { return (false, "Too many attempts. Please wait before retrying."); }
            catch (Exception) { return (false, "WhatsApp verification could not finish. Check your connection or use email."); }
        }

        /// <summary>
        /// Sign out current user
        /// </summary>
        public void SignOut()
        {
            lock (_sessionStore)
            {
                CurrentSession = null;
                _pendingSave = null;
                _sessionStore.Delete();
            }

            SessionChanged?.Invoke(this, null);
        }

        /// <summary>
        /// Check if user is logged in
        /// </summary>
        public bool IsLoggedIn => CurrentSession?.IsLoggedIn == true;

        /// <summary>
        /// Get access token for API calls
        /// </summary>
        public string? GetAccessToken()
        {
            if (CurrentSession?.IsLoggedIn == true)
            {
                return CurrentSession.AccessToken;
            }
            return null;
        }

        /// <summary>
        /// Refresh the access token if expired
        /// </summary>
        private readonly System.Threading.SemaphoreSlim _refreshLock = new(1, 1);

        public async Task<bool> RefreshTokenAsync() =>
            await RefreshTokenIfNeededAsync(force: true) != null;

        private UserSession? _pendingSave;

        public async Task<string?> RefreshTokenIfNeededAsync(bool force = false, string? rejectedToken = null)
        {
            var session = CurrentSession;
            if (session == null) return null;
            var original = rejectedToken ?? session.AccessToken;
            // Supabase rotates refresh tokens. Never redeem the same token concurrently.
            await _refreshLock.WaitAsync();
            try
            {
                if (!ReferenceEquals(session, CurrentSession)) return null;
                if (ReferenceEquals(_pendingSave, session)) SaveSession();
                if ((!force || session.AccessToken != original) &&
                    session.ExpiresAt > DateTime.UtcNow.AddMinutes(5))
                    return session.AccessToken;
                if (string.IsNullOrEmpty(session.RefreshToken)) return null;

                for (int attempt = 0; attempt < 3; attempt++)
                {
                    if (attempt > 0) await Task.Delay(TimeSpan.FromSeconds(2 * attempt));
                    if (!ReferenceEquals(session, CurrentSession)) return null;
                    if (await TryRefreshAsync(session)) return ReferenceEquals(session, CurrentSession) ? session.AccessToken : null;
                    if (OracleAccess.NeedsApproval) return null;
                    if (!ReferenceEquals(session, CurrentSession)) return null;
                }
                return null;
            }
            finally { _refreshLock.Release(); }
        }

        private async Task<bool> TryRefreshAsync(UserSession session)
        {
            try
            {
                var requestBody = new
                {
                    refresh_token = session.RefreshToken
                };

                using var content = new StringContent(
                    JsonSerializer.Serialize(requestBody),
                    Encoding.UTF8,
                    "application/json"
                );

                using var timeout = new System.Threading.CancellationTokenSource(TimeSpan.FromSeconds(12));
                using var response = await _httpClient.PostAsync(
                    $"{_supabaseUrl}/auth/v1/token?grant_type=refresh_token",
                    content, timeout.Token
                );

                if (response.IsSuccessStatusCode)
                {
                    var responseBody = await response.Content.ReadAsStringAsync();
                    var authResponse = JsonSerializer.Deserialize<SupabaseAuthResponse>(responseBody);
                    
                    if (!ReferenceEquals(session, CurrentSession)) return false;
                    if (authResponse != null && !string.IsNullOrWhiteSpace(authResponse.access_token) && authResponse.expires_in > 0)
                    {
                        if (!string.IsNullOrEmpty(authResponse.user?.id) && authResponse.user.id != session.UserId)
                            return false;
                        var expires = DateTime.UtcNow.AddSeconds(authResponse.expires_in);
                        session.AccessToken = authResponse.access_token;
                        if (!string.IsNullOrWhiteSpace(authResponse.refresh_token))
                            session.RefreshToken = authResponse.refresh_token;
                        session.ExpiresAt = expires;
                        
                        SaveSession();
                        return true;
                    }
                }

                // A proxy error or an invalid API key must not destroy a saved session.
                var status = (int)response.StatusCode;
                SyncLogger.Log($"Token refresh failed: HTTP {status}");
                if (status is 400 or 401)
                {
                    var body = await response.Content.ReadAsStringAsync();
                    var code = JsonSerializer.Deserialize<SupabaseErrorResponse>(body)?.error_code;
                    if (code is "refresh_token_not_found" or "refresh_token_already_used"
                        or "session_not_found" or "session_expired" or "user_banned" or "user_not_found")
                    {
                        if (ReferenceEquals(session, CurrentSession)) SignOut();
                    }
                }
                return false;
            }
            catch (OracleAccess.ApprovalRequiredException)
            {
                SyncLogger.Log("Cloudflare Access required. Choose Sync Now to reconnect.");
                return false;
            }
            catch (Exception rex)
            {
                var reason = rex is HttpRequestException http ? http.HttpRequestError.ToString() : rex.GetType().Name;
                SyncLogger.Log($"⚠️ Token refresh error: {reason}");
                return false;
            }
        }

        /// <summary>
        /// Save session to file
        /// </summary>
        private void SaveSession()
        {
            try
            {
                lock (_sessionStore)
                {
                    var session = CurrentSession;
                    if (session == null) return;
                    _pendingSave = session;
                    _sessionStore.Save(JsonSerializer.Serialize(session));
                    _pendingSave = null;
                }
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"Session could not be saved securely: {ex.GetType().Name}");
            }
        }

        /// <summary>
        /// Load session from file
        /// </summary>
        private void LoadSession()
        {
            try
            {
                var json = _sessionStore.Load(out bool legacy);
                if (json != null)
                {
                    CurrentSession = JsonSerializer.Deserialize<UserSession>(json);
                    
                    // Check if session is still valid or can be refreshed via RefreshToken
                    if (CurrentSession != null && string.IsNullOrEmpty(CurrentSession.RefreshToken) && CurrentSession.ExpiresAt <= DateTime.UtcNow)
                    {
                        CurrentSession = null;
                    }
                    if (legacy && CurrentSession != null)
                    {
                        // Migrate only after the legacy session was read successfully.
                        SaveSession();
                    }
                }
            }
            catch
            {
                CurrentSession = null;
            }
        }
    }

    // Supabase Auth Response Models
    public class SupabaseAuthResponse
    {
        public string? access_token { get; set; }
        public string? token_type { get; set; }
        public int expires_in { get; set; }
        public string? refresh_token { get; set; }
        public SupabaseUser? user { get; set; }
    }

    public class SupabaseUser
    {
        public string? id { get; set; }
        public string? email { get; set; }
        public string? role { get; set; }
    }

    public class SupabaseErrorResponse
    {
        public string? error_code { get; set; }
        public string? error { get; set; }
        public string? error_description { get; set; }
        public string? msg { get; set; }
    }
}
