using System.Diagnostics;
using System.Reflection;
using System.Runtime.Loader;
using TsClr.Runtime;
using TsClr.Runtime.CilBinding;

// Runs the check of providers that are assemblies of their own: host <module with the export run> <provider DLL>...
// The folder of this program has LangChain.Core.Compiled.dll, the runtime and the providers.
var clock = Stopwatch.StartNew();
Load("TsClr.Node");
Load("TsClr.Extensions.PackageShims");
new Bootstrapper().Main([], () =>
{
    Initialize(Load("LangChain.Core.Compiled"));
    Console.Error.WriteLine($"core ready: {clock.ElapsedMilliseconds} ms");
    foreach (var name in args)
    {
        var provider = Load(name);
        Initialize(provider);
        Console.Error.WriteLine($"{name} ready: {clock.ElapsedMilliseconds} ms");
        var main = provider.GetTypes().Single(type => type.GetMethod("$GetExport$run") is not null && type.FullName!.Contains("._check.", StringComparison.Ordinal));
        ((JSValue)main.GetMethod("$GetExport$run")!.Invoke(null, null)!).Call(JSValue.Undefined, []);
    }
});

static Assembly Load(string name) => AssemblyLoadContext.Default.LoadFromAssemblyPath(Path.Combine(AppContext.BaseDirectory, name + ".dll"));

static void Initialize(Assembly assembly) =>
    assembly.GetType("TsClr.EntryPoint", throwOnError: true)!.GetMethod("$InitializeAll", BindingFlags.NonPublic | BindingFlags.Static)!.Invoke(null, null);
