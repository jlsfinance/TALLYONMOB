using System;
using System.Collections.Generic;
using System.Text;
using System.Threading.Tasks;
using TallySyncApp.Models;

namespace TallySyncApp.Services
{
    // One report for all companies in the current incremental sync.
    internal sealed class WhatsAppVoucherReport
    {
        private readonly List<(string Company, string Line)> _rows = new();
        private readonly HashSet<string> _attempted = new(StringComparer.OrdinalIgnoreCase);
        public string? Owner { get; private set; }
        public int Sent { get; private set; }
        public int Failed => _rows.Count - Sent;
        public int CopyFailures { get; private set; }

        public bool Begin(string key, string? owner)
        {
            Owner ??= owner;
            return _attempted.Add(key);
        }

        private static string Clean(string? value) =>
            (value ?? "").Replace('\r', ' ').Replace('\n', ' ').Trim()
                .Replace("<", "&lt;").Replace(">", "&gt;");

        public async Task<bool> RouteAsync(string company, Voucher voucher, bool pdfReady,
            Func<Task<string?>> resolvePhone, Func<string, Task<bool>> sendParty,
            Func<string, Task<bool>> sendOwner)
        {
            var name = Clean(voucher.PartyName);
            var number = Clean(string.IsNullOrWhiteSpace(voucher.VoucherNumber) ? voucher.VoucherId : voucher.VoucherNumber);
            string? reason = null;
            try
            {
                if (!pdfReady) reason = "PDF नहीं बनी";
                else if (name.Length == 0) reason = "पार्टी का नाम नहीं मिला";
                else
                {
                    var phone = WhatsAppMessageFormatter.NormalizePhone(await resolvePhone());
                    if (phone.Length == 0) reason = "नंबर नहीं मिला";
                    else if (phone == Owner) reason = "आपका अपना नंबर है";
                    else if (!await sendParty(phone)) reason = "मैसेज नहीं भेजा गया";
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                reason = "भेजने में त्रुटि";
            }

            var label = $"{(name.Length == 0 ? "अज्ञात पार्टी" : name)} · {Clean(voucher.VoucherType)} #{number}";
            if (reason == null)
            {
                Sent++;
                _rows.Add((Clean(company), $"✅ {label}"));
                return true;
            }

            bool copied = false;
            try { copied = await sendOwner(reason); }
            catch (Exception ex) when (ex is not OperationCanceledException) { }
            if (!copied) CopyFailures++;
            _rows.Add((Clean(company), $"❌ {label} · {reason}" + (copied ? "" : " · कॉपी भी नहीं भेजी गई")));
            return false;
        }

        public IEnumerable<string> Messages()
        {
            if (_rows.Count == 0) yield break;
            var text = new StringBuilder($"*SYNCORA · WhatsApp समरी*\nकुल {_rows.Count}  ·  भेजे {Sent}  ·  नहीं भेजे {Failed}\n");
            string? previous = null;
            foreach (var (company, line) in _rows)
            {
                // Leave room for the company heading and split only between bills.
                if (text.Length + line.Length + company.Length + 8 > 60000)
                {
                    yield return text.ToString();
                    text.Clear().AppendLine("*SYNCORA · समरी जारी*");
                    previous = null;
                }
                if (company != previous) text.AppendLine().AppendLine($"*{company}*");
                text.AppendLine(line);
                previous = company;
            }
            yield return text.ToString();
        }
    }
}
