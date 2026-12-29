using System;
using System.IO;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Xml.Linq;
using System.Xml;
using TallySyncApp.Models;

namespace TallySyncApp.Services
{
    /// <summary>
    /// TallyConnector - Connects to Tally ERP via XML API (ODBC Server)
    /// Fetches data from Tally running on localhost:9000
    /// </summary>
    public partial class TallyConnector : IDisposable
    {
        private readonly HttpClient _httpClient;
        private readonly string _tallyHost;
        private readonly string _tallyUrl;
        private readonly int _timeout;
        private readonly TallyHistoryPeriod _historyPeriod = new();

        public event EventHandler<string>? LogReceived;

        public TallyConnector(string host = "127.0.0.1", int port = 9000, int timeoutSeconds = 300)
        {
            _tallyHost = string.IsNullOrWhiteSpace(host) ? "127.0.0.1" : host.Trim();
            _tallyUrl = $"http://{_tallyHost}:{port}";
            _timeout = timeoutSeconds;

            _httpClient = new HttpClient
            {
                // Per-request timeouts are applied via CancellationTokenSource in SendRequestAsync.
                // A fixed client timeout here overrides them and kills every long export at 30s.
                Timeout = Timeout.InfiniteTimeSpan
            };
            _httpClient.DefaultRequestHeaders.Add("Accept", "text/xml");
        }

        /// <summary>Consecutive Tally requests that failed/returned nothing; reset on success.</summary>
        public int ConsecutiveFailures { get; private set; }

        internal static string EscapeXml(string? value) =>
            string.IsNullOrEmpty(value) ? string.Empty : System.Security.SecurityElement.Escape(value) ?? string.Empty;
        
        private void Log(string message)
        {
            Console.WriteLine(message);
            LogReceived?.Invoke(this, message);
        }

        /// <summary>
        /// Test connection to Tally using multiple common ports
        /// </summary>
        public async Task<(bool Success, string? Message)> TestConnectionAsync()
        {
            int[] commonPorts = { 9000, 9001 };
            string lastError = "";

            foreach (var port in commonPorts)
            {
                try
                {
                    string url = $"http://127.0.0.1:{port}";
                    var pingRequest = "<ENVELOPE><HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER><BODY><EXPORTDATA><REQUESTDESC><REPORTNAME>Summary</REPORTNAME></REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";
                    var content = new StringContent(pingRequest, Encoding.UTF8, "text/xml");
                    
                    // Use a short timeout for the connection test (e.g., 2 seconds)
                    // We don't want to wait 30s just to see if it's there.
                    using (var cts = new CancellationTokenSource(TimeSpan.FromSeconds(2)))
                    {
                        var response = await _httpClient.PostAsync(url, content, cts.Token);
                        if (response.IsSuccessStatusCode)
                        {
                            return (true, $"Connected on port {port}");
                        }
                    }
                }
                catch (TaskCanceledException)
                {
                    // Timeout occurred, move to next port
                }
                catch (Exception ex)
                {
                    lastError = ex.Message;
                }
            }

            return (false, "Tally not responding. Please check:\n" +
                           "1. Tally is OPEN.\n" +
                           "2. F1 -> Settings -> Connectivity -> Client/Server Configuration.\n" +
                           "3. Enable ODBC = Yes, Port = 9000.\n" +
                           "4. Restart Tally after changes.");
        }

        /// <summary>
        /// Send XML request to Tally and get response
        /// </summary>
        private async Task<XDocument?> SendRequestAsync(string xmlRequest, string? companyName = null, int? customTimeout = null)
        {
            try
            {
                using (var cts = new CancellationTokenSource(TimeSpan.FromSeconds(customTimeout ?? _timeout)))
                {
                    xmlRequest = await _historyPeriod.PrepareAsync(xmlRequest, _httpClient, _tallyUrl, cts.Token);
                    SyncLogger.Log($">>> Tally Request [{companyName ?? "Global"}]: XML Length {xmlRequest.Length}");
                    SyncLogger.SaveFile("last_tally_request.xml", xmlRequest);
                    var content = new StringContent(xmlRequest, Encoding.UTF8, "text/xml");
                    var response = await _httpClient.PostAsync(_tallyUrl, content, cts.Token);

                    if (!response.IsSuccessStatusCode)
                    {
                        ConsecutiveFailures++;
                        SyncLogger.Log($"❌ Tally HTTP {(int)response.StatusCode} for [{companyName ?? "Global"}]");
                        return null;
                    }

                    var responseContent = await response.Content.ReadAsStringAsync();
                    SyncLogger.SaveFile("last_tally_response.xml", responseContent);
                    
                    string sanitizedContent = TallyFastExtractor.SanitizeXml(responseContent);
                    
                    var settings = new XmlReaderSettings { CheckCharacters = false, IgnoreComments = true, DtdProcessing = DtdProcessing.Ignore };
                    using (var stringReader = new StringReader(sanitizedContent))
                    using (var xmlReader = XmlReader.Create(stringReader, settings))
                    {
                        var doc = XDocument.Load(xmlReader);
                        ConsecutiveFailures = 0;
                        return doc;
                    }
                }
            }
            catch (Exception ex)
            {
                // Tally hung or timed out. Callers must be able to see this instead of an empty result.
                ConsecutiveFailures++;
                SyncLogger.Log($"❌ Tally request failed ({companyName ?? "Global"}, timeout {customTimeout ?? _timeout}s): {ex.Message}");
                return null;
            }
        }

        private bool IsLegalXmlChar(int character)
        {
            return (
                character == 0x9 ||
                character == 0xA ||
                character == 0xD ||
                (character >= 0x20 && character <= 0xD7FF) ||
                (character >= 0xE000 && character <= 0xFFFD)
            );
        }

        /// <summary>
        /// Fetch Tally Serial Number
        /// </summary>
        public async Task<string> GetTallySerialNumberAsync()
        {
            var request = @"
<ENVELOPE>
    <HEADER>
        <TALLYREQUEST>Export Data</TALLYREQUEST>
    </HEADER>
    <BODY>
        <EXPORTDATA>
            <REQUESTDESC>
                <REPORTNAME>SerialReport</REPORTNAME>
                <STATICVARIABLES>
                    <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
                </STATICVARIABLES>
                <TDL>
                    <TDLMESSAGE>
                        <REPORT NAME=""SerialReport"">
                            <FORMS>SerialForm</FORMS>
                        </REPORT>
                        <FORM NAME=""SerialForm"">
                            <PARTS>SerialPart</PARTS>
                        </FORM>
                        <PART NAME=""SerialPart"">
                            <LINES>SerialLine</LINES>
                        </PART>
                        <LINE NAME=""SerialLine"">
                            <FIELDS>SerialField</FIELDS>
                        </LINE>
                        <FIELD NAME=""SerialField"">
                            <SET>$$LicenseInfo:SerialNumber</SET>
                        </FIELD>
                    </TDLMESSAGE>
                </TDL>
            </REQUESTDESC>
        </EXPORTDATA>
    </BODY>
</ENVELOPE>";

            try 
            {
                var doc = await SendRequestAsync(request, null, 10);
                if (doc == null) return string.Empty;

                var serial = doc.Descendants("SERIALFIELD").FirstOrDefault()?.Value;
                return serial?.Trim() ?? string.Empty;
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Error fetching serial: {ex.Message}");
                return string.Empty;
            }
        }

        /// <summary>
        /// Get active company info using standard Tally system variable
        /// </summary>
        public async Task<List<Company>> GetOpenCompaniesAsync()
        {
            // Direct Collection Query - Most reliable way for Tally Prime
            var request = @"
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>CompanyCollection</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME=""CompanyCollection"">
            <TYPE>Company</TYPE>
            <COMPUTE>CmpDir:$Directory</COMPUTE>
            <COMPUTE>CmpPath:$Path</COMPUTE>
            <COMPUTE>CmpDest:$Destination</COMPUTE>
            <COMPUTE>VarCurPath:##SVCurrentPath</COMPUTE>
            <COMPUTE>SysCurPath:$$SysInfo:CurrentPath</COMPUTE>
            <FETCH>NAME, GUID, COMPANYNUMBER, STARTINGFROM, BOOKSFROM, LASTVOUCHERDATE, DIRECTORY, PATH, DESTINATION, ADDRESS.LIST, ADDRESS, BASICCOMPANYFORMALNAME, GSTREGISTRATIONNUMBER, GSTIN, CMPGSTIN, PARTYGSTIN, PHONENUMBER, MOBILENO, MOBILENUMBER, LEDGERPHONE, LEDGERMOBILE, FAXNUMBER, EMAIL, LEDGEREMAIL, WEBSITE, CORPORATEIDENTITYNO, UDYAMREGNUMBER, STATENAME, COUNTRYNAME, PINCODE, STATE, LEDSTATENAME, COUNTRYOFRESIDENCE, INCOMETAXNUMBER, ISGSTON, DATA_PATH, CURRENCYNAME</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

            try
            {
                var doc = await SendRequestAsync(request);
                if (doc == null) return new List<Company>();

                // No doc.ToString() debug save here: Tally sends characters like &#4; in STATENAME,
                // which parse fine but throw ("invalid character") when re-serialised.
                Log("🔍 Tally Response received. Checking for companies...");

                var companies = new List<Company>();
                
                // Try to find any tag that looks like a company record
                // Tally often wraps these in <COMPANY> or <COMPANYCOLLECTION> tags
                var companyElements = doc.Descendants().Where(x => x.Name.LocalName.Equals("COMPANY", StringComparison.OrdinalIgnoreCase)).ToList();
                
                Log($"🔍 Found {companyElements.Count} potential company elements in XML.");
                SyncLogger.Log($"[Companies] {companyElements.Count} COMPANY elements in Tally response");

                foreach (var comp in companyElements)
                {
                    string? name = comp.Element("NAME")?.Value ?? comp.Attribute("NAME")?.Value ?? comp.Value;
                    
                    if (string.IsNullOrEmpty(name)) 
                    {
                        Log("   ⚠️ Skipping empty company name element");
                        SyncLogger.Log("[Companies] skipped: empty name");
                        continue;
                    }

                    if (name.Length < 2)
                    {
                         Log($"   ⚠️ Skipping too short name: '{name}'");
                         SyncLogger.Log($"[Companies] skipped: short name '{name}'");
                         continue;
                    }

                    if (name.Contains("Report") || name.Contains("Error") || name.Contains("\n")) 
                    {
                        Log($"   ⚠️ Skipping reserved keyword/invalid char in: '{name}'");
                        SyncLogger.Log($"[Companies] skipped: reserved name '{name}'");
                        continue;
                    }

                    name = name.Trim();
                    Log($"   ✅ Found Company: '{name}'");

                    // Capture Tally Company GUID from XML response (Phase 1: capture only, not used for identity yet)
                    string? tallyGuid = GetElementValue(comp, "GUID")?.Trim();
                    if (!string.IsNullOrWhiteSpace(tallyGuid))
                        Log($"   🔑 Tally GUID: {tallyGuid}");
                    else
                        Log($"   ⚠️ No Tally GUID returned for company '{name}'");
                    
                    // IMPORTANT: Must match CleanCompanyId() logic exactly!
                    // STRICT MATCHING: Generate ID from Hash of full name to differentiate even minor changes
                    // e.g. "ABC Ltd" vs "ABC Ltd." will have different IDs.
                    string cleanName = name.Trim();
                    string sanitizedId = "";
                    using (var sha = System.Security.Cryptography.SHA256.Create())
                    {
                        var bytes = System.Text.Encoding.UTF8.GetBytes(cleanName);
                        var hash = sha.ComputeHash(bytes);
                        // Use first 16 chars of hash as ID
                        sanitizedId = BitConverter.ToString(hash).Replace("-", "").Substring(0, 16);
                    }
                    
                    if (!companies.Any(c => c.Name == name))
                    {
                        // Extract state (Tally company master me STATENAME hota hai; STATE/LEDSTATENAME ledger ke field hain)
                        var compState = new[] { "STATENAME", "STATE", "LEDSTATENAME", "COUNTRYOFRESIDENCE" }
                            .Select(t => CleanTallyText(GetElementValue(comp, t)))
                            .FirstOrDefault(v => !string.IsNullOrWhiteSpace(v));
                        // Extract GSTIN (khali string ko bhi skip karo; Tally na-milne par tag hi nahi bhejta)
                        var compGstin = new[] { "GSTREGISTRATIONNUMBER", "GSTIN", "CMPGSTIN", "PARTYGSTIN" }
                            .Select(t => GetElementValue(comp, t))
                            .FirstOrDefault(v => ExtractGstin(v) != null);
                        // Tally company collection me GSTIN tag nahi deta; TaxUnit collection se
                        // (TAXTYPE=GST) real GSTIN milta hai — verified: 28AAUPM7741E1Z9
                        compGstin ??= await FetchTaxUnitGstinAsync(name);

                        // Extract phone
                        var compPhone = new[] { "PHONENUMBER", "MOBILENO", "MOBILENUMBER", "LEDGERPHONE", "LEDGERMOBILE" }
                            .Select(field => GetElementValue(comp, field)?.Trim())
                            .FirstOrDefault(value => !string.IsNullOrWhiteSpace(value));

                        // Extract email
                        var compEmail = GetElementValue(comp, "EMAIL") ?? GetElementValue(comp, "LEDGEREMAIL");

                        var companyNumber = GetElementValue(comp, "COMPANYNUMBER")?.Trim();
                        var explicitDataPath = new[] { "CMPDIR", "DIRECTORY", "CMPPATH", "PATH", "CMPDEST", "DESTINATION", "DATA_PATH" }
                            .Select(tag => GetElementValue(comp, tag)?.Trim())
                            .FirstOrDefault(val => !string.IsNullOrWhiteSpace(val));
                        var sysCurPath = GetElementValue(comp, "SYSCURPATH")?.Trim();
                        var varCurPath = GetElementValue(comp, "VARCURPATH")?.Trim();
                        var resolvedDataPath = CompanyDataPathPolicy.BuildCompanyFolderPath(
                            explicitDataPath, sysCurPath, varCurPath, companyNumber);

                        var startingFrom = ParseTallyYyyyMmDd(GetElementValue(comp, "STARTINGFROM"))
                            ?? ParseTallyYyyyMmDd(GetElementValue(comp, "BOOKSFROM"));
                        var booksFrom = ParseTallyYyyyMmDd(GetElementValue(comp, "BOOKSFROM"));
                        var lastVoucherDate = ParseTallyYyyyMmDd(GetElementValue(comp, "LASTVOUCHERDATE"));
                        var formalName = CleanTallyText(GetElementValue(comp, "BASICCOMPANYFORMALNAME"));
                        var compPan = CleanTallyText(GetElementValue(comp, "INCOMETAXNUMBER"));
                        var compCin = CleanTallyText(GetElementValue(comp, "CORPORATEIDENTITYNO"));
                        var compUdyam = CleanTallyText(GetElementValue(comp, "UDYAMREGNUMBER"));
                        var compWebsite = CleanTallyText(GetElementValue(comp, "WEBSITE"));
                        var compPincode = CleanTallyText(GetElementValue(comp, "PINCODE"));
                        var address = InvoiceMasters.Address(comp, compState, compPincode);
                        if (address == null)
                            address = await FetchSellerAddressAsync(name, compGstin, compState, compPincode);
                        if (address != null && !string.IsNullOrWhiteSpace(compPincode) && !address.Contains(compPincode))
                            address += ", " + compPincode;
                        var compCountry = CleanTallyText(GetElementValue(comp, "COUNTRYNAME")) ?? CleanTallyText(GetElementValue(comp, "COUNTRYOFRESIDENCE"));
                        var compFax = CleanTallyText(GetElementValue(comp, "FAXNUMBER"));
                        var compMobile = CleanTallyText(GetElementValue(comp, "MOBILENUMBER") ?? GetElementValue(comp, "MOBILENO"));
                        var currencyName = CleanTallyText(GetElementValue(comp, "CURRENCYNAME"));
                        if (string.IsNullOrWhiteSpace(currencyName) || currencyName == "?") currencyName = "₹";

                        var compDetails = new Dictionary<string, object>();
                        if (!string.IsNullOrWhiteSpace(compPan)) compDetails["pan"] = compPan;
                        if (!string.IsNullOrWhiteSpace(compCin)) compDetails["cin"] = compCin;
                        if (!string.IsNullOrWhiteSpace(compUdyam)) compDetails["udyam_number"] = compUdyam;
                        if (!string.IsNullOrWhiteSpace(compWebsite)) compDetails["website"] = compWebsite;
                        if (!string.IsNullOrWhiteSpace(compPincode)) compDetails["pincode"] = compPincode;
                        if (!string.IsNullOrWhiteSpace(compCountry)) compDetails["country"] = compCountry;
                        if (!string.IsNullOrWhiteSpace(compFax)) compDetails["fax"] = compFax;
                        if (!string.IsNullOrWhiteSpace(compMobile)) compDetails["mobile"] = compMobile;
                        if (booksFrom.HasValue) compDetails["books_from"] = booksFrom.Value.ToString("yyyy-MM-dd");

                        companies.Add(new Company
                        {
                            Id = sanitizedId,
                            Name = name,
                            FormalName = string.Equals(formalName, name, StringComparison.OrdinalIgnoreCase) ? null : formalName,
                            TallyGuid = tallyGuid,
                            DataPath = resolvedDataPath,
                            CompanyNumber = companyNumber,
                            LastVoucherDate = lastVoucherDate,
                            FinancialYearStart = startingFrom,
                            FinancialYearEnd = startingFrom.HasValue ? startingFrom.Value.AddYears(1).AddDays(-1) : null,
                            Gstin = compGstin,
                            Address = address,
                            State = compState,
                            Phone = compPhone,
                            Email = compEmail,
                            CurrencySymbol = currencyName,
                            CompanyDetails = compDetails
                        });
                    }
                    else
                    {
                         Log($"   ⚠️ Skipping duplicate: '{name}'");
                    }
                }

                // Always verify every open company's folder (whether 1 company or multiple are open):
                // 1) OS kernel disk handles for local Tally (.900/.tsf files)
                // 2) Per-company TDL Report with SVCURRENTCOMPANY (##SVCurrentPath & $Directory)
                // 3) Fallback to collection fields if both above are unavailable.
                if (companies.Count > 0)
                {
                    var osFolders = TallyProcessHandleResolver.DiscoverOpenCompanyFoldersByNumber(_tallyHost);
                    foreach (var company in companies)
                    {
                        var cmpNum = company.CompanyNumber?.Trim();
                        string? osHandlePath = !string.IsNullOrWhiteSpace(cmpNum) && osFolders.TryGetValue(CompanyDataPathPolicy.CompanyNumberKey(cmpNum), out var foundOsPath)
                            ? foundOsPath
                            : null;

                        var (reportExplicit, reportSvCur, reportSysCur) = await FetchCompanyCurrentPathAsync(company.Name, cmpNum);
                        var bestPath = CompanyDataPathPolicy.ResolveBestCompanyFolderPath(
                            osHandlePath,
                            reportExplicit,
                            reportSvCur,
                            reportSysCur,
                            cmpNum);

                        if (!string.IsNullOrWhiteSpace(bestPath))
                            company.DataPath = bestPath;

                        var pathSource = !string.IsNullOrWhiteSpace(osHandlePath)
                            ? "OS-verified"
                            : !string.IsNullOrWhiteSpace(reportExplicit) ? "CompanyDirectory/Destination"
                            : !string.IsNullOrWhiteSpace(reportSvCur) ? "SVCurrentPath"
                            : !string.IsNullOrWhiteSpace(reportSysCur) ? "SysCurrentPath"
                                : !string.IsNullOrWhiteSpace(company.DataPath)
                                    ? "CollectionFallback"
                                    : "unverified";

                        var pathDisplay = string.IsNullOrWhiteSpace(company.DataPath)
                            ? "<unverified>"
                            : CompanyDataPathPolicy.FormatPathForDisplay(company.DataPath);
                        Log($"   Company '{company.Name}' (ID: {company.Id}) → Path: {pathDisplay} [{pathSource}]");
                        SyncLogger.Log($"[CompanyPath] '{company.Name}' (#{cmpNum ?? "?"}) -> '{company.DataPath}' [{pathSource}]");
                    }
                }

                Log($"🔍 Returning {companies.Count} valid companies to SyncManager.");
                SyncLogger.Log($"[Companies] parsed {companies.Count} companies");

                // If collection query failed, try the old active company method as fallback
                if (companies.Count == 0)
                {
                    var active = await GetActiveCompanyAsync();
                    if (active != null) companies.Add(active);
                }

                return companies;
            }
            catch (Exception ex)
            {
                Log($"Company list error: {ex.Message}");
                SyncLogger.Log($"[Companies] error: {ex}");
                return new List<Company>();
            }
        }

