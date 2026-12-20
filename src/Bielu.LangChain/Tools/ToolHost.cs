using System.Text.Json;

namespace Bielu.LangChain;

/// <summary>The function JavaScript calls to run a tool written in C#.</summary>
internal static class ToolHost
{
    /// <summary>Runs the tool with the arguments LangChain parsed, and answers with what it produced.</summary>
    public static Func<string, Task<string>> Create(ChainCall call, Tool tool) =>
        argumentsJson => call.RunAsync(() => tool.InvokeAsync(JsonElement.Parse(argumentsJson), call.Token));
}
