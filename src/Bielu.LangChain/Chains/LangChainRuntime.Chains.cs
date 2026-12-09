using System.Collections.Concurrent;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.Extensions.AI;
using TsClr.Runtime.CilBinding;

namespace Bielu.LangChain;

public sealed partial class LangChainRuntime
{
    /// <summary>Runs a chain once and returns what its last step produced.</summary>
    /// <exception cref="LangChainException">LangChain raised an error.</exception>
    /// <remarks>An exception from an <see cref="IChatClient"/> is thrown as it was, including cancellation.</remarks>
    public async Task<TOut> InvokeAsync<TIn, TOut>(Runnable<TIn, TOut> chain, TIn input, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(chain);
        using var call = new ChainCall(this, chain.Steps(), cancellationToken);
        var json = JsonSerializer.Serialize(input, Json);
        var result = await CallAsync("invoke", () => [JSValue.FromString(call.Spec), JSValue.FromString(json), .. call.Functions()])
            .WaitAsync(cancellationToken).ConfigureAwait(false);
        return call.Read<TOut>(result);
    }

    /// <summary>Runs a chain for each input, through the chain's own <c>batch</c>. The outputs are in the order of the inputs.</summary>
    public async Task<IReadOnlyList<TOut>> BatchAsync<TIn, TOut>(Runnable<TIn, TOut> chain, IEnumerable<TIn> inputs, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(chain);
        ArgumentNullException.ThrowIfNull(inputs);
        using var call = new ChainCall(this, chain.Steps(), cancellationToken);
        var json = JsonSerializer.Serialize(inputs.ToList(), Json);
        var result = await CallAsync("batch", () => [JSValue.FromString(call.Spec), JSValue.FromString(json), .. call.Functions()])
            .WaitAsync(cancellationToken).ConfigureAwait(false);
        return call.Read<List<TOut>>(result);
    }

    /// <summary>
    /// Runs a chain through its own <c>stream</c> and yields what arrives. Each item is a chunk of what the
    /// last step streams, not the final value: for a chain that ends in a model, partial messages, and for
    /// one that ends in <see cref="StringParser"/>, pieces of text. Stopping early cancels the chat client.
    /// </summary>
    public IAsyncEnumerable<TOut> StreamAsync<TIn, TOut>(Runnable<TIn, TOut> chain, TIn input, CancellationToken cancellationToken = default) =>
        StreamChunksAsync<TIn, TOut, TOut>(chain, input, cancellationToken);

    /// <summary>Streams a chain whose chunks are of another type than its result: an agent streams messages, and ends in a conversation.</summary>
    internal async IAsyncEnumerable<TChunk> StreamChunksAsync<TIn, TOut, TChunk>(Runnable<TIn, TOut> chain, TIn input,
        [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(chain);
        using var call = new ChainCall(this, chain.Steps(), cancellationToken);
        var json = JsonSerializer.Serialize(input, Json);
        var chunks = Channel.CreateUnbounded<TChunk>();
        var run = CallAsync("stream", () =>
        [
            JSValue.FromString(call.Spec),
            JSValue.FromString(json),
            JSValue.FromObject(new JSNativeFunction((thisArg, args) =>
            {
                try
                {
                    chunks.Writer.TryWrite(JsonSerializer.Deserialize<TChunk>(args[0].ToStringJS(), Json)!);
                }
                catch (Exception ex)
                {
                    chunks.Writer.TryComplete(ex);
                }

                return JSValue.Undefined;
            }, "onChunk", 1)),
            .. call.Functions(),
        ]);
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
}
