import { L, tr } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { Mic, Square, Upload } from "./WorkspaceIcons";
import { medicalApi } from "./api";
import { Button } from "./ui";
import type { Features } from "./medical";

type Props = {
  features: Features | null;
  disabled: boolean;
  onUse: (text: string) => Promise<void>;
  onDirty: (dirty: boolean) => void;
};
export default function AudioInput({
  features,
  disabled,
  onUse,
  onDirty,
}: Props) {
  const [result, setResult] = useState("");
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const active = useRef(true);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);
  useEffect(() => {
    onDirty(Boolean(result) || recording);
  }, [result, recording, onDirty]);
  async function transcribe(file: File) {
    if (file.size > 25 * 1024 * 1024) {
      setError("Аудио должно быть не больше 25 МБ");
      return;
    }
    setBusy(true);
    setError("");
    setWarning("");
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await medicalApi<{
        transcript: string;
        warning: string | null;
      }>("/transcribe", "POST", form);
      if (active.current) {
        setResult(response.transcript);
        setWarning(response.warning || "");
      }
    } catch (error) {
      if (active.current) setError((error as Error).message);
    } finally {
      if (active.current) setBusy(false);
    }
  }
  async function start() {
    setError("");
    setBusy(true);
    try {
      if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      )
        throw new Error(
          "Запись недоступна в этом браузере. Загрузите аудиофайл.",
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
      capture.ondataavailable = (event) => {
        total += event.data.size;
        if (total > 25 * 1024 * 1024) {
          oversized = true;
          if (capture.state === "recording") capture.stop();
        } else chunks.push(event.data);
      };
      capture.onstop = () => {
        media.getTracks().forEach((track) => track.stop());
        if (!active.current) return;
        setRecording(false);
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
      stream.current?.getTracks().forEach((track) => track.stop());
      setError((error as Error).message);
    } finally {
      if (active.current) setBusy(false);
    }
  }
  return (
    <section className="medical-audio" aria-label={tr("Аудио разговора")}>
      <div className="button-row">
        <Button
          disabled={disabled || busy || recording || !features?.audio}
          onClick={() => input.current?.click()}
        >
          <Upload size={16} />
          <L text="Загрузить аудио" />
        </Button>
        {recording ? (
          <Button onClick={() => recorder.current?.stop()}>
            <Square size={16} />
            <L text="Остановить запись" />
          </Button>
        ) : (
          <Button
            disabled={disabled || busy || recording || !features?.audio}
            onClick={start}
          >
            <Mic size={16} />
            <L text="Записать разговор" />
          </Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept=".webm,.wav,.mp3,.m4a,.ogg"
        hidden
        aria-label={tr("Аудиофайл разговора")}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void transcribe(file);
        }}
      />
      {!features?.audio && (
        <p className="hint">
          <L text="Распознавание аудио недоступно на сервере. Можно добавить текст вручную." />
        </p>
      )}
      {features?.audio && (
        <p className="hint">
          <L text="До 25 МБ." />{" "}
          {features.diarization
            ? tr("Разделение голосов включено.")
            : tr(
                "Разделение голосов не настроено; роли можно проверить вручную.",
              )}
        </p>
      )}
      {busy && (
        <p role="status">
          <L text="Распознаём разговор. При первом запуске загружается модель…" />
        </p>
      )}
      {warning && <p role="status">{warning}</p>}
      {error && <p role="alert">{tr(error)}</p>}
      {result && (
        <>
          <label>
            <L text="Расшифровка аудио" />
            <textarea
              aria-label={tr("Расшифровка аудио")}
              rows={6}
              value={result}
              onChange={(event) => setResult(event.target.value)}
            />
          </label>
          <p className="hint">
            <L text="Проверьте текст. Применение заменит сохранённый текст этого приёма." />
          </p>
          <div className="button-row">
            <Button
              disabled={disabled || busy || recording}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await onUse(result);
                  setResult("");
                } catch (error) {
                  setError((error as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <L text="Использовать расшифровку" />
            </Button>
            <Button disabled={busy} onClick={() => setResult("")}>
              <L text="Отменить расшифровку" />
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
