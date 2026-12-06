using System.Text.Json.Nodes;
using Microsoft.Extensions.AI;

namespace Bielu.LangChain;

/// <summary>A chat model whose answers come from an <see cref="IChatClient"/>.</summary>
public sealed class ChatModel : Runnable<PromptValue, Message>
{
    /// <summary>Creates a chat model over <paramref name="client"/>.</summary>
    /// <param name="client">Answers each request.</param>
    /// <param name="options">Passed with every request, for the model id, temperature and the like.</param>
    /// <param name="tools">
    /// Tools the model may call. The client is sent their declarations only, so it never runs them: the model
    /// answers with <see cref="Message.ToolCalls"/>, and a <see cref="ToolRunner"/> runs them. Tools cannot be streamed yet.
    /// </param>
    public ChatModel(IChatClient client, ChatOptions? options = null, IEnumerable<AIFunction>? tools = null)
    {
        ArgumentNullException.ThrowIfNull(client);
        Client = client;
        Options = options;
        Tools = tools?.ToList() ?? [];
    }

    internal IChatClient Client { get; }

    internal ChatOptions? Options { get; }

    internal IReadOnlyList<AIFunction> Tools { get; }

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
