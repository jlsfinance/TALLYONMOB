using System.Net.Http;
using System.Text;
using System.Xml.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace TallySyncApp.Services;

internal static class TallyProbe
{
    private const string Query = """<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>SyncoraPing</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="SyncoraPing"><TYPE>Company</TYPE><FETCH>NAME</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>""";

    internal static async Task<(bool Success,string? Message)> CheckAsync(HttpClient client,string url)
    {
        using var timeout = new CancellationTokenSource(8000);
        try
        {
            using var body = new StringContent(Query, Encoding.UTF8, "text/xml");
            using var response = await client.PostAsync(url, body, timeout.Token);
            if (!response.IsSuccessStatusCode)
                return (false, $"{url} returned HTTP {(int)response.StatusCode}. Check the Tally server address.");
            var xml = await response.Content.ReadAsStringAsync(timeout.Token);
            var root = XDocument.Parse(TallyFastExtractor.SanitizeXml(xml)).Root;
            if (root?.Name.LocalName == "ENVELOPE" && root.Element("HEADER")?.Element("STATUS")?.Value.Trim() == "1"
                && root.Element("BODY")?.Element("DATA")?.Element("COLLECTION") != null)
                return (true, $"Connected to {url}");
            return (false, $"No valid Tally company collection from {url}. Check server settings and access.");
        }
        catch (System.OperationCanceledException)
        {
            return (false, $"Tally at {url} did not respond within 8 seconds. Check if Tally is busy and retry.");
        }
        catch (HttpRequestException)
        {
            return (false, $"Cannot reach {url}. Check Tally HTTP server mode and match the Connector host and port.");
        }
        catch (System.Xml.XmlException)
        {
            return (false, $"Invalid XML from {url}. Check the Tally server address.");
        }
        catch (System.UriFormatException)
        {
            return (false, "Invalid Tally host or port. Check Connector settings.");
        }
    }
}
