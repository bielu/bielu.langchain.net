using System.Collections.Concurrent;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace Bielu.LangChain.Anthropic.Tests;

/// <summary>
/// Stands in for the Messages API on a local port: no key, no network. A request with tools is answered with a call of
/// <c>add</c> (2 and 3), the result of a tool with a text that has it, anything else with a greeting. The model <c>refused</c> gets 401.
/// </summary>
public sealed class FakeAnthropic : IAsyncDisposable
{
    private WebApplication? _app;
    private int _answered;

    /// <summary>Give it to <see cref="AnthropicModel.BaseUrl"/>.</summary>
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
        _app.MapPost("/v1/messages", AnswerAsync);
        await _app.StartAsync();
        BaseUrl = new Uri(_app.Urls.First());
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
            await context.Response.WriteAsJsonAsync(new { type = "error", error = new { type = "authentication_error", message = "The key is wrong" } });
            return;
        }

        var content = request["messages"]!.AsArray()[^1]!["content"];
        var result = content is JsonArray blocks ? blocks.FirstOrDefault(b => (string?)b!["type"] == "tool_result") : null;
        var text = result is not null ? $"The sum is {ResultText(result["content"])}." : request["tools"] is JsonArray { Count: > 0 } ? null : "Hello from the stand-in.";
        var message = new JsonObject
        {
            ["id"] = $"msg_{Interlocked.Increment(ref _answered)}",
            ["type"] = "message",
            ["role"] = "assistant",
            ["model"] = model,
            ["stop_sequence"] = null,
        };
        var stop = text is null ? "tool_use" : "end_turn";
        var call = new JsonObject { ["type"] = "tool_use", ["id"] = "toolu_1", ["name"] = "add", ["input"] = new JsonObject { ["a"] = 2, ["b"] = 3 } };
        if (request["stream"] is not JsonValue stream || !stream.GetValue<bool>())
        {
            message["content"] = new JsonArray(text is null ? call : new JsonObject { ["type"] = "text", ["text"] = text });
            message["stop_reason"] = stop;
            message["usage"] = new JsonObject { ["input_tokens"] = 7, ["output_tokens"] = 3 };
            context.Response.ContentType = "application/json";
            await context.Response.WriteAsync(message.ToJsonString());
            return;
        }

        var start = message.DeepClone();
        start["content"] = new JsonArray();
        start["stop_reason"] = null;
        start["usage"] = new JsonObject { ["input_tokens"] = 7, ["output_tokens"] = 1 };
        var events = new List<JsonObject>
        {
            new() { ["type"] = "message_start", ["message"] = start },
            new()
            {
                ["type"] = "content_block_start", ["index"] = 0,
                ["content_block"] = text is null ? new JsonObject { ["type"] = "tool_use", ["id"] = "toolu_1", ["name"] = "add", ["input"] = new JsonObject() } : new JsonObject { ["type"] = "text", ["text"] = "" },
            },
            new() { ["type"] = "ping" },
        };
        var pieces = text is null ? ["{\"a\":", "2,\"b\"", ":3}"] : text.Split(' ').Select((word, i) => i == 0 ? word : " " + word);
        foreach (var piece in pieces)
        {
            var delta = text is null ? new JsonObject { ["type"] = "input_json_delta", ["partial_json"] = piece } : new JsonObject { ["type"] = "text_delta", ["text"] = piece };
            events.Add(new JsonObject { ["type"] = "content_block_delta", ["index"] = 0, ["delta"] = delta });
        }

        events.Add(new JsonObject { ["type"] = "content_block_stop", ["index"] = 0 });
        events.Add(new JsonObject { ["type"] = "message_delta", ["delta"] = new JsonObject { ["stop_reason"] = stop, ["stop_sequence"] = null }, ["usage"] = new JsonObject { ["output_tokens"] = 3 } });
        events.Add(new JsonObject { ["type"] = "message_stop" });
        context.Response.ContentType = "text/event-stream";
        foreach (var item in events)
        {
            await context.Response.WriteAsync($"event: {item["type"]}\ndata: {item.ToJsonString()}\n\n", Encoding.UTF8);
            await context.Response.Body.FlushAsync();
            await Task.Delay(2);
        }
    }

    private static string? ResultText(JsonNode? content) => content is JsonArray parts ? (string?)parts[0]!["text"] : (string?)content;
}
