import React, { useId } from 'react';
import { INTRO_COLORS } from './introConfig';

export interface LogoMarkProps {
  className?: string;
  warmOverlayRef?: React.Ref<SVGRectElement>;
  sheenRef?: React.Ref<SVGPathElement>;
  starRef?: React.Ref<SVGGElement>;
  settled?: boolean;
}

/**
 * Pure vector fluid glass-ribbon "F" mark with curved orbital ring.
 * Gradient flow from base to tip: Deep Blue (#0B3DFF) -> Cyan (#00C8FF) -> Violet (#7C4DFF) -> Magenta-Orange (#E040FB -> #FF5A1F).
 */
export const FORGEX_SYMBOL_PATHS = {
  fShape:
    'M 64 248 C 72 214 78 164 88 118 C 98 70 116 34 146 25 C 166 19 180 30 185 48 C 170 43 152 46 139 62 C 127 77 121 97 118 111 C 142 99 167 99 186 113 C 193 118 197 126 199 133 C 181 121 156 121 117 136 C 114 166 108 197 96 223 C 87 241 75 249 64 248 Z',
  // Delicate inner specular glass-ribbon highlight along left spine and upper curve
  ribbonHighlight:
    'M 72 238 C 81 196 89 144 98 104 C 108 62 125 36 149 29 C 160 26 170 30 176 38',
  orbitBack:
    'M 34 156 C 28 140 67 114 126 102 C 181 91 217 95 217 109',
  orbitFront:
    'M 217 109 C 217 125 174 149 116 161 C 62 172 39 170 34 156',
  starFlare:
    'M 0 -9 L 1.6 -1.6 L 9 0 L 1.6 1.6 L 0 9 L -1.6 1.6 L -9 0 L -1.6 -1.6 Z',
} as const;

export const LogoMark: React.FC<LogoMarkProps> = ({
  className,
  warmOverlayRef,
  sheenRef,
  starRef,
  settled = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const gradSpectralId = `fx-spectral-${uid}`;
  const gradCoolId = `fx-cool-${uid}`;
  const gradOrbitId = `fx-orbit-${uid}`;
  const gradSheenId = `fx-sheen-${uid}`;
  const clipId = `fx-clip-${uid}`;

  return (
    <svg
      viewBox="0 0 240 272"
      width="100%"
      height="100%"
      shapeRendering="geometricPrecision"
      textRendering="geometricPrecision"
      className={className}
      aria-label="ForgeX Logo"
      role="img"
    >
      <defs>
        {/* Base cool blue-cyan-violet glass foundation (active during initial materialization) */}
        <linearGradient id={gradCoolId} x1="25%" y1="98%" x2="72%" y2="4%">
          <stop offset="0%" stopColor={INTRO_COLORS.deepBlue} />
          <stop offset="48%" stopColor={INTRO_COLORS.cyan} />
          <stop offset="100%" stopColor={INTRO_COLORS.violet} />
        </linearGradient>

        {/* Full warmed spectral gradient: Deep Blue base -> Cyan -> Violet stem -> Magenta-Orange top curve */}
        <linearGradient id={gradSpectralId} x1="26%" y1="98%" x2="66%" y2="4%">
          <stop offset="0%" stopColor={INTRO_COLORS.deepBlue} />
          <stop offset="28%" stopColor={INTRO_COLORS.cyan} />
          <stop offset="56%" stopColor={INTRO_COLORS.violet} />
          <stop offset="80%" stopColor={INTRO_COLORS.magenta} />
          <stop offset="100%" stopColor={INTRO_COLORS.warmOrange} />
        </linearGradient>

        {/* Crisp glass specular ribbon highlight */}
        <linearGradient id={gradSheenId} x1="0%" y1="100%" x2="80%" y2="0%">
          <stop offset="0%" stopColor="#90E0FF" stopOpacity="0.18" />
          <stop offset="52%" stopColor="#FFFFFF" stopOpacity="0.52" />
          <stop offset="100%" stopColor="#FFD2B8" stopOpacity="0.32" />
        </linearGradient>

        {/* Translucent orbital ring gradient */}
        <linearGradient id={gradOrbitId} x1="0%" y1="65%" x2="100%" y2="25%">
          <stop offset="0%" stopColor={INTRO_COLORS.deepBlue} stopOpacity="0.4" />
          <stop offset="38%" stopColor={INTRO_COLORS.cyan} stopOpacity="0.95" />
          <stop offset="72%" stopColor="#D8F8FF" stopOpacity="0.98" />
          <stop offset="100%" stopColor={INTRO_COLORS.violet} stopOpacity="0.72" />
        </linearGradient>

        <clipPath id={clipId}>
          <path d={FORGEX_SYMBOL_PATHS.fShape} />
        </clipPath>
      </defs>

      {/* Back orbital arc */}
      <path
        d={FORGEX_SYMBOL_PATHS.orbitBack}
        fill="none"
        stroke={`url(#${gradOrbitId})`}
        strokeWidth="1.45"
        strokeLinecap="round"
        opacity={settled ? 0.62 : 0.7}
      />

      {/* Glass-ribbon F mark body */}
      <g clipPath={`url(#${clipId})`}>
        {/* Cool blue base layer */}
        {!settled && (
          <path d={FORGEX_SYMBOL_PATHS.fShape} fill={`url(#${gradCoolId})`} />
        )}
        {/* Warming magenta-orange top gradient layer (fades up 0.5-1.5s, permanently opaque when settled) */}
        <rect
          ref={warmOverlayRef}
          x="0"
          y="0"
          width="240"
          height="272"
          fill={`url(#${gradSpectralId})`}
          style={{ opacity: settled ? 1 : 0.15 }}
        />
        {/* Crisp translucent glass-ribbon specular edge highlight */}
        <path
          ref={sheenRef}
          d={FORGEX_SYMBOL_PATHS.ribbonHighlight}
          fill="none"
          stroke={`url(#${gradSheenId})`}
          strokeWidth="3.2"
          strokeLinecap="round"
          style={{ opacity: settled ? 0.55 : 0.2 }}
        />
      </g>

      {/* Front orbital arc crossing stem */}
      <path
        d={FORGEX_SYMBOL_PATHS.orbitFront}
        fill="none"
        stroke={`url(#${gradOrbitId})`}
        strokeWidth="2.0"
        strokeLinecap="round"
      />

      {/* Minimal star accent perched smoothly on right orbital arc */}
      <g ref={starRef} transform="translate(198, 97)">
        <path d={FORGEX_SYMBOL_PATHS.starFlare} fill="#EDF9FF" />
        <circle cx="0" cy="0" r="2" fill="#FFFFFF" />
      </g>
    </svg>
  );
};
