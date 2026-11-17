export type PcmCapture = { sampleRate: number; stop: () => Promise<void> };
export async function startPcmCapture(
  onSamples: (samples: Float32Array, sampleRate: number) => void,
  onInterrupted: () => void,
  cancelled: () => boolean,
): Promise<PcmCapture> {
  if (
    !navigator.mediaDevices?.getUserMedia ||
    typeof AudioContext === "undefined"
  )
    throw new Error(
      "Запись недоступна в этом браузере. Проверьте доступ к микрофону.",
    );
  // Created in the click handler, before awaiting permission (important on iOS).
  const context = new AudioContext({ sampleRate: 16000 });
  let media: MediaStream | undefined;
  let node: AudioWorkletNode | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let stopping: Promise<void> | null = null;
  let stopped = false;
  let acknowledge: (() => void) | undefined;
  async function close() {
    stopped = true;
    context.onstatechange = null;
    media?.getTracks().forEach((track) => {
      track.onended = null;
      track.stop();
    });
    source?.disconnect();
    node?.disconnect();
    node?.port.close();
    await context.close().catch(() => {});
  }
  try {
    media = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        channelCount: 1,
      },
    });
    if (cancelled()) throw new Error("Подключение микрофона отменено.");
    await context.resume();
    if (!context.audioWorklet)
      throw new Error(
        "Для непрерывной записи обновите браузер до последней версии.",
      );
    await context.audioWorklet.addModule("/pcm-capture-worklet.js");
    if (cancelled()) throw new Error("Подключение микрофона отменено.");
    node = new AudioWorkletNode(context, "priem-pcm-capture");
    node.port.onmessage = (event) => {
      if (event.data.type === "samples")
        onSamples(event.data.samples, context.sampleRate);
      if (event.data.type === "stopped") acknowledge?.();
    };
    node.onprocessorerror = onInterrupted;
    source = context.createMediaStreamSource(media);
    source.connect(node);
    node.connect(context.destination);
    context.onstatechange = () => {
      if (!stopped && !stopping && context.state !== "running") onInterrupted();
    };
    for (const track of media.getTracks())
      track.onended = () => {
        if (!stopped && !stopping) onInterrupted();
      };
    return {
      sampleRate: context.sampleRate,
      stop() {
        if (stopping) return stopping;
        stopping = (async () => {
          const flushed = new Promise<void>((resolve, reject) => {
            const timer = setTimeout(
              () =>
                reject(
                  new Error(
                    "Не удалось получить последний фрагмент микрофона. Проверьте запись.",
                  ),
                ),
              2000,
            );
            acknowledge = () => {
              clearTimeout(timer);
              resolve();
            };
            node!.port.postMessage("stop");
          });
          // The audio-thread acknowledgement follows its last PCM message.
          media!.getTracks().forEach((track) => {
            track.onended = null;
            track.stop();
          });
          try {
            await flushed;
          } finally {
            await close();
          }
        })();
        return stopping;
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
