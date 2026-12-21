export type MarkupTool = 'pen' | 'arrow' | 'note';

export interface MarkupStroke {
  tool: MarkupTool;
  color: string;
  points: { x: number; y: number }[];
  text?: string;
}

export function markupProblem(strokes: MarkupStroke[]): string | null {
  if (strokes.length === 0) return 'Draw on the photo, or send it as-is.';
  return null;
}

export function drawStroke(ctx: CanvasRenderingContext2D, stroke: MarkupStroke): void {
  if (stroke.points.length === 0) return;
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineWidth = stroke.tool === 'arrow' ? 4 : 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (stroke.tool === 'note') {
    const at = stroke.points[0];
    ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(stroke.text || 'Note', at.x, at.y);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
  for (const point of stroke.points.slice(1)) ctx.lineTo(point.x, point.y);
  ctx.stroke();
  if (stroke.tool === 'arrow' && stroke.points.length >= 2) {
    const from = stroke.points[stroke.points.length - 2];
    const to = stroke.points[stroke.points.length - 1];
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - 14 * Math.cos(angle - 0.4), to.y - 14 * Math.sin(angle - 0.4));
    ctx.lineTo(to.x - 14 * Math.cos(angle + 0.4), to.y - 14 * Math.sin(angle + 0.4));
    ctx.closePath();
    ctx.fill();
  }
}

export function flattenMarkup(
  image: CanvasImageSource,
  width: number,
  height: number,
  strokes: MarkupStroke[],
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.drawImage(image, 0, 0, width, height);
  for (const stroke of strokes) drawStroke(ctx, stroke);
  return canvas;
}

export async function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/jpeg'): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.86));
  if (!blob) throw new Error('Could not save the marked photo.');
  return blob;
}
