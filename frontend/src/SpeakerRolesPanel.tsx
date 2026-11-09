import { L, tr } from "./i18n";
import {
  roleNames,
  type SpeakerAssignment,
  type SpeakerRole,
  type SpeakerRoles,
} from "./speakers";

type Props = {
  speakers: { label: string; sample: string }[];
  assignments: SpeakerRoles;
  onChange: (label: string, assignment: SpeakerAssignment) => void;
  onAnalyze: () => void;
  busy: boolean;
  analyzing: boolean;
  readOnly: boolean;
  modelConfigured: boolean;
  warning: string;
  dirty: boolean;
  onSave: () => void;
};

export default function SpeakerRolesPanel(props: Props) {
  if (!props.speakers.length) return null;
  const pending = props.speakers.some(
    ({ label }) => !props.assignments[label]?.confirmed,
  );
  return (
    <section
      className="speaker-roles"
      aria-label={tr("Роли участников разговора")}
    >
      <div className="speaker-roles-heading">
        <h3>
          <L text="Кто участвует в разговоре" />
        </h3>
        {!props.readOnly && (
          <button
            className="secondary"
            disabled={props.busy || !props.modelConfigured || !pending}
            onClick={props.onAnalyze}
          >
            {props.analyzing
              ? tr("Модель определяет роли…")
              : tr("Предложить роли (ML)")}
          </button>
        )}
      </div>
      <p className="helper">
        {props.readOnly
          ? tr("Сохранённое распределение ролей участников.")
          : tr(
              "Проверьте роль каждого голоса. Предложение модели начнёт применяться после вашего подтверждения. Неясную роль можно оставить неопределённой.",
            )}
      </p>
      {!props.readOnly && !props.modelConfigured && (
        <p className="helper">
          <L text="Локальная модель не настроена. Роли можно выбрать вручную." />
        </p>
      )}
      {props.warning && (
        <p className="role-warning" role="status">
          {props.warning}
        </p>
      )}
      <div className="speaker-rows">
        {props.speakers.map(({ label, sample }) => {
          const assignment = props.assignments[label];
          if (!assignment) return null;
          return (
            <div className="speaker-row" key={label}>
              <div className="speaker-row-heading">
                <strong>{label}</strong>
                <span className="speaker-review-state">
                  {assignment.confirmed
                    ? tr("Подтверждено")
                    : assignment.origin === "model"
                      ? tr("Предложение модели")
                      : tr("Требует проверки")}
                </span>
              </div>
              {sample && (
                <p className="speaker-sample">
                  «{sample.length > 140 ? sample.slice(0, 140) + "…" : sample}»
                </p>
              )}
              <label className="speaker-role-select">
                <L text="Роль" />
                <select
                  aria-label={`${tr("Роль:")} ${label}`}
                  value={assignment.role}
                  disabled={props.busy || props.readOnly}
                  onChange={(event) =>
                    props.onChange(label, {
                      role: event.target.value as SpeakerRole,
                      evidence: [],
                      confirmed: false,
                      origin: "manual",
                    })
                  }
                >
                  {Object.entries(roleNames).map(([role, name]) => (
                    <option key={role} value={role}>
                      {tr(name)}
                    </option>
                  ))}
                </select>
              </label>
              {assignment.evidence.length > 0 && (
                <div className="speaker-evidence">
                  <span>
                    <L text="Фразы-основания" />
                  </span>
                  {assignment.evidence.map((quote, index) => (
                    <blockquote key={index}>{quote}</blockquote>
                  ))}
                </div>
              )}
              {!props.readOnly && (
                <label className="speaker-confirm">
                  <input
                    type="checkbox"
                    aria-label={`${tr("Подтвердить роль:")} ${label}`}
                    checked={assignment.confirmed}
                    disabled={props.busy}
                    onChange={(event) =>
                      props.onChange(label, {
                        ...assignment,
                        confirmed: event.target.checked,
                      })
                    }
                  />
                  <L text="Роль проверена" />
                  {assignment.role === "unknown"
                    ? tr(", оставляю неопределённой")
                    : ""}
                </label>
              )}
            </div>
          );
        })}
      </div>
      {props.dirty && !props.readOnly && (
        <div className="role-save">
          <p className="helper">
            <L text="Роли изменены. Сохраните их, чтобы обновить подписи фактов." />
          </p>
          <button
            className="secondary"
            disabled={props.busy}
            onClick={props.onSave}
          >
            <L text="Сохранить роли" />
          </button>
        </div>
      )}
    </section>
  );
}
