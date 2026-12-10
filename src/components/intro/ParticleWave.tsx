import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { FORGEX_SYMBOL_PATHS } from './LogoMark';

export interface ParticleWaveHandle {
  renderFrame: (params: {
    elapsedMs: number;
    /** 0..1 coalesce progress of gravity dots forming center dot-matrix F */
    coalesceProgress: number;
    /** 0..1 visibility of dot-matrix F swarm (active 0.0-4.3s) */
    matrixAlpha: number;
    /** Global opacity of the slow 3D antigravity dot wave & micro star dust */
    waveAlpha: number;
    symbolBox: { left: number; top: number; width: number; height: number } | null;
  }) => void;
  clear: () => void;
}

interface GravityDot {
  colNorm: number;
  rowNorm: number;
  phase: number;
  baseRadius: number;
  hueBucket: number;
}

interface StarDot {
  xNorm: number;
  yNorm: number;
  r: number;
  alpha: number;
  phase: number;
}

interface SymbolGravityDot {
  nx: number;
  ny: number;
  startDx: number;
  startDy: number;
  swirlPhase: number;
  r: number;
  rgb: string;
}

const GRAVITY_WAVE_PALETTE = [
  '226, 236, 255', // crisp silver-white antigravity dot
  '11, 61, 255',   // #0B3DFF deep blue
  '0, 200, 255',   // #00C8FF cyan
  '124, 77, 255',  // #7C4DFF violet
  '224, 64, 251',  // #E040FB magenta
  '255, 90, 31',   // #FF5A1F warm orange
] as const;

function colorForSymbolDot(ny: number, isOrbit: boolean): string {
  if (isOrbit) return '127, 227, 255';
  if (ny < 0.22) return '255, 90, 31';   // #FF5A1F
  if (ny < 0.36) return '224, 64, 251';  // #E040FB
  if (ny < 0.56) return '124, 77, 255';  // #7C4DFF
  if (ny < 0.78) return '0, 200, 255';   // #00C8FF
  return '11, 61, 255';                  // #0B3DFF
}

function buildGravityWaveGrid(): GravityDot[] {
  const dots: GravityDot[] = [];
  const cols = 46;
  const rows = 10;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const hash = ((c * 73856093) ^ (r * 19349663)) >>> 0;
      dots.push({
        colNorm: c / (cols - 1),
        rowNorm: r / (rows - 1),
        phase: (hash % 628) / 100,
        baseRadius: 1.05 + ((hash >>> 4) % 10) * 0.14,
        hueBucket: hash % 9 === 0 ? 1 + (hash % 5) : 0,
      });
    }
  }
  return dots;
}

function buildStars(count: number): StarDot[] {
  const stars: StarDot[] = [];
  let seed = 104729;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = 0; i < count; i++) {
    stars.push({
      xNorm: rand(),
      yNorm: rand(),
      r: 0.5 + rand() * 0.85,
      alpha: 0.08 + rand() * 0.24,
      phase: rand() * Math.PI * 2,
    });
  }
  return stars;
}

function sampleSymbolGravityDots(): SymbolGravityDot[] {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') {
    return [];
  }
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = 272;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  const path = new Path2D(FORGEX_SYMBOL_PATHS.fShape);
  const out: SymbolGravityDot[] = [];
  let seed = 41957;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  // Sample filled F glyph dot-matrix points for lush slow gravity gather
  const step = 6.2;
  for (let y = 22; y <= 252; y += step) {
    for (let x = 60; x <= 202; x += step) {
      const px = x + (rand() - 0.5) * 2.0;
      const py = y + (rand() - 0.5) * 2.0;
      if (ctx.isPointInPath(path, px, py)) {
        const nx = px / 240;
        const ny = py / 272;
        out.push({
          nx,
          ny,
          startDx: (rand() - 0.5) * 0.82,
          startDy: 0.1 + rand() * 0.52,
          swirlPhase: (rand() - 0.5) * Math.PI * 2,
          r: 1.25 + rand() * 1.1,
          rgb: colorForSymbolDot(ny, false),
        });
      }
    }
  }

  // Orbit dots along curved ellipsis arc
  for (let i = 0; i < 36; i++) {
    const theta = (i / 35) * Math.PI * 2;
    const ox = 125 + Math.cos(theta) * 90;
    const oy = 132 + Math.sin(theta) * 21;
    const angle = -0.25;
    const rx = 125 + (ox - 125) * Math.cos(angle) - (oy - 132) * Math.sin(angle);
    const ry = 132 + (ox - 125) * Math.sin(angle) + (oy - 132) * Math.cos(angle);
    out.push({
      nx: rx / 240,
      ny: ry / 272,
      startDx: (rand() - 0.5) * 0.72,
      startDy: 0.08 + rand() * 0.42,
      swirlPhase: (rand() - 0.5) * Math.PI * 2,
      r: 0.95 + rand() * 0.65,
      rgb: colorForSymbolDot(ry / 272, true),
    });
  }

  return out;
}

