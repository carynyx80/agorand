import { headers } from "next/headers";
import type { ReactNode } from "react";
import { cookieToInitialState } from "wagmi";
import { Providers } from "@/components/providers";
import { Shell } from "@/components/shell";
import { cookieStorage, createConfig, createStorage, http } from "wagmi";
import { makeElysium } from "@agorand/shared";
const elysium = makeElysium();
// Server copy without connectors: only used to read the wagmi cookie, so the first render matches the browser.
const config = createConfig({ chains: [elysium], ssr: true, storage: createStorage({ storage: cookieStorage }), transports: { [elysium.id]: http() } });
export default async function AppLayout({ children }: { children: ReactNode }) {
  return <Providers state={cookieToInitialState(config, (await headers()).get("cookie"))}><Shell>{children}</Shell></Providers>;
}
