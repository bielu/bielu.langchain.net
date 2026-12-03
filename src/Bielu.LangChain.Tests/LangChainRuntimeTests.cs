using Shouldly;

namespace Bielu.LangChain.Tests;

/// <summary>Only one runtime can exist per process, so the tests share it.</summary>
public sealed class LangChainRuntimeTests(LangChainRuntimeTests.Fixture fixture)
    : IClassFixture<LangChainRuntimeTests.Fixture>
{
    public sealed class Fixture : IDisposable
    {
        public LangChainRuntime Runtime { get; } = new();

        public void Dispose() => Runtime.Dispose();
    }

    [Theory]
    [InlineData("hello from .NET")]
    [InlineData("zażółć 🚀")]
    [InlineData("")]
    public async Task CreateHumanMessage_ReturnsWhatLangChainHolds(string content)
    {
        var message = await fixture.Runtime.CreateHumanMessageAsync(content);

        message.ShouldBe(new Message("human", content, content));
    }

    [Fact]
    public async Task CreateHumanMessage_ConcurrentCalls_EachGetTheirOwnResult()
    {
        var contents = Enumerable.Range(0, 50).Select(i => $"message {i}").ToArray();

        var messages = await Task.WhenAll(contents.Select(fixture.Runtime.CreateHumanMessageAsync));

        messages.Select(m => m.Content).ShouldBe(contents);
    }
}
