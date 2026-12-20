namespace Bielu.LangChain.Extensions.AI.Tests;

/// <summary>Only one runtime can exist per process, so every test class shares one.</summary>
[CollectionDefinition(Name)]
public sealed class RuntimeCollection : ICollectionFixture<RuntimeFixture>
{
    public const string Name = "LangChain runtime";
}

public sealed class RuntimeFixture : IDisposable
{
    public LangChainRuntime Runtime { get; } = new();

    public void Dispose() => Runtime.Dispose();
}
