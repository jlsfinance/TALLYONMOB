using System.IO;
using Newtonsoft.Json.Linq;
using TallySyncApp.Models;

namespace TallySyncApp.Services;

public partial class TallyConnector
{
    internal async Task<HashSet<string>> ReadPilotMasterNamesAsync(PilotMasterCollection master, string company)
    {
        var response = await SendRequestAsync(master.Request(company, namesOnly: true), company);
        return master.ReadNames(response);
    }

    internal async Task<List<Dictionary<string, object>>> ReadPilotMastersAsync(
        PilotMasterCollection master, string company, IReadOnlySet<string> names)
    {
        var response = await SendRequestAsync(master.Request(company, namesOnly: false), company);
        return master.ReadRows(response, names);
    }
}

public partial class ApiClient
{
    internal async Task VerifyPilotSourceAsync(Company company)
    {
        if (!Guid.TryParse(_ownerId, out _) || string.IsNullOrEmpty(_userToken) ||
            !string.Equals(_ownerId, App.AuthService?.CurrentSession?.UserId, StringComparison.OrdinalIgnoreCase) ||
            !Guid.TryParse(company.TallyGuid, out var guid) ||
            !string.Equals(company.Name, "Mgs", StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(CompanyDataPathPolicy.NormalizeDataPath(company.DataPath), PilotMasterCollection.Folder, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Open the confirmed G-drive Mgs company and sign in to its owner account.");

        AddAuthHeader();
        var id = PilotMasterCollection.CompanyId;
        var query = $"company_identities?owner_id=eq.{_ownerId}&supabase_company_id=eq.{id}&is_active=eq.true&select=tally_guid,data_path";
        var identities = await ReadCompanyIdentityRowsAsync(query);
        if (identities.Count != 1 || !Guid.TryParse((string?)identities[0]["tally_guid"], out var active) || active != guid ||
            !string.Equals(CompanyDataPathPolicy.NormalizeDataPath((string?)identities[0]["data_path"]), PilotMasterCollection.Folder, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("The active cloud folder or Tally company identity does not match Mgs.");
    }

    private async Task<Dictionary<string, string>> ReadPilotKeysAsync(string table, CancellationToken token)
    {
        var result = new Dictionary<string, string>(StringComparer.Ordinal);
        const int pageSize = 100;
        for (int offset = 0; ; )
        {
            // A server can cap the page size. Continue until an explicitly empty page.
            string url = $"{_supabaseUrl}/rest/v1/{table}?company_id=eq.{PilotMasterCollection.CompanyId}&owner_id=eq.{_ownerId}&select=id,name&order=id&offset={offset}&limit={pageSize}";
            var page = JArray.Parse(await _httpClient.GetStringAsync(url, token));
            foreach (var row in page) result.Add((string)row["name"]!, (string)row["id"]!);
            if (page.Count == 0) return result;
            offset += page.Count;
        }
    }

    internal async Task<int> SavePilotMastersAsync(PilotMasterCollection master, List<Dictionary<string, object>> rows, CancellationToken token)
    {
        var existing = await ReadPilotKeysAsync(master.Table, token);
        var names = rows.Select(r => (string)r["name"]).ToHashSet(StringComparer.Ordinal);
        if (existing.Keys.Except(names).Any())
            throw new InvalidDataException($"{master.Type}: cloud has names absent from the Tally export. Review before syncing.");
        foreach (var row in rows)
        {
            var name = (string)row["name"];
            row["company_id"] = PilotMasterCollection.CompanyId;
            row["owner_id"] = _ownerId!;
            row["id"] = existing.TryGetValue(name, out var key) ? key :
                GenerateDeterministicGuid($"{PilotMasterCollection.CompanyId}|{master.Table}|{name}").ToString();
        }

        // PostgREST requires identical JSON keys within each batch. Avoid synthesising
        // defaults for optional fields that Tally has omitted.
        foreach (var shape in rows.GroupBy(r => string.Join(",", r.Keys.OrderBy(k => k, StringComparer.Ordinal))))
        foreach (var batch in shape.Chunk(100))
        {
            token.ThrowIfCancellationRequested();
            var result = await UpsertAsync<object>(master.Table, batch, "id");
            if (!result.Success) throw new InvalidOperationException($"{master.Type}: {result.Error}");
        }

        var saved = await ReadPilotKeysAsync(master.Table, token);
        if (!names.SetEquals(saved.Keys) || rows.Any(r => saved[(string)r["name"]] != (string)r["id"]))
            throw new InvalidDataException($"{master.Type}: cloud names or identities changed during verification.");
        return saved.Count;
    }

    internal Task<long> CountActivePilotRowsAsync(string table, CancellationToken token)
    {
        var reader = new CloudSyncReader(_httpClient, _supabaseUrl, _ownerId!);
        return reader.CountAsync($"{table}?company_id=eq.{PilotMasterCollection.CompanyId}&owner_id=eq.{_ownerId}&is_deleted=not.is.true&select=id&limit=1", token);
    }
}

public partial class SyncManager
{
    public Task RunMasterPilotAsync() => RunSyncAsync(isManual: true, masterPilotOnly: true);

    private async Task<int> SyncPilotMastersAsync(Company company, CancellationToken token)
    {
        var verified = 0;
        foreach (var master in PilotMasterCollection.Masters)
        {
            token.ThrowIfCancellationRequested();
            var current = (await GetOpenCompaniesAsync()).SingleOrDefault(c => c.Name.Equals(company.Name, StringComparison.OrdinalIgnoreCase));
            if (current == null || !string.Equals(current.TallyGuid, company.TallyGuid, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("The open Tally company changed.");
            await _apiClient!.VerifyPilotSourceAsync(current);
            var names = await _tallyConnector!.ReadPilotMasterNamesAsync(master, company.Name);
            var count = names.Count;
            var rows = await _tallyConnector.ReadPilotMastersAsync(master, company.Name, names);
            AddLog($"{master.Type}: Tally {count}, read {rows.Count}. Verifying cloud...");
            // Verify the source again after the export and before uploading it.
            current = (await GetOpenCompaniesAsync()).SingleOrDefault(c => c.Name.Equals(company.Name, StringComparison.OrdinalIgnoreCase));
            if (current == null) throw new InvalidOperationException("Mgs closed during export.");
            await _apiClient.VerifyPilotSourceAsync(current);
            var saved = await _apiClient.SavePilotMastersAsync(master, rows, token);
            string summary = $"{master.Type}: Tally {count}, read {rows.Count}, cloud verified {saved}.";
            SyncLogger.Log(summary);
            AddLog(summary);
            verified += saved;
        }
        return verified;
    }

    private async Task RunMasterPilotOnlyAsync(CancellationToken token)
    {
        var company = (await GetOpenCompaniesAsync()).SingleOrDefault(c => c.Name.Equals("Mgs", StringComparison.OrdinalIgnoreCase))
            ?? throw new InvalidOperationException("Open Mgs in Tally to run the pilot.");
        await SyncPilotMastersAsync(company, token);
        var differences = new List<string>();
        foreach (var type in new[] { new PilotMasterCollection("ledgers", "Ledger", ""), new PilotMasterCollection("stock_items", "Stock Item", "") })
        {
            token.ThrowIfCancellationRequested();
            var tally = (await _tallyConnector!.ReadPilotMasterNamesAsync(type, company.Name)).Count;
            var cloud = await _apiClient!.CountActivePilotRowsAsync(type.Table, token);
            AddLog($"{type.Type} count audit: Tally {tally}, active cloud {cloud}.");
            if (tally != cloud) differences.Add($"{type.Type} (Tally {tally}, cloud {cloud})");
        }
        if (differences.Count > 0)
            UpdateStatus(SyncState.Error, "Masters verified. Count differences require review.", string.Join(", ", differences));
        else UpdateStatus(SyncState.Completed, "Mgs masters verified");
    }
}