        // GSTIN = 2 digit state code + PAN (5 letters, 4 digits, 1 letter) + entity + 'Z' + checksum
        private static readonly Regex GstinPattern = new(@"[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]", RegexOptions.Compiled);

        // Tally company master me sirf STATENAME aata hai, isliye naam se state code nikalna padta hai
        private static readonly Dictionary<string, string> GstStateCodes = new(StringComparer.OrdinalIgnoreCase)
        {
            ["Jammu and Kashmir"] = "01", ["Jammu & Kashmir"] = "01",
            ["Himachal Pradesh"] = "02", ["Punjab"] = "03", ["Chandigarh"] = "04",
            ["Uttarakhand"] = "05", ["Haryana"] = "06", ["Delhi"] = "07", ["Rajasthan"] = "08",
            ["Uttar Pradesh"] = "09", ["Bihar"] = "10", ["Sikkim"] = "11", ["Arunachal Pradesh"] = "12",
            ["Nagaland"] = "13", ["Manipur"] = "14", ["Mizoram"] = "15", ["Tripura"] = "16",
            ["Meghalaya"] = "17", ["Assam"] = "18", ["West Bengal"] = "19", ["Jharkhand"] = "20",
            ["Odisha"] = "21", ["Orissa"] = "21", ["Chhattisgarh"] = "22", ["Madhya Pradesh"] = "23",
            ["Gujarat"] = "24", ["Daman and Diu"] = "25", ["Daman & Diu"] = "25",
            ["Dadra and Nagar Haveli and Daman and Diu"] = "26", ["Dadra & Nagar Haveli and Daman & Diu"] = "26",
            ["Maharashtra"] = "27", ["Andhra Pradesh"] = "37", ["Karnataka"] = "29", ["Goa"] = "30",
            ["Lakshadweep"] = "31", ["Kerala"] = "32", ["Tamil Nadu"] = "33",
            ["Puducherry"] = "34", ["Pondicherry"] = "34",
            ["Andaman and Nicobar Islands"] = "35", ["Andaman & Nicobar Islands"] = "35",
            ["Telangana"] = "36", ["Ladakh"] = "38",
        };

        /// <summary>Kisi bhi value/XML me GSTIN format ka number dhundho (tag ka naam build ke hisaab se badalta hai).</summary>
        internal static string? ExtractGstin(string? value)
        {
            var match = GstinPattern.Match(value ?? string.Empty);
            return match.Success ? match.Value : null;
        }

        /// <summary>
        /// GSTIN banao: state code + PAN + entity(1) + 'Z' + checksum.
        /// Tally company collection GSTIN tag nahi deta, par INCOMETAXNUMBER (PAN) + STATENAME deta hai.
        /// Verified: AAUPM7741E + Rajasthan -> 08AAUPM7741E1Z9
        /// </summary>
        internal static string? GstinFromPanAndState(string? pan, string? stateName)
        {
            var p = (pan ?? string.Empty).Trim().ToUpperInvariant();
            if (!Regex.IsMatch(p, "^[A-Z]{5}[0-9]{4}[A-Z]$")) return null;
            if (string.IsNullOrWhiteSpace(stateName) || !GstStateCodes.TryGetValue(stateName.Trim(), out var code)) return null;
            // shortcut: entity code 1 maana; ek hi state me doosri registration ho to Settings me theek karo
            var prefix = $"{code}{p}1Z";
            return prefix + GstinChecksum(prefix);
        }

        // GSTIN ka 15th character = base-36 checksum (weights 1,2 alternating)
        private static char GstinChecksum(string prefix14)
        {
            const string alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
            var sum = 0;
            for (var i = 0; i < 14; i++)
            {
                var product = alphabet.IndexOf(prefix14[i]) * (i % 2 == 0 ? 1 : 2);
                sum += product / 36 + product % 36;
            }
            return alphabet[(36 - sum % 36) % 36];
        }

        private async Task<string?> FetchSellerAddressAsync(string company, string? gstin, string? state, string? pin)
        {
            // Isolate optional fields from the main discovery request for older Tally releases.
            foreach (var kind in new[] { "Company", "TaxUnit" })
            {
                if (kind == "TaxUnit" && string.IsNullOrWhiteSpace(gstin)) break;
                var fields = kind == "Company"
                    ? "NAME,ADDRESS,ADDRESS.LIST,MAILINGADDRESS,MAILINGADDRESS.LIST,BASICCOMPANYADDRESS"
                    : "NAME,GSTREGNUMBER,TAXREGISTRATION,ADDRESS,ADDRESS.LIST,MAILINGADDRESS";
                var request = $@"<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST>
<TYPE>Collection</TYPE><ID>SyncoraSellerAddress</ID></HEADER><BODY><DESC>
<STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVCURRENTCOMPANY>{EscapeXml(company)}</SVCURRENTCOMPANY></STATICVARIABLES>
<TDL><TDLMESSAGE><COLLECTION NAME=""SyncoraSellerAddress""><TYPE>{kind}</TYPE><FETCH>{fields}</FETCH>
</COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>";
                try
                {
                    var doc = await SendRequestAsync(request, company);
                    if (doc == null) continue;
                    if (kind == "TaxUnit") return InvoiceMasters.RegistrationAddress(doc,gstin!,state,pin);
                    var matches = doc.Descendants("COMPANY").Where(x=>string.Equals(
                        (x.Element("NAME")?.Value ?? x.Attribute("NAME")?.Value)?.Trim(),company.Trim(),StringComparison.OrdinalIgnoreCase)).ToList();
                    if (matches.Count==1 && InvoiceMasters.Address(matches[0],state,pin) is string result) return result;
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    SyncLogger.Log("Seller address lookup unavailable. Keeping the stored address.");
                }
            }
            return null;
        }

        /// <summary>
        /// TaxUnit collection se company ka asli GSTIN nikalo (verified working path).
        /// TallyHTD schema: TaxUnit -> GSTRegNumber / TAXREGISTRATION (for TAXTYPE=GST).
        /// </summary>
        public async Task<string?> FetchTaxUnitGstinAsync(string companyName)
        {
            var request = @"<ENVELOPE>
  <HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>TaxUnitCollection</ID></HEADER>
  <BODY><DESC>
    <STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVCURRENTCOMPANY>" + EscapeXml(companyName) + @"</SVCURRENTCOMPANY></STATICVARIABLES>
    <TDL><TDLMESSAGE>
      <COLLECTION NAME=""TaxUnitCollection"">
        <TYPE>TaxUnit</TYPE>
        <FETCH>NAME, TAXTYPE, USEDFOR, TAXREGISTRATION, GSTREGNUMBER, STATENAME</FETCH>
      </COLLECTION>
    </TDLMESSAGE></TDL>
  </DESC></BODY>
</ENVELOPE>";
            try
            {
                var doc = await SendRequestAsync(request, companyName);
                if (doc == null) return null;
                // TaxUnit jisme USEDFOR=GST aur TAXTYPE=GST ho, uska TAXREGISTRATION / GSTREGNUMBER le
                foreach (var tu in doc.Descendants("TAXUNIT"))
                {
                    var useFor = tu.Element("USEDFOR")?.Value ?? "";
                    var taxType = (tu.Attribute("TAXTYPE")?.Value ?? tu.Element("TAXTYPE")?.Value ?? "").Trim();
                    if ((useFor.Contains("GST", StringComparison.OrdinalIgnoreCase) || taxType.Contains("GST", StringComparison.OrdinalIgnoreCase))
                        && (taxType.Contains("GST", StringComparison.OrdinalIgnoreCase) || useFor.Contains("GST", StringComparison.OrdinalIgnoreCase)))
                    {
                        var gstin = (tu.Attribute("TAXREGISTRATION")?.Value ?? tu.Element("GSTREGNUMBER")?.Value ?? tu.Element("TAXREGISTRATION")?.Value ?? "").Trim();
                        if (!string.IsNullOrWhiteSpace(gstin) && Regex.IsMatch(gstin, @"\b[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b"))
                        {
                            Log($"✅ TaxUnit GSTIN mila ({companyName}): {gstin}");
                            return gstin;
                        }
                    }
                }
                Log($"⚠️ TaxUnit collection me GST TaxUnit nahi mila ({companyName})");
            }
            catch (Exception ex)
            {
                Log($"⚠️ TaxUnit fetch fail ({companyName}): {ex.Message}");
            }
            return null;
        }

        public async Task<Company?> GetActiveCompanyAsync()
        {
            // Simple request to get the active company name - using a more stable tag
            var request = @"<ENVELOPE><HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER><BODY><EXPORTDATA><REQUESTDESC><REPORTNAME>List of Accounts</REPORTNAME><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES></REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";

            try
            {
                var doc = await SendRequestAsync(request);
                if (doc == null) return null;

                // SVCURRENTCOMPANY is often in the header STATICVARIABLES
                string? name = doc.Descendants().FirstOrDefault(x => x.Name.LocalName.Equals("SVCURRENTCOMPANY", StringComparison.OrdinalIgnoreCase))?.Value;
                
                if (string.IsNullOrEmpty(name))
                {
                    // Look in Body for any COMPANY tag
                    name = doc.Descendants().FirstOrDefault(x => x.Name.LocalName.Equals("COMPANY", StringComparison.OrdinalIgnoreCase))?.Element("NAME")?.Value;
                }

                if (string.IsNullOrEmpty(name) || name.Contains("Report") || name.Contains("Error"))
                {
                    return null;
                }

                name = name.Trim();
                var sanitizedId = System.Text.RegularExpressions.Regex.Replace(name, @"[^a-zA-Z0-9]", "").ToUpperInvariant();
                
                return new Company { Id = sanitizedId, Name = name };
            }
            catch
            {
                return null;
            }
        }

        internal static DateTime? ParseTallyYyyyMmDd(string? raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return null;
            var trimmed = raw.Trim();
            if (DateTime.TryParseExact(
                    trimmed,
                    "yyyyMMdd",
                    System.Globalization.CultureInfo.InvariantCulture,
                    System.Globalization.DateTimeStyles.None,
                    out var exact))
            {
                return exact.Date;
            }
            return DateTime.TryParse(trimmed, out var parsed) ? parsed.Date : null;
        }

        private async Task<(string? ExplicitPath, string? SvCurrentPath, string? SysInfoCurrentPath)> FetchCompanyCurrentPathAsync(
            string companyName,
            string? companyNumber)
        {
            try
            {
                var escapedName = EscapeXml(companyName);
                var request = $@"
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>EXPORT</TALLYREQUEST>
    <TYPE>DATA</TYPE>
    <ID>CompanyPathProbe</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVCURRENTCOMPANY>{escapedName}</SVCURRENTCOMPANY>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <REPORT ISMODIFY=""No"" ISFIXED=""No"" ISINITIALIZE=""No"" ISOPTION=""No"" ISINTERNAL=""No"" NAME=""CompanyPathProbe"">
            <FORMS>CompanyPathProbeForm</FORMS>
          </REPORT>
          <FORM ISMODIFY=""No"" ISFIXED=""No"" ISINITIALIZE=""No"" ISOPTION=""No"" ISINTERNAL=""No"" NAME=""CompanyPathProbeForm"">
            <TOPPARTS>CompanyPathProbePart</TOPPARTS>
            <XMLTAG>COMPANYPATHPROBE</XMLTAG>
          </FORM>
          <PART ISMODIFY=""No"" ISFIXED=""No"" ISINITIALIZE=""No"" ISOPTION=""No"" ISINTERNAL=""No"" NAME=""CompanyPathProbePart"">
            <TOPLINES>CompanyPathProbeLine</TOPLINES>
            <SCROLLED>Vertical</SCROLLED>
          </PART>
          <LINE ISMODIFY=""No"" ISFIXED=""No"" ISINITIALIZE=""No"" ISOPTION=""No"" ISINTERNAL=""No"" NAME=""CompanyPathProbeLine"">
            <FIELDS>DATAPATH, SYSCURPATH, CMPDIR, CMPDEST, CMPNUM</FIELDS>
          </LINE>
          <FIELD ISMODIFY=""No"" ISFIXED=""No"" ISINITIALIZE=""No"" ISOPTION=""No"" ISINTERNAL=""No"" NAME=""DATAPATH"">
            <SET>##SVCurrentPath</SET>
            <XMLTAG>DATAPATH</XMLTAG>
          </FIELD>
          <FIELD ISMODIFY=""No"" ISFIXED=""No"" ISINITIALIZE=""No"" ISOPTION=""No"" ISINTERNAL=""No"" NAME=""SYSCURPATH"">
            <SET>$$SysInfo:CurrentPath</SET>
            <XMLTAG>SYSCURPATH</XMLTAG>
          </FIELD>
          <FIELD ISMODIFY=""No"" ISFIXED=""No"" ISINITIALIZE=""No"" ISOPTION=""No"" ISINTERNAL=""No"" NAME=""CMPDIR"">
            <SET>$Directory:Company:""{escapedName}""</SET>
            <XMLTAG>CMPDIR</XMLTAG>
          </FIELD>
          <FIELD ISMODIFY=""No"" ISFIXED=""No"" ISINITIALIZE=""No"" ISOPTION=""No"" ISINTERNAL=""No"" NAME=""CMPDEST"">
            <SET>$Destination:Company:""{escapedName}""</SET>
            <XMLTAG>CMPDEST</XMLTAG>
          </FIELD>
          <FIELD ISMODIFY=""No"" ISFIXED=""No"" ISINITIALIZE=""No"" ISOPTION=""No"" ISINTERNAL=""No"" NAME=""CMPNUM"">
            <SET>$CompanyNumber:Company:""{escapedName}""</SET>
            <XMLTAG>CMPNUM</XMLTAG>
          </FIELD>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

                var doc = await SendRequestAsync(request, companyName, 8);
                if (doc == null) return (null, null, null);

                var explicitPath = new[] { "CMPDIR", "CMPDEST" }
                    .Select(t => doc.Descendants().FirstOrDefault(e => e.Name.LocalName.Equals(t, StringComparison.OrdinalIgnoreCase))?.Value?.Trim())
                    .FirstOrDefault(v => !string.IsNullOrWhiteSpace(v));
                var svCurPath = doc.Descendants().FirstOrDefault(e => e.Name.LocalName.Equals("DATAPATH", StringComparison.OrdinalIgnoreCase))?.Value?.Trim();
                var sysCurPath = doc.Descendants().FirstOrDefault(e => e.Name.LocalName.Equals("SYSCURPATH", StringComparison.OrdinalIgnoreCase))?.Value?.Trim();

                return (explicitPath, svCurPath, sysCurPath);
            }
            catch
            {
                return (null, null, null);
            }
        }

