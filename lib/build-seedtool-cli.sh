#!/bin/bash

# Builds seedtool (lib/seedtool-cli) as a WebAssembly program for WASI, and
# copies the result to docs/seedtool.wasm.
#
# Requirements:
# - Rust with the wasm32-wasip1 target (see mise.toml)
# - A C compiler that can target WebAssembly, and a WASI sysroot. On Debian:
#   apt install clang lld wasi-libc libclang-rt-dev-wasm32

set -eu
set -o pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.."; pwd)"
SEEDTOOL_ROOT="${ROOT}/lib/seedtool-cli"
TARGET=wasm32-wasip1

export CARGO_TARGET_DIR="${ROOT}/target"

# seedtool-cli doesn't come with a Cargo.lock. We keep our own, so that builds
# always use the same versions of all dependencies.
cp "${ROOT}/lib/seedtool-cli.Cargo.lock" "${SEEDTOOL_ROOT}/Cargo.lock"
trap 'rm -f "${SEEDTOOL_ROOT}/Cargo.lock"' EXIT

cd "${SEEDTOOL_ROOT}"

# Some dependencies (secp256k1, pqcrypto) contain C code.
export CC_wasm32_wasip1="${CC_wasm32_wasip1:-clang}"
# pqcrypto passes this to the C compiler as --sysroot. The default is where
# Debian's wasi-libc package lives (/usr/include/wasm32-wasi etc.).
export WASI_SDK_DIR="${WASI_SDK_DIR:-/usr}"
# secp256k1-sys compiles with its own minimal string.h that lacks memmove.
export CFLAGS_wasm32_wasip1="${CFLAGS_wasm32_wasip1:-} -Dmemmove=__builtin_memmove"

echo "== Running seedtool's tests (native) =="
cargo test --locked

echo "== Building seedtool for ${TARGET} =="
cargo build --locked --release --target "${TARGET}"

cp "${CARGO_TARGET_DIR}/${TARGET}/release/seedtool.wasm" "${ROOT}/docs/seedtool.wasm"
echo "*** Seedtool built: docs/seedtool.wasm"
