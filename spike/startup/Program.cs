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
// Where each assembly was loaded from; more than one path would mean two copies in the process
string Loaded(string name) => string.Join(" + ", AppDomain.CurrentDomain.GetAssemblies().Where(a => a.GetName().Name == name).Select(a => Path.GetRelativePath(AppContext.BaseDirectory, a.Location)));
Console.WriteLine($"main {main:F0} first {first:F0} next10 {times.Take(10).Average():F2} last500 {times.TakeLast(500).Average():F3} memory {Process.GetCurrentProcess().WorkingSet64 / 1e6:F0} MB {Loaded("LangChain.Core.Compiled")} {Loaded("TsClr.Runtime")}");
