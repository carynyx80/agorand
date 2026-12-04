#!/usr/bin/env bash
# Deploys the AGORAND contracts to Elysium mainnet. Run it yourself, from packages/contracts:
#   bash deploy-mainnet.sh
# The deployer key is typed at a hidden prompt, passed only to forge, and never written to disk or shell history.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.foundry/bin:$HOME/.local/bin:$PATH"
command -v forge >/dev/null || { echo "Foundry not found. Install it: https://getfoundry.sh"; exit 1; }
RPC=https://rpc.elysium.kinetiq.xyz
export V4_POOL_MANAGER=0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1
export V4_POSITION_MANAGER=0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518
export COMPANY_WALLET_ADDRESS="${COMPANY_WALLET_ADDRESS:-0x26dD8A03e2D934Bce42f61950a54afF4566A0Ef7}"

[ "$(cast chain-id --rpc-url "$RPC")" = "99901" ] || { echo "RPC is not Elysium (99901). Stopping."; exit 1; }
[ -d lib/v4-periphery ] || sh install-deps.sh

read -rsp "Deployer private key (hidden): " DEPLOYER_PRIVATE_KEY; echo
DEPLOYER=$(cast wallet address --private-key "$DEPLOYER_PRIVATE_KEY")
echo "Deployer:        $DEPLOYER"
echo "Balance:         $(cast balance "$DEPLOYER" --ether --rpc-url "$RPC") HYPE (needs about 0.01)"
echo "Company wallet:  $COMPANY_WALLET_ADDRESS"
echo "Hook owner:      $DEPLOYER (move it to a multisig later with transferOwnership)"

echo; echo "Simulating..."
DEPLOYER_PRIVATE_KEY="$DEPLOYER_PRIVATE_KEY" forge script script/Deploy.s.sol --rpc-url "$RPC" --no-dynamic-test-linking

read -rp "Broadcast to MAINNET now? This spends real HYPE. Type yes: " ok
[ "$ok" = "yes" ] || { echo "Not broadcast."; exit 0; }
DEPLOYER_PRIVATE_KEY="$DEPLOYER_PRIVATE_KEY" forge script script/Deploy.s.sol --rpc-url "$RPC" --no-dynamic-test-linking --broadcast --slow
unset DEPLOYER_PRIVATE_KEY

echo; echo "Done. Send these three addresses and the deploy transaction hash back to Claude (they are public):"
grep -o '"contractName": *"Agorand[A-Za-z]*"\|"contractAddress": *"0x[0-9a-fA-F]*"' broadcast/Deploy.s.sol/99901/run-latest.json | paste - - || true
grep -o '"transactionHash": *"0x[0-9a-fA-F]*"' broadcast/Deploy.s.sol/99901/run-latest.json | tail -1 || true
