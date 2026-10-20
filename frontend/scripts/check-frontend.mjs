import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Compile pure TypeScript modules in memory; no test-only runtime dependency.
async function loadModule(name) {
  const source = await readFile(
    new URL(`../src/${name}.ts`, import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
  );
}
const { pageForHash, pathForPage, initials } = await loadModule("domain");
const { api, medicalApi, ApiError } = await loadModule("api");

test("all navigable sections survive reload through their URL", () => {
  for (const page of [
    "dashboard",
    "patients",
    "encounters",
    "documents",
    "library",
    "settings",
  ]) {
    const url = new URL(pathForPage(page), "https://priem.example");
    assert.equal(pageForHash(url.hash), page);
  }
  assert.equal(pathForPage("visit"), "/app");
  for (const hash of ["", "#unknown", "#visit", "#constructor", "#PATIENTS"]) {
    assert.equal(pageForHash(hash), "dashboard");
  }
});

test("patient initials tolerate extra spaces and empty names", () => {
  assert.equal(initials("  Анна   Смирнова  "), "АС");
  assert.equal(initials("Анна"), "А");
  assert.equal(initials(""), "");
});

test("API serializes JSON, retains cookies and supports empty success", async (context) => {
  context.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/workspace/api/patients");
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.headers["Content-Type"], "application/json");
    assert.equal(options.headers["X-Requested-With"], "priem");
    assert.deepEqual(JSON.parse(options.body), { name: "Test patient" });
    return new Response(null, { status: 204 });
  });
  assert.equal(
    await api("/patients", "POST", { name: "Test patient" }),
    undefined,
  );
});

test("file uploads keep the browser-generated multipart boundary", async (context) => {
  const form = new FormData();
  form.append("file", new Blob(["test"]), "test.txt");
  context.mock.method(globalThis, "fetch", async (_, options) => {
    assert.equal(options.headers["Content-Type"], undefined);
    assert.equal(options.body, form);
    return Response.json({ id: "attachment" });
  });
  assert.deepEqual(await api("/attachments", "POST", form), {
    id: "attachment",
  });
});

test("expired sessions notify the app; login failures stay on the login screen", async (context) => {
  const events = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { dispatchEvent: (event) => events.push(event.type) },
  });
  context.after(() => {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else delete globalThis.window;
  });
  context.mock.method(globalThis, "fetch", async () =>
    Response.json({ detail: "Сессия завершена" }, { status: 401 }),
  );
  for (const path of ["/patients", "/auth/login", "/auth/me"]) {
    await assert.rejects(
      api(path),
      (error) => error instanceof ApiError && error.status === 401,
    );
  }
  assert.deepEqual(events, ["session-expired"]);
});

test("network and validation errors produce readable messages", async (context) => {
  const fetchMock = context.mock.method(globalThis, "fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
  await assert.rejects(
    api("/patients"),
    (error) => error instanceof ApiError && error.status === 0,
  );
  fetchMock.mock.mockImplementation(async () =>
    Response.json({ detail: [{ loc: ["body", "name"] }] }, { status: 422 }),
  );
  await assert.rejects(
    api("/patients"),
    (error) =>
      error.status === 422 && error.message === "Проверьте заполненные поля",
  );
});

const { transcriptSegments } = await loadModule("medical");

test("audio transcript preserves statements and maps unknown voices to a reviewable label", () => {
  assert.deepEqual(
    transcriptSegments(
      "Неизвестно: болит горло\nВрач: Как давно?\n\nUnknown: Three days",
    ),
    [
      { speaker: "Говорящий 1", text: "болит горло", time: "" },
      { speaker: "Врач", text: "Как давно?", time: "" },
      { speaker: "Говорящий 1", text: "Three days", time: "" },
    ],
  );
});

test("native medical API uses the same session and CSRF header", async (context) => {
  context.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/api/encounters/1/confirm");
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.headers["X-Requested-With"], "priem");
    assert.deepEqual(JSON.parse(options.body), { expected_version: 2 });
    return Response.json({ status: "confirmed", version: 3 });
  });
  assert.deepEqual(
    await medicalApi("/encounters/1/confirm", "POST", { expected_version: 2 }),
    { status: "confirmed", version: 3 },
  );
});
