using System.Text.Json;
using Shouldly;

namespace Bielu.LangChain.Tests;

/// <summary>Tools written in C#, called by a model through LangChain, on the product DLL.</summary>
[Collection(RuntimeCollection.Name)]
public sealed class ToolTests(LangChainRuntimeTests.Fixture fixture)
{
    private static readonly TimeSpan Limit = TimeSpan.FromSeconds(60);

    private LangChainRuntime Runtime => fixture.Runtime;

    [Fact]
    public async Task Chain_ThatEndsInAToolRunner_RunsTheCallsOfTheModelsMessage()
    {
        var add = new Adding();
        var chain = Prompt.FromTemplate("What is {sum}?")
            .Pipe(new ChatModel(new ScriptedModel(_ => Adding.Call("call-7", 4, 5)), [add.Tool]))
            .Pipe(new ToolRunner([add.Tool]));

        var results = await Runtime.InvokeAsync(chain, new Dictionary<string, object?> { ["sum"] = "4 + 5" }).WaitAsync(Limit);

        add.Seen.ShouldBe([(4, 5)]);
        var result = results.ShouldHaveSingleItem();
        result.Type.ShouldBe("tool");
        result.Content.ShouldBe("9");
        result.ToolCallId.ShouldBe("call-7");
    }

    [Fact]
    public async Task Tool_ThatThrows_ThrowsTheOriginalException()
    {
        var failure = new InvalidOperationException("the tool broke");
        var broken = Tool.Create("broken", "Always fails", (_, _) => throw failure);

        var thrown = await Record.ExceptionAsync(() => Runtime.InvokeAsync(new ToolRunner([broken]), Asking("broken")).WaitAsync(Limit));

        thrown.ShouldNotBeNull().GetBaseException().ShouldBeSameAs(failure);
    }

    [Fact]
    public async Task Call_OfAToolThatIsNotThere_ThrowsLangChainException()
    {
        var thrown = await Should.ThrowAsync<LangChainException>(() => Runtime.InvokeAsync(new ToolRunner([]), Asking("missing")).WaitAsync(Limit));

        thrown.Message.ShouldContain("missing");
    }

    [Fact]
    public async Task Stream_OfAModelWithTools_YieldsItsTextAndTheToolCallsItAsksFor()
    {
        var model = new ScriptedModel(_ => Adding.Call("call-9", 4, 5) with { Text = "Let me add." });

        var chunks = new List<Message>();
        await foreach (var chunk in Runtime.StreamAsync(new ChatModel(model, [new Adding().Tool]), new PromptValue("What is 4 + 5?")).WithCancellation(CancellationToken.None))
            chunks.Add(chunk);

        string.Concat(chunks.Select(c => c.Content)).ShouldBe("Let me add.");
        var call = chunks.SelectMany(c => c.ToolCalls ?? []).ShouldHaveSingleItem();
        call.Id.ShouldBe("call-9");
        call.Args.GetProperty("b").GetInt32().ShouldBe(5);
    }

    private static Message Asking(string tool) =>
        new("ai", "", "", [new ToolCall("call-1", tool, JsonSerializer.SerializeToElement(new { a = 1 }))]);
}
