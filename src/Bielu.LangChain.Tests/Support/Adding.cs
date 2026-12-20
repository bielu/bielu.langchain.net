using System.Text.Json;

namespace Bielu.LangChain.Tests;

/// <summary>A tool that adds two numbers and remembers which, and a model's call of it.</summary>
internal sealed class Adding
{
    public Adding() => Tool = Tool.Create("add", "Adds two numbers", (arguments, _) =>
    {
        var (a, b) = (arguments.GetProperty("a").GetInt32(), arguments.GetProperty("b").GetInt32());
        Seen.Add((a, b));
        return Task.FromResult((a + b).ToString(System.Globalization.CultureInfo.InvariantCulture));
    });

    public Tool Tool { get; }

    public List<(int A, int B)> Seen { get; } = [];

    public static ModelReply Call(string id, int a, int b) =>
        new("") { ToolCalls = [new ToolCall(id, "add", JsonSerializer.SerializeToElement(new { a, b }))] };
}
