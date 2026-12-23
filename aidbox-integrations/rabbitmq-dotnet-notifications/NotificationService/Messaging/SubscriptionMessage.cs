using System.Text;
using Amqp;

namespace NotificationService.Messaging;

/// <summary>
/// The message Aidbox sends: {"topic": "...", "value": Bundle}. The first Bundle entry is an
/// AidboxSubscriptionStatus, the others are the resources that triggered the event.
/// </summary>
public static class SubscriptionMessage
{
    public static IEnumerable<Resource> Parse(string json)
    {
        using var message = JsonDocument.Parse(json);
        // Skip the status before deserializing: it is an Aidbox type, so there is no generated class for it.
        return message.RootElement.GetProperty("value").GetProperty("entry").EnumerateArray().Skip(1)
            .Select(entry => entry.GetProperty("resource").Deserialize<Resource>(Helper.JsonSerializerOptions)!)
            .ToList();
    }

    /// <summary>An AMQP 1.0 body is either a typed value or raw bytes. Accept both.</summary>
    public static string BodyText(Message message) => message.Body switch
    {
        string text => text,
        byte[] bytes => Encoding.UTF8.GetString(bytes),
        var other => throw new JsonException($"Unsupported message body: {other?.GetType().Name ?? "empty"}"),
    };
}
