using System.Text.Json;
using Microsoft.Extensions.AI;
using TsClr.Runtime.CilBinding;

namespace Bielu.LangChain;

/// <summary>A message as the facade sends it to the chat client.</summary>
internal sealed record ChatPayload(string Role, string Content, List<ToolCall>? ToolCalls = null, string? ToolCallId = null);

/// <summary>What the facade receives for one answer of a chat client.</summary>
internal sealed record ModelAnswer(string Text, List<ToolCall> ToolCalls);

/// <summary>Connects the chat model of a chain to its <see cref="IChatClient"/>: the functions JavaScript calls, and the mapping of messages.</summary>
internal static class ChatClientAdapter
{
    /// <summary>The (one answer, a stream) pair of functions the facade calls for <paramref name="model"/>.</summary>
    public static JSValue[] Functions(this ChatModel model, ChainCall call) => [Answer(call, model), Stream(call, model)];

    private static JSValue Answer(ChainCall call, ChatModel model) =>
        call.Runtime.WrapHost(async payload =>
        {
            var response = await model.Client.GetResponseAsync(ToMessages(payload), OptionsOf(model), call.Token).ConfigureAwait(false);
            var calls = response.Messages.SelectMany(m => m.Contents).OfType<FunctionCallContent>()
                .Select(c => new ToolCall(c.CallId, c.Name, JsonSerializer.SerializeToElement(c.Arguments, LangChainRuntime.Json)))
                .ToList();
            return JsonSerializer.Serialize(new ModelAnswer(response.Text, calls), LangChainRuntime.Json);
        },
            call.Remember);

    private static JSValue Stream(ChainCall call, ChatModel model) =>
        JSValue.FromObject(new JSNativeFunction((thisArg, args) =>
        {
            // The JavaScript side passes (input, onChunk, done, fail). Lambdas keep the functions as an array,
            // see RuntimeAssemblyResolver
            var input = args[0].ToStringJS();
            var callbacks = args[1..];
            var work = call.Runtime._work;
            _ = Task.Run(async () =>
            {
                try
                {
                    await foreach (var update in model.Client.GetStreamingResponseAsync(ToMessages(input), OptionsOf(model), call.Token).ConfigureAwait(false))
                    {
                        var piece = Piece(update);
                        if (piece is not null)
                            work.Add(() => callbacks[0].Call(JSValue.Undefined, [JSValue.FromString(piece)]));
                    }

                    work.Add(() => callbacks[1].Call(JSValue.Undefined, []));
                }
                catch (Exception ex)
                {
                    var id = call.Remember(ex);
                    work.Add(() => callbacks[2].Call(JSValue.Undefined, [JSValue.FromString(id)]));
                }
            });
            return JSValue.Undefined;
        }, "streamHost", 4));

    /// <summary>One update as the facade receives it: its text and the tool calls it carries. Nothing is sent for an update with neither.</summary>
    private static string? Piece(ChatResponseUpdate update)
    {
        var text = update.Text;
        var calls = update.Contents.OfType<FunctionCallContent>()
            .Select(c => new ToolCall(c.CallId, c.Name, JsonSerializer.SerializeToElement(c.Arguments, LangChainRuntime.Json)))
            .ToList();
        return text.Length == 0 && calls.Count == 0 ? null : JsonSerializer.Serialize(new ModelAnswer(text, calls), LangChainRuntime.Json);
    }

    /// <summary>What the client is sent: the options of the model, and the declarations of its tools. The tools never reach the client as functions it could run.</summary>
    private static ChatOptions? OptionsOf(ChatModel model)
    {
        if (model.Tools.Count == 0) return model.Options;
        var options = model.Options?.Clone() ?? new ChatOptions();
        options.Tools = [.. options.Tools ?? [], .. model.Tools.Select(tool => (AITool)tool.AsDeclarationOnly())];
        return options;
    }

    private static List<ChatMessage> ToMessages(string payload) =>
        JsonSerializer.Deserialize<List<ChatPayload>>(payload, LangChainRuntime.Json)!.Select(ToMessage).ToList();

    private static ChatMessage ToMessage(ChatPayload m)
    {
        var role = ToRole(m.Role);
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
