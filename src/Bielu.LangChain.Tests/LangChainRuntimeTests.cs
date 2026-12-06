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

    [Fact]
    public async Task AsyncExport_AwaitingATimer_SettlesTheTask()
    {
        var result = await fixture.Runtime.InvokeAsync("later", "x").WaitAsync(TimeSpan.FromSeconds(30));

        result.ShouldBe("later: x");
    }

    [Fact]
    public async Task AsyncExport_ThatThrows_FaultsTheTaskWithTheMessage()
    {
        var call = fixture.Runtime.InvokeAsync("failLater", "boom").WaitAsync(TimeSpan.FromSeconds(30));

        var error = await Should.ThrowAsync<InvalidOperationException>(() => call);
        error.Message.ShouldContain("boom");
    }

    [Fact]
    public async Task JavaScriptAwaitingAHostTask_GetsItsResult_FromAnotherThread()
    {
        string? calledOn = null;

        var result = await fixture.Runtime.InvokeAsync("callHost", async input =>
        {
            calledOn = Thread.CurrentThread.Name;
            await Task.Delay(20);
            return input.ToUpperInvariant();
        }, "abc").WaitAsync(TimeSpan.FromSeconds(30));

        result.ShouldBe("host said: ABC");
        calledOn.ShouldBe("LangChain JavaScript");
    }

    [Fact]
    public async Task JavaScriptAwaitingAHostTask_ThatFails_SeesARejection()
    {
        var call = fixture.Runtime.InvokeAsync("callHost",
            _ => Task.FromException<string>(new InvalidOperationException("host failed")), "x")
            .WaitAsync(TimeSpan.FromSeconds(30));

        var error = await Should.ThrowAsync<InvalidOperationException>(() => call);
        error.Message.ShouldContain("host failed");
    }

    [Fact]
    public async Task AsyncExport_CalledConcurrently_EachGetsItsOwnResult()
    {
        var calls = Enumerable.Range(0, 20).Select(i => fixture.Runtime.InvokeAsync("later", i.ToString()));

        var results = await Task.WhenAll(calls).WaitAsync(TimeSpan.FromSeconds(30));

        results.ShouldBe(Enumerable.Range(0, 20).Select(i => $"later: {i}"));
    }
}
