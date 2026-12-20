namespace Bielu.LangChain.Tests;

/// <summary>Starting a runtime takes a while, so every test class shares one.</summary>
[CollectionDefinition(Name)]
public sealed class RuntimeCollection : ICollectionFixture<LangChainRuntimeTests.Fixture>
{
    public const string Name = "LangChain runtime";
}
