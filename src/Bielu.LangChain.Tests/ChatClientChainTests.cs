using Microsoft.Extensions.AI;
using Shouldly;

namespace Bielu.LangChain.Tests;

/// <summary>A chain whose model is answered by an <see cref="IChatClient"/>, on the product DLL.</summary>
public sealed class ChatClientChainTests(LangChainRuntimeTests.Fixture fixture)
    : IClassFixture<LangChainRuntimeTests.Fixture>
{
    [Fact]
    public async Task Chain_SendsTheFormattedPromptToTheClient_AndReturnsItsAnswer()
    {
        var client = new FakeChatClient(_ => "Hello there");

        var answer = await fixture.Runtime.RunChainAsync(client, "chains").WaitAsync(TimeSpan.FromSeconds(60));

        answer.ShouldBe("Hello there");
        var sent = client.Received.ShouldHaveSingleItem();
        sent.ShouldHaveSingleItem().Role.ShouldBe(ChatRole.User);
        sent[0].Text.ShouldBe("Tell me about chains.");
    }

    [Fact]
    public async Task Chain_WhenTheClientFails_FaultsWithItsMessage()
    {
        var client = new FakeChatClient(_ => throw new InvalidOperationException("model is down"));

        var call = fixture.Runtime.RunChainAsync(client, "chains").WaitAsync(TimeSpan.FromSeconds(60));

        var error = await Should.ThrowAsync<InvalidOperationException>(() => call);
        error.Message.ShouldContain("model is down");
    }

    private sealed class FakeChatClient(Func<IList<ChatMessage>, string> answer) : IChatClient
    {
        public List<IList<ChatMessage>> Received { get; } = [];

        public Task<ChatResponse> GetResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null,
            CancellationToken cancellationToken = default)
        {
            var list = messages.ToList();
            Received.Add(list);
            return Task.FromResult(new ChatResponse(new ChatMessage(ChatRole.Assistant, answer(list))));
        }

        public IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages,
            ChatOptions? options = null, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public object? GetService(Type serviceType, object? serviceKey = null) => null;

        public void Dispose()
        {
        }
    }
}
