import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "./api";
import { loadForms } from "./library-data";
import type { VisitFormDraft } from "./visit-document-search";
import { VisitSheetSession, type SheetView } from "./visit-sheet-session";
import type { Doc, Encounter } from "./domain";
import { DocumentPaperContents } from "./DocumentPaperContents";
import InlineVisitSheet from "./InlineVisitSheet";
import VisitBlankSheet from "./VisitBlankSheet";
import type { VisitDocumentChoice } from "./VisitDocumentPicker";
import { readerDocumentLabel } from "./visit-reader";
import { FileText, ArrangeSheets, Plus } from "./WorkspaceIcons";

type SheetContent =
  { choice: Extract<VisitDocumentChoice, { type: "blank" }>; doc?: never } | { doc: Doc; choice?: never };
type Sheet = SheetContent & {
  id: number;
  dirty: boolean;
  draftId?: string;
  view: SheetView;
  closing?: boolean;
  failed?: boolean;
};

function raise(sheets: Sheet[], id: number) {
  const item = sheets.find((s) => s.id === id);
  return !item || item === sheets.at(-1) ? sheets : [...sheets.filter((s) => s !== item), item];
}

function focusSheet(id?: number) {
  if (id) {
    document.querySelector<HTMLElement>('[data-sheet-id="' + id + '"]')?.focus({ preventScroll: true });
    return;
  }
  requestAnimationFrame(() => {
    const target =
      document.querySelector<HTMLElement>(".visit-document-trigger:not(:disabled)") ??
      document.querySelector<HTMLElement>(".visit-text-back, .transcript-expand");
    target?.focus({ preventScroll: true });
  });
}

async function restoreSheets(
  visit: Pick<Encounter, "id" | "documents">,
  snapshot: ReturnType<VisitSheetSession["read"]>,
) {
  const hasDrafts = snapshot.entries.some((item) => item.kind === "draft");
  const [forms, drafts] = hasDrafts
    ? await Promise.all([loadForms(), api<VisitFormDraft[]>("/encounters/" + visit.id + "/form-drafts")])
    : [[], []];
  const loaded = await Promise.all(
    snapshot.entries.map(async (entry): Promise<Sheet | undefined> => {
      const base = { id: entry.id, dirty: false, view: entry.view };
      if (entry.kind === "draft") {
        const draft = drafts.find((d) => d.id === entry.source);
        const form = forms.find((f) => f.id === draft?.form_id);
        if (form && draft) return { ...base, draftId: draft.id, choice: { type: "blank", form, draft } };
      } else if (visit.documents.some((doc) => doc.id === entry.source)) {
        const doc = await api<Doc>("/documents/" + encodeURIComponent(entry.source));
        if (doc.encounter_id === visit.id) return { ...base, doc };
      }
    }),
  );
  return loaded.filter((item): item is Sheet => !!item);
}

