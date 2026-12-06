using System.Text.Json.Nodes;
using Microsoft.Extensions.AI;

namespace Bielu.LangChain;

/// <summary>The conversation an agent ends with: the messages it was given, and what it added.</summary>
public sealed record AgentResult(IReadOnlyList<Message> Messages)
{
    /// <summary>The last message, which is the agent's answer.</summary>
    public Message Answer => Messages[^1];
}

/// <summary>
/// An agent made by LangChain's <c>createAgent</c>: it asks the model, runs the tools the model calls, and asks again
/// until the model answers without a call. The model is an <see cref="IChatClient"/> and the tools are C# functions.
/// </summary>
public sealed class Agent : Runnable<PromptValue, AgentResult>
{
    /// <summary>Creates an agent.</summary>
    /// <param name="client">Answers each request.</param>
    /// <param name="tools">What the agent may call. The client is sent their declarations only.</param>
    /// <param name="options">Passed with every request to the client.</param>
    public Agent(IChatClient client, IEnumerable<AIFunction> tools, ChatOptions? options = null)
    {
        ArgumentNullException.ThrowIfNull(client);
        ArgumentNullException.ThrowIfNull(tools);
        Model = new ChatModel(client, options, tools);
    }

    internal ChatModel Model { get; }

    internal override Step Describe() => new AgentStep(Model);
}

internal sealed class AgentStep(ChatModel model) : Step
{
    internal override void Collect(StepRegistry registry)
    {
        registry.Add(model);
        foreach (var tool in model.Tools) registry.Add(tool);
    }

    internal override JsonObject ToJson(StepRegistry registry) => new()
    {
        ["kind"] = "agent",
        ["model"] = registry.IndexOf(model),
        ["tools"] = ToolDescriptions.ToJson(model.Tools, registry),
    };
}
