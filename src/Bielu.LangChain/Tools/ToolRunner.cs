using System.Text.Json.Nodes;
using Microsoft.Extensions.AI;

namespace Bielu.LangChain;

/// <summary>Runs the tool calls of a model's message through LangChain tools backed by C# functions.</summary>
public sealed class ToolRunner : Runnable<Message, IReadOnlyList<Message>>
{
    /// <summary>Creates a runner for <paramref name="tools"/>, found by the name of each call.</summary>
    public ToolRunner(IEnumerable<AIFunction> tools)
    {
        ArgumentNullException.ThrowIfNull(tools);
        Tools = tools.ToList();
    }

    internal IReadOnlyList<AIFunction> Tools { get; }

    internal override Step Describe() => new ToolsStep(this);
}

internal sealed class ToolsStep(ToolRunner runner) : Step
{
    internal override void Collect(StepRegistry registry)
    {
        foreach (var tool in runner.Tools) registry.Add(tool);
    }

    internal override JsonObject ToJson(StepRegistry registry) => new()
    {
        ["kind"] = "tools",
        ["tools"] = new JsonArray(runner.Tools.Select(tool => (JsonNode)new JsonObject
        {
            ["name"] = tool.Name,
            ["description"] = tool.Description,
            ["host"] = (registry.Models.Count * 2) + registry.IndexOf(tool),
        }).ToArray()),
    };
}
