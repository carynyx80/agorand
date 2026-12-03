import type { NextConfig } from "next";
const api = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");
const config: NextConfig = {
  transpilePackages: ["@agorand/shared"],
  poweredByHeader: false,
  htmlLimitedBots: /.*/, // put title and description in the first HTML for everyone
  images: { remotePatterns: [{ protocol: "https", hostname: "*.public.blob.vercel-storage.com" }], localPatterns: [{ pathname: "/api/uploads/**" }, { pathname: "/*.png" }] },
  // The API is proxied, so the session cookie is first-party and works in Safari.
  rewrites: async () => [{ source: "/api/:path*", destination: `${api}/:path*` }],
  headers: async () => [{ source: "/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }] }],
  webpack: (c: { resolve: { fallback: Record<string, false>; alias: Record<string, unknown> }; externals: unknown[] }) => {
    c.externals.push("pino-pretty", "lokijs", "encoding");
    c.resolve.alias["@react-native-async-storage/async-storage"] = false;
    c.resolve.alias["@coinbase/cdp-sdk"] = false; // server-side payments SDK pulled in by a wallet package, never used here
    return c;
  },
};
export default config;
