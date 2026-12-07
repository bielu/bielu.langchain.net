using Bielu.LangChain.Tests.Support;
using Microsoft.Extensions.AI;
using OllamaSharp;
using Shouldly;

namespace Bielu.LangChain.Tests;

/// <summary>
/// A chain over a real model served by Ollama. Skipped unless BIELU_OLLAMA_ENDPOINT is set; see <see cref="RealModelFactAttribute"/>.
/// </summary>
[Collection(RuntimeCollection.Name)]
public sealed class RealModelTests(LangChainRuntimeTests.Fixture fixture)
{
    private static readonly TimeSpan Limit = TimeSpan.FromMinutes(3);

    [RealModelFact]
    public async Task Chain_ReturnsAnAnswerFromARealModelAsync()
    {
        using IChatClient client = new OllamaApiClient(RealModelFactAttribute.Endpoint!, RealModelFactAttribute.Model);
        var chain = Prompt.FromTemplate("Reply with one short sentence about {topic}.")
            .Pipe(new ChatModel(client))
            .Pipe(new StringParser());

        var answer = await fixture.Runtime
            .InvokeAsync(chain, new Dictionary<string, object?> { ["topic"] = "the sea" })
            .WaitAsync(Limit);

        answer.ShouldNotBeNullOrWhiteSpace();
    }

    [RealModelFact]
    public async Task Agent_RunsACSharpToolRequestedByARealModelAsync()
    {
        var seen = new List<(int A, int B)>();
        var add = AIFunctionFactory.Create((int a, int b) =>
        {
            seen.Add((a, b));
            return a + b;
        }, "add", "Adds two integers a and b and returns the sum");
        using IChatClient client = new OllamaApiClient(RealModelFactAttribute.Endpoint!, RealModelFactAttribute.Model);

        var result = await fixture.Runtime
            .InvokeAsync(new Agent(client, [add]), new PromptValue("Use the add tool to add 17 and 25, then tell me the result."))
            .WaitAsync(Limit);

        // A small model may phrase the answer in any way, so only the tool loop is checked
        seen.ShouldNotBeEmpty();
        result.Messages.Select(m => m.Type).ShouldContain("tool");
        result.Answer.Type.ShouldBe("ai");
    }

    [RealModelFact]
    public async Task StreamAgent_StreamsTheAnswerOfARealModelAfterItsToolAsync()
    {
        var seen = new List<(int A, int B)>();
        var add = AIFunctionFactory.Create((int a, int b) =>
        {
            seen.Add((a, b));
            return a + b;
        }, "add", "Adds two integers a and b and returns the sum");
        using IChatClient client = new OllamaApiClient(RealModelFactAttribute.Endpoint!, RealModelFactAttribute.Model);

        var messages = new List<Message>();
        await foreach (var message in fixture.Runtime
            .StreamAgentAsync(new Agent(client, [add]), new PromptValue("Use the add tool to add 17 and 25, then tell me the result."))
            .WithCancellation(CancellationToken.None))
            messages.Add(message);

        seen.ShouldNotBeEmpty();
        messages.ShouldContain(m => m.Type == "tool");
        messages.Last().Type.ShouldBe("ai");
    }
}
