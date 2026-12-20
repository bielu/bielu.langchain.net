using Xunit;

namespace Bielu.LangChain.Extensions.AI.Tests;

/// <summary>
/// A test that needs a running Ollama server. It runs when BIELU_OLLAMA_ENDPOINT is set
/// (for example http://localhost:11434) and is skipped, with that reason, otherwise.
/// BIELU_OLLAMA_MODEL picks the model; it defaults to <see cref="DefaultModel"/>.
/// </summary>
public sealed class RealModelFactAttribute : FactAttribute
{
    public const string EndpointVariable = "BIELU_OLLAMA_ENDPOINT";
    public const string ModelVariable = "BIELU_OLLAMA_MODEL";
    public const string DefaultModel = "qwen2.5:0.5b";

    public RealModelFactAttribute()
    {
        if (Endpoint is null)
        {
            Skip = $"Set {EndpointVariable} to the address of an Ollama server to run the real model tests.";
        }
    }

    public static Uri? Endpoint =>
        Uri.TryCreate(Environment.GetEnvironmentVariable(EndpointVariable), UriKind.Absolute, out var endpoint) ? endpoint : null;

    public static string Model =>
        Environment.GetEnvironmentVariable(ModelVariable) is { Length: > 0 } model ? model : DefaultModel;
}
