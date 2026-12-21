namespace Bielu.LangChain;

/// <summary>One independent copy of LangChain on a thread of its own.</summary>
internal sealed class JavaScriptEngine : IDisposable
{
    private readonly IDisposable _thread;
    private readonly Func<string, object[], string[], Task<string>> _call;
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

    /// <param name="export">The export of the facade.</param>
    /// <param name="arguments">Strings, and functions that C# provides.</param>
    /// <param name="providers">The DLLs of provider packages the call needs; each is loaded the first time.</param>
    public async Task<string> CallAsync(string export, object[] arguments, string[] providers)
    {
        Interlocked.Increment(ref _running);
        try
        {
            return await _call(export, arguments, providers).ConfigureAwait(false);
        }
        finally
        {
            Interlocked.Decrement(ref _running);
        }
    }

    public void Dispose() => _thread.Dispose();
}
