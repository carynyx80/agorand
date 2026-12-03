import type { WsEvent } from "@agorand/shared";
const subs = new Set<(m: string) => void>();
export const subscribe = (f: (m: string) => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const publish = (e: WsEvent) => { const m = JSON.stringify(e); for (const f of subs) f(m); };
