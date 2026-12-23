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

        public AuthService(string supabaseUrl, string supabaseAnonKey)
        {
            _supabaseUrl = supabaseUrl.TrimEnd('/');
            _supabaseAnonKey = supabaseAnonKey;
            _sessionFilePath = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "TallySync",
                "session.json"
            );
            _sessionStore = new SessionStore(_sessionFilePath);
            
            _httpClient = new HttpClient();
            _httpClient.DefaultRequestHeaders.Add("apikey", _supabaseAnonKey);
            
            // Try to load existing session
            LoadSession();
        }

        /// <summary>
        /// Sign in with email and password
        /// </summary>
        public async Task<(bool Success, string? Error)> SignInAsync(string email, string password)
        {
            try
            {
                var requestBody = new
                {
                    email = email,
                    password = password
                };

                var content = new StringContent(
                    JsonSerializer.Serialize(requestBody),
                    Encoding.UTF8,
                    "application/json"
                );

                var response = await _httpClient.PostAsync(
                    $"{_supabaseUrl}/auth/v1/token?grant_type=password",
                    content
                );

                var responseBody = await response.Content.ReadAsStringAsync();

                if (response.IsSuccessStatusCode)
                {
                    var authResponse = JsonSerializer.Deserialize<SupabaseAuthResponse>(responseBody);
                    
                    if (authResponse != null)
                    {
                        CurrentSession = new UserSession
                        {
                            UserId = authResponse.user?.id ?? "",
                            Email = authResponse.user?.email ?? email,
                            AccessToken = authResponse.access_token ?? "",
                            RefreshToken = authResponse.refresh_token ?? "",
                            ExpiresAt = DateTime.UtcNow.AddSeconds(authResponse.expires_in)
                        };

                        SaveSession();
                        SessionChanged?.Invoke(this, CurrentSession);
                        return (true, null);
                    }
                }

                // Parse error
                var errorResponse = JsonSerializer.Deserialize<SupabaseErrorResponse>(responseBody);
                return (false, errorResponse?.error_description ?? errorResponse?.msg ?? "Login failed");
            }
            catch (Exception ex)
            {
                return (false, $"Connection error: {ex.Message}");
            }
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

                var content = new StringContent(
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

        /// <summary>
        /// Sign in with Google OAuth
        /// </summary>
        public async Task<(bool Success, string? Error)> SignInWithGoogleAsync()
        {
            try
            {
                // Generate state for CSRF protection
                var state = Guid.NewGuid().ToString();
                var redirectUri = "http://localhost:54321/auth/callback";

                // Build OAuth URL
                var authUrl = $"{_supabaseUrl}/auth/v1/authorize?" +
                    $"provider=google&" +
                    $"redirect_to={Uri.EscapeDataString(redirectUri)}&" +
                    $"state={state}";

                // Start local HTTP listener for callback
                var listener = new System.Net.HttpListener();
                listener.Prefixes.Add("http://localhost:54321/");
                listener.Start();

                // Open browser
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
                {
                    FileName = authUrl,
                    UseShellExecute = true
                });

                // Wait for callback (with timeout)
                var timeoutTask = Task.Delay(TimeSpan.FromMinutes(5));
                var contextTask = listener.GetContextAsync();
                var completedTask = await Task.WhenAny(contextTask, timeoutTask);

                if (completedTask == timeoutTask)
                {
                    listener.Stop();
                    return (false, "Sign-in timed out. Please try again.");
                }

                var context = await contextTask;
                var request = context.Request;
                var response = context.Response;

                // Extract tokens from URL fragment (Supabase returns them in hash)
                var query = request.Url?.Query;
                var accessToken = ExtractQueryParam(query, "access_token");
                var refreshToken = ExtractQueryParam(query, "refresh_token");

                // Send success page
                var responseString = @"
                    <html>
                    <head><title>Sign In Successful</title></head>
                    <body style='font-family: Arial; text-align: center; padding: 50px;'>
                        <h1 style='color: #10b981;'>✓ Sign In Successful!</h1>
                        <p>You can close this window and return to the app.</p>
                        <script>window.close();</script>
                    </body>
                    </html>";

                var buffer = Encoding.UTF8.GetBytes(responseString);
                response.ContentLength64 = buffer.Length;
                await response.OutputStream.WriteAsync(buffer, 0, buffer.Length);
                response.Close();
                listener.Stop();

                if (string.IsNullOrEmpty(accessToken))
                {
                    return (false, "Failed to retrieve authentication tokens.");
                }

                // Get user info
                var userInfoRequest = new HttpRequestMessage(HttpMethod.Get, $"{_supabaseUrl}/auth/v1/user");
                userInfoRequest.Headers.Add("Authorization", $"Bearer {accessToken}");
                var userInfoResponse = await _httpClient.SendAsync(userInfoRequest);

                if (userInfoResponse.IsSuccessStatusCode)
                {
                    var userInfoBody = await userInfoResponse.Content.ReadAsStringAsync();
                    var userInfo = JsonSerializer.Deserialize<SupabaseUser>(userInfoBody);

                    CurrentSession = new UserSession
                    {
                        UserId = userInfo?.id ?? "",
                        Email = userInfo?.email ?? "",
                        AccessToken = accessToken,
                        RefreshToken = refreshToken ?? "",
                        ExpiresAt = DateTime.UtcNow.AddHours(1) // Default 1 hour
                    };

                    SaveSession();
                    SessionChanged?.Invoke(this, CurrentSession);
                    return (true, null);
                }

                return (false, "Failed to retrieve user information.");
            }
            catch (Exception ex)
            {
                return (false, $"Google Sign-In error: {ex.Message}");
            }
        }

        /// <summary>
        /// Extract query parameter from URL
        /// </summary>
        private string? ExtractQueryParam(string? query, string paramName)
        {
            if (string.IsNullOrEmpty(query)) return null;

            var pairs = query.TrimStart('?').Split('&');
            foreach (var pair in pairs)
            {
                var parts = pair.Split('=');
                if (parts.Length == 2 && parts[0] == paramName)
                {
                    return Uri.UnescapeDataString(parts[1]);
                }
            }
            return null;
        }

        /// <summary>
        /// Sign out current user
        /// </summary>
        public void SignOut()
        {
            CurrentSession = null;
            
            // Delete session file
            if (File.Exists(_sessionFilePath))
            {
                File.Delete(_sessionFilePath);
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
        public async Task<bool> RefreshTokenAsync()
        {
            if (CurrentSession == null || string.IsNullOrEmpty(CurrentSession.RefreshToken))
                return false;

            try
            {
                var requestBody = new
                {
                    refresh_token = CurrentSession.RefreshToken
                };

                var content = new StringContent(
                    JsonSerializer.Serialize(requestBody),
                    Encoding.UTF8,
                    "application/json"
                );

                var response = await _httpClient.PostAsync(
                    $"{_supabaseUrl}/auth/v1/token?grant_type=refresh_token",
                    content
                );

                if (response.IsSuccessStatusCode)
                {
                    var responseBody = await response.Content.ReadAsStringAsync();
                    var authResponse = JsonSerializer.Deserialize<SupabaseAuthResponse>(responseBody);
                    
                    if (authResponse != null)
                    {
                        CurrentSession.AccessToken = authResponse.access_token ?? "";
                        CurrentSession.RefreshToken = authResponse.refresh_token ?? CurrentSession.RefreshToken;
                        CurrentSession.ExpiresAt = DateTime.UtcNow.AddSeconds(authResponse.expires_in);
                        
                        SaveSession();
                        return true;
                    }
                }

                // Refresh failed — log the reason. Only sign out when the refresh
                // token itself is rejected (400/401); transient network/5xx failures
                // must keep the session so the next sync can retry.
                var failCode = (int)response.StatusCode;
                SyncLogger.Log($"⚠️ Token refresh failed: HTTP {failCode}");
                if (failCode == 400 || failCode == 401)
                {
                    SignOut();
                }
                return false;
            }
            catch (Exception rex)
            {
                SyncLogger.Log($"⚠️ Token refresh error: {rex.Message}");
                return false;
            }
        }

        /// <summary>
        /// Auto-refresh token if it's about to expire (within 5 minutes)
        /// Returns the fresh access token or null
        /// </summary>
        public async Task<string?> RefreshTokenIfNeededAsync()
        {
            if (CurrentSession == null) return null;

            // Refresh if token expires in less than 5 minutes
            if (CurrentSession.ExpiresAt <= DateTime.UtcNow.AddMinutes(5))
            {
                // Two attempts: transient network blips were silently killing the
                // session and leaving every upload with an expired JWT for an hour.
                for (int attempt = 1; attempt <= 2; attempt++)
                {
                    var success = await RefreshTokenAsync();
                    if (success)
                    {
                        SyncLogger.Log("🔑 Auth token refreshed");
                        return CurrentSession.AccessToken;
                    }
                    if (CurrentSession == null) return null; // refresh token revoked
                    if (attempt < 2) await Task.Delay(2000);
                }
                return null;
            }

            // Token is still valid
            return CurrentSession.AccessToken;
        }

        /// <summary>
        /// Save session to file
        /// </summary>
        private void SaveSession()
        {
            try
            {
                var json = JsonSerializer.Serialize(CurrentSession);
                _sessionStore.Save(json);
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
        public string? error { get; set; }
        public string? error_description { get; set; }
        public string? msg { get; set; }
    }
}
