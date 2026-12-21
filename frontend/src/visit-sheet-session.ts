import type { SheetRect } from "./inline-sheet-geometry";

const prefix = "priem:visit-sheets:";

// The view object belongs to one open window. No patient data, draft contents or PDF blobs.
export type SheetView = {
  rect?: SheetRect;
  scroll?: number;
  expandedScroll?: number;
  zoom?: number;
};

type Entry = { id: number; kind: "draft" | "document"; source: string; view: SheetView };
type Snapshot = { minimized: boolean; entries: Entry[] };

function positive(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

function readView(value: SheetView | undefined): SheetView {
  const view: SheetView = {};
  const rect = value?.rect;
  if (
    rect &&
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    positive(rect.width) &&
    positive(rect.height)
  ) {
    view.rect = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }
  if (positive(value?.scroll)) view.scroll = value.scroll;
  if (positive(value?.expandedScroll)) view.expandedScroll = value.expandedScroll;
  if (positive(value?.zoom) && value.zoom >= 50 && value.zoom <= 250) view.zoom = value.zoom;
  return view;
}

export class VisitSheetSession {
  private readonly key: string;

  constructor(visitId: string) {
    this.key = prefix + visitId;
  }

  read(): Snapshot {
    try {
      const data = JSON.parse(sessionStorage.getItem(this.key) ?? "null");
      if (Array.isArray(data?.entries)) {
        const entries: Entry[] = [];
        for (const item of data.entries) {
          if (
            !Number.isSafeInteger(item?.id) ||
            item.id < 1 ||
            (item.kind !== "draft" && item.kind !== "document") ||
            typeof item.source !== "string" ||
            entries.some((e) => e.id === item.id || (e.kind === item.kind && e.source === item.source))
          )
            continue;
          entries.push({ id: item.id, kind: item.kind, source: item.source, view: readView(item.view) });
        }
        return { entries, minimized: data.minimized === true };
      }
    } catch {
      /* Storage may be disabled or stale. */
    }
    return { entries: [], minimized: false };
  }

  save(
    sheets: readonly { id: number; draftId?: string; doc?: { id: string }; view: SheetView }[],
    minimized: boolean,
  ) {
    const entries: Entry[] = [];
    for (const sheet of sheets) {
      const source = sheet.doc?.id ?? sheet.draftId;
      if (source)
        entries.push({ id: sheet.id, kind: sheet.doc ? "document" : "draft", source, view: readView(sheet.view) });
    }
    try {
      if (entries.length) sessionStorage.setItem(this.key, JSON.stringify({ entries, minimized }));
      else sessionStorage.removeItem(this.key);
    } catch {
      /* Draft saving on the server is independent of browser storage. */
    }
  }

  static clearAll() {
    try {
      for (const key of Object.keys(sessionStorage)) if (key.startsWith(prefix)) sessionStorage.removeItem(key);
    } catch {
      /* Storage may be disabled. */
    }
  }
}
