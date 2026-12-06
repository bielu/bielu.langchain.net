using System.Text.Json.Nodes;

namespace Bielu.LangChain;

/// <summary>Turns a model's message into its text.</summary>
public sealed class StringParser : Runnable<Message, string>
{
    internal override Step Describe() => new ParserStep();
}

internal sealed class ParserStep : Step
{
    internal override JsonObject ToJson(StepRegistry registry) => new() { ["kind"] = "stringParser" };
}
