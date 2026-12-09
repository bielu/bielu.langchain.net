namespace Bielu.LangChain.Web.Chat;

/// <summary>The entries of a conversation, built from what the API streams.</summary>
public sealed class Conversation
{
    private readonly List<ChatEntry> _entries = [];

    public IReadOnlyList<ChatEntry> Entries => _entries;

    /// <summary>The user and assistant turns to send to the API; the tool calls stay on the server.</summary>
    public IReadOnlyList<ChatTurn> Turns => _entries
        .Where(entry => entry is UserEntry or AnswerEntry)
        .Select(entry => entry is UserEntry user ? new ChatTurn("user", user.Text) : new ChatTurn("assistant", ((AnswerEntry)entry).Text))
        .ToList();

    public void AddUser(string text) => _entries.Add(new UserEntry(text));

    /// <summary>Applies one streamed message: pieces of an answer extend the last answer, and calls and results are lines of their own.</summary>
    public void Apply(StreamedMessage message)
    {
        if (message.Type == "tool")
        {
            _entries.Add(new ToolResultEntry(message.Content));
            return;
        }

        foreach (var call in message.ToolCalls ?? [])
            _entries.Add(new ToolCallEntry(call.Name, call.Args.ToString()));

        if (message.Content.Length == 0) return;
        if (_entries is [.., AnswerEntry last])
            _entries[^1] = last with { Text = last.Text + message.Content };
        else
            _entries.Add(new AnswerEntry(message.Content));
    }
}
