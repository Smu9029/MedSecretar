import { useEffect, useRef, useState } from 'react'
import SpeakerRolesPanel from './SpeakerRolesPanel'
import { defaultRoles, roleNames, sameRoles, transcriptSpeakers, type RoleAnalysis, type SpeakerRoles } from './speakers'

type Field = 'complaints' | 'duration' | 'temperature' | 'medications' | 'anamnesis'
type Fact = { value: string; source: string; speaker: 'doctor' | 'patient' | 'unknown'; speaker_label?: string | null; edited: boolean }
type Draft = Record<Field, Fact[]>
type Encounter = { id: number; version: number; extraction_mode: string; extraction_model: string | null; extraction_warning: string | null; transcript: string; speaker_roles: SpeakerRoles; draft: Draft; confirmed: Draft | null; status: 'draft' | 'confirmed'; confirmed_at: string | null }
type Features = { audio: boolean; diarization: boolean; llm: boolean; roles_model?: boolean; diarization_status?: 'configured' | 'requires_token' | 'not_installed' }

const fields: { key: Field; title: string; hint: string }[] = [
  { key: 'complaints', title: 'Жалобы', hint: 'Проверьте симптом и роль говорящего' },
  { key: 'duration', title: 'Длительность', hint: 'Когда начались симптомы' },
  { key: 'temperature', title: 'Температура', hint: 'Указанные значения' },
  { key: 'medications', title: 'Препараты', hint: 'Упомянутые лекарства' },
  { key: 'anamnesis', title: 'Анамнез', hint: 'Важные сведения из беседы' },
]

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options)
  if (!response.ok) {
    let message = `Ошибка ${response.status}`
    try { const data = await response.json(); message = typeof data.detail === 'string' ? data.detail : message } catch { /* response has no JSON */ }
    throw new Error(message)
  }
  return response.status === 204 ? undefined as T : response.json()
}

