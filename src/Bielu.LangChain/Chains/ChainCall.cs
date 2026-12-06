using System.Collections.Concurrent;
using System.Text.Json;
using TsClr.Runtime.CilBinding;

namespace Bielu.LangChain;

/// <summary>
/// What one run of a chain needs: the description, the functions the chat models and tools call, the
/// exceptions those functions saw, and the cancellation that reaches them.
/// </summary>
internal sealed class ChainCall : IDisposable
{
    private readonly StepRegistry _registry = new();
    private readonly ConcurrentDictionary<string, Exception> _errors = new();
    private readonly CancellationTokenSource _cancellation;

    public ChainCall(LangChainRuntime runtime, IReadOnlyList<Step> steps, CancellationToken cancellationToken)
    {
        Runtime = runtime;
        var root = new SequenceStep(steps);
        root.Collect(_registry);
        Spec = root.ToJson(_registry).ToJsonString();
        _cancellation = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
    }

    public LangChainRuntime Runtime { get; }

    public string Spec { get; }

    /// <summary>Reaches the chat clients and tools of the run.</summary>
    public CancellationToken Token => _cancellation.Token;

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
        .. _registry.Models.SelectMany(model => model.Functions(this)),
        .. _registry.Tools.Select(tool => ToolHost.Create(this, tool)),
    ];

    /// <summary>Keeps the exception and returns the id that travels through JavaScript in its place.</summary>
    public string Remember(Exception exception)
    {
        var id = Guid.NewGuid().ToString("N");
        _errors[id] = exception;
        return id;
    }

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
        return document.RootElement.GetProperty("value").Deserialize<T>(LangChainRuntime.Json)!;
    }
}
