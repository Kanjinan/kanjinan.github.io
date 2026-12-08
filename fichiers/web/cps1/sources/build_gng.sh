#!/bin/bash
# Compilation de MAME (pilote CPS1 seul) en WebAssembly pour les constructeurs du blog.
# A lancer dans MSYS2 UCRT64 (gcc hote pour genie, make MSYS).
set -e
E=/c/Users/nicol/mame-wasm/emsdk
export EMSDK=$E EM_CONFIG=$E/.emscripten EMSDK_NODE=$E/node/24.19.0_64bit/node.exe
export PATH="$E/upstream/emscripten:$E/node/24.19.0_64bit:$E/python/3.13.3_64bit:$E:$PATH"
export OS=Windows_NT
cd /c/Users/nicol/mame-wasm/mame
export EMSCRIPTEN=$E/upstream/emscripten
make SUBTARGET=gng SOURCES=src/mame/capcom/cps1.cpp REGENIE=1 CLANG_VERSION=24.0.0 CC=emcc CXX=em++ AR=emar NOWERROR=1 -j20 "$@"
