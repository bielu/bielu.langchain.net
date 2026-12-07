var builder = DistributedApplication.CreateBuilder(args);

// A small open source model in a container; the model is pulled the first time and kept in a volume
var ollama = builder.AddOllama("ollama").WithDataVolume();
var chat = ollama.AddModel("chat", "qwen2.5:1.5b");

builder.AddDotnetProject("apiservice", "../Bielu.LangChain.ApiService/Bielu.LangChain.ApiService.csproj")
    .WithReference(chat)
    .WaitFor(chat)
    .WithHttpHealthCheck("/health")
    .WithExternalHttpEndpoints();

builder.Build().Run();
