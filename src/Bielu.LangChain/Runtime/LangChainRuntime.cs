using System.Text.Json;
using System.Text.Json.Serialization;

namespace Bielu.LangChain;

/// <summary>
/// Hosts the compiled LangChain.js code. JavaScript runs on one thread, so one copy of LangChain uses at most one core;
/// with more <c>threads</c> there are as many independent copies, and each call goes to the least busy one.
/// </summary>
/// <remarks>
/// A chain holds no state between calls, so it does not matter which copy runs it. Each copy costs memory and start-up time,
/// and the memory is not given back when the runtime is disposed.
/// </remarks>
public sealed partial class LangChainRuntime : IDisposable
{
    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>Made of <see cref="Json"/>, so it has to come after it in the same file</summary>
    private static readonly JsonSerializerOptions WithoutNulls = new(Json) { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };

    private readonly JavaScriptEngine[] _engines;
    private int _next;

    /// <summary>Starts LangChain and waits until it is ready.</summary>
    /// <param name="threads">How many copies of LangChain to run, each on a thread of its own.</param>
    public LangChainRuntime(int threads = 1)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(threads, 1);
        _engines = new JavaScriptEngine[threads];
        for (var i = 0; i < threads; i++) _engines[i] = new JavaScriptEngine();
        Task.WhenAll(_engines.Select(e => e.Started)).GetAwaiter().GetResult();
    }

    internal IReadOnlyList<JavaScriptEngine> Engines => _engines;

    /// <summary>Creates a LangChain <c>HumanMessage</c> and returns what it holds.</summary>
    public async Task<Message> CreateHumanMessageAsync(string content)
    {
        ArgumentNullException.ThrowIfNull(content);
        var json = await CallAsync("createHumanMessage", content).ConfigureAwait(false);
        return JsonSerializer.Deserialize<Message>(json, Json)!;
    }

    /// <summary>
    /// Calls an export with strings, and functions that C# provides: an <c>Action</c> of a string and whether it is plain text, a <c>Func</c> that answers
    /// a string with a string, and a <c>Func</c> that answers one with pieces. They may run on any thread.
    /// </summary>
    internal Task<string> CallAsync(string export, params object[] arguments) => LeastBusy().CallAsync(export, arguments, []);

    /// <summary>Calls an export that needs the DLLs of <paramref name="providers"/>; see <see cref="CallAsync(string, object[])"/>.</summary>
    internal Task<string> CallAsync(string export, string[] providers, object[] arguments) => LeastBusy().CallAsync(export, arguments, providers);

    public void Dispose()
    {
        foreach (var engine in _engines) engine.Dispose();
    }

    /// <summary>Equally busy ones take turns.</summary>
    private JavaScriptEngine LeastBusy()
    {
        if (_engines.Length == 1) return _engines[0];
        var first = (int)((uint)Interlocked.Increment(ref _next) % (uint)_engines.Length);
        var best = _engines[first];
        for (var i = 1; i < _engines.Length && best.Running > 0; i++)
        {
            var other = _engines[(first + i) % _engines.Length];
            if (other.Running < best.Running) best = other;
        }

        return best;
    }
}
