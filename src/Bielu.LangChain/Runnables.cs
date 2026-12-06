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
    /// <summary>Collects the chat models and tools of the chain, in the order the facade expects their functions.</summary>
    internal virtual void Collect(StepRegistry registry)
    {
    }

    internal abstract JsonObject ToJson(StepRegistry registry);
}

internal sealed class Sequence<TIn, TOut>(IReadOnlyList<Step> steps) : Runnable<TIn, TOut>
{
    internal override IReadOnlyList<Step> Steps() => steps;

    internal override Step Describe() => new SequenceStep(steps);
}

internal sealed class SequenceStep(IReadOnlyList<Step> steps) : Step
{
    internal override void Collect(StepRegistry registry)
    {
        foreach (var step in steps) step.Collect(registry);
    }

    internal override JsonObject ToJson(StepRegistry registry) => new()
    {
        ["kind"] = "sequence",
        ["steps"] = new JsonArray(steps.Select(s => (JsonNode)s.ToJson(registry)).ToArray()),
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
    internal override JsonObject ToJson(StepRegistry registry) => new()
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
    /// <param name="tools">
    /// Tools the model may call. The client is sent their declarations only, so it never runs them: the model
    /// answers with <see cref="Message.ToolCalls"/>, and a <see cref="ToolRunner"/> runs them. Tools cannot be streamed yet.
    /// </param>
    public ChatModel(IChatClient client, ChatOptions? options = null, IEnumerable<AIFunction>? tools = null)
    {
        ArgumentNullException.ThrowIfNull(client);
        Client = client;
        Options = options;
        Tools = tools?.ToList() ?? [];
    }

    internal IChatClient Client { get; }

    internal ChatOptions? Options { get; }

    internal IReadOnlyList<AIFunction> Tools { get; }

    internal override Step Describe() => new ModelStep(this);
}

internal sealed class ModelStep(ChatModel model) : Step
{
    internal override void Collect(StepRegistry registry)
    {
        registry.Add(model);
    }

    internal override JsonObject ToJson(StepRegistry registry) => new()
    {
        ["kind"] = "model",
        ["model"] = registry.IndexOf(model),
    };
}

/// <summary>Turns a model's message into its text.</summary>
public sealed class StringParser : Runnable<Message, string>
{
    internal override Step Describe() => new ParserStep();
}

internal sealed class ParserStep : Step
{
    internal override JsonObject ToJson(StepRegistry registry) => new() { ["kind"] = "stringParser" };
}

/// <summary>Runs the tool calls of a model's message through LangChain tools backed by C# functions.</summary>
public sealed class ToolRunner : Runnable<Message, IReadOnlyList<Message>>
{
    /// <summary>Creates a runner for <paramref name="tools"/>, found by the name of each call.</summary>
    public ToolRunner(IEnumerable<AIFunction> tools)
    {
        ArgumentNullException.ThrowIfNull(tools);
        Tools = tools.ToList();
    }

    internal IReadOnlyList<AIFunction> Tools { get; }

    internal override Step Describe() => new ToolsStep(this);
}

internal sealed class ToolsStep(ToolRunner runner) : Step
{
    internal override void Collect(StepRegistry registry)
    {
        foreach (var tool in runner.Tools) registry.Add(tool);
    }

    internal override JsonObject ToJson(StepRegistry registry) => new()
    {
        ["kind"] = "tools",
        ["tools"] = new JsonArray(runner.Tools.Select(tool => (JsonNode)new JsonObject
        {
            ["name"] = tool.Name,
            ["description"] = tool.Description,
            ["host"] = (registry.Models.Count * 2) + registry.IndexOf(tool),
        }).ToArray()),
    };
}

/// <summary>The chat models and tools of one chain, in the order their functions are passed to the facade.</summary>
internal sealed class StepRegistry
{
    public List<ChatModel> Models { get; } = [];

    public List<AIFunction> Tools { get; } = [];

    public void Add(ChatModel model)
    {
        if (!Models.Contains(model)) Models.Add(model);
    }

    public void Add(AIFunction tool)
    {
        if (!Tools.Contains(tool)) Tools.Add(tool);
    }

    public int IndexOf(ChatModel model) => Models.IndexOf(model);

    public int IndexOf(AIFunction tool) => Tools.IndexOf(tool);
}
