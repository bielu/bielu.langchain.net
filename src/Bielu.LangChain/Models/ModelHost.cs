using System.Text;
using System.Text.Json;

namespace Bielu.LangChain;

/// <summary>A message as the facade sends it to the model.</summary>
internal sealed record ChatPayload(string Role, string Content, List<ToolCall>? ToolCalls = null, string? ToolCallId = null);

/// <summary>The functions JavaScript calls to ask the model of a chain.</summary>
internal static class ModelHost
{
    /// <summary>The (one answer, a stream) pair of functions the facade calls for <paramref name="model"/>.</summary>
    public static object[] Functions(this ChatModel model, ChainCall call) => model.Client is null ? [NotCalled, NotCalled] :
    [
        (Func<string, Task<string>>)(payload => call.RunAsync(() => AnswerAsync(model, payload, call.Token))),
        (Func<string, bool, Action<string, bool>, Task<string?>>)((payload, direct, onChunk) =>
            call.RunAsync(() => StreamAsync(model, payload, direct ? call.OnText : null, onChunk, call.Token))),
    ];

    /// <summary>Stands in for the functions of a provider's model, which LangChain.js asks itself.</summary>
    private static readonly Func<string, Task<string>> NotCalled = _ => throw new InvalidOperationException("A provider's model has no C# client");

    private static async Task<string> AnswerAsync(ChatModel model, string payload, CancellationToken cancellationToken)
    {
        var reply = await model.Client!.AnswerAsync(ToRequest(payload, model), cancellationToken).ConfigureAwait(false);
        return JsonSerializer.Serialize(reply, LangChainRuntime.Json);
    }

    /// <summary>
    /// Gives text to <paramref name="onText"/>, the caller of the run, and returns it whole for JavaScript. Without that, all goes
    /// through JavaScript and null is returned.
    /// </summary>
    private static async Task<string?> StreamAsync(ChatModel model, string payload, Action<string>? onText, Action<string, bool> onChunk, CancellationToken cancellationToken)
    {
        var whole = onText is null ? null : new StringBuilder();
        await foreach (var piece in model.Client!.StreamAsync(ToRequest(payload, model), cancellationToken).ConfigureAwait(false))
        {
            var rest = piece;
            if (onText is not null && piece.Text.Length > 0)
            {
                whole!.Append(piece.Text);
                onText(piece.Text);
                rest = piece with { Text = "" };
            }

            // Most pieces are only text, which needs no JSON
            if (rest.ToolCalls.Count > 0) onChunk(JsonSerializer.Serialize(rest, LangChainRuntime.Json), false);
            else if (rest.Text.Length > 0) onChunk(rest.Text, true);
        }

        return whole?.ToString();
    }

    private static ModelRequest ToRequest(string payload, ChatModel model) =>
        new(JsonSerializer.Deserialize<List<ChatPayload>>(payload, LangChainRuntime.Json)!
            .Select(m => new Message(m.Role, m.Content, m.Content, m.ToolCalls, m.ToolCallId))
            .ToList(), model.Tools);
}
