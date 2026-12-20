using System.Diagnostics;
using Bielu.LangChain;

// Milliseconds from the start of the process to: Main, the runtime and its first call, and a typical later call
var start = Process.GetCurrentProcess().StartTime;
double Since() => (DateTime.Now - start).TotalMilliseconds;
var main = Since();
using var runtime = new LangChainRuntime();
var prompt = Prompt.FromTemplate("Tell me about {topic}");
async Task Call(int i) => await runtime.InvokeAsync(prompt, new Dictionary<string, object?> { ["topic"] = "x" + i });
await Call(0);
var first = Since();
var times = new List<double>();
for (var i = 1; i <= 2000; i++) { var w = Stopwatch.StartNew(); await Call(i); times.Add(w.Elapsed.TotalMilliseconds); }
var loaded = AppDomain.CurrentDomain.GetAssemblies().First(a => a.GetName().Name == "LangChain.Core.Compiled").Location;
Console.WriteLine($"main {main:F0} first {first:F0} next10 {times.Take(10).Average():F2} last500 {times.TakeLast(500).Average():F3} memory {Process.GetCurrentProcess().WorkingSet64 / 1e6:F0} MB {Path.GetRelativePath(AppContext.BaseDirectory, loaded)}");
