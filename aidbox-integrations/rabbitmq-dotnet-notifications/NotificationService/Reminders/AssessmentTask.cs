using NotificationService.Aidbox;

namespace NotificationService.Reminders;

/// <summary>
/// "The next assessment is due" stored as a FHIR Task, so that due dates can be searched.
/// Task.restriction.period starts when reminders should begin and ends on the due date.
/// </summary>
public static class AssessmentTask
{
    private const int DefaultIntervalDays = 90;
    private const int DefaultReminderDays = 7;

    public static Bundle.BundleEntry Schedule(EpisodeOfCare episode, DateOnly from, string sourceEvent)
    {
        var due = from.AddDays(Days(episode, Canonical.AssessmentInterval) ?? DefaultIntervalDays);
        var remindFrom = due.AddDays(-(Days(episode, Canonical.ReminderLead) ?? DefaultReminderDays));

        return FhirExtensions.CreateOnce(new FhirTask
        {
            Identifier = [FhirExtensions.SourceEventIdentifier(sourceEvent)],
            Status = TaskStatusEnum.Requested,
            Intent = TaskIntentEnum.Order,
            Code = FhirExtensions.Concept(Canonical.TaskCode, "assessment"),
            Description = "Complete a PHQ-9 assessment",
            Focus = new ResourceReference { Reference = episode.Reference() },
            For = episode.Patient,
            Owner = episode.CareManager,
            Restriction = new FhirTask.TaskRestriction
            {
                Period = new Period { Start = remindFrom.ToFhirDate(), End = due.ToFhirDate() },
            },
        }, sourceEvent);
    }

    public static Bundle.BundleEntry Complete(FhirTask task, QuestionnaireResponse assessment)
    {
        task.Status = TaskStatusEnum.Completed;
        task.Output =
        [
            new FhirTask.TaskOutput
            {
                Type = new CodeableConcept { Text = "Completed assessment" },
                ValueReference = new ResourceReference { Reference = assessment.Reference() },
            },
        ];

        return new Bundle.BundleEntry
        {
            Resource = task,
            Request = new Bundle.BundleEntryRequest { Method = HttpverbEnum.PUT, Url = task.Reference() },
        };
    }

    public static DateOnly Due(FhirTask task) => FhirExtensions.ParseDay(task.Restriction!.Period!.End!);

    private static int? Days(EpisodeOfCare episode, string url) =>
        (int?)episode.Extension?.FirstOrDefault(extension => extension.Url == url)?.ValuePositiveInt;
}
