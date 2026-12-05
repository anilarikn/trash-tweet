import { detectBackground } from './fire/engine';

/**
 * Real-looking pieces of a post without reading its pixels: the post's DOM is
 * cloned and each clone is cut with `clip-path`. Clones render normally, so
 * cross-origin images look exactly like the original. Videos and canvases are
 * snapshotted onto a <canvas> (drawing a cross-origin frame taints that
 * canvas, but a tainted canvas still displays).
 */

const INHERITED = [
  'color', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing',
  'wordSpacing', 'textAlign', 'direction', 'textTransform', 'webkitFontSmoothing',
] as const;

export interface FragmentLayer {
  /** Fixed container positioned over the original element. */
  readonly root: HTMLElement;
  readonly width: number;
  readonly height: number;
  /** Background color used as the "paper" of the pieces. */
  readonly paper: string;
  /** Text color, for crumbs/debris. */
  readonly ink: string;
  /** Add a new clone of the post, cut with the given clip-path. */
  piece(clipPath: string): HTMLElement;
  /** Re-align the layer with the original element (scrolling). Returns its rect. */
  follow(): DOMRect;
  dispose(): void;
}

export function createFragmentLayer(el: HTMLElement, maxPieces = 24): FragmentLayer {
  const rect = el.getBoundingClientRect();
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  const cs = getComputedStyle(el);
  const bg = detectBackground(el).map((v) => Math.round(v * 255));
  const paper = `rgb(${bg[0]},${bg[1]},${bg[2]})`;

  // Template clone: no ids, no live media, same inherited text styles.
  const template = el.cloneNode(true) as HTMLElement;
  template.removeAttribute('id');
  template.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  template.querySelectorAll('.bb-action').forEach((n) => n.remove());
  // Copies are for looks only: nothing in them may load, run or be focused.
  template.querySelectorAll('iframe, script, object, embed, form').forEach((n) => n.remove());
  template.setAttribute('inert', '');
  const sources: (HTMLVideoElement | HTMLCanvasElement)[] = [];
  const liveMedia = Array.from(el.querySelectorAll<HTMLVideoElement | HTMLCanvasElement>('video, canvas'));
  Array.from(template.querySelectorAll<HTMLElement>('video, canvas')).forEach((node, i) => {
    const src = liveMedia[i];
    const r = src?.getBoundingClientRect();
    const snap = document.createElement('canvas');
    snap.dataset.bbSnap = String(sources.length);
    snap.width = Math.max(1, Math.round(r?.width ?? 1));
    snap.height = Math.max(1, Math.round(r?.height ?? 1));
    snap.style.cssText = `width:${r?.width ?? 0}px;height:${r?.height ?? 0}px;display:block;background:#000`;
    node.replaceWith(snap);
    if (src) sources.push(src);
  });
  Object.assign(template.style, {
    position: 'absolute',
    left: '0px',
    top: '0px',
    width: `${w}px`,
    height: `${h}px`,
    margin: '0px',
    boxSizing: 'border-box',
    visibility: 'visible',
    opacity: '1',
    transform: 'none',
    pointerEvents: 'none',
    willChange: 'transform',
    backgroundColor: cs.backgroundColor && !/rgba\(.*,\s*0\)|transparent/.test(cs.backgroundColor) ? cs.backgroundColor : paper,
  } satisfies Partial<CSSStyleDeclaration>);

  const root = document.createElement('div');
  root.className = 'bb-fragments';
  root.setAttribute('aria-hidden', 'true');
  const parentStyle = getComputedStyle(el.parentElement ?? el);
  for (const k of INHERITED) {
    const v = (parentStyle as unknown as Record<string, string>)[k];
    if (v) (root.style as unknown as Record<string, string>)[k] = v;
  }
  Object.assign(root.style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    width: `${w}px`,
    height: `${h}px`,
    pointerEvents: 'none',
    zIndex: '2147482990',
    transform: `translate(${rect.left}px, ${rect.top}px)`,
  } satisfies Partial<CSSStyleDeclaration>);
  // Inside <body> so page-level CSS variables still apply to the clones.
  (document.body ?? document.documentElement).appendChild(root);

  let count = 0;
  return {
    root,
    width: w,
    height: h,
    paper,
    ink: cs.color || '#888',
    piece(clipPath: string) {
      const node = template.cloneNode(true) as HTMLElement;
      node.style.clipPath = clipPath;
      if (count++ < maxPieces) {
        node.querySelectorAll<HTMLCanvasElement>('canvas[data-bb-snap]').forEach((c) => {
          const src = sources[Number(c.dataset.bbSnap)];
          try {
            if (src) c.getContext('2d')?.drawImage(src, 0, 0, c.width, c.height);
          } catch {
            /* unavailable frame: keep the black placeholder */
          }
        });
      }
      root.appendChild(node);
      return node;
    },
    follow() {
      const r = el.getBoundingClientRect();
      root.style.transform = `translate(${r.left}px, ${r.top}px)`;
      return r;
    },
    dispose() {
      root.remove();
    },
  };
}
