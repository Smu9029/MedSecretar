import type { VoiceActivity } from "./VoiceSession";
import { tr } from "./i18n";
import { useEffect, useState, type Ref } from "react";
import { api, medicalApi } from "./api";
import AudioInput, { type AudioControls } from "./AudioInput";
import { transcriptSegments, type MedicalLink, type Features } from "./medical";
import type { Encounter } from "./domain";

type Props = {
  audioControlRef?: Ref<AudioControls>;
  encounter: Encounter;
  workspaceDirty: boolean;
  onUpdate: (encounter: Encounter) => void;
  onDirty: (dirty: boolean) => void;
  onActivity?: (activity: VoiceActivity) => void;
  onAnalyzing?: (analyzing: boolean) => void;
  onResult?: (result: MedicalLink | null) => void;
};
export default function MedicalAnalysis({
  encounter, workspaceDirty, onUpdate, onDirty, onResult, onActivity,
  onAnalyzing, audioControlRef,
}: Props) {
  const [features, setFeatures] = useState<Features | null>(null);
  useEffect(() => { onAnalyzing?.(false); }, [onAnalyzing]);
  useEffect(() => {
    let active = true;
    onResult?.(null);
    // Retain existing medical annotations for transcript highlighting, without
    // exposing the internal analysis, model metadata or speaker-role editor.
    api<MedicalLink>(`/encounters/${encounter.id}/medical`)
      .then((next) => { if (active) onResult?.(next); })
      .catch(() => { if (active) onResult?.(null); });
    return () => { active = false; };
  }, [encounter.id, encounter.input_version]);
  useEffect(() => {
    let active = true;
    medicalApi<Features>("/features")
      .then((next) => { if (active) setFeatures(next); })
      .catch(() => { if (active) setFeatures(null); });
    return () => { active = false; };
  }, []);
  return (
    <div className="medical-body">
        <AudioInput
          controlRef={audioControlRef}
          features={features}
          disabled={workspaceDirty}
          onDirty={onDirty}
          onActivity={onActivity}
          onUse={async (text) => {
            if (workspaceDirty)
              throw new Error(
                tr("Сначала сохраните правки текста и карточки."),
              );
            const updated = await api<Encounter>(
              `/encounters/${encounter.id}/transcript`,
              "PUT",
              {
                expected_version: encounter.input_version,
                segments: [...encounter.transcript, ...transcriptSegments(text)],
              },
            );
            onUpdate(updated);
          }}
        />
    </div>
  );
}