        /// <summary>
        /// Get total record counts for all types
        /// </summary>
        public async Task<Dictionary<string, int>> GetRecordCountsAsync(string? companyName = null)
        {
            var counts = new Dictionary<string, int>
            {
                { "Ledgers", 0 },
                { "Sales", 0 },
                { "Purchases", 0 },
                { "StockItems", 0 }
            };

            try {
                // Fetch Statistics report - fastest way to get counts in Tally
                var request = @"<ENVELOPE><HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER><BODY><EXPORTDATA><REQUESTDESC><REPORTNAME>Statistics</REPORTNAME><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES></REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";
                var doc = await SendRequestAsync(request, companyName);
                
                if (doc != null)
                {
                    foreach (var row in doc.Descendants("STATROW"))
                    {
                        string? type = GetElementValue(row, "STATROWNAME");
                        int count = (int)ParseDecimal(GetElementValue(row, "STATROWCOUNT"));

                        if (type == null) continue;

                        if (type.Contains("Ledgers")) counts["Ledgers"] = count;
                        else if (type.Contains("Stock Items")) counts["StockItems"] = count;
                        else if (type.Contains("Vouchers") || type.Contains("Accounting Vouchers")) counts["Vouchers"] = count;
                        else if (type.Contains("Sales")) counts["Sales"] = count;
                        else if (type.Contains("Purchase")) counts["Purchases"] = count;
                    }
                }
            } catch (Exception ex) {
                Console.WriteLine($"Error fetching counts via Statistics: {ex.Message}");
                // Light fallback for essential counts
                try {
                    counts["Ledgers"] = await GetCountAsync("Ledger", companyName);
                    counts["StockItems"] = await GetCountAsync("Stock Item", companyName);
                } catch {}
            }

            return counts;
        }

        private async Task<int> GetCountAsync(string tallyType, string? companyName = null)
        {
            var request = $@"<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>CountColl</ID></HEADER><BODY><DESC><TDL><TDLMESSAGE><COLLECTION NAME=""CountColl""><TYPE>{tallyType}</TYPE></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>";
            var doc = await SendRequestAsync(request, companyName);
            var tag = tallyType.Replace(" ", "").ToUpper();
            return doc?.Descendants(tag).Count() ?? 0;
        }

        private const int TALLY_PAGE_SIZE = 100;

        /// <summary>
        /// Get all ledgers from Tally (paginated, 100 per page)
        /// </summary>
        internal async Task<VoucherInvoiceBankDetails?> GetInvoiceBankDetailsAsync(string companyName)
        {
            var request = $@"
<ENVELOPE>
  <HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>Syncora Invoice Banks</ID></HEADER>
  <BODY><DESC>
    <STATICVARIABLES><SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES>
    <TDL><TDLMESSAGE><COLLECTION NAME=""Syncora Invoice Banks"">
      <TYPE>Ledger</TYPE><CHILDOF>$$GroupBank</CHILDOF><BELONGSTO>Yes</BELONGSTO>
      <FETCH>NAME, PARENT, BANKNAME, BANKACNO, BANKACCOUNTNUMBER, ACCOUNTNUMBER, IFSCODE, IFSC, BANKBRANCH, BANKBRANCHNAME, BRANCHNAME, BANKDETAILS.LIST</FETCH>
    </COLLECTION></TDLMESSAGE></TDL>
  </DESC></BODY>
</ENVELOPE>";
            var response = await SendRequestAsync(request, companyName, 20);
            return VoucherInvoiceXml.ReadCompanyBank(response);
        }

        public async Task<List<Ledger>> GetLedgersAsync(string? companyName = null)
        {
            return await FetchPagedLedgersAsync(companyName);
        }

        public async Task<string?> GetPartyPhoneAsync(string companyName, string partyName)
        {
            // An object export asks Tally for this company's named ledger only.
            string request = $@"<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST>
                <TYPE>Object</TYPE><SUBTYPE>Ledger</SUBTYPE><ID TYPE=""Name"">{EscapeXml(partyName)}</ID></HEADER>
                <BODY><DESC><STATICVARIABLES><SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES><FETCHLIST>
                <FETCH>NAME</FETCH><FETCH>LEDGERMOBILE</FETCH><FETCH>LEDGERPHONE</FETCH><FETCH>LEDGERCONTACT</FETCH>
                </FETCHLIST></DESC></BODY></ENVELOPE>";
            var doc = await SendRequestAsync(request, companyName, 10);
            if (doc == null || doc.Descendants("LINEERROR").Any()) return null;
            var ledgers = doc.Descendants("LEDGER").Where(e => string.Equals(
                ((string?)e.Attribute("NAME") ?? (string?)e.Element("NAME"))?.Trim(),
                partyName.Trim(), StringComparison.OrdinalIgnoreCase)).Take(2).ToList();
            return ledgers.Count == 1
                ? WhatsAppMessageFormatter.ExtractPrimaryPhone(LedgerMasterXml.ContactPhone(ledgers[0]))
                : null;
        }

        /// <summary>
        /// Fetch ledgers with Tally pagination (100 per page) to prevent Tally crash (c0000005)
        /// </summary>
        private async Task<List<Ledger>> FetchPagedLedgersAsync(string? companyName)
        {
            var allLedgers = new List<Ledger>();
            int page = 0;
            int totalFetched;
            
            do
            {
                int fromCount = page * TALLY_PAGE_SIZE;
                int toCount = fromCount + TALLY_PAGE_SIZE - 1;
                
                var request = $@"
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>LedgerCollection</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME=""LedgerCollection"" ISMODIFY=""No"">
            <TYPE>Ledger</TYPE>
            <FETCH>{LedgerMasterXml.LedgerFetch}</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

                SyncLogger.Log($"Page {page + 1} -- Ledgers {fromCount} to {toCount}");
                
                var doc = await SendRequestAsync(request, companyName);
                if (doc == null) throw new InvalidOperationException("Tally ledger export failed; no masters were uploaded.");

                var pageLedgers = new List<Ledger>();
                foreach (var ledgerElement in LedgerMasterXml.Objects(doc))
                {
                    try
                    {
                        pageLedgers.Add(LedgerMasterXml.ParseLedger(ledgerElement));
                    }
                    catch (Exception ex)
                    {
                        throw new InvalidOperationException($"Invalid ledger in page {page + 1}; master sync stopped.", ex);
                    }
                }

                totalFetched = 0; // single full fetch - Tally IsBetween paging returns wrong rows
                allLedgers.AddRange(pageLedgers);
                page++;
                
                SyncLogger.Log($"Page {page}: {totalFetched} ledgers (total: {allLedgers.Count})");
                
                if (totalFetched >= TALLY_PAGE_SIZE)
                {
                    await Task.Delay(500);
                }
                
            } while (totalFetched >= TALLY_PAGE_SIZE);
            
            SyncLogger.Log($"Total ledgers fetched: {allLedgers.Count}");
            return allLedgers;
        }

        /// <summary>
        /// Get ledgers modified after a specific ALTERID (paginated, 100 per page)
        /// </summary>
        public async Task<List<Ledger>> GetModifiedLedgersAsync(string companyName, long afterAlterId)
        {
            var allLedgers = new List<Ledger>();
            int page = 0;
            int totalFetched;

            do
            {
                int fromCount = page * TALLY_PAGE_SIZE;
                int toCount = fromCount + TALLY_PAGE_SIZE - 1;

                SyncLogger.Log($"Modified ledgers page {page + 1} (ALTERID > {afterAlterId}, {fromCount}-{toCount})");

                var request = $@"
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>ModifiedLedgers</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME=""ModifiedLedgers"">
            <TYPE>Ledger</TYPE>
            <FETCH>{LedgerMasterXml.LedgerFetch}</FETCH>
            <FILTER>ModifiedAfter</FILTER>
          </COLLECTION>
          <SYSTEM TYPE=""Formulae"" NAME=""ModifiedAfter"">$$NumValue:$ALTERID > {afterAlterId}</SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

                var doc = await SendRequestAsync(request, companyName, 300);
                if (doc == null) throw new InvalidOperationException("Tally ledger export failed; no masters were uploaded.");

                var pageLedgers = new List<Ledger>();
                foreach (var ledgerElement in LedgerMasterXml.Objects(doc))
                {
                    try
                    {
                        pageLedgers.Add(LedgerMasterXml.ParseLedger(ledgerElement));
                    }
                    catch (Exception ex)
                    {
                        throw new InvalidOperationException($"Invalid modified ledger in page {page + 1}; master sync stopped.", ex);
                    }
                }

                totalFetched = 0; // single full fetch - Tally IsBetween paging returns wrong rows
                allLedgers.AddRange(pageLedgers);
                page++;

                SyncLogger.Log($"Page {page}: {totalFetched} modified ledgers (total: {allLedgers.Count})");

                if (totalFetched >= TALLY_PAGE_SIZE)
                {
                    await Task.Delay(500);
                }
            } while (totalFetched >= TALLY_PAGE_SIZE);

            SyncLogger.Log($"Total modified ledgers fetched: {allLedgers.Count}");
            return allLedgers;
        }

        /// <summary>
        /// Get vouchers modified after a specific ALTERID
        /// This catches ANY modification        /// <summary>
        /// Get vouchers modified after a specific ALTERID
        /// This catches ANY modification - even to 6-month old entries!
        /// NOTE: Collections do not fully support EXPLODEGSTDETAILS. HSN codes may be missing in raw XML.
        /// We rely on the stockItemHsnCache fallback in ParseVouchersFromXml to populate them.
        /// </summary>
        public async Task<List<Voucher>> GetModifiedVouchersAsync(string companyName, long afterAlterId, Dictionary<string, string>? stockItemHsnCache = null)
        {
            SyncLogger.Log($"🔍 Fetching vouchers with ALTERID > {afterAlterId}");
            
            // TDL query to get vouchers modified after specific ALTERID
            var request = $@"
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>ModifiedVouchers</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
        <SVEXPLODEALL>Yes</SVEXPLODEALL>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME=""ModifiedVouchers"">
            <TYPE>Voucher</TYPE>
            <FETCH>MASTERID, ALTERID, GUID, VOUCHERTYPENAME, VOUCHERNUMBER, DATE, PARTYLEDGERNAME, AMOUNT, NARRATION, ALLLEDGERENTRIES.LIST, ALLINVENTORYENTRIES.LIST, INVENTORYENTRIESIN.LIST, INVENTORYENTRIESOUT.LIST, {VoucherInvoiceXml.PartyFetch}</FETCH>
            <FILTER>ModifiedAfter</FILTER>
          </COLLECTION>
          <SYSTEM TYPE=""Formulae"" NAME=""ModifiedAfter"">$$NumValue:$ALTERID > {afterAlterId}</SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

            var doc = await SendRequestAsync(request, companyName, 300); // 5 min timeout for large data
            
            if (doc == null)
            {
                SyncLogger.Log("⚠️ No response from Tally for modified vouchers");
                return new List<Voucher>();
            }

            var vouchers = ParseVouchersFromXml(doc, companyName, DateTime.Today, stockItemHsnCache);
            SyncLogger.Log($"✅ Found {vouchers.Count} modified vouchers (ALTERID > {afterAlterId})");
            
            return vouchers;
        }

        public async Task<List<Voucher>> GetVouchersAsync(DateTime? fromDate = null, DateTime? toDate = null, string? companyName = null, Dictionary<string, string>? stockItemHsnCache = null)
        {
            return await GetVouchersInternalAsync(fromDate, toDate, companyName, null, stockItemHsnCache);
        }

        /// <summary>
        /// Performance-optimized: Fetch vouchers in monthly chunks for large datasets
        /// Prevents memory issues and Tally timeouts when dealing with 1 Lakh+ records
        /// </summary>
        public async Task<List<Voucher>> GetVouchersChunkedAsync(
            DateTime fromDate, 
            DateTime toDate, 
            string? companyName, 
            Action<string>? progressCallback = null,
            Dictionary<string, string>? stockItemHsnCache = null)
        {
            var allVouchers = new List<Voucher>();
            var current = new DateTime(fromDate.Year, fromDate.Month, 1);
            var endMonth = new DateTime(toDate.Year, toDate.Month, 1);
            
            int monthCount = 0;
            int totalMonths = ((toDate.Year - fromDate.Year) * 12) + toDate.Month - fromDate.Month + 1;
            
            while (current <= endMonth)
            {
                monthCount++;
                var monthStart = current;
                var monthEnd = current.AddMonths(1).AddDays(-1);
                if (monthEnd > toDate) monthEnd = toDate;
                
                progressCallback?.Invoke($"Fetching {current:MMM yyyy} ({monthCount}/{totalMonths})...");
                SyncLogger.Log($"📅 Chunked fetch: {monthStart:dd-MMM-yy} to {monthEnd:dd-MMM-yy}");
                
                try
                {
                    var monthVouchers = await GetVouchersInternalAsync(monthStart, monthEnd, companyName, null, stockItemHsnCache);
                    allVouchers.AddRange(monthVouchers);
                    
                    progressCallback?.Invoke($"✓ {current:MMM yyyy}: {monthVouchers.Count} vouchers");
                    
                    // Small delay to prevent Tally overload
                    await Task.Delay(100);
                }
                catch (Exception ex)
                {
                    SyncLogger.Log($"⚠️ Error fetching {current:MMM yyyy}: {ex.Message}");
                    // Continue with next month even if one fails
                }
                
                current = current.AddMonths(1);
            }
            
            progressCallback?.Invoke($"✅ Total: {allVouchers.Count} vouchers fetched");
            return allVouchers;
        }

        private async Task<List<Voucher>> GetVouchersInternalAsync(DateTime? fromDate, DateTime? toDate, string? companyName, string? voucherTypeFilter, Dictionary<string, string>? stockItemHsnCache = null)
        {
            DateTime effectiveFrom = fromDate ?? new DateTime(2024, 4, 1);
            DateTime effectiveTo = toDate ?? effectiveFrom;

            string fromDateStr = effectiveFrom.ToString("yyyyMMdd");
            string toDateStr = effectiveTo.ToString("yyyyMMdd");
            string typeLog = voucherTypeFilter ?? "All";

            SyncLogger.Log($"Extracting Vouchers ({typeLog}): {effectiveFrom:dd-MMM-yy} to {effectiveTo:dd-MMM-yy}");

            string filterXml = string.IsNullOrEmpty(voucherTypeFilter) ? "" : $"<VOUCHERTYPENAME>{EscapeXml(voucherTypeFilter)}</VOUCHERTYPENAME>";

            var request = $@"
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Export Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <EXPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Voucher Register</REPORTNAME>
        <STATICVARIABLES>
          <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
          <SVFROMDATE>{fromDateStr}</SVFROMDATE>
          <SVTODATE>{toDateStr}</SVTODATE>
          <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
          <ISITEMWISE>No</ISITEMWISE>
          <SVEXPLODEALL>Yes</SVEXPLODEALL>
          <SVEXPORTINVENTORY>Yes</SVEXPORTINVENTORY>
          {filterXml}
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

            // Short timeout for specific types, longer for global
            int timeout = string.IsNullOrEmpty(voucherTypeFilter) ? 180 : 60;
            var doc = await SendRequestAsync(request, companyName, timeout);
            
            if (doc == null) return new List<Voucher>();

            return ParseVouchersFromXml(doc, companyName, effectiveFrom, stockItemHsnCache);
        }

        /// <summary>
        /// The transport replaces the 1900 full-history marker with the company's
        /// actual books start; Tally may otherwise retain its UI period. Keep this
        /// supplementary filter lower-bounded so future-dated vouchers remain visible.
        /// </summary>
        private static string FullHistoryDateFilter()
        {
            return "$DATE &gt;= $$Date:\"19000101\"";
        }

        /// <summary>
        /// Light index request: ALTERIDs of all vouchers (a few bytes each).
        /// Used to cut the company into 100-voucher windows so no Tally request is heavy.
        /// </summary>
        public async Task<List<long>> GetVoucherAlterIdsAsync(string companyName)
        {
            var request = $@"
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>VoucherIndex</ID>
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
          <COLLECTION NAME=""VoucherIndex"" ISMODIFY=""No"">
            <TYPE>Voucher</TYPE>
            <FETCH>ALTERID</FETCH>
            <FILTER>AllVouchers</FILTER>
          </COLLECTION>
          <SYSTEM TYPE=""Formulae"" NAME=""AllVouchers"">$$NumValue:$ALTERID &gt; 0 AND {FullHistoryDateFilter()}</SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

            SyncLogger.Log($"Fetching voucher ALTERID index for {companyName}");

            var doc = await SendRequestAsync(request, companyName, 90);
            if (doc == null) return new List<long>();

            var ids = doc.Descendants()
                .Where(e => e.Name.LocalName == "VOUCHER")
                .Select(v => v.Elements().FirstOrDefault(c => c.Name.LocalName == "ALTERID")?.Value)
                .Where(v => !string.IsNullOrWhiteSpace(v))
                .Select(v => long.TryParse(v!.Trim(), out var n) ? n : 0)
                .Where(n => n > 0)
                .Distinct()
                .OrderBy(n => n)
                .ToList();

            SyncLogger.Log($"Voucher index: {ids.Count} vouchers");
            return ids;
        }

