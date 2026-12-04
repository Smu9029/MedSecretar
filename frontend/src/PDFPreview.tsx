import { L } from "./i18n";
import { tr } from "./i18n";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Loader2, AlertCircle, ChevronRight } from "./WorkspaceIcons";
import { PaperFieldInk, paperText, type PaperMetric } from "./PaperFieldInk";
import PDFField from "./PDFField";
import type { FieldBox } from "./form-editor";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
type PageImage = { url: string; width: number; height: number };
export type PDFOverlay = {
  id: string;
  label: string;
  page: number;
  kind: string;
  box: { x: number; y: number; width: number; height: number };
  value?: string | boolean;
  font_size?: number;
  max_length?: number;
};
export type PDFPreviewHandle = {
  print: () => void;
  focusField: (id: string) => void;
};
const PDFPreview = forwardRef<
  PDFPreviewHandle,
  {
    url: string;
    fitPages?: boolean;
    zoomed?: boolean;
    pageScale?: number;
    onZoom?: () => void;
    onReady: (v: boolean) => void;
    overlays?: PDFOverlay[];
    paperMetrics?: Record<string, PaperMetric>;
    documentLabel?: string;
    selectedField?: string;
    onSelectField?: (id: string) => void;
    onAddField?: (page: number, x: number, y: number) => void;
    editFields?: boolean;
    fieldsDisabled?: boolean;
    layoutMode?: boolean;
    onChangeFieldValue?: (id: string, value: string | boolean) => void;
    onChangeFieldBox?: (id: string, box: FieldBox) => void;
  }
