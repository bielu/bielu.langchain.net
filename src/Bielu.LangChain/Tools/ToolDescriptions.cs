using System.Text.Json.Nodes;

namespace Bielu.LangChain;

internal static class ToolDescriptions
{
    /// <summary>
    /// The tools as the facade builds them: a name, a description, where their function is among the host functions, and the
    /// schema of the arguments, which only a provider's model uses.
    /// </summary>
    public static JsonArray ToJson(IEnumerable<Tool> tools, StepRegistry registry) =>
        new(tools.Select(tool => (JsonNode)new JsonObject
        {
            ["name"] = tool.Name,
            ["description"] = tool.Description,
            ["host"] = (registry.Models.Count * 2) + registry.IndexOf(tool),
            ["schema"] = tool.ArgumentsSchema is { } schema ? JsonNode.Parse(schema.GetRawText()) : null,
        }).ToArray());
}