        /// <summary>
        /// Fetches voucher ALTERIDs in bounded windows so no single Tally request is heavy.
        /// Dynamic traversal: continues until an empty window is returned AFTER data has been found,
        /// which indicates ALTERID space is exhausted. Skips empty windows at the start
        /// (ALTERIDs can start at a high number like 79412).
        /// </summary>
        public async Task<(List<long> AlterIds, IndexCompleteness Completeness)> GetVoucherAlterIdsWindowedAsync(
            string companyName, int windowSize = 1000, int maxWindows = 2000)
        {
            var allIds = new List<long>();
            long from = 1;
            int emptyRuns = 0;
            bool foundData = false;

            for (int w = 0; w < maxWindows; w++)
            {
                long to = from + windowSize - 1;

                var request = $@"
<ENVELOPE>
  <HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>AlterIdWindow</ID></HEADER>
  <BODY><DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVFROMDATE>19000101</SVFROMDATE>
        <SVTODATE>{DateTime.Today:yyyyMMdd}</SVTODATE>
        <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
      </STATICVARIABLES>
      <TDL><TDLMESSAGE>
        <COLLECTION NAME=""AlterIdWindow"" ISMODIFY=""No"">
          <TYPE>Voucher</TYPE>
          <FETCH>ALTERID</FETCH>
          <FILTER>AlterWindow</FILTER>
        </COLLECTION>
        <SYSTEM TYPE=""Formulae"" NAME=""AlterWindow"">$$NumValue:$ALTERID &gt;= {from} AND $$NumValue:$ALTERID &lt;= {to} AND $DATE &gt;= $$Date:""19000101""</SYSTEM>
      </TDLMESSAGE></TDL>
  </DESC></BODY>
</ENVELOPE>";

                var doc = await SendRequestAsync(request, companyName, 60);
                if (doc == null)
                {
                    emptyRuns++;
                    from = to + 1;
                    continue;
                }

                var ids = doc.Descendants()
                    .Where(e => e.Name.LocalName == "VOUCHER")
                    .Select(v => v.Elements().FirstOrDefault(c => c.Name.LocalName == "ALTERID")?.Value)
                    .Where(v => !string.IsNullOrWhiteSpace(v))
                    .Select(v => long.TryParse(v!.Trim(), out var n) ? n : 0)
                    .Where(n => n > 0)
                    .Distinct()
                    .ToList();

                if (ids.Count == 0)
                {
                    if (foundData)
                    {
                        // Tally returned empty window after we found data - we've reached the end
                        break;
                    }
                    emptyRuns++;
                    from = to + 1;
                    continue;
                }

                emptyRuns = 0;
                foundData = true;
                allIds.AddRange(ids);

                from = to + 1;
            }

            var completeness = foundData ? IndexCompleteness.Complete : IndexCompleteness.Incomplete;
            SyncLogger.Log($"Windowed ALTERID index: {allIds.Count} vouchers across {(from - 1) / windowSize} window(s) (empty windows: {emptyRuns}, completeness: {completeness})");

            return (allIds.Distinct().OrderBy(n => n).ToList(), completeness);
        }

        /// <summary>
        /// Fetch vouchers in one ALTERID window (used with 100-wide windows).
        /// </summary>
        public async Task<List<Voucher>> GetVouchersByAlterRangeAsync(string companyName, long fromAlterId, long toAlterId, Dictionary<string, string>? stockItemHsnCache = null)
        {
            var request = $@"
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>VoucherCollection</ID>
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
          <COLLECTION NAME=""VoucherCollection"" ISMODIFY=""No"">
            <TYPE>Voucher</TYPE>
            <FETCH>MASTERID, ALTERID, GUID, VOUCHERTYPENAME, VOUCHERNUMBER, DATE, PARTYLEDGERNAME, AMOUNT, NARRATION, ALLLEDGERENTRIES.LIST, ALLINVENTORYENTRIES.LIST, INVENTORYENTRIESIN.LIST, INVENTORYENTRIESOUT.LIST, {VoucherInvoiceXml.PartyFetch}</FETCH>
            <FILTER>AlterRange</FILTER>
          </COLLECTION>
          <SYSTEM TYPE=""Formulae"" NAME=""AlterRange"">$$NumValue:$ALTERID &gt;= {fromAlterId} AND $$NumValue:$ALTERID &lt;= {toAlterId} AND {FullHistoryDateFilter()}</SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

            SyncLogger.Log($"Voucher batch ALTERID {fromAlterId}-{toAlterId}");

            var doc = await SendRequestAsync(request, companyName, 120);
            if (doc == null) return new List<Voucher>();

            return ParseVouchersFromXml(doc, companyName, DateTime.Today, stockItemHsnCache);
        }

        /// <summary>
        /// Light voucher index fetch: GUID + ALTERID + VoucherType + VoucherNumber per voucher.
        /// Feeds the deleted-voucher purge (P1) and the missing-voucher repair (P3).
        /// </summary>
        public async Task<List<VoucherIndexEntry>> GetVoucherIndexFullAsync(string companyName)
        {
            var request = $@"
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>VoucherIndexFull</ID>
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
          <COLLECTION NAME=""VoucherIndexFull"" ISMODIFY=""No"">
            <TYPE>Voucher</TYPE>
            <FETCH>ALTERID, GUID, VOUCHERTYPENAME, VOUCHERNUMBER, DATE</FETCH>
            <FILTER>AllVouchers</FILTER>
          </COLLECTION>
          <SYSTEM TYPE=""Formulae"" NAME=""AllVouchers"">$$NumValue:$ALTERID &gt; 0 AND {FullHistoryDateFilter()}</SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

            SyncLogger.Log($"Fetching full voucher index for {companyName} (company books start, including future-dated vouchers)");

            var doc = await SendRequestAsync(request, companyName, 90);
            var result = new List<VoucherIndexEntry>();
            if (doc == null) return result;

            var seen = new HashSet<string>();
            foreach (var v in doc.Descendants().Where(e => e.Name.LocalName == "VOUCHER"))
            {
                string guid = (GetElementValue(v, "GUID") ?? string.Empty).Trim();
                string vt = (GetElementValue(v, "VOUCHERTYPENAME") ?? string.Empty).Trim();
                string vn = (GetElementValue(v, "VOUCHERNUMBER") ?? string.Empty).Trim();
                if (string.IsNullOrWhiteSpace(guid) || string.IsNullOrWhiteSpace(vt)) continue;
                if (!seen.Add($"{guid}|{vt}|{vn}")) continue;
                var rawDate = (GetElementValue(v, "DATE") ?? string.Empty).Trim();
                DateTime? date = DateTime.TryParseExact(rawDate, "yyyyMMdd", null,
                    System.Globalization.DateTimeStyles.None, out var d) ? d : null;
                result.Add(new VoucherIndexEntry
                {
                    Guid = guid,
                    VoucherType = vt,
                    VoucherNumber = vn,
                    AlterId = GetElementValue(v, "ALTERID"),
                    Date = date
                });
            }

            SyncLogger.Log($"Full voucher index: {result.Count} entries" +
                (result.Any(x => x.Date.HasValue)
                    ? $" ({result.Min(x => x.Date):yyyy-MM-dd}..{result.Max(x => x.Date):yyyy-MM-dd})"
                    : " (no dates returned)"));
            return result;
        }

        /// <summary>
        /// LK parity (outstanding): one light export of all party ledgers with a non-zero
        /// closing balance. Dr = receivable (they owe us), Cr/negative = payable (we owe them).
        /// </summary>
        public async Task<List<(string LedgerName, decimal Amount, bool Receivable)>> GetOutstandingSummariesAsync(string companyName)
        {
            var request = $@"
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>PartyOutstanding</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME=""PartyOutstanding"" ISMODIFY=""No"">
            <TYPE>Ledger</TYPE>
            <FETCH>NAME, CLOSINGBALANCE, PARENT</FETCH>
            <FILTER>PtyLedgers</FILTER>
          </COLLECTION>
          <SYSTEM TYPE=""Formulae"" NAME=""PtyLedgers"">$Parent = ""Sundry Debtors"" or $Parent = ""Sundry Creditors""</SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

            SyncLogger.Log($"Fetching outstanding parties for {companyName}");

            var doc = await SendRequestAsync(request, companyName, 60);
            var result = new List<(string LedgerName, decimal Amount, bool Receivable)>();
            if (doc == null) return result;

            foreach (var l in doc.Descendants().Where(e => e.Name.LocalName == "LEDGER"))
            {
                string name = (GetElementValue(l, "NAME") ?? string.Empty).Trim();
                string raw = (GetElementValue(l, "CLOSINGBALANCE") ?? string.Empty).Trim();
                if (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(raw)) continue;

                // Party group is the business truth for direction (verified live: Tally keeps
                // no usable ISPARTYLEDGER flag; groups are Sundry Debtors / Sundry Creditors).
                string parent = (GetElementValue(l, "PARENT") ?? string.Empty).Trim();
                if (!string.Equals(parent, "Sundry Debtors", StringComparison.OrdinalIgnoreCase)
                    && !string.Equals(parent, "Sundry Creditors", StringComparison.OrdinalIgnoreCase)) continue;

                string num = new string(raw.Where(c => char.IsDigit(c) || c == '.' || c == '-').ToArray());
                if (num.Length == 0 || !decimal.TryParse(num, out var amount) || amount == 0) continue;
                bool payable = string.Equals(parent, "Sundry Creditors", StringComparison.OrdinalIgnoreCase);
                result.Add((name, Math.Abs(amount), !payable));
            }

            SyncLogger.Log($"Outstanding parties: {result.Count}");
            return result;
        }

        /// <summary>
        /// Fetch full vouchers by one VoucherType + a list of voucher numbers (P3 repair path).
        /// </summary>
        public async Task<List<Voucher>> GetVouchersByTypeAndNumbersAsync(string companyName, string voucherType, List<string> voucherNumbers, Dictionary<string, string>? stockItemHsnCache = null)
        {
            var vns = voucherNumbers
                .Where(n => !string.IsNullOrWhiteSpace(n))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .Select(n => n.Trim().Replace("\"", ""))
                .ToList();
            if (vns.Count == 0) return new List<Voucher>();

            var vtSafe = voucherType.Replace("\"", "");
            var vnFilter = string.Join(" OR ", vns.Select(n => $"$VoucherNumber = \"{EscapeXml(n)}\""));
            var request = $@"
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>VoucherRepair</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>
        <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME=""VoucherRepair"" ISMODIFY=""No"">
            <TYPE>Voucher</TYPE>
            <FETCH>MASTERID, ALTERID, GUID, VOUCHERTYPENAME, VOUCHERNUMBER, DATE, PARTYLEDGERNAME, PLACEOFSUPPLY, PARTYGSTIN, AMOUNT, NARRATION, ALLLEDGERENTRIES.LIST, ALLINVENTORYENTRIES.LIST, INVENTORYENTRIESIN.LIST, INVENTORYENTRIESOUT.LIST, {VoucherInvoiceXml.PartyFetch}</FETCH>
            <FILTER>VtVnFilter</FILTER>
          </COLLECTION>
          <SYSTEM TYPE=""Formulae"" NAME=""VtVnFilter"">$VoucherTypeName = ""{EscapeXml(vtSafe)}"" AND ({vnFilter}) AND {FullHistoryDateFilter()}</SYSTEM>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

            SyncLogger.Log($"Repair fetch [{vtSafe}]: {vns.Count} voucher numbers");

            var doc = await SendRequestAsync(request, companyName, 60);
            if (doc == null) return new List<Voucher>();

            var vouchers = ParseVouchersFromXml(doc, companyName, DateTime.Today, stockItemHsnCache);
            SyncLogger.Log($"Repair fetch [{vtSafe}]: {vouchers.Count} vouchers parsed");
            return vouchers;
        }

