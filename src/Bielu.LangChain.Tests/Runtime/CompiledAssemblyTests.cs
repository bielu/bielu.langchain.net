using Shouldly;

namespace Bielu.LangChain.Tests.Runtime;

public sealed class CompiledAssemblyTests : IDisposable
{
    private const string FileName = CompiledAssembly.LangChain;
    private readonly string _directory = Directory.CreateTempSubdirectory("compiled-assembly").FullName;

    public CompiledAssemblyTests()
    {
        Directory.CreateDirectory(Path.Combine(_directory, "runtimes", "win-x64"));
        File.WriteAllText(Path.Combine(_directory, "runtimes", "win-x64", FileName), "");
    }

    [Fact]
    public void Uses_the_assembly_of_the_platform() =>
        CompiledAssembly.Find(_directory, "win-x64", FileName).ShouldBe(Path.Combine(_directory, "runtimes", "win-x64", FileName));

    [Theory]
    [InlineData("linux-arm64")]
    [InlineData(null)]
    public void Falls_back_to_the_ordinary_assembly(string? platform) =>
        CompiledAssembly.Find(_directory, platform, FileName).ShouldBe(Path.Combine(_directory, FileName));

    [Fact]
    public void Prefers_the_ordinary_assembly_in_its_own_folder()
    {
        var ordinary = Path.Combine(_directory, "runtimes", "any", FileName);
        Directory.CreateDirectory(Path.GetDirectoryName(ordinary)!);
        File.WriteAllText(ordinary, "");
        CompiledAssembly.Find(_directory, "linux-arm64", FileName).ShouldBe(ordinary);
    }

    public void Dispose() => Directory.Delete(_directory, recursive: true);
}
