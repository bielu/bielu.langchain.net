using System.Runtime.InteropServices;

namespace Bielu.LangChain;

/// <summary>
/// Finds the compiled LangChain assembly: the one with native code for this platform if there is one,
/// which starts much faster, and otherwise the ordinary one, which runs everywhere.
/// </summary>
internal static class CompiledAssembly
{
    private const string FileName = "LangChain.Core.Compiled.dll";

    public static string Path => Find(AppContext.BaseDirectory, Platform);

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

    public static string Find(string directory, string? platform)
    {
        if (platform != null)
        {
            var precompiled = System.IO.Path.Combine(directory, "runtimes", platform, FileName);
            if (File.Exists(precompiled)) return precompiled;
        }

        return System.IO.Path.Combine(directory, FileName);
    }
}
