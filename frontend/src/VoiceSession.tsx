import { AudioWave } from "./WorkspaceIcons";
import { createPortal } from "react-dom";
import { useEffect, useId, useState, type ReactNode } from "react";
export type VoiceActivity = {
  phase: "idle" | "requesting" | "recording" | "transcribing" | "saving" | "ready" | "error";
  level: number;
};
export function VoiceSession({ activity, analyzing, english, children, panelHost,
  hiddenTrigger = false, detachedTrigger = false, disabled = false, onToggle,
}: {
  activity: VoiceActivity;
  analyzing: boolean;
  english: boolean;
  children: ReactNode;
  panelHost: HTMLElement | null;
  hiddenTrigger?: boolean;
  detachedTrigger?: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  const id = useId();
  const phase = analyzing ? "analyzing" : activity.phase;
  const recording = activity.phase === "recording";
  const working = ["requesting", "transcribing", "saving", "analyzing"].includes(phase);
  const review = activity.phase === "ready" || activity.phase === "error";
  const fallback = recording && (hiddenTrigger || detachedTrigger);
  const [notice, setNotice] = useState(false);
  useEffect(() => {
    setNotice(phase !== "idle");
    const timer = window.setTimeout(() => setNotice(false), 2000);
    return () => window.clearTimeout(timer);
  }, [phase]);
  const labels = english ? {
    idle: "Start recording", requesting: "Connecting microphone", recording: "Recording started",
    transcribing: "Transcribing", analyzing: "Analysing text", saving: "Saving transcript",
    ready: "Transcript ready", error: "Retry",
  } : {
    idle: "Начать запись", requesting: "Подключаем микрофон", recording: "Запись началась",
    transcribing: "Распознаём речь", analyzing: "Разбираем текст", saving: "Сохраняем текст",
    ready: "Расшифровка готова", error: "Повторить",
  };
  const control = (
    <div className="voice-direct-control">
      <button type="button" className="voice-session-trigger"
        aria-label={recording ? english ? "Stop recording" : "Остановить запись" : labels[phase]}
        aria-pressed={recording}
        aria-controls={id}
        disabled={!recording && (working || disabled || activity.phase === "ready")}
        onClick={onToggle}>
        <span className="voice-reel" aria-hidden="true">
          <span className="voice-reel-engraving"><AudioWave size={28} /></span>
          <span className="voice-reel-wave"><span /><span /><span /><span /><span /></span>
        </span>
      </button>
      <span className="voice-session-notice" data-visible={notice} aria-hidden="true">{phase === "idle" ? "" : labels[phase]}</span>
      <span className="sr-only" role="status">{labels[phase]}</span>
    </div>
  );
  const sessionStyle = { "--voice-level": activity.level } as React.CSSProperties;
  return <>
    <div className="voice-sidebar-launcher" data-hidden={hiddenTrigger} inert={hiddenTrigger}>
      <div className="voice-sidebar-launcher-inner">
        <section className="voice-session" data-phase={phase} data-open={recording || working} style={sessionStyle}>
          {control}
        </section>
      </div>
    </div>
    {panelHost && createPortal(
      <section className="voice-session voice-session-panel" data-phase={phase} data-open={review || fallback} style={sessionStyle}>
        {fallback && <div className="voice-stop-fallback">{control}</div>}
        <div className="voice-session-reveal" inert={!review}>
          <div className="voice-session-inner" id={id} hidden={!review}>{children}</div>
        </div>
      </section>, panelHost,
    )}
  </>;
}
