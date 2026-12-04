import sharp from "sharp";
import { connect, expect, mockWallet, sign, test } from "./wallet";
const png = () => sharp({ create: { width: 600, height: 300, channels: 3, background: "#ff6a00" } }).png().toBuffer();

test("home, cinematic once per session, skip, lands in the app", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("THE SNIPERS.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Enter App" }).first().click();
  await expect(page.getByTestId("cinematic")).toBeVisible();
  await expect(page.getByText("Market open.")).toBeVisible({ timeout: 8000 });
  await expect(page.getByTestId("cinematic")).toBeHidden({ timeout: 8000 });
  await expect(page).toHaveURL(/\/app\/discover/);
  await expect(page.getByRole("heading", { name: "Discover" })).toBeVisible();
  await page.goto("/");
  await page.getByRole("button", { name: "Enter App" }).first().click();
  await expect(page).toHaveURL(/discover/);
  await expect(page.getByTestId("cinematic")).toBeHidden();
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/");
  await page.getByRole("button", { name: "Enter App" }).first().click();
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByTestId("cinematic")).toBeHidden();
});
test("reduced motion skips the cinematic", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Enter App" }).first().click();
  await expect(page).toHaveURL(/discover/);
  await expect(page.getByTestId("cinematic")).toBeHidden();
});
test("wallet: reject, connect on wrong chain, add and switch, sign in, reload, account change, disconnect, reconnect", async ({ page, isMobile }) => {
  const w = await mockWallet(page, { chain: 1, rejectFirstConnect: true });
  // A slow logout must not end the session of a sign-in that finishes before it (seen on slow CI machines).
  await page.route("**/api/auth/logout", async (r) => { await new Promise((x) => setTimeout(x, 1500)); await r.continue(); });
  await page.goto("/app/discover");
  await connect(page);
  if (isMobile) await page.waitForTimeout(800);
  else await expect(page.getByRole("dialog").getByRole("button", { name: /retry/i })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await connect(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __wallet: { st: { chain: number } } }).__wallet.st.chain)).toBe(99901);
  await sign(page);
  await page.reload();
  await expect(page.getByTestId("account")).toContainText(w.address.slice(0, 4), { ignoreCase: true });
  await page.evaluate(() => (window as unknown as { __wallet: { other: () => void } }).__wallet.other());
  await expect(page.getByTestId("account")).toBeHidden();
  await expect.poll(() => page.evaluate(() => fetch("/api/auth/me").then((r) => r.json()))).toEqual({ address: null });
  const inBanner = page.getByRole("banner").getByRole("button", { name: /sign in/i });
  if (!(await page.getByRole("dialog").isVisible())) await inBanner.click();
  await sign(page);
  await page.getByTestId("account").click();
  await page.getByRole("button", { name: /disconnect/i }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: /connect wallet/i })).toBeVisible();
  await connect(page);
  await sign(page);
});
test("launch, trade, sniper tax, sell and buy a stream, cashback, index, private window", async ({ page, browser }, info) => {
  const sym = `T${info.project.name.slice(0, 1).toUpperCase()}${Date.now().toString(36).slice(-5).toUpperCase()}`;
  await mockWallet(page);
  await page.goto("/app/launch");
  await connect(page);
  await sign(page);
  await page.getByRole("button", { name: "Launch token" }).click();
  await expect(page.getByRole("group").getByText("At least 2 characters")).toBeVisible();
  await page.getByTestId("image").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: await png() });
  await page.getByLabel("Name", { exact: true }).fill("Orange Test");
  await page.getByLabel("Ticker").fill(sym);
  await page.getByLabel("Initial liquidity").fill("20");
  await page.getByRole("switch", { name: /Sell my fee stream/ }).click();
  await page.getByLabel("Price").fill("2");
  await expect(page.locator("fieldset img")).toBeVisible();
  await page.getByRole("button", { name: "Launch token" }).click();
  await expect(page.getByText(`$${sym} is live`)).toBeVisible();
  await page.getByRole("link", { name: "Open token page" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(sym);
  await expect(page.getByText("Liquidity locked forever").first()).toBeVisible();
  const url = page.url();
  // A second wallet snipes it, then earns cashback and buys the stream.
  const ctx = await browser.newContext(info.project.use), p2 = await ctx.newPage(), errs: string[] = [];
  p2.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await mockWallet(p2);
  await p2.goto(url);
  await connect(p2);
  await sign(p2);
  await p2.getByLabel("Amount in HYPE").fill("2");
  await p2.getByLabel(/I understand/).check();
  await expect(p2.getByText(/Launch fee is/)).toBeVisible();
  await p2.getByRole("button", { name: `Buy $${sym}` }).click();
  await expect(p2.getByText(`Bought $${sym}`)).toBeVisible();
  await expect(page.getByText("▲ Buy")).toBeVisible(); // arrived over WebSocket in the first browser
  await p2.getByRole("tab", { name: "Sell" }).click();
  await p2.getByRole("button", { name: "50%" }).click();
  const ok = p2.getByLabel(/I understand/);
  await p2.waitForTimeout(1200);
  if (await ok.isVisible()) await ok.check();
  await p2.getByRole("button", { name: `Sell $${sym}` }).click();
  await expect(p2.getByText(`Sold $${sym}`)).toBeVisible();
  for (const t of ["Holders", "Bubble map"]) await p2.getByRole("tab", { name: new RegExp(t) }).click();
  await p2.goto("/app/cashback");
  await p2.getByRole("button", { name: "Claim cashback" }).click();
  await expect(p2.getByText(/Claimed/)).toBeVisible();
  await p2.goto("/app/streams");
  await p2.getByRole("article").filter({ hasText: sym }).getByRole("button", { name: /Buy for/ }).click();
  await p2.getByRole("tab", { name: "Sold" }).click();
  await expect(p2.getByRole("article").filter({ hasText: sym })).toBeVisible();
  await p2.goto("/app/top10");
  await p2.getByLabel("deposit", { exact: true }).fill("3");
  await p2.getByRole("button", { name: "Deposit", exact: true }).click();
  await expect(p2.getByText("Deposit queued")).toBeVisible();
  await p2.getByRole("tab", { name: "Withdraw" }).click();
  await expect(p2.getByRole("button", { name: /All 3 shares/ })).toBeVisible({ timeout: 25_000 });
  expect(errs).toEqual([]);
  await ctx.close();
  // Private window launch
  await page.goto("/app/launch");
  await page.getByTestId("image").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: await png() });
  await page.getByLabel("Name", { exact: true }).fill("Private Test");
  await page.getByLabel("Ticker").fill(`${sym}P`);
  await page.getByRole("switch", { name: /Private first-buy/ }).click();
  await page.getByLabel(/Window length/).fill("1");
  await expect(page.locator("fieldset img")).toBeVisible();
  await page.getByRole("button", { name: "Launch token" }).click();
  await expect(page.getByText(`$${sym}P is live`)).toBeVisible();
  await page.goto("/app/private");
  const card = page.getByRole("article").filter({ hasText: `${sym}P` });
  await card.getByLabel("HYPE to commit").fill("1");
  await card.getByRole("button", { name: "Commit" }).click();
  await expect(card.getByText("You put in")).toBeVisible();
  await expect(card.getByRole("button", { name: "Claim tokens" })).toBeVisible({ timeout: 75_000 });
  await card.getByLabel("Send tokens to").fill("0x1111111111111111111111111111111111111111");
  await card.getByRole("button", { name: "Claim tokens" }).click();
  await expect(card.getByText("✓ Claimed", { exact: true })).toBeVisible();
});
test("every page renders without overflow and menus work", async ({ page, isMobile }) => {
  await mockWallet(page, { key: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" }); // secret-scan:allow (public anvil key)
  await page.goto("/app/discover");
  await connect(page);
  await sign(page);
  for (const p of ["discover", "launch", "portfolio", "streams", "cashback", "top10", "private", "leaderboard", "agorand", "docs", "admin"]) {
    await page.goto(`/app/${p}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle").catch(() => undefined);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), p).toBe(true);
    await page.screenshot({ path: `test-results/shots/${isMobile ? "m" : "d"}-${p}.png`, fullPage: true });
  }
  await expect(page.getByText("Global kill switch")).toBeVisible();
  if (isMobile) { await page.getByRole("button", { name: /Menu/ }).click(); await page.getByRole("dialog", { name: "Menu" }).getByRole("link", { name: "Docs" }).click(); }
  else { await page.getByRole("button", { name: /Collapse/ }).click(); await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Docs" }).click(); }
  await expect(page).toHaveURL(/docs/);
});
