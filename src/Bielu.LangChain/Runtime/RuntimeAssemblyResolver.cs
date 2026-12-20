using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.Loader;

namespace Bielu.LangChain;

/// <summary>
/// Tells .NET which TsClr.Runtime.dll to load. .NET asks only for assemblies it does not find itself, so the
/// library's project keeps this one out of the program's folder and its deps.json. If a copy is there anyway,
/// .NET uses that one, and the library works but starts slower.
/// </summary>
/// <remarks>
/// Reading the types of this library by reflection does not run the module initializer. So that a program can
/// still scan it, no type here may have a field or a captured variable of the struct JSValue: .NET needs
/// TsClr.Runtime to lay out such a type. An array of them is fine.
/// </remarks>
internal static class RuntimeAssemblyResolver
{
    // This library names types of TsClr.Runtime, so the answer must be ready before any of its methods is compiled
#pragma warning disable CA2255 // A library has no other place that is sure to run first
    [ModuleInitializer]
#pragma warning restore CA2255
    internal static void Register() => AssemblyLoadContext.Default.Resolving += Resolve;

    private static Assembly? Resolve(AssemblyLoadContext context, AssemblyName name)
    {
        if (name.Name != Path.GetFileNameWithoutExtension(CompiledAssembly.Runtime)) return null;
        var path = CompiledAssembly.PathOf(CompiledAssembly.Runtime);
        return File.Exists(path) ? context.LoadFromAssemblyPath(path) : null;
    }
}
