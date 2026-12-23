using System.Net;
using System.Net.Http.Headers;
using System.Text;

namespace NotificationService.Aidbox;

public class AidboxException(HttpStatusCode status, string message, string content = "") : Exception(message)
{
    /// <summary>
    /// The request itself is wrong, so sending it again cannot help. Everything else (outage, throttling,
    /// a write conflict, missing access) can be fixed without changing the request.
    /// </summary>
    public bool IsPermanent => !IsConflict(content) && status is
        HttpStatusCode.BadRequest or HttpStatusCode.NotFound or HttpStatusCode.Gone or HttpStatusCode.UnprocessableEntity;

    /// <summary>
    /// When parallel transactions collide, Aidbox rejects one of them. The status can be 400, so check the issue code.
    /// </summary>
    private static bool IsConflict(string content)
    {
        try
        {
            return JsonSerializer.Deserialize<OperationOutcome>(content, Helper.JsonSerializerOptions)!
                .Issue.Any(issue => issue.Code == IssueTypeEnum.Conflict);
        }
        catch (JsonException)
        {
            return false; // Not an OperationOutcome.
        }
    }
}

public class AidboxClient
{
    private const int PageSize = 100;
    private readonly HttpClient http;

    public AidboxClient(HttpClient http, IConfiguration config)
    {
        this.http = http;
        var credentials = $"{config["Aidbox:ClientId"]}:{config["Aidbox:ClientSecret"]}";
        http.BaseAddress = new Uri($"{config["Aidbox:Url"]!.TrimEnd('/')}/fhir/");
        http.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes(credentials)));
    }

    /// <summary>Returns all pages of a search, including the resources added by _include.</summary>
    public async Task<List<Resource>> SearchAll(string type, string query, CancellationToken ct = default)
    {
        var resources = new List<Resource>();
        for (var page = 1; ; page++)
        {
            var bundle = await Search($"{type}?{query}&_count={PageSize}&_page={page}", ct);
            resources.AddRange(Resources(bundle));
            if (bundle.Link?.Any(link => link.Relation == "next") != true) return resources;
        }
    }

    /// <summary>Returns the first page of a search.</summary>
    public async Task<List<T>> Search<T>(string query, CancellationToken ct = default) where T : Resource =>
        Resources(await Search($"{ResourceDictionary.Map[typeof(T)]}?{query}", ct)).OfType<T>().ToList();

    /// <summary>Reads a relative reference such as "Patient/123".</summary>
    public async Task<T> Read<T>(string reference, CancellationToken ct = default) where T : Resource =>
        Deserialize<T>(await Send(HttpMethod.Get, reference, null, null, ct));

    public Task<string> Create(Resource resource, CancellationToken ct = default) =>
        Send(HttpMethod.Post, ResourceDictionary.Map[resource.GetType()], Serialize(resource), "application/fhir+json", ct);

    public Task<string> MergePatch(string reference, object patch, CancellationToken ct = default) =>
        Send(HttpMethod.Patch, reference, JsonSerializer.Serialize(patch), "application/merge-patch+json", ct);

    public async Task<Bundle> Transaction(IEnumerable<Bundle.BundleEntry> entries, CancellationToken ct = default)
    {
        var bundle = new Bundle { Type = BundleTypeEnum.Transaction, Entry = entries.ToArray() };
        return Deserialize<Bundle>(
            await Send(HttpMethod.Post, "", Serialize(bundle), "application/fhir+json", ct));
    }

    private async Task<Bundle> Search(string url, CancellationToken ct) =>
        Deserialize<Bundle>(await Send(HttpMethod.Get, url, null, null, ct));

    private static string Serialize(Resource resource) =>
        JsonSerializer.Serialize(resource, Helper.JsonSerializerOptions);

    private static T Deserialize<T>(string json) where T : Resource =>
        JsonSerializer.Deserialize<T>(json, Helper.JsonSerializerOptions)!;

    private static IEnumerable<Resource> Resources(Bundle bundle) =>
        bundle.Entry?.Select(entry => entry.Resource).OfType<Resource>() ?? [];

    private async Task<string> Send(HttpMethod method, string url, string? body, string? contentType, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(method, url);
        request.Headers.Accept.ParseAdd("application/fhir+json");
        if (body is not null) request.Content = new StringContent(body, Encoding.UTF8, contentType!);

        using var response = await http.SendAsync(request, ct);
        var content = await response.Content.ReadAsStringAsync(ct);
        if (response.IsSuccessStatusCode) return content;

        // Aidbox redirects to its UI until it is activated.
        var hint = response.StatusCode == HttpStatusCode.Redirect ? " Is Aidbox activated?" : "";
        throw new AidboxException(response.StatusCode,
            $"{method} /fhir/{url} returned {(int)response.StatusCode}.{hint} {content}", content);
    }
}
