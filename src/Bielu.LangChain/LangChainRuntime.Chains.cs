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
        JsonSerializer.Deserialize<List<ChatPayload>>(payload, Json)!.Select(ToMessage).ToList();

    private static ChatMessage ToMessage(ChatPayload m)
    {
        var role = ToRole(m.Role);
        if (m.ToolCallId is not null)
            return new ChatMessage(role, [new FunctionResultContent(m.ToolCallId, m.Content)]);
        var message = new ChatMessage(role, m.Content);
        foreach (var call in m.ToolCalls ?? [])
        {
            var arguments = call.Args.ValueKind == JsonValueKind.Object
                ? call.Args.EnumerateObject().ToDictionary(p => p.Name, p => (object?)p.Value.Clone())
                : [];
            message.Contents.Add(new FunctionCallContent(call.Id, call.Name, arguments));
        }

        return message;
    }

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
        private readonly StepRegistry _registry = new();
        private readonly ConcurrentDictionary<string, Exception> _errors = new();
        private readonly CancellationTokenSource _cancellation;

        public ChainCall(LangChainRuntime runtime, IReadOnlyList<Step> steps, CancellationToken cancellationToken)
        {
            _runtime = runtime;
            var root = new SequenceStep(steps);
            root.Collect(_registry);
            Spec = root.ToJson(_registry).ToJsonString();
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

        /// <summary>A (one answer, a stream) pair of functions for each chat model, then one function for each tool. Call on the JavaScript thread.</summary>
        public JSValue[] Functions() =>
        [
            .. _registry.Models.SelectMany(model => new[] { Answer(model), Stream(model) }),
            .. _registry.Tools.Select(RunTool),
        ];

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

        /// <summary>What the client is sent: the options of the model, and the declarations of its tools. The tools never reach the client as functions it could run.</summary>
        private static ChatOptions? OptionsOf(ChatModel model)
        {
            if (model.Tools.Count == 0) return model.Options;
            var options = model.Options?.Clone() ?? new ChatOptions();
            options.Tools = [.. options.Tools ?? [], .. model.Tools.Select(tool => (AITool)tool.AsDeclarationOnly())];
            return options;
        }

        private JSValue Answer(ChatModel model) =>
            _runtime.WrapHost(async payload =>
            {
                var response = await model.Client.GetResponseAsync(ToMessages(payload), OptionsOf(model), _cancellation.Token).ConfigureAwait(false);
                var calls = response.Messages.SelectMany(m => m.Contents).OfType<FunctionCallContent>()
                    .Select(call => new ToolCall(call.CallId, call.Name, JsonSerializer.SerializeToElement(call.Arguments, Json)))
                    .ToList();
                return JsonSerializer.Serialize(new ModelAnswer(response.Text, calls), Json);
            },
                Remember);

        /// <summary>Runs a tool with the arguments LangChain parsed, and returns what it produced as text.</summary>
        private JSValue RunTool(AIFunction tool) =>
            _runtime.WrapHost(async argumentsJson =>
            {
                var values = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(argumentsJson, Json) ?? [];
                var arguments = new AIFunctionArguments(values.ToDictionary(p => p.Key, p => (object?)p.Value));
                var result = await tool.InvokeAsync(arguments, _cancellation.Token).ConfigureAwait(false);
                return result switch
                {
                    null => string.Empty,
                    string text => text,
                    JsonElement { ValueKind: JsonValueKind.String } element => element.GetString()!,
                    _ => JsonSerializer.Serialize(result, Json),
                };
            },
                Remember);

        private JSValue Stream(ChatModel model) =>
            JSValue.FromObject(new JSNativeFunction((thisArg, args) =>
            {
                // The JavaScript side passes (input, onChunk, done, fail)
                var input = args[0].ToStringJS();
                var onChunk = args[1];
                var done = args[2];
                var fail = args[3];
                if (model.Tools.Count > 0)
                {
                    // A call made while streaming would be dropped without a word, so refuse instead
                    var id = Remember(new NotSupportedException("A chat model with tools cannot be streamed yet: its tool calls would be lost."));
                    _runtime._work.Add(() => fail.Call(JSValue.Undefined, [JSValue.FromString(id)]));
                    return JSValue.Undefined;
                }

                _ = Task.Run(async () =>
                {
                    try
                    {
                        await foreach (var update in model.Client.GetStreamingResponseAsync(ToMessages(input), OptionsOf(model), _cancellation.Token).ConfigureAwait(false))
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
internal sealed record ChatPayload(string Role, string Content, List<ToolCall>? ToolCalls = null, string? ToolCallId = null);

/// <summary>What the facade receives for one answer of a chat client.</summary>
internal sealed record ModelAnswer(string Text, List<ToolCall> ToolCalls);
