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
