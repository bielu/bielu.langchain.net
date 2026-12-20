using System.Text.Json;
using TsClr.Runtime.CilBinding;

namespace Bielu.LangChain;

/// <summary>A message as the facade sends it to the model.</summary>
internal sealed record ChatPayload(string Role, string Content, List<ToolCall>? ToolCalls = null, string? ToolCallId = null);

/// <summary>The functions JavaScript calls to ask the model of a chain.</summary>
internal static class ModelHost
{
    /// <summary>The (one answer, a stream) pair of functions the facade calls for <paramref name="model"/>.</summary>
    public static JSValue[] Functions(this ChatModel model, ChainCall call) => [Answer(call, model), Stream(call, model)];

    private static JSValue Answer(ChainCall call, ChatModel model) =>
        call.Runtime.WrapHost(async payload =>
        {
            var reply = await model.Client.AnswerAsync(ToRequest(payload, model), call.Token).ConfigureAwait(false);
            return JsonSerializer.Serialize(reply, LangChainRuntime.Json);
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
                    await foreach (var piece in model.Client.StreamAsync(ToRequest(input, model), call.Token).ConfigureAwait(false))
                    {
                        if (piece.Text.Length == 0 && piece.ToolCalls.Count == 0) continue;
                        var json = JsonSerializer.Serialize(piece, LangChainRuntime.Json);
                        work.Add(() => callbacks[0].Call(JSValue.Undefined, [JSValue.FromString(json)]));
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

    private static ModelRequest ToRequest(string payload, ChatModel model) =>
        new(JsonSerializer.Deserialize<List<ChatPayload>>(payload, LangChainRuntime.Json)!
            .Select(m => new Message(m.Role, m.Content, m.Content, m.ToolCalls, m.ToolCallId))
            .ToList(), model.Tools);
}
