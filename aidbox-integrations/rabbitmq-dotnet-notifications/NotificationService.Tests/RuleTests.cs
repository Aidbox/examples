using Fhir.Types;
using Fhir.Types.Hl7FhirR4Core;
using NotificationService.Aidbox;
using NotificationService.Alerts;
using NotificationService.Demo;
using NotificationService.Reminders;
using Xunit;

namespace NotificationService.Tests;

public class RuleTests
{
    [Theory]
    [InlineData(9, null, false)]  // below the threshold
    [InlineData(10, null, true)]  // first assessment, at the threshold
    [InlineData(10, 9, true)]     // crossed the threshold
    [InlineData(12, 10, false)]   // still high, but not much worse
    [InlineData(15, 10, true)]    // still high and clearly worse
    [InlineData(8, 3, true)]      // still low, but clearly worse
    [InlineData(4, 15, false)]    // improved
    public void Alerts_on_new_or_worsening_scores(int score, int? previous, bool alert) =>
        Assert.Equal(alert, AlertRule.Evaluate(score, previous) is not null);

    [Theory]
    [InlineData(0)]
    [InlineData(14)]
    [InlineData(27)]
    public void Scores_a_complete_assessment(int score) =>
        Assert.Equal(score, Phq9.Score(DemoData.Assessment("p", score, DateTimeOffset.UnixEpoch)));

    [Fact]
    public void Does_not_score_an_incomplete_assessment()
    {
        var assessment = DemoData.Assessment("p", 14, DateTimeOffset.UnixEpoch);
        assessment.Item = assessment.Item![..8];
        Assert.Null(Phq9.Score(assessment));
    }

    [Fact]
    public void Schedules_with_defaults_or_the_settings_of_the_episode()
    {
        var episode = new EpisodeOfCare
        {
            Id = "e",
            Status = EpisodeOfCareStatusEnum.Active,
            Patient = new ResourceReference { Reference = "Patient/p" },
        };
        Assert.Equal(("2026-03-25", "2026-04-01"), Period(episode));

        episode.Extension =
        [
            new Extension { Url = Canonical.AssessmentInterval, ValuePositiveInt = 30 },
            new Extension { Url = Canonical.ReminderLead, ValuePositiveInt = 3 },
        ];
        Assert.Equal(("2026-01-28", "2026-01-31"), Period(episode));
    }

    private static (string?, string?) Period(EpisodeOfCare episode)
    {
        var task = (Fhir.Types.Hl7FhirR4Core.Task)AssessmentTask.Schedule(episode, new DateOnly(2026, 1, 1), "key").Resource!;
        return (task.Restriction!.Period!.Start, task.Restriction.Period.End);
    }
}
