import { L } from "./i18n";
import { tr } from "./i18n";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Loader2, AlertCircle, ChevronRight } from "./WorkspaceIcons";
import PDFField from "./PDFField";
import { PaperFieldInk, paperText, type PaperMetric } from "./PaperFieldInk";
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
  pendingReview?: boolean;
  suggestedValue?: string;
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
    pageIndex?: number;
    onPageChange?: (i: number) => void;
    onZoom?: () => void;
    onReady: (v: boolean) => void;
    overlays?: PDFOverlay[];
    documentLabel?: string;
    quiet?: boolean;
    paperMetrics?: Record<string, PaperMetric>;
    inlineFit?: boolean;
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
      pageIndex,
      onPageChange,
      onZoom,
      onReady,
      overlays,
      selectedField,
      onSelectField,
      onAddField,
      editFields = false,
      fieldsDisabled = false,
      layoutMode = false,
      onChangeFieldValue,
      onChangeFieldBox,
      documentLabel = "пустой бланк",
      quiet = false,
      paperMetrics,
      inlineFit = false,
    },
    ref,
  ) => {
    const [retry, setRetry] = useState(0);
    const [pages, setPages] = useState<PageImage[]>([]),
      [error, setError] = useState(""),
      [printError, setPrintError] = useState(false),
      [total, setTotal] = useState(0);
    const printFrame = useRef<HTMLIFrameElement | null>(null);
    const viewportRef = useRef<HTMLDivElement>(null);
    const pendingFocus = useRef<string | null>(null);
    const lazyObserver = useRef<IntersectionObserver | null>(null);
    const [localPage, setLocalPage] = useState(0);
    const activePage = pageIndex ?? localPage;
    function setActivePage(i: number) {
      if (onPageChange) onPageChange(i);
      else setLocalPage(i);
    }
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
    }, [activePage, overlays, pages]);
    useEffect(() => {
      let disposed = false;
      let task: any;
      const urls: string[] = [];
      setPages([]);
      setLocalPage(0);
      setError("");
      setPrintError(false);
      setTotal(0);
      onReady(false);
      (async () => {
        const pdfjs = await import("pdfjs-dist");
        if (disposed) return;
        if (!pdfjs.GlobalWorkerOptions) throw new Error(tr("Не удалось открыть PDF"));
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        task = pdfjs.getDocument({
          url,
          wasmUrl: "/pdfjs/wasm/",
          withCredentials: true,
        });
        const pdf = await task.promise;
        if (disposed) return;
        setTotal(pdf.numPages);
        const raster = async (index: number): Promise<PageImage | undefined> => {
          if (disposed) return;
          const page = await pdf.getPage(index + 1);
          if (disposed) return;
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: 2 });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          try {
            await page.render({canvas, canvasContext: canvas.getContext("2d")!, viewport}).promise;
            const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
              (v) => v ? resolve(v) : reject(new Error("Не удалось показать страницу")), "image/png"));
            if (disposed) return;
            const imageUrl = URL.createObjectURL(blob);
            urls.push(imageUrl);
            return {url: imageUrl, width: base.width, height: base.height};
          } finally { canvas.width=0; canvas.height=0; page.cleanup(); }
        };
        if (quiet && pdf.numPages > 2 && typeof IntersectionObserver !== "undefined") {
          // The visit reader never prints these preview tiles. Preserve the exact geometry
          // of every page, but rasterise only sheets approaching the visible viewport.
          const dimensions: PageImage[] = [];
          for (let i=0; i<pdf.numPages; i++) {
            if (disposed) return;
            const page = await pdf.getPage(i+1);
            const view = page.getViewport({scale:1});
            dimensions.push({url:"", width:view.width, height:view.height});
          }
          const queued=new Set<number>();
          let work=Promise.resolve();
          function queue(index:number) {
            if (disposed || queued.has(index)) return;
            queued.add(index);
            work=work.then(async () => {
              const image=await raster(index);
              if (!image || disposed) return;
              setPages(old=>old.map((value,i)=>i===index ? image : value));
              if(index===0) onReady(true);
            }).catch((err)=>{if (!disposed) {setError(err.message || "Не удалось открыть страницу");onReady(false);}});
          }
          if (disposed) return;
          lazyObserver.current=new IntersectionObserver(entries=>entries.forEach(entry=>{
            if(entry.isIntersecting) {
              const node=entry.target as HTMLElement;
              lazyObserver.current?.unobserve(node);
              queue(Number(node.dataset.tilePage));
            }
          }),{rootMargin:"500px 0px"});
          setPages(dimensions);
          queue(0);
        } else {
          for (let i=0; i<pdf.numPages; i++) {
            const image=await raster(i);
            if (!image || disposed) return;
            setPages(old=>[...old,image]);
          }
          if (!disposed) onReady(true);
        }
      })().catch((e) => {
        if (!disposed) {
          setError(e.message || "Не удалось открыть PDF");
          onReady(false);
        }
      });
      return () => {
        disposed = true;
        lazyObserver.current?.disconnect(); lazyObserver.current=null;
        task?.destroy();
        urls.forEach((u) => URL.revokeObjectURL(u));
        printFrame.current?.remove();
        printFrame.current = null;
      };
    }, [url, quiet, retry]);
    useImperativeHandle(
      ref,
      () => ({
        focusField(id: string) {
          const field = overlays?.find((field) => field.id === id);
          if (!field) return;
          pendingFocus.current = id;
          setActivePage(field.page);
          if (quiet) viewportRef.current?.querySelector<HTMLElement>(`[data-tile-page="${field.page}"]`)?.scrollIntoView({block:"nearest"});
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
          if (!pages.length || pages.length !== total || pages.some(p=>!p.url)) return;
          printFrame.current?.remove();
          setPrintError(false);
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
            try {
              const images = Array.from(w.document.images);
              if (images.length !== pages.length) throw new Error("Incomplete print job");
              await Promise.all(images.map(async (img) => {
                await img.decode();
                if (!img.naturalWidth || !img.naturalHeight) throw new Error("Unrenderable page");
              }));
            } catch {
              if (printFrame.current === frame) {
                frame.remove();
                printFrame.current = null;
                setPrintError(true);
                if (previousFocus instanceof HTMLElement) previousFocus.focus();
              }
              return;
            }
            if (!frame.isConnected || printFrame.current !== frame) return;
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
          const perPage = pages.map((p,i)=>`@page sheet${i}{size:${p.width}pt ${p.height}pt;margin:0}.sheet${i}{page:sheet${i};width:${p.width}pt;height:${p.height-.5}pt}`).join("");
          frame.srcdoc = `<!doctype html><html lang="ru"><head><title>Медицинский документ</title><style>@page{size:${first.width}pt ${first.height}pt;margin:0}*{box-sizing:border-box}body{margin:0}img{display:block;object-fit:contain;break-inside:avoid;break-after:page}img:last-child{break-after:auto}${perPage}</style></head><body>${pages.map((p,i) => `<img class="sheet${i}" src="${p.url}" width="${p.width}" height="${p.height}" alt="Страница документа">`).join("")}</body></html>`;
          document.body.appendChild(frame);
        },
      }),
      [pages, total, overlays, onPageChange],
    );
    return (
      <div
        ref={viewportRef}
        className={
          "pdf-preview" +
          (fitPages ? " pdf-document-pages" : "") +
          (zoomed ? " is-zoomed" : "") + (quiet ? " is-quiet-sheet" : "")
        }
        aria-label={quiet ? documentLabel : tr("Просмотр пустого PDF-бланка")}
      >
        {printError && <p className="pdf-preview-message" role="alert"><L text="Не все страницы загрузились для печати. Нажмите «Печать» ещё раз или скачайте PDF." /></p>}
        {error ? (
          <div className="pdf-preview-message" role="alert">
            <AlertCircle size={25} />
            <p>
              <L text="Не удалось показать бланк." />
            </p>
            <small>{tr(error)}</small>
            <button type="button" className="button" onClick={() => setRetry((n) => n + 1)}>
              <L text="Повторить" />
            </button>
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
            ) : !fitPages && !quiet ? (
              <div className="pdf-preview-progress">
                {total} <L text=" стр. · " />
                {documentLabel}
              </div>
            ) : null}
            {pages.map((p, i) =>
              fitPages && i !== activePage ? null : (
                <figure
                  key={url + ":" + i}
                  data-tile-page={i}
                  ref={node=>{if (node && !p.url) lazyObserver.current?.observe(node);}}
                  style={
                    fitPages && zoomed && pageScale > 1
                      ? {
                          width: Math.min(720, fitWidth) * pageScale,
                          maxWidth: "none",
                        }
                      : inlineFit
                        ? { "--inline-page-aspect": p.width / p.height } as CSSProperties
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
                    {p.url ? <img
                      src={p.url}
                      alt={`${tr("Пустой бланк")}, ${tr("Страница")} ${i + 1}`}
                      loading={i ? "lazy" : "eager"}
                      width={p.width}
                      height={p.height}
                    /> : <div className="pdf-page-placeholder" aria-hidden="true"
                      style={{width:"100%",aspectRatio:p.width+"/"+p.height,background:"white"}} />}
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
                    {(!quiet || p.url) && overlays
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
                            quiet={quiet}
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
                            className={`pdf-overlay ${f.kind === "protected" ? "protected" : ""} ${selectedField === f.id ? "selected" : ""} ${f.pendingReview ? "pdf-overlay-review" : ""}`}
                            style={{
                              left: `${f.box.x * 100}%`,
                              top: `${f.box.y * 100}%`,
                              width: `${f.box.width * 100}%`,
                              height: `${f.box.height * 100}%`,
                              fontSize: `${(100 * (f.font_size || 10)) / p.width}cqw`,
                            }}
                            data-underlined={f.kind === "underline" && f.value === true}
                            title={f.label}
                            aria-label={`${tr("Поле")} ${f.label}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectField?.(f.id);
                            }}
                          >
                            {f.kind === "protected"
                              ? "🔒"
                              : f.kind === "underline" ? ""
                              : f.kind === "checkbox"
                                ? f.value
                                  ? "×"
                                  : ""
                                : paperMetrics?.[f.id] && paperText(f).indexOf("\n") < 0
                                  ? <PaperFieldInk field={f} width={p.width} height={p.height} metric={paperMetrics[f.id]}/>
                                  : String(f.value ?? "")}
                          </button>
                        ),
                      )}
                  </div>
                  {!fitPages && !quiet && (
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
