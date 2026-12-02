# Overlay the local working copy (mounted at /local) on the image's TsClr checkout, then run "$@".
cd /work/tsclr && cp -r /local/src/TsClr/. src/TsClr/ && cp -r /local/test/. test/
. /local-runtime.sh
exec bash -c "$*"
