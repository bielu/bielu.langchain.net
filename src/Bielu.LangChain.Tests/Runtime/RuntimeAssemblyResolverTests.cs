using System.Reflection;
using System.Runtime.Loader;
using Shouldly;

namespace Bielu.LangChain.Tests.Runtime;

public sealed class RuntimeAssemblyResolverTests
{
    /// <summary>A program may scan its assemblies before it calls the library, when TsClr.Runtime cannot be found yet.</summary>
    [Fact]
    public void Types_of_the_library_can_be_listed_without_the_runtime()
    {
        var context = new WithoutRuntime();

        var types = context.LoadFromAssemblyPath(typeof(LangChainRuntime).Assembly.Location).GetTypes();

        types.ShouldContain(t => t.FullName == typeof(LangChainRuntime).FullName);
        context.Unload();
    }

    private sealed class WithoutRuntime() : AssemblyLoadContext("without TsClr.Runtime", isCollectible: true)
    {
        protected override Assembly? Load(AssemblyName assemblyName) =>
            assemblyName.Name == "TsClr.Runtime" ? throw new FileNotFoundException(assemblyName.Name) : null;
    }
}