>(
  (
    {
      url,
      fitPages = false,
      zoomed = false,
      pageScale = 1,
      onZoom,
      onReady,
      overlays,
      paperMetrics,
      selectedField,
      onSelectField,
      onAddField,
      editFields = false,
      fieldsDisabled = false,
      layoutMode = false,
      onChangeFieldValue,
      onChangeFieldBox,
      documentLabel = "пустой бланк",
    },
    ref,
  ) => {
    const [pages, setPages] = useState<PageImage[]>([]),
      [error, setError] = useState(""),
      [total, setTotal] = useState(0);
    const printFrame = useRef<HTMLIFrameElement | null>(null);
    const viewportRef = useRef<HTMLDivElement>(null);
    const pendingFocus = useRef<string | null>(null);
    const [activePage, setActivePage] = useState(0);
    const [fitHeight, setFitHeight] = useState(1);
    const [fitWidth, setFitWidth] = useState(1);
    useLayoutEffect(() => {
      const viewport = viewportRef.current;
      if (!fitPages || !viewport) return;
      const measure = () => {
        const style = getComputedStyle(viewport);
        setFitWidth(
          Math.max(
            1,
            viewport.clientWidth -
              parseFloat(style.paddingLeft) -
              parseFloat(style.paddingRight),
          ),
        );
        setFitHeight(
          Math.max(
            80,
            viewport.clientHeight -
              parseFloat(style.paddingTop) -
              parseFloat(style.paddingBottom) -
              48,
          ),
        );
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(viewport);
      return () => observer.disconnect();
    }, [fitPages]);
    useLayoutEffect(() => {
      if (fitPages)
        viewportRef.current?.scrollTo({ top: 0, behavior: "instant" });
    }, [activePage, zoomed, fitPages]);
    useLayoutEffect(() => {
      const id = pendingFocus.current;
      if (!id) return;
      const target = viewportRef.current?.querySelector<HTMLElement>(
        `[data-field-id="${id}"] input, [data-field-id="${id}"] textarea`,
      );
      if (target) {
        target.focus();
        target.scrollIntoView({ block: "nearest", inline: "nearest" });
        pendingFocus.current = null;
      }
    }, [activePage, overlays]);
    useEffect(() => {
      let disposed = false;
      let task: any;
      const urls: string[] = [];
      setPages([]);
      setActivePage(0);
      setError("");
      setTotal(0);
      onReady(false);
      (async () => {
        const pdfjs = await import("pdfjs-dist");
        if (disposed) return;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        task = pdfjs.getDocument({
          url,
          wasmUrl: "/pdfjs/wasm/",
          withCredentials: true,
        });
        const pdf = await task.promise;
        if (disposed) return;
        setTotal(pdf.numPages);
        for (let i = 1; i <= pdf.numPages; i++) {
          if (disposed) return;
          const page = await pdf.getPage(i);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: 2 });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await page.render({
            canvas,
            canvasContext: canvas.getContext("2d")!,
            viewport,
          }).promise;
          const blob = await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob(
              (v) =>
                v
                  ? resolve(v)
                  : reject(new Error("Не удалось показать страницу")),
              "image/png",
            ),
          );
          canvas.width = 0;
          canvas.height = 0;
          page.cleanup();
          if (disposed) return;
          const imageUrl = URL.createObjectURL(blob);
          urls.push(imageUrl);
          setPages((old) => [
            ...old,
            { url: imageUrl, width: base.width, height: base.height },
          ]);
        }
        if (!disposed) onReady(true);
      })().catch((e) => {
        if (!disposed) {
          setError(e.message || "Не удалось открыть PDF");
          onReady(false);
        }
      });
      return () => {
        disposed = true;
        task?.destroy();
        urls.forEach((u) => URL.revokeObjectURL(u));
        printFrame.current?.remove();
        printFrame.current = null;
      };
    }, [url]);
    useImperativeHandle(
      ref,
      () => ({
        focusField(id: string) {
          const field = overlays?.find((field) => field.id === id);
          if (!field) return;
          pendingFocus.current = id;
          setActivePage(field.page);
          const target = viewportRef.current?.querySelector<HTMLElement>(
            `[data-field-id="${id}"] input, [data-field-id="${id}"] textarea`,
          );
          if (target) {
            target.focus();
            target.scrollIntoView({ block: "nearest", inline: "nearest" });
            pendingFocus.current = null;
          }
        },
        print() {
          if (!pages.length || pages.length !== total) return;
          printFrame.current?.remove();
          const previousFocus = document.activeElement;
          const frame = document.createElement("iframe");
          printFrame.current = frame;
          frame.title = "Печать бланка";
          frame.style.cssText =
            "position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0";
          const first = pages[0];
          frame.onload = async () => {
            const w = frame.contentWindow;
            if (!w) return;
            await Promise.all(
              Array.from(w.document.images).map((img) =>
                img.complete
                  ? Promise.resolve()
                  : new Promise<void>((resolve) => {
                      img.onload = () => resolve();
                      img.onerror = () => resolve();
                    }),
              ),
            );
            w.addEventListener(
              "afterprint",
              () => {
                frame.remove();
                printFrame.current = null;
                if (previousFocus instanceof HTMLElement) previousFocus.focus();
              },
              { once: true },
            );
            w.focus();
            w.print();
          };
          frame.srcdoc = `<!doctype html><html lang="ru"><head><title>Медицинский документ</title><style>@page{size:${first.width}pt ${first.height}pt;margin:0}*{box-sizing:border-box}body{margin:0}img{display:block;width:100%;height:${first.height - 0.5}pt;object-fit:contain;break-inside:avoid;break-after:page}img:last-child{break-after:auto}</style></head><body>${pages.map((p) => `<img src="${p.url}" width="${p.width}" height="${p.height}" alt="Страница документа">`).join("")}</body></html>`;
          document.body.appendChild(frame);
        },
      }),
      [pages, total, overlays],
    );
    return (
      <div
        ref={viewportRef}
        className={
          "pdf-preview" +
          (fitPages ? " pdf-document-pages" : "") +
          (zoomed ? " is-zoomed" : "")
        }
        aria-label={tr("Просмотр пустого PDF-бланка")}
      >
        {error ? (
          <div className="pdf-preview-message" role="alert">
            <AlertCircle size={25} />
            <p>
              <L text="Не удалось показать бланк." />
            </p>
            <small>{tr(error)}</small>
            <p>
              <L text="Скачайте PDF и откройте его на устройстве." />
            </p>
          </div>
        ) : (
          <>
            {pages.length < total || !total ? (
              <div className="pdf-preview-progress" role="status">
                <Loader2 size={16} className="spin" />
                <L text="Подготавливаем бланк" />
                {total ? ` · ${pages.length} ${tr("из")} ${total}` : "…"}
              </div>
            ) : !fitPages ? (
              <div className="pdf-preview-progress">
                {total} <L text=" стр. · " />
                {documentLabel}
              </div>
            ) : null}
            {pages.map((p, i) =>
              fitPages && i !== activePage ? null : (
                <figure
                  key={p.url}
                  style={
                    fitPages && zoomed && pageScale > 1
                      ? {
                          width: Math.min(720, fitWidth) * pageScale,
                          maxWidth: "none",
                        }
                      : undefined
                  }
                >
                  <div
                    className={
                      "pdf-page-surface " + (onAddField ? "adding-field" : "")
                    }
                    style={
                      fitPages
                        ? {
                            width: zoomed
                              ? pageScale > 1
                                ? `${Math.min(720, fitWidth) * pageScale}px`
                                : "min(720px, 100%)"
                              : `min(100%, ${(fitHeight * p.width) / p.height}px)`,
                          }
                        : undefined
                    }
                    onClick={(e) => {
                      if (!onAddField) return;
                      const r = e.currentTarget.getBoundingClientRect();
                      onAddField(
                        i,
                        (e.clientX - r.left) / r.width,
                        (e.clientY - r.top) / r.height,
                      );
                    }}
                  >
                    <img
                      src={p.url}
                      alt={`${tr("Пустой бланк")}, ${tr("Страница")} ${i + 1}`}
                      loading={i ? "lazy" : "eager"}
                      width={p.width}
                      height={p.height}
                    />
                    {fitPages && onZoom && !overlays && !onAddField && (
                      <button
                        type="button"
                        className="pdf-page-zoom"
                        aria-label={
                          zoomed
                            ? `${tr("Уместить страницу")} ${i + 1}`
                            : `${tr("Увеличить страницу")} ${i + 1}`
                        }
                        onClick={() => {
                          onZoom();
                        }}
                      />
                    )}
                    {overlays
                      ?.filter((f) => f.page === i)
                      .map((f) =>
                        editFields ? (
                          <PDFField
                            key={f.id}
                            field={f}
                            pageWidth={p.width}
                            pageHeight={p.height}
                            paperMetric={paperMetrics?.[f.id]}
                            selected={selectedField === f.id}
                            disabled={fieldsDisabled}
                            layoutMode={layoutMode}
                            onSelect={(id) => onSelectField?.(id)}
                            onValue={(id, value) =>
                              onChangeFieldValue?.(id, value)
                            }
                            onBox={(id, box) => onChangeFieldBox?.(id, box)}
                          />
                        ) : (
                          <button
                            key={f.id}
                            type="button"
                            className={`pdf-overlay ${f.kind === "protected" ? "protected" : ""} ${selectedField === f.id ? "selected" : ""}`}
                            style={{
                              left: `${f.box.x * 100}%`,
                              top: `${f.box.y * 100}%`,
                              width: `${f.box.width * 100}%`,
                              height: `${f.box.height * 100}%`,
                              fontSize: `${(100 * (f.font_size || 10)) / p.width}cqw`,
                            }}
                            data-underlined={f.kind === "underline" && f.value === true || undefined}
                            title={f.label}
                            aria-label={`${tr("Поле")} ${f.label}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectField?.(f.id);
                            }}
                          >
                            {f.kind === "protected"
                              ? "🔒"
                              : f.kind === "checkbox"
                                ? f.value
                                  ? "×"
                                  : ""
                                : f.kind === "underline"
                                  ? ""
                                  : paperMetrics?.[f.id] && paperText(f) && !/[\r\n]/.test(paperText(f))
                                    ? <PaperFieldInk field={f} width={p.width} height={p.height} metric={paperMetrics[f.id]}/>
                                    : String(f.value ?? "")}
                          </button>
                        ),
                      )}
                  </div>
                  {!fitPages && (
                    <figcaption>
                      <L text="Страница " />
                      {i + 1} <L text=" из " />
                      {total}
                    </figcaption>
                  )}
                </figure>
              ),
            )}
            {fitPages && pages.length > 0 && (
              <nav
                className="pdf-page-navigation"
                aria-label={tr("Страницы бланка")}
              >
                {total > 1 && (
                  <button
                    type="button"
                    aria-label={tr("Предыдущая страница")}
                    disabled={activePage === 0}
                    onClick={() => setActivePage(activePage - 1)}
                  >
                    <ChevronRight className="previous-page-icon" size={16} />
                  </button>
                )}
                <span role="status" aria-live="polite">
                  {activePage + 1} / {total}
                </span>
                {total > 1 && (
                  <button
                    type="button"
                    aria-label={tr("Следующая страница")}
                    disabled={activePage >= pages.length - 1}
                    onClick={() => setActivePage(activePage + 1)}
                  >
                    <ChevronRight size={16} />
                  </button>
                )}
              </nav>
            )}
          </>
        )}
      </div>
    );
  },
);
export default PDFPreview;