export default function App() {
  const [transcript, setTranscript] = useState('')
  const [encounter, setEncounter] = useState<Encounter | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [recording, setRecording] = useState(false)
  const [history, setHistory] = useState<Encounter[]>([])
  const [features, setFeatures] = useState<Features | null>(null)
  const [speakerRoles, setSpeakerRoles] = useState<SpeakerRoles>({})
  const [roleWarning, setRoleWarning] = useState('')
  const [analyzingRoles, setAnalyzingRoles] = useState(false)
  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const upload = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    void api<Encounter[]>('/api/encounters').then(setHistory).catch(() => setError('Не удалось загрузить историю приёмов'))
    void api<Features>('/api/features').then(setFeatures).catch(() => setFeatures({ audio: false, diarization: false, llm: false }))
  }, [])

  async function refreshHistory() { setHistory(await api<Encounter[]>('/api/encounters')) }

  const hasUnsavedChanges = !!encounter && (
    JSON.stringify(draft) !== JSON.stringify(encounter.confirmed ?? encounter.draft) ||
    !sameRoles(speakerRoles, { ...defaultRoles(transcript), ...encounter.speaker_roles })
  )

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (hasUnsavedChanges || recording) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsavedChanges, recording])

  function mayLeave() { return !hasUnsavedChanges || window.confirm('Есть несохранённые изменения. Покинуть запись без сохранения?') }

  function selectEncounter(item: Encounter) {
    if (!mayLeave()) return
    setEncounter(item); setDraft(item.confirmed ?? item.draft); setTranscript(item.transcript); setError('')
    setSpeakerRoles({ ...defaultRoles(item.transcript), ...item.speaker_roles }); setRoleWarning('')
  }

  function startNew() { if (!mayLeave()) return; setEncounter(null); setDraft(null); setTranscript(''); setError(''); setSpeakerRoles({}); setRoleWarning('') }

  function changeTranscript(value: string) {
    setTranscript(value); setSpeakerRoles(defaultRoles(value)); setRoleWarning('')
  }

  async function requestRoleSuggestions(text: string, previous: SpeakerRoles) {
    setAnalyzingRoles(true)
    try {
      const result = await api<RoleAnalysis>('/api/speakers/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transcript: text }) })
      setSpeakerRoles(Object.fromEntries(Object.entries(result.speakers).map(([label, suggestion]) => [label, previous[label]?.confirmed ? previous[label] : suggestion])))
      setRoleWarning(result.warning ?? '')
    } finally { setAnalyzingRoles(false) }
  }

  async function run(action: () => Promise<void>) {
    setError(''); setBusy(true)
    try { await action() } catch (reason) { setError(reason instanceof Error ? reason.message : 'Неизвестная ошибка') } finally { setBusy(false) }
  }

  async function create() {
    await run(async () => {
      const result = await api<Encounter>('/api/encounters', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transcript, speaker_roles: speakerRoles }) })
      setEncounter(result); setDraft(result.draft); setSpeakerRoles(result.speaker_roles)
      await refreshHistory()
    })
  }

  async function transcribe(file: File) {
    await run(async () => {
      const form = new FormData(); form.append('file', file)
      const result = await api<{ transcript: string; warning?: string }>('/api/transcribe', { method: 'POST', body: form })
      setTranscript(result.transcript)
      setEncounter(null); setDraft(null)
      const initialRoles = defaultRoles(result.transcript)
      setSpeakerRoles(initialRoles); setRoleWarning('')
      if (result.warning) setError(result.warning)
      if (features?.roles_model && Object.values(initialRoles).some(value => !value.confirmed)) await requestRoleSuggestions(result.transcript, initialRoles)
    })
  }

  async function toggleRecording() {
    if (recording) { recorder.current?.stop(); setRecording(false); return }
    try {
      const source = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : ''
      const media = new MediaRecorder(source, mimeType ? { mimeType } : undefined)
      const chunks: BlobPart[] = []
      media.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      media.onstop = () => {
        stream.current?.getTracks().forEach(track => track.stop())
        const type = media.mimeType || 'audio/webm'
        const extension = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'
        void transcribe(new File(chunks, `recording.${extension}`, { type }))
      }
      recorder.current = media; stream.current = source; media.start(); setRecording(true)
    } catch { setError('Не удалось получить доступ к микрофону') }
  }

  function editFact(field: Field, index: number, value: string) {
    setDraft(current => current && { ...current, [field]: current[field].map((fact, i) => i === index ? { ...fact, value, edited: true } : fact) })
  }

  function addFact(field: Field) {
    setDraft(current => current && { ...current, [field]: [...current[field], { value: '', source: 'Внесено врачом', speaker: 'unknown', edited: true }] })
  }

  function removeFact(field: Field, index: number) {
    setDraft(current => current && { ...current, [field]: current[field].filter((_, i) => i !== index) })
  }

  async function save() {
    if (!encounter || !draft) return
    await run(async () => {
      const result = await api<Encounter>(`/api/encounters/${encounter.id}/draft`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ draft, speaker_roles: speakerRoles, expected_version: encounter.version }) })
      setEncounter(result); setDraft(result.draft); setSpeakerRoles(result.speaker_roles)
      await refreshHistory()
    })
  }

  async function confirm() {
    if (!encounter || !draft) return
    await run(async () => {
      const saved = await api<Encounter>(`/api/encounters/${encounter.id}/draft`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ draft, speaker_roles: speakerRoles, expected_version: encounter.version }) })
      setEncounter(saved); setDraft(saved.draft); setSpeakerRoles(saved.speaker_roles)
      const result = await api<Encounter>(`/api/encounters/${saved.id}/confirm`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expected_version: saved.version }) })
      setEncounter(result); setDraft(result.confirmed); setSpeakerRoles(result.speaker_roles)
      await refreshHistory()
    })
  }

  async function discard() {
    if (!encounter || !window.confirm('Удалить эту запись приёма без возможности восстановления?')) return
    await run(async () => { await api<void>(`/api/encounters/${encounter.id}`, { method: 'DELETE' }); setEncounter(null); setDraft(null); setTranscript(''); setSpeakerRoles({}); setRoleWarning(''); await refreshHistory() })
  }

  const isConfirmed = encounter?.status === 'confirmed'
  const speakers = transcriptSpeakers(transcript)
  const rolesReviewed = speakers.every(({ label }) => speakerRoles[label]?.confirmed)
  const rolesDirty = !!encounter && !sameRoles(speakerRoles, { ...defaultRoles(transcript), ...encounter.speaker_roles })
  return <div className="app-shell">
    <header className="topbar"><div className="brand-mark">✳</div><div className="brand"><strong>Медсекретарь</strong><span>Документация под контролем врача</span></div><span className="top-label">Локальный прототип</span></header>
    <main>
      <section className="hero"><div><span className="eyebrow">РАБОЧЕЕ МЕСТО ВРАЧА · MVP</span><h1>Внимание — пациенту.<br /><em>Записи — помощнику.</em></h1><p>Запишите беседу или вставьте расшифровку. Система подготовит структурированный черновик с указанием исходных фраз. Проверьте каждый факт перед подтверждением.</p></div><div className="hero-graphic" aria-hidden="true"><div className="graphic-line" /><div className="graphic-orb">✳</div><div className="graphic-caption">СЛУШАТЬ → ИЗВЛЕЧЬ → ПРОВЕРИТЬ</div></div></section>
      <div className="steps"><span className={encounter ? 'done' : 'active'}>01 · Разговор</span><span className={encounter && !isConfirmed ? 'active' : ''}>02 · Черновик</span><span className={isConfirmed ? 'active' : ''}>03 · Подтверждение</span></div>
      {error && <div className="alert" role="alert">{error}</div>}
      {encounter?.extraction_warning && <div className="alert" role="status">{encounter.extraction_warning}</div>}
      <section className="history"><div><span className="section-kicker">ПОСЛЕДНИЕ ПРИЁМЫ</span><strong>История черновиков и записей</strong></div><div className="history-items">{history.length ? history.map(item => <button key={item.id} className={encounter?.id === item.id ? 'selected' : ''} disabled={busy || recording} onClick={() => selectEncounter(item)}>№ {item.id} <small>{item.status === 'confirmed' ? 'Подтверждён' : 'Черновик'}</small></button>) : <span>Пока нет записей</span>}</div><button className="new-button" disabled={busy || recording} onClick={startNew}>＋ Новый приём</button></section>
      <div className="workspace">
        <section className="panel transcript-panel"><div className="panel-heading"><div><span className="section-kicker">01 / ИСТОЧНИК</span><h2>Расшифровка беседы</h2></div><span className="subtle">{transcript.length} символов</span></div><p className="helper">После расшифровки проверьте распределение ролей под текстом. Для вставленного текста используйте метки «Говорящий 1:», «Говорящий 2:» или явные «Врач:», «Пациент:».</p><textarea aria-label="Расшифровка беседы" value={transcript} disabled={!!encounter || busy || recording} onChange={event => changeTranscript(event.target.value)} placeholder={'Пациент: Третий день температура около 38 градусов, болит горло. Принимал парацетамол.\nВрач: Когда появились симптомы?'} />
          {!encounter && <><div className="source-actions"><button className={recording ? 'recording' : 'secondary'} onClick={() => void toggleRecording()} disabled={busy || !features?.audio}>{recording ? '■ Остановить запись' : '● Записать разговор'}</button><button className="secondary" onClick={() => upload.current?.click()} disabled={busy || !features?.audio}>Загрузить аудио</button><input ref={upload} type="file" accept="audio/webm,audio/wav,audio/mpeg,audio/mp4,audio/ogg,.m4a" hidden onChange={event => { const file = event.target.files?.[0]; if (file) void transcribe(file); event.target.value = '' }} /></div>{features && !features.audio && <p className="helper">Для аудио установите дополнительные зависимости, как описано в README.</p>}{features?.audio && <p className="helper">{features.diarization_status === 'requires_token' ? 'Модуль разделения голосов установлен. Для включения нужен HF_TOKEN с доступом к модели pyannote.' : features.diarization ? 'Разделение голосов настроено: в расшифровке появятся «Говорящий 1», «Говорящий 2». Роли врача и пациента предложит локальная модель; проверьте их перед созданием черновика.' : 'Разделение голосов не установлено.'}</p>}</>}
          <SpeakerRolesPanel speakers={speakers} assignments={speakerRoles} onChange={(label, assignment) => setSpeakerRoles(current => ({ ...current, [label]: assignment }))} onAnalyze={() => void run(() => requestRoleSuggestions(transcript, speakerRoles))} busy={busy || recording} analyzing={analyzingRoles} readOnly={isConfirmed} modelConfigured={!!features?.roles_model} warning={roleWarning} dirty={rolesDirty} onSave={() => void save()} />
          {!isConfirmed && speakers.length > 0 && !rolesReviewed && <p className="role-warning" role="status">Проверьте и подтвердите роли всех говорящих. Неясную роль можно оставить неопределённой.</p>}
          <div className="panel-footer">{encounter ? <span>Исходная расшифровка сохранена. {hasUnsavedChanges ? 'Есть несохранённые изменения.' : `Сохранено · версия ${encounter.version}.`} Разбор: {encounter.extraction_mode === 'ollama' ? 'Ollama' : encounter.extraction_mode === 'rules' ? 'правила' : 'ранее сохранённый'}.</span> : <span>Аудио обрабатывается локально и не сохраняется.</span>}{!encounter && <button className="primary" disabled={busy || recording || !rolesReviewed || transcript.trim().length < 3} onClick={() => void create()}>{busy ? 'Обработка…' : 'Создать черновик →'}</button>}</div>
        </section>
        <section className="panel draft-panel"><div className="panel-heading"><div><span className="section-kicker">02 / ДОКУМЕНТ</span><h2>{isConfirmed ? 'Подтверждённая запись' : 'Черновик приёма'}</h2></div>{encounter && <span className={`status ${isConfirmed ? 'confirmed' : ''}`}>{isConfirmed ? 'Подтверждено' : 'Требует проверки'}</span>}</div>
          {!draft ? <div className="empty"><div className="empty-icon">✳</div><strong>Здесь появится черновик</strong><p>Добавьте расшифровку слева и запустите обработку.</p></div> : <><p className="helper">{isConfirmed ? 'Запись подтверждена и доступна только для просмотра.' : 'Нажмите на поле, чтобы исправить его. Для каждого извлечённого факта показана исходная фраза.'}</p><div className="field-list">{fields.map(field => <div className="field-group" key={field.key}><div className="field-heading"><div><h3>{field.title}</h3><span>{field.hint}</span></div>{!isConfirmed && <button className="add" disabled={busy} onClick={() => addFact(field.key)} aria-label={`Добавить: ${field.title}`}>＋</button>}</div>{draft[field.key].length ? draft[field.key].map((fact, index) => <div className="fact" key={`${field.key}-${index}`}><div className="fact-row"><input aria-label={`${field.title}, факт ${index + 1}`} value={fact.value} disabled={isConfirmed || busy} onChange={event => editFact(field.key, index, event.target.value)} />{!isConfirmed && <button className="remove" disabled={busy} aria-label="Удалить факт" onClick={() => removeFact(field.key, index)}>×</button>}</div><div className={`fact-role ${rolesDirty ? 'pending' : fact.speaker}`}>{rolesDirty ? 'Сохраните роли для обновления подписи' : `${roleNames[fact.speaker]}${fact.speaker_label ? ` · ${fact.speaker_label}` : ''}`}</div><div className="citation">{fact.edited ? '✎ Изменено врачом' : '↳ Источник'} · {fact.source}</div></div>) : <p className="no-facts">Факты не обнаружены</p>}</div>)}</div><div className="draft-actions">{!isConfirmed && <><button className="secondary" disabled={busy} onClick={() => void save()}>Сохранить черновик</button><button className="primary" disabled={busy || rolesDirty || !rolesReviewed || fields.some(field => draft[field.key].some(fact => !fact.value.trim()))} onClick={() => void confirm()}>Проверил и подтверждаю →</button></>}<button className="text-button" disabled={busy} onClick={() => void discard()}>Удалить запись</button></div></>}
        </section>
      </div><footer>Прототип помогает оформить запись. Диагноз и клиническое решение принимает врач. Перед использованием с реальными данными необходимы аутентификация и проверка требований к защите медицинской информации.</footer>
    </main>
  </div>
}
