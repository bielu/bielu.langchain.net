using System.Net.Http.Json;
using System.Runtime.CompilerServices;
using System.Text.Json;

namespace Bielu.LangChain.Web.Chat;

/// <summary>One turn sent to the API. The role is "user" or "assistant".</summary>
public sealed record ChatTurn(string Role, string Content);

/// <summary>A tool call the model asked for.</summary>
public sealed record StreamedToolCall(string Id, string Name, JsonElement Args);

/// <summary>A message of the agent as the API streams it: <c>ai</c> pieces of the answer or its tool calls, and <c>tool</c> results.</summary>
public sealed record StreamedMessage(string Type, string Content, IReadOnlyList<StreamedToolCall>? ToolCalls = null);

/// <summary>Calls the chat endpoint of the API service.</summary>
public sealed class ChatApi(HttpClient http)
{
    public async IAsyncEnumerable<StreamedMessage> StreamAsync(IReadOnlyList<ChatTurn> conversation,
        [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        using var response = await http.PostAsJsonAsync("/chat", new { messages = conversation }, cancellationToken).ConfigureAwait(false);
        response.EnsureSuccessStatusCode();
        var stream = await response.Content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false);
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        await foreach (var message in JsonSerializer.DeserializeAsyncEnumerable<StreamedMessage>(stream, options, cancellationToken).ConfigureAwait(false))
        {
            if (message is not null) yield return message;
        }
    }
}