        private List<Voucher> ParseVouchersFromXml(XDocument doc, string? companyName, DateTime defaultDate, Dictionary<string, string>? stockItemHsnCache = null)
        {
            var vouchers = new List<Voucher>();
            var companyId = CleanCompanyId(companyName);

            // Tally Prime can return either VOUCHER or DSPVCH in register reports
            var voucherNodes = doc.Descendants().Where(e => 
                e.Name.LocalName == "VOUCHER" || e.Name.LocalName == "DSPVCH").ToList();
            
            SyncLogger.Log($"Found {voucherNodes.Count} raw nodes in Tally response.");

            foreach (var vNode in voucherNodes)
            {
                string vNum = "0";
                try
                {
                    string vType = GetElementValue(vNode, "VOUCHERTYPENAME") ?? GetElementValue(vNode, "VCHTYPE") ?? GetElementValue(vNode, "DSPVCHTYPE") ?? "Unknown";
                    vNum = GetElementValue(vNode, "VOUCHERNUMBER") ?? GetElementValue(vNode, "VCHNO") ?? GetElementValue(vNode, "DSPVCHNUMBER") ?? "0";
                    string? rawDate = GetElementValue(vNode, "DATE");
                    string? rawDspDate = GetElementValue(vNode, "DSPVCHDATE");
                    string? rawEffectiveDate = GetElementValue(vNode, "EFFECTIVEDATE");
                    DateTime? parsedVDate = TallyDateParser.ResolveVoucherDate(rawDate, rawDspDate, rawEffectiveDate);
                    if (!parsedVDate.HasValue)
                    {
                        string? rawMasterId = GetElementValue(vNode, "MASTERID")?.Trim() ?? GetElementValue(vNode, "GUID")?.Trim();
                        string rawDateSample = rawDate ?? rawDspDate ?? rawEffectiveDate ?? "<missing>";
                        SyncLogger.Log($"⚠️ Skipping voucher with missing/unparseable date: Type='{vType}', No='{vNum}', MasterId='{rawMasterId ?? "?"}', RawDate='{rawDateSample.Trim()}'");
                        continue;
                    }
                    DateTime vDate = parsedVDate.Value;

                    // Parse Ledger Entries (Face of Voucher only, exclude Item Allocations)
                    var ledgerEntries = new List<VoucherLedgerEntry>();
                    var ledgerNodes = vNode.Descendants()
                        .Where(e => (e.Name.LocalName.Contains("LEDGERENTRIES", StringComparison.OrdinalIgnoreCase) ||
                                     e.Name.LocalName.Contains("DSPVCHLEDGER", StringComparison.OrdinalIgnoreCase)) &&
                                    !e.Ancestors().Any(a => a.Name.LocalName.Contains("INVENTORYENTRIES", StringComparison.OrdinalIgnoreCase) || 
                                                            a.Name.LocalName.Contains("ORDERLIST", StringComparison.OrdinalIgnoreCase)))
                        .ToList();

                    foreach (var lNode in ledgerNodes)
                    {
                        string lName = GetElementValue(lNode, "LEDGERNAME") ?? GetElementValue(lNode, "DSPVCHLEDGERNAME") ?? "";
                        if (string.IsNullOrEmpty(lName)) continue;

                        decimal amount = ParseDecimal(GetElementValue(lNode, "AMOUNT") ?? GetElementValue(lNode, "DSPVCHLEDGERAMOUNT"));
                        
                        var entry = new VoucherLedgerEntry
                        {
                            LedgerName = lName,
                            Amount = Math.Abs(amount),
                            IsDebit = amount < 0
                        };

                        VoucherInvoiceXml.ReadLedgerEntryAllocations(lNode, entry);

                        // Tally repeats the same ledger line; keep one copy so every consumer
                        // (cloud upload, voucher PDF) sees it once.
                        if (ledgerEntries.Any(e => e.LedgerName == entry.LedgerName &&
                                                   e.Amount == entry.Amount && e.IsDebit == entry.IsDebit))
                            continue;

                        ledgerEntries.Add(entry);
                    }

                    // Parse Inventory Entries
                    var inventoryEntries = new List<VoucherInventoryEntry>();
                    var invoiceDetails = new VoucherInvoiceDetails();
                    
                    // FIX: Be more precise when selecting inventory nodes
                    var invNodes = vNode.Descendants()
                        .Where(e => 
                            e.Name.LocalName.Equals("ALLINVENTORYENTRIES.LIST", StringComparison.OrdinalIgnoreCase) ||
                            e.Name.LocalName.Equals("INVENTORYENTRIES.LIST", StringComparison.OrdinalIgnoreCase) ||
                            e.Name.LocalName.Equals("INVENTORYENTRIESIN.LIST", StringComparison.OrdinalIgnoreCase) ||
                            e.Name.LocalName.Equals("INVENTORYENTRIESOUT.LIST", StringComparison.OrdinalIgnoreCase) ||
                            (e.Name.LocalName.Contains("DSPVCH") && e.Elements().Any(c => 
                                c.Name.LocalName.Equals("STOCKITEMNAME", StringComparison.OrdinalIgnoreCase) ||
                                c.Name.LocalName.Equals("DSPVCHITEMNAME", StringComparison.OrdinalIgnoreCase)))
                        ).ToList();

                    foreach (var iNode in invNodes)
                    {
                        // Optimization: Cache descendants once for this inventory node
                        var iDescendants = iNode.Descendants().ToList();

                        // Get stock item name - must be present
                        string itemName = GetElementValue(iNode, "STOCKITEMNAME") ?? 
                                          GetElementValue(iNode, "DSPVCHITEMNAME") ?? 
                                          GetElementValue(iNode, "ITEMNAME") ?? "";
                        
                        // Skip if no valid item name (prevents picking up metadata nodes)
                        if (string.IsNullOrEmpty(itemName) || itemName.Equals("Stock Item", StringComparison.OrdinalIgnoreCase)) 
                            continue;

                        // FIXED: Robust HSN extraction using canonical helper
                        string hsnCode = ResolveHsn(iDescendants, itemName, stockItemHsnCache);

                        // Quantity
                        string qtyStr = GetElementValue(iNode, "BILLEDQTY") ?? 
                                        GetElementValue(iNode, "ACTUALQTY") ?? 
                                        GetElementValue(iNode, "DSPVCHQTY") ?? 
                                        GetElementValue(iNode, "QTY") ?? "0";
                        decimal qty = ParseDecimal(qtyStr);
                        
                        // Unit
                        string unit = GetElementValue(iNode, "DSPVCHUNIT") ?? 
                                      GetElementValue(iNode, "UNIT") ?? "";
                        if (string.IsNullOrEmpty(unit) && qtyStr.Contains(' '))
                        {
                            unit = qtyStr.Split(' ').LastOrDefault() ?? "";
                        }

                        // Rate
                        string rateStr = GetElementValue(iNode, "RATE") ?? 
                                         GetElementValue(iNode, "DSPVCHRATE") ?? "0";
                        decimal rate = ParseDecimal(rateStr);

                        // Amount
                        decimal amount = Math.Abs(ParseDecimal(
                            GetElementValue(iNode, "AMOUNT") ?? 
                            GetElementValue(iNode, "DSPVCHITEMAMOUNT") ?? "0"));

                        // Discount Percentage
                        // Tally sends " 5 %" or "-5%" or just "5"
                        string discountStr = GetElementValue(iNode, "DISCOUNT") ?? 
                                           GetElementValue(iNode, "DSPVCHDISCOUNT") ?? "0";
                        decimal discountPercent = Math.Abs(ParseDecimal(discountStr.Replace("%", "").Trim()));

                        // Tax Rate & Taxability
                        string? taxRateStr = iDescendants.FirstOrDefault(x => x.Name.LocalName.Equals("RATEOFTAXCALCULATION", StringComparison.OrdinalIgnoreCase))?.Value;
                        decimal? taxRate = !string.IsNullOrEmpty(taxRateStr) ? ParseDecimal(taxRateStr) : (decimal?)null;
                        
                        string? taxability = iDescendants.FirstOrDefault(x => x.Name.LocalName.Equals("TAXABILITY", StringComparison.OrdinalIgnoreCase))?.Value;

                        var item = new VoucherInventoryEntry
                        {
                            StockItemName = itemName,
                            Quantity = qty,
                            Unit = unit,
                            Rate = rate,
                            Amount = amount,
                            DiscountPercent = discountPercent,
                            HsnCode = hsnCode,
                            TaxRate = taxRate,
                            Taxability = taxability
                        };
                        VoucherInvoiceXml.ReadItem(iNode, item, stockItemHsnCache);
                        item.TaxRate ??= item.InvoiceTaxRate;
                        VoucherInvoiceXml.ReadItemLedgers(iNode, invoiceDetails);
                        inventoryEntries.Add(item);
                    }


                    // --- Robust Party and Amount Extraction ---
                    string partyName = GetElementValue(vNode, "PARTYLEDGERNAME") ?? GetElementValue(vNode, "PARTYNAME") ?? GetElementValue(vNode, "DSPVCHPARTY") ?? "";
                    if (string.IsNullOrEmpty(partyName) && ledgerEntries.Count > 0)
                    {
                        var partyEntry = ledgerEntries.OrderByDescending(l => l.Amount).FirstOrDefault();
                        partyName = partyEntry?.LedgerName ?? "";
                    }

                    // TOTAL AMOUNT logic: In a Sales/Purchase voucher, the Party is the main Debit/Credit for the FULL amount.
                    decimal totalAmount = 0;
                    
                    // 1. Try to find the Ledger entry matching the Party Name (Case Insensitive)
                    var mainPartyLedger = ledgerEntries.FirstOrDefault(l => 
                        !string.IsNullOrEmpty(partyName) && 
                        l.LedgerName.Equals(partyName, StringComparison.OrdinalIgnoreCase));
                    
                    if (mainPartyLedger != null)
                    {
                        totalAmount = Math.Abs(mainPartyLedger.Amount);
                    }
                    else
                    {
                        // 2. Fallback: Use the highest absolute ledger amount (usually the Party amount)
                        if (ledgerEntries.Count > 0)
                            totalAmount = ledgerEntries.Max(l => Math.Abs(l.Amount));
                        
                        // 3. Fallback: Use top-level tag
                        if (totalAmount == 0)
                            totalAmount = Math.Abs(ParseDecimal(GetElementValue(vNode, "AMOUNT") ?? GetElementValue(vNode, "DSPVCHAMOUNT")));
                    }

                    if (totalAmount == 0 && inventoryEntries.Count > 0)
                    {
                        totalAmount = inventoryEntries.Sum(i => i.Amount);
                    }

                    var voucher = new Voucher
                    {
                        CompanyId = companyId,
                        VoucherType = vType,
                        VoucherNumber = vNum,
                        VoucherDate = vDate,
                        PartyName = partyName,
                        TotalAmount = totalAmount,
                        Narration = GetElementValue(vNode, "NARRATION"),
                        MasterId = GetElementValue(vNode, "MASTERID")?.Trim() ?? GetElementValue(vNode, "GUID")?.Trim(),
                        TallyGuid = GetAttribute(vNode, "GUID")?.Trim() ?? GetElementValue(vNode, "GUID")?.Trim(),
                        AlterId = GetElementValue(vNode, "ALTERID")?.Trim(),
                        LedgerEntries = ledgerEntries,
                        InventoryEntries = inventoryEntries
                    };
                    
                    VoucherInvoiceXml.ReadParty(vNode, voucher.InvoiceDetails);
                    VoucherInvoiceXml.ApplyTopLevelVoucherFields(voucher);
                    voucher.InvoiceDetails.ItemLedgerNames.UnionWith(invoiceDetails.ItemLedgerNames);
                    voucher.GenerateDeterministicId(companyId);
                    vouchers.Add(voucher);
                }
                catch (Exception ex)
                {
                    SyncLogger.Log($"Error parsing voucher {vNum}: {ex.Message}");
                }
            }

            // Tally can return the same voucher twice (retained/deleted copy) and a few
            // attribute-only placeholder nodes - both break the upsert, so keep real ones once.
            return vouchers
                .Where(v => !string.IsNullOrEmpty(v.VoucherType) && v.VoucherType != "Unknown")
                .GroupBy(v => v.Id)
                .Select(g => g.First())
                .ToList();
        }

        /// <summary>
        /// Simple fallback: Basic voucher collection (ODBC-style)
        /// </summary>
        private async Task<List<Voucher>> GetVouchersSimpleAsync(DateTime fromDate, DateTime toDate, string? companyName)
        {
            // ... (existing code, keeping brief for cleaner file)
            // For now, redirecting to internal to leverage the same logic or could keep separate.
            // Keeping original implementation content for safety but we replaced the previous block.
            return await GetVouchersInternalAsync(fromDate, toDate, companyName, null);
        }

        /// <summary>
        /// Clean company ID from display name
        /// </summary>
        private string CleanCompanyId(string? companyName)
        {
            if (string.IsNullOrEmpty(companyName)) return "UNKNOWN";
            string clean = companyName.Split(" -")[0].Split(" (")[0].Trim();
            return Regex.Replace(clean, @"[^a-zA-Z0-9]", "").ToUpperInvariant();
        }

        /// <summary>
        /// Get sales invoices
        /// </summary>
        public async Task<List<Sale>> GetSalesAsync(DateTime? fromDate = null, DateTime? toDate = null, string? companyName = null, Dictionary<string, string>? stockItemHsnCache = null)
        {
            // NEW APPROACH: Ask Tally strictly for Sales vouchers
            // This ensures we get all sales sub-types (GST Sales, Export Sales) automatically
            var vouchers = await GetVouchersInternalAsync(fromDate, toDate, companyName, "Sales", stockItemHsnCache);
            return MapVouchersToSales(vouchers, companyName);
        }

        public List<Sale> MapVouchersToSales(List<Voucher> vouchers, string? companyName)
        {
            var companyId = CleanCompanyId(companyName);
            return vouchers
                .Select(v => {
                    var sale = new Sale
                    {
                        Id = v.Id,
                        VoucherId = v.Id,
                        InvoiceNumber = v.VoucherNumber,
                        InvoiceDate = v.VchDate,
                        PartyLedgerName = v.PartyName ?? "Cash",
                        PartyGstin = v.PartyGstin ?? v.InvoiceDetails.PartyGstin,
                        PlaceOfSupply = v.InvoiceDetails.PlaceOfSupply,
                        GrossAmount = v.TotalAmount,
                        NetAmount = v.TotalAmount,
                        TaxableAmount = v.TotalAmount,
                        IsCancelled = v.IsCancelled,
                        Narration = v.Narration,
                        MasterId = v.MasterId,
                        AlterId = v.AlterId,
                        CompanyId = companyId,
                        Items = v.InventoryEntries?.Select((inv, idx) => new SaleItem
                        {
                            Id = $"{v.Id}_{idx}",
                            SaleId = v.Id,
                            CompanyId = companyId,
                            StockItemName = inv.StockItemName,
                            Quantity = inv.Quantity,
                            Unit = inv.Unit,
                            Rate = inv.Rate,
                            DiscountPercent = inv.DiscountPercent,
                            Amount = inv.Amount,
                            TaxRate = inv.InvoiceTaxRate ?? inv.TaxRate ?? 0m,
                            HsnCode = inv.HsnCode
                        }).ToList()
                    };

                    if (v.LedgerEntries != null)
                    {
                        sale.CgstAmount = Math.Abs(v.LedgerEntries
                            .Where(l => l.LedgerName.Contains("CGST", StringComparison.OrdinalIgnoreCase))
                            .Sum(l => l.Amount));
                        sale.SgstAmount = Math.Abs(v.LedgerEntries
                            .Where(l => l.LedgerName.Contains("SGST", StringComparison.OrdinalIgnoreCase))
                            .Sum(l => l.Amount));
                        sale.IgstAmount = Math.Abs(v.LedgerEntries
                            .Where(l => l.LedgerName.Contains("IGST", StringComparison.OrdinalIgnoreCase))
                            .Sum(l => l.Amount));
                        var ledgerCess = Math.Abs(v.LedgerEntries
                            .Where(l => l.LedgerName.Contains("CESS", StringComparison.OrdinalIgnoreCase))
                            .Sum(l => l.Amount));
                        var itemCess = v.InventoryEntries?.Sum(i => i.CessAmount ?? 0m) ?? 0m;
                        sale.CessAmount = ledgerCess > 0 ? ledgerCess : itemCess;
                        var roundLine = v.LedgerEntries.FirstOrDefault(l => l.LedgerName.Contains("Round", StringComparison.OrdinalIgnoreCase));
                        if (roundLine != null)
                            sale.RoundOff = roundLine.IsDebit ? -roundLine.Amount : roundLine.Amount;
                        sale.DiscountAmount = Math.Abs(v.LedgerEntries
                            .Where(l => l.LedgerName.Contains("Discount", StringComparison.OrdinalIgnoreCase))
                            .Sum(l => l.Amount));

                        var totalTax = sale.CgstAmount + sale.SgstAmount + sale.IgstAmount + sale.CessAmount;
                        sale.TaxableAmount = v.InventoryEntries != null && v.InventoryEntries.Count > 0
                            ? v.InventoryEntries.Sum(i => i.Amount)
                            : sale.GrossAmount - totalTax;

                        sale.NetAmount = v.TotalAmount;
                    }

                    return sale;
                })
                .ToList();
        }

        public async Task<List<Purchase>> GetPurchasesAsync(DateTime? fromDate = null, DateTime? toDate = null, string? companyName = null, Dictionary<string, string>? stockItemHsnCache = null)
        {
            // NEW APPROACH: Ask Tally strictly for Purchase vouchers
            var vouchers = await GetVouchersInternalAsync(fromDate, toDate, companyName, "Purchase", stockItemHsnCache);
            return MapVouchersToPurchases(vouchers, companyName);
        }

        public List<Purchase> MapVouchersToPurchases(List<Voucher> vouchers, string? companyName)
        {
            var companyId = CleanCompanyId(companyName);
            return vouchers
                .Select(v => {
                    var purchase = new Purchase
                    {
                        Id = v.Id,
                        VoucherId = v.Id,
                        InvoiceNumber = v.VoucherNumber,
                        InvoiceDate = v.VchDate,
                        PartyLedgerName = v.PartyName ?? "Cash",
                        PartyGstin = v.PartyGstin ?? v.InvoiceDetails.PartyGstin,
                        GrossAmount = v.TotalAmount, // Gross = Total bill including tax
                        NetAmount = v.TotalAmount,   // Initial, will be subtracted below
                        TaxableAmount = v.TotalAmount, // Initial
                        IsCancelled = v.IsCancelled,
                        Narration = v.Narration,
                        MasterId = v.MasterId,
                        AlterId = v.AlterId,
                        CompanyId = companyId,
                        Items = v.InventoryEntries?.Select((inv, idx) => new PurchaseItem
                        {
                            Id = $"{v.Id}_{idx}",
                            PurchaseId = v.Id,
                            CompanyId = companyId,
                            StockItemName = inv.StockItemName,
                            Quantity = inv.Quantity,
                            Unit = inv.Unit,
                            Rate = inv.Rate,
                            DiscountPercent = inv.DiscountPercent,
                            Amount = inv.Amount,
                            TaxRate = inv.InvoiceTaxRate ?? inv.TaxRate ?? 0m,
                            HsnCode = inv.HsnCode
                        }).ToList()
                    };

                    // Tax Breakdown
                    // NOTE: Tally ledger entries may have negative amounts for debit/credit entries
                    // We use Math.Abs() to get the actual tax values
                    if (v.LedgerEntries != null)
                    {
                        purchase.CgstAmount = Math.Abs(v.LedgerEntries
                            .Where(l => l.LedgerName.Contains("CGST", StringComparison.OrdinalIgnoreCase))
                            .Sum(l => l.Amount));
                        purchase.SgstAmount = Math.Abs(v.LedgerEntries
                            .Where(l => l.LedgerName.Contains("SGST", StringComparison.OrdinalIgnoreCase))
                            .Sum(l => l.Amount));
                        purchase.IgstAmount = Math.Abs(v.LedgerEntries
                            .Where(l => l.LedgerName.Contains("IGST", StringComparison.OrdinalIgnoreCase))
                            .Sum(l => l.Amount));
                        var ledgerCess = Math.Abs(v.LedgerEntries
                            .Where(l => l.LedgerName.Contains("CESS", StringComparison.OrdinalIgnoreCase))
                            .Sum(l => l.Amount));
                        var itemCess = v.InventoryEntries?.Sum(i => i.CessAmount ?? 0m) ?? 0m;
                        purchase.CessAmount = ledgerCess > 0 ? ledgerCess : itemCess;
                        var roundLine = v.LedgerEntries.FirstOrDefault(l => l.LedgerName.Contains("Round", StringComparison.OrdinalIgnoreCase));
                        if (roundLine != null)
                            purchase.RoundOff = roundLine.IsDebit ? roundLine.Amount : -roundLine.Amount;
                        purchase.DiscountAmount = Math.Abs(v.LedgerEntries
                            .Where(l => l.LedgerName.Contains("Discount", StringComparison.OrdinalIgnoreCase))
                            .Sum(l => l.Amount));
                        
                        // Taxable (Net) = Gross - Total Tax
                        var totalTax = purchase.CgstAmount + purchase.SgstAmount + purchase.IgstAmount + purchase.CessAmount;
                        purchase.TaxableAmount = purchase.GrossAmount - totalTax;
                        
                        // Fallback: If no tax ledgers found, Taxable = Items Total
                        if (totalTax == 0 && v.InventoryEntries?.Count > 0)
                        {
                            purchase.TaxableAmount = v.InventoryEntries.Sum(i => i.Amount);
                        }
                        
                        purchase.NetAmount = purchase.TaxableAmount; // Net = Taxable (matches Tally ledger)
                    }

                    return purchase;
                })
                .ToList();
        }

