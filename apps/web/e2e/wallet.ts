import { expect, type Page, test as base } from "@playwright/test";
import { type Hex, hexToString, isHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
/** A mocked injected wallet. Signatures are real, made in Node with a throwaway key. Chain reads go to the real RPC. */
export async function mockWallet(page: Page, o: { chain?: number; key?: Hex; rejectFirstConnect?: boolean } = {}) {
  const acc = privateKeyToAccount(o.key ?? generatePrivateKey()), acc2 = privateKeyToAccount(generatePrivateKey());
  await page.exposeFunction("__sign", (m: string, who: string) => (who.toLowerCase() === acc2.address.toLowerCase() ? acc2 : acc).signMessage({ message: isHex(m) ? hexToString(m) : m }));
  await page.addInitScript(({ a, a2, chain, rejectFirst }) => {
    type L = (x: unknown) => void;
    const ls: Record<string, L[]> = {}, emit = (e: string, x: unknown) => (ls[e] ?? []).forEach((f) => f(x));
    const st = { on: localStorage.getItem("__on") === "1", chain: Number(localStorage.getItem("__chain") ?? chain), acc: a, reject: rejectFirst && !localStorage.getItem("__rejected"), calls: [] as string[] };
    const err = (code: number, m: string) => Object.assign(new Error(m), { code });
    const p = {
      isMetaMask: true,
      on: (e: string, f: L) => { (ls[e] ??= []).push(f); return p; }, removeListener: (e: string, f: L) => { ls[e] = (ls[e] ?? []).filter((x) => x !== f); return p; },
      request: async ({ method, params = [] }: { method: string; params?: unknown[] }) => {
        st.calls.push(method);
        if (method === "eth_accounts") return st.on ? [st.acc] : [];
        if (method === "eth_requestAccounts" || method === "wallet_requestPermissions") {
          await new Promise((r) => setTimeout(r, 400)); // a person needs a moment to answer
          if (st.reject) { st.reject = false; localStorage.setItem("__rejected", "1"); throw err(4001, "User rejected the request."); }
          st.on = true; localStorage.setItem("__on", "1");
          return method === "eth_requestAccounts" ? [st.acc] : [{ parentCapability: "eth_accounts", caveats: [{ type: "restrictReturnedAccounts", value: [st.acc] }] }];
        }
        if (method === "wallet_revokePermissions") { st.on = false; localStorage.removeItem("__on"); return null; }
        if (method === "eth_chainId") return `0x${st.chain.toString(16)}`;
        if (method === "wallet_switchEthereumChain" || method === "wallet_addEthereumChain") {
          if (method === "wallet_switchEthereumChain" && !st.calls.includes("wallet_addEthereumChain") && st.chain !== 99901) throw err(4902, "Unrecognized chain");
          st.chain = Number((params[0] as { chainId: string }).chainId); localStorage.setItem("__chain", String(st.chain)); setTimeout(() => emit("chainChanged", `0x${st.chain.toString(16)}`), 0); return null;
        }
        if (method === "personal_sign") return (window as unknown as { __sign: (m: string, w: string) => Promise<string> }).__sign(String(params[0]), String(params[1]));
        if (method === "eth_getBalance") return "0xde0b6b3a7640000";
        throw err(4200, `mock wallet does not support ${method}`);
      },
    };
    const w = window as unknown as Record<string, unknown>;
    w.ethereum = p;
    w.__wallet = { st, emit, other: () => { st.acc = a2; emit("accountsChanged", [a2]); } };
    const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "11111111-1111-4111-8111-111111111111", name: "Mock Wallet", icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E", rdns: "test.mock" }, provider: p }) }));
    window.addEventListener("eip6963:requestProvider", announce);
    announce();
  }, { a: acc.address, a2: acc2.address, chain: o.chain ?? 99901, rejectFirst: o.rejectFirstConnect ?? false });
  return { address: acc.address, other: acc2.address };
}
export async function connect(page: Page) {
  await page.getByRole("banner").getByRole("button", { name: /connect wallet/i }).click();
  await page.getByRole("dialog").getByRole("button", { name: /mock wallet|browser wallet/i }).first().click();
}
export async function sign(page: Page) {
  const b = page.getByRole("dialog").getByRole("button", { name: /sign message|^sign$/i });
  await b.click();
  await expect(page.getByTestId("account")).toBeVisible();
}
/** Every test fails on any console error, page error or hydration warning. */
export const test = base.extend<{ clean: void; errors: string[] }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires this shape
  errors: async ({}, run) => { await run([]); },
  clean: [async ({ page, errors }, run) => {
    page.on("console", (m) => { if (m.type() === "error" || /hydrat/i.test(m.text())) errors.push(`${m.text()} ${m.location().url}`); });
    page.on("pageerror", (e) => errors.push(e.message));
    await run();
    expect(errors, "browser console must stay clean").toEqual([]);
  }, { auto: true }],
});
export { expect };
