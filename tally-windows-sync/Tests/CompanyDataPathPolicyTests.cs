using System;
using System.Collections.Generic;
using System.IO;
using TallySyncApp.Models;
using TallySyncApp.Services;

namespace TallySyncApp.Tests;

public class CompanyDataPathPolicyTests : IDisposable
{
    private readonly string _mappingDbPath;
    private readonly string _journalDbPath;
    private readonly CompanyMappingStore _store;
    private readonly VoucherBatchJournal _journal;

    public CompanyDataPathPolicyTests()
    {
        string trustedBase = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "SyncoraOracle");
        Directory.CreateDirectory(trustedBase);
        _mappingDbPath = Path.Combine(trustedBase, $"test_path_policy_{Guid.NewGuid():N}.db");
        _journalDbPath = Path.Combine(trustedBase, $"test_journal_reset_{Guid.NewGuid():N}.db");
        _store = new CompanyMappingStore(_mappingDbPath);
        _journal = new VoucherBatchJournal(_journalDbPath);
    }

    public void Dispose()
    {
        _store.Dispose();
        _journal.Dispose();
        foreach (var path in new[]
                 {
                     _mappingDbPath, _mappingDbPath + "-wal", _mappingDbPath + "-shm",
                     _journalDbPath, _journalDbPath + "-wal", _journalDbPath + "-shm"
                 })
        {
            try { File.Delete(path); } catch { }
        }
    }

    [Fact]
    public void NormalizeDataPath_HandlesFixedUsbAndUncPaths()
    {
        Assert.Equal("", CompanyDataPathPolicy.NormalizeDataPath(null));
        Assert.Equal("", CompanyDataPathPolicy.NormalizeDataPath("   "));
        Assert.Equal(@"C:\Users\Public\TallyPrime\data\100001",
            CompanyDataPathPolicy.NormalizeDataPath(@" C:/Users/Public/TallyPrime/data/100001/ "));
        Assert.Equal(@"E:\", CompanyDataPathPolicy.NormalizeDataPath(@"E:"));
        Assert.Equal(@"E:\TallyBackup\100001",
            CompanyDataPathPolicy.NormalizeDataPath(@"E:\TallyBackup\\100001\"));
        Assert.Equal(@"\\SERVER\TallyData\100001",
            CompanyDataPathPolicy.NormalizeDataPath(@"\\SERVER\TallyData\100001\"));
    }

    [Fact]
    public void BuildCompanyFolderPath_CombinesBaseAndCompanyNumberWithoutDuplicating()
    {
        Assert.Equal(@"C:\Users\Public\TallyPrime\data\100001",
            CompanyDataPathPolicy.BuildCompanyFolderPath(null, @"C:\Users\Public\TallyPrime\data", null, " 100001 "));
        Assert.Equal(@"C:\Users\Public\TallyPrime\data\100001",
            CompanyDataPathPolicy.BuildCompanyFolderPath(null, @"C:\Users\Public\TallyPrime\data\100001", null, "100001"));
        Assert.Equal(@"E:\100001",
            CompanyDataPathPolicy.BuildCompanyFolderPath(null, @"E:\", null, "100001"));
        Assert.Equal(@"\\SRV\Data\100001",
            CompanyDataPathPolicy.BuildCompanyFolderPath(null, null, @"\\SRV\Data", "100001"));
        Assert.Equal("", CompanyDataPathPolicy.BuildCompanyFolderPath(null, "", null, "100001"));
    }

    [Fact]
    public void DetectDriveKindAndFormat_ClassifiesFixedRemovableAndNetwork()
    {
        DriveType Resolver(string root) => root.ToUpperInvariant() switch
        {
            @"C:\" => DriveType.Fixed,
            @"E:\" => DriveType.Removable,
            @"Z:\" => DriveType.Network,
            _ => DriveType.Unknown,
        };

        Assert.Equal(DataPathDriveKind.LocalFixed, CompanyDataPathPolicy.DetectDriveKind(@"C:\Tally\100001", Resolver));
        Assert.Equal(@"C:\Tally\100001", CompanyDataPathPolicy.FormatPathForDisplay(@"C:\Tally\100001", Resolver));

        Assert.Equal(DataPathDriveKind.RemovableUsb, CompanyDataPathPolicy.DetectDriveKind(@"E:\Tally\100001", Resolver));
        Assert.Equal(@"E:\Tally\100001 (USB)", CompanyDataPathPolicy.FormatPathForDisplay(@"E:\Tally\100001\", Resolver));

        Assert.Equal(DataPathDriveKind.NetworkShare, CompanyDataPathPolicy.DetectDriveKind(@"\\SERVER\Tally\100001", Resolver));
        Assert.Equal(@"\\SERVER\Tally\100001 (Network)", CompanyDataPathPolicy.FormatPathForDisplay(@"\\SERVER\Tally\100001\", Resolver));

        Assert.Equal(DataPathDriveKind.NetworkShare, CompanyDataPathPolicy.DetectDriveKind(@"Z:\Tally\100001", Resolver));
        Assert.Equal(@"Z:\Tally\100001 (Network)", CompanyDataPathPolicy.FormatPathForDisplay(@"Z:\Tally\100001", Resolver));
    }

    [Fact]
    public void EvaluatePathChange_CoversSamePathLegacyAdoptSwitchAndOlderBackupGuard()
    {
        // Same path (slash/case normalization)
        var same = CompanyDataPathPolicy.EvaluatePathChange(
            @"C:\Tally\Data\100001",
            @"c:/tally/data/100001/",
            new DateTime(2026, 7, 1),
            new DateTime(2026, 7, 1));
        Assert.Equal(DataPathDecision.SamePath, same.Decision);

        // Existing company with legacy empty path ("") -> adopts silently without resync
        var adopt = CompanyDataPathPolicy.EvaluatePathChange(
            "",
            @"C:\Users\Public\TallyPrime\data\100001",
            new DateTime(2026, 7, 1),
            new DateTime(2026, 7, 1));
        Assert.Equal(DataPathDecision.AdoptInitialOrLegacyPath, adopt.Decision);
        Assert.Equal(@"C:\Users\Public\TallyPrime\data\100001", adopt.NormalizedCurrentPath);

        // Pen drive copy with newer/equal voucher date -> auto-switch
        var switchUsb = CompanyDataPathPolicy.EvaluatePathChange(
            @"C:\Users\Public\TallyPrime\data\100001",
            @"E:\TallyLive\100001",
            new DateTime(2026, 7, 1),
            new DateTime(2026, 7, 5),
            _ => DriveType.Removable);
        Assert.Equal(DataPathDecision.AutoSwitchNewerOrEqualPath, switchUsb.Decision);
        Assert.Equal(DataPathDriveKind.RemovableUsb, switchUsb.DriveKind);

        // Older pen drive backup -> prompts before overwriting newer cloud data
        var olderUsb = CompanyDataPathPolicy.EvaluatePathChange(
            @"C:\Users\Public\TallyPrime\data\100001",
            @"E:\OldBackup\100001",
            new DateTime(2026, 7, 5),
            new DateTime(2026, 6, 15),
            _ => DriveType.Removable);
        Assert.Equal(DataPathDecision.PromptOlderDataPath, olderUsb.Decision);

        // Cloud has vouchers but open copy has no last voucher date -> prompts safely
        var emptyCopy = CompanyDataPathPolicy.EvaluatePathChange(
            @"C:\Users\Public\TallyPrime\data\100001",
            @"D:\BlankCopy\100001",
            new DateTime(2026, 7, 5),
            null);
        Assert.Equal(DataPathDecision.PromptOlderDataPath, emptyCopy.Decision);
    }

    [Fact]
    public void MappingStore_AdoptLegacySwitchAndPruneWorkWithoutBreakingExistingId()
    {
        const string owner = "owner-1";
        const string canonicalId = "11111111-1111-1111-1111-111111111111";
        const string staleId = "22222222-2222-2222-2222-222222222222";
        const string guid = "1678a8ac-2a68-43e8-b044-54d95352050f";

        Assert.True(_store.Save(new CompanyIdentityMap
        {
            SupabaseCompanyId = canonicalId,
            TallyGuid = guid,
            DataPath = "",
            SourceId = "LEGACY_SRC",
            OwnerId = owner,
            RegisteredAt = DateTime.UtcNow.AddDays(-5),
            IsActive = true,
            ConfirmationState = "pending"
        }));
        Assert.True(_store.Save(new CompanyIdentityMap
        {
            SupabaseCompanyId = staleId,
            TallyGuid = guid,
            DataPath = "",
            SourceId = "LEGACY_STALE_SRC",
            OwnerId = owner,
            RegisteredAt = DateTime.UtcNow.AddDays(-1),
            IsActive = true,
            ConfirmationState = "pending"
        }));

        // 1. Prune duplicate stale ID, keeping canonicalId intact
        int pruned = _store.PruneStaleMappingsForGuid(owner, guid, canonicalId);
        Assert.Equal(1, pruned);
        var afterPrune = _store.GetByGuid(owner, guid);
        Assert.Single(afterPrune);
        Assert.Equal(canonicalId, afterPrune[0].SupabaseCompanyId);

        // 2. Adopt real local folder in place of legacy empty path
        Assert.True(_store.AdoptLegacyEmptyPath(owner, canonicalId, guid, @"C:\Tally\100001", "SRC_LOCAL"));
        var adopted = _store.GetActiveMappingByGuid(owner, guid);
        Assert.NotNull(adopted);
        Assert.Equal(canonicalId, adopted!.SupabaseCompanyId);
        Assert.Equal(@"C:\Tally\100001", adopted.DataPath);
        Assert.Equal("SRC_LOCAL", adopted.SourceId);

        // 3. Switch active path to pen drive copy; old path becomes inactive, new path becomes active & confirmed
        Assert.True(_store.SwitchActivePath(owner, canonicalId, guid, @"E:\PenDrive\100001", "SRC_USB", confirmed: true));
        var all = _store.GetByGuid(owner, guid);
        Assert.Equal(2, all.Count);
        var active = _store.GetActiveMappingByGuid(owner, guid);
        Assert.NotNull(active);
        Assert.Equal(@"E:\PenDrive\100001", active!.DataPath);
        Assert.Equal("confirmed", active.ConfirmationState);
        Assert.Contains(all, m => m.DataPath == @"C:\Tally\100001" && !m.IsActive);
    }

    [Fact]
    public void VoucherBatchJournal_ResetCheckpointClearsOnlyTargetCompany()
    {
        const string owner = "owner-1";
        const string compA = "comp-a";
        const string compB = "comp-b";

        _journal.EnsureCheckpoint(owner, compA, 420);
        _journal.Enqueue(owner, compA, new List<VoucherBatchPayload> { new("[{\"id\":\"v1\"}]", 425) });
        _journal.EnsureCheckpoint(owner, compB, 900);

        _journal.ResetCheckpoint(owner, compA);

        Assert.Null(_journal.GetCheckpoint(owner, compA));
        Assert.Null(_journal.GetNext(owner, compA));
        Assert.Equal(900, _journal.GetCheckpoint(owner, compB));
    }

    [Fact]
    public void BuildCompanyFolderPath_PrefersVarCurrentPathOverSysInfoCurrentPath()
    {
        // Even when $$SysInfo:CurrentPath returns tally.ini's D:\Tally.ERP9\Data,
        // ##SVCurrentPath (G:\MyCompany) must win.
        var path = CompanyDataPathPolicy.BuildCompanyFolderPath(
            null,
            @"D:\Tally.ERP9\Data",
            @"G:\MyCompany",
            "10000");

        Assert.Equal(@"G:\MyCompany\10000", path);
    }

    [Fact]
    public void MgsUsbDestinationPreservesBothPaddedDirectoryNames()
    {
        var path = CompanyDataPathPolicy.ResolveBestCompanyFolderPath(
            null, @"G:\010000\010000", @"G:\010000", @"D:\Tally.ERP9\Data", "10000");
        Assert.Equal(@"G:\010000\010000", path);

        var paths = new[] { @"G:\010000\010000\Manager.900" };
        var handles = TallyProcessHandleResolver.ExtractCompanyFoldersFromFilePaths(paths);
        Assert.Equal(path, handles["10000"]);
        Assert.Empty(TallyProcessHandleResolver.ExtractCompanyFoldersFromFilePaths(
            new[] { paths[0], @"D:\Tally.ERP9\Data\10000\Manager.900" }));
    }

    [Fact]
    public void ResolveBestCompanyFolderPath_PrefersOsHandleOverTdlDefaults()
    {
        var path = CompanyDataPathPolicy.ResolveBestCompanyFolderPath(
            @"G:\Live\10000",
            null,
            @"D:\Tally.ERP9\Data",
            @"D:\Tally.ERP9\Data",
            "10000");

        Assert.Equal(@"G:\Live\10000", path);
    }

    [Fact]
    public void TallyProcessHandleResolver_ExtractsUniqueCompanyFoldersAndSkipsAmbiguous()
    {
        var paths = new[]
        {
            @"\\?\G:\TallyG\10000\Manager.900",
            @"\\?\G:\TallyG\10000\CmpSave.900",
            @"E:\Backup\10001\Company.900",
            @"\\?\UNC\SERVER\Share\10002\Manager.tsf",
            // Ambiguous: 10003 open in two folders simultaneously -> omitted cleanly
            @"D:\Copy1\10003\Manager.900",
            @"G:\Copy2\10003\Manager.900",
            // Non-Tally or non-numeric folder ignored
            @"C:\Program Files\TallyPrime\tallyapp.dat",
            @"C:\Temp\logs\debug.900",
        };

        var map = TallyProcessHandleResolver.ExtractCompanyFoldersFromFilePaths(paths);

        Assert.Equal(@"G:\TallyG\10000", map["10000"]);
        Assert.Equal(@"E:\Backup\10001", map["10001"]);
        Assert.Equal(@"\\SERVER\Share\10002", map["10002"]);
        Assert.False(map.ContainsKey("10003"));
        Assert.Equal(3, map.Count);
    }

    [Fact]
    public void CompanyCardMerger_OpenCompanyWithoutVerifiedPathDoesNotReuseStalePath()
    {
        var prevCards = new[]
        {
            new CompanyCardItem
            {
                CompanyId = "cid-mgs",
                Name = "Mgs",
                DataPath = @"D:\Tally.ERP9\Data\10000",
                IsOpenInTally = false,
            }
        };
        var openCompanies = new[]
        {
            new Company
            {
                Id = "cid-mgs",
                Name = "Mgs",
                TallyGuid = "guid-mgs",
                DataPath = "",
            }
        };

        var cards = CompanyCardMerger.BuildCards(
            openCompanies,
            Array.Empty<CloudCompanySummary>(),
            Array.Empty<CloudSyncHistoryEntry>(),
            Array.Empty<(string, string, string, int)>(),
            prevCards);

        var card = Assert.Single(cards);
        Assert.True(card.IsOpenInTally);
        Assert.Equal("Folder path unverified", card.DataPath);
    }
}
