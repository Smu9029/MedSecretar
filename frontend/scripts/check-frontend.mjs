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
