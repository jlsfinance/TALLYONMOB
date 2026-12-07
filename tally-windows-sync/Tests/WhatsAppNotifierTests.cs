using System;
using System.IO;
using TallySyncApp.Services;

namespace TallySyncApp.Tests
{
    public class WhatsAppNotifierTests
    {
        [Theory]
        [InlineData("9876543210", "919876543210")]
        [InlineData("+91 98765-43210", "919876543210")]
        [InlineData("919876543210", "919876543210")]
        [InlineData("Mob: 9876543210", "919876543210")]
        [InlineData("+33 12345678", "3312345678")]
        [InlineData("09876543210", "919876543210")]
        [InlineData("0091 98765 43210", "919876543210")]
        [InlineData("9876543210 9876543211", "")]
        [InlineData("12345", "")]
        [InlineData("", "")]
        [InlineData(null, "")]
        public void NormalizePhone_FormatsIndianAndInternationalNumbers(string? input, string expected)
        {
            Assert.Equal(expected, WhatsAppMessageFormatter.NormalizePhone(input));
        }

        [Theory]
        [InlineData("0141-234567 / 9829012345", "919829012345")]
        [InlineData("9413821007, 011-23456789", "919413821007")]
        [InlineData("+91 98765 43210 | 9122334455", "919876543210")]
        [InlineData("abc / 12345", "")]
        [InlineData(null, "")]
        public void ExtractPrimaryPhone_PrefersIndianMobileFromMultiNumberField(string? input, string expected)
        {
            Assert.Equal(expected, WhatsAppMessageFormatter.ExtractPrimaryPhone(input));
        }

        [Theory]
        [InlineData("Sales", "Sales, Receipt, Credit Note, Payment", true)]
        [InlineData("Sales Invoice", "Sales, Receipt, Credit Note, Payment", true)]
        [InlineData("Receipt", "Sales, Receipt, Credit Note, Payment", true)]
        [InlineData("Credit Note", "Sales, Receipt, Credit Note, Payment", true)]
        [InlineData("Payment", "Sales, Receipt, Credit Note, Payment", true)]
        [InlineData("Journal", "Sales, Receipt, Credit Note, Payment", false)]
        [InlineData("Contra", "Sales, Receipt, Credit Note, Payment", false)]
        [InlineData("Purchase", "Sales, Receipt, Credit Note, Payment", false)]
        [InlineData("Sales", "", false)]
        public void ShouldSendToParty_MatchesConfiguredVoucherTypesOnly(string? voucherType, string? csv, bool expected)
        {
            Assert.Equal(expected, WhatsAppMessageFormatter.ShouldSendToParty(voucherType, csv));
        }

        [Fact]
        public void BuildPartyVoucherCaption_IsCleanAndExcludesSyncStats()
        {
            var caption = WhatsAppMessageFormatter.BuildPartyVoucherCaption(
                "Acme Traders",
                "Sales",
                "INV-101",
                new DateTime(2026, 11, 27),
                "Sharma Enterprises",
                12500.50m);

            Assert.Contains("*Acme Traders*", caption);
            Assert.Contains("राम-राम / नमस्ते Sharma Enterprises जी", caption);
            Assert.Contains("*बिल (Sales) #INV-101*", caption);
            Assert.Contains("27-11-2026", caption);
            Assert.Contains("12,500.50", caption);
            Assert.Contains("धन्यवाद", caption);
            Assert.EndsWith("\n\n_Sent by Syncora App_", WhatsAppMessageFormatter.ConvertHtmlToWhatsApp(caption));
            Assert.DoesNotContain("Performance Stats", caption);
        }

        [Fact]
        public void BuildOwnerVoucherCaption_UsesDesiHindiLabels()
        {
            var sales = WhatsAppMessageFormatter.BuildOwnerVoucherCaption(
                "Acme Traders",
                "Sales",
                "INV-102",
                new DateTime(2026, 11, 28),
                "Patel Hardware",
                5400m);
            Assert.Contains("नया बिल (Sales) तैयार — Acme Traders", sales);
            Assert.Contains("Patel Hardware", sales);
            Assert.Contains("#INV-102", sales);
            Assert.Contains("28-11-2026", sales);
            Assert.Contains("5,400.00", sales);
            Assert.EndsWith("\n\n_Sent by Syncora App_", WhatsAppMessageFormatter.ConvertHtmlToWhatsApp(sales));

            var receipt = WhatsAppMessageFormatter.BuildOwnerVoucherCaption(
                "Acme Traders",
                "Receipt",
                "RCP-5",
                new DateTime(2026, 11, 28),
                null,
                2000m);
            Assert.Contains("नई रसीद (Receipt) तैयार", receipt);
            Assert.DoesNotContain("पार्टी:", receipt);

            Assert.Equal("पेमेंट स्लिप (Payment)", WhatsAppMessageFormatter.GetDesiHindiVoucherLabel("Payment"));
        }

