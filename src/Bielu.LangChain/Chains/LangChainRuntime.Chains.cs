using System.Collections.Concurrent;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Threading.Channels;

namespace Bielu.LangChain;

public sealed partial class LangChainRuntime
{
    /// <summary>Runs a chain once and returns what its last step produced.</summary>
    /// <exception cref="LangChainException">LangChain raised an error.</exception>
    /// <remarks>An exception from an <see cref="IModelClient"/> is thrown as it was, including cancellation.</remarks>
    public async Task<TOut> InvokeAsync<TIn, TOut>(Runnable<TIn, TOut> chain, TIn input, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(chain);
        using var call = new ChainCall(chain.Steps(), cancellationToken);
        var json = JsonSerializer.Serialize(input, Json);
        var result = await CallAsync("invoke", call.Providers, [call.Spec, json, .. call.Functions()])
            .WaitAsync(cancellationToken).ConfigureAwait(false);
        return call.Read<TOut>(result);
    }

    /// <summary>Runs a chain for each input, through the chain's own <c>batch</c>. The outputs are in the order of the inputs.</summary>
    public async Task<IReadOnlyList<TOut>> BatchAsync<TIn, TOut>(Runnable<TIn, TOut> chain, IEnumerable<TIn> inputs, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(chain);
        ArgumentNullException.ThrowIfNull(inputs);
        using var call = new ChainCall(chain.Steps(), cancellationToken);
        var json = JsonSerializer.Serialize(inputs.ToList(), Json);
        var result = await CallAsync("batch", call.Providers, [call.Spec, json, .. call.Functions()])
            .WaitAsync(cancellationToken).ConfigureAwait(false);
        return call.Read<List<TOut>>(result);
    }

    /// <summary>
    /// Runs a chain through its own <c>stream</c> and yields what arrives. Each item is a chunk of what the
    /// last step streams, not the final value: for a chain that ends in a model, partial messages, and for
    /// one that ends in <see cref="StringParser"/>, pieces of text. Stopping early cancels the call to the model.
    /// </summary>
    public IAsyncEnumerable<TOut> StreamAsync<TIn, TOut>(Runnable<TIn, TOut> chain, TIn input, CancellationToken cancellationToken = default) =>
        StreamChunksAsync<TIn, TOut, TOut>(chain, input, cancellationToken);

    /// <summary>Streams a chain whose chunks are of another type than its result: an agent streams messages, and ends in a conversation.</summary>
    internal async IAsyncEnumerable<TChunk> StreamChunksAsync<TIn, TOut, TChunk>(Runnable<TIn, TOut> chain, TIn input,
        [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(chain);
        var chunks = Channel.CreateUnbounded<TChunk>();
        Action<string, bool> onChunk = (chunk, isText) =>
        {
            try
            {
                chunks.Writer.TryWrite(isText ? TextOfAModel<TChunk>(chunk) : JsonSerializer.Deserialize<TChunk>(chunk, Json)!);
            }
            catch (Exception ex)
            {
                chunks.Writer.TryComplete(ex);
            }
        };
        using var call = new ChainCall(chain.Steps(), cancellationToken) { OnText = text => onChunk(text, true) };
        var json = JsonSerializer.Serialize(input, Json);
        var run = CallAsync("stream", call.Providers, [call.Spec, json, onChunk, .. call.Functions()]);
        _ = run.ContinueWith(
            finished => chunks.Writer.TryComplete(finished.IsFaulted ? finished.Exception!.GetBaseException() : call.Failure(finished.Result)),
            TaskScheduler.Default);
        try
        {
            await foreach (var chunk in chunks.Reader.ReadAllAsync(cancellationToken).ConfigureAwait(false))
                yield return chunk;
        }
        finally
        {
            call.Cancel();
        }
    }

    /// <summary>A piece of text of a model, which JavaScript hands over without JSON: a message, unless the caller asked for another type.</summary>
    private static TChunk TextOfAModel<TChunk>(string text) => typeof(TChunk) == typeof(Message)
        ? (TChunk)(object)new Message("ai", text, text)
        : JsonSerializer.SerializeToElement(new { type = "ai", content = text, text }, Json).Deserialize<TChunk>(Json)!;
}
