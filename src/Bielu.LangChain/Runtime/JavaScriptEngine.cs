namespace Bielu.LangChain;

/// <summary>One independent copy of LangChain on a thread of its own.</summary>
internal sealed class JavaScriptEngine : IDisposable
{
    private readonly IDisposable _thread;
    private readonly Func<string, object[], Task<string>> _call;
    private int _running;

    public JavaScriptEngine()
    {
        Context = new EngineLoadContext();
        (_thread, Started, _call) = Context.StartThread();
    }

    public EngineLoadContext Context { get; }

    public Task Started { get; }

    /// <summary>How many calls have begun and not ended.</summary>
    public int Running => Volatile.Read(ref _running);

    public async Task<string> CallAsync(string export, object[] arguments)
    {
        Interlocked.Increment(ref _running);
        try
        {
            return await _call(export, arguments).ConfigureAwait(false);
        }
        finally
        {
            Interlocked.Decrement(ref _running);
        }
    }

    public void Dispose() => _thread.Dispose();
}