        [Fact]
        public void BuildPartyVoucherCaption_UsesFeminineHindiAndReceiptAmountCheckForReceipt()
        {
            var caption = WhatsAppMessageFormatter.BuildPartyVoucherCaption(
                "Acme Traders",
                "Receipt",
                "RCP-9",
                new DateTime(2026, 11, 28),
                "Sharma Enterprises",
                4500m);

            Assert.Contains("आपकी *रसीद (Receipt) #RCP-9* तैयार है और हमने PDF साथ में भेज दी है।", caption);
            Assert.Contains("कृपया रसीद में अमाउंट चेक कर लीजिएगा।", caption);
            Assert.DoesNotContain("आपका *रसीद", caption);
            Assert.DoesNotContain("कृपया बिल चेक", caption);
        }

        [Fact]
        public void ConvertHtmlToWhatsApp_ConvertsTelegramHtmlTagsCleanly()
        {
            const string input = "✅ <b>Sync Completed: Acme &amp; Co</b>\n• Vouchers: <code>12</code>\n<i>Time: 22:30:00</i>";
            var result = WhatsAppMessageFormatter.ConvertHtmlToWhatsApp(input);

            Assert.Contains("*Sync Completed: Acme & Co*", result);
            Assert.Contains("`12`", result);
            Assert.Contains("_Time: 22:30:00_", result);
            Assert.DoesNotContain("<b>", result);
            Assert.DoesNotContain("<code>", result);
            Assert.DoesNotContain("<i>", result);
        }

        [Fact]
        public void WhatsAppHelperManager_FindsHelperBundledNodeAndDependencies()
        {
            var tempRoot = Path.Combine(Path.GetTempPath(), "syncora-wa-test-" + Guid.NewGuid().ToString("N"));
            var helperDir = Path.Combine(tempRoot, "whatsapp-notifier");
            var pkgDir = Path.Combine(helperDir, "node_modules", "@whiskeysockets", "baileys");
            var authBase = Path.Combine(tempRoot, "localappdata");
            var authDir = Path.Combine(authBase, "Syncora", "whatsapp-baileys-auth");

            try
            {
                Directory.CreateDirectory(pkgDir);
                File.WriteAllText(Path.Combine(helperDir, "server.js"), "// test");
                File.WriteAllText(Path.Combine(pkgDir, "package.json"), "{}");
                File.WriteAllText(Path.Combine(helperDir, "node.exe"), "stub");

                Assert.Equal(helperDir, WhatsAppHelperManager.FindHelperDirectory(tempRoot));
                Assert.Equal(Path.Combine(helperDir, "node.exe"), WhatsAppHelperManager.FindNodeExecutable(helperDir));
                Assert.Equal(authDir, WhatsAppHelperManager.GetAuthDirectory(authBase));
                Assert.True(WhatsAppHelperManager.HasBundledDependencies(helperDir));
                Assert.False(WhatsAppHelperManager.HasSavedSession(helperDir, authBase));

                // Empty folder or unlinked creds.json must NOT be treated as a saved linked session
                Directory.CreateDirectory(authDir);
                Assert.False(WhatsAppHelperManager.HasSavedSession(helperDir, authBase));

                File.WriteAllText(Path.Combine(authDir, "creds.json"), "{\"registered\":false}");
                Assert.False(WhatsAppHelperManager.HasSavedSession(helperDir, authBase));

                // Linked creds.json -> true
                File.WriteAllText(Path.Combine(authDir, "creds.json"), "{\"registered\":true,\"me\":{\"id\":\"919876543210:1@s.whatsapp.net\"}}");
                Assert.True(WhatsAppHelperManager.HasSavedSession(helperDir, authBase));

                // Corrupt primary creds.json should fall back cleanly to creds.json.bak
                File.WriteAllText(Path.Combine(authDir, "creds.json"), "{corrupt");
                File.WriteAllText(Path.Combine(authDir, "creds.json.bak"), "{\"registered\":true,\"me\":{\"id\":\"919876543210:1@s.whatsapp.net\"}}");
                Assert.True(WhatsAppHelperManager.HasSavedSession(helperDir, authBase));
            }
            finally
            {
                if (Directory.Exists(tempRoot))
                {
                    Directory.Delete(tempRoot, recursive: true);
                }
            }
        }

