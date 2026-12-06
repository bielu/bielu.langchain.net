namespace Bielu.LangChain.Tests;

/// <summary>Only one runtime can exist per process, so every test class shares one.</summary>
[CollectionDefinition(Name)]
public sealed class RuntimeCollection : ICollectionFixture<LangChainRuntimeTests.Fixture>
{
    public const string Name = "LangChain runtime";
}
