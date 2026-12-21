using System.Text.Json.Nodes;

namespace Bielu.LangChain.OpenAI;

/// <summary>
/// A chat model of OpenAI, or of a service with the same API, asked by LangChain.js itself through <c>ChatOpenAI</c> of
/// <c>@langchain/openai</c>. Give it to a <see cref="ChatModel"/> or an <see cref="Agent"/>.
/// </summary>
/// <remarks>Each property that is null leaves the default of <c>ChatOpenAI</c>.</remarks>
public sealed class OpenAIModel : CompiledModel
{
    /// <summary>Creates the model.</summary>
    /// <param name="model">The model's name, such as <c>gpt-4o-mini</c>.</param>
    public OpenAIModel(string model)
        : base("openai", "LangChain.OpenAI.Compiled")
    {
        ArgumentException.ThrowIfNullOrEmpty(model);
        Model = model;
    }

    /// <summary>The model's name.</summary>
    public string Model { get; }

    /// <summary>The key. When null, LangChain reads the variable <c>OPENAI_API_KEY</c> of the process.</summary>
    public string? ApiKey { get; init; }

    /// <summary>Where the API is, for a service other than OpenAI's, such as <c>http://localhost:11434/v1</c>.</summary>
    public Uri? BaseUrl { get; init; }

    /// <summary>How random the answers are.</summary>
    public double? Temperature { get; init; }

    /// <summary>The most tokens an answer may have.</summary>
    public int? MaxTokens { get; init; }

    /// <summary>How often a failed request is tried again. LangChain's default is 6.</summary>
    public int? MaxRetries { get; init; }

    /// <summary>How long a request may take.</summary>
    public TimeSpan? Timeout { get; init; }

    /// <summary>Uses the Responses API instead of Chat Completions. LangChain decides by the model when null.</summary>
    public bool? UseResponsesApi { get; init; }

    /// <summary>More options of <c>ChatOpenAI</c>, as LangChain.js names them. They are applied last, so they win.</summary>
    public JsonObject? Options { get; init; }

    /// <inheritdoc />
    protected override JsonObject ToOptions()
    {
        var options = new JsonObject { ["model"] = Model };
        if (ApiKey is not null) options["apiKey"] = ApiKey;
        if (BaseUrl is not null) options["configuration"] = new JsonObject { ["baseURL"] = BaseUrl.ToString().TrimEnd('/') };
        if (Temperature is { } temperature) options["temperature"] = temperature;
        if (MaxTokens is { } maxTokens) options["maxTokens"] = maxTokens;
        if (MaxRetries is { } maxRetries) options["maxRetries"] = maxRetries;
        if (Timeout is { } timeout) options["timeout"] = (long)timeout.TotalMilliseconds;
        if (UseResponsesApi is { } responses) options["useResponsesApi"] = responses;
        foreach (var (name, value) in Options ?? []) options[name] = value?.DeepClone();
        return options;
    }
}
