using System.Text.Json;
using System.Text.Json.Nodes;
using Shouldly;

namespace Bielu.LangChain.OpenAI.Tests;

/// <summary>ChatOpenAI of the compiled @langchain/openai, asked by LangChain.js itself, against a stand-in for the service.</summary>
[Collection(RuntimeCollection.Name)]
public sealed class OpenAIModelTests(RuntimeFixture fixture)
{
    private static readonly TimeSpan Limit = TimeSpan.FromSeconds(120);

    private static readonly Tool Add = Tool.Create("add", "Adds two numbers",
        (arguments, _) => Task.FromResult((arguments.GetProperty("a").GetInt32() + arguments.GetProperty("b").GetInt32()).ToString(System.Globalization.CultureInfo.InvariantCulture)),
        JsonElement.Parse("""{"type":"object","properties":{"a":{"type":"number"},"b":{"type":"number"}},"required":["a","b"]}"""));

    private LangChainRuntime Runtime => fixture.Runtime;

    private OpenAIModel Model(string name) => new(name) { ApiKey = "none", BaseUrl = fixture.Server.BaseUrl, MaxRetries = 0 };

    [Fact]
    public async Task Chain_SendsThePromptToTheService_AndReturnsItsAnswer()
    {
        var chain = Prompt.FromTemplate("Say hello to {name}.").Pipe(new ChatModel(Model("chain"))).Pipe(new StringParser());

        var answer = await Runtime.InvokeAsync(chain, (IReadOnlyDictionary<string, object?>)new Dictionary<string, object?> { ["name"] = "Ada" }).WaitAsync(Limit);

        answer.ShouldBe("Hello from the stand-in.");
        var sent = fixture.Server.For("chain").ShouldHaveSingleItem();
        sent["messages"]!.AsArray().ShouldHaveSingleItem()!["content"]!.GetValue<string>().ShouldBe("Say hello to Ada.");
    }

    [Fact]
    public async Task Options_ReachTheService()
    {
        var model = new OpenAIModel("options")
        {
            ApiKey = "none",
            BaseUrl = fixture.Server.BaseUrl,
            MaxRetries = 0,
            Temperature = 0.25,
            MaxTokens = 50,
            Options = new JsonObject { ["topP"] = 0.5 },
        };

        await Runtime.InvokeAsync(new ChatModel(model).Pipe(new StringParser()), new PromptValue("hi")).WaitAsync(Limit);

        var sent = fixture.Server.For("options").ShouldHaveSingleItem();
        sent["temperature"]!.GetValue<double>().ShouldBe(0.25);
        sent["max_tokens"]!.GetValue<int>().ShouldBe(50);
        sent["top_p"]!.GetValue<double>().ShouldBe(0.5);
    }

    [Fact]
    public async Task ChatModelWithTools_SendsTheirSchemas_AndAnswersWithTheCall()
    {
        var message = await Runtime.InvokeAsync(new ChatModel(Model("tools"), [Add]), new PromptValue("2 + 3?")).WaitAsync(Limit);

        var call = message.ToolCalls.ShouldNotBeNull().ShouldHaveSingleItem();
        call.Name.ShouldBe("add");
        call.Args.GetProperty("b").GetInt32().ShouldBe(3);
        var function = fixture.Server.For("tools").ShouldHaveSingleItem()["tools"]!.AsArray().ShouldHaveSingleItem()!["function"]!;
        function["name"]!.GetValue<string>().ShouldBe("add");
        function["description"]!.GetValue<string>().ShouldBe("Adds two numbers");
        function["parameters"]!["properties"]!.AsObject().Select(p => p.Key).ShouldBe(["a", "b"]);
    }

    [Fact]
    public async Task Agent_RunsTheCSharpTool_AndAnswersWithItsResult()
    {
        var result = await Runtime.InvokeAsync(new Agent(Model("agent"), [Add]), new PromptValue("2 + 3?")).WaitAsync(Limit);

        result.Messages.Select(m => m.Type).ShouldBe(["human", "ai", "tool", "ai"]);
        result.Messages[2].Content.ShouldBe("5");
        result.Answer.Content.ShouldBe("The sum is 5.");
        var second = fixture.Server.For("agent")[1]["messages"]!.AsArray()[^1]!;
        second["role"]!.GetValue<string>().ShouldBe("tool");
        second["tool_call_id"]!.GetValue<string>().ShouldBe("call_1");
    }

    [Fact]
    public async Task AgentsWithTheSameDescription_RunTheirOwnTool()
    {
        foreach (var answer in new[] { "first", "second" })
        {
            var tool = Tool.Create("add", "Adds two numbers", (_, _) => Task.FromResult(answer));
            var result = await Runtime.InvokeAsync(new Agent(Model("same"), [tool]), new PromptValue("2 + 3?")).WaitAsync(Limit);
            result.Answer.Content.ShouldBe($"The sum is {answer}.");
        }
    }

    [Fact]
    public async Task StreamAgent_YieldsTheAnswerInPieces()
    {
        var messages = new List<Message>();
        await foreach (var message in Runtime.StreamAgentAsync(new Agent(Model("stream"), [Add]), new PromptValue("2 + 3?")).WithCancellation(CancellationToken.None))
            messages.Add(message);

        messages.SelectMany(m => m.ToolCalls ?? []).ShouldHaveSingleItem().Name.ShouldBe("add");
        messages.Where(m => m.Type == "tool").ShouldHaveSingleItem().Content.ShouldBe("5");
        string.Concat(messages.Where(m => m.Type == "ai").Select(m => m.Content)).ShouldBe("The sum is 5.");
        messages.Count(m => m.Type == "ai" && m.Content.Length > 0).ShouldBeGreaterThan(1);
        fixture.Server.For("stream").ShouldAllBe(r => r["stream"]!.GetValue<bool>());
    }

    [Fact]
    public async Task EachCopyOfLangChain_LoadsTheProvider()
    {
        using var runtime = new LangChainRuntime(threads: 2);
        var chain = new ChatModel(Model("copies")).Pipe(new StringParser());

        // Two at once go to different copies
        var answers = await Task.WhenAll(
            runtime.InvokeAsync(chain, new PromptValue("one")),
            runtime.InvokeAsync(chain, new PromptValue("two"))).WaitAsync(Limit);

        answers.ShouldBe(["Hello from the stand-in.", "Hello from the stand-in."]);
    }

    [Fact]
    public async Task Invoke_WhenTheServiceRefuses_ThrowsWhatLangChainRaised()
    {
        var error = await Should.ThrowAsync<LangChainException>(
            () => Runtime.InvokeAsync(new ChatModel(Model("refused")), new PromptValue("hi")).WaitAsync(Limit));

        error.Message.ShouldContain("The key is wrong");
    }
}
