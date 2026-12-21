import "./visit-reading-transition.css";

const lightDuration = 900;
const darkDuration = 980;
const arrivalEasing = "cubic-bezier(.42, 0, .47, 1)";
const fragmentSelector = [
  ".sidebar .brand-link",
  "#app-navigation .nav-item",
  ".doctor-profile > button",
  ".topbar .appearance-switch > button",
  ".topbar .language-button",
  ".visit-top > button",
  ".visit-heading",
  ".visit-actions > *",
  ".visit-transcript-tools > *",
  ".workspace-tabs > button",
  ".visit-record-settings summary",
  ".visit-settings-content :is(.transcript-legend-trigger, .speech-dictionary-trigger)",
  ".transcript-panel :is(.segment-meta > span, .empty > *, .translation-box > :not(p))",
].join(", ");
const textSelector =
  ".transcript-panel :is(p.segment-text, .translation-box > p)";

function arrivalTime(x: number, y: number, bounds: DOMRect) {
  const down = Math.max(0, Math.min(1, (y - bounds.top) / bounds.height));
  const across = (x - bounds.left) / bounds.width;
  return Math.max(
    0,
    Math.round(124 * down + 23 * Math.sin(across * 12 + down * 34) + 14),
  );
}

function revealFragments(
  root: ParentNode,
  bounds: DOMRect,
  revealDuration: number,
) {
  const visible = (rect: DOMRect) =>
    rect.width > 0 &&
    rect.height > 0 &&
    rect.left < bounds.right &&
    rect.right > bounds.left &&
    rect.top < bounds.bottom &&
    rect.bottom > bounds.top;
  const items = Array.from(
    root.querySelectorAll<HTMLElement>(fragmentSelector),
  ).flatMap((element) => {
    const rect = element.getBoundingClientRect();
    return visible(rect) && !element.matches(":focus-within")
      ? [{ element, rect }]
      : [];
  });
  const paragraphs = Array.from(
    root.querySelectorAll<HTMLParagraphElement>(textSelector),
  ).flatMap((element) => {
    const rect = element.getBoundingClientRect();
    return visible(rect) && !element.matches(":focus-within")
      ? [{ element, rect }]
      : [];
  });
  const animations: Animation[] = [];
  const delayAt = (x: number, y: number) =>
    Math.round(arrivalTime(x, y, bounds) * (revealDuration / 515));
  const range = document.createRange();

  for (const { element, rect } of paragraphs) {
    range.selectNodeContents(element);
    // Inline annotations can contribute more than one rectangle to the same line.
    const textLines: { center: number; left: number; right: number }[] = [];
    const boxes = Array.from(range.getClientRects())
      .filter((box) => box.width > 0 && box.height > 0)
      .sort((a, b) => a.top + a.bottom - b.top - b.bottom);
    for (const box of boxes) {
      const center = (box.top + box.bottom) / 2;
      const previous = textLines.at(-1);
      if (previous && center - previous.center <= 7) {
        previous.left = Math.min(previous.left, box.left);
        previous.right = Math.max(previous.right, box.right);
      } else {
        textLines.push({ center, left: box.left, right: box.right });
      }
    }
    if (
      !textLines.length ||
      !CSS.supports("mask-image", "linear-gradient(black, transparent)")
    ) {
      items.push({ element, rect });
      continue;
    }

    const lines = textLines
      .map((line, index) => ({
        ...line,
        top: index ? (textLines[index - 1].center + line.center) / 2 : rect.top,
        bottom:
          index + 1 < textLines.length
            ? (line.center + textLines[index + 1].center) / 2
            : rect.bottom,
      }))
      .filter((line) => line.bottom > bounds.top && line.top < bounds.bottom);
    if (!lines.length) continue;
    const edge = Math.max(86, Math.min(156, rect.width * 0.24));
    const width = Math.ceil(rect.width);
    const sweep = Math.round(revealDuration * 0.72);
    const latest = revealDuration - sweep;
    const first = Math.min(
      delayAt(rect.left, lines[0].center) * 0.7,
      latest * 0.65,
    );
    const gap = Math.min(24, (latest - first) / Math.max(1, lines.length - 1));
    const bands = lines.map(({ top, bottom, left, right }, index) => ({
      top,
      bottom,
      start: first + index * gap,
      from: Math.max(0, left - rect.left) - width - edge,
      to: Math.min(0, right - rect.right + 4),
    }));
    // Keep the portions outside the viewport visible if the reader scrolls mid-sweep.
    if (bands[0].top > rect.top)
      bands.unshift({
        top: rect.top,
        bottom: bands[0].top,
        start: 0,
        from: 0,
        to: 0,
      });
    if (bands[bands.length - 1].bottom < rect.bottom)
      bands.push({
        top: bands[bands.length - 1].bottom,
        bottom: rect.bottom,
        start: 0,
        from: 0,
        to: 0,
      });
    const mask = `linear-gradient(90deg, black ${width}px, transparent)`;
    const maskImage = bands.map(() => mask).join(", ");
    const maskSize = bands
      .map(({ top, bottom }) => `${width + edge}px ${bottom - top}px`)
      .join(", ");
    // Sample the continuous curve at fixed intervals, regardless of line count.
    const maskPosition = Array.from({ length: 33 }, (_, frame) => {
      const time = (frame / 32) * revealDuration;
      return bands
        .map(({ top, start, from, to }) => {
          const progress = Math.max(0, Math.min(1, (time - start) / sweep));
          const eased = 0.5 - Math.cos(Math.PI * progress) * 0.5;
          return `left ${from + (to - from) * eased}px top ${top - rect.top}px`;
        })
        .join(", ");
    });
    animations.push(
      element.animate(
        {
          maskImage: [maskImage, maskImage],
          maskSize: [maskSize, maskSize],
          maskRepeat: ["no-repeat", "no-repeat"],
          maskPosition,
        },
        { duration: revealDuration, fill: "both" },
      ),
    );
  }

  for (const { element, rect } of items) {
    const fade = Math.round(revealDuration * 0.72);
    const delay = Math.min(delayAt(rect.left, rect.top), revealDuration - fade);
    animations.push(
      element.animate([{ opacity: 0.2 }, { opacity: 1 }], {
        delay,
        duration: fade,
        easing: arrivalEasing,
        fill: "backwards",
      }),
    );
  }
  return animations;
}

