# Sourced from /work/tsclr: copy changed .NET runtime sources from /local and rebuild.
if ! diff -rq -x bin -x obj /local/src/TsClr.Runtime src/TsClr.Runtime >/dev/null; then
  (cd /local/src/TsClr.Runtime && tar --exclude=bin --exclude=obj -cf - .) | tar -xf - -C src/TsClr.Runtime
  dotnet build src/TsClr.Extensions.PackageShims/TsClr.Extensions.PackageShims.csproj -c Debug -v q || exit 1
fi
