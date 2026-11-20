"""Optional local Nemotron speaker separation; imports stay lazy for text-only installs."""
import os
from functools import lru_cache
from pathlib import Path

MODEL = "nvidia/Nemotron-3-Diarization"
REVISION = "f667ed73aee57d40cc39428eb768b4fd87a0a29e"


@lru_cache(maxsize=1)
def pipeline():
    from transformers import AutoModelForAudioFrameClassification, AutoProcessor

    options = {"revision": os.getenv("NEMOTRON_REVISION", REVISION),
               "local_files_only": os.getenv("HF_HUB_OFFLINE", "0") == "1"}
    model_id = os.getenv("NEMOTRON_MODEL", MODEL)
    processor = AutoProcessor.from_pretrained(
        model_id, streaming_modes={"offline_chunks": (340, 40)},
        streaming_mode="offline_chunks", **options,
    )
    model = AutoModelForAudioFrameClassification.from_pretrained(model_id, **options).to("cpu").eval()
    return processor, model


def chunks(processor, waveform):
    """Overlapping context is supplied once per chunk; the model carries a speaker cache."""
    yield processor(waveform[:processor.num_samples_first_audio_chunk], sampling_rate=16000,
                    is_streaming=True, is_first_audio_chunk=True)
    cursor = processor.num_mel_frames_per_step
    start = processor.audio_chunk_start(cursor)
    while (end := start + processor.num_samples_per_audio_chunk) <= len(waveform):
        yield processor(waveform[start:end], sampling_rate=16000,
                        is_streaming=True, is_first_audio_chunk=False)
        cursor += processor.num_mel_frames_per_step
        start = processor.audio_chunk_start(cursor)
    yield processor(waveform[start:], sampling_rate=16000, is_streaming=True,
                    is_first_audio_chunk=False, is_last_audio_chunk=True)


def separate(path: Path) -> list[tuple[float, float, str]]:
    import torch
    from faster_whisper.audio import decode_audio

    waveform = decode_audio(str(path), sampling_rate=16000)
    processor, model = pipeline()
    with torch.inference_mode():
        if len(waveform) <= 60 * 16000:
            inputs = processor(waveform, sampling_rate=16000)
            logits = model(**inputs).logits
            segments = processor.extract_speaker_dict(logits, inputs.attention_mask)[0]
        else:
            cache = None
            outputs = []
            for inputs in chunks(processor, waveform):
                result = model(**inputs, speaker_cache=cache)
                outputs.append(result.logits)
                cache = result.speaker_cache
            segments = processor.extract_speaker_dict(torch.cat(outputs, dim=1))[0]
    return [(float(item["Start"]), float(item["End"]), str(item["Speaker"])) for item in segments]
