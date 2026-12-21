import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
import { reconcileInlineEdits, type InlineEdits } from "./form-autosave";
import { toggleFormValue, type FormDraft } from "./form-editor";
import PDFPreview from "./PDFPreview";

type Value = string | boolean;
type DraftOption = { id: string };

const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);

function VisitBlankSheet({
  encounterId, version, formId, formTitle, lang, draftId, sheetId, flush, onDirtyChange,
}: {
  encounterId: string; version: number; formId: string; formTitle: string;
  lang: string; draftId?: string; sheetId: number; flush: boolean;
  onDirtyChange: (id: number, dirty: boolean, draftId?: string, failed?: boolean) => void;
}) {
  const english = lang === "en";
  const scope = `/library/${formId}/drafts?encounter_id=${encodeURIComponent(encounterId)}`;
  const [draft, setDraft] = useState<FormDraft>();
  const [edits, setEdits] = useState<InlineEdits>({});
  const editRef = useRef<InlineEdits>({});
  const [conflict, setConflict] = useState<"overlap" | "blocked">();
  function updateEdits(next: InlineEdits) {
    editRef.current = next;
    setEdits(next);
  }
  function edit(id: string, value: Value) {
    const field = draft?.template.fields.find(f => f.id === id);
    const changes = draft && field && typeof value === "boolean"
      ? toggleFormValue(draft.template.fields, field, value)
      : { [id]: value };
    updateEdits({ ...editRef.current, ...changes });
    if (problem && !conflict) setProblem("");
  }
  const [showPrivate, setShowPrivate] = useState(false);
  const [active, setActive] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [retry, setRetry] = useState(0);
  const started = useRef(false);
  const syncedVersion = useRef<number | undefined>(undefined);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    setProblem("");
    (async () => {
      const list = await api<DraftOption[]>(scope);
      if (!alive.current) return;
      const have = draftId ? list.find(entry => entry.id === draftId) : list[0];
      if (draftId && !have) throw new Error(english ? "Draft unavailable." : "Черновик недоступен.");
      const data = have
        ? await api<FormDraft>("/form-drafts/" + have.id + "/refresh-visit", "POST")
        : await api<FormDraft>(scope + "&expected_input_version=" + version, "POST");
      if (alive.current) { syncedVersion.current = version; setDraft(data); }
    })().catch((e) => {
      if (!alive.current) return;
      started.current = false;
      setProblem(errorText(e));
    });
  }, [scope, draftId, retry, version]);

  const dirty = Object.keys(edits).length > 0;
  useLayoutEffect(() => {
    onDirtyChange(sheetId, dirty || busy, draft?.id, !!problem);
  }, [sheetId, dirty, busy, draft?.id, problem, onDirtyChange]);

  useEffect(() => {
    if (!draft || !dirty || busy || problem) return;
    const saved = edits;
    let started = false;
    const save = async () => {
      if (started) return;
      started = true;
      setBusy(true);
      try {
        const values = { ...draft.values, ...saved };
        const updated = await api<FormDraft>("/form-drafts/" + draft.id, "PUT", {
          expected_version: draft.version,
          fields: draft.template.fields,
          values,
          layout_reviewed: draft.template.layout_reviewed,
          reviewed: false,
          replaced_suggestions: Object.keys(saved).filter((id) =>
            draft.proposals[id] && (typeof saved[id] === "boolean" || String(saved[id]).trim())),
        });
        if (!alive.current) return;
        setDraft(updated);
        updateEdits(Object.fromEntries(Object.entries(editRef.current).filter(([id, value]) =>
          !(id in saved) || value !== saved[id],
        )));
      } catch (e) {
        if (!alive.current) return;
        if (e instanceof ApiError && e.status === 409) {
          try {
            const latest = await api<FormDraft>("/form-drafts/" + draft.id);
            if (!alive.current) return;
            if (latest.version === draft.version) {
              setProblem(errorText(e));
              return;
            }
            const result = reconcileInlineEdits(draft, latest, editRef.current);
            updateEdits(result.edits);
            setDraft(latest);
            if (result.blocked.length) {
              setConflict("blocked");
              setProblem((english ? "The document was confirmed or its fields changed. Your edits were not applied: " :
                "Бланк подтвердили или изменили разметку. Правки не внесены: ") + result.blocked.join(", "));
            } else if (result.conflicts.length) {
              setConflict("overlap");
              setProblem((english ? "Another window edited the same fields: " :
                "В другом окне изменили те же поля: ") + result.conflicts.join(", "));
            }
          } catch (refreshError) {
            if (alive.current) setProblem(errorText(refreshError));
          }
        } else setProblem(errorText(e));
      } finally {
        if (alive.current) setBusy(false);
      }
    };
    const timeout = window.setTimeout(save, flush || document.hidden ? 0 : 440);
    const onVisibility = () => { if (document.hidden) void save(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [draft, edits, dirty, busy, problem, english, flush]);

  // Wait for local edits to save before refreshing after a transcript change.
  const refreshing = useRef(false);
  useEffect(() => {
    if (!draft || draft.reviewed || dirty || busy || problem || refreshing.current || syncedVersion.current === version) return;
    refreshing.current = true;
    setBusy(true);
    api<FormDraft>("/form-drafts/" + draft.id + "/refresh-visit", "POST")
      .then(data => {
        if (!alive.current) return;
        syncedVersion.current = version;
        setDraft(data);
      })
      .catch(e => { if (alive.current) setProblem(errorText(e)); })
      .finally(() => {
        refreshing.current = false;
        if (alive.current) setBusy(false);
      });
  }, [draft, version, dirty, busy, problem]);

  if (!draft) return (
    <div className="inline-visit-status" role={problem ? "alert" : "status"}>
      {problem || (english ? "Opening form…" : "Открываем бланк…")}
      {problem && <button className="text-button" onClick={() => setRetry(retry + 1)}>
        {english ? "Retry" : "Повторить"}
      </button>}
    </div>
  );

  const hasSigner = ["kalmykia-consent", "kalmykia-refusal", "kalmykia-anesthesia-consent", "consent-1051", "refusal-1051", "spb-patient-data"].includes(formId);
  async function chooseSigner(signer: "patient" | "representative") {
    if (!draft || dirty || busy) return;
    setBusy(true);
    try {
      const updated = await api<FormDraft>(`/form-drafts/${draft.id}/refresh-visit?signer=${signer}&expected_version=${draft.version}`, "POST");
      if (alive.current) setDraft(updated);
    } catch (e) {
      if (alive.current) setProblem(errorText(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const clinicalFields = draft.template.fields.filter(f => draft.proposals[f.id]?.model_id === "visit_review");
  const privateFields = draft.template.fields.filter(f => draft.proposals[f.id]?.model_id === "patient_record_review" && !draft.values[f.id]);
  const privateReady = privateFields.filter(f => (draft.proposals[f.id].review_group ?? [f.id])
    .every(id => draft.proposals[id] && !draft.proposals[id].requires_shortening));
  async function reviewSuggestions(ids: string[], decision: "accept" | "reject") {
    if (!draft || busy || dirty || !ids.length) return;
    setBusy(true);
    try {
      const updated = await api<FormDraft>("/form-drafts/" + draft.id + "/" + decision, "POST", {
        expected_version: draft.version, field_ids: ids,
      });
      if (alive.current) setDraft(updated);
    } catch (e) {
      if (alive.current && e instanceof ApiError && e.status === 409) {
        try {
          const latest = await api<FormDraft>("/form-drafts/" + draft.id + "/refresh-visit", "POST");
          if (alive.current) setDraft(latest);
        } catch { /* Keep the original error visible. */ }
      }
      if (alive.current) setProblem(errorText(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const fields = draft.reviewed ? undefined : draft.template.fields.filter((f) => f.kind !== "protected").map((f) => {
    const value = edits[f.id] ?? draft.values[f.id];
    const proposal = !value && draft.proposals[f.id];
    return {
      ...f, value,
      suggestedValue: proposal && proposal.model_id !== "patient_record_review" && !proposal.requires_shortening && typeof proposal.value === "string" ? proposal.value : undefined,
      pendingReview: Boolean(proposal),
    };
  });
  return (
    <>
      {problem && <div className="inline-visit-status inline-visit-save-error" role="alert">
        {problem}{" "}
        {conflict !== "blocked" && <button type="button" className="text-button" onClick={() => {
          setConflict(undefined);
          setProblem("");
        }}>
          {conflict === "overlap"
            ? (english ? "Use my changes" : "Сохранить мои правки")
            : (english ? "Retry" : "Повторить")}
        </button>}
        <button type="button" className="text-button" onClick={() => {
          updateEdits({});
          setConflict(undefined);
          setProblem("");
        }}>{english ? "Discard my edits" : "Отменить мои правки"}</button>
      </div>}
      {hasSigner && !draft.reviewed && <div className="inline-private-review signer-selection">
        <span>{english ? "Who signs the form?" : "Кто подписывает документ?"}</span>
        <button type="button" disabled={busy || dirty} aria-pressed={draft.signer === "patient"}
          onClick={() => void chooseSigner("patient")}>{english ? "Patient" : "Пациент"}</button>
        {formId !== "spb-patient-data" && <button type="button" disabled={busy || dirty}
          aria-pressed={draft.signer === "representative"} onClick={() => void chooseSigner("representative")}>
          {english ? "Representative" : "Законный представитель"}</button>}
        {draft.signer === "representative" && <small>{english ? "Enter the representative’s details manually." : "Данные представителя внесите вручную."}</small>}
      </div>}
      {clinicalFields.length > 0 && <details className="inline-private-review visit-suggestions">
        <summary>{english ? "Review visit suggestions" : "Проверить подсказки приёма"} · {clinicalFields.length}</summary>
        <ul>{clinicalFields.map(field => {
          const suggestion = draft.proposals[field.id];
          return <li key={field.id}>
            <span><small>{field.label} · {english ? "p." : "стр."} {field.page + 1}</small>
              <strong>{String(suggestion.source_text ?? suggestion.value)}</strong>
              <small>{suggestion.evidence.join(" · ")}</small>
            </span>
            <button type="button" disabled={busy || dirty || suggestion.requires_shortening}
              onClick={() => void reviewSuggestions([field.id], "accept")}>{english ? "Add" : "Внести"}</button>
            <button type="button" disabled={busy || dirty}
              onClick={() => void reviewSuggestions([field.id], "reject")}>{english ? "Skip" : "Не вносить"}</button>
          </li>;
        })}</ul>
      </details>}
      {privateFields.length > 0 && <details className="inline-private-review" onToggle={(e) => setShowPrivate(e.currentTarget.open)}>
        <summary>{english ? "Review personal details" : "Проверить персональные данные"} · {privateFields.length}</summary>
        {showPrivate && <>
          <p>{english
            ? "From this patient's local record, not from the conversation. Verify against available records before adding."
            : "Источник: локальная карта этого пациента, не разговор. Сверьте с документами или данными МИС перед переносом."}</p>
          <ul>{privateFields.map(field => {
            const proposal = draft.proposals[field.id];
            return <li key={field.id}>
              <span><small>{field.label}</small><strong>{proposal.value === true ? (english ? "Select" : "Отметить") : String(proposal.source_text ?? proposal.value)}</strong>
                {proposal.evidence.slice(1).map(text => <small key={text}>{text}</small>)}
                {proposal.requires_shortening && <small>{english ? "Too long for this field" : "Не помещается в это поле"}</small>}
              </span>
              <button type="button" disabled={busy || dirty || !privateReady.includes(field)}
                onClick={() => void reviewSuggestions([field.id], "accept")}>{proposal.review_group ? (english ? "Add all parts" : "Внести все части") : (english ? "Add" : "Внести")}</button>
              <button type="button" disabled={busy || dirty}
                onClick={() => void reviewSuggestions([field.id], "reject")}>{proposal.review_group ? (english ? "Skip all parts" : "Пропустить все части") : (english ? "Skip" : "Не вносить")}</button>
            </li>;
          })}</ul>
          <button type="button" disabled={busy || dirty || !privateReady.length}
            onClick={() => void reviewSuggestions(privateReady.map(f => f.id), "accept")}>
            {english ? "I verified these details. Add them." : "Данные сверены. Внести подходящие поля"}
          </button>
        </>}
      </details>}
      <PDFPreview
        quiet inlineFit paperMetrics={draft.template.paper_metrics}
        url={draft.reviewed ? `/workspace/api/form-drafts/${draft.id}/pdf`
          : `/workspace/api/library/${formId}/file`}
        onReady={() => {}} documentLabel={formTitle}
        overlays={fields} editFields={!draft.reviewed}
        selectedField={active} onSelectField={setActive}
        onChangeFieldValue={edit}
      />
    </>
  );
}

export default memo(VisitBlankSheet);
