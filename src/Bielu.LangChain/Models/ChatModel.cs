using System.Text.Json.Nodes;

namespace Bielu.LangChain;

/// <summary>A chat model whose answers come from an <see cref="IModelClient"/>.</summary>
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

    internal IModelClient Client { get; }

    internal IReadOnlyList<Tool> Tools { get; }

    internal override Step Describe() => new ModelStep(this);
}

internal sealed class ModelStep(ChatModel model) : Step
{
    internal override void Collect(StepRegistry registry)
    {
        registry.Add(model);
    }

    internal override JsonObject ToJson(StepRegistry registry) => new()
    {
        ["kind"] = "model",
        ["model"] = registry.IndexOf(model),
    };
}
