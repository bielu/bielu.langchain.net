using System.Text.Json;
using Microsoft.Extensions.AI;

namespace Bielu.LangChain.Extensions.AI;

/// <summary>An <see cref="AIFunction"/> as LangChain runs it.</summary>
internal sealed class ToolAIFunctionWrapper(AIFunction function) : Tool
{
    public override string Name => function.Name;

    public override string Description => function.Description;

    public override JsonElement? ArgumentsSchema => function.JsonSchema;

    public override async Task<string> InvokeAsync(JsonElement arguments, CancellationToken cancellationToken)
    {
        var values = new AIFunctionArguments(arguments.EnumerateObject().ToDictionary(p => p.Name, p => (object?)p.Value));
        var result = await function.InvokeAsync(values, cancellationToken).ConfigureAwait(false);
        return result switch
        {
            null => string.Empty,
            string text => text,
            JsonElement { ValueKind: JsonValueKind.String } element => element.GetString()!,
            _ => JsonSerializer.Serialize(result, JsonSerializerOptions.Web),
        };
    }

    /// <summary>What a chat client is told about a tool of any kind, without a way to run it.</summary>
    public static AITool Declare(Tool tool) => tool is ToolAIFunctionWrapper own
        ? own.AsDeclaration()
        : AIFunctionFactory.CreateDeclaration(tool.Name, tool.Description, tool.ArgumentsSchema ?? AnyObject);

    private static readonly JsonElement AnyObject = JsonElement.Parse("""{"type":"object"}""");

    private AIFunctionDeclaration AsDeclaration() => function.AsDeclarationOnly();
}
