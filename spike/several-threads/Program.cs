// How a runtime with several threads scales. Arguments: threads, seconds to warm up, seconds to measure, calls at a time per thread.
// Prints one line of JSON.
using System.Diagnostics;
using System.Runtime;
using System.Text.Json;
using Bielu.LangChain;

int threads = int.Parse(args[0]), warmUp = int.Parse(args[1]), seconds = int.Parse(args[2]), load = int.Parse(args[3]);

var watch = Stopwatch.StartNew();
#if SEVERAL
using var runtime = new LangChainRuntime(threads);
#else
using var runtime = new LangChainRuntime();
#endif
var startMs = watch.ElapsedMilliseconds;
var jitted = JitInfo.GetCompiledMethodCount();
var jitMs = (long)JitInfo.GetCompilationTime().TotalMilliseconds;
var memoryMb = MemoryMb();

var tool = Tool.Create("next", "Counts", (arguments, _) => Task.FromResult((arguments.GetProperty("n").GetInt32() + 1).ToString()));
var model = new Model();
var chain = Prompt.FromTemplate("Tell me about {topic}.").Pipe(new ChatModel(model)).Pipe(new StringParser());
var agent = new Agent(model, [tool]);
Func<Task> runChain = () => runtime.InvokeAsync(chain, new Dictionary<string, object?> { ["topic"] = "tea" });
Func<Task> runAgent = () => runtime.InvokeAsync(agent, new PromptValue("count"));

watch.Restart();
await runAgent();
var firstAgentMs = watch.ElapsedMilliseconds;

var chainResult = await Measure(runChain);
var agentResult = await Measure(runAgent);
Console.WriteLine(JsonSerializer.Serialize(new
{
    threads,
    startMs,
    jitted,
    jitMs,
    memoryMb,
    firstAgentMs,
    chainPerSecond = Math.Round(chainResult.PerSecond),
    chainAloneUs = Math.Round(chainResult.AloneUs),
    agentPerSecond = Math.Round(agentResult.PerSecond, 1),
    agentAloneUs = Math.Round(agentResult.AloneUs),
    busyMemoryMb = MemoryMb(),
    serverGC = GCSettings.IsServerGC,
    gcPauseShare = Math.Round(GC.GetGCMemoryInfo().PauseTimePercentage, 1),
}));

async Task<(double PerSecond, double AloneUs)> Measure(Func<Task> call)
{
    await Load(call, warmUp);
    var perSecond = await Load(call, seconds);
    // One call at a time: the median
    var alone = new List<double>();
    for (var total = Stopwatch.StartNew(); total.Elapsed.TotalSeconds < 2;)
    {
        var one = Stopwatch.GetTimestamp();
        await call();
        alone.Add(Stopwatch.GetElapsedTime(one).TotalMicroseconds);
    }

    alone.Sort();
    return (perSecond, alone[alone.Count / 2]);
}

async Task<double> Load(Func<Task> call, int forSeconds)
{
    var total = Stopwatch.StartNew();
    var counts = await Task.WhenAll(Enumerable.Range(0, threads * load).Select(_ => Task.Run(async () =>
    {
        var count = 0;
        for (; total.Elapsed.TotalSeconds < forSeconds; count++) await call();
        return count;
    })));
    return counts.Sum() / total.Elapsed.TotalSeconds;
}

static long MemoryMb()
{
    GC.Collect();
    GC.WaitForPendingFinalizers();
    GC.Collect();
    return Process.GetCurrentProcess().WorkingSet64 >> 20;
}

/// <summary>An agent takes nine steps with the tool and then answers: ten calls of the model. A chain is answered at once.</summary>
internal sealed class Model : IModelClient
{
    public Task<ModelReply> AnswerAsync(ModelRequest request, CancellationToken cancellationToken)
    {
        var steps = request.Messages.Count(m => m.Type == "tool");
        return Task.FromResult(request.Tools.Count > 0 && steps < 9
            ? new ModelReply("") { ToolCalls = [new($"call-{steps}", "next", JsonSerializer.SerializeToElement(new { n = steps }))] }
            : new ModelReply("done"));
    }
}