async function dissolveReadingMode(
  veil: HTMLElement,
  direction: number,
  duration: number,
  blur: number,
  swap: (revealDuration: number) => Animation[],
  signal: AbortSignal,
) {
  const wash = veil.firstElementChild!;
  const [flow, glint] = wash.children;
  const coverDuration = Math.round(duration * 0.3);
  const revealDuration = duration - coverDuration;
  const distance = direction * 0.67;
  const travel = {
    duration,
    easing: "cubic-bezier(.42, 0, .55, 1)",
    fill: "both",
  } as const;
  const drift = [
    flow.animate(
      [
        {
          transform: `translateX(${-25 * distance}%) scaleX(1)`,
        },
        {
          transform: `translateX(${25 * distance}%) scaleX(1.16)`,
        },
      ],
      travel,
    ),
    glint.animate(
      [
        {
          transform: `translateX(${18 * distance}%) scaleX(.94)`,
        },
        {
          transform: `translateX(${-18 * distance}%) scaleX(1.14)`,
        },
      ],
      travel,
    ),
  ];
  const clear = { backdropFilter: "blur(0px)" };
  const covered = { backdropFilter: `blur(${blur}px)` };
  const transparent = { opacity: 0 };
  const tinted = { opacity: 1 };
  const lead = {
    duration: coverDuration,
    easing: "cubic-bezier(.4, 0, .37, 1)",
    fill: "both",
  } as const;
  const tail = {
    duration: revealDuration,
    easing: "cubic-bezier(.45, 0, .46, 1)",
    fill: "both",
  } as const;
  const cover = veil.animate([clear, covered], lead);
  const tint = wash.animate([transparent, tinted], lead);
  const start = document.timeline.currentTime;
  for (const animation of [cover, tint, ...drift]) animation.startTime = start;
  let reveal: Animation | undefined;
  let fade: Animation | undefined;
  let fragments: Animation[] = [];
  const interactions = new AbortController();
  const releaseFragments = () => {
    for (const animation of fragments) animation.cancel();
    fragments = [];
    interactions.abort();
  };
  const cancel = () => {
    releaseFragments();
    (reveal ?? cover).cancel();
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    await cover.finished;
    if (signal.aborted) return;
    fragments = swap(revealDuration);
    for (const type of [
      "resize",
      "wheel",
      "touchmove",
      "focusin",
      "pointerdown",
    ]) {
      window.addEventListener(type, releaseFragments, {
        passive: true,
        signal: interactions.signal,
      });
    }
    reveal = veil.animate([covered, clear], tail);
    fade = wash.animate([tinted, transparent], tail);
    const revealStart = document.timeline.currentTime;
    for (const animation of [reveal, fade, ...fragments]) {
      animation.startTime = revealStart;
    }
    cover.cancel();
    tint.cancel();
    await reveal.finished;
  } catch (error) {
    if (!signal.aborted) throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
    releaseFragments();
    reveal?.cancel();
    fade?.cancel();
    for (const animation of [cover, tint, ...drift]) {
      animation.cancel();
    }
  }
}

