using System.Runtime.CompilerServices;

namespace Bielu.LangChain.Tests;

/// <summary>Streams the given pieces, one list for each request, and records what it was asked.</summary>
internal sealed class PiecesModel(ModelReply[][] turns) : IModelClient
{
    public List<ModelRequest> Received { get; } = [];

    public Task<ModelReply> AnswerAsync(ModelRequest request, CancellationToken cancellationToken) => throw new NotSupportedException();

    public async IAsyncEnumerable<ModelReply> StreamAsync(ModelRequest request, [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        Received.Add(request);
        foreach (var piece in turns[Received.Count - 1])
        {
            await Task.Yield();
            yield return piece;
        }
    }
}
