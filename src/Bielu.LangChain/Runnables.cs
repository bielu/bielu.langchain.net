using System.Text.Json.Nodes;
using Microsoft.Extensions.AI;

namespace Bielu.LangChain;

/// <summary>
/// A step of a LangChain chain. It is an immutable description: nothing runs until it is passed to
/// <see cref="LangChainRuntime.InvokeAsync{TIn,TOut}"/>, <see cref="LangChainRuntime.BatchAsync{TIn,TOut}"/>
/// or <see cref="LangChainRuntime.StreamAsync{TIn,TOut}"/>.
/// </summary>
/// <typeparam name="TIn">What the step takes.</typeparam>
/// <typeparam name="TOut">What the step produces.</typeparam>
public abstract class Runnable<TIn, TOut>
{
    internal Runnable()
    {
    }

    /// <summary>Feeds this step's output to <paramref name="next"/>.</summary>
    public Runnable<TIn, TNext> Pipe<TNext>(Runnable<TOut, TNext> next)
    {
        ArgumentNullException.ThrowIfNull(next);
        return new Sequence<TIn, TNext>(Steps().Concat(next.Steps()).ToList());
    }

    /// <summary>The steps this one stands for, in order.</summary>
    internal virtual IReadOnlyList<Step> Steps() => [Describe()];

    internal abstract Step Describe();
}

/// <summary>A step as the JavaScript side builds it.</summary>
internal abstract class Step
{
    /// <summary>The chat models of the chain, in the order the facade expects their functions.</summary>
    internal virtual void Collect(List<ChatModel> models)
    {
    }

    internal abstract JsonObject ToJson(IReadOnlyList<ChatModel> models);
}

internal sealed class Sequence<TIn, TOut>(IReadOnlyList<Step> steps) : Runnable<TIn, TOut>
{
    internal override IReadOnlyList<Step> Steps() => steps;

    internal override Step Describe() => new SequenceStep(steps);
}

internal sealed class SequenceStep(IReadOnlyList<Step> steps) : Step
{
    internal override void Collect(List<ChatModel> models)
    {
        foreach (var step in steps) step.Collect(models);
    }

    internal override JsonObject ToJson(IReadOnlyList<ChatModel> models) => new()
    {
        ["kind"] = "sequence",
        ["steps"] = new JsonArray(steps.Select(s => (JsonNode)s.ToJson(models)).ToArray()),
    };
}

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
    internal override JsonObject ToJson(IReadOnlyList<ChatModel> models) => new()
    {
        ["kind"] = "prompt",
        ["template"] = template,
    };
}

/// <summary>A chat model whose answers come from an <see cref="IChatClient"/>.</summary>
public sealed class ChatModel : Runnable<PromptValue, Message>
{
    /// <summary>Creates a chat model over <paramref name="client"/>.</summary>
    /// <param name="client">Answers each request.</param>
    /// <param name="options">Passed with every request, for the model id, temperature and the like.</param>
    public ChatModel(IChatClient client, ChatOptions? options = null)
    {
        ArgumentNullException.ThrowIfNull(client);
        Client = client;
        Options = options;
    }

    internal IChatClient Client { get; }

    internal ChatOptions? Options { get; }

    internal override Step Describe() => new ModelStep(this);
}

internal sealed class ModelStep(ChatModel model) : Step
{
    internal override void Collect(List<ChatModel> models)
    {
        if (!models.Contains(model)) models.Add(model);
    }

    internal override JsonObject ToJson(IReadOnlyList<ChatModel> models) => new()
    {
        ["kind"] = "model",
        ["model"] = models.ToList().IndexOf(model),
    };
}

/// <summary>Turns a model's message into its text.</summary>
public sealed class StringParser : Runnable<Message, string>
{
    internal override Step Describe() => new ParserStep();
}

internal sealed class ParserStep : Step
{
    internal override JsonObject ToJson(IReadOnlyList<ChatModel> models) => new() { ["kind"] = "stringParser" };
}
