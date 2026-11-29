using System.Security.Cryptography;
using System.Text;
using TallySyncApp.Models;
using TallySyncApp.Services;

namespace TallySyncApp.Tests;

public class VoucherReconciliationTests
{
    private const string Company = "de822af9-31b3-1022-d69f-6b3226e07356";
    private const string DeletedGuid = "027603ac-813c-4fbc-aecd-9cbc01277707-0000aa2a";
    private static string Id(string input) => new Guid(MD5.HashData(Encoding.UTF8.GetBytes(input))).ToString();
    private static List<VoucherIndexEntry> Index() => Enumerable.Range(1, 25)
        .Select(n => new VoucherIndexEntry { Guid = $"present-{n}", AlterId = n.ToString() }).ToList();
    private static List<CloudVoucherIdentity> Cloud(List<VoucherIndexEntry> index, bool scoped) => index
        .Select(v => new CloudVoucherIdentity { Id = Id(scoped ? $"{Company}|{v.Guid}" : v.Guid), Guid = v.Guid, AlterId = v.AlterId, IsDeleted = false })
        .Append(new CloudVoucherIdentity { Id = scoped ? "2a29beb2-c83e-d7c5-bcf3-53f1f451ce68" : Id(DeletedGuid), Guid = DeletedGuid, AlterId = "105629", IsDeleted = false }).ToList();

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void ConfirmedDeletionSupportsActualCompanyScopedAndLegacyIds(bool scoped)
    {
        var index = Index();
        var cloud = Cloud(index, scoped);
        var diff = VoucherReconciliation.Compare(index, cloud);
        var candidates = VoucherReconciliation.SafeDeleteCandidates(index, index, index.Select(v => long.Parse(v.AlterId!)).ToList(), cloud, diff, out var reason, Company);
        Assert.Equal("", reason);
        Assert.Equal(cloud.Last().Id, Assert.Single(candidates).Id);
    }

    [Theory]
    [InlineData("other-company")]
    [InlineData("arbitrary-id")]
    [InlineData("duplicate-guid")]
    [InlineData("changed-index")]
    [InlineData("incomplete-index")]
    public void UnsafeCandidatesRemainBlocked(string failure)
    {
        var index = Index();
        var second = Index();
        var cloud = Cloud(index, true);
        var alters = index.Select(v => long.Parse(v.AlterId!)).ToList();
        var company = Company;
        if (failure == "other-company") company = "11111111-1111-1111-1111-111111111111";
        if (failure == "arbitrary-id") cloud.Last().Id = Guid.NewGuid().ToString();
        if (failure == "duplicate-guid") cloud.Add(new CloudVoucherIdentity { Id = Guid.NewGuid().ToString(), Guid = DeletedGuid, AlterId = "105629", IsDeleted = false });
        if (failure == "changed-index") second[0].AlterId = "900";
        if (failure == "incomplete-index") alters.Add(999);
        var diff = VoucherReconciliation.Compare(index, cloud);
        Assert.Empty(VoucherReconciliation.SafeDeleteCandidates(index, second, alters, cloud, diff, out var reason, company));
        Assert.NotEmpty(reason);
    }

    [Theory]
    [InlineData(15, 14)]
    [InlineData(5, 24)]
    [InlineData(25, 100)]
    public void VerifiedDeletionsAreNotLimitedByCompanySizeOrPercentage(int remaining, int deleted)
    {
        var index = Index().Take(remaining).ToList();
        var cloud = index.Select(v => new CloudVoucherIdentity
        {
            Id = Id($"{Company}|{v.Guid}"), Guid = v.Guid, AlterId = v.AlterId, IsDeleted = false
        }).Concat(Enumerable.Range(1, deleted).Select(n => new CloudVoucherIdentity
        {
            Guid = $"deleted-{n}", Id = Id($"{Company}|deleted-{n}"), AlterId = (1000 + n).ToString(), IsDeleted = false
        })).ToList();
        var diff = VoucherReconciliation.Compare(index, cloud);
        var alters = index.Select(v => long.Parse(v.AlterId!)).ToList();
        Assert.Equal(deleted, VoucherReconciliation.SafeDeleteCandidates(index, index, alters, cloud, diff, out var reason, Company).Count);
        Assert.Equal("", reason);
        // The same number of missing cloud rows must not authorize a truncated index.
        alters.Add(99999);
        Assert.Empty(VoucherReconciliation.SafeDeleteCandidates(index, index, alters, cloud, diff, out reason, Company));
        Assert.Contains("Independent Tally ALTERID", reason);
    }

