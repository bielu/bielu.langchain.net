using System.Text.Json;

namespace Bielu.LangChain;

/// <summary>A LangChain message.</summary>
/// <param name="Type">The LangChain type: <c>human</c>, <c>ai</c>, <c>system</c> or <c>tool</c>.</param>
/// <param name="Content">The content, as text.</param>
/// <param name="Text">The text of the message.</param>
/// <param name="ToolCalls">The tools a model asked for, in an <c>ai</c> message.</param>
/// <param name="ToolCallId">The call a <c>tool</c> message answers.</param>
public sealed record Message(string Type, string Content, string Text, IReadOnlyList<ToolCall>? ToolCalls = null, string? ToolCallId = null);

/// <summary>A call a model asked for: the tool to run, and the arguments, as JSON.</summary>
public sealed record ToolCall(string Id, string Name, JsonElement Args);
