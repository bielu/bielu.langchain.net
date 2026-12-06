using Bielu.LangChain;
using Bielu.LangChain.ApiService;
using Microsoft.Extensions.AI;

var builder = WebApplication.CreateBuilder(args);
builder.AddServiceDefaults();
builder.Services.AddSingleton<LangChainRuntime>();
builder.Services.AddSingleton<IChatClient, EchoChatClient>();

var app = builder.Build();
app.MapDefaultEndpoints();

app.MapGet("/messages/human", (string? content, LangChainRuntime langChain) =>
    langChain.CreateHumanMessageAsync(content ?? "hello from .NET"));

// prompt -> chat model -> string parser, the model answered by whichever IChatClient is registered
static Runnable<IReadOnlyDictionary<string, object?>, string> TopicChain(IChatClient client) =>
    Prompt.FromTemplate("Tell me about {topic}.")
        .Pipe(new ChatModel(client))
        .Pipe(new StringParser());

static IReadOnlyDictionary<string, object?> Topic(string? topic) =>
    new Dictionary<string, object?> { ["topic"] = topic ?? ".NET" };

app.MapGet("/chains/topic", async (string? topic, LangChainRuntime langChain, IChatClient client, CancellationToken cancellationToken) =>
    new { answer = await langChain.InvokeAsync(TopicChain(client), Topic(topic), cancellationToken).ConfigureAwait(false) });

app.MapGet("/chains/topic/stream", (string? topic, LangChainRuntime langChain, IChatClient client, CancellationToken cancellationToken) =>
    langChain.StreamAsync(TopicChain(client), Topic(topic), cancellationToken));

app.Run();
