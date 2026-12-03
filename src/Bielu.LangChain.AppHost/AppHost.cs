var builder = DistributedApplication.CreateBuilder(args);

builder.AddDotnetProject("apiservice", "../Bielu.LangChain.ApiService/Bielu.LangChain.ApiService.csproj")
    .WithHttpHealthCheck("/health")
    .WithExternalHttpEndpoints();

builder.Build().Run();
