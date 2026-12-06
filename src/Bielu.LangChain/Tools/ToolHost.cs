using System.Text.Json;
using Microsoft.Extensions.AI;
using TsClr.Runtime.CilBinding;

namespace Bielu.LangChain;

/// <summary>The function JavaScript calls to run a tool written in C#.</summary>
internal static class ToolHost
{
    /// <summary>Runs the tool with the arguments LangChain parsed, and answers with what it produced as text.</summary>
    public static JSValue Create(ChainCall call, AIFunction tool) =>
        call.Runtime.WrapHost(async argumentsJson =>
        {
            var values = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(argumentsJson, LangChainRuntime.Json) ?? [];
            var arguments = new AIFunctionArguments(values.ToDictionary(p => p.Key, p => (object?)p.Value));
            var result = await tool.InvokeAsync(arguments, call.Token).ConfigureAwait(false);
            return result switch
            {
                null => string.Empty,
                string text => text,
                JsonElement { ValueKind: JsonValueKind.String } element => element.GetString()!,
                _ => JsonSerializer.Serialize(result, LangChainRuntime.Json),
            };
        },
            call.Remember);
}
