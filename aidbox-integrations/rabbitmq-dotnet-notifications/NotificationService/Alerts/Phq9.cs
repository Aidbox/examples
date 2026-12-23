namespace NotificationService.Alerts;

/// <summary>PHQ-9: nine questions, each answered 0 to 3. The score is the sum, 0 to 27.</summary>
public static class Phq9
{
    public static readonly string[] Questions = Enumerable.Range(1, 9).Select(n => $"q{n}").ToArray();

    /// <summary>Returns null when an answer is missing or out of range: a partial sum would be misleading.</summary>
    public static int? Score(QuestionnaireResponse response)
    {
        var answers = Questions.Select(question =>
            response.Item?.FirstOrDefault(item => item.LinkId == question)?.Answer?.FirstOrDefault()?.ValueInteger);

        var valid = answers.Where(answer => answer is >= 0 and <= 3).ToList();
        return valid.Count == Questions.Length ? valid.Sum() : null;
    }
}
