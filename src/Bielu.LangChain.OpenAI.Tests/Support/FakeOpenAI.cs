using System.Collections.Concurrent;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace Bielu.LangChain.OpenAI.Tests;

/// <summary>
/// Stands in for the Chat Completions API on a local port: no key, no network. A request with tools is answered with a call of
/// <c>add</c> (2 and 3), the result of a tool with a text that has it, anything else with a greeting. The model <c>refused</c> gets 401.
/// </summary>
public sealed class FakeOpenAI : IAsyncDisposable
{
    private WebApplication? _app;
    private int _answered;

    /// <summary>Give it to <see cref="OpenAIModel.BaseUrl"/>.</summary>
    public Uri BaseUrl { get; private set; } = null!;

    /// <summary>The bodies of the requests, in the order they came.</summary>
    public ConcurrentQueue<JsonObject> Received { get; } = new();

    /// <summary>The requests for <paramref name="model"/>: each test uses a model name of its own.</summary>
    public IReadOnlyList<JsonObject> For(string model) => Received.Where(r => (string?)r["model"] == model).ToList();

    public async Task StartAsync()
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Logging.ClearProviders();
        _app = builder.Build();
        _app.MapPost("/v1/chat/completions", AnswerAsync);
        await _app.StartAsync();
        BaseUrl = new Uri(_app.Urls.First() + "/v1");
    }

    public async ValueTask DisposeAsync()
    {
        if (_app is not null) await _app.DisposeAsync();
    }

    private async Task AnswerAsync(HttpContext context)
    {
        var request = (await JsonNode.ParseAsync(context.Request.Body))!.AsObject();
        Received.Enqueue(request);
        var model = (string)request["model"]!;
        if (model == "refused")
        {
            context.Response.StatusCode = 401;
            await context.Response.WriteAsJsonAsync(new { error = new { type = "invalid_request_error", code = "invalid_api_key", message = "The key is wrong" } });
            return;
        }

        var last = request["messages"]!.AsArray()[^1]!;
        var text = (string?)last["role"] == "tool" ? $"The sum is {last["content"]}." : request["tools"] is JsonArray { Count: > 0 } ? null : "Hello from the stand-in.";
        var id = $"chatcmpl-{Interlocked.Increment(ref _answered)}";
        var usage = new JsonObject { ["prompt_tokens"] = 7, ["completion_tokens"] = 3, ["total_tokens"] = 10 };
        if (request["stream"] is not JsonValue stream || !stream.GetValue<bool>())
        {
            var message = new JsonObject { ["role"] = "assistant", ["content"] = text };
            if (text is null) message["tool_calls"] = new JsonArray(Call(null, "{\"a\":2,\"b\":3}"));
            context.Response.ContentType = "application/json";
            await context.Response.WriteAsync(new JsonObject
            {
                ["id"] = id,
                ["object"] = "chat.completion",
                ["created"] = 1,
                ["model"] = model,
                ["usage"] = usage,
                ["choices"] = new JsonArray(new JsonObject { ["index"] = 0, ["message"] = message, ["finish_reason"] = text is null ? "tool_calls" : "stop" }),
            }.ToJsonString());
            return;
        }

        JsonObject Chunk(JsonObject delta, string? finish = null) => new()
        {
            ["id"] = id,
            ["object"] = "chat.completion.chunk",
            ["created"] = 1,
            ["model"] = model,
            ["choices"] = new JsonArray(new JsonObject { ["index"] = 0, ["delta"] = delta, ["finish_reason"] = finish }),
        };
        var chunks = new List<JsonObject> { Chunk(new JsonObject { ["role"] = "assistant", ["content"] = "" }) };
        if (text is null)
        {
            chunks.Add(Chunk(new JsonObject { ["tool_calls"] = new JsonArray(Call(0, "")) }));
            foreach (var piece in new[] { "{\"a\":", "2,\"b\"", ":3}" })
                chunks.Add(Chunk(new JsonObject { ["tool_calls"] = new JsonArray(new JsonObject { ["index"] = 0, ["function"] = new JsonObject { ["arguments"] = piece } }) }));
        }
        else
        {
            foreach (var word in text.Split(' ')) chunks.Add(Chunk(new JsonObject { ["content"] = chunks.Count > 1 ? " " + word : word }));
        }

        chunks.Add(Chunk([], text is null ? "tool_calls" : "stop"));
        chunks.Add(new JsonObject { ["id"] = id, ["object"] = "chat.completion.chunk", ["created"] = 1, ["model"] = model, ["choices"] = new JsonArray(), ["usage"] = usage });
        context.Response.ContentType = "text/event-stream";
        foreach (var chunk in chunks)
        {
            await context.Response.WriteAsync($"data: {chunk.ToJsonString()}\n\n", Encoding.UTF8);
            await context.Response.Body.FlushAsync();
            await Task.Delay(2);
        }

        await context.Response.WriteAsync("data: [DONE]\n\n");
    }

    private static JsonObject Call(int? index, string arguments)
    {
        var call = new JsonObject { ["id"] = "call_1", ["type"] = "function", ["function"] = new JsonObject { ["name"] = "add", ["arguments"] = arguments } };
        if (index is { } at) call["index"] = at;
        return call;
    }
}
