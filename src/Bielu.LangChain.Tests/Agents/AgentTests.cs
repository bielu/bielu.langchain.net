using Shouldly;

namespace Bielu.LangChain.Tests;

/// <summary>LangChain's createAgent over a model and tools written in C#, on the product DLL.</summary>
[Collection(RuntimeCollection.Name)]
public sealed class AgentTests(LangChainRuntimeTests.Fixture fixture)
{
    private static readonly TimeSpan Limit = TimeSpan.FromSeconds(120);

    private LangChainRuntime Runtime => fixture.Runtime;

    [Fact]
    public async Task Agent_CompletesAToolLoop_AndAnswersWithWhatTheToolReturned()
    {
        var add = new Adding();
        var model = new ScriptedModel(_ => Adding.Call("call-1", 1, 2), _ => new ModelReply("The sum is 3."));

        var result = await Runtime.InvokeAsync(new Agent(model, [add.Tool]), new PromptValue("What is 1 + 2?")).WaitAsync(Limit);

        add.Seen.ShouldBe([(1, 2)]);
        result.Messages.Select(m => m.Type).ShouldBe(["human", "ai", "tool", "ai"]);
        result.Messages[2].Content.ShouldBe("3");
        result.Messages[2].ToolCallId.ShouldBe("call-1");
        result.Answer.Content.ShouldBe("The sum is 3.");
        model.Received[0].Tools.ShouldHaveSingleItem().ShouldBeSameAs(add.Tool);
        model.Received[1].Messages[^1].ToolCallId.ShouldBe("call-1");
    }

    [Fact]
    public async Task StreamAgent_YieldsTheTextOfEachTurnAndTheToolResult()
    {
        var model = new ScriptedModel(_ => Adding.Call("call-1", 1, 2), _ => new ModelReply("The sum is 3."));

        var messages = new List<Message>();
        await foreach (var message in Runtime.StreamAgentAsync(new Agent(model, [new Adding().Tool]), new PromptValue("What is 1 + 2?")).WithCancellation(CancellationToken.None))
            messages.Add(message);

        messages.SelectMany(m => m.ToolCalls ?? []).ShouldHaveSingleItem().Id.ShouldBe("call-1");
        messages.Where(m => m.Type == "tool").ShouldHaveSingleItem().Content.ShouldBe("3");
        string.Concat(messages.Where(m => m.Type == "ai").Select(m => m.Content)).ShouldBe("The sum is 3.");
        // The text arrives in pieces, as the model streams it
        messages.Count(m => m.Type == "ai" && m.Content.Length > 0).ShouldBeGreaterThan(1);
    }

    [Fact]
    public async Task StreamAgent_HandsOverTextAsItIs_AlsoWhenItLooksLikeJson()
    {
        const string text = "{\"text\":\"a\\\\b\"} \"quoted\" line\nbreak \u0001 żółć 日本 😀";
        var model = new ScriptedModel(_ => new ModelReply(text));

        var messages = new List<Message>();
        await foreach (var message in Runtime.StreamAgentAsync(new Agent(model, [new Adding().Tool]), new PromptValue("Say it")).WithCancellation(CancellationToken.None))
            messages.Add(message);

        messages.ShouldAllBe(m => m.Type == "ai" && m.Text == m.Content && m.ToolCalls == null && m.ToolCallId == null);
        string.Concat(messages.Select(m => m.Content)).ShouldBe(text);
    }

    [Fact]
    public async Task StreamAgent_KeepsTheOrderAndTheWholeText_WhenAPieceHasTextAndAToolCall()
    {
        var call = Adding.Call("call-1", 1, 2);
        var model = new PiecesModel([[new("Let "), call with { Text = "me " }, new("add.")], [new("It is "), new("3.")]]);

        var messages = new List<Message>();
        await foreach (var message in Runtime.StreamAgentAsync(new Agent(model, [new Adding().Tool]), new PromptValue("What is 1 + 2?")).WithCancellation(CancellationToken.None))
            messages.Add(message);

        messages.Select(m => m.ToolCalls is { Count: > 0 } ? "call" : m.Type + ":" + m.Content)
            .ShouldBe(["ai:Let ", "ai:me ", "ai:add.", "call", "tool:3", "ai:It is ", "ai:3."]);
        // The model gets back all it said, with its call
        var said = model.Received[1].Messages[^2];
        said.Content.ShouldBe("Let me add.");
        said.ToolCalls!.ShouldHaveSingleItem().Id.ShouldBe("call-1");
    }

    [Fact]
    public async Task StreamAgent_WhenTheModelFailsPartWay_YieldsWhatCameFirst_ThenThrowsTheOriginalException()
    {
        var failure = new HttpRequestException("stream broke");
        var model = new ScriptedModel(_ => new ModelReply("Hello there")) { FailWith = failure };
        var messages = new List<Message>();

        var error = await Should.ThrowAsync<HttpRequestException>(async () =>
        {
            await foreach (var message in Runtime.StreamAgentAsync(new Agent(model, [new Adding().Tool]), new PromptValue("Say it")).WithCancellation(CancellationToken.None))
                messages.Add(message);
        });

        error.ShouldBeSameAs(failure);
        messages.Select(m => m.Content).ShouldBe(["Hello", " there"]);
    }

    [Fact]
    public async Task StreamAgent_StoppedEarly_CancelsTheModel()
    {
        var model = new ScriptedModel(_ => new ModelReply("one two three")) { Holds = true };

        // The first piece arrives while the model still waits
        await foreach (var message in Runtime.StreamAgentAsync(new Agent(model, [new Adding().Tool]), new PromptValue("Count")))
        {
            message.Content.ShouldBe("one");
            break;
        }

        await model.Cancelled.Task.WaitAsync(Limit);
    }
}
