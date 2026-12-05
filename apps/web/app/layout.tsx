import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import { CinematicProvider } from "@/components/cinematic";
import "./globals.css";
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const site = process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
const description = "The anti-snipe token launchpad on Elysium. Smart fees, liquidity locked forever, and creators paid without rugging.";
export const metadata: Metadata = {
  metadataBase: new URL(site), title: { default: "AGORAND: launch without the snipers", template: "%s | AGORAND" }, description,
  icons: { icon: [{ url: "/icon-32.png", sizes: "32x32" }, { url: "/icon-16.png", sizes: "16x16" }, { url: "/icon-192.png", sizes: "192x192" }], apple: "/icon-180.png" },
  openGraph: { title: "AGORAND", description, images: [{ url: "/x-header.png", width: 1500, height: 500 }], type: "website" }, twitter: { card: "summary_large_image", site: "@Agorandxx", images: ["/x-header.png"] },
};
export const viewport: Viewport = { themeColor: "#FFF7F0", width: "device-width", initialScale: 1 };
export default function Root({ children }: { children: ReactNode }) {
  return <html lang="en" className={inter.variable}><body className="grain"><CinematicProvider>{children}</CinematicProvider></body></html>;
}
