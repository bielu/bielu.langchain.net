using System.Runtime.CompilerServices;
using Microsoft.Extensions.AI;
using Shouldly;

namespace Bielu.LangChain.Extensions.AI.Tests;

/// <summary>Chains built from C#, with the model answered by an <see cref="IChatClient"/>, on the product DLL.</summary>
[Collection(RuntimeCollection.Name)]
public sealed class ChatClientChainTests(RuntimeFixture fixture)
{
    private static readonly TimeSpan Limit = TimeSpan.FromSeconds(60);

    private LangChainRuntime Runtime => fixture.Runtime;

    private static IReadOnlyDictionary<string, object?> Topic(string topic) =>
        new Dictionary<string, object?> { ["topic"] = topic };

    private static Prompt TopicPrompt => Prompt.FromTemplate("Tell me about {topic}.");

    [Fact]
    public async Task Chain_SendsTheFormattedPromptToTheClient_AndReturnsItsAnswer()
    {
        var client = new FakeChatClient { Answer = _ => "Hello there" };
        var chain = TopicPrompt.Pipe(client.AsChatModel()).Pipe(new StringParser());

        var answer = await Runtime.InvokeAsync(chain, Topic("chains")).WaitAsync(Limit);

        answer.ShouldBe("Hello there");
        var sent = client.Received.ShouldHaveSingleItem();
        sent.ShouldHaveSingleItem().Role.ShouldBe(ChatRole.User);
        sent[0].Text.ShouldBe("Tell me about chains.");
    }

    [Fact]
    public async Task Chain_PassesTheModelsOptionsToTheClient()
    {
        var client = new FakeChatClient { Answer = _ => "ok" };
        var model = client.AsChatModel(new ChatOptions { ModelId = "some-model", Temperature = 0.25f });

        await Runtime.InvokeAsync(TopicPrompt.Pipe(model).Pipe(new StringParser()), Topic("x")).WaitAsync(Limit);

        var options = client.Options.ShouldHaveSingleItem().ShouldNotBeNull();
        options.ModelId.ShouldBe("some-model");
        options.Temperature.ShouldBe(0.25f);
    }

    [Fact]
    public async Task PromptAndModel_WithoutAParser_ProduceTheModelsMessage()
    {
        var client = new FakeChatClient { Answer = _ => "Hello there" };

        var message = await Runtime.InvokeAsync(TopicPrompt.Pipe(client.AsChatModel()), Topic("chains")).WaitAsync(Limit);

        message.Type.ShouldBe("ai");
        message.Content.ShouldBe("Hello there");
    }

    [Fact]
    public async Task Batch_AnswersEveryTopic_InOrder()
    {
        var client = new FakeChatClient { Answer = messages => "answer to: " + messages[^1].Text };
        var chain = TopicPrompt.Pipe(client.AsChatModel()).Pipe(new StringParser());
        var topics = Enumerable.Range(0, 5).Select(i => $"topic {i}").ToArray();

        var answers = await Runtime.BatchAsync(chain, topics.Select(Topic)).WaitAsync(Limit);

        answers.ShouldBe(topics.Select(t => $"answer to: Tell me about {t}."));
        client.Received.Count.ShouldBe(5);
    }

    [Fact]
    public async Task Stream_YieldsEachPieceTheClientStreams_InOrder()
    {
        var client = new FakeChatClient { Pieces = ["Hel", "lo", " there"] };
        var chain = TopicPrompt.Pipe(client.AsChatModel()).Pipe(new StringParser());

        var chunks = await CollectAsync(Runtime.StreamAsync(chain, Topic("chains")));

        chunks.ShouldBe(["Hel", "lo", " there"]);
        client.StreamedFrom.ShouldHaveSingleItem()[0].Text.ShouldBe("Tell me about chains.");
    }

    [Fact]
    public async Task Stream_OfAModel_YieldsPartialMessages()
    {
        var client = new FakeChatClient { Pieces = ["Hel", "lo"] };

        var chunks = await CollectAsync(Runtime.StreamAsync(TopicPrompt.Pipe(client.AsChatModel()), Topic("chains")));

        chunks.Select(c => c.Content).ShouldBe(["Hel", "lo"]);
        chunks.ShouldAllBe(c => c.Type == "ai");
    }

    [Fact]
    public async Task Stream_WhenTheClientFailsPartWay_YieldsWhatCameFirst_ThenThrowsTheOriginalException()
    {
        var failure = new HttpRequestException("stream broke");
        var client = new FakeChatClient { Pieces = ["Hel"], FailWith = failure };
        var chain = TopicPrompt.Pipe(client.AsChatModel()).Pipe(new StringParser());
        var chunks = new List<string>();

        var error = await Should.ThrowAsync<HttpRequestException>(async () =>
        {
            await foreach (var chunk in Runtime.StreamAsync(chain, Topic("chains")).WithCancellation(CancellationToken.None))
                chunks.Add(chunk);
        });

        error.ShouldBeSameAs(failure);
        chunks.ShouldBe(["Hel"]);
    }

