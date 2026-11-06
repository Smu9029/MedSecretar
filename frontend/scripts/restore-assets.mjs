import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
const root = resolve(import.meta.dirname, "..");
for (const name of (await readdir(resolve(root, "assets"))).sort()) {
  if (!/^assets-\d+\.json$/.test(name)) continue;
  const entries = JSON.parse(await readFile(resolve(root, "assets", name), "utf8"));
  for (const [path, encoded] of Object.entries(entries)) {
    const target = resolve(root, path);
    if (!target.startsWith(resolve(root, "public") + sep)) throw new Error("Invalid asset path");
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, Buffer.from(encoded, "base64"));
  }
}
