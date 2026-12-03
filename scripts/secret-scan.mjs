// Blocks commits that contain private keys, tokens or filled-in secrets. `--all` scans every tracked file.
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
const all = process.argv.includes("--all");
const files = git(...(all ? ["ls-files"] : ["diff", "--cached", "--name-only", "--diff-filter=ACM"])).split("\n").filter(Boolean);
const rules = [
  ["private key assignment", /(PRIVATE_KEY|SECRET|MNEMONIC)["']?\s*[:=]\s*["']?(0x)?[0-9a-fA-F]{64}\b/],
  ["PEM key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["Vercel Blob token", /vercel_blob_rw_[A-Za-z0-9]{10,}/],
  ["GitHub token", /\bgh[opsu]_[A-Za-z0-9]{30,}/],
  ["database URL with password", /postgres(ql)?:\/\/[^\s:@]+:(?!password@|postgres@)[^\s@]{6,}@(?!localhost|127\.0\.0\.1)/],
];
let bad = 0;
for (const f of files) {
  if (/(^|\/)\.env(\.|$)/.test(f) && !f.endsWith(".env.example")) { console.error(`BLOCKED ${f}: .env files must not be committed`); bad++; continue; }
  if (/\.(png|jpe?g|webp|ico|woff2?|lock)$/.test(f) || f === "pnpm-lock.yaml") continue;
  let text;
  try { if (all && statSync(f).size > 2e6) continue; text = all ? readFileSync(f, "utf8") : git("show", `:${f}`); } catch { continue; }
  text.split("\n").forEach((line, i) => {
    for (const [name, re] of rules) if (re.test(line) && !line.includes("secret-scan:allow")) { console.error(`BLOCKED ${f}:${i + 1}: ${name}`); bad++; }
  });
}
if (bad) { console.error(`\nSecret scan found ${bad} problem(s). Nothing was committed.`); process.exit(1); }
console.log(`Secret scan passed (${files.length} files).`);
