using System.Collections.Concurrent;
using System.Reflection;
using System.Runtime.Loader;
using TsClr.Runtime;
using TsClr.Runtime.Async;
using TsClr.Runtime.CilBinding;

namespace Bielu.LangChain.Engine;

/// <summary>
/// The thread that runs one copy of the compiled LangChain.js. Everything that is static in the compiled code and in the
/// JavaScript runtime belongs to this thread, because both are loaded in the context this class is in.
/// </summary>
/// <remarks>Made and called through reflection: the library must not load this assembly, or the runtime, in its own context.</remarks>
internal sealed class JavaScriptThread : IDisposable
{
    /// <summary>The compiled facade, as the compiler names the module of build/product facade.</summary>
    private const string FacadeModule = "sdk._app.main.mjs";

    /// <summary>The longest the loop waits without being woken: only a safeguard, as all work wakes it.</summary>
    private const int LongestWait = 100;

    /// <summary>What <see cref="WakeUp"/> queues: an item ends the wait.</summary>
    private static readonly Action Nothing = () => { };

    private readonly BlockingCollection<Action> _work = new();
    private readonly TaskCompletionSource _started = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly Thread _thread;
    private readonly Assembly _langChain;

    /// <summary>The DLLs of provider packages that are initialised. Used on the JavaScript thread only.</summary>
    private readonly HashSet<string> _providers = [];

    /// <summary>The getters of the exports that were called. Used on the JavaScript thread only.</summary>
    private readonly Dictionary<string, Func<JSValue>> _exports = [];

    /// <param name="langChain">The compiled LangChain, loaded in the same context as this class.</param>
    public JavaScriptThread(Assembly langChain)
    {
        _langChain = langChain;
        _thread = new Thread(Run) { IsBackground = true, Name = "LangChain JavaScript" };
        _thread.Start();
    }

    /// <summary>Done once every module of LangChain is initialised.</summary>
    public Task Started => _started.Task;

    /// <summary>
    /// Calls an export of the facade; the task has its result as a string. An argument is a string, or a function JavaScript can call:
    /// <c>Action&lt;string, bool&gt;</c> at once, <c>Func&lt;string, Task&lt;string&gt;&gt;</c> as a promise,
    /// <c>Func&lt;string, string?, Task&lt;string&gt;&gt;</c> as a tool, which gives its result to the caller itself when it gets the id of the call, and
    /// <c>Func&lt;string, bool, Action&lt;string, bool&gt;, Task&lt;string?&gt;&gt;</c> as a stream. The bool of a piece says that it is plain text, not JSON; that of a
    /// stream, that the function may give its answer to the caller itself and return the whole text. JavaScript sees the message of an exception, nothing else.
    /// <paramref name="providers"/> are the DLLs of provider packages the call needs, loaded and initialised the first time.
    /// </summary>
    public Task<string> CallAsync(string export, object[] arguments, string[] providers)
    {
        var result = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        _work.Add(() =>
        {
            try
            {
                foreach (var provider in providers)
                {
                    if (_providers.Contains(provider)) continue;
                    // Through the context of the core, which finds the DLL; its modules register the provider with the facade
                    Initialize(AssemblyLoadContext.GetLoadContext(_langChain)!.LoadFromAssemblyName(new AssemblyName(provider)));
                    _providers.Add(provider);
                }

                var value = Export(export).Call(JSValue.Undefined, Array.ConvertAll(arguments, ToJavaScript));
                if (value.Type == JSType.Object && value.AsObject() is JSPromise promise)
                {
                    // The worker loop keeps running the event loop, so the promise settles later
                    promise.Then(
                        JSValue.FromObject(new JSFunction((_, args) =>
                        {
                            result.SetResult(args.Length > 0 ? args[0].ToStringJS() : "undefined");
                            return JSValue.Undefined;
                        })),
                        JSValue.FromObject(new JSFunction((_, args) =>
                        {
                            result.SetException(new InvalidOperationException(
                                args.Length > 0 ? args[0].ToStringJS() : "The promise was rejected"));
                            return JSValue.Undefined;
                        })));
                }
                else
                {
                    result.SetResult(value.ToStringJS());
                }
            }
            catch (Exception ex)
            {
                result.SetException(ex);
            }
        });
        return result.Task;
    }

    /// <summary>An export of the facade. Its getter is looked up once.</summary>
    private JSValue Export(string name)
    {
        if (!_exports.TryGetValue(name, out var getter))
        {
            getter = _langChain.GetType(FacadeModule, throwOnError: true)!.GetMethod("$GetExport$" + name)!.CreateDelegate<Func<JSValue>>();
            _exports.Add(name, getter);
        }

        return getter();
    }

    public void Dispose()
    {
        _work.CompleteAdding();
        _thread.Join(TimeSpan.FromSeconds(5));
    }

