import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { canvasToBlob, drawStroke, type MarkupStroke, type MarkupTool } from '../lib/markup';

export function PhotoMarkup({
  src,
  onCancel,
  onSave,
}: {
  src: string;
  onCancel: () => void;
  onSave: (blob: Blob) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [tool, setTool] = useState<MarkupTool>('pen');
  const [strokes, setStrokes] = useState<MarkupStroke[]>([]);
  const drawing = useRef<MarkupStroke | null>(null);

  const paint = (next: MarkupStroke[]) => {
    const canvas = canvasRef.current;
    const image = imageRef.current;
    if (!canvas || !image) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const stroke of next) drawStroke(ctx, stroke);
  };

  useEffect(() => {
    const image = new Image();
    image.decoding = 'async';
    const ready = () => {
      imageRef.current = image;
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = 640;
      canvas.height = Math.round((image.naturalHeight / image.naturalWidth) * 640) || 480;
      paint(strokes);
    };
    image.src = src;
    if (typeof image.decode === 'function') {
      void image.decode().then(ready).catch(() => undefined);
    } else {
      image.onload = ready;
    }
  }, [src]);

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const box = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) / box.width) * canvas.width,
      y: ((event.clientY - box.top) / box.height) * canvas.height,
    };
  };

  return (
    <div className="markup-sheet stack" data-testid="photo-markup">
      <div className="cluster">
        <button type="button" className={`btn btn-small${tool === 'pen' ? '' : ' btn-ghost'}`} onClick={() => setTool('pen')}>Draw</button>
        <button type="button" className={`btn btn-small${tool === 'arrow' ? '' : ' btn-ghost'}`} onClick={() => setTool('arrow')}>Arrow</button>
        <button type="button" className={`btn btn-small${tool === 'note' ? '' : ' btn-ghost'}`} onClick={() => setTool('note')}>Note</button>
      </div>
      <canvas
        ref={canvasRef}
        className="markup-canvas"
        onPointerDown={(event) => {
          const start = point(event);
          drawing.current = { tool, color: '#165B33', points: [start], text: tool === 'note' ? 'Here' : undefined };
        }}
        onPointerMove={(event) => {
          if (!drawing.current || tool === 'note') return;
          drawing.current = { ...drawing.current, points: [...drawing.current.points, point(event)] };
          paint([...strokes, drawing.current]);
        }}
        onPointerUp={() => {
          if (!drawing.current) return;
          const next = [...strokes, drawing.current];
          drawing.current = null;
          setStrokes(next);
          paint(next);
        }}
      />
      <div className="cluster">
        <button
          type="button"
          className="btn"
          onClick={() => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            void canvasToBlob(canvas).then(onSave);
          }}
        >
          Use photo
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
