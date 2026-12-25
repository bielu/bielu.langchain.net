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
        (Func<string, Action<string, bool>, Task>)((payload, onChunk) => call.RunAsync(() => StreamAsync(model, payload, onChunk, call.Token))),
    ];

    /// <summary>Stands in for the functions of a provider's model, which LangChain.js asks itself.</summary>
    private static readonly Func<string, Task<string>> NotCalled = _ => throw new InvalidOperationException("A provider's model has no C# client");

    private static async Task<string> AnswerAsync(ChatModel model, string payload, CancellationToken cancellationToken)
    {
        var reply = await model.Client!.AnswerAsync(ToRequest(payload, model), cancellationToken).ConfigureAwait(false);
        return JsonSerializer.Serialize(reply, LangChainRuntime.Json);
    }

    private static async Task<bool> StreamAsync(ChatModel model, string payload, Action<string, bool> onChunk, CancellationToken cancellationToken)
    {
        await foreach (var piece in model.Client!.StreamAsync(ToRequest(payload, model), cancellationToken).ConfigureAwait(false))
        {
            // Most pieces are only text, which needs no JSON
            if (piece.ToolCalls.Count > 0) onChunk(JsonSerializer.Serialize(piece, LangChainRuntime.Json), false);
            else if (piece.Text.Length > 0) onChunk(piece.Text, true);
        }

        return true;
    }

    private static ModelRequest ToRequest(string payload, ChatModel model) =>
        new(JsonSerializer.Deserialize<List<ChatPayload>>(payload, LangChainRuntime.Json)!
            .Select(m => new Message(m.Role, m.Content, m.Content, m.ToolCalls, m.ToolCallId))
            .ToList(), model.Tools);
}
