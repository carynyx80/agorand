"use client";
import type { Status, WalletDto } from "@agorand/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { BaseError, type Hex, UserRejectedRequestError } from "viem";
import { useAccount, useConfig } from "wagmi";
import { getBalance, sendTransaction, switchChain, waitForTransactionReceipt } from "wagmi/actions";
import { api, ApiError } from "./api";
import { elysium } from "./wagmi";

export function explain(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof BaseError) return e.walk((x) => x instanceof UserRejectedRequestError) ? "You cancelled the request in your wallet." : /insufficient funds/i.test(e.message) ? "Not enough HYPE for this transaction and its gas." : e.shortMessage;
  if (e instanceof Error) return /reject|denied|cancel/i.test(e.message) ? "You cancelled the request in your wallet." : e.message.slice(0, 200);
  return "Something went wrong.";
}
export function useTask() {
  const qc = useQueryClient();
  const [state, set] = useState<{ busy: boolean; note: string | null; error: string | null; ok: string | null }>({ busy: false, note: null, error: null, ok: null });
  const run = useCallback(async (f: (note: (s: string) => void) => Promise<string | void>) => {
    set({ busy: true, note: null, error: null, ok: null });
    try { const ok = await f((note) => set((s) => ({ ...s, note }))); set({ busy: false, note: null, error: null, ok: ok ?? null }); await qc.invalidateQueries(); return true; }
    catch (e) { set({ busy: false, note: null, error: explain(e), ok: null }); return false; }
  }, [qc]);
  return { ...state, run };
}
const PENDING = "agorand-deposit";
const readPending = () => { try { return localStorage.getItem(PENDING); } catch { return null; } };
const setPending = (v: string | null) => { try { if (v) localStorage.setItem(PENDING, v); else localStorage.removeItem(PENDING); } catch { /* storage blocked */ } };
async function creditDeposit(txHash: string) {
  for (let i = 0; i < 90; i++) {
    try { await api("/deposits", { txHash }); setPending(null); return; }
    catch (e) { if (!(e instanceof ApiError) || (e.status !== 425 && e.status !== 0 && e.status < 500)) { if (e instanceof ApiError && e.status !== 401 && e.status !== 429) setPending(null); throw e; } }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("Your deposit is on chain but not confirmed yet. It will be credited next time you open Agorand.");
}
/** If the tab closed between sending a deposit and crediting it, finish the job. */
export function useResumeDeposit(signedIn: boolean) {
  const qc = useQueryClient();
  useEffect(() => { const h = readPending(); if (signedIn && h) creditDeposit(h).then(() => qc.invalidateQueries()).catch(() => undefined); }, [signedIn, qc]);
}
export function useChainActions() {
  const config = useConfig();
  const { address, chainId } = useAccount();
  const ensureChain = useCallback(async () => { if (chainId !== elysium.id) await switchChain(config, { chainId: elysium.id }); }, [config, chainId]);
  const send = useCallback(async (tx: { to: Hex; data?: Hex; value?: bigint; gas?: bigint }) => {
    if (!address) throw new Error("Connect your wallet first.");
    await ensureChain();
    const bal = await getBalance(config, { address, chainId: elysium.id });
    if (bal.value < (tx.value ?? 0n)) throw new Error("Not enough HYPE in your wallet.");
    return sendTransaction(config, { ...tx, chainId: elysium.id });
  }, [address, config, ensureChain]);
  const wait = useCallback(async (hash: Hex) => { const r = await waitForTransactionReceipt(config, { hash, chainId: elysium.id, timeout: 180_000 }); if (r.status !== "success") throw new Error("The transaction reverted on chain."); return r; }, [config]);
  const deposit = useCallback(async (status: Status, amount: bigint, note: (s: string) => void) => {
    if (status.mode === "paper") { await api("/deposits", { key: crypto.randomUUID(), amount: amount.toString() }); return; }
    note("Confirm the deposit in your wallet");
    const h = await send({ to: status.companyWallet as Hex, value: amount });
    setPending(h);
    note("Waiting for confirmations");
    await wait(h);
    await creditDeposit(h);
  }, [send, wait]);
  /** Tops up the Agorand balance by exactly the shortfall, so every paid action is one click. */
  const fund = useCallback(async (status: Status, amount: bigint, note: (s: string) => void) => {
    const w = await api<WalletDto>("/wallet");
    const short = amount - BigInt(w.balanceWei);
    if (short > 0n) await deposit(status, short, note);
  }, [deposit]);
  return { address, send, wait, deposit, fund, ensureChain };
}
