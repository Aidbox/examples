using NotificationService.Aidbox;
using NotificationService.Notifications;

namespace NotificationService.Reminders;

/// <summary>Handles "an episode of care became active": schedules the first assessment.</summary>
public class EpisodeStartedHandler(AidboxClient aidbox, NotificationWriter notifications, TimeProvider clock)
{
    public async Task Handle(EpisodeOfCare episode, CancellationToken ct)
    {
        // Events of different topics can arrive in any order. If an assessment came first, its task is already there.
        if ((await aidbox.Search<FhirTask>($"focus={episode.Reference()}", ct)).Count > 0) return;

        var start = episode.Period?.Start is { } value
            ? FhirExtensions.ParseDay(value)
            : DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
        await notifications.Save([AssessmentTask.Schedule(episode, start, $"episode-started:{episode.Id}")], ct);
    }
}
