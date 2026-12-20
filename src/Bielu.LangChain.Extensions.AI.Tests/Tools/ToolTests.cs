using Microsoft.Extensions.AI;
using Shouldly;

namespace Bielu.LangChain.Extensions.AI.Tests;

/// <summary>Tools written as C# delegates, called by a model through LangChain, on the product DLL.</summary>
[Collection(RuntimeCollection.Name)]
public sealed class ToolTests(RuntimeFixture fixture)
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
        var model = client.AsChatModel(tools: [add]);

        // The model asks for the tool
        var asked = await Runtime.InvokeAsync(model, new PromptValue("What is 1 + 2?"))
            .WaitAsync(Limit);

        asked.Type.ShouldBe("ai");
        var call = asked.ToolCalls.ShouldNotBeNull().ShouldHaveSingleItem();
        call.Id.ShouldBe("call-1");
        call.Name.ShouldBe("add");

        // LangChain runs the delegate with the arguments it was given
        var results = await Runtime.InvokeAsync(new ToolRunner([add.AsTool()]), asked).WaitAsync(Limit);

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

        await Runtime.InvokeAsync(client.AsChatModel(tools: [add]), new PromptValue("hi")).WaitAsync(Limit);

        var declared = client.Options.ShouldHaveSingleItem().ShouldNotBeNull().Tools.ShouldNotBeNull().ShouldHaveSingleItem();
        declared.ShouldBeAssignableTo<AIFunctionDeclaration>().Name.ShouldBe("add");
        declared.ShouldNotBeAssignableTo<AIFunction>();
        declared.ShouldBeAssignableTo<AIFunctionDeclaration>().JsonSchema.GetRawText().ShouldContain("\"a\"");
    }

    [Fact]
    public async Task Client_IsAlsoToldAboutAToolThatIsNoAIFunction()
    {
        var schema = System.Text.Json.JsonSerializer.SerializeToElement(new { type = "object", properties = new { city = new { type = "string" } } });
        var weather = Tool.Create("weather", "Tells the weather", (_, _) => Task.FromResult("sunny"), schema);
        var client = new ScriptedChatClient(_ => new ChatMessage(ChatRole.Assistant, "ok"));

        await Runtime.InvokeAsync(new ChatModel(client.AsModelClient(), [weather]), new PromptValue("hi")).WaitAsync(Limit);

        var declared = client.Options.ShouldHaveSingleItem().ShouldNotBeNull().Tools.ShouldNotBeNull().ShouldHaveSingleItem()
            .ShouldBeAssignableTo<AIFunctionDeclaration>().ShouldNotBeNull();
        declared.ShouldNotBeAssignableTo<AIFunction>();
        declared.Name.ShouldBe("weather");
        declared.JsonSchema.GetRawText().ShouldContain("city");
    }

    [Fact]
    public async Task Chain_ThatEndsInAToolRunner_RunsTheCallsOfTheModelsMessage()
    {
        var shout = AIFunctionFactory.Create((string text) => text.ToUpperInvariant(), "shout", "Upper-cases text");
        var client = new ScriptedChatClient(
            _ => new ChatMessage(ChatRole.Assistant, [new FunctionCallContent("call-7", "shout", new Dictionary<string, object?> { ["text"] = "hello" })]));
        var chain = Prompt.FromTemplate("Say {word} loudly.")
            .Pipe(client.AsChatModel(tools: [shout]))
            .Pipe(new ToolRunner([shout.AsTool()]));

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

        var thrown = await Record.ExceptionAsync(() => Runtime.InvokeAsync(new ToolRunner([broken.AsTool()]), asked).WaitAsync(Limit));

        thrown.ShouldNotBeNull().GetBaseException().ShouldBeSameAs(failure);
    }

    [Fact]
    public async Task Stream_OfAModelWithTools_YieldsTheToolCallsItAsksFor()
    {
        var add = AIFunctionFactory.Create((int a, int b) => a + b, "add", "Adds two numbers");
        var client = new ScriptedChatClient(
            _ => new ChatMessage(ChatRole.Assistant, [new FunctionCallContent("call-9", "add", new Dictionary<string, object?> { ["a"] = 4, ["b"] = 5 })]));

        var chunks = new List<Message>();
        await foreach (var chunk in Runtime.StreamAsync(client.AsChatModel(tools: [add]), new PromptValue("What is 4 + 5?")).WithCancellation(CancellationToken.None))
            chunks.Add(chunk);

        var call = chunks.SelectMany(c => c.ToolCalls ?? []).ShouldHaveSingleItem();
        call.Id.ShouldBe("call-9");
        call.Name.ShouldBe("add");
        call.Args.GetProperty("a").GetInt32().ShouldBe(4);
        call.Args.GetProperty("b").GetInt32().ShouldBe(5);
    }

    [Fact]
    public async Task Stream_OfAModelWithTools_StillYieldsTheTextOfAnAnswer()
    {
        var add = AIFunctionFactory.Create((int a, int b) => a + b, "add", "Adds two numbers");
        var client = new ScriptedChatClient(_ => new ChatMessage(ChatRole.Assistant, "The sum is 9."));

        var chunks = new List<Message>();
        await foreach (var chunk in Runtime.StreamAsync(client.AsChatModel(tools: [add]), new PromptValue("hi")).WithCancellation(CancellationToken.None))
            chunks.Add(chunk);

        chunks.Count.ShouldBeGreaterThan(1);
        string.Concat(chunks.Select(c => c.Content)).ShouldBe("The sum is 9.");
        chunks.SelectMany(c => c.ToolCalls ?? []).ShouldBeEmpty();
    }
}
