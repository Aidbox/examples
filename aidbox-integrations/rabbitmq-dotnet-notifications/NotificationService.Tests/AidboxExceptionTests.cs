using System.Net;
using NotificationService.Aidbox;
using Xunit;

namespace NotificationService.Tests;

public class AidboxExceptionTests
{
    private const string Conflict = """{"resourceType": "OperationOutcome", "issue": [{"severity": "fatal", "code": "conflict"}]}""";
    private const string Invalid = """{"resourceType": "OperationOutcome", "issue": [{"severity": "fatal", "code": "invalid"}]}""";

    [Theory]
    [InlineData(HttpStatusCode.BadRequest, Invalid, true)]
    [InlineData(HttpStatusCode.UnprocessableEntity, Invalid, true)]
    [InlineData(HttpStatusCode.BadRequest, "<html>", true)]
    [InlineData(HttpStatusCode.BadRequest, "{}", true)]
    [InlineData(HttpStatusCode.BadRequest, Conflict, false)] // parallel transactions
    [InlineData(HttpStatusCode.PreconditionFailed, Conflict, false)]
    [InlineData(HttpStatusCode.ServiceUnavailable, "", false)]
    public void Only_gives_up_on_requests_that_can_never_succeed(HttpStatusCode status, string content, bool permanent) =>
        Assert.Equal(permanent, new AidboxException(status, "", content).IsPermanent);
}
