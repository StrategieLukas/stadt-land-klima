type Measure = (text: string) => number;
type RingSlot = {
  x: number;
  y: number;
  stepX?: number;
  anchor: "start" | "middle" | "end";
  widths: number[];
  icon: { x: number; y: number; size: number };
};

// Label baselines and artwork from the original 320-unit ring. The available
// width follows the curve on each line. These are positions, never sector IDs.
const sixSlots: RingSlot[] = [
  { x: 169, y: 28, anchor: "start", widths: [48], icon: { x: 202, y: 29, size: 62 } },
  { x: 284, y: 124, anchor: "middle", widths: [50], icon: { x: 254, y: 132, size: 60 } },
  { x: 165, y: 271, anchor: "start", widths: [80, 68, 55], icon: { x: 215, y: 206, size: 60 } },
  { x: 93, y: 236, anchor: "end", widths: [60, 62, 48], icon: { x: 91, y: 246, size: 67 } },
  { x: 65, y: 183, anchor: "end", widths: [59, 54], icon: { x: 5, y: 104, size: 60 } },
  { x: 110, y: 61, stepX: -7, anchor: "end", widths: [65, 73, 71], icon: { x: 108, y: 4, size: 60 } },
];

function wrapLabel(label: string, widths: number[], measure: Measure) {
  const words = label.trim().split(/\s+/);
  const lines: string[] = [];
  for (const width of widths) {
    if (!words.length) break;
    let line = "";
    while (words.length) {
      const next = line ? `${line} ${words[0]}` : words[0]!;
      if (measure(next) > width) break;
      line = next;
      words.shift();
    }
    // Only split a compound when it cannot fit on a line of its own.
    if (!line) {
      const letters = Array.from(words[0]!);
      const split = Math.ceil(letters.length / 2);
      line = letters.slice(0, split).join("") + "-";
      if (measure(line) > width) return;
      words[0] = letters.slice(split).join("");
    }
    lines.push(line);
  }
  return words.length ? undefined : lines;
}

export function polarRingLayout(
  entries: { label: string; mask?: string | undefined; image?: string | undefined }[],
  measure: Measure,
) {
  return entries.map(({ label, mask, image }, index) => {
    const slot = mask && entries.length === sixSlots.length ? sixSlots[index] : undefined;
    if (slot) {
      for (const scale of [1, 0.92, 0.84, 0.76]) {
        const lines = wrapLabel(label, slot.widths, (text) => measure(text) * scale);
        if (lines) return { ...slot, lines, scale };
      }
    }

    // Other catalogues and longer translations use the actual slice midpoint.
    // Keep the entire upright label and icon inside the ring as it gets denser.
    const angle = ((index + 0.5) / entries.length) * 2 * Math.PI - Math.PI / 2;
    const x = 160 + 126 * Math.cos(angle);
    const y = 160 + 126 * Math.sin(angle);
    const lines = wrapLabel(label, [86, 86, 86], measure) ?? label.trim().split(/\s+/);
    const width = Math.max(34, ...lines.map(measure));
    const iconHeight = mask || image ? 35 : 0;
    const height = iconHeight + 15 * lines.length;
    const diameter = Math.min(60, (2 * Math.PI * 118) / entries.length);
    const scale = Math.min(1, diameter / Math.max(width, height));
    return {
      x,
      y: y + (iconHeight + 11 - height / 2) * scale,
      stepX: 0,
      anchor: "middle" as const,
      lines,
      scale,
      icon: { x: x - 17 * scale, y: y - (height / 2) * scale, size: 34 * scale },
    };
  });
}
