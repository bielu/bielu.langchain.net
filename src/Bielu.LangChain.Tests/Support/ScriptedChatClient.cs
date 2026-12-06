using Microsoft.Extensions.AI;

namespace Bielu.LangChain.Tests;

/// <summary>Answers each call with the next function of the script, and records what it was sent.</summary>
internal sealed class ScriptedChatClient(params Func<IList<ChatMessage>, ChatMessage>[] script) : IChatClient
{
    public List<IList<ChatMessage>> Received { get; } = [];

    public List<ChatOptions?> Options { get; } = [];

    public Task<ChatResponse> GetResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null,
        CancellationToken cancellationToken = default)
    {
        var list = messages.ToList();
        Received.Add(list);
        Options.Add(options);
        return Task.FromResult(new ChatResponse(script[Received.Count - 1](list)));
    }

    public IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages,
        ChatOptions? options = null, CancellationToken cancellationToken = default) =>
        throw new NotSupportedException("The scripted client does not stream");

    public object? GetService(Type serviceType, object? serviceKey = null) => null;

    public void Dispose()
    {
    }
}
