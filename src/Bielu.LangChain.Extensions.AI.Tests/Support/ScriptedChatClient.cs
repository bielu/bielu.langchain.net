using System.Runtime.CompilerServices;
using Microsoft.Extensions.AI;

namespace Bielu.LangChain.Extensions.AI.Tests;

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

    /// <summary>Streams the next message of the script: its text a word at a time, then each of its other contents in an update of its own.</summary>
    public async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages,
        ChatOptions? options = null, [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        var response = await GetResponseAsync(messages, options, cancellationToken).ConfigureAwait(false);
        foreach (var message in response.Messages)
        {
            foreach (var content in message.Contents)
            {
                if (content is TextContent text)
                {
                    foreach (var word in text.Text.Split(' ').Select((w, i) => i == 0 ? w : " " + w))
                        yield return new ChatResponseUpdate(ChatRole.Assistant, word);
                }
                else
                {
                    yield return new ChatResponseUpdate(ChatRole.Assistant, [content]);
                }
            }
        }
    }

    public object? GetService(Type serviceType, object? serviceKey = null) => null;

    public void Dispose()
    {
    }
}
