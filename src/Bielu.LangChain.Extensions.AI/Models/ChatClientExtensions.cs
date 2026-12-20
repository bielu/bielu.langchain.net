using Microsoft.Extensions.AI;

namespace Bielu.LangChain.Extensions.AI;

/// <summary>Uses an <see cref="IChatClient"/> as the model of a chain or an agent.</summary>
public static class ChatClientExtensions
{
    /// <summary>The client as a step of a chain.</summary>
    /// <param name="client">Answers each request.</param>
    /// <param name="options">Passed with every request, for the model id, temperature and the like.</param>
    /// <param name="tools">
    /// Tools the model may call. The client is sent their declarations only, so it never runs them: the model
    /// answers with <see cref="Message.ToolCalls"/>, and a <see cref="ToolRunner"/> runs them.
    /// </param>
    public static ChatModel AsChatModel(this IChatClient client, ChatOptions? options = null, IEnumerable<AIFunction>? tools = null) =>
        new(client.AsModelClient(options), tools?.AsTools());

    /// <summary>An agent that asks the client and runs <paramref name="tools"/>.</summary>
    /// <param name="client">Answers each request.</param>
    /// <param name="tools">What the agent may call. The client is sent their declarations only.</param>
    /// <param name="options">Passed with every request to the client.</param>
    public static Agent AsAgent(this IChatClient client, IEnumerable<AIFunction> tools, ChatOptions? options = null) =>
        new(client.AsModelClient(options), tools.AsTools());

    /// <summary>The client as a model, to give to a <see cref="ChatModel"/> or an <see cref="Agent"/> with tools of any kind.</summary>
    public static IModelClient AsModelClient(this IChatClient client, ChatOptions? options = null)
    {
        ArgumentNullException.ThrowIfNull(client);
        return new ChatClientModel(client, options);
    }
}