        /// <summary>
        /// Get stock items
        /// </summary>
        public async Task<List<StockItem>> GetStockItemsAsync(string? companyName = null)
        {
            string companyVar = string.IsNullOrWhiteSpace(companyName)
                ? string.Empty
                : $"\n        <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>";
            // Use a more detailed TDL request that fetches GST details
            var request = $@"
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Export</TALLYREQUEST>
    <TYPE>Collection</TYPE>
    <ID>StockItemCollection</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>{companyVar}
      </STATICVARIABLES>
      <TDL>
        <TDLMESSAGE>
          <COLLECTION NAME=""StockItemCollection"" ISMODIFY=""No"">
            <TYPE>Stock Item</TYPE>
            <FETCH>NAME, GUID, PARENT, BASEUNITS, ADDITIONALUNITS, CONVERSION, DENOMINATOR, CATEGORY, MAILINGNAME, DESCRIPTION, NARRATION, COSTINGMETHOD, VALUATIONMETHOD, ISBATCHWISEON, HASMFGDATE, ISPERISHABLEON, REORDERBASE, OPENINGBALANCE, CLOSINGBALANCE, OPENINGVALUE, CLOSINGVALUE, OPENINGRATE, CLOSINGRATE, INWARDQUANTITY, INWARDVALUE, OUTWARDQUANTITY, OUTWARDVALUE, LANGUAGENAME.LIST, MODIFYMRPRATE, MRPDETAILS.LIST, GSTDETAILS.LIST, HSNDETAILS.LIST, HSNCODE, GSTAPPLICABLE, GSTCLASSIFICATION, MASTERID, ALTERID</FETCH>
          </COLLECTION>
        </TDLMESSAGE>
      </TDL>
    </DESC>
  </BODY>
</ENVELOPE>";

            SyncLogger.Log("[DEBUG] Sending StockItem request to Tally...");
            var doc = await SendRequestAsync(request, companyName);
            if (doc == null) 
            {
                 SyncLogger.Log("⚠️ StockItem request returned NULL");
                 return new List<StockItem>();
            }
            
            int rawCount = doc.Descendants("STOCKITEM").Count();
            SyncLogger.Log($"[DEBUG] Tally returned {rawCount} STOCKITEM nodes");

            var items = new List<StockItem>();

            foreach (var itemElement in doc.Descendants("STOCKITEM"))
            {
                try
                {
                    // Try to get HSN from multiple locations (Layered approach)
                    string? hsnCode = GetElementValue(itemElement, "HSNCODE");

                    // 1. TallyPrime 4.0+: Check HSNDETAILS.LIST (New Structure)
                    if (string.IsNullOrEmpty(hsnCode))
                    {
                        var hsnDetailsList = itemElement.Descendants()
                            .Where(x => x.Name.LocalName.Equals("HSNDETAILS.LIST", StringComparison.OrdinalIgnoreCase))
                            .ToList();

                        // Iterate to find the latest valid HSN
                        foreach (var detail in hsnDetailsList)
                        {
                            var hsn = GetElementValue(detail, "HSNCODE");
                            if (!string.IsNullOrEmpty(hsn)) 
                            { 
                                hsnCode = hsn; 
                                // Don't break immediately, we might want the last one if it's date-ordered? 
                                // Tally usually exports list in order. Let's assume last or rely on first hit if acceptable.
                                // Actually, 'HSNCODE' usually appears in the history list.
                            } 
                        }
                    }
                    
                    // 2. Tally ERP 9 / Older Prime: Check GSTDETAILS.LIST
                    if (string.IsNullOrEmpty(hsnCode))
                    {
                        var gstDetailsList = itemElement.Descendants()
                            .Where(x => x.Name.LocalName.Equals("GSTDETAILS.LIST", StringComparison.OrdinalIgnoreCase))
                            .Reverse() // Start from latest
                            .ToList();

                        foreach (var gstDetails in gstDetailsList)
                        {
                            hsnCode = GetElementValue(gstDetails, "HSNCODE") ?? 
                                      GetElementValue(gstDetails, "HSN") ?? 
                                      GetElementValue(gstDetails, "HSNORSACCODE");
                            
                            if (!string.IsNullOrEmpty(hsnCode)) break; // Found it
                        }
                    }
                    
                    // 3. Final Fallback: Root level tags
                    if (string.IsNullOrEmpty(hsnCode))
                    {
                        hsnCode = GetElementValue(itemElement, "HSN") ?? 
                                  GetElementValue(itemElement, "HSNORSACCODE");
                    }
                    
                    // Filter out invalid HSN codes like "Stock Item", "Stock Group", etc.
                    if (!string.IsNullOrEmpty(hsnCode) && 
                        (hsnCode.Contains("Stock", StringComparison.OrdinalIgnoreCase) ||
                         hsnCode.Contains("Group", StringComparison.OrdinalIgnoreCase) ||
                         hsnCode.Contains("Primary", StringComparison.OrdinalIgnoreCase)))
                    {
                        hsnCode = null;
                    }

                    // GST rate: Tally Prime me GSTDETAILS.LIST > STATEWISEDETAILS.LIST > RATEDETAILS.LIST
                    // me per-head rate hota hai (CGST 9 + SGST 9 = 18%, ya IGST 18). Total nikaalna hai.
                    decimal gstRate = 0;
                    decimal stockCessRate = 0;
                    string? stockTaxability = null;
                    foreach (var gstDetails in itemElement.Descendants()
                        .Where(x => x.Name.LocalName.Equals("GSTDETAILS.LIST", StringComparison.OrdinalIgnoreCase))
                        .Reverse())
                    {
                        stockTaxability ??= CleanTallyText(GetElementValue(gstDetails, "TAXABILITY"));
                        decimal cgst = 0, sgst = 0, igst = 0, cess = 0, other = 0;
                        foreach (var rateDetail in gstDetails.Descendants()
                            .Where(x => x.Name.LocalName.Equals("RATEDETAILS.LIST", StringComparison.OrdinalIgnoreCase)))
                        {
                            var head = (GetElementValue(rateDetail, "GSTRATEDUTYHEAD") ?? "").ToUpperInvariant();
                            var rate = ParseDecimal(GetElementValue(rateDetail, "GSTRATE"));
                            if (head.Contains("IGST")) igst += rate;
                            else if (head.Contains("CGST")) cgst += rate;
                            else if (head.Contains("SGST") || head.Contains("UTGST")) sgst += rate;
                            else if (head.Contains("CESS")) cess += rate;
                            else other += rate;
                        }
                        if (cess > 0) stockCessRate = cess;
                        gstRate = igst > 0 ? igst : cgst + sgst;
                        if (gstRate == 0) gstRate = other;
                        if (gstRate > 0) break;
                    }

                    // "&#4; Applicable" / "&#4; Not Applicable" — exempt items are Applicable with rate 0.
                    var gstApplicableText = CleanTallyText(GetElementValue(itemElement, "GSTAPPLICABLE")) ?? "";
                    var gstApplicable = gstApplicableText.IndexOf("Not Applicable", StringComparison.OrdinalIgnoreCase) < 0
                                        && gstApplicableText.IndexOf("Applicable", StringComparison.OrdinalIgnoreCase) >= 0;

                    var itemName = (GetAttribute(itemElement, "NAME") ?? GetElementValue(itemElement, "NAME") ?? "Unknown").Trim();
                    var baseUnit = CleanTallyText(GetElementValue(itemElement, "BASEUNITS"));
                    var addlUnit = CleanTallyText(GetElementValue(itemElement, "ADDITIONALUNITS"));
                    var convVal = ParseDecimal(GetElementValue(itemElement, "CONVERSION"));
                    var denomVal = ParseDecimal(GetElementValue(itemElement, "DENOMINATOR"));
                    var stockCategory = CleanTallyText(GetElementValue(itemElement, "CATEGORY"));
                    var partNo = CleanTallyText(GetElementValue(itemElement, "MAILINGNAME"));
                    var description = CleanTallyText(GetElementValue(itemElement, "DESCRIPTION"));
                    var narration = CleanTallyText(GetElementValue(itemElement, "NARRATION"));
                    var costingMethod = CleanTallyText(GetElementValue(itemElement, "COSTINGMETHOD"));
                    var valuationMethod = CleanTallyText(GetElementValue(itemElement, "VALUATIONMETHOD"));
                    var isBatchWise = string.Equals(CleanTallyText(GetElementValue(itemElement, "ISBATCHWISEON")), "Yes", StringComparison.OrdinalIgnoreCase);
                    var hasMfgDate = string.Equals(CleanTallyText(GetElementValue(itemElement, "HASMFGDATE")), "Yes", StringComparison.OrdinalIgnoreCase);
                    var isPerishable = string.Equals(CleanTallyText(GetElementValue(itemElement, "ISPERISHABLEON")), "Yes", StringComparison.OrdinalIgnoreCase);
                    var reorderLevel = CleanTallyText(GetElementValue(itemElement, "REORDERBASE"));
                    var hsnDesc = itemElement.Descendants()
                        .Where(x => x.Name.LocalName.Equals("HSNDETAILS.LIST", StringComparison.OrdinalIgnoreCase))
                        .Reverse()
                        .Select(x => CleanTallyText(GetElementValue(x, "HSNDESCRIPTION")))
                        .FirstOrDefault(v => !string.IsNullOrWhiteSpace(v));
                    decimal? mrpRate = null;
                    foreach (var mrpNode in itemElement.Descendants()
                        .Where(x => x.Name.LocalName.Equals("MRPDETAILS.LIST", StringComparison.OrdinalIgnoreCase))
                        .Reverse())
                    {
                        var r = ParseDecimal(GetElementValue(mrpNode, "MRPRATE") ?? GetElementValue(mrpNode, "STATEWISEDETAILS.LIST/MRPRATE"));
                        if (r > 0) { mrpRate = r; break; }
                    }
                    var alias = itemElement.Descendants()
                        .Where(x => x.Name.LocalName.Equals("NAME.LIST", StringComparison.OrdinalIgnoreCase))
                        .SelectMany(nl => nl.Elements().Where(e => e.Name.LocalName.Equals("NAME", StringComparison.OrdinalIgnoreCase)))
                        .Select(e => CleanTallyText(e.Value))
                        .FirstOrDefault(v => !string.IsNullOrWhiteSpace(v) && !string.Equals(v, itemName, StringComparison.OrdinalIgnoreCase));

                    var rawData = new Dictionary<string, object>();
                    void PutRaw(string key, object? val)
                    {
                        if (val == null) return;
                        if (val is string s && string.IsNullOrWhiteSpace(s)) return;
                        rawData[key] = val;
                    }
                    PutRaw("part_no", partNo);
                    PutRaw("description", description);
                    PutRaw("narration", narration);
                    PutRaw("costing_method", costingMethod);
                    PutRaw("valuation_method", valuationMethod);
                    if (isBatchWise) rawData["is_batch_wise"] = true;
                    if (hasMfgDate) rawData["has_mfg_date"] = true;
                    if (isPerishable) rawData["is_perishable"] = true;
                    PutRaw("reorder_level", reorderLevel);
                    rawData["allow_mrp_modification"] = string.Equals(GetElementValue(itemElement, "MODIFYMRPRATE")?.Trim(), "Yes", StringComparison.OrdinalIgnoreCase);
                    if (mrpRate.HasValue) rawData["mrp_rate"] = mrpRate.Value;
                    PutRaw("hsn_description", hsnDesc);
                    if (stockCessRate > 0) rawData["cess_rate"] = stockCessRate;
                    if (denomVal > 0 && convVal > 0) rawData["denominator"] = denomVal;
                    if (!string.IsNullOrWhiteSpace(gstApplicableText)) rawData["gst_applicable_text"] = gstApplicableText;

                    var altUnits = new Dictionary<string, object>();
                    if (!string.IsNullOrWhiteSpace(addlUnit))
                    {
                        altUnits["additional_unit"] = addlUnit;
                        if (convVal > 0) altUnits["conversion"] = convVal;
                        if (denomVal > 0) altUnits["denominator"] = denomVal;
                    }

                    items.Add(new StockItem
                    {
                        Id = GetAttribute(itemElement, "GUID") ?? GetElementValue(itemElement, "GUID") ?? Guid.NewGuid().ToString(),
                        Name = itemName,
                        Alias = alias,
                        StockGroup = CleanTallyText(GetElementValue(itemElement, "PARENT")),
                        StockCategory = stockCategory,
                        BaseUnit = baseUnit ?? addlUnit,
                        AdditionalUnit = addlUnit,
                        AlternateUnitConversion = convVal > 0 ? convVal : null,
                        AlternateUnits = altUnits,
                        OpeningBalance = ParseDecimal(GetElementValue(itemElement, "OPENINGBALANCE")),
                        OpeningValue = ParseDecimal(GetElementValue(itemElement, "OPENINGVALUE")),
                        InwardQuantity = ParseDecimal(GetElementValue(itemElement, "INWARDQUANTITY") ?? GetElementValue(itemElement, "DEBITTOTALS")),
                        InwardValue = ParseDecimal(GetElementValue(itemElement, "INWARDVALUE")),
                        OutwardQuantity = ParseDecimal(GetElementValue(itemElement, "OUTWARDQUANTITY") ?? GetElementValue(itemElement, "CREDITTOTALS")),
                        OutwardValue = ParseDecimal(GetElementValue(itemElement, "OUTWARDVALUE")),
                        ClosingBalance = ParseDecimal(GetElementValue(itemElement, "CLOSINGBALANCE")),
                        ClosingValue = ParseDecimal(GetElementValue(itemElement, "CLOSINGVALUE")),
                        Rate = ParseDecimal(GetElementValue(itemElement, "CLOSINGRATE")) > 0 
                            ? ParseDecimal(GetElementValue(itemElement, "CLOSINGRATE")) 
                            : ParseDecimal(GetElementValue(itemElement, "OPENINGRATE")),
                        HsnCode = hsnCode,
                        GstRate = gstRate,
                        GstApplicable = gstApplicable,
                        Taxability = stockTaxability,
                        RawData = rawData,
                        PartNo = partNo,
                        GstHistory = ParseGstSlabs(itemElement),
                        MasterId = GetElementValue(itemElement, "MASTERID"),
                        AlterId = GetElementValue(itemElement, "ALTERID")
                    });
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"Error parsing stock item: {ex.Message}");
                }
            }

            if (items.Count > 0)
            {
                var gstGroups = await GetStockGroupsWithGstAsync(companyName);
                foreach (var item in items)
                {
                    var history = EffectiveStockGst.Resolve(item, gstGroups);
                    item.GstDetails = new { effective_rates = history.Select(s => new { from = s.From.ToString("yyyy-MM-dd"), rate = s.Rate }).ToArray() };
                    var current = history.Where(s => s.From.Date <= DateTime.Today).OrderByDescending(s => s.From).FirstOrDefault();
                    if (current != null) item.GstRate = current.Rate;
                }
            }
            return items;
        }

        /// <summary>
        /// Stock groups with their GST rate history. Items whose rate is "As per Company/Stock
        /// Group" inherit from here, so the pusher needs these to compute the real tax.
        /// </summary>
        public async Task<List<StockGroup>> GetStockGroupsWithGstAsync(string? companyName = null)
        {
            string companyVar = string.IsNullOrWhiteSpace(companyName)
                ? string.Empty
                : $"<SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>";
            var request = $@"
<ENVELOPE>
  <HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>StockGroupCollection</ID></HEADER>
  <BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>{companyVar}</STATICVARIABLES>
    <TDL><TDLMESSAGE>
      <COLLECTION NAME=""StockGroupCollection"" ISMODIFY=""No"">
        <TYPE>Stock Group</TYPE>
        <FETCH>NAME, PARENT, GSTDETAILS.LIST</FETCH>
      </COLLECTION>
    </TDLMESSAGE></TDL>
  </DESC></BODY>
</ENVELOPE>";

            var doc = await SendRequestAsync(request, companyName);
            if (doc == null) return new List<StockGroup>();

            return doc.Descendants("STOCKGROUP")
                .Select(g => new StockGroup
                {
                    Name = (GetAttribute(g, "NAME") ?? GetElementValue(g, "NAME") ?? "").Trim(),
                    Parent = GetElementValue(g, "PARENT")?.Trim(),
                    GstHistory = ParseGstSlabs(g),
                })
                .Where(g => g.Name.Length > 0)
                .ToList();
        }

        /// <summary>
        /// GST rate history of a master: one slab per GSTDETAILS.LIST, oldest first.
        /// Exempt/Nil is a real 0%; a slab with no rate defers to the parent group.
        /// </summary>
        private static List<GstRateSlab> ParseGstSlabs(XElement element)
        {
            var slabs = new List<GstRateSlab>();
            foreach (var details in element.Descendants()
                .Where(x => x.Name.LocalName.Equals("GSTDETAILS.LIST", StringComparison.OrdinalIgnoreCase)))
            {
                var taxability = (GetElementValue(details, "TAXABILITY") ?? "").ToUpperInvariant();
                decimal cgst = 0, sgst = 0, igst = 0, other = 0;
                var hasRate = false;

                foreach (var rateDetail in details.Descendants()
                    .Where(x => x.Name.LocalName.Equals("RATEDETAILS.LIST", StringComparison.OrdinalIgnoreCase)))
                {
                    var rateText = GetElementValue(rateDetail, "GSTRATE");
                    if (string.IsNullOrWhiteSpace(rateText)) continue;
                    hasRate = true;

                    var head = (GetElementValue(rateDetail, "GSTRATEDUTYHEAD") ?? "").ToUpperInvariant();
                    var rate = ParseDecimal(rateText);
                    if (head.Contains("IGST")) igst += rate;
                    else if (head.Contains("CGST")) cgst += rate;
                    else if (head.Contains("SGST") || head.Contains("UTGST")) sgst += rate;
                    else if (!head.Contains("CESS")) other += rate;
                }

                var exempt = taxability.Contains("EXEMPT") || taxability.Contains("NIL") || taxability.Contains("NON-GST");
                slabs.Add(new GstRateSlab
                {
                    From = ParseDate(GetElementValue(details, "APPLICABLEFROM")),
                    Inherits = !exempt && !hasRate,
                    Rate = exempt ? 0 : igst > 0 ? igst : cgst + sgst > 0 ? cgst + sgst : other,
                });
            }
            return slabs.OrderBy(s => s.From).ToList();
        }

        #region Helper Methods

        /// <summary>
        /// Tally marks "not set" fields with control characters like &#4; ("&#4; Not Applicable").
        /// Those parse fine but pollute what we upload, so drop them here.
        /// </summary>
        private static string? CleanTallyText(string? value)
        {
            if (string.IsNullOrEmpty(value)) return value?.Trim();
            var cleaned = new string(value.Where(c => c >= ' ' || c == '\t').ToArray()).Trim();
            return cleaned.Equals("Not Applicable", StringComparison.OrdinalIgnoreCase) ? null : cleaned;
        }

        private static string? GetElementValue(XElement element, string name)
        {
            // First try direct child
            var child = element.Elements().FirstOrDefault(e => e.Name.LocalName.Equals(name, StringComparison.OrdinalIgnoreCase));
            if (child != null) return child.Value;

            // Then try any descendant (useful for deep trees or variations)
            child = element.Descendants().FirstOrDefault(e => e.Name.LocalName.Equals(name, StringComparison.OrdinalIgnoreCase));
            return child?.Value;
        }

