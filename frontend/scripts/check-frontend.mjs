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

test("ASR upload uses the workspace session and retains the idempotency fields", async (context) => {
  const form = new FormData();
  form.set("file", new Blob(["fictional recording"]), "fictional.wav");
  form.set("request_id", "2c9bb3cd-d727-4964-8fd5-cc1522ea99aa");
  form.set("input_version", "3");
  form.set("profile_id", "cardiology");
  context.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/workspace/api/encounters/visit/asr");
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.headers["X-Requested-With"], "priem");
    assert.equal(options.headers["Content-Type"], undefined);
    assert.equal(options.body.get("request_id"), form.get("request_id"));
    assert.equal(options.body.get("input_version"), "3");
    assert.equal(options.body.get("profile_id"), "cardiology");
    return Response.json({ input_version: 3, segments: [] });
  });
  assert.equal((await api("/encounters/visit/asr", "POST", form)).input_version, 3);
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

const { appearanceChoice, resolvedAppearance } = await loadModule("appearance");
test("explicit theme stays fixed across device preferences", () => {
  for (const dark of [true, false]) {
    assert.equal(resolvedAppearance("night", dark), "night");
    assert.equal(resolvedAppearance("ivory", dark), "ivory");
  }
});
test("system appearance follows the device and invalid stored choices recover", () => {
  for (const choice of ["system", null, undefined, "invalid"]) {
    assert.equal(appearanceChoice(choice), "system");
    assert.equal(resolvedAppearance(choice, true), "night");
    assert.equal(resolvedAppearance(choice, false), "ivory");
  }
});

const { loadingStage, shuffledLoadingCaptions } = await loadModule("loading-state");
test("loading captions progress without claiming an early connection failure", () => {
  for (const [time, message] of [[-1, "Одно мгновение."], [3999, "Одно мгновение."], [4000, "Ещё чуть-чуть."], [9000, "Скоро продолжим."], [16000, "Дольше, чем обычно."], [30000, "Кажется, что-то пошло не так."]]) {
    assert.equal(loadingStage(time).message, message);
  }
});
test("long loading offers recovery before reaching a stalled state", () => {
  assert.equal(loadingStage(11999).recovery, false);
  assert.equal(loadingStage(12000).recovery, true);
  assert.equal(loadingStage(29999).stalled, false);
  assert.equal(loadingStage(30000).stalled, true);
  assert.equal(loadingStage(120000).recovery, true);
});

test("captions shuffle once per request without repeats and preserve timed recovery", () => {
  const first = shuffledLoadingCaptions(() => 0);
  const second = shuffledLoadingCaptions(() => .999);
  assert.notDeepEqual(first, second);
  assert.equal(new Set(first).size, first.length);
  assert.deepEqual([...first].sort(), [...second].sort());
  assert.equal(loadingStage(0, first).message, first[0]);
  assert.equal(loadingStage(4000, first).message, first[1]);
  assert.equal(loadingStage(9000, first).message, first[2]);
  assert.equal(loadingStage(30000, first).stalled, true);
});

const {adjustFieldBox, boxesOverlap, upgradeFormTemplate} = await loadModule('form-editor');
test('manual fields stay on the page when moved and resized by pointer or keyboard', () => {
  const box={x:.2,y:.3,width:.4,height:.1};
  assert.deepEqual(adjustFieldBox(box,2,-2),{...box,x:.6,y:0});
  assert.deepEqual(adjustFieldBox(box,-2,2),{...box,x:0,y:.9});
  const large=adjustFieldBox(box,2,2,true);
  assert.equal(large.x+large.width,1);assert.equal(large.y+large.height,1);
  const small=adjustFieldBox(box,-2,-2,true);
  assert.ok(small.width>0&&small.height>0);
  assert.equal(boxesOverlap(box,{x:.6,y:.3,width:.1,height:.1}),false);
  assert.equal(boxesOverlap(box,{x:.4,y:.3,width:.1,height:.1}),true);
});
test('adding presets preserves existing manual fields and rejects a mismatched PDF', () => {
  const field={id:'f_manual',kind:'text',page:0,box:{x:.2,y:.3,width:.4,height:.1}};
  const current={pdf_sha256:'same',fields:[field],layout_revision:0};
  const base={pdf_sha256:'same',layout_revision:1,fields:[{...field,id:'auto_overlapping'},{...field,id:'auto_new',page:1},{...field,id:'auto_protected',kind:'protected',box:{x:.8,y:.8,width:.1,height:.1}}]};
  const upgraded=upgradeFormTemplate(current,base);
  assert.deepEqual(upgraded.fields.map(f=>f.id),['f_manual','auto_new','auto_protected']);
  assert.equal(upgraded.layout_reviewed,false);
  assert.equal(upgradeFormTemplate(upgraded,base),upgraded);
  assert.equal(upgradeFormTemplate(current,{...base,pdf_sha256:'different'}),current);
});
