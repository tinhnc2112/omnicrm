#!/usr/bin/env node
// Safely strip legacy plaintext secrets from facebook_webhook_config.json.
//
// Default is a dry run: reports which secret keys exist (never values)
// and changes nothing. To apply, the coordinator must first confirm the
// file location, then run:
//   node scripts/cleanup-legacy-secrets.mjs --apply --backup-dir <dir>
// Apply backs the original up (mode 0600) into <dir>, then rewrites the
// config without the secret keys, atomically via a temp file + rename.
// It never deletes the config file itself and never touches uploads,
// label templates or print-count files (those migrate via the app).
import fs from "node:fs";
import path from "node:path";

const SECRET_KEYS = ["facebookCookie"];
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const backupDirArg = args.indexOf("--backup-dir");
const backupDir = backupDirArg >= 0 ? args[backupDirArg + 1] : null;
const fileArg = args.indexOf("--file");
const configPath = path.resolve(
  fileArg >= 0 ? args[fileArg + 1] : path.join(process.cwd(), "facebook_webhook_config.json")
);

if (!fs.existsSync(configPath)) {
  console.log(`No legacy config at ${configPath}; nothing to do.`);
  process.exit(0);
}

let config;
try {
  config = JSON.parse(fs.readFileSync(configPath, "utf8"));
} catch {
  console.error(`Legacy config at ${configPath} is not valid JSON; not touching it.`);
  process.exit(1);
}

const present = SECRET_KEYS.filter((k) => typeof config[k] === "string" && config[k].length > 0);
console.log(`Legacy config: ${configPath}`);
console.log(`Secret keys present: ${present.length ? present.join(", ") : "(none)"}`);

if (!present.length) process.exit(0);
if (!apply) {
  console.log("Dry run only. Re-run with --apply --backup-dir <dir> after confirming the location.");
  process.exit(0);
}
if (!backupDir) {
  console.error("--apply requires --backup-dir <dir> so the original is preserved first.");
  process.exit(1);
}

fs.mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupPath = path.join(backupDir, `facebook_webhook_config.${stamp}.json`);
fs.copyFileSync(configPath, backupPath);
fs.chmodSync(backupPath, 0o600);

for (const key of present) delete config[key];
const tmpPath = `${configPath}.tmp-${process.pid}`;
fs.writeFileSync(tmpPath, JSON.stringify(config, null, 2), { mode: 0o600 });
fs.renameSync(tmpPath, configPath);
console.log(`Backed up to ${backupPath} and stripped: ${present.join(", ")}`);
