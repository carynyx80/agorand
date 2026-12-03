import { parseAbi } from "viem";
export const factoryAbi = parseAbi([
  "function launch(bytes32 launchId, string name, string symbol, uint32 privateSeconds, uint256 maxLaunchFee) payable returns (address token, uint256 positionId)",
  "function launchFee() view returns (uint256)",
  "function hook() view returns (address)",
  "function locker() view returns (address)",
  "event Launched(bytes32 indexed launchId, address indexed token, address indexed creator, bytes32 poolId, uint256 positionId, uint256 hypeLiquidity, uint256 launchFee, uint40 openAt)",
  "error BadValue()",
  "error Unauthorized()",
]);
export const hookAbi = parseAbi([
  "struct Curve { uint24[10] steps; uint32 stepSeconds; uint24 baseFee; uint32 volWindow; uint24 volPipsPerTick; uint24 volMaxFee; uint16 driftShareBps; uint24 driftMaxFee; uint32 refMaxAge; }",
  "function curveOf(bytes32 id) view returns (Curve)",
  "function operator() view returns (address)",
  "function feeRecipient() view returns (address)",
  "function factory() view returns (address)",
  "function currentFee(bytes32 id, bool isBuy) view returns (uint24 hookFee, uint24 lpFee, uint24 launchFee)",
  "function setReference(bytes32[] ids, int24[] ticks)",
  "event AgorandSwap(bytes32 indexed poolId, address indexed trader, bool isBuy, uint256 hypeGross, uint256 tokenAmount, uint256 hookFee, uint256 sniperTax, uint24 hookFeePips, uint24 lpFeePips, uint160 sqrtPriceX96, int24 tick)",
  "event ReferenceSet(bytes32 indexed poolId, int24 refTick)",
]);
export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);
export const permit2Abi = parseAbi([
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);
export const posmAbi = parseAbi(["function poolManager() view returns (address)", "function ownerOf(uint256) view returns (address)", "function getPositionLiquidity(uint256) view returns (uint128)"]);
export const stateViewAbi = parseAbi([
  "function poolManager() view returns (address)",
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128)",
]);
export const poolManagerAbi = parseAbi(["function owner() view returns (address)"]);
export const quoterAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct QuoteParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }",
  "function quoteExactInputSingle(QuoteParams params) returns (uint256 amountOut, uint256 gasEstimate)",
]);
export const universalRouterAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);
