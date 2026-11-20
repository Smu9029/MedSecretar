import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
export async function sourceFingerprint() {
  const files = [
    "package.json",
    "package-lock.json",
    "vite.config.ts",
    "tsconfig.json",
    "scripts/source-fingerprint.mjs",
  ];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name === ".DS_Store") continue;
      const path = dir + "/" + entry.name;
      if (entry.isDirectory()) await walk(path);
      else files.push(path);
    }
  }
  await walk("src");
  await walk("assets");
  await walk("scripts");
  await walk("public");
  files.push("index.html");
  const hash = createHash("sha256");
  for (const file of files.sort()) {
    hash.update(file);
    hash.update(await readFile(file));
  }
  return hash.digest("hex");
}
