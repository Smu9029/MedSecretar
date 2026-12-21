import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { api, ApiError } from "./api";
import type { Encounter, Segment } from "./domain";

function sameTranscript(a: Segment[], b: Segment[]) {
  return a.length === b.length && a.every((row, i) => {
    const other = b[i];
    return row.speaker === other.speaker && row.text === other.text && row.time === other.time &&
      row.segment_id === other.segment_id && row.start_ms === other.start_ms && row.end_ms === other.end_ms;
  });
}

export function useTranscriptAutosave(
  encounter: Encounter,
  setEncounter: Dispatch<SetStateAction<Encounter | null>>,
  blocked: boolean,
) {
  const [segments, setSegments] = useState(encounter.transcript);
  const [textDirty, setTextDirty] = useState(false);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const draft = useRef(encounter.transcript);
  const saved = useRef(encounter);
  const dirty = useRef(false);
  const pending = useRef<Promise<Encounter> | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useLayoutEffect(() => {
    if (dirty.current || encounter.input_version < saved.current.input_version) return;
    saved.current = encounter;
    if (!sameTranscript(draft.current, encounter.transcript)) {
      draft.current = encounter.transcript;
      setSegments(encounter.transcript);
    }
  }, [encounter]);

  const editTranscript = useCallback((edit: (current: Segment[]) => Segment[]) => {
    const next = edit(draft.current);
    if (sameTranscript(next, draft.current)) return;
    draft.current = next;
    dirty.current = true;
    setSegments(next);
    setTextDirty(true);
    setError(null);
  }, []);

  const saveText = useCallback(async () => {
    if (pending.current) return pending.current;
    if (!dirty.current) return saved.current;
    const run = async () => {
      try {
        setError(null);
        while (dirty.current && mounted.current) {
          const base = saved.current;
          const snapshot = draft.current;
          const path = "/encounters/" + base.id;
          const put = (version: number) => api<Encounter>(path + "/transcript", "PUT", {
            segments: snapshot, expected_version: version,
          });
          let next: Encounter;
          try {
            next = await put(base.input_version);
          } catch (error) {
            if (!(error instanceof ApiError) || ![0, 409, 500, 502, 503, 504].includes(error.status)) throw error;
            if (error.status !== 409) await new Promise(resolve => setTimeout(resolve, 900));
            if (!mounted.current) throw error;
            const server = await api<Encounter>(path);
            if (sameTranscript(snapshot, server.transcript)) next = server;
            else if (sameTranscript(base.transcript, server.transcript)) next = await put(server.input_version);
            else throw new ApiError(409, "Текст изменён в другом окне.");
          }
          saved.current = next;
          if (!mounted.current) return next;
          setEncounter(current =>
            !current || current.id !== next.id || current.input_version > next.input_version ? current : {
              ...current,
              transcript: next.transcript,
              input_version: next.input_version,
              analysis_stale: Boolean(current.analysis && current.analysis.input_version !== next.input_version),
            },
          );
          if (sameTranscript(draft.current, snapshot)) {
            dirty.current = false;
            draft.current = next.transcript;
            setSegments(next.transcript);
            setTextDirty(false);
          }
        }
        return saved.current;
      } catch (failure) {
        const error = failure instanceof Error ? failure : new Error(String(failure));
        if (mounted.current) setError(error);
        throw error;
      }
    };
    const job = run();
    pending.current = job;
    try {
      return await job;
    } finally {
      if (pending.current === job) pending.current = null;
    }
  }, [setEncounter]);

  useEffect(() => {
    if (!textDirty || blocked || error) return;
    const timer = setTimeout(() => { void saveText().catch(() => undefined); }, 650);
    return () => clearTimeout(timer);
  }, [segments, textDirty, blocked, error, saveText]);

  return { segments, editTranscript, textDirty, saveText, error };
}
