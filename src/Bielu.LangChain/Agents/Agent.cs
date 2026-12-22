using System.Text.Json.Nodes;

namespace Bielu.LangChain;

/// <summary>The conversation an agent ends with: the messages it was given, and what it added.</summary>
public sealed record AgentResult(IReadOnlyList<Message> Messages)
{
    /// <summary>The last message, which is the agent's answer.</summary>
    public Message Answer => Messages[^1];
}

/// <summary>
/// An agent made by LangChain's <c>createAgent</c>: it asks the model, runs the tools the model calls, and asks again
/// until the model answers without a call. The model is an <see cref="IModelClient"/> or a provider's <see cref="CompiledModel"/>,
/// and the tools run in C#.
/// </summary>
public sealed class Agent : Runnable<PromptValue, AgentResult>
{
    /// <summary>Creates an agent.</summary>
    /// <param name="client">Answers each request.</param>
    /// <param name="tools">What the agent may call. The client never runs them itself.</param>
    public Agent(IModelClient client, IEnumerable<Tool> tools)
    {
        ArgumentNullException.ThrowIfNull(client);
        ArgumentNullException.ThrowIfNull(tools);
        Model = new ChatModel(client, tools);
    }

    /// <summary>Creates an agent over a provider's model: LangChain.js asks the service itself.</summary>
    /// <param name="model">The provider's model and its options.</param>
    /// <param name="tools">What the agent may call. The service is told about them, with their <see cref="Tool.ArgumentsSchema"/>.</param>
    public Agent(CompiledModel model, IEnumerable<Tool> tools)
    {
        ArgumentNullException.ThrowIfNull(model);
        ArgumentNullException.ThrowIfNull(tools);
        Model = new ChatModel(model, tools);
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

    internal override JsonObject ToJson(StepRegistry registry)
    {
        var json = ModelStep.Describe(model, registry, "agent");
        json["tools"] = ToolDescriptions.ToJson(model.Tools, registry);
        return json;
    }
}
