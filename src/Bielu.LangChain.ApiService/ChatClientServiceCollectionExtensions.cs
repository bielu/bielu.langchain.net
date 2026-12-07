using Microsoft.Extensions.AI;
using OllamaSharp;

namespace Bielu.LangChain.ApiService;

internal static class ChatClientServiceCollectionExtensions
{
    /// <summary>
    /// Registers the chat client: Ollama when the "chat" connection string is set (the AppHost sets it),
    /// the echo client otherwise. The connection string reads Endpoint=http://host:port;Model=name.
    /// </summary>
    public static IServiceCollection AddChatClient(this IServiceCollection services, IConfiguration configuration)
    {
        var parts = (configuration.GetConnectionString("chat") ?? string.Empty)
            .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(part => part.Split('=', 2))
            .Where(pair => pair.Length == 2)
            .ToDictionary(pair => pair[0], pair => pair[1], StringComparer.OrdinalIgnoreCase);

        if (parts.TryGetValue("Endpoint", out var endpoint) && Uri.TryCreate(endpoint, UriKind.Absolute, out var uri))
        {
            parts.TryGetValue("Model", out var model);
            services.AddSingleton<IChatClient>(_ => new OllamaApiClient(uri, model ?? "qwen2.5:1.5b"));
        }
        else
        {
            services.AddSingleton<IChatClient, EchoChatClient>();
        }

        return services;
    }
}
