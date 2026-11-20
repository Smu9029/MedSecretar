/** Independent PCM WAV chunks, with sample-based timing rather than wall clocks. */
export type AudioChunk = {
  samples: Float32Array;
  startMs: number;
  sampleRate: number;
};
export class SpeechChunker {
  private blocks: Float32Array[] = [];
  private length = 0;
  private offset = 0;
  private quiet = 0;
  private speech = false;
  constructor(
    private sampleRate: number,
    private emit: (chunk: AudioChunk) => void,
  ) {}
  push(samples: Float32Array) {
    if (!samples.length) return;
    this.blocks.push(samples);
    this.length += samples.length;
    let energy = 0;
    for (const sample of samples) energy += sample * sample;
    if (Math.sqrt(energy / samples.length) >= 0.008) {
      this.speech = true;
      this.quiet = 0;
    } else this.quiet += samples.length;
    if (
      this.length >= this.sampleRate * 12 ||
      (this.speech &&
        this.length >= this.sampleRate * 2.5 &&
        this.quiet >= this.sampleRate * 0.7)
    )
      this.flush();
  }
  flush() {
    if (!this.length) return;
    const samples = new Float32Array(this.length);
    let cursor = 0;
    for (const block of this.blocks) {
      samples.set(block, cursor);
      cursor += block.length;
    }
    const chunk = {
      samples,
      startMs: Math.round((this.offset * 1000) / this.sampleRate),
      sampleRate: this.sampleRate,
    };
    this.offset += this.length;
    this.blocks = [];
    this.length = 0;
    this.quiet = 0;
    this.speech = false;
    // Only exact digital silence is discarded locally. Quiet voices still reach server VAD.
    if (samples.some((value) => value !== 0)) this.emit(chunk);
  }
}

export function wavBuffer(chunk: AudioChunk): ArrayBuffer {
  // AudioContext is requested at 16 kHz. Honour its actual sample rate if the
  // browser chooses another rate; PyAV/Whisper perform proper resampling.
  const buffer = new ArrayBuffer(44 + chunk.samples.length * 2);
  const view = new DataView(buffer);
  for (const [offset, text] of [
    [0, "RIFF"],
    [8, "WAVE"],
    [12, "fmt "],
    [36, "data"],
  ] as const)
    for (let i = 0; i < text.length; i++)
      view.setUint8(offset + i, text.charCodeAt(i));
  view.setUint32(4, buffer.byteLength - 8, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, chunk.sampleRate, true);
  view.setUint32(28, chunk.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(40, chunk.samples.length * 2, true);
  for (let i = 0; i < chunk.samples.length; i++) {
    const value = Math.max(-1, Math.min(1, chunk.samples[i]));
    view.setInt16(
      44 + i * 2,
      Math.round(value * (value < 0 ? 32768 : 32767)),
      true,
    );
  }
  return buffer;
}

/** Retry the same item, then advance exactly once; never skip a failed phrase. */
export class OrderedAudioQueue<T> {
  readonly items: T[] = [];
  private running: Promise<void> | null = null;
  constructor(
    private apply: (item: T) => Promise<void>,
    private ready: () => boolean,
    private changed: () => void,
  ) {}
  add(item: T) {
    this.items.push(item);
    this.changed();
  }
  drain(): Promise<void> {
    if (this.running) return this.running;
    const run = async () => {
      while (this.items.length && this.ready()) {
        await this.apply(this.items[0]);
        this.items.shift();
        this.changed();
      }
    };
    this.running = run().finally(() => {
      this.running = null;
    });
    return this.running;
  }
}
