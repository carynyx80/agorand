"use client";
import { makeElysium } from "@agorand/shared";
import { connectorsForWallets, type Wallet } from "@rainbow-me/rainbowkit";
import { coinbaseWallet, injectedWallet, metaMaskWallet, rabbyWallet, walletConnectWallet } from "@rainbow-me/rainbowkit/wallets";
import { cookieStorage, createConfig, createStorage, http } from "wagmi";
export const elysium = makeElysium(process.env.NEXT_PUBLIC_ELYSIUM_RPC_URL || undefined, process.env.NEXT_PUBLIC_ELYSIUM_EXPLORER_URL || undefined);
const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "";
/** The MetaMask connector downloads its SDK in setup(), on every page. Skipping it means the SDK loads when someone picks MetaMask. */
type MetaMaskOptions = Parameters<typeof metaMaskWallet>[0];
const lazyMetaMask = (o: MetaMaskOptions): Wallet => {
  const w = metaMaskWallet(o);
  return { ...w, createConnector: (d) => { const make = w.createConnector(d); return (c) => ({ ...make(c), setup: undefined }); } };
};
const connectors = connectorsForWallets(
  [{ groupName: "Connect", wallets: [injectedWallet, lazyMetaMask, rabbyWallet, coinbaseWallet, ...(projectId ? [walletConnectWallet] : [])] }],
  { appName: "AGORAND", appIcon: "/icon-192.png", projectId: projectId || "not-configured" },
);
export const config = createConfig({ chains: [elysium], connectors, ssr: true, storage: createStorage({ storage: cookieStorage }), transports: { [elysium.id]: http() } });