        [Fact]
        public async System.Threading.Tasks.Task OfflineQueueService_PrunesClosedCompaniesAndCapsNotificationRetries()
        {
            var dbPath = Path.Combine(Path.GetTempPath(), "syncora-notif-test-" + Guid.NewGuid().ToString("N") + ".db");
            try
            {
                using (var queue = new OfflineQueueService(dbPath))
                {
                    await queue.UpsertNotificationAsync("not_synced", "Tera Baap", "GUID error");
                    await queue.UpsertNotificationAsync("not_synced", "Tera Baapp", "Other account error");
                    await queue.UpsertNotificationAsync("not_synced", "Hyhcy1'", "Temp error");
                    await queue.UpsertNotificationAsync("sync_issue", "__session__", "Session issue");

                    var pruned = await queue.PruneClosedCompanyNotificationsAsync(new[] { "Hyhcy1'" });
                    Assert.Equal(2, pruned);

                    var remaining = await queue.GetPendingNotificationsAsync();
                    Assert.Equal(2, remaining.Count);
                    Assert.Contains(remaining, x => x.NotificationType == "not_synced" && x.CompanyId == "Hyhcy1'");
                    Assert.Contains(remaining, x => x.NotificationType == "sync_issue" && x.CompanyId == "__session__");

                    // Re-upserting does not double increment retry_count
                    await queue.UpsertNotificationAsync("not_synced", "Hyhcy1'", "Temp error again");
                    var afterUpsert = await queue.GetPendingNotificationsAsync();
                    Assert.Equal(0, afterUpsert.Find(x => x.CompanyId == "Hyhcy1'").RetryCount);

                    for (int i = 0; i < OfflineQueueService.MaxNotificationRetries; i++)
                    {
                        await queue.IncrementNotificationRetryAsync("not_synced", "Hyhcy1'");
                    }

                    var finalPending = await queue.GetPendingNotificationsAsync();
                    Assert.DoesNotContain(finalPending, x => x.CompanyId == "Hyhcy1'");
                }
            }
            finally
            {
                Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
                if (File.Exists(dbPath))
                {
                    File.Delete(dbPath);
                }
            }
        }

        [Fact]
        public void GitHubAutoUpdater_ParsesReleasesComparesVersionsAndBuildsScript()
        {
            const string json = @"{
              ""tag_name"": ""v3.2.26"",
              ""body"": ""- Antigravity-style auto-update\n- Receipt Hindi copy fix"",
              ""assets"": [
                {
                  ""name"": ""SyncoraConnector-Setup-3.2.26.exe"",
                  ""size"": 81123456,
                  ""browser_download_url"": ""https://github.com/jlsfinance/TALLYONMOB/releases/download/v3.2.26/SyncoraConnector-Setup-3.2.26.exe""
                }
              ]
            }";

            var release = GitHubAutoUpdater.ParseLatestReleaseJson(json);
            Assert.NotNull(release);
            Assert.Equal("3.2.26", release!.Version);
            Assert.Equal("SyncoraConnector-Setup-3.2.26.exe", release.AssetName);
            Assert.Equal(81123456, release.AssetSize);
            Assert.Contains("Antigravity-style auto-update", release.ReleaseNotes);

            Assert.True(GitHubAutoUpdater.CompareVersions("3.2.26", "3.2.25") > 0);
            Assert.True(GitHubAutoUpdater.CompareVersions("3.2.10", "3.2.9") > 0);
            Assert.Equal(0, GitHubAutoUpdater.CompareVersions("v3.2.26", "3.2.26"));
            Assert.True(GitHubAutoUpdater.CompareVersions("3.2.25", "3.2.26") < 0);

