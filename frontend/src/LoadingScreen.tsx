import { L, tr } from "./i18n";
import { useEffect, useState } from "react";
import { loadingStage, shuffledLoadingCaptions } from "./loading-state";

export default function LoadingScreen({
  active = true,
  error = "",
  detail = "",
  inline = false,
}: {
  active?: boolean;
  error?: string;
  detail?: string;
  inline?: boolean;
}) {
  const [present, setPresent] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [sequence, setSequence] = useState(shuffledLoadingCaptions);
  const stage = loadingStage(elapsed, sequence);
  const message = error || stage.message;
  const recoverable = Boolean(error) || stage.recovery;
  const stalled = Boolean(error) || stage.stalled;
  const [caption, setCaption] = useState({ current: message, previous: "" });

  useEffect(() => {
    if (active || error) {
      setLeaving(false);
      setElapsed(0);
      setSequence(shuffledLoadingCaptions());
      const started = performance.now();
      const show = setTimeout(() => setPresent(true), error ? 0 : 450);
      const clock = error
        ? undefined
        : setInterval(() => {
            const elapsed = performance.now() - started;
            setElapsed(elapsed);
            if (elapsed >= 30000) clearInterval(clock);
          }, 500);
      return () => {
        clearTimeout(show);
        clearInterval(clock);
      };
    }
    if (present) {
      setLeaving(true);
      const hide = setTimeout(() => {
        setPresent(false);
        setLeaving(false);
      }, 180);
      return () => clearTimeout(hide);
    }
  }, [active, error]);

  useEffect(() => {
    if (caption.current === message) return;
    setCaption({ current: message, previous: caption.current });
    const timer = setTimeout(
      () => setCaption((current) => ({ ...current, previous: "" })),
      240,
    );
    return () => clearTimeout(timer);
  }, [message]);

  if (!present)
    return inline && active ? (
      <div className="rabbit-loading-reserve" aria-busy="true" />
    ) : null;
  return (
    <div
      className={
        "rabbit-loading " +
        (inline ? "is-inline " : "") +
        (leaving ? "is-leaving" : "")
      }
      aria-label={tr("Загрузка")}
      aria-busy={active && !stalled}
      data-stalled={stalled}
    >
      <div className="rabbit-loading-content">
        <div className="rabbit-mark" aria-hidden="true">
          <div className="rabbit-character">
            <i className="rabbit-body" />
            <i className="rabbit-head" />
            <i className="rabbit-ear rabbit-ear-back" />
            <i className="rabbit-ear rabbit-ear-front" />
            <i className="rabbit-tail" />
            <i className="rabbit-foot-back" />
            <i className="rabbit-foot-front" />
            <i className="rabbit-eye" />
          </div>
          <i className="rabbit-shadow" />
        </div>
        <div
          className="rabbit-caption"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {caption.previous && (
            <span className="rabbit-copy-out" aria-hidden="true">
              <L text={caption.previous} />
            </span>
          )}
          <span key={caption.current} className="rabbit-copy-in">
            <L text={caption.current} />
          </span>
        </div>
        <div
          className={"rabbit-recovery " + (recoverable ? "is-visible" : "")}
          aria-hidden={!recoverable}
          inert={!recoverable}
        >
          <div>
            <p>
              {detail ||
                (stalled
                  ? tr("Попробуйте перезагрузить страницу.")
                  : tr("Можно начать заново, если ожидание затянулось."))}
            </p>
            <button type="button" onClick={() => location.reload()}>
              <L text="Перезагрузить" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
