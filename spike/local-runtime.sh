# Sourced from /work/tsclr: copy changed .NET runtime sources from /local and rebuild.
changed=
for project in TsClr.Runtime TsClr.Node; do
  if ! diff -rq -x bin -x obj /local/src/$project src/$project >/dev/null; then
    (cd /local/src/$project && tar --exclude=bin --exclude=obj -cf - .) | tar -xf - -C src/$project
    changed=1
  fi
done
# Also when nothing changed but the image has no Debug build yet: the test workers would each start one, and they collide
if [ -n "$changed" ] || [ ! -f src/TsClr.Extensions.PackageShims/bin/Debug/net10.0/TsClr.Extensions.PackageShims.dll ]; then
  dotnet build src/TsClr.Extensions.PackageShims/TsClr.Extensions.PackageShims.csproj -c Debug -v q || exit 1
fi
