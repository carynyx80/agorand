import { encodeAbiParameters, encodeFunctionData, type Address, type Hex, zeroAddress } from "viem";
import { universalRouterAbi } from "./abi";

export const poolKeyOf = (token: Address, hook: Address) => ({ currency0: zeroAddress, currency1: token, fee: 0x800000, tickSpacing: 60, hooks: hook }) as const;
const keyType = { type: "tuple", components: [{ name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" }, { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] } as const;

/** Universal Router 2.1.2 exact-in single swap: V4_SWAP [SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL]. Verified on an Elysium fork. */
export function encodeSwap(a: { token: Address; hook: Address; isBuy: boolean; amountIn: bigint; minOut: bigint; deadline: bigint }): { data: Hex; value: bigint } {
  const key = poolKeyOf(a.token, a.hook);
  const swap = encodeAbiParameters(
    [{ type: "tuple", components: [{ ...keyType, name: "poolKey" }, { name: "zeroForOne", type: "bool" }, { name: "amountIn", type: "uint128" }, { name: "amountOutMinimum", type: "uint128" }, { name: "minHopPriceX36", type: "uint256" }, { name: "hookData", type: "bytes" }] }],
    [{ poolKey: key, zeroForOne: a.isBuy, amountIn: a.amountIn, amountOutMinimum: a.minOut, minHopPriceX36: 0n, hookData: "0x" }],
  );
  const pair = [{ type: "address" }, { type: "uint256" }] as const;
  const settle = encodeAbiParameters(pair, [a.isBuy ? key.currency0 : key.currency1, a.amountIn]);
  const take = encodeAbiParameters(pair, [a.isBuy ? key.currency1 : key.currency0, a.minOut]);
  const input = encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], ["0x060c0f", [swap, settle, take]]);
  return { data: encodeFunctionData({ abi: universalRouterAbi, functionName: "execute", args: ["0x10", [input], a.deadline] }), value: a.isBuy ? a.amountIn : 0n };
}
