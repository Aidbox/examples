using Microsoft.AspNetCore.SignalR;
using NotificationService.Aidbox;

namespace NotificationService.Notifications;

public static class NotificationKind
{
    public const string ScoreAlert = "score-alert";
    public const string AssessmentDue = "assessment-due";
    public const string AssessmentOverdue = "assessment-overdue";
}

/// <summary>What the browser sees.</summary>
public record Notification(string? Id, string Kind, string Text, string Patient, string Sent, bool Read)
{
    public static Notification From(Communication communication) => new(
        communication.Id,
        communication.Category?[0].Coding?[0].Code ?? "",
        communication.Payload?[0].ContentString ?? "",
        communication.Subject?.Display ?? "",
        communication.Sent ?? "",
        communication.Received is not null);
}

/// <summary>
/// Stores notifications in Aidbox as Communication resources, one per recipient.
/// Communication.received holds the time the recipient read it, so an unread notification has none.
/// </summary>
public class NotificationWriter(AidboxClient aidbox, IHubContext<NotificationHub> hub, TimeProvider clock)
{
    public Bundle.BundleEntry Entry(string kind, string recipient, Patient patient, Resource source, string text)
    {
        var key = $"{kind}:{source.Id}:{recipient}";
        return FhirExtensions.CreateOnce(new Communication
        {
            Identifier = [FhirExtensions.SourceEventIdentifier(key)],
            Status = CommunicationStatusEnum.Completed,
            Category = [FhirExtensions.Concept(Canonical.NotificationKind, kind)],
            Priority = kind == NotificationKind.AssessmentDue ? CommunicationPriorityEnum.Routine : CommunicationPriorityEnum.Urgent,
            Subject = new ResourceReference { Reference = patient.Reference(), Display = patient.Name.DisplayName() },
            About = [new ResourceReference { Reference = source.Reference() }],
            Recipient = [new ResourceReference { Reference = recipient }],
            Sent = clock.GetUtcNow().ToFhirInstant(),
            Payload = [new Communication.CommunicationPayload { ContentString = text }],
        }, key);
    }

    /// <summary>Saves everything in one transaction, then shows the new notifications in open browser tabs.</summary>
    /// <returns>The number of notifications that did not exist before.</returns>
    public async Task<int> Save(IReadOnlyList<Bundle.BundleEntry> entries, CancellationToken ct)
    {
        var result = await aidbox.Transaction(entries, ct);

        var created = entries.Zip(result.Entry ?? [])
            .Where(pair => pair.First.Resource is Communication && pair.Second.Response?.Status.StartsWith("201") == true)
            .Select(pair => (Communication)pair.First.Resource!)
            .ToList();

        foreach (var communication in created)
        {
            // Best effort: a practitioner without an open tab finds the notification in the inbox later.
            await hub.Clients.Group(communication.Recipient![0].Reference!)
                .SendAsync("notification", Notification.From(communication), ct);
        }

        return created.Count;
    }
}
