using System.Runtime.CompilerServices;

namespace Bielu.LangChain.Tests;

/// <summary>Answers each request with the next function of the script, the last one again when it runs out, and records what it was asked.</summary>
internal sealed class ScriptedModel(params Func<ModelRequest, ModelReply>[] script) : IModelClient
{
    private int _answered;

    public List<ModelRequest> Received { get; } = [];

    /// <summary>Waits for cancellation instead of answering, or after the first piece when streaming.</summary>
    public bool Holds { get; init; }

    /// <summary>Thrown after the pieces of a stream, when set.</summary>
    public Exception? FailWith { get; init; }

    public TaskCompletionSource Started { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public TaskCompletionSource Cancelled { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public async Task<ModelReply> AnswerAsync(ModelRequest request, CancellationToken cancellationToken)
    {
        var reply = Next(request);
        Started.TrySetResult();
        if (Holds) await HoldAsync(cancellationToken);
        return reply;
    }

    /// <summary>Streams the next reply: its text a word at a time, then its tool calls.</summary>
    public async IAsyncEnumerable<ModelReply> StreamAsync(ModelRequest request, [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        var reply = Next(request);
        foreach (var word in reply.Text.Split(' ').Select((w, i) => i == 0 ? w : " " + w))
        {
            await Task.Yield();
            yield return new ModelReply(word);
            if (Holds) await HoldAsync(cancellationToken);
        }

        if (FailWith is not null) throw FailWith;
        if (reply.ToolCalls.Count > 0) yield return reply with { Text = "" };
    }

    private ModelReply Next(ModelRequest request)
    {
        lock (Received)
        {
            Received.Add(request);
            return script[Math.Min(_answered++, script.Length - 1)](request);
        }
    }

    private async Task HoldAsync(CancellationToken cancellationToken)
    {
        try
        {
            await Task.Delay(Timeout.Infinite, cancellationToken);
        }
        catch (OperationCanceledException)
        {
            Cancelled.TrySetResult(); // not in a callback of the token: the end of the wait can remove that before it runs
            throw;
        }
    }
}
