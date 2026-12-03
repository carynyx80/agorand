"use client";
import type { Status, WalletDto, WsEvent } from "@agorand/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
export class ApiError extends Error { constructor(m: string, public status: number) { super(m); } }
export async function api<T>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api${path}`, { method, credentials: "same-origin", ...(body instanceof FormData ? { body } : body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) }); }
  catch { throw new ApiError("Cannot reach Agorand. Check your connection.", 0); }
  const j = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || j === null) throw new ApiError(j?.error ?? "The Agorand API is not responding.", r.status);
  return j;
}
export const useApi = <T,>(path: string | null, every?: number, initialData?: T) => useQuery<T>({ initialData, queryKey: [path], queryFn: () => api<T>(path ?? ""), enabled: path !== null, refetchInterval: every });
export const useStatus = () => useApi<Status>("/status", 15_000);
export const useMe = () => useQuery({ queryKey: ["/auth/me"], queryFn: () => api<{ address: string | null }>("/auth/me"), staleTime: 60_000 });
export function useWallet() { const me = useMe().data?.address ?? null; return useQuery({ queryKey: ["/wallet", me], queryFn: () => api<WalletDto>("/wallet"), enabled: !!me, refetchInterval: 10_000 }); }
export function useNow(ms = 1000) { const [n, set] = useState(0); useEffect(() => { const tick = () => set(Date.now()); tick(); const i = setInterval(tick, ms); return () => clearInterval(i); }, [ms]); return n; }

/** Live updates. Events refresh queries, so REST stays the single source of truth. */
export function useLive() {
  const qc = useQueryClient();
  const [up, setUp] = useState<boolean | null>(null);
  useEffect(() => {
    let ws: WebSocket | null = null, stop = false, wait = 1000, timer: ReturnType<typeof setTimeout> | undefined, flush: ReturnType<typeof setTimeout> | undefined;
    const dirty = new Set<string>();
    const refresh = (prefix: string) => { dirty.add(prefix); flush ??= setTimeout(() => { flush = undefined; const d = [...dirty]; dirty.clear(); void qc.invalidateQueries({ predicate: (q) => d.some((p) => String(q.queryKey[0]).startsWith(p)) }); }, 400); };
    const open = () => {
      const url = process.env.NEXT_PUBLIC_WS_URL || `${location.protocol === "https:" ? "wss" : "ws"}://${location.hostname}:4000/ws`;
      ws = new WebSocket(url);
      ws.onopen = () => { setUp(true); wait = 1000; };
      ws.onmessage = (m: MessageEvent<string>) => {
        const e = JSON.parse(m.data) as WsEvent;
        if (e.type === "swap") { refresh("/tokens"); refresh("/wallet"); refresh("/stats"); }
        if (e.type === "launch") { refresh("/tokens"); refresh("/stats"); refresh("/private"); }
        if (e.type === "update") { refresh(`/${e.topic}`); refresh("/wallet"); refresh("/profile"); }
        if (e.type === "status") qc.setQueryData<Status>(["/status"], (s) => (s ? { ...s, hypeUsd: e.hypeUsd } : s));
      };
      ws.onclose = () => { if (stop) return; setUp(false); timer = setTimeout(open, wait); wait = Math.min(wait * 2, 30_000); };
    };
    timer = setTimeout(open, 50);
    return () => { stop = true; clearTimeout(timer); clearTimeout(flush); if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; ws.close(); } };
  }, [qc]);
  return up;
}
