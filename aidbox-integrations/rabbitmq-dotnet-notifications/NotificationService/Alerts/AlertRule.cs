namespace NotificationService.Alerts;

/// <summary>
/// Decides whether a score deserves an alert. The rule lives here and not in the subscription topic, because it
/// needs data from another resource: the previous assessment.
/// </summary>
public static class AlertRule
{
    public const int Threshold = 10;
    public const int Worsening = 5;

    /// <returns>The reason for the alert, or null when there is nothing to report.</returns>
    public static string? Evaluate(int score, int? previous) => previous switch
    {
        null when score >= Threshold => $"PHQ-9 score is {score} (alert threshold {Threshold})",
        < Threshold when score >= Threshold => $"PHQ-9 score rose from {previous} to {score} (alert threshold {Threshold})",
        not null when score - previous >= Worsening => $"PHQ-9 score worsened from {previous} to {score}",
        _ => null,
    };
}
