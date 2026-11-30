const BINS = 32;
const CUT_THRESHOLD = 0.5;

export function grayscaleHistogram(pixels: Uint8ClampedArray) {
  const bins = new Uint32Array(BINS);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const luminance = 0.299 * pixels[offset]! + 0.587 * pixels[offset + 1]! + 0.114 * pixels[offset + 2]!;
    const index = Math.min(BINS - 1, Math.floor(luminance / 8));
    bins[index] = bins[index]! + 1;
  }
  return bins;
}

export function detectCuts(frames: { second: number; histogram: Uint32Array }[], pixelsPerFrame: number) {
  const differences = frames.slice(1).map((frame, index) => {
    const previous = frames[index]!.histogram;
    const distance = frame.histogram.reduce((sum, count, bin) => sum + Math.abs(count - previous[bin]!), 0);
    return distance / pixelsPerFrame;
  });
  return differences.flatMap((distance, index) => {
    if (index < 2 || index + 2 >= differences.length || distance <= CUT_THRESHOLD) return [];
    const nearby = [differences[index - 2]!, differences[index - 1]!, differences[index + 1]!, differences[index + 2]!];
    return nearby.every((value) => value <= CUT_THRESHOLD) ? [frames[index + 1]!.second] : [];
  });
}
