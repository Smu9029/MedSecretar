import type { VoiceActivity } from "./VoiceSession";
import { tr } from "./i18n";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { api, medicalApi } from "./api";
import AudioInput, { type AudioControls } from "./AudioInput";
import type { MedicalLink, Features } from "./medical";
import type { Encounter } from "./domain";

type Props = {
  audioControlRef?: Ref<AudioControls>;
  profileId: string;
  onApplying: (applying: boolean) => void;
  encounter: Encounter;
  workspaceDirty: boolean;
  onUpdate: (encounter: Encounter) => void;
  onDirty: (dirty: boolean) => void;
  onActivity?: (activity: VoiceActivity) => void;
  onAnalyzing?: (analyzing: boolean) => void;
  onResult?: (result: MedicalLink | null) => void;
};
export default function MedicalAnalysis({
  encounter,
  workspaceDirty,
  onUpdate,
  onDirty,
  onResult,
  onActivity,
  onAnalyzing,
  audioControlRef,
  profileId,
  onApplying,
}: Props) {
  const [features, setFeatures] = useState<Features | null>(null);
  const [analysisError, setAnalysisError] = useState("");
  const audio = useRef<AudioControls | null>(null);
  const snapshot = useRef(encounter);
  if (encounter.input_version >= snapshot.current.input_version)
    snapshot.current = encounter;
  const analysis = useRef<AbortController | null>(null);
  const active = useRef(true);
  const sequence = useRef(0);
  const job = useRef<{ version: number; promise: Promise<void> } | null>(null);
  const callbacks = useRef({ onResult, onAnalyzing });
  callbacks.current = { onResult, onAnalyzing };
  function analyzeNow(): Promise<void> {
    const current = snapshot.current;
    if (job.current?.version === current.input_version)
      return job.current.promise;
    const promise = performAnalysis().finally(() => {
      if (job.current?.promise === promise) job.current = null;
    });
    job.current = { version: current.input_version, promise };
    return promise;
  }
  async function performAnalysis() {
    const current = snapshot.current;
    const id = ++sequence.current;
    analysis.current?.abort();
    const abort = new AbortController();
    analysis.current = abort;
    callbacks.current.onAnalyzing?.(true);
    const timer = setTimeout(() => abort.abort("timeout"), 15000);
    try {
      const next = await api<MedicalLink>(
        `/encounters/${current.id}/medical/preview`,
        "POST",
        { expected_input_version: current.input_version },
        { signal: abort.signal },
      );
      if (
        active.current &&
        sequence.current === id &&
        snapshot.current.input_version === current.input_version
      ) {
        callbacks.current.onResult?.(next);
        setAnalysisError("");
      }
    } catch (e) {
      if (
        (!abort.signal.aborted || abort.signal.reason === "timeout") &&
        active.current &&
        sequence.current === id
      ) {
        setAnalysisError(
          tr("Текст сохранён, но предварительный разбор пока недоступен."),
        );
        throw e;
      }
    } finally {
      clearTimeout(timer);
      if (active.current && sequence.current === id)
        callbacks.current.onAnalyzing?.(false);
    }
  }
  useImperativeHandle(audioControlRef, () => ({
    toggle: () => audio.current?.toggle(),
    async finish() {
      await audio.current?.finish();
      await analyzeNow();
    },
  }));
  useEffect(() => {
    callbacks.current.onResult?.(null);
    if (job.current && job.current.version !== encounter.input_version)
      analysis.current?.abort();
    const timer = setTimeout(() => {
      void analyzeNow().catch(() => {});
    }, 600);
    return () => {
      clearTimeout(timer);
    };
  }, [encounter.id, encounter.input_version]);
  useEffect(() => {
    active.current = true;
    medicalApi<Features>("/features")
      .then((next) => {
        if (active.current) setFeatures(next);
      })
      .catch(() => {});
    return () => {
      active.current = false;
      analysis.current?.abort();
    };
  }, []);
  const activity = useCallback(
    (next: VoiceActivity) =>
      onActivity?.({ ...next, message: next.message || analysisError }),
    [onActivity, analysisError],
  );
  return (
    <div className="medical-body">
      <AudioInput
        controlRef={audio}
        encounterId={encounter.id}
        inputVersion={encounter.input_version}
        offsetMs={Math.max(
          0,
          ...encounter.transcript.map((segment) => segment.end_ms || 0),
        )}
        profileId={profileId}
        features={features}
        disabled={workspaceDirty || encounter.status === "completed"}
        onDirty={onDirty}
        onActivity={activity}
        onUse={async (result) => {
          if (workspaceDirty)
            throw new Error(tr("Сначала сохраните правки текста и карточки."));
          onApplying(true);
          const abort = new AbortController();
          const timer = setTimeout(() => abort.abort(), 30000);
          try {
            const updated = await api<Encounter>(
              `/encounters/${encounter.id}/asr/${result.request_id}/review`,
              "PUT",
              {
                input_version: result.input_version,
                edits: [],
                mode: "append",
                confirmed: false,
              },
              { signal: abort.signal },
            );
            snapshot.current = updated;
            onUpdate(updated);
            return updated.input_version;
          } finally {
            clearTimeout(timer);
            onApplying(false);
          }
        }}
      />
      {analysisError && (
        <div className="live-preview-error">
          <p role="alert">{analysisError}</p>
          <button
            type="button"
            className="button ghost"
            onClick={() => void analyzeNow().catch(() => {})}
          >
            {tr("Повторить разбор")}
          </button>
        </div>
      )}
    </div>
  );
}
