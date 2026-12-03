#!/bin/sh
# Pinned Uniswap v4 sources. v4-core and permit2 come in as its submodules.
set -e
[ -d lib/v4-periphery/src ] && exit 0
mkdir -p lib
git clone https://github.com/Uniswap/v4-periphery lib/v4-periphery
cd lib/v4-periphery && git checkout c6e4754dab11bd38c6f08ac51c3c868569e93d64 && git submodule update --init --recursive
