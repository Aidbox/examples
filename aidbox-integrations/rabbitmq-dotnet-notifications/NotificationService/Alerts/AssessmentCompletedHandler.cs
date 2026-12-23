using NotificationService.Aidbox;
using NotificationService.Notifications;
using NotificationService.Reminders;

namespace NotificationService.Alerts;

/// <summary>
/// Handles "an assessment was completed": alerts the practitioner and the supervisor if the score calls for it,
/// closes the current assessment task and schedules the next one.
/// </summary>
public class AssessmentCompletedHandler(
    AidboxClient aidbox, NotificationWriter notifications, ILogger<AssessmentCompletedHandler> logger)
{
    public async Task Handle(QuestionnaireResponse assessment, CancellationToken ct)
    {
        if (assessment.Questionnaire?.Split('|')[0] != Canonical.Phq9 || assessment.Subject?.Reference is not { } patientRef)
        {
            logger.LogInformation("Skipping {Assessment}: not a PHQ-9 for a patient", assessment.Id);
            return;
        }

        // The next task is created in the same transaction as the alerts. If it exists, this event is already handled.
        var nextTaskKey = $"assessment-after:{assessment.Id}";
        if ((await aidbox.Search<FhirTask>($"identifier={FhirExtensions.SourceEventToken(nextTaskKey)}", ct)).Count > 0)
        {
            logger.LogInformation("Skipping {Assessment}: already handled", assessment.Id);
            return;
        }

        var completedAt = CompletedAt(assessment);
        var others = (await aidbox.SearchAll("QuestionnaireResponse",
                $"subject={patientRef}&questionnaire={Uri.EscapeDataString(Canonical.Phq9)}&status=completed", ct))
            .OfType<QuestionnaireResponse>()
            .Where(other => other.Id != assessment.Id)
            .OrderByDescending(CompletedAt)
            .ToList();

        if (others.Any(other => CompletedAt(other) > completedAt))
        {
            logger.LogInformation("Skipping {Assessment}: a newer assessment exists", assessment.Id);
            return;
        }

        var episode = (await aidbox.Search<EpisodeOfCare>($"patient={patientRef}&status=active", ct)).FirstOrDefault();
        if (episode is null)
        {
            logger.LogWarning("Skipping {Assessment}: the patient has no active episode of care", assessment.Id);
            return;
        }

        var entries = new List<Bundle.BundleEntry>();

        if (Phq9.Score(assessment) is not { } score)
        {
            logger.LogWarning("{Assessment} has missing or invalid answers, no score to check", assessment.Id);
        }
        else if (AlertRule.Evaluate(score, others.Select(Phq9.Score).FirstOrDefault(s => s is not null)) is { } reason)
        {
            var patient = await aidbox.Read<Patient>(patientRef, ct);
            foreach (var recipient in await FindRecipients(episode, ct))
            {
                entries.Add(notifications.Entry(NotificationKind.ScoreAlert, recipient, patient, assessment, reason));
            }
        }

        var openTasks = await aidbox.Search<FhirTask>($"focus={episode.Reference()}&status=requested", ct);
        entries.AddRange(openTasks.Select(task => AssessmentTask.Complete(task, assessment)));
        entries.Add(AssessmentTask.Schedule(episode, FhirExtensions.ParseDay(completedAt.ToFhirInstant()), nextTaskKey));

        await notifications.Save(entries, ct);
    }

    private async Task<IEnumerable<string>> FindRecipients(EpisodeOfCare episode, CancellationToken ct)
    {
        var recipients = new List<string?> { episode.CareManager?.Reference };
        foreach (var team in episode.Team ?? [])
        {
            var careTeam = await aidbox.Read<CareTeam>(team.Reference!, ct);
            recipients.AddRange((careTeam.Participant ?? [])
                .Where(member => member.Role?.Any(role => role.HasCode(Canonical.CareTeamRole, "supervisor")) == true)
                .Select(member => member.Member?.Reference));
        }

        return recipients.OfType<string>().Distinct();
    }

    private static DateTimeOffset CompletedAt(QuestionnaireResponse response) =>
        FhirExtensions.ParseDateTime(response.Authored ?? response.Meta!.LastUpdated!);
}