            var script = GitHubAutoUpdater.BuildApplyUpdateScript(
                @"C:\Temp\SyncoraConnector-Setup-3.2.26.exe",
                @"C:\App\SyncoraConnector.exe",
                4321,
                relaunchAfterInstall: true,
                @"C:\Temp\pending-update.json");

            Assert.Contains("taskkill /F /PID 4321", script);
            Assert.Contains("/VERYSILENT /SUPPRESSMSGBOXES /CLOSEAPPLICATIONS /NORESTART", script);
            Assert.Contains("start \"\" \"C:\\App\\SyncoraConnector.exe\"", script);
        }

        [Fact]
        public void GitHubAutoUpdater_ValidatesTrustedUrlsAndVerifiesSha256Digest()
        {
            const string digestHex = "51ea7103fd5d0f94a63ea8c7d0522066627b959e3b48a1b0f6bf33c302d1cd10";
            string withAssetDigest = $@"{{
              ""tag_name"": ""v3.2.48"",
              ""body"": ""Release notes"",
              ""assets"": [
                {{
                  ""name"": ""SyncoraConnector-Setup-3.2.48.exe"",
                  ""size"": 88581476,
                  ""digest"": ""sha256:{digestHex}"",
                  ""browser_download_url"": ""https://github.com/jlsfinance/TALLYONMOB/releases/download/v3.2.48/SyncoraConnector-Setup-3.2.48.exe""
                }}
              ]
            }}";

            var parsedDigest = GitHubAutoUpdater.ParseLatestReleaseJson(withAssetDigest);
            Assert.NotNull(parsedDigest);
            Assert.Equal(digestHex, parsedDigest!.ExpectedSha256);

            string withBodyDigest = $@"{{
              ""tag_name"": ""v3.2.48"",
              ""body"": ""- Security hardening\n- SHA256 (SyncoraConnector-Setup-3.2.48.exe): {digestHex.ToUpperInvariant()}"",
              ""assets"": [
                {{
                  ""name"": ""SyncoraConnector-Setup-3.2.48.exe"",
                  ""size"": 88581476,
                  ""browser_download_url"": ""https://github.com/jlsfinance/TALLYONMOB/releases/download/v3.2.48/SyncoraConnector-Setup-3.2.48.exe""
                }}
              ]
            }}";

            var parsedBody = GitHubAutoUpdater.ParseLatestReleaseJson(withBodyDigest);
            Assert.NotNull(parsedBody);
            Assert.Equal(digestHex, parsedBody!.ExpectedSha256);

            Assert.True(GitHubAutoUpdater.IsTrustedDownloadUrl("https://github.com/jlsfinance/TALLYONMOB/releases/download/v3.2.48/SyncoraConnector-Setup-3.2.48.exe"));
            Assert.True(GitHubAutoUpdater.IsTrustedDownloadUrl("https://objects.githubusercontent.com/github-production-release-asset/12345"));
            Assert.False(GitHubAutoUpdater.IsTrustedDownloadUrl("http://github.com/jlsfinance/TALLYONMOB/releases/download/v3.2.48/SyncoraConnector-Setup-3.2.48.exe"));
            Assert.False(GitHubAutoUpdater.IsTrustedDownloadUrl("https://github.com/evil/other-repo/releases/download/v3.2.48/SyncoraConnector-Setup-3.2.48.exe"));
            Assert.False(GitHubAutoUpdater.IsTrustedDownloadUrl("https://evil.example.com/SyncoraConnector-Setup-3.2.48.exe"));

            var tmp = Path.Combine(Path.GetTempPath(), $"syncora-sha-test-{Guid.NewGuid():N}.bin");
            try
            {
                var bytes = System.Text.Encoding.UTF8.GetBytes("syncora-connector-integrity-check");
                File.WriteAllBytes(tmp, bytes);
                using var sha = System.Security.Cryptography.SHA256.Create();
                var actualHex = Convert.ToHexString(sha.ComputeHash(bytes));

                Assert.True(GitHubAutoUpdater.VerifyFileSha256(tmp, actualHex));
                Assert.True(GitHubAutoUpdater.VerifyFileSha256(tmp, null));
                Assert.False(GitHubAutoUpdater.VerifyFileSha256(tmp, new string('0', 64)));
            }
            finally
            {
                if (File.Exists(tmp)) File.Delete(tmp);
            }
        }
    }
}
