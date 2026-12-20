using System.Collections.Concurrent;
using Microsoft.Extensions.AI;
using Shouldly;

namespace Bielu.LangChain.Tests;

/// <summary>One runtime with several threads, and several runtimes, used at the same time.</summary>
public sealed class SeveralThreadsTests(SeveralThreadsTests.Fixture fixture) : IClassFixture<SeveralThreadsTests.Fixture>
{
    private const int Threads = 4;
    private static readonly TimeSpan Limit = TimeSpan.FromSeconds(120);

    public sealed class Fixture : IDisposable
    {
        public LangChainRuntime Runtime { get; } = new(Threads);

        public void Dispose() => Runtime.Dispose();
    }

    [Fact]
    public async Task Chains_AtTheSameTime_EachGetTheirOwnAnswer()
    {
        var client = new Answering(messages => [new TextContent("answer to: " + messages[^1].Text)]);
        var chain = Prompt.FromTemplate("Tell me about {topic}.").Pipe(new ChatModel(client)).Pipe(new StringParser());

        var answers = await Task.WhenAll(Enumerable.Range(0, 400).Select(i => Task.Run(() =>
            fixture.Runtime.InvokeAsync(chain, new Dictionary<string, object?> { ["topic"] = $"topic {i}" })))).WaitAsync(Limit);

        answers.ShouldBe(Enumerable.Range(0, 400).Select(i => $"answer to: Tell me about topic {i}."));
    }

    [Fact]
    public async Task Agents_AtTheSameTime_KeepTheirConversationsAndToolsApart()
    {
        var results = await Task.WhenAll(Enumerable.Range(0, 80).Select(i => Task.Run(async () =>
        {
            var seen = new ConcurrentQueue<int>();
            var tool = AIFunctionFactory.Create((int n) =>
            {
                seen.Enqueue(n);
                return $"conversation {i}, step {n}";
            }, "step", "Takes a step");
            // Asks for three steps, one after another, then repeats the results it was given
            var client = new Answering(messages =>
            {
                var given = messages.SelectMany(m => m.Contents).OfType<FunctionResultContent>().ToList();
                return given.Count < 3
                    ? [new FunctionCallContent($"call-{i}-{given.Count}", "step", new Dictionary<string, object?> { ["n"] = given.Count })]
                    : [new TextContent(string.Join("; ", given.Select(r => r.Result)))];
            });
            var result = await fixture.Runtime.InvokeAsync(new Agent(client, [tool]), new PromptValue($"question {i}"));
            return (i, seen, result);
        }))).WaitAsync(Limit);

        foreach (var (i, seen, result) in results)
        {
            seen.ShouldBe([0, 1, 2]);
            result.Messages.Count.ShouldBe(8);
            result.Messages[0].Content.ShouldBe($"question {i}");
            result.Answer.Content.ShouldBe($"conversation {i}, step 0; conversation {i}, step 1; conversation {i}, step 2");
        }
    }

    [Fact]
    public async Task Calls_AreSpreadOverTheThreads()
    {
        var used = new ConcurrentDictionary<int, int>();
        var release = new TaskCompletionSource<string>();
        Func<string, Task<string>> host = _ =>
        {
            used.AddOrUpdate(Environment.CurrentManagedThreadId, 1, (_, n) => n + 1);
            return release.Task;
        };

        var calls = Enumerable.Range(0, Threads * 3).Select(_ => fixture.Runtime.CallAsync("callHost", host, "x")).ToList();
        await WaitUntilAsync(() => used.Values.Sum() == Threads * 3);
        release.SetResult("y");
        await Task.WhenAll(calls).WaitAsync(Limit);

        used.Count.ShouldBe(Threads);
        used.Values.ShouldAllBe(n => n == 3);
    }

    [Fact]
    public async Task AThreadThatIsBusy_DoesNotHoldUpTheOthers()
    {
        using var release = new ManualResetEventSlim();
        Func<string, Task<string>> blocking = _ =>
        {
            release.Wait(Limit); // blocks the JavaScript thread itself
            return Task.FromResult("released");
        };

        var blocked = fixture.Runtime.CallAsync("callHost", blocking, "x");
        var others = new List<string>();
        for (var i = 0; i < 20; i++) others.Add((await fixture.Runtime.CreateHumanMessageAsync($"{i}").WaitAsync(Limit)).Content);
        blocked.IsCompleted.ShouldBeFalse();
        release.Set();

        others.ShouldBe(Enumerable.Range(0, 20).Select(i => $"{i}"));
        (await blocked.WaitAsync(Limit)).ShouldBe("host said: released");
    }

    [Fact]
    public async Task ASecondRuntime_WorksNextToTheFirst_AndAfterItIsDisposed()
    {
        Message first;
        using (var second = new LangChainRuntime())
        {
            first = await second.CreateHumanMessageAsync("from the second").WaitAsync(Limit);
        }

        first.Content.ShouldBe("from the second");
        (await fixture.Runtime.CreateHumanMessageAsync("from the first").WaitAsync(Limit)).Content.ShouldBe("from the first");
    }

    [Fact]
    public void TheCompiledCode_HasItsOwnStaticsInEachThread()
    {
        var copies = fixture.Runtime.Engines.Select(e => e.Context.Assemblies.Single(a => a.GetName().Name == "LangChain.Core.Compiled")).ToList();

        copies.Distinct().Count().ShouldBe(Threads);
        // Native code is used for one copy per path only
        copies.Select(a => a.Location).Distinct().Count().ShouldBe(Threads);
        copies.Select(a => a.GetType("sdk._app.main.mjs", throwOnError: true)).Distinct().Count().ShouldBe(Threads);
    }

    private static async Task WaitUntilAsync(Func<bool> condition)
    {
        for (var start = DateTime.UtcNow; !condition(); await Task.Delay(5))
            (DateTime.UtcNow - start).ShouldBeLessThan(Limit);
    }

    /// <summary>Answers from the conversation alone, so that it can be asked from any thread.</summary>
    private sealed class Answering(Func<IList<ChatMessage>, IList<AIContent>> answer) : IChatClient
    {
        public async Task<ChatResponse> GetResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null, CancellationToken cancellationToken = default)
        {
            await Task.Yield();
            return new ChatResponse(new ChatMessage(ChatRole.Assistant, answer(messages.ToList())));
        }

        public async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null,
            [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken cancellationToken = default)
        {
            foreach (var update in (await GetResponseAsync(messages, options, cancellationToken)).ToChatResponseUpdates()) yield return update;
        }

        public object? GetService(Type serviceType, object? serviceKey = null) => null;

        public void Dispose()
        {
        }
    }
}
