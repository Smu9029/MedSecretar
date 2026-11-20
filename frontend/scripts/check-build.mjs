import { readFile, access } from "node:fs/promises";
import { sourceFingerprint } from "./source-fingerprint.mjs";
try {
  const info = JSON.parse(await readFile("dist/build-info.json", "utf8"));
  await access("dist/index.html");
  await access("dist/assets");
  if (info.source_sha256 !== (await sourceFingerprint())) throw new Error("stale");
} catch {
  console.error("Интерфейс изменился или ещё не собран. Требуется сборка.");
  process.exitCode = 1;
}
