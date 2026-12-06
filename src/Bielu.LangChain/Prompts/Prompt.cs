using System.Text.Json.Nodes;
using Microsoft.Extensions.AI;

namespace Bielu.LangChain;

/// <summary>What a prompt produces: its text, and the messages a chat model will receive.</summary>
public sealed record PromptValue(string Text, IReadOnlyList<Message>? Messages = null);

/// <summary>A prompt written as a template with <c>{variable}</c> placeholders.</summary>
public sealed class Prompt : Runnable<IReadOnlyDictionary<string, object?>, PromptValue>
{
    private readonly string _template;

    private Prompt(string template) => _template = template;

    /// <summary>Creates a prompt from a template such as <c>Tell me about {topic}.</c></summary>
    public static Prompt FromTemplate(string template)
    {
        ArgumentNullException.ThrowIfNull(template);
        return new Prompt(template);
    }

    internal override Step Describe() => new PromptStep(_template);
}

internal sealed class PromptStep(string template) : Step
{
    internal override JsonObject ToJson(StepRegistry registry) => new()
    {
        ["kind"] = "prompt",
        ["template"] = template,
    };
}
