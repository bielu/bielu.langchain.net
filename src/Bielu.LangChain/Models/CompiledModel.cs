using System.Text.Json.Nodes;

namespace Bielu.LangChain;

/// <summary>
/// A chat model of a provider package, such as <c>Bielu.LangChain.OpenAI</c>: LangChain.js itself calls the service, with the
/// provider's own model class, compiled into a DLL of its own. Give one to a <see cref="ChatModel"/> or an <see cref="Agent"/>.
/// </summary>
/// <remarks>
/// Derive from it only in a provider package. The DLL is loaded into each copy of LangChain the first time a chain uses it.
/// </remarks>
public abstract class CompiledModel
{
    /// <param name="provider">The name the provider's DLL registers its model class under.</param>
    /// <param name="assemblyName">The provider's DLL, without <c>.dll</c>, such as <c>LangChain.OpenAI.Compiled</c>.</param>
    protected CompiledModel(string provider, string assemblyName)
    {
        ArgumentException.ThrowIfNullOrEmpty(provider);
        ArgumentException.ThrowIfNullOrEmpty(assemblyName);
        Provider = provider;
        AssemblyName = assemblyName;
    }

    internal string Provider { get; }

    internal string AssemblyName { get; }

    /// <summary>What the model class is constructed with, as LangChain.js names its options.</summary>
    protected internal abstract JsonObject ToOptions();
}