    private JSValue ToJavaScript(object argument) => argument switch
    {
        string text => JSValue.FromString(text),
        Action<string, bool> action => JSValue.FromObject(new JSNativeFunction((_, args) =>
        {
            action(args[0].ToStringJS(), args.Length > 1 && args[1].ToBoolean());
            return JSValue.Undefined;
        }, "callback", 1)),
        Func<string, Task<string>> answer => JSValue.FromObject(new JSNativeFunction((_, args) =>
        {
            // The JavaScript side passes (value, resolve, reject) and builds the promise itself
            Settle(() => answer(args[0].ToStringJS()), task => ((Task<string>)task).Result, args[1], args[2]);
            return JSValue.Undefined;
        }, "host", 3)),
        Func<string, string?, Task<string>> tool => JSValue.FromObject(new JSNativeFunction((_, args) =>
        {
            // The JavaScript side passes (arguments, resolve, reject, id)
            var id = args.Length > 3 && args[3].Type != JSType.Undefined ? args[3].ToStringJS() : null;
            Settle(() => tool(args[0].ToStringJS(), id), task => ((Task<string>)task).Result, args[1], args[2], handedOver: id is not null);
            return JSValue.Undefined;
        }, "tool", 4)),
        Func<string, bool, Action<string, bool>, Task<string?>> stream => JSValue.FromObject(new JSNativeFunction((_, args) =>
        {
            // The JavaScript side passes (input, onChunk, done, fail, direct)
            var input = args[0].ToStringJS();
            Action<string, bool> onChunk = (piece, isText) =>
                _work.Add(() => args[1].Call(JSValue.Undefined, [JSValue.FromString(piece), JSValue.FromBool(isText)]));
            var direct = args.Length > 4 && args[4].ToBoolean();
            Settle(() => Task.Run(() => stream(input, direct, onChunk)), task => ((Task<string?>)task).Result, args[2], args[3]);
            return JSValue.Undefined;
        }, "streamHost", 5)),
        _ => throw new ArgumentException($"JavaScript cannot be given a {argument.GetType()}", nameof(argument)),
    };

    /// <summary>Whatever thread finishes the task, the JavaScript functions are called on this one.</summary>
    private void Settle(Func<Task> start, Func<Task, string?> resultOf, JSValue resolve, JSValue reject, bool handedOver = false)
    {
        Task task;
        try
        {
            task = start();
        }
        catch (Exception ex)
        {
            task = Task.FromException(ex);
        }

        task.ContinueWith(finished => _work.Add(() =>
        {
            if (!finished.IsCompletedSuccessfully)
                reject.Call(JSValue.Undefined, [JSValue.FromString((finished.Exception?.GetBaseException() ?? new TaskCanceledException(finished)).Message)]);
            else if (resultOf(finished) is { } text)
                resolve.Call(JSValue.Undefined, handedOver ? [JSValue.FromString(text), JSValue.FromBool(true)] : [JSValue.FromString(text)]);
            else
                resolve.Call(JSValue.Undefined, []);
            // Queues an item and nothing else, so the thread that finishes the task can do it
        }), CancellationToken.None, TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
    }

    private void Run()
    {
        try
        {
            // The bootstrapper sets up the JavaScript globals, then calls back.
            // The work loop runs inside that callback, on the thread that owns them.
            new Bootstrapper().Main([], () =>
            {
                try
                {
                    Initialize(_langChain);
                    _started.SetResult();
                }
                catch (Exception ex)
                {
                    _started.SetException(ex);
                    return;
                }

                // One loop for both kinds of work: calls from C#, then the JavaScript event loop
                // (microtasks and timers), so that a promise returned by an export can settle.
                var loop = EventLoop.Current!;
                // A network reply or a .NET continuation that another thread hands to JavaScript ends the wait at once. Without this,
                // each one waited for the end of a wait of 1 ms, which Windows makes 15.6 ms: an answer of OpenAI took 62 ms, not about 10.
                loop.Wake = WakeUp;
                while (!_work.IsCompleted)
                {
                    var wait = loop.HasMicrotasks ? 0 : Math.Min(loop.MillisecondsToNextTimer ?? LongestWait, LongestWait);
                    if (_work.TryTake(out var action, wait)) RunWorkItem(action);
                    loop.PumpOnce();
                }
            }, new TsClrConfig());
        }
        catch (Exception ex)
        {
            _started.TrySetException(ex);
        }
    }

    /// <summary>Ends the wait of the loop; called from any thread.</summary>
    private void WakeUp()
    {
        try
        {
            _work.TryAdd(Nothing);
        }
        catch (InvalidOperationException)
        {
            // The thread is ending
        }
    }

    /// <summary>Runs the top level of every module of a compiled assembly.</summary>
    private static void Initialize(Assembly compiled) =>
        compiled.GetType("TsClr.EntryPoint", throwOnError: true)!
            .GetMethod("$InitializeAll", BindingFlags.NonPublic | BindingFlags.Static)!
            .Invoke(null, null);

    /// <summary>One failing item must not end the loop: every later call would wait for ever.</summary>
    private static void RunWorkItem(Action action)
    {
        try
        {
            action();
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"A JavaScript work item failed: {ex}");
        }
    }
}