export async function animateReadingMode(
  expand: boolean,
  update: () => void,
  signal: AbortSignal,
) {
  if (signal.aborted) return;
  if (
    document.hidden ||
    document.documentElement.dataset.reducedMotion === "true" ||
    matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)")
      .matches ||
    typeof HTMLElement.prototype.animate !== "function"
  ) {
    update();
    return;
  }

  const veil = document.createElement("div");
  const wash = document.createElement("div");
  wash.append(document.createElement("div"), document.createElement("div"));
  veil.className = "visit-reading-transition";
  veil.setAttribute("aria-hidden", "true");
  veil.append(wash);
  document.body.append(veil);
  const amber = document.documentElement.dataset.appearance !== "night";
  try {
    await dissolveReadingMode(
      veil,
      expand ? 1 : -1,
      amber ? lightDuration : darkDuration,
      window.innerWidth < 600 ? 22 : amber ? 30 : 28,
      (revealDuration) => {
        update();
        return revealFragments(
          document.querySelector(".app-shell") ?? document,
          veil.getBoundingClientRect(),
          revealDuration,
        );
      },
      signal,
    );
  } finally {
    veil.remove();
  }
}

export function preserveTranscriptPosition(
  panel: HTMLElement | null,
  update: () => void,
) {
  const top = window.scrollY;
  const readingLine = Math.min(108, window.innerHeight * 0.25);
  const anchor =
    top > 1
      ? Array.from(
          panel?.querySelectorAll<HTMLElement>(".segment-text") ?? [],
        ).find((element) => {
          const rect = element.getBoundingClientRect();
          return rect.bottom > readingLine && rect.top < window.innerHeight;
        })
      : undefined;
  const range = anchor && firstVisibleGlyph(anchor, readingLine);
  const before =
    range?.getBoundingClientRect().top ?? anchor?.getBoundingClientRect().top;
  update();
  const after = range?.startContainer.isConnected
    ? range.getBoundingClientRect().top
    : anchor?.isConnected
      ? anchor.getBoundingClientRect().top
      : undefined;
  window.scrollTo({
    top:
      before != null && after != null ? window.scrollY + after - before : top,
    behavior: "instant",
  });
}

function firstVisibleGlyph(element: HTMLElement, line: number) {
  const range = document.createRange();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (!length) continue;
    const measure = (index: number) => {
      range.setStart(node!, index);
      range.setEnd(node!, index + 1);
      return range.getBoundingClientRect().bottom;
    };
    if (measure(length - 1) <= line) continue;
    let start = 0;
    let end = length - 1;
    while (start < end) {
      const middle = Math.floor((start + end) / 2);
      if (measure(middle) > line) end = middle;
      else start = middle + 1;
    }
    measure(start);
    return range;
  }
  return undefined;
}