    [Fact]
    public void LiveVouchersSoftDeletedInCloudBecomeRestoreCandidates()
    {
        var index = Index();
        var cloud = index.Select((v, i) => new CloudVoucherIdentity
        {
            Id = Id($"{Company}|{v.Guid}"),
            Guid = v.Guid,
            AlterId = v.AlterId,
            IsDeleted = i < 3
        }).ToList();
        var diff = VoucherReconciliation.Compare(index, cloud);
        Assert.Equal(0, diff.AmbiguousRows);
        Assert.Empty(diff.PossibleDeletedIds);
        Assert.Equal(3, diff.RestoreCandidates.Count);
        var safe = VoucherReconciliation.SafeRestoreCandidates(index, cloud, diff, Company);
        Assert.Equal(3, safe.Count);

        // Arbitrary ID or duplicate GUID must remain blocked from auto-restore.
        cloud[0].Id = Guid.NewGuid().ToString();
        cloud.Add(new CloudVoucherIdentity { Id = Guid.NewGuid().ToString(), Guid = index[1].Guid, AlterId = "999", IsDeleted = false });
        var unsafeDiff = VoucherReconciliation.Compare(index, cloud);
        var unsafeSafe = VoucherReconciliation.SafeRestoreCandidates(index, cloud, unsafeDiff, Company);
        Assert.Single(unsafeSafe);
        Assert.Equal(index[2].Guid, unsafeSafe[0].Guid);
    }

    [Fact]
    public void SoftDeletedLiveVoucherWithNewerAlterIdSchedulesRestoreAndRepair()
    {
        var index = Index();
        var cloud = index.Select(v => new CloudVoucherIdentity
        {
            Id = Id($"{Company}|{v.Guid}"),
            Guid = v.Guid,
            AlterId = v.AlterId,
            IsDeleted = false
        }).ToList();
        cloud[0].IsDeleted = true;
        index[0].AlterId = "900";
        var diff = VoucherReconciliation.Compare(index, cloud);
        Assert.Equal(0, diff.AmbiguousRows);
        Assert.Single(diff.RestoreCandidates);
        Assert.Equal(cloud[0].Id, diff.RestoreCandidates[0].Id);
        Assert.Equal(new long[] { 900 }, diff.MissingAlterIds);
    }

    [Fact]
    public void SafeDeleteCandidatesAllowsUnsyncedLiveVouchersAndBlocksZeroOverlap()
    {
        var index = Index();
        var cloud = index.Select(v => new CloudVoucherIdentity
        {
            Id = Id($"{Company}|{v.Guid}"),
            Guid = v.Guid,
            AlterId = v.AlterId,
            IsDeleted = false
        }).Append(new CloudVoucherIdentity
        {
            Id = Id($"{Company}|{DeletedGuid}"),
            Guid = DeletedGuid,
            AlterId = "105629",
            IsDeleted = false
        }).ToList();
        // Add extra live Tally vouchers not yet in cloud (e.g. just created/repaired).
        index.Add(new VoucherIndexEntry { Guid = "extra-live-1", AlterId = "200" });
        index.Add(new VoucherIndexEntry { Guid = "extra-live-2", AlterId = "201" });
        var diff = VoucherReconciliation.Compare(index, cloud);
        var alters = index.Select(v => long.Parse(v.AlterId!)).ToList();
        var candidates = VoucherReconciliation.SafeDeleteCandidates(index, index, alters, cloud, diff, out var reason, Company);
        Assert.Equal("", reason);
        Assert.Equal(DeletedGuid, Assert.Single(candidates).Guid);

        // Zero GUID overlap (wrong company) must remain blocked.
        var disjointCloud = Enumerable.Range(1, 25).Select(n => new CloudVoucherIdentity
        {
            Id = Id($"{Company}|other-{n}"),
            Guid = $"other-{n}",
            AlterId = (500 + n).ToString(),
            IsDeleted = false
        }).ToList();
        var disjointDiff = VoucherReconciliation.Compare(index, disjointCloud);
        Assert.Empty(VoucherReconciliation.SafeDeleteCandidates(index, index, alters, disjointCloud, disjointDiff, out var disjointReason, Company));
        Assert.Contains("insufficient", disjointReason);
    }
}
