namespace Bielu.LangChain;

public sealed partial class LangChainRuntime
{
    /// <summary>
    /// Runs an agent and yields its messages as it makes them: pieces of the model's answer as they arrive
    /// (an <c>ai</c> message with a little text), the tool calls the model asks for, and each tool's result
    /// (a <c>tool</c> message). Join the text of the <c>ai</c> pieces of one turn to get its answer.
    /// Stopping early cancels the call to the model.
    /// </summary>
    public IAsyncEnumerable<Message> StreamAgentAsync(Agent agent, PromptValue input, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(agent);
        return StreamChunksAsync<PromptValue, AgentResult, Message>(agent, input, cancellationToken);
    }
}
