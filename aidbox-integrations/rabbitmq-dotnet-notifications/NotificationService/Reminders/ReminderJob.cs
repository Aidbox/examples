using NotificationService.Aidbox;
using NotificationService.Notifications;

namespace NotificationService.Reminders;

/// <summary>
/// Finds assessments that are due soon or overdue. Time passing changes no data, so no subscription can report it.
/// </summary>
public class ReminderJob(
    AidboxClient aidbox, NotificationWriter notifications, EventLock eventLock, TimeProvider clock, ILogger<ReminderJob> logger)
{
    /// <returns>The number of new notifications. Running the job again the same day returns 0.</returns>
    public async Task<int> Run(CancellationToken ct)
    {
        using var _ = await eventLock.Acquire(ct);
        var today = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);

        // le on a period matches when the period starts on or before the date: the reminder window is open.
        var found = await aidbox.SearchAll("Task",
            $"status=requested&code={Uri.EscapeDataString($"{Canonical.TaskCode}|assessment")}" +
            $"&restriction-period=le{today.ToFhirDate()}&_include=Task:focus&_include=Task:patient&_sort=_id", ct);
        var episodes = found.OfType<EpisodeOfCare>().DistinctBy(e => e.Id).ToDictionary(e => e.Reference());
        var patients = found.OfType<Patient>().DistinctBy(p => p.Id).ToDictionary(p => p.Reference());

        var created = 0;
        foreach (var task in found.OfType<FhirTask>())
        {
            // The care manager may have changed since the task was created, so take the current one.
            if (!episodes.TryGetValue(task.Focus!.Reference!, out var episode)
                || episode.Status != EpisodeOfCareStatusEnum.Active
                || episode.CareManager?.Reference is not { } practitioner) continue;

            var due = AssessmentTask.Due(task);
            var (kind, text) = due < today
                ? (NotificationKind.AssessmentOverdue, $"PHQ-9 assessment was due on {due.ToFhirDate()}")
                : (NotificationKind.AssessmentDue, $"PHQ-9 assessment is due on {due.ToFhirDate()}");

            created += await notifications.Save(
                [notifications.Entry(kind, practitioner, patients[task.For!.Reference!], task, text)], ct);
        }

        logger.LogInformation("Reminder job created {Count} notifications", created);
        return created;
    }
}

/// <summary>Runs the job once a day, and at startup in case the service was down at the scheduled time.</summary>
public class ReminderSchedule(IServiceProvider services, IConfiguration config, TimeProvider clock, ILogger<ReminderSchedule> logger)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        var time = config.GetValue("Reminders:TimeUtc", new TimeOnly(6, 0));
        if (config.GetValue("Reminders:RunOnStart", true)) await RunUntilDone(ct);

        while (!ct.IsCancellationRequested)
        {
            var now = clock.GetUtcNow();
            var next = new DateTimeOffset(DateOnly.FromDateTime(now.UtcDateTime).ToDateTime(time), TimeSpan.Zero);
            if (next <= now) next = next.AddDays(1);
            await Task.Delay(next - now, clock, ct);
            await RunUntilDone(ct);
        }
    }

    private async Task RunUntilDone(CancellationToken ct)
    {
        while (true)
        {
            try
            {
                await using var scope = services.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<ReminderJob>().Run(ct);
                return;
            }
            catch (Exception e) when (!ct.IsCancellationRequested)
            {
                logger.LogError(e, "Reminder job failed, retrying in a minute");
                await Task.Delay(TimeSpan.FromMinutes(1), clock, ct);
            }
        }
    }
}
