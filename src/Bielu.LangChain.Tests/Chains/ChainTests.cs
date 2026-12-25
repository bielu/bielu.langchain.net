using Shouldly;

namespace Bielu.LangChain.Tests;

/// <summary>Chains built from C#, with the model answered by an <see cref="IModelClient"/>, on the product DLL.</summary>
[Collection(RuntimeCollection.Name)]
public sealed class ChainTests(LangChainRuntimeTests.Fixture fixture)
{
    private static readonly TimeSpan Limit = TimeSpan.FromSeconds(60);

    private LangChainRuntime Runtime => fixture.Runtime;

    private static IReadOnlyDictionary<string, object?> Topic(string topic) =>
        new Dictionary<string, object?> { ["topic"] = topic };

    private static Runnable<IReadOnlyDictionary<string, object?>, string> Chain(IModelClient model) =>
        Prompt.FromTemplate("Tell me about {topic}.").Pipe(new ChatModel(model)).Pipe(new StringParser());

    [Fact]
    public async Task Chain_SendsTheFormattedPromptToTheModel_AndReturnsItsAnswer()
    {
        var model = new ScriptedModel(_ => new ModelReply("Hello there"));

        var answer = await Runtime.InvokeAsync(Chain(model), Topic("chains")).WaitAsync(Limit);

        answer.ShouldBe("Hello there");
        var sent = model.Received.ShouldHaveSingleItem().Messages.ShouldHaveSingleItem();
        sent.Type.ShouldBe("human");
        sent.Text.ShouldBe("Tell me about chains.");
    }

    [Fact]
    public async Task Prompt_OnItsOwn_ProducesItsTextAndMessages()
    {
        var value = await Runtime.InvokeAsync(Prompt.FromTemplate("Tell me about {topic}."), Topic("chains")).WaitAsync(Limit);

        value.Text.ShouldBe("Tell me about chains.");
        value.Messages.ShouldNotBeNull().ShouldHaveSingleItem().Type.ShouldBe("human");
    }

    [Fact]
    public async Task Batch_AnswersEveryTopic_InOrder()
    {
        var model = new ScriptedModel(request => new ModelReply("answer to: " + request.Messages[^1].Text));
        var topics = Enumerable.Range(0, 5).Select(i => $"topic {i}").ToArray();

        var answers = await Runtime.BatchAsync(Chain(model), topics.Select(Topic)).WaitAsync(Limit);

        answers.ShouldBe(topics.Select(t => $"answer to: Tell me about {t}."));
    }

    [Fact]
    public async Task Stream_YieldsEachPieceTheModelStreams_InOrder()
    {
        var chunks = await CollectAsync(Runtime.StreamAsync(Chain(new ScriptedModel(_ => new ModelReply("Hello there you"))), Topic("chains")));

        chunks.ShouldBe(["Hello", " there", " you"]);
    }

    [Fact]
    public async Task Stream_OfAModel_YieldsItsText_AsAMessageOrAsJson()
    {
        static ChatModel Model() => new(new ScriptedModel(_ => new ModelReply("Hello there")));
        var input = new PromptValue("hi");

        var messages = await CollectAsync(Runtime.StreamAsync(Model(), input));
        var json = await CollectAsync(Runtime.StreamChunksAsync<PromptValue, Message, System.Text.Json.JsonElement>(Model(), input));

        messages.ShouldBe([new Message("ai", "Hello", "Hello"), new Message("ai", " there", " there")]);
        json.Select(j => j.GetRawText()).ShouldBe(["""{"type":"ai","content":"Hello","text":"Hello"}""", """{"type":"ai","content":" there","text":" there"}"""]);
    }

    [Fact]
    public async Task Stream_OfAModelThatOnlyAnswers_YieldsTheWholeAnswer()
    {
        var chunks = await CollectAsync(Runtime.StreamAsync(Chain(new AnsweringModel()), Topic("chains")));

        chunks.ShouldBe(["the whole answer"]);
    }

    [Fact]
    public async Task Stream_WhenTheModelFailsPartWay_YieldsWhatCameFirst_ThenThrowsTheOriginalException()
    {
        var failure = new HttpRequestException("stream broke");
        var model = new ScriptedModel(_ => new ModelReply("Hello")) { FailWith = failure };
        var chunks = new List<string>();

        var error = await Should.ThrowAsync<HttpRequestException>(async () =>
        {
            await foreach (var chunk in Runtime.StreamAsync(Chain(model), Topic("chains")).WithCancellation(CancellationToken.None))
                chunks.Add(chunk);
        });

        error.ShouldBeSameAs(failure);
        chunks.ShouldBe(["Hello"]);
    }

    [Fact]
    public async Task Stream_StoppedEarly_CancelsTheModel()
    {
        var model = new ScriptedModel(_ => new ModelReply("one two three")) { Holds = true };

        await foreach (var chunk in Runtime.StreamAsync(Chain(model), Topic("chains")))
        {
            chunk.ShouldBe("one");
            break;
        }

        await model.Cancelled.Task.WaitAsync(Limit);
    }

    [Fact]
    public async Task Invoke_WhenTheModelFails_ThrowsTheOriginalException()
    {
        var failure = new HttpRequestException("model is down");

        var error = await Should.ThrowAsync<HttpRequestException>(
            () => Runtime.InvokeAsync(Chain(new ScriptedModel(_ => throw failure)), Topic("x")).WaitAsync(Limit));

        error.ShouldBeSameAs(failure);
    }

    [Fact]
    public async Task Invoke_WhenTheTokenIsCancelled_StopsTheModelAndThrowsCancellation()
    {
        var model = new ScriptedModel(_ => new ModelReply("never")) { Holds = true };
        using var source = new CancellationTokenSource();

        var call = Runtime.InvokeAsync(Chain(model), Topic("x"), source.Token);
        await model.Started.Task.WaitAsync(Limit);
        await source.CancelAsync();

        var error = await Record.ExceptionAsync(() => call.WaitAsync(Limit));
        error.ShouldBeAssignableTo<OperationCanceledException>();
        await model.Cancelled.Task.WaitAsync(Limit);
    }

    [Fact]
    public async Task Invoke_WhenLangChainRaisesAnError_ThrowsLangChainException()
    {
        var error = await Should.ThrowAsync<LangChainException>(
            () => Runtime.InvokeAsync(Prompt.FromTemplate("Hello {name}."), new Dictionary<string, object?>()).WaitAsync(Limit));

        error.Message.ShouldContain("name");
    }

    private static async Task<List<T>> CollectAsync<T>(IAsyncEnumerable<T> source)
    {
        var items = new List<T>();
        using var timeout = new CancellationTokenSource(Limit);
        await foreach (var item in source.WithCancellation(timeout.Token)) items.Add(item);
        return items;
    }

    private sealed class AnsweringModel : IModelClient
    {
        public Task<ModelReply> AnswerAsync(ModelRequest request, CancellationToken cancellationToken) =>
            Task.FromResult(new ModelReply("the whole answer"));
    }
}
