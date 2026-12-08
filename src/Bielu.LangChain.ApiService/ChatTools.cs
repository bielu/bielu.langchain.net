using Microsoft.Extensions.AI;

namespace Bielu.LangChain.ApiService;

/// <summary>The C# functions the chat agent may call.</summary>
internal static class ChatTools
{
    public static IReadOnlyList<AIFunction> All { get; } =
    [
        AIFunctionFactory.Create(
            (string? timeZone) => TimeNow(timeZone),
            "get_current_time",
            "Gets the current date and time. Pass an IANA time zone such as Europe/Warsaw, or leave it out for UTC."),
        AIFunctionFactory.Create(
            (double a, double b) => a + b,
            "add",
            "Adds two numbers a and b and returns the sum."),
    ];

    private static string TimeNow(string? timeZone)
    {
        try
        {
            var zone = string.IsNullOrWhiteSpace(timeZone) ? TimeZoneInfo.Utc : TimeZoneInfo.FindSystemTimeZoneById(timeZone);
            return TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, zone).ToString("yyyy-MM-dd HH:mm:ss zzz", System.Globalization.CultureInfo.InvariantCulture);
        }
        catch (TimeZoneNotFoundException)
        {
            return $"Unknown time zone '{timeZone}'.";
        }
    }
}
