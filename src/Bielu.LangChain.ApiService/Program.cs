using Bielu.LangChain;
using Bielu.LangChain.ApiService;
using Bielu.LangChain.Extensions.AI;
using Microsoft.Extensions.AI;

var builder = WebApplication.CreateBuilder(args);
builder.AddServiceDefaults();
// Each thread is a copy of LangChain with its own core, for servers with many users at once
builder.Services.AddSingleton(_ => new LangChainRuntime(builder.Configuration.GetValue("LangChain:Threads", 1)));
builder.Services.AddChatClient(builder.Configuration);

var app = builder.Build();
app.MapDefaultEndpoints();

app.MapGet("/messages/human", (string? content, LangChainRuntime langChain) =>
    langChain.CreateHumanMessageAsync(content ?? "hello from .NET"));

// prompt -> chat model -> string parser, the model answered by whichever IChatClient is registered
static Runnable<IReadOnlyDictionary<string, object?>, string> TopicChain(IChatClient client) =>
    Prompt.FromTemplate("Tell me about {topic}.")
        .Pipe(client.AsChatModel())
        .Pipe(new StringParser());

static IReadOnlyDictionary<string, object?> Topic(string? topic) =>
    new Dictionary<string, object?> { ["topic"] = topic ?? ".NET" };

app.MapGet("/chains/topic", async (string? topic, LangChainRuntime langChain, IChatClient client, CancellationToken cancellationToken) =>
    new { answer = await langChain.InvokeAsync(TopicChain(client), Topic(topic), cancellationToken).ConfigureAwait(false) });

app.MapGet("/chains/topic/stream", (string? topic, LangChainRuntime langChain, IChatClient client, CancellationToken cancellationToken) =>
    langChain.StreamAsync(TopicChain(client), Topic(topic), cancellationToken));

// The agent answers a conversation, and the messages it makes are streamed as they come: pieces of the
// answer, the tool calls, and each tool's result
app.MapPost("/chat", (ChatRequest request, LangChainRuntime langChain, IChatClient client, CancellationToken cancellationToken) =>
    request.IsAnswerable
        ? Results.Ok(langChain.StreamAgentAsync(client.AsAgent(ChatTools.All), request.ToPrompt(), cancellationToken))
        : Results.BadRequest("The last message must be a question from the user."));

app.Run();
