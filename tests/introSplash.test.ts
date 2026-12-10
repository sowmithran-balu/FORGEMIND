import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LogoMark, FORGEX_SYMBOL_PATHS } from '../src/components/intro/LogoMark';
import {
  INTRO_BRAND,
  INTRO_COLORS,
  INTRO_EASE_IN_OUT,
  INTRO_SHORT_TIMINGS,
  INTRO_TIMINGS,
} from '../src/components/intro/introConfig';

const ROOT = path.resolve(__dirname, '..');

describe('ForgeX MultiAgent 1-minute (60s) Keynote intro specification', () => {
  it('defines exact 60000ms sequence milestones, palette, easing, and wordmark', () => {
    expect(INTRO_COLORS.bg).toBe('#000000');
    expect(INTRO_COLORS.deepBlue).toBe('#0B3DFF');
    expect(INTRO_COLORS.cyan).toBe('#00C8FF');
    expect(INTRO_COLORS.violet).toBe('#7C4DFF');
    expect(INTRO_COLORS.magenta).toBe('#E040FB');
    expect(INTRO_COLORS.warmOrange).toBe('#FF5A1F');
    expect(INTRO_EASE_IN_OUT).toBe('cubic-bezier(0.45, 0, 0.55, 1)');
    expect(`${INTRO_BRAND.primary} ${INTRO_BRAND.secondary}`).toBe('ForgeX MultiAgent');

    expect(INTRO_TIMINGS.wispEndMs).toBe(3500);
    expect(INTRO_TIMINGS.materializeEndMs).toBe(11500);
    expect(INTRO_TIMINGS.settleHoldEndMs).toBe(15000);
    expect(INTRO_TIMINGS.lockupSlideEndMs).toBe(18500);
    expect(INTRO_TIMINGS.forgeXInEndMs).toBe(21500);
    expect(INTRO_TIMINGS.multiAgentInEndMs).toBe(24500);
    expect(INTRO_TIMINGS.dollyHoldEndMs).toBe(54500);
    expect(INTRO_TIMINGS.workspaceTransitionEndMs).toBe(57500);
    expect(INTRO_TIMINGS.settleWorkspaceEndMs).toBe(60000);
    expect(INTRO_SHORT_TIMINGS.workspaceTransitionEndMs).toBe(1500);
  });

  it('renders pure vector fluid glass-ribbon SVG mark with geometricPrecision', () => {
    const html = renderToStaticMarkup(React.createElement(LogoMark, { settled: false }));
    expect(html).toContain('<svg');
    expect(html).toContain('shape-rendering="geometricPrecision"');
    expect(html).toContain('text-rendering="geometricPrecision"');
    expect(html).toContain('linearGradient');
    expect(html).toContain(FORGEX_SYMBOL_PATHS.fShape);
    expect(html).toContain(FORGEX_SYMBOL_PATHS.ribbonHighlight);
    expect(html).not.toMatch(/<(img|video|gif|audio)/i);
  });

  it('uses silent local Inter Light (300) and Bold (700) fonts with zero extra overlay text', () => {
    const font300 = path.join(ROOT, 'node_modules/@fontsource/inter/files/inter-latin-300-normal.woff2');
    const font700 = path.join(ROOT, 'node_modules/@fontsource/inter/files/inter-latin-700-normal.woff2');
    expect(fs.existsSync(font300)).toBe(true);
    expect(fs.existsSync(font700)).toBe(true);

    const introSrc = fs.readFileSync(path.join(ROOT, 'src/components/intro/IntroSplash.tsx'), 'utf8');
    expect(introSrc).not.toMatch(/Click or press Esc|watermark/i);
  });
});
