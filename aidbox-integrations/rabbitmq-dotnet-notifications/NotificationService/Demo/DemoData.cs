using NotificationService.Aidbox;
using NotificationService.Alerts;

namespace NotificationService.Demo;

/// <summary>
/// Synthetic people and episodes. Dates are relative to today, so there is always one assessment due soon and one
/// overdue. Only the episodes are created here: their tasks come from the "episode started" subscription.
/// </summary>
public class DemoData(IServiceProvider services, TimeProvider clock, ILogger<DemoData> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (true)
        {
            try
            {
                await using var scope = services.CreateAsyncScope();
                var aidbox = scope.ServiceProvider.GetRequiredService<AidboxClient>();
                if ((await aidbox.Search<Patient>("_id=taylor-quinn", ct)).Count == 0)
                {
                    await aidbox.Transaction(Resources().Select(Put), ct);
                    logger.LogInformation("Demo data created");
                }

                return;
            }
            catch (Exception e) when (!ct.IsCancellationRequested)
            {
                logger.LogWarning("Waiting for Aidbox: {Message}", e.Message);
                await Task.Delay(TimeSpan.FromSeconds(5), ct);
            }
        }
    }

    public static QuestionnaireResponse Assessment(string patientId, int score, DateTimeOffset completedAt) => new()
    {
        Status = QuestionnaireResponseStatusEnum.Completed,
        Questionnaire = Canonical.Phq9,
        Subject = new ResourceReference { Reference = $"Patient/{patientId}" },
        Authored = completedAt.ToFhirInstant(),
        Item = Phq9.Questions.Select((question, index) => new QuestionnaireResponse.QuestionnaireResponseItem
        {
            LinkId = question,
            // Spread the score over the nine questions, for example 14 = 2+2+2+2+2+1+1+1+1.
            Answer = [new() { ValueInteger = score / 9 + (index < score % 9 ? 1 : 0) }],
        }).ToArray(),
    };

    private IEnumerable<Resource> Resources() =>
    [
        new Practitioner { Id = "alex-rivera", Name = [Name("Alex", "Rivera")] },
        new Practitioner { Id = "sam-lee", Name = [Name("Sam", "Lee")] },
        new Practitioner { Id = "jordan-kim", Name = [Name("Jordan", "Kim")] },
        .. Episode("taylor", "Quinn", "alex-rivera", startedDaysAgo: 0),
        .. Episode("riley", "Morgan", "alex-rivera", startedDaysAgo: 25, intervalDays: 30),
        .. Episode("casey", "Brooks", "sam-lee", startedDaysAgo: 95),
    ];

    private IEnumerable<Resource> Episode(string given, string family, string practitioner, int startedDaysAgo, int? intervalDays = null)
    {
        var id = $"{given}-{family.ToLowerInvariant()}";
        var patient = new ResourceReference { Reference = $"Patient/{id}" };
        var today = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);

        yield return new Patient { Id = id, Name = [Name(char.ToUpperInvariant(given[0]) + given[1..], family)] };
        yield return new CareTeam
        {
            Id = id,
            Status = CareTeamStatusEnum.Active,
            Subject = patient,
            Participant = [Member(practitioner, "practitioner"), Member("jordan-kim", "supervisor")],
        };
        yield return new EpisodeOfCare
        {
            Id = id,
            Status = EpisodeOfCareStatusEnum.Active,
            Patient = patient,
            CareManager = new ResourceReference { Reference = $"Practitioner/{practitioner}" },
            Team = [new ResourceReference { Reference = $"CareTeam/{id}" }],
            Period = new Period { Start = today.AddDays(-startedDaysAgo).ToFhirDate() },
            Extension = intervalDays is null
                ? null
                : [new Extension { Url = Canonical.AssessmentInterval, ValuePositiveInt = intervalDays }],
        };
    }

    private static CareTeam.CareTeamParticipant Member(string practitioner, string role) => new()
    {
        Member = new ResourceReference { Reference = $"Practitioner/{practitioner}" },
        Role = [FhirExtensions.Concept(Canonical.CareTeamRole, role)],
    };

    private static HumanName Name(string given, string family) => new() { Given = [given], Family = family };

    private static Bundle.BundleEntry Put(Resource resource) => new()
    {
        Resource = resource,
        Request = new Bundle.BundleEntryRequest { Method = HttpverbEnum.PUT, Url = resource.Reference() },
    };
}
