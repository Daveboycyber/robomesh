#!/bin/sh
# Builds the room for the browser and Node.js into comms/pkg, which is kept in git because Vercel
# has no Rust. Needs Rust (rust-toolchain.toml picks the version) and:
#   cargo install wasm-bindgen-cli --version 0.2.131 --locked
set -e
cd "$(dirname "$0")"
PATH="$HOME/.cache/robomesh-tools/bin:$PATH"
# No paths from this computer in the published file.
export RUSTFLAGS="--remap-path-prefix=$HOME=/build ${RUSTFLAGS:-}"
cargo build --quiet --locked --release --target wasm32-unknown-unknown -p robomesh-room-wasm
wasm-bindgen --target web --out-dir pkg --out-name room target/wasm32-unknown-unknown/release/robomesh_room_wasm.wasm
ls -l pkg/room_bg.wasm
