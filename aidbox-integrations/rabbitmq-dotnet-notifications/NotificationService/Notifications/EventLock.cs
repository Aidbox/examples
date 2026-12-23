namespace NotificationService.Notifications;

/// <summary>
/// Lets one event or reminder job run at a time. Both first read tasks and then write, so without the lock the job
/// could send "overdue" for an assessment that is being completed at that moment. It only covers this process.
/// Duplicates are prevented separately, by conditional creates.
/// </summary>
public class EventLock
{
    private readonly SemaphoreSlim semaphore = new(1);

    public async Task<IDisposable> Acquire(CancellationToken ct)
    {
        await semaphore.WaitAsync(ct);
        return new Releaser(semaphore);
    }

    private sealed class Releaser(SemaphoreSlim semaphore) : IDisposable
    {
        public void Dispose() => semaphore.Release();
    }
}