    [Fact]
    public async Task Stream_StoppedEarly_CancelsTheClient()
    {
        var client = new FakeChatClient { Pieces = ["one", "two", "three"], HoldAfterPieces = true };
        var chain = TopicPrompt.Pipe(client.AsChatModel()).Pipe(new StringParser());

        await foreach (var chunk in Runtime.StreamAsync(chain, Topic("chains")))
        {
            chunk.ShouldBe("one");
            break;
        }

        await client.Cancelled.Task.WaitAsync(Limit);
    }

    [Fact]
    public async Task Invoke_WhenTheClientFails_ThrowsTheOriginalException()
    {
        var failure = new HttpRequestException("model is down");
        var client = new FakeChatClient { Answer = _ => throw failure };
        var chain = TopicPrompt.Pipe(client.AsChatModel()).Pipe(new StringParser());

        var error = await Should.ThrowAsync<HttpRequestException>(() => Runtime.InvokeAsync(chain, Topic("x")).WaitAsync(Limit));

        error.ShouldBeSameAs(failure);
    }

    [Fact]
    public async Task Invoke_WhenTheTokenIsCancelled_StopsTheClientAndThrowsCancellation()
    {
        var client = new FakeChatClient { Answer = _ => "never", HoldAnswer = true };
        var chain = TopicPrompt.Pipe(client.AsChatModel()).Pipe(new StringParser());
        using var source = new CancellationTokenSource();

        var call = Runtime.InvokeAsync(chain, Topic("x"), source.Token);
        await client.Started.Task.WaitAsync(Limit);
        await source.CancelAsync();

        var error = await Record.ExceptionAsync(() => call.WaitAsync(Limit));
        error.ShouldBeAssignableTo<OperationCanceledException>();
        await client.Cancelled.Task.WaitAsync(Limit);
    }

    private static async Task<List<T>> CollectAsync<T>(IAsyncEnumerable<T> source)
    {
        var items = new List<T>();
        using var timeout = new CancellationTokenSource(Limit);
        await foreach (var item in source.WithCancellation(timeout.Token)) items.Add(item);
        return items;
    }

    /// <summary>Answers with <see cref="Answer"/>, streams <see cref="Pieces"/> and records what it was asked.</summary>
    private sealed class FakeChatClient : IChatClient
    {
        public Func<IList<ChatMessage>, string> Answer { get; init; } = _ => "";

        public string[] Pieces { get; init; } = [];

        /// <summary>Thrown after the pieces, when set.</summary>
        public Exception? FailWith { get; init; }

        /// <summary>Waits for cancellation instead of finishing the stream.</summary>
        public bool HoldAfterPieces { get; init; }

        /// <summary>Waits for cancellation instead of answering.</summary>
        public bool HoldAnswer { get; init; }

        public List<IList<ChatMessage>> Received { get; } = [];

        public List<IList<ChatMessage>> StreamedFrom { get; } = [];

        public List<ChatOptions?> Options { get; } = [];

        public TaskCompletionSource Started { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public TaskCompletionSource Cancelled { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public async Task<ChatResponse> GetResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null,
            CancellationToken cancellationToken = default)
        {
            var list = messages.ToList();
            lock (Received)
            {
                Received.Add(list);
                Options.Add(options);
            }

            Started.TrySetResult();
            if (HoldAnswer)
            {
                try
                {
                    await Task.Delay(Timeout.Infinite, cancellationToken);
                }
                catch (OperationCanceledException)
                {
                    Cancelled.TrySetResult(); // not in a callback of the token: the end of the wait can remove that before it runs
                    throw;
                }
            }

            return new ChatResponse(new ChatMessage(ChatRole.Assistant, Answer(list)));
        }

        public async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages,
            ChatOptions? options = null, [EnumeratorCancellation] CancellationToken cancellationToken = default)
        {
            StreamedFrom.Add(messages.ToList());
            foreach (var piece in Pieces)
            {
                await Task.Yield();
                yield return new ChatResponseUpdate(ChatRole.Assistant, piece);
            }

            if (FailWith is not null) throw FailWith;
            if (HoldAfterPieces)
            {
                try
                {
                    await Task.Delay(Timeout.Infinite, cancellationToken);
                }
                catch (OperationCanceledException)
                {
                    Cancelled.TrySetResult(); // not in a callback of the token: the end of the wait can remove that before it runs
                    throw;
                }
            }
        }

        public object? GetService(Type serviceType, object? serviceKey = null) => null;

        public void Dispose()
        {
        }
    }
}
