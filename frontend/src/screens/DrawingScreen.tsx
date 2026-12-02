import { useEffect, useRef, useState } from 'react';
import { ActionButton, CheckboxField, ColorField, SelectField, SliderField } from '../ai/fields';
import { useAiAction, useAiScreen, useAiWidget, usePersistentState } from '../ai/react';

const W = 800;
const H = 500;
const TOOLS = ['Pinceau', 'Ligne', 'Rectangle', 'Cercle', 'Gomme'];

type Style = { color: string; width: number; fill?: boolean };
export type Shape =
  | ({ kind: 'path'; points: [number, number][] } & Style)
  | ({ kind: 'line'; x1: number; y1: number; x2: number; y2: number } & Style)
  | ({ kind: 'rect'; x: number; y: number; w: number; h: number } & Style)
  | ({ kind: 'circle'; cx: number; cy: number; r: number } & Style)
  | ({ kind: 'text'; x: number; y: number; text: string; size?: number } & Style);

function draw(ctx: CanvasRenderingContext2D, shapes: Shape[], background: string) {
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, W, H);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of shapes) {
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.beginPath();
    switch (s.kind) {
      case 'path':
        s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        if (s.points.length === 1) ctx.lineTo(s.points[0][0] + 0.1, s.points[0][1]);
        if (s.fill && s.points.length > 2) {
          ctx.closePath();
          ctx.fill();
        } else ctx.stroke();
        break;
      case 'line':
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
        break;
      case 'rect':
        ctx.rect(s.x, s.y, s.w, s.h);
        s.fill ? ctx.fill() : ctx.stroke();
        break;
      case 'circle':
        ctx.arc(s.cx, s.cy, Math.abs(s.r), 0, Math.PI * 2);
        s.fill ? ctx.fill() : ctx.stroke();
        break;
      case 'text':
        ctx.font = `${s.size ?? 24}px system-ui, sans-serif`;
        ctx.fillText(s.text, s.x, s.y);
        break;
    }
  }
}

/** Version compacte pour le bot : les tracés à main levée sont résumés (boîte englobante). */
function describe(s: Shape, i: number) {
  if (s.kind !== 'path') return { index: i, ...s };
  const xs = s.points.map((p) => p[0]);
  const ys = s.points.map((p) => p[1]);
  return { index: i, kind: 'path', color: s.color, width: s.width, points: s.points.length, bbox: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } };
}

