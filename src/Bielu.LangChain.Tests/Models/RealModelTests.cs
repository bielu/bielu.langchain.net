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
}
