using System.Text.Json;
using TsClr.Runtime.CilBinding;

namespace Bielu.LangChain;

/// <summary>The function JavaScript calls to run a tool written in C#.</summary>
internal static class ToolHost
{
    /// <summary>Runs the tool with the arguments LangChain parsed, and answers with what it produced.</summary>
    public static JSValue Create(ChainCall call, Tool tool) =>
        call.Runtime.WrapHost(argumentsJson => tool.InvokeAsync(JsonElement.Parse(argumentsJson), call.Token), call.Remember);
}
