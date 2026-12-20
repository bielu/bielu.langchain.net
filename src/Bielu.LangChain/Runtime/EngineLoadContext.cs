using System.Reflection;
using System.Runtime.Loader;

namespace Bielu.LangChain;

/// <summary>
/// Holds one copy of the compiled LangChain, the JavaScript runtime it needs and the C# that drives them. They keep their state in
/// static fields, so a second copy is a second, independent JavaScript world. Everything else comes from the program.
/// </summary>
internal sealed class EngineLoadContext() : AssemblyLoadContext("LangChain JavaScript")
{
    private const string Engine = "Bielu.LangChain.Engine";

    /// <summary>The copies: with native code for this platform where there is one, see <see cref="CompiledAssembly"/>.</summary>
    private static readonly string[] Own = [Engine, "TsClr.Runtime", "TsClr.Node", "TsClr.Extensions.PackageShims", "LangChain.Core.Compiled"];

    private readonly AssemblyCopies _copies = AssemblyCopies.ForNewContext();

    /// <summary>Makes a thread that runs this context's copy of LangChain.</summary>
    public (IDisposable Thread, Task Started, Func<string, object[], Task<string>> Call) StartThread()
    {
        // The JavaScript runtime looks for built-in modules (node:zlib and the like) in the assemblies
        // loaded when it starts, so these come first
        LoadFromAssemblyName(new AssemblyName("TsClr.Node"));
        LoadFromAssemblyName(new AssemblyName("TsClr.Extensions.PackageShims"));
        LoadFromAssemblyName(new AssemblyName("TsClr.Runtime"));
        var langChain = LoadFromAssemblyName(new AssemblyName("LangChain.Core.Compiled"));
        var type = LoadFromAssemblyName(new AssemblyName(Engine)).GetType("Bielu.LangChain.Engine.JavaScriptThread", throwOnError: true)!;
        _copies.Dispose(); // all five are loaded
        var thread = Activator.CreateInstance(type, langChain)!;
        return ((IDisposable)thread, (Task)type.GetProperty("Started")!.GetValue(thread)!,
            type.GetMethod("CallAsync")!.CreateDelegate<Func<string, object[], Task<string>>>(thread));
    }

    protected override Assembly? Load(AssemblyName assemblyName) =>
        Own.Contains(assemblyName.Name) ? LoadFromAssemblyPath(_copies.PathOf(CompiledAssembly.PathOf(assemblyName.Name + ".dll"))) : null;
}
