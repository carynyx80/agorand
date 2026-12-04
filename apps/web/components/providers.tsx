"use client";
import "@rainbow-me/rainbowkit/styles.css";
import { createAuthenticationAdapter, lightTheme, RainbowKitAuthenticationProvider, RainbowKitProvider } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createSiweMessage } from "viem/siwe";
import { type State, useAccount, useConnections, useDisconnect, useSwitchChain, WagmiProvider } from "wagmi";
import { api, ApiError, useMe } from "@/lib/api";
import { config, elysium } from "@/lib/wagmi";
import { useResumeDeposit } from "@/lib/actions";

export function Providers({ children, state }: { children: ReactNode; state: State | undefined }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500), staleTime: 3000, refetchOnWindowFocus: false } } }));
  // Reconnecting loads every wallet SDK, so only do it for people who were connected before.
  return <WagmiProvider config={config} initialState={state} reconnectOnMount={!!state?.current}><QueryClientProvider client={qc}><Auth>{children}</Auth></QueryClientProvider></WagmiProvider>;
}
function Auth({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const me = useMe();
  const { address, chainId, isConnected } = useAccount();
  const { switchChain } = useSwitchChain();
  const asked = useRef("");
  const addr = me.data?.address ?? null;
  // Sign-out is shared while in flight: RainbowKit and the account check below can both call it, and a late logout
  // response would clear the session cookie of a sign-in that finished first. Sign-in waits for it.
  const out = useRef<Promise<void> | null>(null);
  const adapter = useMemo(() => createAuthenticationAdapter({
    getNonce: async () => { await out.current; return (await api<{ nonce: string }>("/auth/nonce")).nonce; },
    createMessage: ({ nonce, address: a }) => createSiweMessage({ domain: location.host, address: a, statement: "Sign in to Agorand. This does not send a transaction.", uri: location.origin, version: "1", chainId: elysium.id, nonce }),
    verify: async ({ message, signature }) => { await out.current; try { const r = await api<{ address: string }>("/auth/verify", { message, signature }); qc.setQueryData(["/auth/me"], r); void qc.invalidateQueries(); return true; } catch { return false; } },
    // Signed out locally at once, so a quick reconnect asks for a new signature instead of reusing the old session.
    signOut: () => (out.current ??= (async () => {
      await qc.cancelQueries({ queryKey: ["/auth/me"] });
      qc.setQueryData(["/auth/me"], { address: null });
      qc.removeQueries({ queryKey: ["/wallet"] });
      await api("/auth/logout", {}).catch(() => undefined);
    })().finally(() => { out.current = null; })),
  }), [qc]);
  // A different account in the wallet ends the old session, so nobody acts as the wrong wallet.
  useEffect(() => { if (isConnected && address && addr && address.toLowerCase() !== addr) void adapter.signOut(); }, [isConnected, address, addr, adapter]);
  // Ask once per account and chain to add or switch to Elysium. Saying no is fine; a button stays visible.
  useEffect(() => {
    const k = `${address}:${chainId}`;
    if (!isConnected || !chainId || chainId === elysium.id || asked.current === k) return;
    asked.current = k;
    switchChain({ chainId: elysium.id }, { onError: () => undefined });
  }, [isConnected, address, chainId, switchChain]);
  // One browser wallet can register as two connections (a named one and the generic "injected" one) after an account
  // change. RainbowKit only drops the current one, so dropping any of them drops the rest too.
  const connections = useConnections();
  const { disconnect } = useDisconnect();
  const count = useRef(0);
  useEffect(() => {
    if (connections.length > 0 && connections.length < count.current) for (const c of connections) disconnect({ connector: c.connector });
    count.current = connections.length;
  }, [connections, disconnect]);
  useResumeDeposit(!!addr);
  const status = me.isPending ? "loading" : addr && (!address || address.toLowerCase() === addr) ? "authenticated" : "unauthenticated";
  return <RainbowKitAuthenticationProvider adapter={adapter} status={status}><RainbowKitProvider modalSize="compact" theme={lightTheme({ accentColor: "#FF6A00", accentColorForeground: "#111111", borderRadius: "large" })}>{children}</RainbowKitProvider></RainbowKitAuthenticationProvider>;
}
