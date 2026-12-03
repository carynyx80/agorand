import type { TokenDetail } from "@agorand/shared";
import type { Metadata } from "next";
import { cache } from "react";
import { TokenView } from "@/components/token-view";
type Props = { params: Promise<{ address: string }> };
/** Rendered on the server so the page is readable at once. If the API is slow or down, the browser fetches and shows the error. */
const load = cache(async (address: string): Promise<TokenDetail | undefined> => {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return undefined;
  const api = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");
  try { const r = await fetch(`${api}/tokens/${address}`, { cache: "no-store", signal: AbortSignal.timeout(2500) }); return r.ok ? ((await r.json()) as TokenDetail) : undefined; } catch { return undefined; }
});
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await load((await params).address);
  if (!t) return { title: "Token" };
  const title = `${t.name} ($${t.symbol})`, description = `Trade $${t.symbol} on Agorand. Liquidity is locked forever.`, images = [t.imageUrl ?? "/x-header.png"];
  return { title, description, openGraph: { title, description, images }, twitter: { card: "summary", title, description, images } };
}
export default async function Page({ params }: Props) { const { address } = await params; return <TokenView address={address} initial={await load(address)} />; }
