using Shouldly;

namespace Bielu.LangChain.Tests;

/// <summary>Starting a runtime takes a while, so the tests share one.</summary>
[Collection(RuntimeCollection.Name)]
public sealed class LangChainRuntimeTests(LangChainRuntimeTests.Fixture fixture)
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


    [Theory]
    [InlineData(CompiledAssembly.LangChain)]
    [InlineData(CompiledAssembly.Runtime)]
    public async Task Loads_one_copy_of_each_assembly_for_the_thread_and_none_for_the_program(string fileName)
    {
        await fixture.Runtime.CreateHumanMessageAsync("load everything");

        fixture.Runtime.Engines[0].Context.Assemblies
            .Where(a => a.GetName().Name == Path.GetFileNameWithoutExtension(fileName))
            .ShouldHaveSingleItem();
        System.Runtime.Loader.AssemblyLoadContext.Default.Assemblies
            .ShouldNotContain(a => a.GetName().Name == Path.GetFileNameWithoutExtension(fileName));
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
        var result = await fixture.Runtime.CallAsync("later", "x").WaitAsync(TimeSpan.FromSeconds(30));

        result.ShouldBe("later: x");
    }

    [Fact]
    public async Task AsyncExport_ThatThrows_FaultsTheTaskWithTheMessage()
    {
        var call = fixture.Runtime.CallAsync("failLater", "boom").WaitAsync(TimeSpan.FromSeconds(30));

        var error = await Should.ThrowAsync<InvalidOperationException>(() => call);
        error.Message.ShouldContain("boom");
    }

    [Fact]
    public async Task JavaScriptAwaitingAHostTask_GetsItsResult_FromAnotherThread()
    {
        string? calledOn = null;

        var result = await fixture.Runtime.CallAsync("callHost", (Func<string, Task<string>>)(async input =>
        {
            calledOn = Thread.CurrentThread.Name;
            await Task.Delay(20);
            return input.ToUpperInvariant();
        }), "abc").WaitAsync(TimeSpan.FromSeconds(30));

        result.ShouldBe("host said: ABC");
        calledOn.ShouldBe("LangChain JavaScript");
    }

    [Fact]
    public async Task JavaScriptAwaitingAHostTask_ThatFails_SeesARejection()
    {
        var call = fixture.Runtime.CallAsync("callHost",
            (Func<string, Task<string>>)(_ => Task.FromException<string>(new InvalidOperationException("host failed"))), "x")
            .WaitAsync(TimeSpan.FromSeconds(30));

        var error = await Should.ThrowAsync<InvalidOperationException>(() => call);
        error.Message.ShouldContain("host failed");
    }

    [Fact]
    public async Task AsyncExport_CalledConcurrently_EachGetsItsOwnResult()
    {
        var calls = Enumerable.Range(0, 20).Select(i => fixture.Runtime.CallAsync("later", i.ToString()));

        var results = await Task.WhenAll(calls).WaitAsync(TimeSpan.FromSeconds(30));

        results.ShouldBe(Enumerable.Range(0, 20).Select(i => $"later: {i}"));
    }
}
