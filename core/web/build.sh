#!/bin/sh
# Builds core.wasm. Needs clang and lld with WebAssembly support.
cd "$(dirname "$0")" && clang --target=wasm32 -Oz -std=gnu11 -mbulk-memory -mmutable-globals -fno-builtin-memcpy -fno-builtin-memset -fno-builtin-memmove -fvisibility=hidden -isystem libc -nostdlib \
  -Wl,--no-entry,--export-dynamic,--export=__stack_pointer,--allow-undefined,--strip-all,-z,stack-size=262144 -o "${1:-core.wasm}" web.c
