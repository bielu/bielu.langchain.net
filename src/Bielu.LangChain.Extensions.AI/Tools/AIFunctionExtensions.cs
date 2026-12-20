using Microsoft.Extensions.AI;

namespace Bielu.LangChain.Extensions.AI;

/// <summary>Uses an <see cref="AIFunction"/> as a tool of LangChain.</summary>
public static class AIFunctionExtensions
{
    /// <summary>The function as a tool. It binds and checks its arguments itself.</summary>
    public static Tool AsTool(this AIFunction function)
    {
        ArgumentNullException.ThrowIfNull(function);
        return new ToolAIFunctionWrapper(function);
    }

    /// <summary>The functions as tools, for a <see cref="ToolRunner"/> and the like.</summary>
    public static IReadOnlyList<Tool> AsTools(this IEnumerable<AIFunction> functions)
    {
        ArgumentNullException.ThrowIfNull(functions);
        return functions.Select(AsTool).ToList();
    }
}
