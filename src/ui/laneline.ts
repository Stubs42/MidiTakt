// The stepped line of a lane (the line format of the lanes of a Turing module and of a Head): every step is a horizontal line at the height of its value, and the lines of two neighbours are joined by a
// vertical line exactly on the gap between the two steps, so the lane is one stepped curve. Pure drawing on a canvas context (no browser objects of its own).

/** One step: the height of its line (the middle of the line, in canvas pixels), and how it is drawn. */
export interface LineStep {
  y: number;
  fill: string;
  alpha: number;
}

/** The ends of the line of step `s`: from `s * w` to `(s + 1) * w`; the join with the step before is on the gap at `s * w`, in the colour of the step it leads to. */
export function drawStepLine(g: CanvasRenderingContext2D, steps: readonly LineStep[], w: number, lw: number, top: number, height: number): void {
  const half = lw / 2;
  const clamp = (y: number): number => Math.max(top + half, Math.min(top + height - half, y));
  steps.forEach((st, s) => {
    const y = clamp(st.y);
    g.fillStyle = st.fill;
    g.globalAlpha = st.alpha;
    // the horizontal line of the step (it runs on to the middle of the vertical line on each side, so the corners are filled)
    g.fillRect(s * w - (s > 0 ? half : 0), y - half, w + (s > 0 ? half : 0) + (s < steps.length - 1 ? half : 0), lw);
    if (s > 0) {
      const before = clamp(steps[s - 1].y);
      // the vertical line on the gap: from the line before to this one
      g.fillRect(s * w - half, Math.min(before, y) - half, lw, Math.abs(before - y) + lw);
    }
  });
  g.globalAlpha = 1;
}
