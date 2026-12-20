namespace Bielu.LangChain;

/// <summary>What a model is asked.</summary>
/// <param name="Messages">The conversation so far.</param>
/// <param name="Tools">
/// The tools the model may call. Tell the model about them, but do not run them: a call goes back in
/// <see cref="ModelReply.ToolCalls"/>, and LangChain runs it.
/// </param>
public sealed record ModelRequest(IReadOnlyList<Message> Messages, IReadOnlyList<Tool> Tools);
