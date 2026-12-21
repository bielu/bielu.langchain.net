using System.Reflection;
using System.Runtime.Loader;

namespace Bielu.LangChain;

/// <summary>
/// Holds one copy of the compiled LangChain, the JavaScript runtime it needs and the C# that drives them. They keep their state in
/// static fields, so a second copy is a second, independent JavaScript world. Everything else comes from the program.
/// The DLL of a provider package (LangChain.&lt;name&gt;.Compiled) is loaded the same way, the first time a chain uses it.
/// </summary>
internal sealed class EngineLoadContext() : AssemblyLoadContext("LangChain JavaScript")
{
    private const string Engine = "Bielu.LangChain.Engine";

    /// <summary>The copies: with native code for this platform where there is one, see <see cref="CompiledAssembly"/>.</summary>
    private static readonly string[] Own = [Engine, "TsClr.Runtime", "TsClr.Node", "TsClr.Extensions.PackageShims", "LangChain.Core.Compiled"];

    private readonly AssemblyCopies _copies = AssemblyCopies.ForNewContext();

    /// <summary>Makes a thread that runs this context's copy of LangChain.</summary>
    public (IDisposable Thread, Task Started, Func<string, object[], string[], Task<string>> Call) StartThread()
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
            type.GetMethod("CallAsync")!.CreateDelegate<Func<string, object[], string[], Task<string>>>(thread));
    }

    protected override Assembly? Load(AssemblyName assemblyName)
    {
        if (Own.Contains(assemblyName.Name)) return LoadFromAssemblyPath(_copies.PathOf(CompiledAssembly.PathOf(assemblyName.Name + ".dll")));
        if (!CompiledAssembly.IsProvider(assemblyName.Name)) return null;
        // Loaded later than the others, on the JavaScript thread
        var provider = LoadFromAssemblyPath(_copies.PathOf(CompiledAssembly.PathOf(assemblyName.Name + ".dll")));
        _copies.Dispose();
        return provider;
    }
}
