using System;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

namespace TallySyncApp.Services
{
    /// <summary>
    /// WhatsApp OTP login for the PC connector — same system as the website.
    /// OTP bhejna/verify tallyonmob.com ke /api/whatsapp-otp se hota hai
    /// (sender number, rate limit, ek account ek trial — sab server par hai),
    /// phir mila token_hash Supabase session me badla jata hai.
    /// Is file me koi secret nahi hai; API key sirf server par rehti hai.
    /// </summary>
    public class WhatsAppOtpLogin
    {
        public const string DefaultApiBaseUrl = "https://test.tallyonmob.com";

        private readonly HttpClient _httpClient;
        private readonly string _apiBaseUrl;
        private readonly string _supabaseUrl;
        private readonly string _supabaseAnonKey;

        public WhatsAppOtpLogin(HttpClient httpClient, string supabaseUrl, string supabaseAnonKey,
            string apiBaseUrl = DefaultApiBaseUrl)
        {
            _httpClient = httpClient;
            _supabaseUrl = supabaseUrl.TrimEnd('/');
            _supabaseAnonKey = supabaseAnonKey;
            _apiBaseUrl = apiBaseUrl.TrimEnd('/');
        }

        /// <summary>10-ank ka sahi Indian mobile number, warna null. +91/91/space chalega.</summary>
        public static string? NormalizeIndianMobile(string? input)
        {
            if (string.IsNullOrWhiteSpace(input)) return null;
            var digits = new StringBuilder();
            foreach (var c in input)
                if (char.IsDigit(c)) digits.Append(c);
            var d = digits.ToString();
            if (d.Length == 12 && d.StartsWith("91")) d = d.Substring(2);
            if (d.Length != 10) return null;
            if (d[0] < '6' || d[0] > '9') return null;
            return d;
        }

        public static bool IsValidOtp(string? otp)
        {
            if (otp == null || otp.Length != 6) return false;
            foreach (var c in otp)
                if (!char.IsDigit(c)) return false;
            return true;
        }

        public async Task<(bool Success, string? Error)> SendOtpAsync(string phone)
        {
            var ten = NormalizeIndianMobile(phone);
            if (ten == null) return (false, "Enter a valid 10-digit mobile number.");
            try
            {
                var (ok, error, _) = await PostOtpApiAsync(new { action = "send", phone = ten });
                return (ok, error);
            }
            catch (Exception ex)
            {
                return (false, $"Connection error: {ex.Message}");
            }
        }

        /// <summary>
        /// OTP verify karke Supabase session laata hai. Session AuthService
        /// me set karna caller ka kaam hai.
        /// </summary>
        public async Task<(bool Success, string? Error, WhatsAppSession? Session, bool IsNew)>
            VerifyOtpAsync(string phone, string otp)
        {
            var ten = NormalizeIndianMobile(phone);
            if (ten == null) return (false, "Enter a valid 10-digit mobile number.", null, false);
            if (!IsValidOtp(otp)) return (false, "Enter the 6-digit verification code.", null, false);
            try
            {
                var (ok, error, body) = await PostOtpApiAsync(new { action = "verify", phone = ten, otp });
                if (!ok || body == null) return (false, error ?? "Incorrect code. Please try again.", null, false);

                using var doc = JsonDocument.Parse(body);
                var root = doc.RootElement;
                var tokenHash = root.TryGetProperty("token_hash", out var th) ? th.GetString() : null;
                var isNew = root.TryGetProperty("is_new", out var isn) && isn.ValueKind == JsonValueKind.True;
                if (string.IsNullOrEmpty(tokenHash))
                    return (false, "We could not sign you in. Please try again.", null, false);

                // token_hash -> Supabase session (website par verifyOtp type magiclink)
                var content = new StringContent(
                    JsonSerializer.Serialize(new { type = "magiclink", token_hash = tokenHash }),
                    Encoding.UTF8, "application/json");
                using var request = new HttpRequestMessage(HttpMethod.Post, $"{_supabaseUrl}/auth/v1/verify")
                {
                    Content = content
                };
                request.Headers.Add("apikey", _supabaseAnonKey);
                var response = await _httpClient.SendAsync(request);
                var responseBody = await response.Content.ReadAsStringAsync();
                if (!response.IsSuccessStatusCode)
                    return (false, "We could not sign you in. Please try again.", null, false);

                var session = JsonSerializer.Deserialize<WhatsAppSession>(responseBody);
                if (session == null || string.IsNullOrEmpty(session.AccessToken))
                    return (false, "We could not sign you in. Please try again.", null, false);
                return (true, null, session, isNew);
            }
            catch (Exception ex)
            {
                return (false, $"Connection error: {ex.Message}", null, false);
            }
        }

        private async Task<(bool Ok, string? Error, string? Body)> PostOtpApiAsync(object payload)
        {
            var content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
            var response = await _httpClient.PostAsync($"{_apiBaseUrl}/api/whatsapp-otp", content);
            var body = await response.Content.ReadAsStringAsync();
            try
            {
                using var doc = JsonDocument.Parse(body);
                var root = doc.RootElement;
                var ok = response.IsSuccessStatusCode
                    && root.TryGetProperty("ok", out var okEl)
                    && okEl.ValueKind == JsonValueKind.True;
                if (ok) return (true, null, body);
                var error = root.TryGetProperty("error", out var errEl) ? errEl.GetString() : null;
                return (false, string.IsNullOrEmpty(error) ? "We could not send the code. Please try again." : error, null);
            }
            catch
            {
                return (false, "We could not send the code. Please try again.", null);
            }
        }
    }

    /// <summary>Supabase session ka utna hissa jitna PC login ko chahiye.</summary>
    public class WhatsAppSession
    {
        [System.Text.Json.Serialization.JsonPropertyName("access_token")] public string? AccessToken { get; set; }
        [System.Text.Json.Serialization.JsonPropertyName("refresh_token")] public string? RefreshToken { get; set; }
        [System.Text.Json.Serialization.JsonPropertyName("expires_in")] public int ExpiresIn { get; set; }
        [System.Text.Json.Serialization.JsonPropertyName("user")] public WhatsAppSessionUser? User { get; set; }
    }

    public class WhatsAppSessionUser
    {
        [System.Text.Json.Serialization.JsonPropertyName("id")] public string? Id { get; set; }
        [System.Text.Json.Serialization.JsonPropertyName("email")] public string? Email { get; set; }
    }
}
