namespace Bielu.LangChain.ApiService;

/// <summary>One turn of a conversation. The role is "user" or "assistant".</summary>
internal sealed record ChatTurn(string Role, string Content);

/// <summary>A conversation so far, the last turn being the user's question.</summary>
internal sealed record ChatRequest(IReadOnlyList<ChatTurn> Messages)
{
    private const string Instructions = "You are a helpful assistant. Use a tool when it helps you answer, and answer briefly.";

    /// <summary>Whether the conversation ends with something to answer.</summary>
    public bool IsAnswerable => Messages is [.., { Role: "user", Content.Length: > 0 }];

    public PromptValue ToPrompt()
    {
        var history = Messages
            .Select(turn => turn.Role == "assistant"
                ? new Message("ai", turn.Content, turn.Content)
                : new Message("human", turn.Content, turn.Content))
            .Prepend(new Message("system", Instructions, Instructions))
            .ToList();
        return new PromptValue(Messages[^1].Content, history);
    }
}
