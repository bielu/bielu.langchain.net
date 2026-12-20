using System.Text.Json;

namespace Bielu.LangChain;

/// <summary>Something a model may ask for, run in C#.</summary>
public abstract class Tool
{
    /// <summary>The name the model calls it by.</summary>
    public abstract string Name { get; }

    /// <summary>Tells the model what it does.</summary>
    public abstract string Description { get; }

    /// <summary>A JSON Schema of the arguments, for the model. Null when there is none.</summary>
    public virtual JsonElement? ArgumentsSchema => null;

    /// <summary>Runs the tool.</summary>
    /// <param name="arguments">A JSON object with the arguments, as the model gave them.</param>
    /// <param name="cancellationToken">Cancelled when the chain is stopped.</param>
    /// <returns>What the model is told.</returns>
    public abstract Task<string> InvokeAsync(JsonElement arguments, CancellationToken cancellationToken);

    /// <summary>Makes a tool of a function.</summary>
    public static Tool Create(string name, string description, Func<JsonElement, CancellationToken, Task<string>> invoke,
        JsonElement? argumentsSchema = null)
    {
        ArgumentException.ThrowIfNullOrEmpty(name);
        ArgumentNullException.ThrowIfNull(description);
        ArgumentNullException.ThrowIfNull(invoke);
        return new FunctionTool(name, description, invoke, argumentsSchema);
    }

    private sealed class FunctionTool(string name, string description, Func<JsonElement, CancellationToken, Task<string>> invoke,
        JsonElement? argumentsSchema) : Tool
    {
        public override string Name => name;

        public override string Description => description;

        public override JsonElement? ArgumentsSchema => argumentsSchema;

        public override Task<string> InvokeAsync(JsonElement arguments, CancellationToken cancellationToken) =>
            invoke(arguments, cancellationToken);
    }
}
