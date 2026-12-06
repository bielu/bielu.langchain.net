using System.Runtime.CompilerServices;
using Microsoft.Extensions.AI;

namespace Bielu.LangChain.ApiService;

/// <summary>
/// A stand-in for a real model: it answers by echoing the last message, a word at a time when streaming.
/// Replace it with a client for OpenAI, Azure, Ollama or any other <see cref="IChatClient"/>.
/// </summary>
internal sealed class EchoChatClient : IChatClient
{
    public Task<ChatResponse> GetResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null,
        CancellationToken cancellationToken = default) =>
        Task.FromResult(new ChatResponse(new ChatMessage(ChatRole.Assistant, Echo(messages))));

    public async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages,
        ChatOptions? options = null, [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        foreach (var word in Echo(messages).Split(' '))
        {
            await Task.Delay(50, cancellationToken).ConfigureAwait(false);
            yield return new ChatResponseUpdate(ChatRole.Assistant, word + " ");
        }
    }

    public object? GetService(Type serviceType, object? serviceKey = null) => null;

    public void Dispose()
    {
    }

    private static string Echo(IEnumerable<ChatMessage> messages) => "You asked: " + messages.Last().Text;
}
