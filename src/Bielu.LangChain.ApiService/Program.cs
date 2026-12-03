using Bielu.LangChain;

var builder = WebApplication.CreateBuilder(args);
builder.AddServiceDefaults();
builder.Services.AddSingleton<LangChainRuntime>();

var app = builder.Build();
app.MapDefaultEndpoints();

app.MapGet("/messages/human", (string? content, LangChainRuntime langChain) =>
    langChain.CreateHumanMessageAsync(content ?? "hello from .NET"));

app.Run();