        private static string? GetAttribute(XElement element, string name)
        {
            return element.Attribute(name)?.Value;
        }

        private static decimal ParseDecimal(string? value)
        {
            if (string.IsNullOrWhiteSpace(value)) return 0;
            
            var cleanValue = value.Trim();
            
            // Handle Tally Rate format: "100/NOS" or "50.00/PCS" 
            if (cleanValue.Contains('/'))
            {
                cleanValue = cleanValue.Split('/')[0].Trim();
            }
            
            // Handle Tally Quantity format: "10 NOS" or "5 PCS"
            if (cleanValue.Contains(' '))
            {
                cleanValue = cleanValue.Split(' ')[0].Trim();
            }
            
            // Remove currency symbols and commas
            cleanValue = cleanValue.Replace("₹", "").Replace(",", "").Replace("Rs", "").Replace("Rs.", "").Trim();
            
            if (decimal.TryParse(cleanValue, out var result))
            {
                return result;
            }

            // Fallback: extract only numbers, decimal point, and minus
            var numericPart = new string(cleanValue.Where(c => char.IsDigit(c) || c == '.' || c == '-').ToArray());
            if (decimal.TryParse(numericPart, out result))
            {
                return result;
            }

            return 0;
        }

        private static DateTime ParseDate(string? value)
        {
            var parsed = TallyDateParser.ParseOrNull(value);
            if (parsed.HasValue) return parsed.Value;
            if (!string.IsNullOrWhiteSpace(value))
            {
                SyncLogger.Log($"⚠️ Unparseable Tally date '{value.Trim()}'; returning DateTime.MinValue.");
            }
            return DateTime.MinValue;
        }

        #region HSN Logic

        private string ResolveHsn(List<XElement> iDescendants, string itemName, Dictionary<string, string>? stockItemHsnCache)
        {
            // 1. Try XML First
            var hsnFromXml = iDescendants
                .FirstOrDefault(x =>
                    x.Name.LocalName.Equals("HSNCODE", StringComparison.OrdinalIgnoreCase) ||
                    x.Name.LocalName.Equals("HSNORSACCODE", StringComparison.OrdinalIgnoreCase))
                ?.Value ?? "";

            if (IsValidHsn(hsnFromXml)) return NormalizeHsn(hsnFromXml);

            // 2. Fallback: Stock Item Master Cache
            if (!string.IsNullOrEmpty(itemName) && stockItemHsnCache != null)
            {
                if (stockItemHsnCache.TryGetValue(itemName, out string? cachedHsn) && IsValidHsn(cachedHsn))
                {
                    // SyncLogger.Log($"   🔧 HSN filled from cache: {itemName} -> {cachedHsn}"); 
                    return NormalizeHsn(cachedHsn);
                }
            }

            return "";
        }

        private static bool IsValidHsn(string hsn)
        {
            if (string.IsNullOrWhiteSpace(hsn)) return false;
            hsn = hsn.Trim();
            // Basic validation: must be at least 4 chars and numeric-ish (avoiding "Stock Item" garbage)
            return hsn.Length >= 4 && !hsn.Any(c => char.IsLetter(c));
        }

        private static string NormalizeHsn(string hsn) => hsn.Trim();

        #endregion

        #endregion

        // ============================================
        // TWO-WAY SYNC: Push Voucher TO Tally
        // ============================================

