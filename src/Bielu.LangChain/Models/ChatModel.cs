using System.Text.Json.Nodes;

namespace Bielu.LangChain;

/// <summary>A chat model whose answers come from an <see cref="IModelClient"/>, or from a provider package (<see cref="CompiledModel"/>).</summary>
public sealed class ChatModel : Runnable<PromptValue, Message>
{
    /// <summary>Creates a chat model over <paramref name="client"/>.</summary>
    /// <param name="client">Answers each request.</param>
    /// <param name="tools">
    /// Tools the model may call. The client only tells the model about them and never runs them: the model
    /// answers with <see cref="Message.ToolCalls"/>, and a <see cref="ToolRunner"/> runs them. Tools cannot be streamed yet.
    /// </param>
    public ChatModel(IModelClient client, IEnumerable<Tool>? tools = null)
    {
        ArgumentNullException.ThrowIfNull(client);
        Client = client;
        Tools = tools?.ToList() ?? [];
    }

    /// <summary>Creates a chat model of a provider package: LangChain.js asks the service itself.</summary>
    /// <param name="model">The provider's model and its options.</param>
    /// <param name="tools">
    /// Tools the model may call. The service is told about them, with their <see cref="Tool.ArgumentsSchema"/>, and never runs them:
    /// the model answers with <see cref="Message.ToolCalls"/>, and a <see cref="ToolRunner"/> runs them.
    /// </param>
    public ChatModel(CompiledModel model, IEnumerable<Tool>? tools = null)
    {
        ArgumentNullException.ThrowIfNull(model);
        Compiled = model;
        Tools = tools?.ToList() ?? [];
    }

    /// <summary>Null for a model of a provider package.</summary>
    internal IModelClient? Client { get; }

    /// <summary>Null for a model whose answers come from C#.</summary>
    internal CompiledModel? Compiled { get; }

    internal IReadOnlyList<Tool> Tools { get; }

    internal override Step Describe() => new ModelStep(this);
}

internal sealed class ModelStep(ChatModel model) : Step
{
    internal override void Collect(StepRegistry registry)
    {
        registry.Add(model);
        // A model in C# is given the tools with each request; a provider's model has them declared in the chain
        if (model.Compiled is not null)
        {
            foreach (var tool in model.Tools) registry.Add(tool);
        }
    }

    internal override JsonObject ToJson(StepRegistry registry)
    {
        var json = Describe(model, registry, "model");
        if (model.Compiled is not null && model.Tools.Count > 0) json["tools"] = ToolDescriptions.ToJson(model.Tools, registry);
        return json;
    }

    /// <summary>The model as the facade makes it: the index of its pair of functions, and for a provider's model its name and options.</summary>
    internal static JsonObject Describe(ChatModel model, StepRegistry registry, string kind)
    {
        var json = new JsonObject
        {
            ["kind"] = kind,
            ["model"] = registry.IndexOf(model),
        };
        if (model.Compiled is { } compiled)
        {
            json["provider"] = compiled.Provider;
            json["options"] = compiled.ToOptions();
        }

        return json;
    }
}
