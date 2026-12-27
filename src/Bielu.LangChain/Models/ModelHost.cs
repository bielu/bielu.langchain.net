using System.Globalization;
using System.Text;
using System.Text.Json;

namespace Bielu.LangChain;

/// <summary>The functions JavaScript calls to ask the model of a chain.</summary>
internal static class ModelHost
{
    /// <summary>The (one answer, a stream) pair of functions the facade calls for <paramref name="model"/>.</summary>
    public static object[] Functions(this ChatModel model, ChainCall call) => model.Client is null ? [NotCalled, NotCalled] :
    [
        (Func<string, Task<string>>)(payload => call.RunAsync(() => AnswerAsync(model, payload, call.Token))),
        (Func<string, bool, Action<string, bool>, Task<string?>>)((payload, direct, onChunk) =>
            call.RunAsync(() => StreamAsync(model, payload, direct ? call.OnMessage : null, onChunk, call.Token))),
    ];

    /// <summary>Stands in for the functions of a provider's model, which LangChain.js asks itself.</summary>
    private static readonly Func<string, Task<string>> NotCalled = _ => throw new InvalidOperationException("A provider's model has no C# client");

    private static async Task<string> AnswerAsync(ChatModel model, string payload, CancellationToken cancellationToken)
    {
        var reply = await model.Client!.AnswerAsync(ToRequest(payload, model), cancellationToken).ConfigureAwait(false);
        return JsonSerializer.Serialize(reply, LangChainRuntime.Json);
    }

    /// <summary>
    /// Gives each piece of text, and at the end the message with the tool calls, to <paramref name="onMessage"/>, the caller of the run.
    /// JavaScript gets the calls and the whole text. Without that, all goes through JavaScript and null is returned.
    /// </summary>
    private static async Task<string?> StreamAsync(ChatModel model, string payload, Action<Message>? onMessage, Action<string, bool> onChunk, CancellationToken cancellationToken)
    {
        var whole = onMessage is null ? null : new StringBuilder();
        List<ToolCall>? calls = null;
        await foreach (var piece in model.Client!.StreamAsync(ToRequest(payload, model), cancellationToken).ConfigureAwait(false))
        {
            var rest = piece;
            if (onMessage is not null && piece.Text.Length > 0)
            {
                whole!.Append(piece.Text);
                onMessage(new Message("ai", piece.Text, piece.Text));
                rest = piece with { Text = "" };
            }

            // Most pieces are only text, which needs no JSON
            if (rest.ToolCalls.Count > 0)
            {
                onChunk(JsonSerializer.Serialize(rest, LangChainRuntime.Json), false);
                // The arguments may belong to a document that the client disposes
                if (onMessage is not null) (calls ??= []).AddRange(rest.ToolCalls.Select(c => c with { Args = c.Args.Clone() }));
            }
            else if (rest.Text.Length > 0)
            {
                onChunk(rest.Text, true);
            }
        }

        if (calls is not null) onMessage!(new Message("ai", "", "", calls));

        return whole?.ToString();
    }

    private static ModelRequest ToRequest(string payload, ChatModel model) => new(ReadMessages(payload), model.Tools);

    /// <summary>
    /// The conversation as toPayload of the facade writes it: for each message a line with its type and the lengths of its text, of the
    /// id of the call it answers (-1 for none) and of its tool calls (JSON), then these three.
    /// </summary>
    internal static List<Message> ReadMessages(string payload)
    {
        var messages = new List<Message>();
        var at = 0;
        while (at < payload.Length)
        {
            var line = payload[at..payload.IndexOf('\n', at)];
            at += line.Length + 1;
            var parts = line.Split(' ');
            var text = Next(int.Parse(parts[1], CultureInfo.InvariantCulture))!;
            var callId = Next(int.Parse(parts[2], CultureInfo.InvariantCulture));
            var calls = Next(int.Parse(parts[3], CultureInfo.InvariantCulture))!;
            messages.Add(new Message(parts[0], text, text, calls.Length == 0 ? null : JsonSerializer.Deserialize<List<ToolCall>>(calls, LangChainRuntime.Json), callId));
        }

        return messages;

        string? Next(int length)
        {
            if (length < 0) return null;
            var part = payload.Substring(at, length);
            at += length;
            return part;
        }
    }
}
