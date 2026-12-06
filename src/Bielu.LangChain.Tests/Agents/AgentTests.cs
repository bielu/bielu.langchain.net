using Microsoft.Extensions.AI;
using Shouldly;

namespace Bielu.LangChain.Tests;

/// <summary>LangChain's createAgent over a chat client and C# tools, on the product DLL.</summary>
[Collection(RuntimeCollection.Name)]
public sealed class AgentTests(LangChainRuntimeTests.Fixture fixture)
{
    private static readonly TimeSpan Limit = TimeSpan.FromSeconds(120);

    private LangChainRuntime Runtime => fixture.Runtime;

    [Fact(Skip = "LangGraph cannot run a graph in compiled code yet: see docs/tsclr-fixes.md")]
    public async Task Agent_CompletesAToolLoop_AndAnswersWithWhatTheToolReturned()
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

        var result = await Runtime.InvokeAsync(new Agent(client, [add]), new PromptValue("What is 1 + 2?")).WaitAsync(Limit);

        seen.ShouldBe([(1, 2)]);
        result.Messages.Select(m => m.Type).ShouldBe(["human", "ai", "tool", "ai"]);
        result.Messages[1].ToolCalls.ShouldNotBeNull().ShouldHaveSingleItem().Id.ShouldBe("call-1");
        result.Messages[2].Content.ShouldBe("3");
        result.Messages[2].ToolCallId.ShouldBe("call-1");
        result.Answer.Content.ShouldBe("The sum is 3.");
        var secondRequest = client.Received[1].SelectMany(m => m.Contents).OfType<FunctionResultContent>().ShouldHaveSingleItem();
        secondRequest.CallId.ShouldBe("call-1");
        client.Options[0]!.Tools.ShouldNotBeNull().ShouldHaveSingleItem().ShouldNotBeAssignableTo<AIFunction>();
    }

    [Fact(Skip = "LangGraph cannot run a graph in compiled code yet: see docs/tsclr-fixes.md")]
    public async Task Agent_WhenTheModelNeedsNoTool_AnswersAtOnce()
    {
        var client = new ScriptedChatClient(_ => new ChatMessage(ChatRole.Assistant, "Hello!"));

        var result = await Runtime.InvokeAsync(new Agent(client, []), new PromptValue("Hi")).WaitAsync(Limit);

        result.Answer.Content.ShouldBe("Hello!");
        client.Received.Count.ShouldBe(1);
    }
}
