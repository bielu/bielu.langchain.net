#!/bin/sh
# Runs spike/behave/chain.mjs with Node and compiled into the linked assembly, and
# compares the outputs. TSCLR=<TsClr checkout> tries that working copy of the compiler.
cd "$(dirname "$0")/../.."
APP=spike/behave/chain.mjs sh spike/load/run.sh
