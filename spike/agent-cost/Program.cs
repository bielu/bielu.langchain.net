// The agent of the API service without HTTP and without a model client: what one answer costs in LangChain itself.
// node.mjs runs the same facade on Node. Settings: WARM and RUN in seconds, USERS at once, THREADS of LangChain.
// CURVE: only the answers in each of so many seconds since the process started (warm-up.sh).
using System.Diagnostics;
using System.Runtime.CompilerServices;
using System.Text.Json;
using Bielu.LangChain;

int Setting(string name, int otherwise) => int.TryParse(Environment.GetEnvironmentVariable(name), out var value) ? value : otherwise;

using var langChain = new LangChainRuntime(Setting("THREADS", 1));
Tool[] tools =
[
    Tool.Create("add", "Adds two numbers a and b and returns the sum.", (args, _) => Task.FromResult((args.GetProperty("a").GetInt32() + args.GetProperty("b").GetInt32()).ToString())),
    Tool.Create("get_current_time", "Gets the current date and time.", (_, _) => Task.FromResult(DateTime.UtcNow.ToString("O"))),
];
var agent = new Agent(new Instant(), tools);
var input = new PromptValue("add 17 and 25", [new("system", "You are a helpful assistant.", "You are a helpful assistant."), new("human", "add 17 and 25", "add 17 and 25")]);

if (Setting("CURVE", 0) is > 0 and var curve)
{
    var started = Process.GetCurrentProcess().StartTime;
    var each = new int[curve + 1];
    var clocks = Enumerable.Range(0, Setting("USERS", 10)).Select(_ => Task.Run(async () =>
    {
        for (var age = 0; age < curve;)
        {
            await foreach (var message in langChain.StreamAgentAsync(agent, input)) { }
            age = (int)(DateTime.Now - started).TotalSeconds;
            Interlocked.Increment(ref each[Math.Min(age, curve)]);
        }
    }));
    await Task.WhenAll(clocks);
    Console.WriteLine($"answers in each second: {string.Join(" ", each.Take(curve))}");
    return;
}

async Task<int> Load(int seconds)
{
    var clock = Stopwatch.StartNew();
    var answers = 0;
    await Task.WhenAll(Enumerable.Range(0, Setting("USERS", 10)).Select(_ => Task.Run(async () =>
    {
        while (clock.Elapsed.TotalSeconds < seconds)
        {
            var messages = 0;
            await foreach (var message in langChain.StreamAgentAsync(agent, input)) messages++;
            if (messages != 32) throw new InvalidOperationException($"{messages} messages instead of 32");
            Interlocked.Increment(ref answers);
        }
    })));
    return answers;
}

await Load(Setting("WARM", 25));
var run = Setting("RUN", 10);
var allocated = GC.GetTotalAllocatedBytes();
var paused = GC.GetTotalPauseDuration();
var count = await Load(run);
Console.WriteLine($".NET: {run * 1000.0 / count:F2} ms per answer, {count / (double)run:F0} answers/s, " +
    $"{(GC.GetTotalAllocatedBytes() - allocated) / count / 1024} KB allocated per answer, {(GC.GetTotalPauseDuration() - paused).TotalMilliseconds / count:F2} ms of it stopped for the GC");

/// <summary>Asks for the tool, then answers in 30 pieces, without any delay.</summary>
internal sealed class Instant : IModelClient
{
    public Task<ModelReply> AnswerAsync(ModelRequest request, CancellationToken cancellationToken) => throw new NotSupportedException();

    public async IAsyncEnumerable<ModelReply> StreamAsync(ModelRequest request, [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        await Task.CompletedTask;
        if (request.Messages[^1].Type != "tool")
        {
            yield return new ModelReply("") { ToolCalls = [new("call_1", "add", JsonDocument.Parse("""{"a":17,"b":25}""").RootElement)] };
            yield break;
        }

        for (var i = 0; i < 30; i++) yield return new ModelReply("word ");
    }
}
