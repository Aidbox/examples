using NotificationService.Aidbox;
using NotificationService.Alerts;
using NotificationService.Demo;
using NotificationService.Messaging;
using NotificationService.Notifications;
using NotificationService.Reminders;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSignalR();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<EventLock>();
builder.Services.AddHttpClient<AidboxClient>()
    .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false });
builder.Services.AddScoped<NotificationWriter>();
builder.Services.AddScoped<AssessmentCompletedHandler>();
builder.Services.AddScoped<EpisodeStartedHandler>();
builder.Services.AddScoped<ReminderJob>();
builder.Services.AddHostedService<EventConsumer>();
builder.Services.AddHostedService<ReminderSchedule>();
builder.Services.AddHostedService<DemoData>();

var app = builder.Build();

app.UseDefaultFiles();
app.UseStaticFiles();
app.MapHub<NotificationHub>("/hub");

var api = app.MapGroup("/api");

api.MapGet("/practitioners", async (AidboxClient aidbox, CancellationToken ct) =>
    (await aidbox.Search<Practitioner>("_sort=_id", ct)).Select(p => new { p.Id, Name = p.Name.DisplayName() }));

api.MapGet("/patients", async (AidboxClient aidbox, CancellationToken ct) =>
    (await aidbox.Search<Patient>("_sort=_id", ct)).Select(p => new { p.Id, Name = p.Name.DisplayName() }));

api.MapGet("/practitioners/{id}/notifications", async (string id, AidboxClient aidbox, CancellationToken ct) =>
    (await aidbox.Search<Communication>(
        $"recipient={Uri.EscapeDataString($"Practitioner/{id}")}&_sort=-sent&_count=50", ct)).Select(Notification.From));

api.MapPost("/practitioners/{id}/notifications/{notificationId}/read",
    async (string id, string notificationId, AidboxClient aidbox, TimeProvider clock, CancellationToken ct) =>
    {
        var reference = $"Communication/{Uri.EscapeDataString(notificationId)}";
        var communication = await aidbox.Read<Communication>(reference, ct);
        if (communication.Recipient?.Any(r => r.Reference == $"Practitioner/{id}") != true) return Results.NotFound();
        if (communication.Received is null)
        {
            await aidbox.MergePatch(reference, new { received = clock.GetUtcNow().ToFhirInstant() }, ct);
        }

        return Results.NoContent();
    });

// Demo controls. Submitting an assessment only saves it in Aidbox: everything else follows from the subscription.
api.MapPost("/demo/assessments", async (DemoAssessment demo, AidboxClient aidbox, TimeProvider clock, CancellationToken ct) =>
{
    if (demo.Score is < 0 or > 27) return Results.BadRequest("PHQ-9 score must be between 0 and 27");
    await aidbox.Create(DemoData.Assessment(demo.PatientId, demo.Score, clock.GetUtcNow()), ct);
    return Results.NoContent();
});

api.MapPost("/demo/run-reminders", async (ReminderJob job, CancellationToken ct) => new { Created = await job.Run(ct) });

app.Run();

record DemoAssessment(string PatientId, int Score);
