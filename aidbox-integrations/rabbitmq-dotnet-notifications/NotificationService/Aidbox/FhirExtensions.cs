using System.Globalization;

namespace NotificationService.Aidbox;

/// <summary>Canonical URLs and code systems used by this example.</summary>
public static class Canonical
{
    public const string Phq9 = "http://example.org/fhir/Questionnaire/phq-9";
    public const string AssessmentInterval = "http://example.org/fhir/StructureDefinition/assessment-interval-days";
    public const string ReminderLead = "http://example.org/fhir/StructureDefinition/assessment-reminder-days";
    public const string NotificationKind = "http://example.org/fhir/CodeSystem/notification-kind";
    public const string TaskCode = "http://example.org/fhir/CodeSystem/task-code";
    public const string CareTeamRole = "http://example.org/fhir/CodeSystem/care-team-role";

    /// <summary>System of the identifiers that make every write repeatable.</summary>
    public const string SourceEvent = "http://example.org/fhir/source-event";
}

public static class FhirExtensions
{
    public static string Reference(this Resource resource) =>
        $"{ResourceDictionary.Map[resource.GetType()]}/{resource.Id}";

    public static bool HasCode(this CodeableConcept? concept, string system, string code) =>
        concept?.Coding?.Any(coding => coding.System == system && coding.Code == code) == true;

    public static CodeableConcept Concept(string system, string code) =>
        new() { Coding = [new Coding { System = system, Code = code }] };

    public static string DisplayName(this HumanName[]? names) => names?.FirstOrDefault() is { } name
        ? name.Text ?? string.Join(' ', (name.Given ?? []).Append(name.Family))
        : "Unknown";

    public static DateTimeOffset ParseDateTime(string value) =>
        DateTimeOffset.Parse(value, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal);

    /// <summary>The calendar day of a FHIR date or dateTime, in UTC.</summary>
    public static DateOnly ParseDay(string value) => DateOnly.FromDateTime(ParseDateTime(value).UtcDateTime);

    public static string ToFhirDate(this DateOnly date) => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    public static string ToFhirInstant(this DateTimeOffset time) =>
        time.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);

    /// <summary>
    /// A conditional create: Aidbox skips it when a resource with the same identifier exists. This is what makes a
    /// redelivered message or a repeated job run harmless.
    /// </summary>
    public static Bundle.BundleEntry CreateOnce(Resource resource, string sourceEvent)
    {
        var type = ResourceDictionary.Map[resource.GetType()];
        return new Bundle.BundleEntry
        {
            FullUrl = $"urn:uuid:{Guid.NewGuid()}",
            Resource = resource,
            Request = new Bundle.BundleEntryRequest
            {
                Method = HttpverbEnum.POST,
                Url = type,
                IfNoneExist = $"identifier={SourceEventToken(sourceEvent)}",
            },
        };
    }

    public static Identifier SourceEventIdentifier(string sourceEvent) =>
        new() { System = Canonical.SourceEvent, Value = sourceEvent };

    public static string SourceEventToken(string sourceEvent) =>
        Uri.EscapeDataString($"{Canonical.SourceEvent}|{sourceEvent}");
}