        /// <summary>
        /// Push a voucher to Tally (create new entry in Tally)
        /// Used for Two-Way Sync when entries are created on Web/App
        /// </summary>
        public async Task<(bool Success, string? VoucherNumber, string? Error)> PushVoucherToTallyAsync(
            string companyName,
            string voucherType,
            DateTime voucherDate,
            string partyLedger,
            decimal amount,
            string? narration = null,
            List<VoucherLedgerEntry>? ledgerEntries = null,
            List<VoucherInventoryEntry>? inventoryEntries = null)
        {
            try
            {
                SyncLogger.Log($"📤 Pushing {voucherType} to Tally: {partyLedger} ₹{amount}");

                // Build XML for creating voucher in Tally
                var ledgerEntriesXml = new StringBuilder();
                
                if (ledgerEntries != null && ledgerEntries.Any())
                {
                    foreach (var entry in ledgerEntries)
                    {
                        ledgerEntriesXml.AppendLine($@"
            <ALLLEDGERENTRIES.LIST>
                <LEDGERNAME>{EscapeXml(entry.LedgerName)}</LEDGERNAME>
                <ISDEEMEDPOSITIVE>{(entry.Amount >= 0 ? "No" : "Yes")}</ISDEEMEDPOSITIVE>
                <AMOUNT>{(entry.Amount >= 0 ? "" : "-")}{Math.Abs(entry.Amount)}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>");
                    }
                }
                else
                {
                    // Default: Party ledger (debit for sales, credit for purchases)
                    bool isSaleType = voucherType.Contains("Sales") || voucherType.Contains("Receipt");
                    ledgerEntriesXml.AppendLine($@"
            <ALLLEDGERENTRIES.LIST>
                <LEDGERNAME>{EscapeXml(partyLedger)}</LEDGERNAME>
                <ISDEEMEDPOSITIVE>{(isSaleType ? "Yes" : "No")}</ISDEEMEDPOSITIVE>
                <AMOUNT>{(isSaleType ? "" : "-")}{amount}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>
            <ALLLEDGERENTRIES.LIST>
                <LEDGERNAME>{(isSaleType ? "Sales" : "Purchase")}</LEDGERNAME>
                <ISDEEMEDPOSITIVE>{(isSaleType ? "No" : "Yes")}</ISDEEMEDPOSITIVE>
                <AMOUNT>{(isSaleType ? "-" : "")}{amount}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>");
                }

                var inventoryXml = new StringBuilder();
                if (inventoryEntries != null && inventoryEntries.Any())
                {
                    foreach (var item in inventoryEntries)
                    {
                        var gstXmlBuilder = new StringBuilder();
                        if (!string.IsNullOrEmpty(item.HsnCode) || item.TaxRate.HasValue)
                        {
                            gstXmlBuilder.AppendLine("                <GSTDETAILS.LIST>");
                            
                            if (!string.IsNullOrEmpty(item.HsnCode))
                                gstXmlBuilder.AppendLine($"                    <HSNCODE>{EscapeXml(item.HsnCode)}</HSNCODE>");
                                
                            if (item.TaxRate.HasValue)
                            {
                                gstXmlBuilder.AppendLine($"                    <RATEOFTAXCALCULATION>{item.TaxRate}</RATEOFTAXCALCULATION>");
                                gstXmlBuilder.AppendLine($"                    <GSTOVRDNNATURE>Taxable</GSTOVRDNNATURE>");
                            }
                            
                            string taxability = item.Taxability ?? ((item.TaxRate ?? 0) > 0 ? "Taxable" : "Exempt");
                            gstXmlBuilder.AppendLine($"                    <TAXABILITY>{EscapeXml(taxability)}</TAXABILITY>");
                            
                            gstXmlBuilder.AppendLine("                </GSTDETAILS.LIST>");
                        }
                        string hsnXml = gstXmlBuilder.ToString();

                        inventoryXml.AppendLine($@"
            <ALLINVENTORYENTRIES.LIST>
                <STOCKITEMNAME>{EscapeXml(item.StockItemName)}</STOCKITEMNAME>
                {hsnXml}
                <ACTUALQTY>{item.Quantity} {EscapeXml(item.Unit)}</ACTUALQTY>
                <BILLEDQTY>{item.Quantity} {EscapeXml(item.Unit)}</BILLEDQTY>
                <RATE>{item.Rate}/{EscapeXml(item.Unit)}</RATE>
                <AMOUNT>{item.Amount}</AMOUNT>
            </ALLINVENTORYENTRIES.LIST>");
                    }
                }

                var request = $@"
<ENVELOPE>
    <HEADER>
        <TALLYREQUEST>Import Data</TALLYREQUEST>
    </HEADER>
    <BODY>
        <IMPORTDATA>
            <REQUESTDESC>
                <REPORTNAME>Vouchers</REPORTNAME>
                <STATICVARIABLES>
                    <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                </STATICVARIABLES>
            </REQUESTDESC>
            <REQUESTDATA>
                <TALLYMESSAGE xmlns:UDF=""TallyUDF"">
                    <VOUCHER VCHTYPE=""{EscapeXml(voucherType)}"" ACTION=""Create"">
                        <DATE>{voucherDate:yyyyMMdd}</DATE>
                        <VOUCHERTYPENAME>{EscapeXml(voucherType)}</VOUCHERTYPENAME>
                        <PARTYLEDGERNAME>{EscapeXml(partyLedger)}</PARTYLEDGERNAME>
                        <NARRATION>{EscapeXml(narration)}</NARRATION>
                        {ledgerEntriesXml}
                        {inventoryXml}
                    </VOUCHER>
                </TALLYMESSAGE>
            </REQUESTDATA>
        </IMPORTDATA>
    </BODY>
</ENVELOPE>";

                var doc = await SendRequestAsync(request, companyName, 30);

                if (doc == null)
                {
                    return (false, null, "No response from Tally");
                }

                // Check for success in response
                // (no doc.ToString() here: Tally can echo characters like &#4; that throw when re-serialised)
                var created = doc.Descendants("CREATED").FirstOrDefault()?.Value;
                if (created == "1")
                {
                    // Try to get the voucher number from response
                    var voucherNumber = doc.Descendants("VOUCHERNUMBER").FirstOrDefault()?.Value;
                    SyncLogger.Log($"✅ Voucher created in Tally: {voucherNumber ?? "Success"}");
                    return (true, voucherNumber, null);
                }

                // Check for errors
                var errorMsg = doc.Descendants("LINEERROR").FirstOrDefault()?.Value ??
                               doc.Descendants("ERRORS").FirstOrDefault()?.Value ??
                               "Unknown error creating voucher";

                SyncLogger.Log($"❌ Tally rejected voucher: {errorMsg}");
                return (false, null, errorMsg);
            }
            catch (Exception ex)
            {
                SyncLogger.Log($"❌ PushVoucherToTallyAsync error: {ex.Message}");
                return (false, null, ex.Message);
            }
        }
        // =============================================
        // NEW MASTER DATA FETCH METHODS
        // =============================================

        /// <summary>
        /// Get all Ledger Groups (Account Groups) from Tally
        /// </summary>
        public async Task<List<LedgerGroup>> GetLedgerGroupsAsync(string companyName)
        {
            var groups = new List<LedgerGroup>();
            try
            {
                string xml = $@"<ENVELOPE>
                    <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
                    <BODY><EXPORTDATA><REQUESTDESC>
                        <STATICVARIABLES><SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY></STATICVARIABLES>
                        <REPORTNAME>List of Accounts</REPORTNAME>
                        <STATICVARIABLES><EXPLODEFLAG>Yes</EXPLODEFLAG></STATICVARIABLES>
                    </REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";

                // Simpler collection approach
                xml = $@"<ENVELOPE>
                    <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
                    <BODY><EXPORTDATA><REQUESTDESC>
                        <REPORTNAME>%%Collection</REPORTNAME>
                        <STATICVARIABLES>
                            <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                            <COLLECTIONTYPE>Group</COLLECTIONTYPE>
                        </STATICVARIABLES>
                    </REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";

                var doc = await SendRequestAsync(xml, companyName);
                if (doc == null) return groups;

                var elements = doc.Descendants("GROUP");
                int idx = 0;
                foreach (var el in elements)
                {
                    groups.Add(new LedgerGroup
                    {
                        Id = GetElementValue(el, "GUID") ?? $"grp_{companyName}_{idx++}",
                        Name = GetAttribute(el, "NAME") ?? GetElementValue(el, "NAME") ?? "",
                        Parent = GetElementValue(el, "PARENT"),
                        IsRevenue = GetElementValue(el, "ISREVENUE")?.ToUpper() == "YES",
                        IsDeemedPositive = GetElementValue(el, "ISDEEMEDPOSITIVE")?.ToUpper() == "YES",
                        AffectsGrossProfit = GetElementValue(el, "AFFECTSGROSSPROFIT")?.ToUpper() == "YES",
                        SortPosition = (int)ParseDecimal(GetElementValue(el, "SORTPOSITION")),
                        MasterId = GetElementValue(el, "MASTERID"),
                        AlterId = GetElementValue(el, "ALTERID")
                    });
                }
                Log($"📋 Fetched {groups.Count} Ledger Groups from {companyName}");
            }
            catch (Exception ex) { Log($"❌ GetLedgerGroupsAsync error: {ex.Message}"); }
            return groups;
        }

        /// <summary>
        /// Get all Cost Centres from Tally
        /// </summary>
        public async Task<List<CostCentre>> GetCostCentresAsync(string companyName)
        {
            var items = new List<CostCentre>();
            try
            {
                string xml = $@"<ENVELOPE>
                    <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
                    <BODY><EXPORTDATA><REQUESTDESC>
                        <REPORTNAME>%%Collection</REPORTNAME>
                        <STATICVARIABLES>
                            <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                            <COLLECTIONTYPE>CostCentre</COLLECTIONTYPE>
                        </STATICVARIABLES>
                    </REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";

                var doc = await SendRequestAsync(xml, companyName);
                if (doc == null) return items;

                int idx = 0;
                foreach (var el in doc.Descendants("COSTCENTRE"))
                {
                    items.Add(new CostCentre
                    {
                        Id = GetElementValue(el, "GUID") ?? $"cc_{companyName}_{idx++}",
                        Name = GetAttribute(el, "NAME") ?? GetElementValue(el, "NAME") ?? "",
                        Parent = GetElementValue(el, "PARENT"),
                        Category = GetElementValue(el, "CATEGORY"),
                        MasterId = GetElementValue(el, "MASTERID"),
                        AlterId = GetElementValue(el, "ALTERID")
                    });
                }
                Log($"🏭 Fetched {items.Count} Cost Centres from {companyName}");
            }
            catch (Exception ex) { Log($"❌ GetCostCentresAsync error: {ex.Message}"); }
            return items;
        }

        /// <summary>
        /// Get all Godowns (Warehouses) from Tally
        /// </summary>
        public async Task<List<Godown>> GetGodownsAsync(string companyName)
        {
            var items = new List<Godown>();
            try
            {
                string xml = $@"<ENVELOPE>
                    <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
                    <BODY><EXPORTDATA><REQUESTDESC>
                        <REPORTNAME>%%Collection</REPORTNAME>
                        <STATICVARIABLES>
                            <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                            <COLLECTIONTYPE>Godown</COLLECTIONTYPE>
                        </STATICVARIABLES>
                    </REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";

                var doc = await SendRequestAsync(xml, companyName);
                if (doc == null) return items;

                int idx = 0;
                foreach (var el in doc.Descendants("GODOWN"))
                {
                    items.Add(new Godown
                    {
                        Id = GetElementValue(el, "GUID") ?? $"gdn_{companyName}_{idx++}",
                        Name = GetAttribute(el, "NAME") ?? GetElementValue(el, "NAME") ?? "",
                        Parent = GetElementValue(el, "PARENT"),
                        Address = GetElementValue(el, "ADDRESS"),
                        HasNoSpace = GetElementValue(el, "HASNOSPACE")?.ToUpper() == "YES",
                        IsInternal = GetElementValue(el, "ISINTERNAL")?.ToUpper() == "YES",
                        MasterId = GetElementValue(el, "MASTERID"),
                        AlterId = GetElementValue(el, "ALTERID")
                    });
                }
                Log($"📦 Fetched {items.Count} Godowns from {companyName}");
            }
            catch (Exception ex) { Log($"❌ GetGodownsAsync error: {ex.Message}"); }
            return items;
        }

        /// <summary>
        /// Get all Stock Groups from Tally
        /// </summary>
        public async Task<List<TallyStockGroup>> GetStockGroupsAsync(string companyName)
        {
            var items = new List<TallyStockGroup>();
            try
            {
                string xml = $@"<ENVELOPE>
                    <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
                    <BODY><EXPORTDATA><REQUESTDESC>
                        <REPORTNAME>%%Collection</REPORTNAME>
                        <STATICVARIABLES>
                            <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                            <COLLECTIONTYPE>StockGroup</COLLECTIONTYPE>
                        </STATICVARIABLES>
                    </REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";

                var doc = await SendRequestAsync(xml, companyName);
                if (doc == null) return items;

                int idx = 0;
                foreach (var el in doc.Descendants("STOCKGROUP"))
                {
                    items.Add(new TallyStockGroup
                    {
                        Id = GetElementValue(el, "GUID") ?? $"sg_{companyName}_{idx++}",
                        Name = GetAttribute(el, "NAME") ?? GetElementValue(el, "NAME") ?? "",
                        Parent = GetElementValue(el, "PARENT"),
                        IsAddAble = GetElementValue(el, "ISADDABLE")?.ToUpper() != "NO",
                        MasterId = GetElementValue(el, "MASTERID"),
                        AlterId = GetElementValue(el, "ALTERID")
                    });
                }
                Log($"📊 Fetched {items.Count} Stock Groups from {companyName}");
            }
            catch (Exception ex) { Log($"❌ GetStockGroupsAsync error: {ex.Message}"); }
            return items;
        }

        /// <summary>
        /// Get all Stock Categories from Tally
        /// </summary>
        public async Task<List<TallyStockCategory>> GetStockCategoriesAsync(string companyName)
        {
            var items = new List<TallyStockCategory>();
            try
            {
                string xml = $@"<ENVELOPE>
                    <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
                    <BODY><EXPORTDATA><REQUESTDESC>
                        <REPORTNAME>%%Collection</REPORTNAME>
                        <STATICVARIABLES>
                            <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                            <COLLECTIONTYPE>StockCategory</COLLECTIONTYPE>
                        </STATICVARIABLES>
                    </REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";

                var doc = await SendRequestAsync(xml, companyName);
                if (doc == null) return items;

                int idx = 0;
                foreach (var el in doc.Descendants("STOCKCATEGORY"))
                {
                    items.Add(new TallyStockCategory
                    {
                        Id = GetElementValue(el, "GUID") ?? $"sc_{companyName}_{idx++}",
                        Name = GetAttribute(el, "NAME") ?? GetElementValue(el, "NAME") ?? "",
                        Parent = GetElementValue(el, "PARENT"),
                        MasterId = GetElementValue(el, "MASTERID"),
                        AlterId = GetElementValue(el, "ALTERID")
                    });
                }
                Log($"📂 Fetched {items.Count} Stock Categories from {companyName}");
            }
            catch (Exception ex) { Log($"❌ GetStockCategoriesAsync error: {ex.Message}"); }
            return items;
        }

        /// <summary>
        /// Get all Currencies from Tally
        /// </summary>
        public async Task<List<TallyCurrency>> GetCurrenciesAsync(string companyName)
        {
            var items = new List<TallyCurrency>();
            try
            {
                string xml = $@"<ENVELOPE>
                    <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
                    <BODY><EXPORTDATA><REQUESTDESC>
                        <REPORTNAME>%%Collection</REPORTNAME>
                        <STATICVARIABLES>
                            <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                            <COLLECTIONTYPE>Currency</COLLECTIONTYPE>
                        </STATICVARIABLES>
                    </REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";

                var doc = await SendRequestAsync(xml, companyName);
                if (doc == null) return items;

                int idx = 0;
                foreach (var el in doc.Descendants("CURRENCY"))
                {
                    items.Add(new TallyCurrency
                    {
                        Id = GetElementValue(el, "GUID") ?? $"cur_{companyName}_{idx++}",
                        Name = GetAttribute(el, "NAME") ?? GetElementValue(el, "NAME") ?? "",
                        Symbol = GetElementValue(el, "MAILINGNAME") ?? GetElementValue(el, "ORIGINALNAME"),
                        FormalName = GetElementValue(el, "FORMALNAME"),
                        IsoCode = GetElementValue(el, "ISOCODE") ?? GetElementValue(el, "ISOCURRENCYCODE"),
                        DecimalPlaces = (int)ParseDecimal(GetElementValue(el, "DECIMALPLACES") ?? "2"),
                        InMillions = GetElementValue(el, "INMILLIONS")?.ToUpper() == "YES",
                        MasterId = GetElementValue(el, "MASTERID"),
                        AlterId = GetElementValue(el, "ALTERID")
                    });
                }
                Log($"💱 Fetched {items.Count} Currencies from {companyName}");
            }
            catch (Exception ex) { Log($"❌ GetCurrenciesAsync error: {ex.Message}"); }
            return items;
        }

        /// <summary>
        /// Get all Voucher Types from Tally
        /// </summary>
        public async Task<List<TallyVoucherType>> GetVoucherTypesAsync(string companyName)
        {
            var items = new List<TallyVoucherType>();
            try
            {
                string xml = $@"<ENVELOPE>
                    <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
                    <BODY><EXPORTDATA><REQUESTDESC>
                        <REPORTNAME>%%Collection</REPORTNAME>
                        <STATICVARIABLES>
                            <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                            <COLLECTIONTYPE>VoucherType</COLLECTIONTYPE>
                        </STATICVARIABLES>
                    </REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";

                // Generic collection reports can return names without their parent or numbering method.
                var collection = PilotMasterCollection.Masters.Single(m => m.Table == "voucher_types");
                var doc = await SendRequestAsync(collection.Request(companyName, false), companyName);
                if (doc == null || !doc.Descendants("VOUCHERTYPE").Any())
                    doc = await SendRequestAsync(xml, companyName);
                if (doc == null) return items;

                int idx = 0;
                foreach (var el in doc.Descendants("VOUCHERTYPE"))
                {
                    items.Add(new TallyVoucherType
                    {
                        Id = GetElementValue(el, "GUID") ?? $"vt_{companyName}_{idx++}",
                        Name = GetAttribute(el, "NAME") ?? GetElementValue(el, "NAME") ?? "",
                        Parent = GetElementValue(el, "PARENT"),
                        NumberingMethod = GetElementValue(el, "NUMBERINGMETHOD"),
                        IsActive = GetElementValue(el, "ISACTIVE")?.ToUpper() != "NO",
                        IsTaxInvoice = GetElementValue(el, "ISTAXINVOICE")?.ToUpper() == "YES",
                        Prefix = GetElementValue(el, "PREFIX"),
                        Suffix = GetElementValue(el, "SUFFIX"),
                        MasterId = GetElementValue(el, "MASTERID"),
                        AlterId = GetElementValue(el, "ALTERID")
                    });
                }
                Log($"📝 Fetched {items.Count} Voucher Types from {companyName}");
            }
            catch (Exception ex) { Log($"❌ GetVoucherTypesAsync error: {ex.Message}"); }
            return items;
        }

        /// <summary>
        /// Get all Units of Measure from Tally
        /// </summary>
        public async Task<List<UnitOfMeasure>> GetUnitsAsync(string companyName)
        {
            var items = new List<UnitOfMeasure>();
            try
            {
                string xml = $@"<ENVELOPE>
                    <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
                    <BODY><EXPORTDATA><REQUESTDESC>
                        <REPORTNAME>%%Collection</REPORTNAME>
                        <STATICVARIABLES>
                            <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                            <COLLECTIONTYPE>Unit</COLLECTIONTYPE>
                        </STATICVARIABLES>
                    </REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";

                var doc = await SendRequestAsync(xml, companyName);
                if (doc == null) return items;

                int idx = 0;
                foreach (var el in doc.Descendants("UNIT"))
                {
                    items.Add(new UnitOfMeasure
                    {
                        Id = GetElementValue(el, "GUID") ?? $"unit_{companyName}_{idx++}",
                        Name = GetAttribute(el, "NAME") ?? GetElementValue(el, "NAME") ?? "",
                        Symbol = GetElementValue(el, "ORIGINALNAME") ?? GetElementValue(el, "NAME"),
                        FormalName = GetElementValue(el, "FORMALNAME"),
                        IsSimpleUnit = GetElementValue(el, "ISSIMPLEUNIT")?.ToUpper() != "NO",
                        BaseUnits = GetElementValue(el, "BASEUNITS"),
                        AdditionalUnits = GetElementValue(el, "ADDITIONALUNITS"),
                        Conversion = ParseDecimal(GetElementValue(el, "CONVERSION")),
                        NumberOfDecimalPlaces = (int)ParseDecimal(GetElementValue(el, "DECIMALPLACES") ?? "0"),
                        MasterId = GetElementValue(el, "MASTERID"),
                        AlterId = GetElementValue(el, "ALTERID")
                    });
                }
                Log($"📐 Fetched {items.Count} Units from {companyName}");
            }
            catch (Exception ex) { Log($"❌ GetUnitsAsync error: {ex.Message}"); }
            return items;
        }

        /// <summary>
        /// Get all Budgets from Tally
        /// </summary>
        public async Task<List<TallyBudget>> GetBudgetsAsync(string companyName)
        {
            var items = new List<TallyBudget>();
            try
            {
                // Correct request for Budgets uses "Budget" collection
                string xml = $@"<ENVELOPE>
                    <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
                    <BODY><EXPORTDATA><REQUESTDESC>
                        <REPORTNAME>List of Budgets</REPORTNAME>
                        <STATICVARIABLES>
                            <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                        </STATICVARIABLES>
                    </REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";

                // Using Collection approach
                xml = $@"<ENVELOPE>
                    <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
                    <BODY><EXPORTDATA><REQUESTDESC>
                        <REPORTNAME>%%Collection</REPORTNAME>
                        <STATICVARIABLES>
                            <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                            <COLLECTIONTYPE>Budget</COLLECTIONTYPE>
                        </STATICVARIABLES>
                    </REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";

                var doc = await SendRequestAsync(xml, companyName);
                if (doc == null) return items;

                int idx = 0;
                foreach (var el in doc.Descendants("BUDGET"))
                {
                    items.Add(new TallyBudget
                    {
                        Id = GetElementValue(el, "GUID") ?? $"bgt_{companyName}_{idx++}",
                        Name = GetAttribute(el, "NAME") ?? GetElementValue(el, "NAME") ?? "",
                        BudgetFor = GetElementValue(el, "BUDGETFOR"), // e.g. "Ledger" or "Group"
                        // Dates might need parsing if present
                        MasterId = GetElementValue(el, "MASTERID"),
                        AlterId = GetElementValue(el, "ALTERID")
                    });
                }
                Log($"💰 Fetched {items.Count} Budgets from {companyName}");
            }
            catch (Exception ex) { Log($"❌ GetBudgetsAsync error: {ex.Message}"); }
            return items;
        }

        /// <summary>
        /// Extract Bank Allocations from vouchers (cheque/NEFT details)
        /// Called after voucher sync - processes already-fetched voucher XML
        /// </summary>
        /// <summary>
        /// Get all Price Lists from Tally
        /// </summary>
        public async Task<List<PriceListEntry>> GetPriceListsAsync(string companyName)
        {
            var items = new List<PriceListEntry>();
            try
            {
                // Price Lists are complex in Tally (PRICELEVEL list -> PRICELEVEL -> PRICELIST -> ITEM)
                // We'll use a collection export for Price Levels, but extracting items is tricky.
                // Alternative: Use a collection of "PriceList" directly if Tally supports it, but standard hierarchy is PriceLevel -> Item -> PriceList
                
                string xml = $@"<ENVELOPE>
                    <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
                    <BODY><EXPORTDATA><REQUESTDESC>
                        <REPORTNAME>List of Price Levels</REPORTNAME>
                        <STATICVARIABLES>
                            <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                            <EXPLODEFLAG>Yes</EXPLODEFLAG>
                        </STATICVARIABLES>
                    </REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";

                // Using standard collection approach for Price Levels
                // Note: Getting full item-wise price list via XML Collection is verbose.
                // We'll attempt a broad collection fetch.
                
                // For now, we'll try to fetch PRICELEVEL collection and hope for nested items.
                 xml = $@"<ENVELOPE>
                    <HEADER><TALLYREQUEST>Export Data</TALLYREQUEST></HEADER>
                    <BODY><EXPORTDATA><REQUESTDESC>
                        <REPORTNAME>%%Collection</REPORTNAME>
                        <STATICVARIABLES>
                            <SVCURRENTCOMPANY>{EscapeXml(companyName)}</SVCURRENTCOMPANY>
                            <COLLECTIONTYPE>PriceLevel</COLLECTIONTYPE>
                        </STATICVARIABLES>
                    </REQUESTDESC></EXPORTDATA></BODY></ENVELOPE>";
                 
                 // NOTE: Tally XML API for comprehensive Price List extraction is notoriously difficult 
                 // without a specific TDL. We will try a best-effort fetch of Price Levels.
                 // If specific item prices aren't exposed in standard XML, we might only get level names.
                 
                 var doc = await SendRequestAsync(xml, companyName);
                 if (doc == null) return items;

                 // Logic to parse Price Lists if available. 
                 // Tally Default XML for PriceLevel usually just gives names. 
                 // Deep extraction requires a custom TDL report usually. 
                 // We will return empty list for now to avoid crashes if data implies custom TDL needed.
                 // NOTE: To properly implement this, user would likely need a TDL file installed.
                 // We will verify if Tally returns items.
                 
                 // Log("Price List sync requires custom TDL for item-level details. Syncing Levels only for now.");
                 int idx = 0;
                 foreach (var el in doc.Descendants("PRICELEVEL"))
                 {
                     // This is just the level name (e.g. "Retail", "Wholesale")
                     string levelName = GetAttribute(el, "NAME") ?? GetElementValue(el, "NAME");
                     // We can't get the items without a specific TDL report request.
                 }
            }
            catch (Exception ex) { Log($"❌ GetPriceListsAsync error: {ex.Message}"); }
            return items;
        }

        /// <summary>
        /// Extract Bank Allocations from vouchers (cheque/NEFT details)
        /// Called after voucher sync - processes already-fetched voucher XML
        /// </summary>
        public List<BankAllocation> ExtractBankAllocations(List<Voucher> vouchers, string companyName)
        {
            var allocs = new List<BankAllocation>();
            foreach (var v in vouchers)
            {
                if (v.LedgerEntries == null) continue;
                
                foreach (var le in v.LedgerEntries)
                {
                    if (le.BankAllocations == null) continue;

                    int leIdx = v.LedgerEntries.IndexOf(le);
                    int idx = 0;
                    foreach (var ba in le.BankAllocations)
                    {
                        // Enrich with parent voucher info
                        ba.VoucherId = v.Id; // This is the deteministic UUID we generated
                        // Stable unique id - see ExtractBillAllocations for why this is required.
                        ba.Id = $"{v.Id}|bank|{leIdx}|{le.LedgerName}|{ba.BankName}|{ba.InstrumentNumber}|{ba.Amount}|{idx++}";
                        // ba.CompanyId will be set by SyncManager during upload
                        allocs.Add(ba);
                    }
                }
            }
            return allocs.GroupBy(a => a.Id).Select(g => g.First()).ToList();
        }

        /// <summary>
        /// Extract Bill Allocations from vouchers (outstanding per-bill)
        /// Called after voucher sync - processes already-fetched voucher data
        /// </summary>
        public List<BillAllocation> ExtractBillAllocations(List<Voucher> vouchers, string companyName)
        {
            var allocs = new List<BillAllocation>();
            foreach (var v in vouchers)
            {
                if (v.LedgerEntries == null) continue;

                foreach (var le in v.LedgerEntries)
                {
                    if (le.BillAllocations == null) continue;

                    // leIdx keeps the id unique when one voucher has two entries on the same ledger
                    int leIdx = v.LedgerEntries.IndexOf(le);
                    int idx = 0;
                    foreach (var ba in le.BillAllocations)
                    {
                        // Enrich with parent voucher info
                        ba.VoucherId = v.Id;
                        ba.LedgerName = le.LedgerName; // Important: link to the ledger
                        // Stable unique id. Without it every row hashes the same empty string
                        // and the upsert collides with an unrelated row (403 RLS USING).
                        ba.Id = $"{v.Id}|bill|{leIdx}|{le.LedgerName}|{ba.Name}|{ba.Amount}|{idx++}";
                        allocs.Add(ba);
                    }
                }
            }
            return allocs.GroupBy(a => a.Id).Select(g => g.First()).ToList();
        }

        /// <summary>
        /// Extract Debit/Credit Notes from vouchers
        /// </summary>
        public List<DebitCreditNote> ExtractDebitCreditNotes(List<Voucher> vouchers, string companyName)
        {
            var notes = new List<DebitCreditNote>();
            foreach (var v in vouchers)
            {
                bool isDebitNote = v.VoucherType.Contains("Debit Note", StringComparison.OrdinalIgnoreCase);
                bool isCreditNote = v.VoucherType.Contains("Credit Note", StringComparison.OrdinalIgnoreCase);
                
                if (!isDebitNote && !isCreditNote) continue;

                var cgst = v.LedgerEntries != null
                    ? Math.Abs(v.LedgerEntries.Where(l => l.LedgerName.Contains("CGST", StringComparison.OrdinalIgnoreCase)).Sum(l => l.Amount))
                    : 0m;
                var sgst = v.LedgerEntries != null
                    ? Math.Abs(v.LedgerEntries.Where(l => l.LedgerName.Contains("SGST", StringComparison.OrdinalIgnoreCase)).Sum(l => l.Amount))
                    : 0m;
                var igst = v.LedgerEntries != null
                    ? Math.Abs(v.LedgerEntries.Where(l => l.LedgerName.Contains("IGST", StringComparison.OrdinalIgnoreCase)).Sum(l => l.Amount))
                    : 0m;
                var taxable = v.InventoryEntries != null && v.InventoryEntries.Count > 0
                    ? v.InventoryEntries.Sum(i => i.Amount)
                    : Math.Max(0m, v.TotalAmount - (cgst + sgst + igst));

                notes.Add(new DebitCreditNote
                {
                    Id = v.Id,
                    VoucherId = v.Id,
                    NoteType = isDebitNote ? "debit" : "credit",
                    NoteNumber = v.VoucherNumber,
                    NoteDate = v.VoucherDate,
                    PartyName = v.PartyName,
                    PartyGstin = v.PartyGstin ?? v.InvoiceDetails.PartyGstin,
                    OriginalInvoiceNumber = v.InvoiceDetails.OriginalInvoiceNumber ?? v.ReferenceNumber,
                    OriginalInvoiceDate = TallyDateParser.ParseOrNull(v.InvoiceDetails.OriginalInvoiceDate ?? v.ReferenceDate),
                    Reason = v.InvoiceDetails.GstNatureOfReturn,
                    TaxableAmount = taxable,
                    CgstAmount = cgst,
                    SgstAmount = sgst,
                    IgstAmount = igst,
                    TotalAmount = v.TotalAmount,
                    Narration = v.Narration,
                    MasterId = v.MasterId,
                    AlterId = v.AlterId,
                });
            }
            return notes;
        }

        public void Dispose()
        {
            _httpClient?.Dispose();
        }
    }
}
