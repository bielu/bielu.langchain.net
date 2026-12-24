using System.Text.Json;
using Shouldly;

namespace Bielu.LangChain.Tests;

/// <summary>A built chain is used again by the next call with the same description: no call may see the model or the tools of another.</summary>
[Collection(RuntimeCollection.Name)]
public sealed class ReuseTests(LangChainRuntimeTests.Fixture fixture)
{
    private static readonly TimeSpan Limit = TimeSpan.FromSeconds(120);

    private LangChainRuntime Runtime => fixture.Runtime;

    /// <summary>All of these have the same description; only the C# functions behind it differ.</summary>
    private static Agent Named(string name, Func<Task<string>>? tool = null) => new(
        new ScriptedModel(_ => Call(name), request => new ModelReply($"{name}: {request.Messages[^1].Content}")),
        [Tool.Create("who", "Says who it belongs to.", (_, _) => tool?.Invoke() ?? Task.FromResult("tool of " + name))]);

    private static ModelReply Call(string name) => new("") { ToolCalls = [new("call-" + name, "who", JsonDocument.Parse("{}").RootElement)] };

    private async Task<string> StreamedAsync(Agent agent)
    {
        var text = "";
        await foreach (var message in Runtime.StreamAgentAsync(agent, new PromptValue("Who?")))
            if (message.Type == "ai") text += message.Content;
        return text;
    }

    [Fact]
    public async Task CallsOneAfterAnother_UseTheirOwnModelAndTool()
    {
        for (var i = 0; i < 5; i++)
        {
            var result = await Runtime.InvokeAsync(Named("a" + i), new PromptValue("Who?")).WaitAsync(Limit);
            result.Answer.Content.ShouldBe($"a{i}: tool of a{i}");
            result.Messages.Count.ShouldBe(4); // nothing is left of the conversation before
            (await StreamedAsync(Named("s" + i)).WaitAsync(Limit)).ShouldBe($"s{i}: tool of s{i}");
        }
    }

    [Fact]
    public async Task ManyCallsAtOnce_UseTheirOwnModelAndTool()
    {
        for (var round = 0; round < 3; round++)
        {
            var names = Enumerable.Range(0, 40).Select(i => $"r{round}-{i}").ToArray();
            var answers = await Task.WhenAll(names.Select(name => StreamedAsync(Named(name)))).WaitAsync(Limit);
            answers.ShouldBe(names.Select(name => $"{name}: tool of {name}"));
        }
    }

    [Fact]
    public async Task ChainsThatEndInAToolRunner_UseTheirOwnTool()
    {
        for (var i = 0; i < 3; i++)
        {
            var name = "t" + i;
            var tool = Tool.Create("who", "Says who it belongs to.", (_, _) => Task.FromResult("tool of " + name));
            var chain = Prompt.FromTemplate("{question}").Pipe(new ChatModel(new ScriptedModel(_ => Call(name)), [tool])).Pipe(new ToolRunner([tool]));
            var results = await Runtime.InvokeAsync(chain, new Dictionary<string, object?> { ["question"] = "Who?" }).WaitAsync(Limit);
            results.ShouldHaveSingleItem().Content.ShouldBe("tool of " + name);
        }
    }

    [Fact]
    public async Task AfterACallThatFailed_TheNextOneWorks()
    {
        var failing = new Agent(new ScriptedModel(_ => throw new InvalidOperationException("no model today")), [Tool.Create("who", "Says who it belongs to.", (_, _) => Task.FromResult(""))]);
        for (var i = 0; i < 3; i++)
        {
            (await Should.ThrowAsync<InvalidOperationException>(() => Runtime.InvokeAsync(failing, new PromptValue("Who?")).WaitAsync(Limit))).Message.ShouldBe("no model today");
            (await StreamedAsync(Named("n" + i)).WaitAsync(Limit)).ShouldBe($"n{i}: tool of n{i}");
        }
    }

    [Fact]
    public async Task AStreamThatIsLeftEarly_DoesNotReachTheNextCall()
    {
        var release = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        await foreach (var _ in Runtime.StreamAgentAsync(Named("left", () => release.Task), new PromptValue("Who?"))) break;
        var next = StreamedAsync(Named("next"));
        release.SetResult("tool of left");
        (await next.WaitAsync(Limit)).ShouldBe("next: tool of next");
        (await StreamedAsync(Named("last")).WaitAsync(Limit)).ShouldBe("last: tool of last");
    }
}
