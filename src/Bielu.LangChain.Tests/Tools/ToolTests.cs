using Microsoft.Extensions.AI;
using Shouldly;

namespace Bielu.LangChain.Tests;

/// <summary>Tools written as C# delegates, called by a model through LangChain, on the product DLL.</summary>
[Collection(RuntimeCollection.Name)]
public sealed class ToolTests(LangChainRuntimeTests.Fixture fixture)
{
    private static readonly TimeSpan Limit = TimeSpan.FromSeconds(60);

    private LangChainRuntime Runtime => fixture.Runtime;

    [Fact]
    public async Task Model_CallsATool_LangChainRunsTheDelegate_AndTheSecondCallSeesTheResult()
    {
        var seen = new List<(int A, int B)>();
        var add = AIFunctionFactory.Create((int a, int b) =>
        {
            seen.Add((a, b));
            return a + b;
        }, "add", "Adds two numbers");
        var client = new ScriptedChatClient(
            _ => new ChatMessage(ChatRole.Assistant, [new FunctionCallContent("call-1", "add", new Dictionary<string, object?> { ["a"] = 1, ["b"] = 2 })]),
            _ => new ChatMessage(ChatRole.Assistant, "The sum is 3."));
        var model = new ChatModel(client, tools: [add]);

        // The model asks for the tool
        var asked = await Runtime.InvokeAsync(model, new PromptValue("What is 1 + 2?"))
            .WaitAsync(Limit);

        asked.Type.ShouldBe("ai");
        var call = asked.ToolCalls.ShouldNotBeNull().ShouldHaveSingleItem();
        call.Id.ShouldBe("call-1");
        call.Name.ShouldBe("add");

        // LangChain runs the delegate with the arguments it was given
        var results = await Runtime.InvokeAsync(new ToolRunner([add]), asked).WaitAsync(Limit);

        seen.ShouldBe([(1, 2)]);
        var result = results.ShouldHaveSingleItem();
        result.Type.ShouldBe("tool");
        result.Content.ShouldBe("3");
        result.ToolCallId.ShouldBe("call-1");

        // The model is called again with the call and its result
        var answer = await Runtime.InvokeAsync(model, new PromptValue("What is 1 + 2?", [new Message("human", "What is 1 + 2?", "What is 1 + 2?"), asked, .. results]))
            .WaitAsync(Limit);

        answer.Content.ShouldBe("The sum is 3.");
        var second = client.Received[1];
        var requested = second.SelectMany(m => m.Contents).OfType<FunctionCallContent>().ShouldHaveSingleItem();
        requested.CallId.ShouldBe("call-1");
        var sent = second.SelectMany(m => m.Contents).OfType<FunctionResultContent>().ShouldHaveSingleItem();
        sent.CallId.ShouldBe("call-1");
        sent.Result?.ToString().ShouldBe("3");
    }

    [Fact]
    public async Task Client_IsSentDeclarationsOfTheTools_NotFunctionsItCouldRun()
    {
        var add = AIFunctionFactory.Create((int a, int b) => a + b, "add", "Adds two numbers");
        var client = new ScriptedChatClient(_ => new ChatMessage(ChatRole.Assistant, "ok"));

        await Runtime.InvokeAsync(new ChatModel(client, tools: [add]), new PromptValue("hi")).WaitAsync(Limit);

        var declared = client.Options.ShouldHaveSingleItem().ShouldNotBeNull().Tools.ShouldNotBeNull().ShouldHaveSingleItem();
        declared.ShouldBeAssignableTo<AIFunctionDeclaration>().Name.ShouldBe("add");
        declared.ShouldNotBeAssignableTo<AIFunction>();
        declared.ShouldBeAssignableTo<AIFunctionDeclaration>().JsonSchema.GetRawText().ShouldContain("\"a\"");
    }

    [Fact]
    public async Task Chain_ThatEndsInAToolRunner_RunsTheCallsOfTheModelsMessage()
    {
        var shout = AIFunctionFactory.Create((string text) => text.ToUpperInvariant(), "shout", "Upper-cases text");
        var client = new ScriptedChatClient(
            _ => new ChatMessage(ChatRole.Assistant, [new FunctionCallContent("call-7", "shout", new Dictionary<string, object?> { ["text"] = "hello" })]));
        var chain = Prompt.FromTemplate("Say {word} loudly.")
            .Pipe(new ChatModel(client, tools: [shout]))
            .Pipe(new ToolRunner([shout]));

        var results = await Runtime.InvokeAsync(chain, new Dictionary<string, object?> { ["word"] = "hello" }).WaitAsync(Limit);

        var result = results.ShouldHaveSingleItem();
        result.Content.ShouldBe("HELLO");
        result.ToolCallId.ShouldBe("call-7");
    }

    [Fact]
    public async Task Tool_ThatThrows_ThrowsTheOriginalException()
    {
        var failure = new InvalidOperationException("the tool broke");
        var broken = AIFunctionFactory.Create((int a) => a > 0 ? throw failure : a, "broken", "Always fails");
        var asked = new Message("ai", "", "", [new ToolCall("call-2", "broken", System.Text.Json.JsonSerializer.SerializeToElement(new { a = 1 }))]);

        var thrown = await Record.ExceptionAsync(() => Runtime.InvokeAsync(new ToolRunner([broken]), asked).WaitAsync(Limit));

        thrown.ShouldNotBeNull().GetBaseException().ShouldBeSameAs(failure);
    }

    [Fact]
    public async Task Call_OfAToolThatIsNotThere_ThrowsLangChainException()
    {
        var asked = new Message("ai", "", "", [new ToolCall("call-3", "missing", System.Text.Json.JsonSerializer.SerializeToElement(new { }))]);

        var thrown = await Should.ThrowAsync<LangChainException>(() => Runtime.InvokeAsync(new ToolRunner([]), asked).WaitAsync(Limit));

        thrown.Message.ShouldContain("missing");
    }

    [Fact]
    public async Task Stream_OfAModelWithTools_FailsInsteadOfDroppingToolCalls()
    {
        var add = AIFunctionFactory.Create((int a, int b) => a + b, "add", "Adds two numbers");
        var client = new ScriptedChatClient(_ => new ChatMessage(ChatRole.Assistant, "ok"));

        var thrown = await Record.ExceptionAsync(async () =>
        {
            await foreach (var _ in Runtime.StreamAsync(new ChatModel(client, tools: [add]), new PromptValue("hi")).WithCancellation(CancellationToken.None))
            {
            }
        });

        thrown.ShouldNotBeNull().ShouldBeOfType<NotSupportedException>();
    }

    /// <summary>Answers each call with the next function of the script, and records what it was sent.</summary>
    private sealed class ScriptedChatClient(params Func<IList<ChatMessage>, ChatMessage>[] script) : IChatClient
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
}
