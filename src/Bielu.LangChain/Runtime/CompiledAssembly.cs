using System.Runtime.InteropServices;

namespace Bielu.LangChain;

/// <summary>
/// Finds the compiled assemblies (LangChain and the JavaScript runtime it needs): the ones with native code for
/// this platform if there are any, which start much faster, and otherwise the ordinary ones, which run everywhere.
/// </summary>
internal static class CompiledAssembly
{
    public const string LangChain = "LangChain.Core.Compiled.dll";
    public const string Runtime = "TsClr.Runtime.dll";

    public static string PathOf(string fileName) => Find(AppContext.BaseDirectory, Platform, fileName);

    /// <summary>The DLL of a provider package, such as LangChain.OpenAI.Compiled: compiled against <see cref="LangChain"/>.</summary>
    public static bool IsProvider(string? assemblyName) =>
        assemblyName is not null && assemblyName.StartsWith("LangChain.", StringComparison.Ordinal) &&
        assemblyName.EndsWith(".Compiled", StringComparison.Ordinal) && assemblyName != "LangChain.Core.Compiled";

    /// <summary>The platform as .NET names it (win-x64), or null where no native code is built for it</summary>
    public static string? Platform
    {
        get
        {
            // Native code for glibc is not used on musl (Alpine)
            var system = OperatingSystem.IsWindows() ? "win"
                : OperatingSystem.IsLinux() && !RuntimeInformation.RuntimeIdentifier.Contains("musl", StringComparison.Ordinal) ? "linux"
                : null;
            return system == null ? null : $"{system}-{RuntimeInformation.ProcessArchitecture.ToString().ToLowerInvariant()}";
        }
    }

    public static string Find(string directory, string? platform, string fileName)
    {
        if (platform != null)
        {
            var precompiled = Path.Combine(directory, "runtimes", platform, fileName);
            if (File.Exists(precompiled)) return precompiled;
        }

        // The ordinary runtime is kept out of the program's own folder, so that a debugger or a scan cannot pick it up by accident
        var ordinary = Path.Combine(directory, "runtimes", "any", fileName);
        return File.Exists(ordinary) ? ordinary : Path.Combine(directory, fileName);
    }
}
