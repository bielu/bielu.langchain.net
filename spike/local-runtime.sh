# Sourced from /work/tsclr: copy changed .NET runtime sources from /local and rebuild.
changed=
for project in TsClr.Runtime TsClr.Node; do
  if ! diff -rq -x bin -x obj /local/src/$project src/$project >/dev/null; then
    (cd /local/src/$project && tar --exclude=bin --exclude=obj -cf - .) | tar -xf - -C src/$project
    changed=1
  fi
done
if [ -n "$changed" ]; then
  dotnet build src/TsClr.Extensions.PackageShims/TsClr.Extensions.PackageShims.csproj -c Debug -v q || exit 1
fi
