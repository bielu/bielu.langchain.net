namespace Bielu.LangChain;

/// <summary>
/// Gives the assemblies of each context a path of their own. .NET uses the native code in a file only for the first copy it loads from
/// a path; for the others it compiles every method again, which makes LangChain start in 600 ms instead of 130 ms.
/// </summary>
/// <param name="folder">Where the links or copies are, or null to use the files themselves.</param>
internal sealed class AssemblyCopies(string? folder) : IDisposable
{
    private const string Prefix = "Bielu.LangChain-";
    private static int _contexts;

    /// <summary>The first context of the process uses the files themselves.</summary>
    public static AssemblyCopies ForNewContext()
    {
        if (Interlocked.Increment(ref _contexts) == 1) return new AssemblyCopies(null);
        try
        {
            return new AssemblyCopies(Directory.CreateTempSubdirectory(Prefix).FullName);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return new AssemblyCopies(null); // slower, but it works
        }
    }

    public string PathOf(string file)
    {
        if (folder is null) return file;
        var own = Path.Combine(folder, Path.GetFileName(file));
        try
        {
            Directory.CreateDirectory(folder); // a provider's DLL comes after the folder was removed
            File.CreateSymbolicLink(own, file);
            return own;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // Windows allows links to administrators and in developer mode only
        }

        try
        {
            File.Copy(file, own);
            return own;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return file;
        }
    }

    /// <summary>Call when everything is loaded. Windows does not remove a file in use, so there the next process does, an hour later or more.</summary>
    public void Dispose()
    {
        if (folder is null) return;
        TryDelete(folder);
        foreach (var old in Directory.EnumerateDirectories(Path.GetDirectoryName(folder)!, Prefix + "*"))
        {
            if (Directory.GetCreationTimeUtc(old) < DateTime.UtcNow.AddHours(-1)) TryDelete(old);
        }
    }

    private static void TryDelete(string directory)
    {
        try
        {
            Directory.Delete(directory, recursive: true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // In use
        }
    }
}
