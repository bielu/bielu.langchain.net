using System.Collections.Concurrent;
using System.Reflection;
using System.Runtime.Loader;
using System.Text.Json;
using TsClr.Runtime;
using TsClr.Runtime.Async;
using TsClr.Runtime.CilBinding;

namespace Bielu.LangChain;

/// <summary>
/// Hosts the compiled LangChain.js code. The JavaScript runtime keeps its state per
/// thread, so every call runs on one dedicated thread, one at a time.
/// Only one instance can exist per process.
/// </summary>
public sealed partial class LangChainRuntime : IDisposable
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>The compiled facade, as the compiler names the module of build/product facade.</summary>
    private const string FacadeModule = "sdk._app.main.mjs";

    private readonly BlockingCollection<Action> _work = new();
    private readonly TaskCompletionSource _started = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly Thread _thread;
    private Assembly _assembly = null!;

    public LangChainRuntime()
    {
        _thread = new Thread(Run) { IsBackground = true, Name = "LangChain JavaScript" };
        _thread.Start();
        _started.Task.GetAwaiter().GetResult();
    }

    /// <summary>Creates a LangChain <c>HumanMessage</c> and returns what it holds.</summary>
    public async Task<Message> CreateHumanMessageAsync(string content)
    {
        ArgumentNullException.ThrowIfNull(content);
        var json = await CallAsync("createHumanMessage", content).ConfigureAwait(false);
        return JsonSerializer.Deserialize<Message>(json, Json)!;
    }

    internal Task<string> CallAsync(string export, string argument) =>
        CallAsync(export, () => [JSValue.FromString(argument)]);

    /// <summary>
    /// Calls an export with a function that C# provides, which JavaScript can await.
    /// The task of the function is settled back on the JavaScript thread.
    /// </summary>
    internal Task<string> CallAsync(string export, Func<string, Task<string>> host, string argument) =>
        CallAsync(export, () => [WrapHost(host), JSValue.FromString(argument)]);

    private JSValue WrapHost(Func<string, Task<string>> host, Func<Exception, string>? describeError = null) =>
        JSValue.FromObject(new JSNativeFunction((_, args) =>
        {
            // The JavaScript side passes (value, resolve, reject) and builds the promise itself
            var resolve = args[1];
            var reject = args[2];
            Task<string> task;
            try
            {
                task = host(args[0].ToStringJS());
            }
            catch (Exception ex)
            {
                task = Task.FromException<string>(ex);
            }

            // Whatever thread finishes the task, the promise is settled on the JavaScript thread
            task.ContinueWith(finished => _work.Add(() =>
            {
                if (finished.IsCompletedSuccessfully)
                    resolve.Call(JSValue.Undefined, [JSValue.FromString(finished.Result)]);
                else
                    reject.Call(JSValue.Undefined, [JSValue.FromString(describeError is null
                        ? Failure(finished).Message
                        : describeError(Failure(finished)))]);
            }), TaskScheduler.Default);
            return JSValue.Undefined;
        }, "host", 3));

    /// <summary>The exception a finished task stands for. A cancelled task has none of its own.</summary>
    private static Exception Failure(Task task) =>
        task.Exception?.GetBaseException() ?? new TaskCanceledException(task);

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

    private Task<string> CallAsync(string export, Func<JSValue[]> arguments)
    {
        var result = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        _work.Add(() =>
        {
            try
            {
                var getter = _assembly.GetType(FacadeModule, throwOnError: true)!
                    .GetMethod("$GetExport$" + export)!;
                var function = (JSValue)getter.Invoke(null, null)!;
                var value = function.Call(JSValue.Undefined, arguments());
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

    private void Run()
    {
        try
        {
            // The bootstrapper sets up the JavaScript globals, then calls back.
            // The work loop runs inside that callback, on the thread that owns them.
            // The bootstrapper looks for built-in modules (node:zlib and the like) in the assemblies
            // loaded when it starts, so these come first
            Load("TsClr.Node");
            Load("TsClr.Extensions.PackageShims");
            new Bootstrapper().Main([], () =>
            {
                try
                {
                    _assembly = Load("LangChain.Core.Compiled");
                    _assembly.GetType("TsClr.EntryPoint", throwOnError: true)!
                        .GetMethod("$InitializeAll", BindingFlags.NonPublic | BindingFlags.Static)!
                        .Invoke(null, null);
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
                while (!_work.IsCompleted)
                {
                    if (_work.TryTake(out var action, 1)) RunWorkItem(action);
                    loop.PumpOnce();
                }
            }, new TsClrConfig());
        }
        catch (Exception ex)
        {
            _started.TrySetException(ex);
        }
    }

    private static Assembly Load(string name) =>
        AssemblyLoadContext.Default.LoadFromAssemblyPath(Path.Combine(AppContext.BaseDirectory, name + ".dll"));

    public void Dispose()
    {
        _work.CompleteAdding();
        _thread.Join(TimeSpan.FromSeconds(5));
    }
}

/// <summary>A LangChain message.</summary>
public sealed record Message(string Type, string Content, string Text, IReadOnlyList<ToolCall>? ToolCalls = null, string? ToolCallId = null);

/// <summary>A call a model asked for: the tool to run, and the arguments, as JSON.</summary>
public sealed record ToolCall(string Id, string Name, JsonElement Args);

