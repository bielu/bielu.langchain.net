using System.Text.Json;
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
    public async Task StreamAgent_HandsOverToolCallsAndResultsAsTheyAre()
    {
        const string text = "12 3 -1 0\n{\"a\\b\"} \"quoted\"\r\n\u0001 żółć 日本 😀\n";
        var echo = Tool.Create("echo", "Says the same", (arguments, _) => Task.FromResult(arguments.GetProperty("text").GetString()!));
        var silent = Tool.Create("silent", "Says nothing", (_, _) => Task.FromResult(""));
        var model = new ScriptedModel(_ =>
        {
            // A client may dispose the document that the arguments are in
            using var arguments = JsonDocument.Parse(JsonSerializer.Serialize(new { text }));
            return new ModelReply("") { ToolCalls = [new("call-1", "echo", arguments.RootElement.Clone()), new("call-2", "silent", JsonSerializer.SerializeToElement(new { }))] };
        }, _ => new ModelReply("Done."));

        var messages = new List<Message>();
        await foreach (var message in Runtime.StreamAgentAsync(new Agent(model, [echo, silent]), new PromptValue(text)).WithCancellation(CancellationToken.None))
            messages.Add(message);

        messages.RemoveAll(m => m is { Type: "ai", Content: "", ToolCalls: null });
        var calls = messages[0].ToolCalls!;
        calls.Select(c => (c.Id, c.Name)).ShouldBe([("call-1", "echo"), ("call-2", "silent")]);
        calls[0].Args.GetProperty("text").GetString().ShouldBe(text);
        messages[1..3].OrderBy(m => m.ToolCallId).Select(m => (m.Type, m.Content, m.Text, m.ToolCallId))
            .ShouldBe([("tool", text, text, "call-1"), ("tool", "", "", "call-2")]);
        messages[3].Content.ShouldBe("Done.");
        // The model gets the same conversation
        var received = model.Received[1].Messages;
        received.Select(m => (m.Type, m.Content, m.ToolCallId)).ShouldBe([("human", text, null), ("ai", "", null), ("tool", text, "call-1"), ("tool", "", "call-2")]);
        received[1].ToolCalls!.Select(c => c.Id).ShouldBe(["call-1", "call-2"]);
        received[1].ToolCalls![0].Args.GetProperty("text").GetString().ShouldBe(text);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Agent_GetsAWholeConversation_AsItIs(bool stream)
    {
        var call = new ToolCall("call-é", "add", JsonDocument.Parse("""{"a":1,"b":"\u00e9\n"}""").RootElement);
        Message[] conversation =
        [
            new("system", "Be brief.", "Be brief."),
            new("human", "", ""),
            new("ai", "I add.", "I add.", [call]),
            new("tool", "3 -1 0\n😀", "3 -1 0\n😀", ToolCallId: "call-é"),
            new("human", "# thanks\n", "# thanks\n"),
        ];
        var model = new ScriptedModel(_ => new ModelReply("Done."));
        var agent = new Agent(model, [new Adding().Tool]);
        var input = new PromptValue("thanks", conversation);

        if (stream) await foreach (var _ in Runtime.StreamAgentAsync(agent, input).WithCancellation(CancellationToken.None)) { }
        else await Runtime.InvokeAsync(agent, input, CancellationToken.None);

        var received = model.Received.ShouldHaveSingleItem().Messages;
        received.Select(m => (m.Type, m.Content, m.ToolCallId)).ShouldBe(conversation.Select(m => (m.Type, m.Content, m.ToolCallId)));
        var passed = received[2].ToolCalls.ShouldHaveSingleItem();
        (passed.Id, passed.Name, passed.Args.GetProperty("b").GetString()).ShouldBe(("call-é", "add", "é\n"));
    }

    [Fact]
    public async Task Agent_GivenAMessageOfAnUnknownType_ThrowsTheErrorOfLangChain() =>
        await Should.ThrowAsync<LangChainException>(() => Runtime.InvokeAsync(
            new Agent(new ScriptedModel(_ => new ModelReply("Done.")), []), new PromptValue("x", [new("odd one", "x", "x")]), CancellationToken.None));

    [Fact]
    public async Task StreamAgent_WhenAToolFails_TellsTheModel_AndYieldsNoResult()
    {
        var broken = Tool.Create("add", "Fails", (_, _) => Task.FromException<string>(new InvalidOperationException("no such file")));
        var model = new ScriptedModel(_ => Adding.Call("call-1", 1, 2), _ => new ModelReply("Sorry."));
        var messages = new List<Message>();

        await foreach (var message in Runtime.StreamAgentAsync(new Agent(model, [broken]), new PromptValue("Add")).WithCancellation(CancellationToken.None))
            messages.Add(message);

        messages.SelectMany(m => m.ToolCalls ?? []).ShouldHaveSingleItem().Id.ShouldBe("call-1");
        messages.ShouldNotContain(m => m.Type == "tool");
        messages[^1].Content.ShouldBe("Sorry.");
        model.Received[1].Messages[^1].ToolCallId.ShouldBe("call-1");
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
