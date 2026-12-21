namespace Bielu.LangChain.Anthropic.Tests;

/// <summary>Every test class shares one runtime and one stand-in server.</summary>
[CollectionDefinition(Name)]
public sealed class RuntimeCollection : ICollectionFixture<RuntimeFixture>
{
    public const string Name = "LangChain runtime";
}

public sealed class RuntimeFixture : IAsyncLifetime
{
    public LangChainRuntime Runtime { get; } = new();

    public FakeAnthropic Server { get; } = new();

    public Task InitializeAsync() => Server.StartAsync();

    public async Task DisposeAsync()
    {
        await Server.DisposeAsync();
        Runtime.Dispose();
    }
}
