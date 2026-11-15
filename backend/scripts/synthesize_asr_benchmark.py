"""Render the versioned fictional evaluation corpus with local Piper voices."""

import argparse
import hashlib
import io
import json
from pathlib import Path
import wave

import numpy as np
from piper import PiperVoice, SynthesisConfig


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--voice", required=True, type=Path)
    parser.add_argument("--second-voice", type=Path)
    parser.add_argument("--espeak-data", type=Path)
    args = parser.parse_args()
    options = {"espeak_data_dir": args.espeak_data} if args.espeak_data else {}
    voices = [PiperVoice.load(args.voice, **options)]
    if args.second_voice:
        voices.append(PiperVoice.load(args.second_voice, **options))
    args.output.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(args.manifest.read_bytes())
    hashes = {}
    rate = voices[0].config.sample_rate
    if any(voice.config.sample_rate != rate for voice in voices):
        raise ValueError("Voices must use the same sample rate")
    for sample in manifest["samples"]:
        chunks = []
        condition = sample["condition"]
        pause = np.zeros(rate // 3, dtype=np.int16)
        for index, turn in enumerate(sample["turns"]):
            voice = voices[index % len(voices)]
            speed = 0.77 if condition == "fast" else (1.12 if index % 2 else 1.0)
            config = SynthesisConfig(length_scale=speed, noise_scale=0, noise_w_scale=0)
            rendered = io.BytesIO()
            with wave.open(rendered, "wb") as wav:
                voice.synthesize_wav(turn, wav, syn_config=config)
            rendered.seek(0)
            with wave.open(rendered, "rb") as wav:
                chunks.extend([np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2"), pause])
        signal = np.concatenate([pause, *chunks]) if chunks else np.zeros(rate * 2, dtype=np.int16)
        if condition == "noise":
            rng = np.random.default_rng(sum(sample["id"].encode()))
            rms = np.sqrt(np.mean(signal.astype(np.float64) ** 2))
            signal = np.clip(signal + rng.normal(0, rms / 10 ** (12 / 20), len(signal)), -32768, 32767).astype("<i2")
        path = args.output / (sample["id"] + ".wav")
        with wave.open(str(path), "wb") as wav:
            wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
            wav.writeframes(signal.tobytes())
        hashes[sample["id"]] = hashlib.sha256(path.read_bytes()).hexdigest()
    (args.output / "audio-sha256.json").write_text(json.dumps(hashes, indent=2) + "\n")


if __name__ == "__main__":
    main()
