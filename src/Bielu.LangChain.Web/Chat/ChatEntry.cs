namespace Bielu.LangChain.Web.Chat;

/// <summary>One line of the conversation as the page shows it.</summary>
public abstract record ChatEntry;

public sealed record UserEntry(string Text) : ChatEntry;

/// <summary>What the assistant said; it grows as pieces of the answer arrive.</summary>
public sealed record AnswerEntry(string Text) : ChatEntry;

public sealed record ToolCallEntry(string Name, string Arguments) : ChatEntry;

public sealed record ToolResultEntry(string Text) : ChatEntry;
