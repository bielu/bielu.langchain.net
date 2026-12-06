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
    public async IAsyncEnumerable<TOut> StreamAsync<TIn, TOut>(Runnable<TIn, TOut> chain, TIn input,
        [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(chain);
        using var call = new ChainCall(this, chain.Steps(), cancellationToken);
        var json = JsonSerializer.Serialize(input, Json);
        var chunks = Channel.CreateUnbounded<TOut>();
        var run = CallAsync("stream", () =>
        [
            JSValue.FromString(call.Spec),
            JSValue.FromString(json),
            JSValue.FromObject(new JSNativeFunction((thisArg, args) =>
            {
                try
                {
                    chunks.Writer.TryWrite(JsonSerializer.Deserialize<TOut>(args[0].ToStringJS(), Json)!);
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

    private static List<ChatMessage> ToMessages(string payload) =>
        JsonSerializer.Deserialize<List<ChatPayload>>(payload, Json)!
            .Select(m => new ChatMessage(ToRole(m.Role), m.Content))
            .ToList();

    private static ChatRole ToRole(string type) => type switch
    {
        "human" => ChatRole.User,
        "ai" => ChatRole.Assistant,
        "system" => ChatRole.System,
        "tool" => ChatRole.Tool,
        _ => throw new NotSupportedException($"LangChain message type '{type}' has no chat role yet"),
    };

    /// <summary>
    /// What one run of a chain needs: the description, the functions the chat models call, the
    /// exceptions those functions saw, and the cancellation that reaches them.
    /// </summary>
    private sealed class ChainCall : IDisposable
    {
        private readonly LangChainRuntime _runtime;
        private readonly List<ChatModel> _models = [];
        private readonly ConcurrentDictionary<string, Exception> _errors = new();
        private readonly CancellationTokenSource _cancellation;

        public ChainCall(LangChainRuntime runtime, IReadOnlyList<Step> steps, CancellationToken cancellationToken)
        {
            _runtime = runtime;
            var root = new SequenceStep(steps);
            root.Collect(_models);
            Spec = root.ToJson(_models).ToJsonString();
            _cancellation = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        }

        public string Spec { get; }

        public void Cancel() => _cancellation.Cancel();

        /// <summary>Ends the run: any chat client call still going is cancelled before the source is disposed.</summary>
        public void Dispose()
        {
            _cancellation.Cancel();
            _cancellation.Dispose();
        }

        /// <summary>A (one answer, a stream) pair of functions for each chat model. Call on the JavaScript thread.</summary>
        public JSValue[] Functions() =>
            _models.SelectMany(model => new[] { Answer(model), Stream(model) }).ToArray();

        /// <summary>The exception a failed run stands for, or null when it succeeded.</summary>
        public Exception? Failure(string result)
        {
            using var document = JsonDocument.Parse(result);
            var root = document.RootElement;
            if (root.GetProperty("ok").GetBoolean()) return null;
            if (root.TryGetProperty("hostId", out var id) && _errors.TryGetValue(id.GetString()!, out var original))
                return original;
            return new LangChainException(root.GetProperty("name").GetString()!, root.GetProperty("message").GetString()!);
        }

        public T Read<T>(string result)
        {
            if (Failure(result) is { } failure)
                System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(failure).Throw();
            using var document = JsonDocument.Parse(result);
            return document.RootElement.GetProperty("value").Deserialize<T>(Json)!;
        }

        /// <summary>Keeps the exception and returns the id that travels through JavaScript in its place.</summary>
        private string Remember(Exception exception)
        {
            var id = Guid.NewGuid().ToString("N");
            _errors[id] = exception;
            return id;
        }

        private JSValue Answer(ChatModel model) =>
            _runtime.WrapHost(async payload =>
                (await model.Client.GetResponseAsync(ToMessages(payload), model.Options, _cancellation.Token).ConfigureAwait(false)).Text,
                Remember);

        private JSValue Stream(ChatModel model) =>
            JSValue.FromObject(new JSNativeFunction((thisArg, args) =>
            {
                // The JavaScript side passes (input, onChunk, done, fail)
                var input = args[0].ToStringJS();
                var onChunk = args[1];
                var done = args[2];
                var fail = args[3];
                _ = Task.Run(async () =>
                {
                    try
                    {
                        await foreach (var update in model.Client.GetStreamingResponseAsync(ToMessages(input), model.Options, _cancellation.Token).ConfigureAwait(false))
                        {
                            var text = update.Text;
                            if (text.Length > 0)
                                _runtime._work.Add(() => onChunk.Call(JSValue.Undefined, [JSValue.FromString(text)]));
                        }

                        _runtime._work.Add(() => done.Call(JSValue.Undefined, []));
                    }
                    catch (Exception ex)
                    {
                        var id = Remember(ex);
                        _runtime._work.Add(() => fail.Call(JSValue.Undefined, [JSValue.FromString(id)]));
                    }
                });
                return JSValue.Undefined;
            }, "streamHost", 4));
    }
}

/// <summary>A message as the facade sends it to the chat client.</summary>
internal sealed record ChatPayload(string Role, string Content);
