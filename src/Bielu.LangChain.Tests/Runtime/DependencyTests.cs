using Shouldly;

namespace Bielu.LangChain.Tests;

public sealed class DependencyTests
{
    /// <summary>Microsoft.Extensions.AI is optional: only Bielu.LangChain.Extensions.AI may bring it in.</summary>
    [Fact]
    public void Library_DoesNotNeedMicrosoftExtensionsAI()
    {
        typeof(LangChainRuntime).Assembly.GetReferencedAssemblies().Select(a => a.Name)
            .ShouldNotContain(name => name!.StartsWith("Microsoft.Extensions.AI", StringComparison.Ordinal));
        File.Exists(Path.Combine(AppContext.BaseDirectory, "Microsoft.Extensions.AI.Abstractions.dll")).ShouldBeFalse();
    }
}
