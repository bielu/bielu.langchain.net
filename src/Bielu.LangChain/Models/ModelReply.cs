namespace Bielu.LangChain;

/// <summary>What a model answers, or a piece of it when streaming.</summary>
/// <param name="Text">The text; empty when there is none.</param>
public sealed record ModelReply(string Text)
{
    /// <summary>The tools the model asks for. Each call is complete, also when streaming.</summary>
    public IReadOnlyList<ToolCall> ToolCalls { get; init; } = [];
}
