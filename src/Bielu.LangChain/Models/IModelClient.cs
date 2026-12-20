using System.Runtime.CompilerServices;

namespace Bielu.LangChain;

/// <summary>
/// What answers for a <see cref="ChatModel"/>. Implement it to use a model of your own, or take the package
/// <c>Bielu.LangChain.Extensions.AI</c> to use any <c>IChatClient</c> of Microsoft.Extensions.AI.
/// </summary>
/// <remarks>An exception it throws reaches the caller of the chain as it was thrown.</remarks>
public interface IModelClient
{
    /// <summary>Answers a conversation.</summary>
    Task<ModelReply> AnswerAsync(ModelRequest request, CancellationToken cancellationToken);

    /// <summary>Answers a conversation piece by piece. Unless implemented, the whole answer is the only piece.</summary>
    async IAsyncEnumerable<ModelReply> StreamAsync(ModelRequest request, [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        yield return await AnswerAsync(request, cancellationToken).ConfigureAwait(false);
    }
}
