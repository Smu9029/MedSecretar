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
  assert.equal(pathForPage("encounters"), "/app");
  assert.equal(
    pageForHash(
      new URL(pathForPage("dashboard"), "https://priem.example").hash,
    ),
    "encounters",
  );
  assert.equal(pageForHash("#encounters"), "encounters");
  for (const hash of ["", "#unknown", "#visit", "#constructor", "#PATIENTS"]) {
    assert.equal(pageForHash(hash), "encounters");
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

const { loadingStage, shuffledLoadingCaptions } =
  await loadModule("loading-state");
test("loading captions progress without claiming an early connection failure", () => {
  for (const [time, message] of [
    [-1, "Одно мгновение."],
    [3999, "Одно мгновение."],
    [4000, "Ещё чуть-чуть."],
    [9000, "Скоро продолжим."],
    [16000, "Дольше, чем обычно."],
    [30000, "Кажется, что-то пошло не так."],
  ]) {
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
  const second = shuffledLoadingCaptions(() => 0.999);
  assert.notDeepEqual(first, second);
  assert.equal(new Set(first).size, first.length);
  assert.deepEqual([...first].sort(), [...second].sort());
  assert.equal(loadingStage(0, first).message, first[0]);
  assert.equal(loadingStage(4000, first).message, first[1]);
  assert.equal(loadingStage(9000, first).message, first[2]);
  assert.equal(loadingStage(30000, first).stalled, true);
});

const { adjustFieldBox, boxesOverlap, upgradeFormTemplate } =
  await loadModule("form-editor");
test("manual fields stay on the page when moved and resized by pointer or keyboard", () => {
  const box = { x: 0.2, y: 0.3, width: 0.4, height: 0.1 };
  assert.deepEqual(adjustFieldBox(box, 2, -2), { ...box, x: 0.6, y: 0 });
  assert.deepEqual(adjustFieldBox(box, -2, 2), { ...box, x: 0, y: 0.9 });
  const large = adjustFieldBox(box, 2, 2, true);
  assert.equal(large.x + large.width, 1);
  assert.equal(large.y + large.height, 1);
  const small = adjustFieldBox(box, -2, -2, true);
  assert.ok(small.width > 0 && small.height > 0);
  assert.equal(
    boxesOverlap(box, { x: 0.6, y: 0.3, width: 0.1, height: 0.1 }),
    false,
  );
  assert.equal(
    boxesOverlap(box, { x: 0.4, y: 0.3, width: 0.1, height: 0.1 }),
    true,
  );
});
test("adding presets preserves existing manual fields and rejects a mismatched PDF", () => {
  const field = {
    id: "f_manual",
    kind: "text",
    page: 0,
    box: { x: 0.2, y: 0.3, width: 0.4, height: 0.1 },
  };
  const current = { pdf_sha256: "same", fields: [field], layout_revision: 0 };
  const base = {
    pdf_sha256: "same",
    layout_revision: 1,
    fields: [
      { ...field, id: "auto_overlapping" },
      { ...field, id: "auto_new", page: 1 },
      {
        ...field,
        id: "auto_protected",
        kind: "protected",
        box: { x: 0.8, y: 0.8, width: 0.1, height: 0.1 },
      },
    ],
  };
  const upgraded = upgradeFormTemplate(current, base);
  assert.deepEqual(
    upgraded.fields.map((f) => f.id),
    ["f_manual", "auto_new", "auto_protected"],
  );
  assert.equal(upgraded.layout_reviewed, false);
  assert.equal(upgradeFormTemplate(upgraded, base), upgraded);
  assert.equal(
    upgradeFormTemplate(current, { ...base, pdf_sha256: "different" }),
    current,
  );
});

const { interfaceText, languageChoice } = await loadModule("i18n-core");
const translations = JSON.parse(
  await readFile(new URL("../src/translations.json", import.meta.url), "utf8"),
);

test("language choice and interface translations preserve original data", () => {
  assert.equal(languageChoice("en"), "en");
  for (const value of [null, "ru", "invalid", "EN"])
    assert.equal(languageChoice(value), "ru");
  assert.equal(interfaceText("Профиль", "en", translations), "Profile");
  assert.equal(interfaceText("Профиль", "ru", translations), "Профиль");
  assert.equal(interfaceText("  Открыть ", "en", translations), "  Open ");
  assert.equal(
    interfaceText("Анна Смирнова", "en", translations),
    "Анна Смирнова",
  );
  assert.equal(
    interfaceText("Боль в животе, 3 дня", "en", translations),
    "Боль в животе, 3 дня",
  );
});

test("every literal UI translation has an English catalog entry", async () => {
  const { readdir } = await import("node:fs/promises");
  const root = new URL("../src/", import.meta.url);
  for (const file of (await readdir(root)).filter((file) =>
    file.endsWith(".tsx"),
  )) {
    const source = ts.createSourceFile(
      file,
      await readFile(new URL(file, root), "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    function check(node) {
      let key;
      if (
        ts.isCallExpression(node) &&
        node.expression.getText(source) === "tr" &&
        node.arguments[0] &&
        ts.isStringLiteral(node.arguments[0])
      )
        key = node.arguments[0].text;
      if (
        ts.isJsxSelfClosingElement(node) &&
        node.tagName.getText(source) === "L"
      ) {
        const attr = node.attributes.properties.find(
          (attr) =>
            ts.isJsxAttribute(attr) && attr.name.getText(source) === "text",
        );
        if (attr?.initializer && ts.isStringLiteral(attr.initializer))
          key = attr.initializer.text;
      }
      if (key)
        assert.ok(
          Object.hasOwn(translations, key.trim()),
          `${file}: missing translation for ${key}`,
        );
      ts.forEachChild(node, check);
    }
    check(source);
  }
});

const { transcriptMarks } = await loadModule("transcript-highlights");
const { visitRoute } = await loadModule("domain");
test("full transcript URLs restore the encounter and reject malformed routes", () => {
  assert.deepEqual(visitRoute("#visit/visit-123/text"), {
    id: "visit-123",
    fullText: true,
  });
  assert.deepEqual(visitRoute("#visit/visit-123"), {
    id: "visit-123",
    fullText: false,
  });
  assert.equal(pageForHash("#visit/visit-123/text"), "visit");
  assert.equal(visitRoute("#visit/%broken/text"), null);
  assert.equal(pageForHash("#visit/%broken/text"), "encounters");
});

test("transcript marks require unique, current, verbatim backend evidence", () => {
  const segments = [
    {
      speaker: "Пациент",
      text: "🙂 Принимаю парацетамол. Болит голова.",
      time: "00:12",
    },
  ];
  const link = {
    stale: false,
    record: {
      draft: {
        medications: [{ source: "парацетамол", edited: false }],
        complaints: [{ source: "Болит голова", edited: false }],
      },
    },
  };
  const marks = transcriptMarks(segments, link)[0];
  assert.equal(marks.length, 2);
  assert.equal(
    segments[0].text.slice(marks[0].start, marks[0].end),
    "парацетамол",
  );
  assert.equal(marks[0].start, segments[0].text.indexOf("парацетамол"));
  assert.equal(marks[1].category, "complaint");
  assert.deepEqual(transcriptMarks(segments, { ...link, stale: true }), [[]]);
  assert.deepEqual(transcriptMarks([...segments, ...segments], link), [[], []]);
  assert.deepEqual(
    transcriptMarks(segments, {
      stale: false,
      record: {
        draft: { medications: [{ source: "парацетамол", edited: true }] },
      },
    }),
    [[]],
  );
  assert.deepEqual(transcriptMarks(segments, null), [[]]);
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
  assert.equal(
    (await api("/encounters/visit/asr", "POST", form)).input_version,
    3,
  );
});

const { SpeechChunker, wavBuffer, OrderedAudioQueue } = await loadModule("live-audio");

test("live capture partitions continuous audio without losing or repeating samples", () => {
  const chunks=[];
  const chunker=new SpeechChunker(16000,chunk=>chunks.push(chunk));
  for(let i=0;i<31;i++) chunker.push(new Float32Array(8000).fill(.02+i*.001));
  chunker.flush();
  assert.equal(chunks.length,2);
  assert.equal(chunks.reduce((n,c)=>n+c.samples.length,0),31*8000);
  assert.deepEqual(chunks.map(c=>c.startMs),[0,12000]);
  assert.equal(chunks[1].samples[0],new Float32Array([.044])[0]);
});

test("speech pauses flush a chunk early and digital silence retains its clock offset", () => {
  const chunks=[];
  const chunker=new SpeechChunker(16000,chunk=>chunks.push(chunk));
  for(let i=0;i<12;i++) chunker.push(new Float32Array(4000).fill(.03));
  for(let i=0;i<3;i++) chunker.push(new Float32Array(4000));
  assert.equal(chunks.length,1);
  assert.equal(chunks[0].samples.length,60000);
  // Even very quiet speech is not discarded by a client-side VAD threshold.
  chunker.push(new Float32Array(4000).fill(.000001)); chunker.flush();
  assert.equal(chunks[1].startMs,3750);
  assert.equal(chunks[1].samples.length,4000);
});

test("each WAV is independently decodable and declares the actual browser sample rate", () => {
  const buffer=wavBuffer({samples:new Float32Array([-1,0,1,2]),sampleRate:48000,startMs:0});
  const view=new DataView(buffer);
  assert.equal(new TextDecoder().decode(buffer.slice(0,4)),"RIFF");
  assert.equal(view.getUint32(4,true),buffer.byteLength-8);
  assert.equal(view.getUint32(24,true),48000);
  assert.equal(view.getUint32(40,true),8);
  assert.deepEqual([44,46,48,50].map(offset=>view.getInt16(offset,true)),[-32768,0,32767,32767]);
});

test("an audio queue stops at a failure and retries in order without acknowledging later items", async () => {
  let fail=true;
  const saved=[];
  const queue=new OrderedAudioQueue(async n=>{if(fail)throw Error("offline");saved.push(n);},()=>true,()=>{});
  queue.add(1);queue.add(2);
  await assert.rejects(queue.drain(),/offline/);
  assert.deepEqual(queue.items,[1,2]);
  fail=false;
  await Promise.all([queue.drain(),queue.drain()]);
  assert.deepEqual(saved,[1,2]);
  assert.equal(queue.items.length,0);
});

test("a pending manual edit pauses appends without discarding captured chunks", async () => {
  let ready=false;
  const saved=[];
  const queue=new OrderedAudioQueue(async n=>saved.push(n),()=>ready,()=>{});
  queue.add(1);await queue.drain();
  assert.deepEqual(queue.items,[1]);
  ready=true;await queue.drain();
  assert.deepEqual(saved,[1]);
});

const { matchesPatient } = await loadModule("patient-search");
test("patient search accepts local, ISO, compact and written dates without matching a wrong day", () => {
  const patient = { name: "Анна Смирнова", birth_date: "1995-03-12" };
  for (const query of ["", "СМИР", "12.03.1995", "12/3/1995", "12-03-1995", "1995-03-12", "12031995", "12 марта 1995", "12 мар 1995", "Анна 12.03", "1995"]) assert.equal(matchesPatient(patient, query), true, query);
  for (const query of ["13.03.1995", "12.04.1995", "03.12.1995", "1995-12-03", "12.03.1996", "Иван", "1 марта 1995"]) assert.equal(matchesPatient(patient, query), false, query);
  assert.equal(matchesPatient({ name: "Анна" }, "1995"), false);
});
const { phraseBoundary } = await loadModule("phrase-boundary");
test("phrase splitting snaps to a word boundary and refuses unsplittable text", () => {
  const text = "как вы себя чувствуете сегодня";
  const cut = phraseBoundary(text, text.indexOf("чувствуете") + 2);
  assert.equal(text.slice(0, cut).trim(), "как вы себя");
  assert.equal(text.slice(cut).trim(), "чувствуете сегодня");
  for (const text of ["", "слово", "  слово  "]) assert.equal(phraseBoundary(text, 3), null);
  assert.equal(phraseBoundary("да, да, да", 5), 3);
});
const { documentNotes } = await loadModule("document-notes");
test("legacy note markers disappear without losing medical content", () => {
  assert.equal(documentNotes("Заметка\n[MedSecretar]\nТемпература: 38 °C\n[/MedSecretar]"), "Заметка\n\nТемпература: 38 °C");
  assert.equal(documentNotes("обычный текст"), "обычный текст");
});

test("selecting a printed option clears the competing underline only", async () => {
  const { toggleFormValue } = await loadModule("form-editor");
  const yes = { id: "choice_p0_status_0", kind: "underline" };
  const no = { id: "choice_p0_status_1", kind: "underline" };
  const other = { id: "choice_p0_other_0", kind: "underline" };
  assert.deepEqual(toggleFormValue([yes, no, other], yes, true), { [yes.id]: true, [no.id]: false });
  assert.deepEqual(toggleFormValue([yes, no, other], yes, false), { [yes.id]: false });
});

test("reader titles prefer compact catalog codes without losing qualifiers", async () => {
  const { readerDocumentLabel } = await loadModule("visit-reader");
  assert.equal(readerDocumentLabel("Справка", " 087 / У "), "087у");
  assert.equal(readerDocumentLabel("Талон", "025-1/у"), "025-1у");
  assert.equal(readerDocumentLabel("Сертификат", "156/у-93 · А5"), "156у-93");
  assert.equal(readerDocumentLabel("Согласие", "ИДС"), "ИДС");
  assert.equal(readerDocumentLabel("Направление на исследование"), "Направление на исследование");
});

test("visit document search ranks codes and titles and avoids unrelated results", async () => {
  const { documentRank, suggestedVisitForms } = await loadModule("visit-document-search");
  assert.equal(documentRank("079у", "Справка в детский лагерь", "079/у"), 120);
  assert.equal(documentRank("ребёнок", "Справка", "", ["ребенок"]), 67);
  assert.equal(documentRank("ничего подходящего", "Справка в лагерь", "079/у"), 0);
  const catalog = [{ id: "079-2025", code: "079/у" }, { id: "070-2025", code: "070/у" }];
  assert.deepEqual(suggestedVisitForms(catalog, "Нужна справка в детский лагерь.").map(x => x.id), ["079-2025"]);
  assert.deepEqual(suggestedVisitForms(catalog, "Справка в лагерь не нужна."), []);
});

test("visit sessions isolate windows, omit patient data and forget closed sheets", async context => {
  const { VisitSheetSession } = await loadModule("visit-sheet-session");
  const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const store = {
    getItem(key) { return this[key] ?? null; },
    setItem(key, value) { this[key] = value; },
    removeItem(key) { delete this[key]; },
  };
  Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
  context.after(() => {
    if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
    else delete globalThis.sessionStorage;
  });
  const a = new VisitSheetSession("first"), b = new VisitSheetSession("second");
  const rect = { x: 15, y: 30, width: 320, height: 480 };
  a.save([
    { id: 2, draftId: "draft", values: { name: "private" }, view: { scroll: 90, rect } },
    { id: 1, doc: { id: "doc", snapshot: "private" }, view: { zoom: 140, text: "private" } },
  ], true);
  assert.ok(!JSON.stringify(store).includes("private"));
  assert.deepEqual(a.read(), { minimized: true, entries: [
    { id: 2, source: "draft", kind: "draft", view: { scroll: 90, rect } },
    { id: 1, source: "doc", kind: "document", view: { zoom: 140 } },
  ] });
  assert.deepEqual(b.read().entries, []);
  a.save([], false);
  assert.deepEqual(a.read().entries, []);
  store.setItem("priem:visit-sheets:first", "invalid");
  assert.deepEqual(a.read().entries, []);
  store.setItem("other", "unrelated");
  VisitSheetSession.clearAll();
  assert.equal(store.getItem("priem:visit-sheets:first"), null);
  assert.equal(store.getItem("other"), "unrelated");
});

test("inline visit paper drag and resize are bounded and do not jump across edges", async () => {
  const { defaultSheet, constrainSheet, adjustSheet } = await loadModule("inline-sheet-geometry");
  const layout = { width: 720, height: 540 };
  const rect = defaultSheet(layout);
  const smaller = adjustSheet(rect, layout, "resize", -160, -140);
  assert.deepEqual([smaller.x, smaller.y], [rect.x, rect.y]);
  const moved = adjustSheet(smaller, layout, "move", 900, 800);
  assert.equal(moved.x + moved.width, layout.width);
  assert.equal(moved.y + moved.height, layout.height);
  const shrunk = constrainSheet(moved, { width: 350, height: 450 });
  assert.ok(shrunk.x >= 0 && shrunk.x + shrunk.width <= 350);
  assert.ok(shrunk.y >= 0 && shrunk.y + shrunk.height <= 450);
  const min = adjustSheet(shrunk, { width: 350, height: 450 }, "resize", -900, -600);
  assert.ok(min.width >= 240 && min.height >= 210);
});

test("resizing from each edge anchors the opposite side and respects the viewport", async () => {
  const { adjustSheet, edges } = await loadModule("inline-sheet-geometry");
  const size = { width: 900, height: 720 };
  const rect = { x: 120, y: 130, width: 420, height: 440 };
  for (const edge of edges) {
    for (const delta of [30, -30, 2000, -2000]) {
      const after = adjustSheet(rect, size, edge, delta, delta);
      assert.ok(after.x >= 0 && after.y >= 0 && after.width >= 240 && after.height >= 210);
      assert.ok(after.x + after.width <= size.width && after.y + after.height <= size.height);
      if (!edge.includes("w")) assert.equal(after.x, rect.x);
      if (!edge.includes("n")) assert.equal(after.y, rect.y);
      if (!edge.includes("e")) assert.equal(after.x + after.width, rect.x + rect.width);
      if (!edge.includes("s")) assert.equal(after.y + after.height, rect.y + rect.height);
    }
  }
});

test("automatic sheet layout fits the toolbar column when possible and stacks on narrow screens", async () => {
  const { arrangeSheet } = await loadModule("inline-sheet-geometry");
  const toolbar = { left: 260, width: 760, bottom: 185 };
  const desktop = { width: 1360, height: 820 };
  const a = arrangeSheet(desktop, toolbar, 0, 2), b = arrangeSheet(desktop, toolbar, 1, 2);
  assert.ok(a.x >= toolbar.left && a.x + a.width < b.x && b.x + b.width <= toolbar.left + toolbar.width);
  for (const width of [220, 390, 820, 1360]) {
    const size = { width, height: 618 };
    for (let i = 0; i < 6; i++) {
      const r = arrangeSheet(size, { ...toolbar, width: width - 32, left: 16 }, i, 6);
      assert.ok(r.y >= toolbar.bottom && r.y + r.height <= size.height);
      assert.ok(r.x >= 0 && r.x + r.width <= width);
    }
  }
});

test("the visit sheet opens at a calmer portrait-fit zoom without limiting manual zoom", async () => {
  const { defaultSheet, adjustSheet } = await loadModule("inline-sheet-geometry");
  const desktop={width:780,height:680};
  const sheet=defaultSheet(desktop);
  assert.ok(sheet.width >= 400 && sheet.width <= 460);
  assert.ok(Math.abs(sheet.x*2+sheet.width-desktop.width) < 1);
  assert.ok(adjustSheet(sheet, desktop, "resize", 160, 0).width > sheet.width);
  const wide=defaultSheet({width:1300,height:1000});
  assert.equal(wide.width,530);
  const mobile=defaultSheet({width:356,height:560});
  assert.ok(mobile.width >= 300 && mobile.width <= 330);
});

test("autosave merges independent edits but protects overlapping, relocated and finalized fields", async () => {
  const { reconcileInlineEdits } = await loadModule("form-autosave");
  const mk = (id,label) => ({ id,label,kind:"text",page:0,semantic_key:"",box:{x:.1,y:.2,width:.2,height:.04} });
  const draft = { values:{a:"Анна",b:"01"},template:{fields:[mk("a","Имя"),mk("b","День")]} };
  const remote = { ...draft,values:{a:"Анна",b:"28"} };
  assert.deepEqual(reconcileInlineEdits(draft,remote,{a:"Аня"}),{
    edits:{a:"Аня"},conflicts:[],blocked:[],
  });
  assert.deepEqual(reconcileInlineEdits(draft,remote,{a:"Аня",b:"03"}),{
    edits:{a:"Аня",b:"03"},conflicts:["День"],blocked:[],
  });
  assert.deepEqual(reconcileInlineEdits(draft,remote,{b:"28"}),{
    edits:{},conflicts:[],blocked:[],
  });
  assert.deepEqual(reconcileInlineEdits(draft,{...remote,reviewed:true},{a:"Аня"}).blocked,["Имя"]);
  const moved={...remote,template:{fields:[{...mk("a","Имя"),page:1},mk("b","День")]}};
  assert.deepEqual(reconcileInlineEdits(draft,moved,{a:"Аня"}).blocked,["Имя"]);
});

test("visit transcript previews on hover and only edits on click or Enter", async () => {
  const component = await readFile(new URL("../src/VisitWorkspace.tsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../src/workspace.css", import.meta.url), "utf8");
  const preview = component.slice(component.indexOf('data-editable={!transcriptLocked}'),
    component.indexOf("{marks[i]?.length", component.indexOf('data-editable={!transcriptLocked}')));
  assert.ok(preview.length > 200);
  assert.doesNotMatch(preview, /onPointerMove|onMouseEnter|onMouseMove|onPointerEnter/);
  assert.match(preview, /onClick[\s\S]*caretAtPoint[\s\S]*openInlineText/);
  assert.match(preview, /onKeyDown[\s\S]*event\.key !== "Enter"[\s\S]*openInlineText/);
  assert.match(css, /p\.visit-edit-surface\[data-editable="true"\]\s*\{\s*cursor: pointer/);
  assert.match(css, /p\.visit-edit-surface\[data-editable="true"\]:hover\s*\{[\s\S]*?background:/);
  assert.match(css, /textarea\.visit-inline-transcript\s*\{[^}]*cursor: text/);
});

test("FHIR patient import requires matching identity and never overwrites existing details", async () => {
  const { readPatientFile } = await loadModule("patient-import");
  const record = {resourceType:"Patient", name:[{family:"Тестова",given:["Анна"]}], birthDate:"2002-03-01",
    gender:"female",identifier:[{type:{text:"СНИЛС"},value:"000-000-000 00"},{type:{text:"ОМС"},value:"0000000000000000"}],
    telecom:[{system:"phone",value:"+70000000000"}]};
  const read = (p,details={}) => readPatientFile(JSON.stringify(p), "Тестова Анна", record.birthDate, details);
  assert.deepEqual(read(record, {residence:{city:"Макетск"}}).details,
    {sex:"female", snils:"00000000000", oms:"0000000000000000",residence:{city:"Макетск",phone:"+70000000000"}});
  assert.throws(()=>read({...record,birthDate:"2000-01-01"}));
  assert.throws(()=>read({...record,name:[{text:"Другой пациент"}]}));
  assert.throws(()=>read({...record,identifier:[...record.identifier,...record.identifier]}));
  assert.throws(()=>read(record,{oms:"1111111111111111"}));
  assert.throws(()=>read({resourceType:"Bundle"}));
});
test("sex checkboxes clear their siblings only", async () => {
  const {toggleFormValue} = await loadModule("form-editor");
  const fields = ["8.1. Мужской","8.2. Женский","Согласие"].map((label,i)=>({label,id:String(i),kind:"checkbox"}));
  assert.deepEqual(toggleFormValue(fields,fields[1],true),{"0":false,"1":true});
});
