using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using TallySyncApp.Models;

namespace TallySyncApp.Services;

/// <summary>
/// Tracks uploaded ledger master snapshots per company so incremental syncs detect and upload
/// party updates (such as phone numbers, balances, GSTIN, address) even when cloud ALTERIDs
/// are higher than Tally's current master ALTERIDs.
/// </summary>
public sealed class LedgerSyncTracker
{
    private readonly object _lock = new();
    private readonly Dictionary<string, Dictionary<string, string>> _snapshots = new(StringComparer.OrdinalIgnoreCase);

    public List<Ledger> SelectLedgersToUpload(string companyId, IReadOnlyList<Ledger> currentLedgers, bool forceAll)
    {
        if (currentLedgers == null || currentLedgers.Count == 0)
            return new List<Ledger>();

        if (forceAll || string.IsNullOrWhiteSpace(companyId))
            return currentLedgers.ToList();

        lock (_lock)
        {
            if (!_snapshots.TryGetValue(companyId, out var previous))
                return currentLedgers.ToList();

            var changed = new List<Ledger>();
            foreach (var ledger in currentLedgers)
            {
                var key = SnapshotKey(ledger);
                var fingerprint = ComputeFingerprint(ledger);
                if (!previous.TryGetValue(key, out var priorFingerprint) ||
                    !string.Equals(priorFingerprint, fingerprint, StringComparison.Ordinal))
                {
                    changed.Add(ledger);
                }
            }
            return changed;
        }
    }

    public void MarkUploaded(string companyId, IReadOnlyList<Ledger> currentLedgers)
    {
        if (string.IsNullOrWhiteSpace(companyId) || currentLedgers == null)
            return;

        var next = new Dictionary<string, string>(currentLedgers.Count, StringComparer.OrdinalIgnoreCase);
        foreach (var ledger in currentLedgers)
        {
            next[SnapshotKey(ledger)] = ComputeFingerprint(ledger);
        }

        lock (_lock)
        {
            _snapshots[companyId] = next;
        }
    }

    public void Clear(string companyId)
    {
        if (string.IsNullOrWhiteSpace(companyId))
            return;

        lock (_lock)
        {
            _snapshots.Remove(companyId);
        }
    }

    private static string SnapshotKey(Ledger ledger) =>
        !string.IsNullOrWhiteSpace(ledger.Id)
            ? ledger.Id.Trim()
            : $"{ledger.MasterId?.Trim()}|{ledger.Name?.Trim()}";

    internal static string ComputeFingerprint(Ledger ledger)
    {
        var detailsPart = ledger.PartyDetails == null || ledger.PartyDetails.Count == 0
            ? string.Empty
            : string.Join(";", ledger.PartyDetails.OrderBy(kv => kv.Key, StringComparer.Ordinal)
                .Select(kv => $"{kv.Key}={kv.Value}"));
        return string.Join("\u001F",
            ledger.Name?.Trim() ?? string.Empty,
            ledger.Alias?.Trim() ?? string.Empty,
            ledger.ParentGroup?.Trim() ?? string.Empty,
            ledger.LedgerGroup?.Trim() ?? string.Empty,
            ledger.OpeningBalance.ToString("0.####", CultureInfo.InvariantCulture),
            ledger.ClosingBalance.ToString("0.####", CultureInfo.InvariantCulture),
            ledger.CreditPeriod?.ToString(CultureInfo.InvariantCulture) ?? string.Empty,
            ledger.CreditLimit?.ToString("0.####", CultureInfo.InvariantCulture) ?? string.Empty,
            ledger.Phone?.Trim() ?? string.Empty,
            ledger.Email?.Trim() ?? string.Empty,
            ledger.Gstin?.Trim() ?? string.Empty,
            ledger.Pan?.Trim() ?? string.Empty,
            ledger.Address?.Trim() ?? string.Empty,
            ledger.MasterId?.Trim() ?? string.Empty,
            ledger.AlterId?.Trim() ?? string.Empty,
            detailsPart);
    }
}
