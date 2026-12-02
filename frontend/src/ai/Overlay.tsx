import { useEffect, useState } from 'react';
import { useRegistry } from './react';

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const find = (id: string) => document.querySelector<HTMLElement>(`[data-ai-id="${CSS.escape(id)}"]`);

/**
 * Retour visuel des actions du bot sur l'écran :
 * - flash : bref halo sur un widget que le bot vient de modifier ;
 * - highlight : cadre + bulle de message sur l'élément à montrer à l'utilisateur.
 */
export function AiOverlay() {
  const registry = useRegistry();
  const [hl, setHl] = useState<{ id: string; message: string; key: number } | null>(null);
  const [box, setBox] = useState<Box | null>(null);

  useEffect(
    () =>
      registry.onUi((e) => {
        const el = find(e.id);
        if (!el) return;
        if (e.type === 'flash') {
          el.classList.remove('ai-flash');
          void el.offsetWidth; // relance l'animation
          el.classList.add('ai-flash');
          setTimeout(() => el.classList.remove('ai-flash'), 1300);
        } else {
          el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          setHl({ id: e.id, message: e.message, key: Date.now() });
        }
      }),
    [registry],
  );

  // Suit la position de l'élément (scroll, redimensionnement) tant que la bulle est affichée.
  useEffect(() => {
    if (!hl) return;
    let raf = 0;
    const tick = () => {
      const el = find(hl.id);
      if (el) {
        const r = el.getBoundingClientRect();
        setBox((b) => (b && b.top === r.top && b.left === r.left && b.width === r.width && b.height === r.height ? b : { top: r.top, left: r.left, width: r.width, height: r.height }));
      } else setBox(null);
      raf = requestAnimationFrame(tick);
    };
    tick();
    const timer = setTimeout(() => setHl(null), 9000);
    const close = () => setHl(null);
    window.addEventListener('pointerdown', close);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      window.removeEventListener('pointerdown', close);
    };
  }, [hl]);

  if (!hl || !box) return null;
  const below = box.top + box.height + 90 < window.innerHeight;
  return (
    <div className="ai-overlay" key={hl.key}>
      <div className="ai-hl-box" style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }} />
      {hl.message && (
        <div
          className={`ai-hl-bubble ${below ? 'below' : 'above'}`}
          style={{
            left: Math.max(12, Math.min(box.left, window.innerWidth - 300)),
            ...(below ? { top: box.top + box.height + 14 } : { top: box.top - 14 }),
          }}
        >
          <span className="ai-hl-icon">✦</span> {hl.message}
        </div>
      )}
    </div>
  );
}
