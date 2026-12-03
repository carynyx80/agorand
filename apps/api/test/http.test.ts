import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSiweMessage } from "viem/siwe";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { buildApp } from "../src/app";
import { chain, env, reset, uid } from "./helpers";
let app: Awaited<ReturnType<typeof buildApp>>;
beforeAll(async () => { await reset(); app = await buildApp(env, chain); });
afterAll(() => app.close());
const cookieOf = (r: { cookies: { name: string; value: string }[] }) => ({ agorand_sid: r.cookies[0]?.value ?? "" });
async function signIn(domain = env.SIWE_DOMAIN) {
  const acc = privateKeyToAccount(generatePrivateKey());
  const n = await app.inject({ url: "/auth/nonce" });
  const message = createSiweMessage({ address: acc.address, chainId: 99901, domain, nonce: n.json<{ nonce: string }>().nonce, uri: `http://${domain}`, version: "1" });
  const payload = { message, signature: await acc.signMessage({ message }) };
  const r = await app.inject({ method: "POST", url: "/auth/verify", payload, cookies: cookieOf(n) });
  return { acc, r, payload, nonceCookie: cookieOf(n) };
}
describe("http", () => {
  it("SIWE signs in once per nonce, checks domain, and logs out", async () => {
    const s = await signIn();
    expect(s.r.statusCode).toBe(200);
    expect(s.r.cookies[0]).toMatchObject({ httpOnly: true, sameSite: "Lax" });
    const cookies = cookieOf(s.r);
    expect((await app.inject({ url: "/auth/me", cookies })).json()).toEqual({ address: s.acc.address.toLowerCase() });
    expect((await app.inject({ method: "POST", url: "/auth/verify", payload: s.payload, cookies: s.nonceCookie })).statusCode).toBe(401);
    expect((await signIn("evil.com")).r.statusCode).toBe(401);
    expect((await app.inject({ url: "/admin", cookies })).statusCode).toBe(403);
    await app.inject({ method: "POST", url: "/auth/logout", cookies });
    expect((await app.inject({ url: "/auth/me", cookies })).json()).toEqual({ address: null });
  });
  it("blocks cross-site writes and signed-out writes", async () => {
    expect((await app.inject({ method: "POST", url: "/withdraw", headers: { origin: "https://evil.com" }, payload: {} })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/withdraw", payload: {} })).statusCode).toBe(401);
  });
  it("validates launches, keeps tickers unique, and a retry returns the same launch", async () => {
    const a = cookieOf((await signIn()).r), b = cookieOf((await signIn()).r);
    const body = { key: uid(), name: "Lemon Coin", symbol: "lemon", description: "", imageUrl: "/api/uploads/a.webp", hypeLiquidity: "1000000000000000000", privateMinutes: 0 };
    const post = (cookies: Record<string, string>, payload: object, url = "/launches") => app.inject({ method: "POST", url, payload, cookies });
    expect((await post(a, { ...body, name: "fuck" })).statusCode).toBe(400);
    expect((await post(a, { ...body, imageUrl: "https://evil.com/x.png" })).statusCode).toBe(400);
    expect((await post(a, { ...body, hypeLiquidity: "5" })).statusCode).toBe(400);
    const one = (await post(a, body)).json<{ id: string }>();
    expect((await post(a, body)).json<{ id: string }>().id).toBe(one.id);
    expect((await post(b, { ...body, key: uid() })).statusCode).toBe(409);
    const l1 = (await post(a, {}, `/launches/${one.id}/paper`)).json<{ address: string; status: string }>();
    const l2 = (await post(a, {}, `/launches/${one.id}/paper`)).json<{ address: string }>();
    expect(l1.status).toBe("LIVE");
    expect(l2.address).toBe(l1.address);
    expect((await post(b, {}, `/launches/${one.id}/paper`)).statusCode).toBe(404);
    for (const p of ["", "/candles?tf=60", "/trades", "/holders", "/quote?side=buy&amount=1000000000000000000"]) expect((await app.inject({ url: `/tokens/${l1.address}${p}` })).statusCode).toBe(200);
    for (const u of ["/status", "/stats", "/tokens?sort=new", "/streams", "/index", "/private", "/leaderboard", "/health"]) expect((await app.inject({ url: u })).statusCode, u).toBe(200);
  });
});
