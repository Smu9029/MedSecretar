import type { VoiceActivity } from "./VoiceSession";
import { L, tr } from "./i18n";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { api } from "./api";
import type { AsrResult, Features } from "./medical";

export type AudioControls = { toggle: () => void };
type Props = {
  controlRef?: Ref<AudioControls>;
  encounterId: string;
  inputVersion: number;
  profileId: string;
  features: Features | null;
  disabled: boolean;
  onUse: (result: AsrResult) => Promise<void>;
  onDirty: (dirty: boolean) => void;
  onActivity?: (activity: VoiceActivity) => void;
};
export default function AudioInput({
  encounterId,
  inputVersion,
  profileId,
  features,
  disabled,
  onUse,
  onDirty,
  onActivity,
  controlRef,
}: Props) {
  const [result, setResult] = useState<AsrResult | null>(null);
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [level, setLevel] = useState(0);
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const active = useRef(true);
  const starting = useRef(false);
  const retry = useRef<{ file: File; form: FormData } | null>(null);
  const latestOnUse = useRef(onUse);
  latestOnUse.current = onUse;
  async function saveTranscript(text: AsrResult) {
    setSaving(true);
    setError("");
    try {
      await latestOnUse.current(text);
      if (active.current) setResult(null);
    } catch (error) {
      if (active.current) setError((error as Error).message);
    } finally {
      if (active.current) setSaving(false);
    }
  }
  function releaseMicrophone(media = stream.current) {
    media?.getTracks().forEach((track) => track.stop());
    if (stream.current === media) stream.current = null;
  }
  function stopCapture(capture = recorder.current) {
    try {
      if (capture && capture.state !== "inactive") capture.stop();
    } finally {
      // Release the device immediately, before asynchronous onstop/transcription.
      releaseMicrophone();
    }
  }
  useImperativeHandle(controlRef, () => ({
    toggle() {
      if (recorder.current?.state === "recording") {
        stopCapture();
        return;
      }
      if (
        disabled ||
        recording ||
        busy ||
        saving ||
        requesting ||
        starting.current
      )
        return;
      if (result) {
        void saveTranscript(result);
        return;
      }
      if (retry.current) {
        void transcribe(retry.current.file);
        return;
      }
      if (!features?.audio) {
        setError(
          "Распознавание аудио недоступно на сервере. Можно добавить текст вручную.",
        );
        return;
      }
      void start();
    },
  }));
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      stopCapture();
    };
  }, []);
  useEffect(() => {
    onDirty(Boolean(result) || recording || busy || saving);
  }, [result, recording, busy, saving, onDirty]);
  useEffect(() => {
    onActivity?.({
      phase: recording
        ? "recording"
        : requesting
          ? "requesting"
          : saving
            ? "saving"
            : busy
              ? "transcribing"
              : error
                ? "error"
                : result
                  ? "ready"
                  : "idle",
      level,
    });
  }, [recording, requesting, saving, busy, error, result, level, onActivity]);
  useEffect(() => {
    if (!recording || !stream.current || typeof AudioContext === "undefined")
      return;
    let context: AudioContext | undefined;
    let frame = 0;
    let lastUpdate = 0;
    try {
      context = new AudioContext();
      void context.resume().catch(() => {});
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(stream.current).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const measure = (now: number) => {
        if (now - lastUpdate >= 100) {
          analyser.getByteTimeDomainData(samples);
          let power = 0;
          for (const sample of samples) power += ((sample - 128) / 128) ** 2;
          setLevel(Math.min(1, Math.sqrt(power / samples.length) * 5));
          lastUpdate = now;
        }
        frame = requestAnimationFrame(measure);
      };
      frame = requestAnimationFrame(measure);
    } catch {
      /* Recording remains available when a level meter is unsupported. */
    }
    return () => {
      cancelAnimationFrame(frame);
      void context?.close().catch(() => {});
      setLevel(0);
    };
  }, [recording]);
  async function transcribe(file: File) {
    if (file.size > 25 * 1024 * 1024) {
      setError("Аудио должно быть не больше 25 МБ");
      return;
    }
    setBusy(true);
    setError("");
    setWarning("");
    try {
      if (retry.current?.file !== file) {
        const form = new FormData();
        form.append("file", file);
        form.append("input_version", String(inputVersion));
        form.append("request_id", crypto.randomUUID());
        form.append("profile_id", profileId);
        retry.current = { file, form };
      }
      const response = await api<AsrResult>(
        `/encounters/${encounterId}/asr`,
        "POST",
        retry.current.form,
      );
      if (active.current) {
        retry.current = null;
        setResult(response);
        setWarning(response.warning || "");
        await saveTranscript(response);
      }
    } catch (error) {
      if (active.current) setError((error as Error).message);
    } finally {
      if (active.current) setBusy(false);
    }
  }
  async function start() {
    if (starting.current) return;
    starting.current = true;
    // Prepare cached weights while recording, without delaying microphone access.
    void api("/asr/prepare", "POST").catch(() => {});
    setRequesting(true);
    setError("");
    setBusy(true);
    try {
      if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      )
        throw new Error(
          "Запись недоступна в этом браузере. Проверьте доступ к микрофону.",
        );
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(
        (type) => MediaRecorder.isTypeSupported(type),
      );
      const capture = new MediaRecorder(
        media,
        mime ? { mimeType: mime } : undefined,
      );
      const chunks: Blob[] = [];
      let total = 0;
      let oversized = false;
      let failed = false;
      capture.ondataavailable = (event) => {
        total += event.data.size;
        if (total > 25 * 1024 * 1024) {
          oversized = true;
          stopCapture(capture);
        } else chunks.push(event.data);
      };
      capture.onerror = () => {
        failed = true;
        stopCapture(capture);
        if (active.current) {
          setRecording(false);
          setError("Не удалось продолжить запись. Попробуйте ещё раз.");
        }
      };
      capture.onstop = () => {
        releaseMicrophone(media);
        if (recorder.current === capture) recorder.current = null;
        if (!active.current) return;
        setRecording(false);
        if (failed) return;
        if (oversized) {
          setError("Запись превысила 25 МБ. Запишите более короткий фрагмент.");
          return;
        }
        const suffix = capture.mimeType.includes("mp4") ? "m4a" : "webm";
        void transcribe(
          new File(chunks, `conversation.${suffix}`, {
            type: capture.mimeType,
          }),
        );
      };
      recorder.current = capture;
      capture.start(1000);
      setRecording(true);
    } catch (error) {
      stopCapture();
      if (active.current) {
        setRecording(false);
        setError((error as Error).message);
      }
    } finally {
      starting.current = false;
      if (active.current) {
        setBusy(false);
        setRequesting(false);
      }
    }
  }
  return (
    <section className="medical-audio" aria-label={tr("Аудио разговора")}>
      {warning && <p role="status">{warning}</p>}
      {error && <p role="alert">{tr(error)}</p>}
      {result && error && (
        <label>
          <L text="Расшифровка аудио" />
          <textarea
            aria-label={tr("Расшифровка аудио")}
            rows={6}
            value={result.segments
              .map(
                (segment) => `${segment.speaker}: ${segment.normalized_text}`,
              )
              .join("\n")}
            readOnly
          />
        </label>
      )}
    </section>
  );
}