// VisitWorkspace is keyed by encounter ID. The stack and its storage never cross visits.
export function useVisitSheets(encounter: Encounter) {
  const [session] = useState(() => new VisitSheetSession(encounter.id));
  const [initial] = useState(() => ({
    snapshot: session.read(),
    visit: { id: encounter.id, documents: encounter.documents },
  }));
  const [minimized, setMinimized] = useState(initial.snapshot.minimized);
  const [ready, setReady] = useState(!initial.snapshot.entries.length);
  const nextId = useRef(0);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const active = sheets.at(-1);
  useEffect(() => {
    if (ready) return;
    let cancelled = false;
    restoreSheets(initial.visit, initial.snapshot)
      .then((restored) => {
        if (cancelled) return;
        nextId.current = Math.max(0, ...restored.map((item) => item.id));
        setSheets(restored);
        setReady(true);
      })
      .catch(() => {
        /* Keep the previous snapshot on a temporary network failure. */
      });
    return () => {
      cancelled = true;
    };
  }, [initial, ready]);

  const latest = useRef({ ready, sheets, minimized });
  useLayoutEffect(() => {
    latest.current = { ready, sheets, minimized };
  }, [ready, sheets, minimized]);
  useLayoutEffect(() => {
    const save = () => {
      const current = latest.current;
      if (current.ready) session.save(current.sheets, current.minimized);
    };
    const onVisibility = () => {
      if (document.hidden) save();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", save);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [session]);

  function open(contents: SheetContent[]) {
    setReady(true);
    setMinimized(false);
    const next = contents.map((content) => ({
      ...content,
      id: ++nextId.current,
      dirty: false,
      view: {},
      draftId: content.choice?.draft?.id,
    }));
    setSheets((previous) =>
      next.reduce<Sheet[]>((all, item) => {
        const match = all.find((s) =>
          item.doc
            ? s.doc?.id === item.doc.id
            : s.choice?.form.id === item.choice.form.id &&
              (!item.draftId || !s.draftId || s.draftId === item.draftId),
        );
        return match ? raise(all, match.id) : [...all, item];
      }, previous),
    );
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>('.inline-visit-sheet[data-active="true"]')
        ?.focus({ preventScroll: true }),
    );
  }
  const update = useCallback((id: number, dirty: boolean, draftId?: string, failed = false) => {
    setSheets((all) => {
      const current = all.find((s) => s.id === id);
      if (
        !current ||
        (current.dirty === dirty && (!draftId || current.draftId === draftId) && !!current.failed === failed)
      )
        return all;
      return all.map((s) =>
        s === current ? { ...s, dirty, failed, closing: s.closing && !failed, draftId: draftId ?? s.draftId } : s,
      );
    });
  }, []);

  const close = useCallback(
    (id: number) => {
      const item = sheets.find((s) => s.id === id);
      if (!item) return;
      if (item.dirty) {
        if (!item.failed) setSheets((all) => all.map((s) => (s.id === id ? { ...s, closing: true } : s)));
        return;
      }
      const rest = sheets.filter((s) => s.id !== id);
      setSheets(rest);
      if (item === active) focusSheet(rest.at(-1)?.id);
    },
    [sheets, active],
  );

  useLayoutEffect(() => {
    const done = sheets.filter((s) => s.closing && !s.dirty && !s.failed);
    if (!done.length) return;
    const rest = sheets.filter((s) => !done.includes(s));
    setSheets(rest);
    if (active && done.includes(active) && document.activeElement?.closest(".inline-visit-sheet")) {
      focusSheet(rest.at(-1)?.id);
    }
  }, [sheets, active]);

  return {
    sheets,
    active,
    open,
    close,
    update,
    minimized,
    setMinimized,
    activate: (id: number) => setSheets((all) => raise(all, id)),
  };
}

export function VisitSheets({
  state,
  encounter,
  lang,
  reviewing,
  visible,
  onAdd,
  disabled,
  onReview,
}: {
  state: ReturnType<typeof useVisitSheets>;
  encounter: Encounter;
  lang: string;
  reviewing: boolean;
  visible: boolean;
  onAdd: () => void;
  disabled: boolean;
  onReview: () => void;
}) {
  const [layout, setLayout] = useState(0);
  const tabs = useRef<HTMLDivElement>(null);
  const { active, sheets, close, setMinimized } = state;
  const t = (ru: string, en: string) => (lang === "en" ? en : ru);
  useLayoutEffect(() => {
    const bar = tabs.current;
    const tab = bar?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (bar && tab) bar.scrollLeft = tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2;
  }, [active?.id, sheets.length]);
  // Escape still works after clicking the workspace background. Native dialogs and menus own their keys.
  useEffect(() => {
    if (!visible || reviewing || !active) return;
    function escape(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        event.repeat ||
        event.isComposing ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        !active ||
        document.querySelector("dialog:modal, .visit-action-menu[open], [data-popover-open=true]")
      )
        return;
      const target = event.target;
      if (
        !(target instanceof HTMLElement) ||
        target.closest("dialog, input, textarea, select, [contenteditable], [role=menu]")
      )
        return;
      if (target !== document.body && !target.closest(".visit-sheet-dock, .visit-focus")) return;
      event.preventDefault();
      close(active.id);
    }
    function minimize(event: MouseEvent) {
      const target = event.target;
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        !event.detail ||
        !(target instanceof HTMLElement) ||
        !target.matches(
          ".main, .page-content, .visit-focus, .visit-focus-layout, .visit-focus-content, .visit-timeline-toolbar",
        ) ||
        document.querySelector("dialog:modal") ||
        !document.getSelection()?.isCollapsed
      )
        return;
      setMinimized(true);
    }
    document.addEventListener("click", minimize);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("click", minimize);
      document.removeEventListener("keydown", escape);
    };
  }, [active, close, setMinimized, visible, reviewing]);
  // Keep the DOM in creation order so raising a sheet never interrupts typing or pointer capture.
  const ordered = [...sheets].sort((a, b) => a.id - b.id);
  return createPortal(
    <>
      <section
        inert={!visible}
        className="inline-visit-sheet-area"
        aria-label={t("Открытые документы", "Open documents")}
      >
        {ordered.map((item, index) => (
          <InlineVisitSheet
            key={item.id}
            id={item.id}
            view={item.view}
            saving={item.dirty}
            lang={lang}
            code={item.choice?.form.code}
            index={index}
            count={sheets.length}
            layer={sheets.indexOf(item) + 1}
            layout={layout}
            onActivate={() => state.activate(item.id)}
            dismissDisabled={!!item.closing || (item.dirty && item.failed) || reviewing}
            onDismiss={() => close(item.id)}
            title={item.choice?.form.title ?? item.doc!.title}
          >
            {item.choice ? (
              !(reviewing && active === item) && (
                <VisitBlankSheet
                  encounterId={encounter.id}
                  version={encounter.input_version}
                  formId={item.choice.form.id}
                  formTitle={item.choice.form.title}
                  lang={lang}
                  draftId={item.draftId}
                  sheetId={item.id}
                  flush={!!item.closing || !visible}
                  onDirtyChange={state.update}
                />
              )
            ) : (
              <article className="document-paper inline-visit-protocol">
                <DocumentPaperContents doc={item.doc} />
              </article>
            )}
          </InlineVisitSheet>
        ))}
      </section>
      <div className="visit-sheet-dock" hidden={!visible}>
        <div className="visit-sheet-tabs" ref={tabs}>
          {ordered.map((item) => {
            const title = item.choice?.form.title ?? item.doc!.title;
            return (
              <button
                key={item.id}
                type="button"
                title={title}
                onAuxClick={(event) => {
                  if (event.button === 1) {
                    event.preventDefault();
                    close(item.id);
                  }
                }}
                aria-pressed={active === item}
                onClick={() => {
                  state.activate(item.id);
                  focusSheet(item.id);
                }}
              >
                {readerDocumentLabel(title, item.choice?.form.code)}
              </button>
            );
          })}
        </div>
        <button type="button" onClick={onAdd} disabled={disabled} title={t("Добавить бланк", "Add form")}>
          <Plus size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          title={t("Упорядочить листы", "Arrange sheets")}
          onClick={() => {
            setLayout((n) => n + 1);
            focusSheet(active?.id);
          }}
        >
          <ArrangeSheets size={16} aria-hidden="true" />
        </button>
        {active?.choice && (
          <button
            type="button"
            title={t("Проверить PDF", "Review PDF")}
            disabled={active.dirty || !active.draftId}
            onClick={onReview}
          >
            <FileText size={17} aria-hidden="true" />
          </button>
        )}
      </div>
    </>,
    document.querySelector(".app-shell")!,
  );
}
