using Microsoft.AspNetCore.SignalR;

namespace NotificationService.Notifications;

/// <summary>
/// Pushes new notifications to open browser tabs. There is no login in this demo: the client says who it is.
/// In production, take the practitioner from the authenticated user instead.
/// </summary>
public class NotificationHub : Hub
{
    public async Task Watch(string practitionerId, string? previousId)
    {
        if (previousId is not null) await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"Practitioner/{previousId}");
        await Groups.AddToGroupAsync(Context.ConnectionId, $"Practitioner/{practitionerId}");
    }
}
