import type { VoiceActivity } from "./VoiceSession";
import { tr } from "./i18n";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { api } from "./api";
import {
  OrderedAudioQueue,
  SpeechChunker,
  wavBuffer,
  type AudioChunk,
} from "./live-audio";
import { startPcmCapture, type PcmCapture } from "./pcm-capture";
import type { AsrResult, Features } from "./medical";

export type AudioControls = { toggle: () => void; finish: () => Promise<void> };
type Props = {
  controlRef?: Ref<AudioControls>;
  encounterId: string;
  inputVersion: number;
  offsetMs?: number;
  profileId: string;
  features: Features | null;
  disabled: boolean;
  onUse: (result: AsrResult) => Promise<number>;
  onDirty: (dirty: boolean) => void;
  onActivity?: (activity: VoiceActivity) => void;
};
type PendingChunk = {
  buffer: ArrayBuffer;
  sampleRate: number;
  duration: number;
  offsetMs: number;
  form?: FormData;
  result?: AsrResult;
};

export default function AudioInput(props: Props) {
  const { controlRef, onDirty, onActivity } = props;
  const latest = useRef(props);
  latest.current = props;
  const version = useRef(props.inputVersion);
  version.current = Math.max(version.current, props.inputVersion);
  const active = useRef(true);
  const generation = useRef(0);
  const capture = useRef<PcmCapture | null>(null);
  const chunker = useRef<SpeechChunker | null>(null);
  const stopping = useRef<Promise<void> | null>(null);
  const pumping = useRef<Promise<void> | null>(null);
  const controller = useRef<AbortController | null>(null);
  const paused = useRef(false);
  const streamProfile = useRef(props.profileId);
  const baseOffset = useRef(0);
  const lastError = useRef("");
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [pending, setPending] = useState(0);
  const [level, setLevel] = useState(0);
  const queueRef = useRef<OrderedAudioQueue<PendingChunk> | null>(null);
  if (!queueRef.current)
    queueRef.current = new OrderedAudioQueue<PendingChunk>(
      apply,
      () => active.current && !paused.current && !latest.current.disabled,
      () => {
        if (active.current) setPending(queueRef.current!.items.length);
      },
    );
  const queue = queueRef.current;

  async function apply(item: PendingChunk) {
    setProcessing(true);
    try {
      if (!item.form) {
        const form = new FormData();
        form.append(
          "file",
          new File([item.buffer], "conversation.wav", { type: "audio/wav" }),
        );
        form.append("input_version", String(version.current));
        form.append("request_id", crypto.randomUUID());
        form.append("profile_id", streamProfile.current);
        form.append("realtime", "true");
        form.append("offset_ms", String(item.offsetMs));
        item.form = form;
      }
      if (!item.result) {
        const abort = new AbortController();
        controller.current = abort;
        const timer = setTimeout(() => abort.abort(), 90000);
        try {
          item.result = await api<AsrResult>(
            `/encounters/${latest.current.encounterId}/asr`,
            "POST",
            item.form,
            { signal: abort.signal },
          );
        } finally {
          clearTimeout(timer);
          controller.current = null;
        }
      }
      if (!active.current) throw new Error("Запись закрыта.");
      // The same UUID and append request survive failed responses. No duplicate text.
      if (item.result.segments.length)
        version.current = await latest.current.onUse(item.result);
      if (item.result.warning) setWarning(item.result.warning);
    } finally {
      if (active.current) setProcessing(false);
    }
  }
  async function stopCapture() {
    if (stopping.current) return stopping.current;
    const current = capture.current;
    if (!current) return;
    stopping.current = (async () => {
      try {
        await current.stop();
      } catch (e) {
        if (active.current) setWarning((e as Error).message);
      } finally {
        chunker.current?.flush();
        chunker.current = null;
        capture.current = null;
        if (active.current) {
          setRecording(false);
          setLevel(0);
        }
      }
    })().finally(() => {
      stopping.current = null;
    });
    return stopping.current;
  }
  function pump(): Promise<void> {
    if (pumping.current) return pumping.current;
    if (!active.current || paused.current || latest.current.disabled)
      return Promise.resolve();
    pumping.current = queue
      .drain()
      .catch(async (e) => {
        paused.current = true;
        lastError.current = (e as Error).message;
        if (active.current) setError(lastError.current);
        // Stop accepting more audio on failure; keep failed and later chunks in order.
        await stopCapture();
      })
      .finally(() => {
        pumping.current = null;
      });
    return pumping.current;
  }
  function enqueue(chunk: AudioChunk) {
    if (!active.current) return;
    queue.add({
      buffer: wavBuffer(chunk),
      sampleRate: chunk.sampleRate,
      duration: chunk.samples.length / chunk.sampleRate,
      offsetMs: baseOffset.current + chunk.startMs,
    });
    if (queue.items.reduce((total, item) => total + item.duration, 0) >= 60) {
      setWarning(
        "Запись приостановлена: распознавание отстаёт. Уже записанные фрагменты продолжают сохраняться.",
      );
      void stopCapture();
    }
    void pump();
  }
  async function finish() {
    // Cancel a still-pending permission request without starting a late recording.
    if (!capture.current) generation.current++;
    setRequesting(false);
    await stopCapture();
    generation.current++;
    paused.current = false;
    setError("");
    lastError.current = "";
    await pump();
    if (queue.items.length)
      throw new Error(
        lastError.current ||
          "Сначала сохраните правки и дождитесь сохранения речи.",
      );
  }
  async function start() {
    if (requesting || capture.current || stopping.current || queue.items.length)
      return;
    if (!latest.current.features?.audio) {
      setError(
        "Распознавание аудио недоступно на сервере. Можно добавить текст вручную.",
      );
      return;
    }
    const token = ++generation.current;
    paused.current = false;
    streamProfile.current = latest.current.profileId;
    baseOffset.current = latest.current.offsetMs || 0;
    chunker.current = null;
    setRequesting(true);
    setError("");
    setWarning("");
    lastError.current = "";
    void api("/asr/prepare", "POST").catch(() => {});
    try {
      const current = await startPcmCapture(
        (samples, sampleRate) => {
          if (!active.current || token !== generation.current) return;
          if (!chunker.current)
            chunker.current = new SpeechChunker(sampleRate, enqueue);
          chunker.current.push(samples);
          let energy = 0;
          for (const sample of samples) energy += sample * sample;
          const next = Math.min(1, Math.sqrt(energy / samples.length) * 5);
          setLevel((before) => before * 0.5 + next * 0.5);
        },
        () => {
          if (active.current) {
            setWarning(
              "Микрофон или браузер прервал запись. Полученная речь сохраняется; проверьте последний фрагмент перед продолжением.",
            );
            void stopCapture().then(() => pump());
          }
        },
        () => !active.current || token !== generation.current,
      );
      if (!active.current || token !== generation.current) {
        await current.stop();
        return;
      }
      capture.current = current;
      setRecording(true);
    } catch (e) {
      if (active.current && token === generation.current)
        setError((e as Error).message);
    } finally {
      if (active.current && token === generation.current) setRequesting(false);
    }
  }
  useImperativeHandle(controlRef, () => ({
    toggle() {
      if (capture.current) {
        void stopCapture().then(() => pump());
        return;
      }
      if (latest.current.disabled || requesting || stopping.current) return;
      if (queue.items.length) {
        paused.current = false;
        setError("");
        lastError.current = "";
        void pump();
        return;
      }
      void start();
    },
    finish,
  }));
  useEffect(() => {
    if (!props.disabled) void pump();
  }, [props.disabled]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      generation.current++;
      controller.current?.abort();
      void stopCapture();
    };
  }, []);
  useEffect(() => {
    onDirty(recording || requesting || pending > 0 || processing);
  }, [recording, requesting, pending, processing, onDirty]);
  useEffect(() => {
    onActivity?.({
      phase: recording
        ? "recording"
        : requesting
          ? "requesting"
          : processing || (pending > 0 && !error)
            ? "transcribing"
            : error
              ? "error"
              : "idle",
      level,
      pending,
      processing,
      waitingForEdits: props.disabled && pending > 0,
      message: error || warning,
    });
  }, [
    recording,
    requesting,
    processing,
    pending,
    error,
    warning,
    level,
    props.disabled,
    onActivity,
  ]);
  async function downloadPending() {
    // Every queued WAV has the same AudioContext rate; concatenate PCM, not headers.
    const items = [...queue.items];
    if (!items.length) return;
    const samples = new Float32Array(
      items.reduce(
        (total, item) => total + (item.buffer.byteLength - 44) / 2,
        0,
      ),
    );
    let offset = 0;
    for (const item of items) {
      const view = new DataView(item.buffer);
      for (let i = 44; i < item.buffer.byteLength; i += 2)
        samples[offset++] = view.getInt16(i, true) / 32768;
    }
    const url = URL.createObjectURL(
      new Blob(
        [wavBuffer({ samples, sampleRate: items[0].sampleRate, startMs: 0 })],
        { type: "audio/wav" },
      ),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "unsaved-conversation.wav";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="medical-audio" aria-label={tr("Аудио разговора")}>
      {warning && <p role="status">{tr(warning)}</p>}
      {error && (
        <p role="alert">
          {tr(error)}{" "}
          {pending > 0 &&
            tr(
              "Необработанные фрагменты сохранены в этой вкладке. Не перезагружайте её.",
            )}
        </p>
      )}
      {error && pending > 0 && (
        <div className="live-audio-recovery">
          <button
            type="button"
            className="button"
            disabled={processing || props.disabled}
            onClick={() => {
              paused.current = false;
              setError("");
              lastError.current = "";
              void pump();
            }}
          >
            {tr("Повторить сохранение")}
          </button>
          <button
            type="button"
            className="button ghost"
            onClick={() => void downloadPending()}
          >
            {tr("Скачать несохранённую запись")}
          </button>
        </div>
      )}
    </section>
  );
}
