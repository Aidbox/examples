using Amqp;
using NotificationService.Aidbox;
using NotificationService.Alerts;
using NotificationService.Notifications;
using NotificationService.Reminders;

namespace NotificationService.Messaging;

/// <summary>
/// Reads Aidbox events from RabbitMQ over AMQP 1.0, one at a time. A message is accepted only after its results are
/// saved in Aidbox. If the service stops earlier, RabbitMQ delivers the message again.
/// </summary>
public class EventConsumer(IServiceProvider services, IConfiguration config, EventLock eventLock, ILogger<EventConsumer> logger)
    : BackgroundService
{
    private static readonly TimeSpan MaxRetryDelay = TimeSpan.FromSeconds(30);

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                await Consume(ct);
            }
            catch (Exception e) when (!ct.IsCancellationRequested)
            {
                logger.LogWarning("RabbitMQ connection lost ({Message}), reconnecting", e.Message);
                await Task.Delay(TimeSpan.FromSeconds(3), ct);
            }
        }
    }

    private async Task Consume(CancellationToken ct)
    {
        var address = new Amqp.Address(config["RabbitMq:Host"], config.GetValue("RabbitMq:Port", 5672),
            config["RabbitMq:Username"], config["RabbitMq:Password"], "/", "amqp");
        var connection = await Connection.Factory.CreateAsync(address);
        try
        {
            var receiver = new ReceiverLink(new Session(connection), "notification-service", $"/queues/{config["RabbitMq:Queue"]}");
            receiver.SetCredit(1);
            logger.LogInformation("Listening to queue {Queue}", config["RabbitMq:Queue"]);

            while (!ct.IsCancellationRequested)
            {
                using var message = await receiver.ReceiveAsync(TimeSpan.FromSeconds(1));
                if (message is not null) await Process(receiver, message, ct);
                else if (receiver.IsClosed) throw new AmqpException(receiver.Error ?? new Amqp.Framing.Error("closed"));
            }
        }
        finally
        {
            await connection.CloseAsync();
        }
    }

    private async Task Process(ReceiverLink receiver, Message message, CancellationToken ct)
    {
        for (var delay = TimeSpan.FromSeconds(1); ; delay = TimeSpan.FromTicks(Math.Min(delay.Ticks * 2, MaxRetryDelay.Ticks)))
        {
            try
            {
                foreach (var resource in SubscriptionMessage.Parse(SubscriptionMessage.BodyText(message)))
                {
                    await Dispatch(resource, ct);
                }

                receiver.Accept(message);
                return;
            }
            catch (Exception e) when (IsTemporary(e) && !ct.IsCancellationRequested)
            {
                // Aidbox is unavailable, or another client wrote at the same time. Keep the message and try again.
                logger.LogWarning("Aidbox request failed, retrying in {Delay}s: {Message}", delay.TotalSeconds, e.Message);
                await Task.Delay(delay, ct);
            }
            catch (Exception e) when (!ct.IsCancellationRequested)
            {
                // A message that can never succeed must not block the queue. RabbitMQ moves it to the dead-letter queue.
                logger.LogError(e, "Event rejected");
                receiver.Reject(message);
                return;
            }
        }
    }

    private async Task Dispatch(Resource resource, CancellationToken ct)
    {
        using var _ = await eventLock.Acquire(ct);
        await using var scope = services.CreateAsyncScope();
        switch (resource)
        {
            case QuestionnaireResponse assessment:
                await scope.ServiceProvider.GetRequiredService<AssessmentCompletedHandler>().Handle(assessment, ct);
                break;
            case EpisodeOfCare episode:
                await scope.ServiceProvider.GetRequiredService<EpisodeStartedHandler>().Handle(episode, ct);
                break;
        }
    }

    private static bool IsTemporary(Exception e) =>
        e is HttpRequestException or TaskCanceledException or AidboxException { IsPermanent: false };
}
