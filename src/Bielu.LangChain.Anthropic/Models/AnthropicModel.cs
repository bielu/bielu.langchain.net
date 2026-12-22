using System.Text.Json.Nodes;

namespace Bielu.LangChain.Anthropic;

/// <summary>
/// A chat model of Anthropic, asked by LangChain.js itself through <c>ChatAnthropic</c> of <c>@langchain/anthropic</c>.
/// Give it to a <see cref="ChatModel"/> or an <see cref="Agent"/>.
/// </summary>
/// <remarks>Each property that is null leaves the default of <c>ChatAnthropic</c>.</remarks>
public sealed class AnthropicModel : CompiledModel
{
    /// <summary>Creates the model.</summary>
    /// <param name="model">The model's name, such as <c>claude-sonnet-5-5</c>.</param>
    public AnthropicModel(string model)
        : base("anthropic", "LangChain.Anthropic.Compiled")
    {
        ArgumentException.ThrowIfNullOrEmpty(model);
        Model = model;
    }

    /// <summary>The model's name.</summary>
    public string Model { get; }

    /// <summary>The key. When null, LangChain reads the variable <c>ANTHROPIC_API_KEY</c> of the process.</summary>
    public string? ApiKey { get; init; }

    /// <summary>Where the API is, when it is not Anthropic's own.</summary>
    public Uri? BaseUrl { get; init; }

    /// <summary>How random the answers are.</summary>
    public double? Temperature { get; init; }

    /// <summary>The most tokens an answer may have.</summary>
    public int? MaxTokens { get; init; }

    /// <summary>How often a failed request is tried again.</summary>
    public int? MaxRetries { get; init; }

    /// <summary>More options of <c>ChatAnthropic</c>, as LangChain.js names them. They are applied last, so they win.</summary>
    public JsonObject? Options { get; init; }

    /// <inheritdoc />
    protected override JsonObject ToOptions()
    {
        var options = new JsonObject { ["model"] = Model };
        if (ApiKey is not null) options["apiKey"] = ApiKey;
        if (BaseUrl is not null) options["anthropicApiUrl"] = BaseUrl.ToString().TrimEnd('/');
        if (Temperature is { } temperature) options["temperature"] = temperature;
        if (MaxTokens is { } maxTokens) options["maxTokens"] = maxTokens;
        if (MaxRetries is { } maxRetries) options["maxRetries"] = maxRetries;
        foreach (var (name, value) in Options ?? []) options[name] = value?.DeepClone();
        return options;
    }
}
