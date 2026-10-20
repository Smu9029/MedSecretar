import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { writeFile } from "node:fs/promises";
import Landing from "./src/Landing";
import { sourceFingerprint } from "./scripts/source-fingerprint.mjs";
let isProductionBuild = false;
export default defineConfig({
  plugins: [
    react(),
    {
      name: "public-landing-html",
      configResolved(config) {
        isProductionBuild = config.command === "build";
      },
      transformIndexHtml: {
        order: "pre",
        handler(html) {
          return html.replace(
            "<!--PUBLIC_LANDING-->",
            renderToString(createElement(Landing)),
          );
        },
      },
      async closeBundle() {
        if (!isProductionBuild) return;
        await writeFile(
          "dist/build-info.json",
          JSON.stringify(
            { source_sha256: await sourceFingerprint() },
            null,
            2,
          ) + "\n",
        );
      },
    },
  ],
  root: ".",
  publicDir: "public",
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:8000",
      "/workspace/api": "http://127.0.0.1:8000",
    },
  },
});
