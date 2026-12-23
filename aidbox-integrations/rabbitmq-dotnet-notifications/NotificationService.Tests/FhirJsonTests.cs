using System.Text.Json;
using Amqp;
using Amqp.Framing;
using CSharpSDK;
using Fhir.Types.Hl7FhirR4Core;
using NotificationService.Messaging;
using Xunit;

namespace NotificationService.Tests;

public class FhirJsonTests
{
    [Fact]
    public void Writes_resource_type_and_fhir_codes()
    {
        var json = JsonSerializer.Serialize(new Bundle
        {
            Type = BundleTypeEnum.Transaction,
            Entry = [new Bundle.BundleEntry { Resource = new Communication { Status = CommunicationStatusEnum.InDashProgress } }],
        }, Helper.JsonSerializerOptions);

        using var bundle = JsonDocument.Parse(json);
        var resource = bundle.RootElement.GetProperty("entry")[0].GetProperty("resource");
        Assert.Equal("Bundle", bundle.RootElement.GetProperty("resourceType").GetString());
        Assert.Equal("Communication", resource.GetProperty("resourceType").GetString());
        Assert.Equal("in-progress", resource.GetProperty("status").GetString());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void Reads_the_changed_resource_from_an_aidbox_message(bool asText)
    {
        const string json = """
            {"topic": "/queues/notification-events", "value": {"resourceType": "Bundle", "type": "history", "entry": [
              {"resource": {"resourceType": "AidboxSubscriptionStatus", "status": "active"}},
              {"request": {"method": "POST", "url": "/fhir/QuestionnaireResponse"},
               "resource": {"resourceType": "QuestionnaireResponse", "id": "a1", "status": "completed",
                            "item": [{"linkId": "q1", "answer": [{"valueInteger": 2}]}]}}]}}
            """;
        var message = new Message
        {
            BodySection = asText ? new AmqpValue { Value = json } : new Data { Binary = System.Text.Encoding.UTF8.GetBytes(json) },
        };

        var resource = Assert.Single(SubscriptionMessage.Parse(SubscriptionMessage.BodyText(message)));
        var assessment = Assert.IsType<QuestionnaireResponse>(resource);
        Assert.Equal(QuestionnaireResponseStatusEnum.Completed, assessment.Status);
        Assert.Equal(2, assessment.Item![0].Answer![0].ValueInteger);
    }
}
