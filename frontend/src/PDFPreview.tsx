import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Loader2, AlertCircle } from "./WorkspaceIcons";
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
};
export type PDFPreviewHandle = { print: () => void };
const PDFPreview = forwardRef<
  PDFPreviewHandle,
  {
    url: string;
    onReady: (v: boolean) => void;
    overlays?: PDFOverlay[];
    documentLabel?: string;
    selectedField?: string;
    onSelectField?: (id: string) => void;
    onAddField?: (page: number, x: number, y: number) => void;
  }
>(
  (
    {
      url,
      onReady,
      overlays,
      selectedField,
      onSelectField,
      onAddField,
      documentLabel = "пустой бланк",
    },
    ref,
  ) => {
    const [pages, setPages] = useState<PageImage[]>([]),
      [error, setError] = useState(""),
      [total, setTotal] = useState(0);
    const printFrame = useRef<HTMLIFrameElement | null>(null);
    useEffect(() => {
      let disposed = false;
      let task: any;
      const urls: string[] = [];
      setPages([]);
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
          frame.srcdoc = `<!doctype html><html lang="ru"><head><title>Медицинский документ</title><style>@page{size:${first.width}pt ${first.height}pt;margin:0}*{box-sizing:border-box}body{margin:0}img{display:block;width:100%;height:auto;break-after:page}img:last-child{break-after:auto}</style></head><body>${pages.map((p) => `<img src="${p.url}" width="${p.width}" height="${p.height}" alt="Страница документа">`).join("")}</body></html>`;
          document.body.appendChild(frame);
        },
      }),
      [pages, total],
    );
    return (
      <div className="pdf-preview" aria-label="Просмотр пустого PDF-бланка">
        {error ? (
          <div className="pdf-preview-message" role="alert">
            <AlertCircle size={25} />
            <p>Не удалось показать бланк.</p>
            <small>{error}</small>
            <p>Скачайте PDF и откройте его на устройстве.</p>
          </div>
        ) : (
          <>
            {pages.length < total || !total ? (
              <div className="pdf-preview-progress" role="status">
                <Loader2 size={16} className="spin" />
                Подготавливаем бланк
                {total ? ` · ${pages.length} из ${total}` : "…"}
              </div>
            ) : (
              <div className="pdf-preview-progress">
                {total} стр. · {documentLabel}
              </div>
            )}
            {pages.map((p, i) => (
              <figure key={p.url}>
                <div
                  className={
                    "pdf-page-surface " + (onAddField ? "adding-field" : "")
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
                    alt={`Пустой бланк, страница ${i + 1}`}
                    loading={i ? "lazy" : "eager"}
                    width={p.width}
                    height={p.height}
                  />
                  {overlays
                    ?.filter((f) => f.page === i)
                    .map((f) => (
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
                        title={f.label}
                        aria-label={`Поле ${f.label}`}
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
                            : String(f.value ?? "")}
                      </button>
                    ))}
                </div>
                <figcaption>
                  Страница {i + 1} из {total}
                </figcaption>
              </figure>
            ))}
          </>
        )}
      </div>
    );
  },
);
export default PDFPreview;