const num = (v: unknown, name: string) => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${name} : nombre attendu`);
  return n;
};

/** Valide une forme envoyée par le bot (coordonnées en pixels du canevas 800×500). */
function parseShape(raw: any, def: Style): Shape {
  const style = { color: typeof raw.color === 'string' ? raw.color : def.color, width: raw.width !== undefined ? num(raw.width, 'width') : def.width, fill: raw.fill ?? def.fill };
  switch (raw?.kind) {
    case 'line':
      return { kind: 'line', x1: num(raw.x1, 'x1'), y1: num(raw.y1, 'y1'), x2: num(raw.x2, 'x2'), y2: num(raw.y2, 'y2'), ...style };
    case 'rect':
      return { kind: 'rect', x: num(raw.x, 'x'), y: num(raw.y, 'y'), w: num(raw.w, 'w'), h: num(raw.h, 'h'), ...style };
    case 'circle':
      return { kind: 'circle', cx: num(raw.cx, 'cx'), cy: num(raw.cy, 'cy'), r: num(raw.r, 'r'), ...style };
    case 'text':
      return { kind: 'text', x: num(raw.x, 'x'), y: num(raw.y, 'y'), text: String(raw.text ?? ''), size: raw.size !== undefined ? num(raw.size, 'size') : 24, ...style };
    case 'path':
      if (!Array.isArray(raw.points) || raw.points.length < 2) throw new Error('path : au moins 2 points [x, y]');
      return { kind: 'path', points: raw.points.map((p: unknown[]) => [num(p[0], 'x'), num(p[1], 'y')]), ...style };
    default:
      throw new Error(`kind inconnu : ${raw?.kind} (line, rect, circle, text, path)`);
  }
}

function hit(s: Shape, x: number, y: number): boolean {
  const m = Math.max(6, s.width);
  switch (s.kind) {
    case 'rect':
      return x >= Math.min(s.x, s.x + s.w) - m && x <= Math.max(s.x, s.x + s.w) + m && y >= Math.min(s.y, s.y + s.h) - m && y <= Math.max(s.y, s.y + s.h) + m;
    case 'circle':
      return Math.hypot(x - s.cx, y - s.cy) <= Math.abs(s.r) + m;
    case 'line':
      return distSeg(x, y, s.x1, s.y1, s.x2, s.y2) <= m;
    case 'path':
      return s.points.some((p, i) => i > 0 && distSeg(x, y, s.points[i - 1][0], s.points[i - 1][1], p[0], p[1]) <= m);
    case 'text':
      return x >= s.x && x <= s.x + s.text.length * (s.size ?? 24) * 0.6 && y <= s.y && y >= s.y - (s.size ?? 24);
  }
}

function distSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function DrawingScreen() {
  const [shapes, setShapes] = usePersistentState<Shape[]>('drawing.shapes', []);
  const [tool, setTool] = usePersistentState('drawing.tool', 'Pinceau');
  const [color, setColor] = usePersistentState('drawing.color', '#2563eb');
  const [width, setWidth] = usePersistentState('drawing.width', 4);
  const [fill, setFill] = usePersistentState('drawing.fill', false);
  const [background, setBackground] = usePersistentState('drawing.bg', '#ffffff');
  const [draft, setDraft] = useState<Shape | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const start = useRef<[number, number] | null>(null);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) draw(ctx, draft ? [...shapes, draft] : shapes, background);
  }, [shapes, draft, background]);

  useAiScreen({
    id: 'drawing',
    title: 'Atelier de dessin',
    description: 'Zone de dessin libre : à la souris pour l\'utilisateur, par formes géométriques pour le bot.',
    guide: [
      `Canevas de ${W}×${H} pixels, origine (0,0) en haut à gauche, x vers la droite, y vers le bas.`,
      "L'utilisateur dessine à la souris avec l'outil choisi (pinceau, ligne, rectangle, cercle, gomme qui supprime la forme cliquée), la couleur, l'épaisseur et le remplissage.",
      'Le bot dessine avec l\'action add_shapes. Formes : {kind:"line",x1,y1,x2,y2} · {kind:"rect",x,y,w,h} · {kind:"circle",cx,cy,r} · {kind:"text",x,y,text,size} (x,y = ligne de base, début du texte) · {kind:"path",points:[[x,y],…]}. Chaque forme accepte color (#rrggbb), width (épaisseur) et fill (rect, cercle ou path de 3 points ou plus = polygone plein) ; sinon les réglages courants sont utilisés.',
      'Le widget canvas liste les formes existantes (index, type, coordonnées). look_at donne une image du dessin.',
    ].join('\n'),
    suggestions: ['Dessine une maison avec un soleil', 'Qu\'est-ce que j\'ai dessiné ?', 'Comment dessiner un cercle plein ?', 'Mets un fond bleu nuit et ajoute des étoiles'],
  });

  useAiWidget({
    id: 'canvas',
    type: 'canvas',
    label: 'Zone de dessin',
    description: `Formes dessinées, dans l'ordre (${W}×${H} px).`,
    value: { size: { width: W, height: H }, background, shapes: shapes.map(describe) },
    capture: async () => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      draw(c.getContext('2d')!, shapes, background);
      return { data: c.toDataURL('image/png').split(',')[1], mimeType: 'image/png' };
    },
  });

  // Actions réservées au bot (pas de bouton dans l'interface).
  useAiAction({
    id: 'add_shapes',
    label: 'Ajouter des formes',
    description: 'Ajoute une ou plusieurs formes au dessin, dans l\'ordre (les suivantes passent par-dessus). Voir le guide pour le format.',
    params: { shapes: { type: 'array', description: 'Liste de formes : {kind:"line"|"rect"|"circle"|"text"|"path", …coordonnées, color?, width?, fill?}', required: true } },
    run: (args) => {
      if (!Array.isArray(args.shapes) || !args.shapes.length) throw new Error('shapes : tableau de formes attendu');
      const parsed = args.shapes.map((s, i) => {
        try {
          return parseShape(s, { color, width, fill });
        } catch (e) {
          throw new Error(`forme ${i} : ${(e as Error).message}`);
        }
      });
      setShapes((l) => [...l, ...parsed]);
      return `${parsed.length} forme(s) ajoutée(s)`;
    },
  });
  useAiAction({
    id: 'remove_shapes',
    label: 'Supprimer des formes',
    description: 'Supprime les formes aux index donnés (voir le widget canvas).',
    params: { indexes: { type: 'array', description: 'index des formes à supprimer', required: true } },
    run: (args) => {
      const idx = new Set((Array.isArray(args.indexes) ? args.indexes : []).map(Number));
      if (![...idx].every((i) => i >= 0 && i < shapes.length)) throw new Error(`index hors limites (0 à ${shapes.length - 1})`);
      setShapes((l) => l.filter((_, i) => !idx.has(i)));
      return `${idx.size} forme(s) supprimée(s)`;
    },
  });

  const pos = (e: React.PointerEvent): [number, number] => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * W), Math.round(((e.clientY - r.top) / r.height) * H)];
  };

  const onDown = (e: React.PointerEvent) => {
    const [x, y] = pos(e);
    if (tool === 'Gomme') {
      const i = shapes.map((s, i) => [s, i] as const).reverse().find(([s]) => hit(s, x, y))?.[1];
      if (i !== undefined) setShapes((l) => l.filter((_, j) => j !== i));
      return;
    }
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    start.current = [x, y];
    if (tool === 'Pinceau') setDraft({ kind: 'path', points: [[x, y]], color, width, fill: false });
  };

  const onMove = (e: React.PointerEvent) => {
    if (!start.current) return;
    const [x, y] = pos(e);
    const [sx, sy] = start.current;
    const style = { color, width, fill };
    if (tool === 'Pinceau') setDraft((d) => (d?.kind === 'path' ? { ...d, points: [...d.points, [x, y]] } : d));
    else if (tool === 'Ligne') setDraft({ kind: 'line', x1: sx, y1: sy, x2: x, y2: y, ...style });
    else if (tool === 'Rectangle') setDraft({ kind: 'rect', x: Math.min(sx, x), y: Math.min(sy, y), w: Math.abs(x - sx), h: Math.abs(y - sy), ...style });
    else if (tool === 'Cercle') setDraft({ kind: 'circle', cx: sx, cy: sy, r: Math.round(Math.hypot(x - sx, y - sy)), ...style });
  };

  const onUp = () => {
    if (draft) setShapes((l) => [...l, draft]);
    setDraft(null);
    start.current = null;
  };

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>Atelier de dessin</h1>
        <p>Dessinez à la souris, ou demandez au bot de dessiner pour vous.</p>
      </div>
      <div className="draw-layout">
        <section className="card draw-tools">
          <SelectField id="tool" label="Outil" value={tool} onChange={setTool} options={TOOLS} />
          <ColorField id="color" label="Couleur" value={color} onChange={setColor} />
          <SliderField id="width" label="Épaisseur" value={width} onChange={setWidth} min={1} max={30} unit=" px" />
          <CheckboxField id="fill" label="Formes pleines" value={fill} onChange={setFill} description="Rectangles et cercles remplis" />
          <ColorField id="background" label="Fond" value={background} onChange={setBackground} />
          <div className="btn-col">
            <ActionButton id="undo" label="Annuler le dernier trait" icon="↶" variant="ghost" disabled={!shapes.length} run={() => {
              if (!shapes.length) throw new Error('Rien à annuler.');
              setShapes((l) => l.slice(0, -1));
            }} />
            <ActionButton id="clear" label="Tout effacer" icon="🗑" variant="danger" confirm description="Supprime toutes les formes du dessin." disabled={!shapes.length} run={() => setShapes([])} />
          </div>
        </section>
        <section className="card draw-canvas" data-ai-id="canvas">
          <canvas
            ref={canvasRef}
            width={W}
            height={H}
            style={{ cursor: tool === 'Gomme' ? 'not-allowed' : 'crosshair' }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          />
          <div className="muted small">{shapes.length} forme(s)</div>
        </section>
      </div>
    </div>
  );
}
