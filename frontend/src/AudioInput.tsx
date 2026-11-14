import { useEffect, useRef, useState } from "react";
import { Mic, Square, Upload } from "./WorkspaceIcons";
import { api } from "./api";
import { Button } from "./ui";
import type { AsrEdit, AsrResult, Features } from "./medical";
import type { Encounter } from "./domain";

type Props = {
  encounterId: string;
  inputVersion: number;
  features: Features | null;
  disabled: boolean;
  onUse: (encounter: Encounter) => void;
  onDirty: (dirty: boolean) => void;
  onApplying: (applying: boolean) => void;
};
export default function AudioInput({
  encounterId,
  inputVersion,
  features,
  disabled,
  onUse,
  onDirty,
  onApplying,
}: Props) {
  const [result, setResult] = useState<AsrResult | null>(null);
  const [saved, setSaved] = useState<
    (AsrResult & { stale: boolean; corrections: AsrEdit[] }) | null
  >(null);
  const [edits, setEdits] = useState<Record<string, AsrEdit>>({});
  const [profile, setProfile] = useState("general");
  const [profiles, setProfiles] = useState<{ id: string; title: string }[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const active = useRef(true);
  const input = useRef<HTMLInputElement>(null);
  const retry = useRef<{ file: File; form: FormData } | null>(null);
  const path = `/encounters/${encounterId}/asr`;
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);
  useEffect(() => {
    let current = true;
    api<{ id: string; title: string }[]>("/asr/profiles")
      .then((entries) => {
        if (current) setProfiles(entries);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    api<typeof saved>(path + "/latest")
      .then((entry) => {
        if (current) setSaved(entry);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [path, inputVersion]);
  useEffect(() => {
    onDirty(Boolean(result) || recording || busy);
  }, [result, recording, busy, onDirty]);
  async function transcribe(file: File) {
    if (file.size > 25 * 1024 * 1024) {
      setError("Аудио должно быть не больше 25 МБ");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (retry.current?.file !== file) {
        const form = new FormData();
        form.append("file", file);
        form.append("profile_id", profile);
        form.append("input_version", String(inputVersion));
        form.append("request_id", crypto.randomUUID());
        retry.current = { file, form };
      }
      const response = await api<AsrResult>(path, "POST", retry.current.form);
      if (active.current) {
        retry.current = null;
        setResult(response);
        setEdits({});
      }
    } catch (error) {
      if (active.current) setError((error as Error).message);
    } finally {
      if (active.current) setBusy(false);
    }
  }
  async function apply() {
    if (!result || disabled || busy || result.input_version !== inputVersion)
      return;
    setBusy(true);
    setApplying(true);
    onApplying(true);
    setError("");
    try {
      const encounter = await api<Encounter>(
        `${path}/${result.request_id}/review`,
        "PUT",
        { input_version: result.input_version, edits: Object.values(edits) },
      );
      if (active.current) {
        setResult(null);
        onUse(encounter);
      }
    } catch (error) {
      if (active.current) setError((error as Error).message);
    } finally {
      if (active.current) {
        setBusy(false);
        setApplying(false);
        onApplying(false);
      }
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
    <section className="medical-audio" aria-label="Аудио разговора">
      {features?.audio && profiles.length > 0 && (
        <label>
          Словарь распознавания
          <select
            value={profile}
            disabled={disabled || busy || recording || !!result}
            onChange={(event) => setProfile(event.target.value)}
          >
            {profiles.map(({ id, title }) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="button-row">
        <Button
          disabled={
            disabled || busy || recording || !!result || !features?.audio
          }
          onClick={() => input.current?.click()}
        >
          <Upload size={16} />
          Загрузить аудио
        </Button>
        {recording ? (
          <Button onClick={() => recorder.current?.stop()}>
            <Square size={16} />
            Остановить запись
          </Button>
        ) : (
          <Button
            disabled={
              disabled || busy || recording || !!result || !features?.audio
            }
            onClick={start}
          >
            <Mic size={16} />
            Записать разговор
          </Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept=".webm,.wav,.mp3,.m4a,.ogg"
        hidden
        aria-label="Аудиофайл разговора"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void transcribe(file);
        }}
      />
      {!features?.audio && (
        <p className="hint">
          Распознавание аудио недоступно на сервере. Можно добавить текст
          вручную.
        </p>
      )}
      {features?.audio && (
        <p className="hint">
          До 25 МБ.{" "}
          {features.diarization
            ? "Разделение голосов включено."
            : "Разделение голосов не настроено; роли можно проверить вручную."}
        </p>
      )}
      {busy && (
        <p role="status">
          {applying
            ? "Сохраняем проверенную расшифровку…"
            : "Расшифровка обрабатывается…"}
        </p>
      )}
      {result?.warning && <p role="status">{result.warning}</p>}
      {error && <p role="alert">{error}</p>}
      {error && retry.current && !result && (
        <Button
          disabled={busy || disabled}
          onClick={() => {
            if (retry.current) void transcribe(retry.current.file);
          }}
        >
          Повторить запрос
        </Button>
      )}
      {saved && !result && (
        <details>
          <summary>Исходное распознавание</summary>
          {saved.stale && (
            <p>Сохранённая версия до последующих правок разговора.</p>
          )}
          {saved.segments.map((segment) => (
            <p key={segment.segment_id} id={`asr-source-${segment.segment_id}`}>
              {segment.speaker} · {segment.raw_text}
            </p>
          ))}
          {saved.corrections.map((edit) => (
            <p key={edit.segment_id}>
              Правка врача · «{edit.new}» · {edit.reason}
            </p>
          ))}
        </details>
      )}
      {result && (
        <>
          {result.segments.map((segment, index) => {
            const edit = edits[segment.segment_id];
            return (
              <div key={segment.segment_id}>
                <label>
                  {segment.speaker} · реплика {index + 1}
                  <textarea
                    rows={2}
                    disabled={busy}
                    value={edit?.new ?? segment.normalized_text}
                    onChange={(event) => {
                      const value = event.target.value;
                      setEdits((previous) => {
                        const next = { ...previous };
                        if (value === segment.normalized_text)
                          delete next[segment.segment_id];
                        else
                          next[segment.segment_id] = {
                            segment_id: segment.segment_id,
                            new: value,
                            reason: edit?.reason ?? "",
                          };
                        return next;
                      });
                    }}
                  />
                </label>
                {segment.clarifications.length > 0 && (
                  <p>
                    Уточнить по записи ·{" "}
                    {segment.clarifications
                      .map((item) => `«${item.quote}»`)
                      .join(", ")}
                  </p>
                )}
                {edit && (
                  <>
                    <p>Исходное распознавание · {segment.raw_text}</p>
                    <label>
                      Основание исправления
                      <input
                        disabled={busy}
                        value={edit.reason}
                        maxLength={300}
                        onChange={(event) =>
                          setEdits({
                            ...edits,
                            [segment.segment_id]: {
                              ...edit,
                              reason: event.target.value,
                            },
                          })
                        }
                      />
                    </label>
                  </>
                )}
              </div>
            );
          })}
          <p className="hint">
            Проверьте текст. Применение заменит сохранённый текст этого приёма.
          </p>
          <div className="button-row">
            <Button
              disabled={
                disabled ||
                busy ||
                recording ||
                result.input_version !== inputVersion ||
                Object.values(edits).some(
                  (edit) => !edit.new.trim() || !edit.reason.trim(),
                )
              }
              onClick={() => void apply()}
            >
              Подтвердить расшифровку
            </Button>
            <Button disabled={busy} onClick={() => setResult(null)}>
              Отменить расшифровку
            </Button>
          </div>
          {result.input_version !== inputVersion && (
            <p role="status">Текст приёма изменился после начала записи.</p>
          )}
        </>
      )}
    </section>
  );
}
