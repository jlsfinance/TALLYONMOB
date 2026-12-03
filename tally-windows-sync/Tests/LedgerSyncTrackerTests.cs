using TallySyncApp.Models;
using TallySyncApp.Services;

namespace TallySyncApp.Tests;

public class LedgerSyncTrackerTests
{
    private static Ledger MakeLedger(
        string id,
        string name,
        string? phone = null,
        decimal closingBalance = 0m,
        string? address = null,
        string alterId = "100") => new()
    {
        Id = id,
        Name = name,
        ParentGroup = "Sundry Debtors",
        LedgerGroup = "Sundry Debtors",
        OpeningBalance = 0m,
        ClosingBalance = closingBalance,
        Phone = phone,
        Email = "party@example.com",
        Gstin = "27AABCU9603R1ZM",
        Pan = "AABCU9603R",
        Address = address,
        MasterId = "10",
        AlterId = alterId,
    };

    [Fact]
    public void FirstCycleUploadsAllLedgersEvenWhenAlterIdIsBelowStaleCloudMax()
    {
        var tracker = new LedgerSyncTracker();
        var ledgers = new[]
        {
            MakeLedger("guid-1", "Narpat Kalu Ji Wada", phone: "9660554010", alterId: "18522"),
            MakeLedger("guid-2", "Party Two", phone: null, alterId: "18500"),
        };

        var selected = tracker.SelectLedgersToUpload("comp-mgs", ledgers, forceAll: false);

        Assert.Equal(2, selected.Count);
    }

    [Fact]
    public void SecondCycleWithUnchangedLedgersUploadsNothing()
    {
        var tracker = new LedgerSyncTracker();
        var ledgers = new[]
        {
            MakeLedger("guid-1", "Party One", phone: "9876543210", closingBalance: 500m, alterId: "10"),
        };

        var first = tracker.SelectLedgersToUpload("comp-mgs", ledgers, forceAll: false);
        Assert.Single(first);
        tracker.MarkUploaded("comp-mgs", ledgers);

        var second = tracker.SelectLedgersToUpload("comp-mgs", ledgers, forceAll: false);
        Assert.Empty(second);
    }

    [Fact]
    public void PhoneBalanceAddressAndNewLedgerChangesUploadEvenWithoutAlterIdBump()
    {
        var tracker = new LedgerSyncTracker();
        var initial = new[]
        {
            MakeLedger("guid-1", "Party A", phone: null, closingBalance: 100m, address: "Old Addr", alterId: "100"),
            MakeLedger("guid-2", "Party B", phone: "9999988888", closingBalance: 200m, address: "Same", alterId: "101"),
            MakeLedger("guid-3", "Party C", phone: "8888877777", closingBalance: 300m, address: "Addr C", alterId: "102"),
            MakeLedger("guid-4", "Party D", phone: "7777766666", closingBalance: 400m, address: "Old", alterId: "103"),
        };

        tracker.SelectLedgersToUpload("comp-mgs", initial, forceAll: false);
        tracker.MarkUploaded("comp-mgs", initial);

        var updated = new[]
        {
            MakeLedger("guid-1", "Party A", phone: "9413821007", closingBalance: 100m, address: "Old Addr", alterId: "100"), // phone added
            MakeLedger("guid-2", "Party B", phone: "9999988888", closingBalance: 200m, address: "Same", alterId: "101"), // unchanged
            MakeLedger("guid-3", "Party C", phone: null, closingBalance: 350m, address: "Addr C", alterId: "102"), // phone cleared & balance changed
            MakeLedger("guid-4", "Party D", phone: "7777766666", closingBalance: 400m, address: "New City", alterId: "103"), // address changed
            MakeLedger("guid-5", "Party E", phone: "9111122222", closingBalance: 0m, address: "Fresh", alterId: "104"), // new ledger
        };

        var toUpload = tracker.SelectLedgersToUpload("comp-mgs", updated, forceAll: false);

        Assert.Equal(4, toUpload.Count);
        Assert.DoesNotContain(toUpload, l => l.Id == "guid-2");
        Assert.Contains(toUpload, l => l.Id == "guid-1");
        Assert.Contains(toUpload, l => l.Id == "guid-3");
        Assert.Contains(toUpload, l => l.Id == "guid-4");
        Assert.Contains(toUpload, l => l.Id == "guid-5");
    }

    [Fact]
    public void ForceAllOrClearResetsSnapshotAndUploadsAllLedgersAgain()
    {
        var tracker = new LedgerSyncTracker();
        var ledgers = new[]
        {
            MakeLedger("guid-1", "Party One", phone: "9876543210"),
            MakeLedger("guid-2", "Party Two", phone: null),
        };

        tracker.MarkUploaded("comp-mgs", ledgers);
        Assert.Empty(tracker.SelectLedgersToUpload("comp-mgs", ledgers, forceAll: false));

        var forced = tracker.SelectLedgersToUpload("comp-mgs", ledgers, forceAll: true);
        Assert.Equal(2, forced.Count);

        tracker.Clear("comp-mgs");
        var afterClear = tracker.SelectLedgersToUpload("comp-mgs", ledgers, forceAll: false);
        Assert.Equal(2, afterClear.Count);
    }

    [Fact]
    public void FailedUploadWithoutMarkUploadedRetriesAllLedgersOnNextCycle()
    {
        var tracker = new LedgerSyncTracker();
        var ledgers = new[]
        {
            MakeLedger("guid-1", "Party One", phone: "9876543210"),
        };

        var attempt1 = tracker.SelectLedgersToUpload("comp-mgs", ledgers, forceAll: false);
        Assert.Single(attempt1);
        // Simulate upload failure: do not call MarkUploaded

        var attempt2 = tracker.SelectLedgersToUpload("comp-mgs", ledgers, forceAll: false);
        Assert.Single(attempt2);
    }
}
