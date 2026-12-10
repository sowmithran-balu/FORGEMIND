export const INTRO_COLORS = {
  bg: '#000000',
  deepBlue: '#0B3DFF',
  cyan: '#00C8FF',
  violet: '#7C4DFF',
  magenta: '#E040FB',
  warmOrange: '#FF5A1F',
  orbitCyan: '#7FE3FF',
  brandPrimary: '#FFFFFF',
  brandSecondaryStart: 'rgba(255, 255, 255, 0.45)',
  brandSecondaryEnd: 'rgba(255, 255, 255, 0.85)',
} as const;

export const INTRO_EASE_IN_OUT = 'cubic-bezier(0.45, 0, 0.55, 1)' as const;
export const INTRO_EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)' as const;

/**
 * 60.0-second (1 minute) slow Antigravity + Keynote logo showcase sequence:
 *   0.0 -  3.5s:  pure black, slow 3D antigravity dot wave & blue core gather
 *   3.5 - 11.5s:  gravity dots coalesce smoothly into dot-matrix F as ribbon materializes
 *  11.5 - 15.0s:  dot-matrix dissolves cleanly into crisp silky ribbon over drifting wave
 *  15.0 - 18.5s:  smooth scale down to icon size & drift left of center (ease-in-out, no bounce)
 *  18.5 - 21.5s:  "ForgeX" Bold white fades in with gentle left-to-right light-sweep
 *  21.5 - 24.5s:  "MultiAgent" Light gray brightening to ~85% white fades in
 *  24.5 - 54.5s:  serene 30s ambient showcase (slow 3D gravity dots wave behind + gentle 2% dolly-in)
 *  54.5 - 57.5s:  workspace transition (wordmark fades, icon glides to header, black dissolves via radial bloom into IDE panels)
 *  57.5 - 60.0s:  workspace settled cleanly with glowing borders softening out
 */
export const INTRO_TIMINGS = {
  wispEndMs: 3500,
  materializeEndMs: 11500,
  settleHoldEndMs: 15000,
  lockupSlideEndMs: 18500,
  forgeXInEndMs: 21500,
  multiAgentInEndMs: 24500,
  dollyHoldEndMs: 54500,
  workspaceTransitionEndMs: 57500,
  settleWorkspaceEndMs: 60000,
  shortDurationMs: 1500,
  reducedMotionMs: 1000,
  skipFadeMs: 220,
} as const;

export const INTRO_SHORT_TIMINGS = {
  wispEndMs: 80,
  materializeEndMs: 340,
  settleHoldEndMs: 460,
  lockupSlideEndMs: 680,
  forgeXInEndMs: 840,
  multiAgentInEndMs: 980,
  dollyHoldEndMs: 1120,
  workspaceTransitionEndMs: 1500,
} as const;

export const INTRO_BRAND = {
  primary: 'ForgeX',
  secondary: 'MultiAgent',
} as const;
