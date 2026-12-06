using System.Text.Json.Nodes;
using Microsoft.Extensions.AI;

namespace Bielu.LangChain;

internal static class ToolDescriptions
{
    /// <summary>The tools as the facade builds them: a name, a description, and where their function is among the host functions.</summary>
    public static JsonArray ToJson(IEnumerable<AIFunction> tools, StepRegistry registry) =>
        new(tools.Select(tool => (JsonNode)new JsonObject
        {
            ["name"] = tool.Name,
            ["description"] = tool.Description,
            ["host"] = (registry.Models.Count * 2) + registry.IndexOf(tool),
        }).ToArray());
}
