using Microsoft.Extensions.AI;
using Shouldly;

namespace Bielu.LangChain.Tests;

/// <summary>A chain whose model is answered by an <see cref="IChatClient"/>, on the product DLL.</summary>
[Collection(RuntimeCollection.Name)]
public sealed class ChatClientChainTests(LangChainRuntimeTests.Fixture fixture)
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

    [Fact]
    public async Task Batch_AnswersEveryTopic_InOrder_ThroughTheChainsOwnBatch()
    {
        var client = new FakeChatClient(messages => "answer to: " + messages[^1].Text);
        var topics = Enumerable.Range(0, 5).Select(i => $"topic {i}").ToArray();

        var answers = await fixture.Runtime.RunChainBatchAsync(client, topics).WaitAsync(TimeSpan.FromSeconds(60));

        answers.ShouldBe(topics.Select(t => $"answer to: Tell me about {t}."));
        client.Received.Count.ShouldBe(5);
    }

    [Fact]
    public async Task Stream_DeliversEachPieceTheClientStreams_InOrder()
    {
        var client = new FakeChatClient(_ => "unused", ["Hel", "lo", " there"]);
        var chunks = new List<string>();

        await fixture.Runtime.RunChainStreamAsync(client, "chains", chunks.Add).WaitAsync(TimeSpan.FromSeconds(60));

        chunks.ShouldBe(["Hel", "lo", " there"]);
        client.StreamedFrom.ShouldHaveSingleItem()[0].Text.ShouldBe("Tell me about chains.");
    }

    [Fact]
    public async Task Stream_WhenTheClientFailsPartWay_DeliversWhatCameFirst_ThenFaults()
    {
        var client = new FakeChatClient(_ => "unused", ["Hel", null]);
        var chunks = new List<string>();

        var call = fixture.Runtime.RunChainStreamAsync(client, "chains", chunks.Add).WaitAsync(TimeSpan.FromSeconds(60));

        var error = await Should.ThrowAsync<InvalidOperationException>(() => call);
        error.Message.ShouldContain("stream broke");
        chunks.ShouldBe(["Hel"]);
    }

    /// <summary>Answers with <c>answer</c>; streams <c>pieces</c>, where a null piece throws.</summary>
    private sealed class FakeChatClient(Func<IList<ChatMessage>, string> answer, string?[]? pieces = null) : IChatClient
    {
        public List<IList<ChatMessage>> Received { get; } = [];

        public List<IList<ChatMessage>> StreamedFrom { get; } = [];

        public Task<ChatResponse> GetResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null,
            CancellationToken cancellationToken = default)
        {
            var list = messages.ToList();
            lock (Received) Received.Add(list);
            return Task.FromResult(new ChatResponse(new ChatMessage(ChatRole.Assistant, answer(list))));
        }

        public async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages,
            ChatOptions? options = null, [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken cancellationToken = default)
        {
            StreamedFrom.Add(messages.ToList());
            foreach (var piece in pieces ?? [])
            {
                await Task.Yield();
                if (piece is null) throw new InvalidOperationException("stream broke");
                yield return new ChatResponseUpdate(ChatRole.Assistant, piece);
            }
        }

        public object? GetService(Type serviceType, object? serviceKey = null) => null;

        public void Dispose()
        {
        }
    }
}
