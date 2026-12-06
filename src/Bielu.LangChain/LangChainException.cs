namespace Bielu.LangChain;

/// <summary>An error that LangChain raised while a chain ran.</summary>
/// <remarks>An exception thrown by an <see cref="Microsoft.Extensions.AI.IChatClient"/> is not wrapped: it reaches the caller as it was thrown.</remarks>
public sealed class LangChainException(string errorName, string message) : Exception(message)
{
    /// <summary>The JavaScript error's name, such as <c>TypeError</c> or <c>Error</c>.</summary>
    public string ErrorName { get; } = errorName;
}
