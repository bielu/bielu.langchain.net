using System.Globalization;
using System.Text;
using System.Text.Json;

namespace Bielu.LangChain;

/// <summary>
/// A conversation as text, on its way to JavaScript or back. For each message a line with its type and the lengths of its text, of the id of
/// the call it answers (-1 for none) and of its tool calls, then these three. Only the tool calls are JSON: most of a conversation is text, which
/// would be escaped on one side and read back on the other. messages.ts and models.ts of the facade have the other side.
/// </summary>
internal static class MessageText
{
    /// <summary>Marks a conversation where JavaScript takes any input: no JSON starts with it.</summary>
    private const char Mark = '#';

    /// <summary>The input of a chain: a conversation when the chain starts with an agent, which takes one, and JSON otherwise.</summary>
    public static string Input<TIn>(IReadOnlyList<Step> steps, TIn input) =>
        steps[0] is AgentStep && input is PromptValue { Text: not null, Messages: not null } prompt && prompt.Messages.All(CanBeWritten)
            ? Write(prompt.Messages)
            : JsonSerializer.Serialize(input, LangChainRuntime.Json);

    /// <summary>Reads what toPayload of the facade writes.</summary>
    public static List<Message> Read(string payload)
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

    /// <summary>Anything unusual goes as JSON, so that LangChain answers it as it always did.</summary>
    private static bool CanBeWritten(Message message) => message is { Type: "human" or "ai" or "system" or "tool", Content: not null };

    private static string Write(IReadOnlyList<Message> messages)
    {
        var text = new StringBuilder().Append(Mark);
        foreach (var message in messages)
        {
            var calls = message.ToolCalls is null ? "" : JsonSerializer.Serialize(message.ToolCalls, LangChainRuntime.Json);
            text.Append(CultureInfo.InvariantCulture, $"{message.Type} {message.Content.Length} {message.ToolCallId?.Length ?? -1} {calls.Length}\n")
                .Append(message.Content).Append(message.ToolCallId).Append(calls);
        }

        return text.ToString();
    }
}
