using System.Text.Json;

namespace Bielu.LangChain;

/// <summary>The function JavaScript calls to run a tool written in C#.</summary>
internal static class ToolHost
{
    /// <summary>
    /// Runs the tool with the arguments LangChain parsed, and answers with what it produced. With the id of the call, the caller of
    /// the run gets the message with the result from here, not through JavaScript.
    /// </summary>
    public static Func<string, string?, Task<string>> Create(ChainCall call, Tool tool) =>
        (argumentsJson, callId) => call.RunAsync(async () =>
        {
            var result = await tool.InvokeAsync(JsonElement.Parse(argumentsJson), call.Token).ConfigureAwait(false);
            if (callId is not null) call.OnMessage!(new Message("tool", result, result, ToolCallId: callId));
            return result;
        });
}