export const ParticleWave = forwardRef<ParticleWaveHandle>((_, ref) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveGridRef = useRef<GravityDot[]>(buildGravityWaveGrid());
  const starRef = useRef<StarDot[]>(buildStars(60));
  const symbolDotsRef = useRef<SymbolGravityDot[] | null>(null);

  useEffect(() => {
    if (!symbolDotsRef.current) {
      symbolDotsRef.current = sampleSymbolGravityDots();
    }
  }, []);

  useImperativeHandle(ref, () => ({
    clear() {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    },

    renderFrame({ elapsedMs, coalesceProgress, matrixAlpha, waveAlpha, symbolBox }) {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;

      const cssW = window.innerWidth;
      const cssH = window.innerHeight;
      if (cssW <= 0 || cssH <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      // Slow meditative antigravity time dilation for smooth 1-minute ambient drift
      const t = elapsedMs * 0.00028;

      // 1. Subtle deep-space background stars
      if (waveAlpha > 0.005) {
        const stars = starRef.current;
        for (let i = 0; i < stars.length; i++) {
          const s = stars[i];
          const twinkle = 0.72 + 0.28 * Math.sin(t * 2.1 + s.phase);
          ctx.fillStyle = `rgba(218, 232, 255, ${(s.alpha * twinkle * waveAlpha).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(s.xNorm * cssW, s.yNorm * cssH, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 2. Slow undulating 3D Antigravity dot wave ribbon (mirrors Google Antigravity field)
      if (waveAlpha > 0.008) {
        const dots = waveGridRef.current;
        for (let i = 0; i < dots.length; i++) {
          const d = dots[i];
          const u = d.colNorm;
          const v = d.rowNorm - 0.5;
          const crest =
            Math.sin(u * Math.PI * 2.8 - t * 0.85 + v * 2.2) * 0.145 +
            Math.cos(u * Math.PI * 1.5 + t * 0.55 - v * 1.7) * 0.085;

          const px = (u * 1.12 - 0.06) * cssW + Math.sin(t * 0.7 + d.phase) * 7;
          const py = (0.5 + crest + v * 0.58) * cssH;

          const edgeFade = Math.sin(Math.min(1, Math.max(0, u)) * Math.PI);
          const depthGlow = Math.max(0, 1 - Math.abs(v) * 1.75);
          const alpha = (0.08 + depthGlow * 0.34) * edgeFade * waveAlpha;
          if (alpha < 0.01) continue;

          const rgb = GRAVITY_WAVE_PALETTE[d.hueBucket];
          const rad = Math.max(0.5, d.baseRadius * (0.85 + depthGlow * 0.4));
          ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 3. Slow antigravity swarm converging seamlessly into the F dot-matrix silhouette
      if (matrixAlpha > 0.008 && symbolBox && symbolDotsRef.current) {
        ctx.globalCompositeOperation = 'screen';
        const dots = symbolDotsRef.current;
        const p = Math.max(0, Math.min(1, coalesceProgress));
        // Gentle sustained ease curve so gravity dots drift slowly throughout full 3.4s gather
        const ease = 1 - Math.pow(1 - p, 2.05);
        const scatter = 1 - ease;
        const dotScale = Math.max(0.75, Math.min(1.9, symbolBox.width / 175));

        for (let i = 0; i < dots.length; i++) {
          const dot = dots[i];
          const tx = symbolBox.left + dot.nx * symbolBox.width;
          const ty = symbolBox.top + dot.ny * symbolBox.height;
          const swirl = Math.sin(p * Math.PI) * 0.055 * Math.cos(dot.swirlPhase + t * 2);
          const sx = tx + (dot.startDx * scatter + swirl * scatter) * cssW;
          const sy = ty + dot.startDy * scatter * cssH;

          const alpha = Math.min(1, matrixAlpha * (0.28 + ease * 0.72));
          const r = dot.r * dotScale * (0.9 + scatter * 0.3);

          ctx.fillStyle = `rgba(${dot.rgb}, ${(alpha * 0.24).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, r * 2.0, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = `rgba(${dot.rgb}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    },
  }));

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
      }}
    />
  );
});

ParticleWave.displayName = 'ParticleWave';
