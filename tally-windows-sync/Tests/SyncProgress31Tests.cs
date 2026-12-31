using Xunit;
using TallySyncApp.Models;
public class SyncProgress31Tests
{
    [Theory]
    [InlineData(SyncState.Completed,0,0,100)]
    [InlineData(SyncState.Syncing,0,0,0)]
    [InlineData(SyncState.Syncing,10,3,30)]
    [InlineData(SyncState.Error,0,0,0)]
    [InlineData(SyncState.Idle,0,0,0)]
    public void Percent(SyncState state,int total,int done,int expected)
    {
        var status = new SyncStatus { State=state, TotalRecords=total, ProcessedRecords=done };
        Assert.Equal(expected,status.ProgressPercentage);
    }
}
