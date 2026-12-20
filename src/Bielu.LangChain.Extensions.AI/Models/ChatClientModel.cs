using System.Runtime.CompilerServices;
using System.Text.Json;
using Microsoft.Extensions.AI;

namespace Bielu.LangChain.Extensions.AI;

/// <summary>Maps the messages, tools and answers of LangChain to those of an <see cref="IChatClient"/>.</summary>
internal sealed class ChatClientModel(IChatClient client, ChatOptions? options) : IModelClient
{
    public async Task<ModelReply> AnswerAsync(ModelRequest request, CancellationToken cancellationToken)
    {
        var response = await client.GetResponseAsync(ToMessages(request), OptionsFor(request), cancellationToken).ConfigureAwait(false);
        return ToReply(response.Text, response.Messages.SelectMany(m => m.Contents));
    }

    public async IAsyncEnumerable<ModelReply> StreamAsync(ModelRequest request, [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        await foreach (var update in client.GetStreamingResponseAsync(ToMessages(request), OptionsFor(request), cancellationToken).ConfigureAwait(false))
            yield return ToReply(update.Text, update.Contents);
    }

    private static ModelReply ToReply(string text, IEnumerable<AIContent> contents) => new(text)
    {
        ToolCalls = contents.OfType<FunctionCallContent>()
            .Select(c => new ToolCall(c.CallId, c.Name, JsonSerializer.SerializeToElement(c.Arguments, JsonSerializerOptions.Web)))
            .ToList(),
    };

    /// <summary>The options of the model, and the declarations of its tools. The tools never reach the client as functions it could run.</summary>
    private ChatOptions? OptionsFor(ModelRequest request)
    {
        if (request.Tools.Count == 0) return options;
        var withTools = options?.Clone() ?? new ChatOptions();
        withTools.Tools = [.. withTools.Tools ?? [], .. request.Tools.Select(ToolAIFunctionWrapper.Declare)];
        return withTools;
    }

    private static List<ChatMessage> ToMessages(ModelRequest request) => request.Messages.Select(ToMessage).ToList();

    private static ChatMessage ToMessage(Message m)
    {
        var role = ToRole(m.Type);
        if (m.ToolCallId is not null)
            return new ChatMessage(role, [new FunctionResultContent(m.ToolCallId, m.Content)]);
        var message = new ChatMessage(role, m.Content);
        foreach (var call in m.ToolCalls ?? [])
        {
            var arguments = call.Args.ValueKind == JsonValueKind.Object
                ? call.Args.EnumerateObject().ToDictionary(p => p.Name, p => (object?)p.Value.Clone())
                : [];
            message.Contents.Add(new FunctionCallContent(call.Id, call.Name, arguments));
        }

        return message;
    }

    private static ChatRole ToRole(string type) => type switch
    {
        "human" => ChatRole.User,
        "ai" => ChatRole.Assistant,
        "system" => ChatRole.System,
        "tool" => ChatRole.Tool,
        _ => throw new NotSupportedException($"LangChain message type '{type}' has no chat role yet"),
    };
}
