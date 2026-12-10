import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LogoMark } from './LogoMark';
import { ParticleWave, ParticleWaveHandle } from './ParticleWave';
import {
  INTRO_BRAND,
  INTRO_COLORS,
  INTRO_EASE_IN_OUT,
  INTRO_EASE_OUT,
  INTRO_SHORT_TIMINGS,
  INTRO_TIMINGS,
} from './introConfig';
import './introFonts.css';

export interface IntroSplashProps {
  onFinish: () => void;
  /** Fired right at 6.0s when workspace transition & panel slide-in begin */
  onWorkspaceReveal?: () => void;
  /** Play condensed 1.5s replay instead of full 10.0s launch intro */
  shortMode?: boolean;
}

export const IntroSplash: React.FC<IntroSplashProps> = ({
  onFinish,
  onWorkspaceReveal,
  shortMode = false,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const bloomRef = useRef<HTMLDivElement | null>(null);
  const lockupRef = useRef<HTMLDivElement | null>(null);
  const logoStageRef = useRef<HTMLDivElement | null>(null);
  const glowLayerRef = useRef<HTMLDivElement | null>(null);
  const wordmarkWrapRef = useRef<HTMLDivElement | null>(null);
  const primaryWordRef = useRef<HTMLSpanElement | null>(null);
  const primarySweepRef = useRef<HTMLSpanElement | null>(null);
  const secondaryWordRef = useRef<HTMLSpanElement | null>(null);
  const warmOverlayRef = useRef<SVGRectElement | null>(null);
  const sheenRef = useRef<SVGPathElement | null>(null);
  const starRef = useRef<SVGGElement | null>(null);
  const particleWaveRef = useRef<ParticleWaveHandle | null>(null);

  const onFinishRef = useRef(onFinish);
  const onWorkspaceRevealRef = useRef(onWorkspaceReveal);
  onFinishRef.current = onFinish;
  onWorkspaceRevealRef.current = onWorkspaceReveal;

  const finishedRef = useRef(false);
  const skippingRef = useRef(false);
  const revealFiredRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const animationsRef = useRef<Animation[]>([]);

  const [reducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  const cancelRunningAnimations = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    animationsRef.current.forEach((anim) => {
      try {
        anim.cancel();
      } catch {
        // ignore
      }
    });
    animationsRef.current = [];
  }, []);

  const triggerRevealOnce = useCallback(() => {
    if (revealFiredRef.current) return;
    revealFiredRef.current = true;
    onWorkspaceRevealRef.current?.();
  }, []);

  const complete = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    triggerRevealOnce();
    const root = rootRef.current;
    if (root) {
      root.style.opacity = '0';
      root.style.visibility = 'hidden';
      root.style.pointerEvents = 'none';
    }
    cancelRunningAnimations();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        onFinishRef.current();
      });
    });
  }, [cancelRunningAnimations, triggerRevealOnce]);

  const handleSkip = useCallback(() => {
    if (finishedRef.current || skippingRef.current) return;
    skippingRef.current = true;
    triggerRevealOnce();
    cancelRunningAnimations();

    const root = rootRef.current;
    if (root && typeof root.animate === 'function') {
      const fade = root.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: INTRO_TIMINGS.skipFadeMs,
        easing: INTRO_EASE_OUT,
        fill: 'forwards',
      });
      animationsRef.current.push(fade);
      fade.onfinish = () => complete();
      window.setTimeout(complete, INTRO_TIMINGS.skipFadeMs + 50);
    } else {
      complete();
    }
  }, [cancelRunningAnimations, complete, triggerRevealOnce]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        handleSkip();
      } else {
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [handleSkip]);

  useEffect(() => {
    let unmounted = false;
    finishedRef.current = false;
    skippingRef.current = false;
    revealFiredRef.current = false;
    const prefersReduced = reducedMotion;

    const scheduleTimerIds: number[] = [];
    const trackTimer = (fn: () => void, ms: number) => {
      const id = window.setTimeout(fn, ms);
      scheduleTimerIds.push(id);
      return id;
    };

    const preloadFonts = async (): Promise<void> => {
      try {
        if (document.fonts && typeof document.fonts.load === 'function') {
          await Promise.race([
            Promise.all([
              document.fonts.load('300 42px "ForgeX Sans"'),
              document.fonts.load('700 42px "ForgeX Sans"'),
              document.fonts.ready,
            ]),
            new Promise((r) => trackTimer(() => r(undefined), 500)),
          ]);
        }
      } catch {
        // fallback for headless / jsdom
      }
    };

    preloadFonts().then(() => {
      if (unmounted || skippingRef.current || finishedRef.current) return;

      if (prefersReduced) {
        triggerRevealOnce();
        const root = rootRef.current;
        const lockup = lockupRef.current;
        if (lockup && typeof lockup.animate === 'function') {
          animationsRef.current.push(
            lockup.animate([{ opacity: 0 }, { opacity: 1 }], {
              duration: 300,
              easing: 'ease-out',
              fill: 'forwards',
            })
          );
        }
        trackTimer(() => {
          if (unmounted || skippingRef.current) return;
          if (root && typeof root.animate === 'function') {
            const fadeOut = root.animate([{ opacity: 1 }, { opacity: 0 }], {
              duration: 280,
              easing: INTRO_EASE_OUT,
              fill: 'forwards',
            });
            animationsRef.current.push(fadeOut);
            fadeOut.onfinish = () => complete();
          }
          trackTimer(complete, 320);
        }, INTRO_TIMINGS.reducedMotionMs - 280);
        return;
      }

      const T = shortMode ? INTRO_SHORT_TIMINGS : INTRO_TIMINGS;
      const root = rootRef.current;
      const backdrop = backdropRef.current;
      const bloom = bloomRef.current;
      const lockup = lockupRef.current;
      const stage = logoStageRef.current;
      const glow = glowLayerRef.current;
      const wordWrap = wordmarkWrapRef.current;
      const primaryWord = primaryWordRef.current;
      const primarySweep = primarySweepRef.current;
      const secondaryWord = secondaryWordRef.current;
      const warmOverlay = warmOverlayRef.current;
      const sheen = sheenRef.current;
      const star = starRef.current;

      if (
        !root ||
        !backdrop ||
        !bloom ||
        !lockup ||
        !stage ||
        !glow ||
        !wordWrap ||
        !primaryWord ||
        !secondaryWord
      ) {
        complete();
        return;
      }

      const HERO_SCALE = 2.35;
      const computeCenterShift = () => {
        const sOffsetLeft = stage.offsetLeft;
        const sW = stage.offsetWidth || 64;
        const lW = lockup.offsetWidth || 440;
        return Math.round(lW / 2 - (sOffsetLeft + sW / 2));
      };

      const initialShiftPx = computeCenterShift();
      stage.style.opacity = '0';
      stage.style.transform = `translate3d(${initialShiftPx}px, 0px, 0px) scale(${(HERO_SCALE * 0.84).toFixed(4)})`;
      stage.style.willChange = 'transform, opacity';
      glow.style.willChange = 'filter';
      wordWrap.style.opacity = '1';
      primaryWord.style.opacity = '0';
      secondaryWord.style.opacity = '0';

      const startAt = performance.now();
      let materializeTriggered = false;
      let sharpenTriggered = false;
      let slideTriggered = false;
      let forgeXTriggered = false;
      let multiAgentTriggered = false;
      let dollyTriggered = false;
      let transitionTriggered = false;
      let canvasStopped = false;

      const tick = (now: number) => {
        if (unmounted || skippingRef.current || finishedRef.current) return;
        const elapsed = now - startAt;
        root.dataset.introElapsed = String(Math.round(elapsed));

        const liveW = stage.offsetWidth || 64;
        const liveH = stage.offsetHeight || 72;
        const heroW = liveW * HERO_SCALE;
        const heroH = liveH * HERO_SCALE;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const symbolBox = {
          left: (vw - heroW) / 2,
          top: (vh - heroH) / 2,
          width: heroW,
          height: heroH,
        };

        // 1. Slow 3D Antigravity dot wave + gravity dot swarm coalescing into center F dot-matrix
        if (!canvasStopped) {
          let coalesceProgress = 0;
          let matrixAlpha = 0;
          let waveAlpha = Math.min(1, elapsed / Math.max(180, T.wispEndMs * 0.8));

          if (elapsed < T.wispEndMs) {
            const p = elapsed / T.wispEndMs;
            coalesceProgress = p * 0.28;
            matrixAlpha = p * 0.42;
          } else if (elapsed < T.materializeEndMs) {
            const p = (elapsed - T.wispEndMs) / (T.materializeEndMs - T.wispEndMs);
            coalesceProgress = Math.min(1, 0.28 + p * 0.72);
            matrixAlpha = Math.min(1, 0.42 + p * 0.58);
          } else if (elapsed < T.settleHoldEndMs) {
            // Smooth cross-dissolve from dot-matrix F -> razor sharp glass ribbon (gravity wave stays alive behind!)
            const p = (elapsed - T.materializeEndMs) / (T.settleHoldEndMs - T.materializeEndMs);
            coalesceProgress = 1;
            matrixAlpha = Math.max(0, 1 - p);
          } else if (elapsed >= T.dollyHoldEndMs) {
            const outP = Math.min(
              1,
              (elapsed - T.dollyHoldEndMs) / Math.max(100, (T.workspaceTransitionEndMs - T.dollyHoldEndMs) * 0.65)
            );
            waveAlpha = Math.max(0, 1 - outP);
            if (waveAlpha <= 0.01) {
              canvasStopped = true;
              particleWaveRef.current?.clear();
            }
          }

          if (!canvasStopped) {
            particleWaveRef.current?.renderFrame({
              elapsedMs: elapsed,
              coalesceProgress,
              matrixAlpha,
              waveAlpha,
              symbolBox,
            });
          }
        }

        // 2. 0.5s - 1.5s: Materialize large ribbon F with volumetric glow & upward warm gradient
        if (elapsed >= T.wispEndMs && !materializeTriggered) {
          materializeTriggered = true;
          const dur = T.materializeEndMs - T.wispEndMs;
          const shiftPx = computeCenterShift();

          if (typeof stage.animate === 'function') {
            animationsRef.current.push(
              stage.animate(
                [
                  {
                    opacity: 0,
                    transform: `translate3d(${shiftPx}px, 0px, 0px) scale(${(HERO_SCALE * 0.84).toFixed(4)})`,
                  },
                  {
                    opacity: 1,
                    transform: `translate3d(${shiftPx}px, 0px, 0px) scale(${HERO_SCALE})`,
                  },
                ],
                { duration: dur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          } else {
            stage.style.opacity = '1';
          }

          if (warmOverlay && typeof warmOverlay.animate === 'function') {
            animationsRef.current.push(
              warmOverlay.animate(
                [{ opacity: 0.12 }, { opacity: 1 }],
                { duration: dur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          } else if (warmOverlay) {
            warmOverlay.style.opacity = '1';
          }

          if (typeof glow.animate === 'function') {
            animationsRef.current.push(
              glow.animate(
                [
                  {
                    filter:
                      'drop-shadow(0 0 18px rgba(11,61,255,0.68)) drop-shadow(0 0 46px rgba(0,200,255,0.45))',
                  },
                  {
                    filter:
                      'drop-shadow(0 0 22px rgba(0,200,255,0.58)) drop-shadow(0 0 54px rgba(124,77,255,0.42))',
                  },
                ],
                { duration: dur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          }

          if (star && typeof star.animate === 'function') {
            animationsRef.current.push(
              star.animate(
                [
                  { opacity: 0, transform: 'translate(198px, 97px) scale(0.35)' },
                  { opacity: 1, transform: 'translate(198px, 97px) scale(1.15)', offset: 0.65 },
                  { opacity: 1, transform: 'translate(198px, 97px) scale(1)' },
                ],
                { duration: dur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          }
        }

        // 3. 1.5s - 1.9s: Glow settles and edges sharpen into crisp silky ribbon
        if (elapsed >= T.materializeEndMs && !sharpenTriggered) {
          sharpenTriggered = true;
          const dur = T.settleHoldEndMs - T.materializeEndMs;

          if (typeof glow.animate === 'function') {
            animationsRef.current.push(
              glow.animate(
                [
                  {
                    filter:
                      'drop-shadow(0 0 22px rgba(0,200,255,0.58)) drop-shadow(0 0 54px rgba(124,77,255,0.42))',
                  },
                  {
                    filter:
                      'drop-shadow(0 0 4px rgba(0,200,255,0.16)) drop-shadow(0 0 10px rgba(124,77,255,0.1))',
                  },
                ],
                { duration: dur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          }

          if (sheen && typeof sheen.animate === 'function') {
            animationsRef.current.push(
              sheen.animate(
                [{ opacity: 0.2 }, { opacity: 0.6 }],
                { duration: dur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          }
        }

        // 4. 1.9s - 2.4s: Mark smoothly scales down to icon size & drifts slightly left of center
        if (elapsed >= T.settleHoldEndMs && !slideTriggered) {
          slideTriggered = true;
          const dur = T.lockupSlideEndMs - T.settleHoldEndMs;
          const shiftPx = computeCenterShift();

          if (typeof stage.animate === 'function') {
            animationsRef.current.push(
              stage.animate(
                [
                  { opacity: 1, transform: `translate3d(${shiftPx}px, 0px, 0px) scale(${HERO_SCALE})` },
                  { opacity: 1, transform: 'translate3d(0px, 0px, 0px) scale(1)' },
                ],
                { duration: dur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          } else {
            stage.style.transform = 'translate3d(0px, 0px, 0px) scale(1)';
          }

          if (typeof glow.animate === 'function') {
            animationsRef.current.push(
              glow.animate(
                [
                  {
                    filter:
                      'drop-shadow(0 0 4px rgba(0,200,255,0.16)) drop-shadow(0 0 10px rgba(124,77,255,0.1))',
                  },
                  {
                    filter:
                      'drop-shadow(0 0 0px rgba(0,200,255,0)) drop-shadow(0 0 0px rgba(124,77,255,0))',
                  },
                ],
                { duration: dur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          }
        }

        // 5. 2.4s - 2.8s: "ForgeX" BOLD white fades in + soft left-to-right light sweep
        if (elapsed >= T.lockupSlideEndMs && !forgeXTriggered) {
          forgeXTriggered = true;
          const dur = T.forgeXInEndMs - T.lockupSlideEndMs;

          if (typeof primaryWord.animate === 'function') {
            animationsRef.current.push(
              primaryWord.animate(
                [
                  { opacity: 0, transform: 'translate3d(6px, 0px, 0px)' },
                  { opacity: 1, transform: 'translate3d(0px, 0px, 0px)' },
                ],
                { duration: dur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          } else {
            primaryWord.style.opacity = '1';
          }

          if (primarySweep && typeof primarySweep.animate === 'function') {
            animationsRef.current.push(
              primarySweep.animate(
                [
                  { transform: 'translate3d(-110%, 0px, 0px)', opacity: 0 },
                  { opacity: 0.72, offset: 0.35 },
                  { transform: 'translate3d(130%, 0px, 0px)', opacity: 0 },
                ],
                { duration: dur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          }
        }

        // 6. 2.8s - 3.2s: "MultiAgent" LIGHT gray brightening to ~85% white fades in
        if (elapsed >= T.forgeXInEndMs && !multiAgentTriggered) {
          multiAgentTriggered = true;
          const dur = T.multiAgentInEndMs - T.forgeXInEndMs;

          if (typeof secondaryWord.animate === 'function') {
            animationsRef.current.push(
              secondaryWord.animate(
                [
                  {
                    opacity: 0,
                    color: INTRO_COLORS.brandSecondaryStart,
                    transform: 'translate3d(6px, 0px, 0px)',
                  },
                  {
                    opacity: 1,
                    color: INTRO_COLORS.brandSecondaryEnd,
                    transform: 'translate3d(0px, 0px, 0px)',
                  },
                ],
                { duration: dur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          } else {
            secondaryWord.style.opacity = '1';
          }
        }

        // 7. 3.2s - 6.0s: Clean hold with very slow 2% dolly-in + sharp borderless vector
        if (elapsed >= T.multiAgentInEndMs && !dollyTriggered) {
          dollyTriggered = true;
          root.dataset.settled = 'true';
          glow.style.filter = 'none';
          glow.style.willChange = 'auto';
          stage.style.willChange = 'auto';

          const holdDur = T.dollyHoldEndMs - T.multiAgentInEndMs;
          lockup.style.willChange = 'transform';
          if (typeof lockup.animate === 'function') {
            animationsRef.current.push(
              lockup.animate(
                [{ transform: 'scale(1)' }, { transform: 'scale(1.02)' }],
                { duration: holdDur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          }
        }

        // 8. 6.0s - 7.5s: WORKSPACE TRANSITION
        //    - Trigger workspace slide-in right at 6.0s
        //    - Wordmark gently fades down
        //    - Icon shrinks and glides smoothly directly to top-left header corner ([data-app-header-logo="true"])
        //    - Pure black background dissolves softly through a radial light bloom into IDE
        if (elapsed >= T.dollyHoldEndMs && !transitionTriggered) {
          transitionTriggered = true;
          triggerRevealOnce();

          const transDur = T.workspaceTransitionEndMs - T.dollyHoldEndMs;

          // Compute exact viewport delta from logo stage current rect to TopCommandBar header logo rect
          const currentStageRect = stage.getBoundingClientRect();
          const headerLogoEl = document.querySelector('[data-app-header-logo="true"]');
          const headerRect = headerLogoEl?.getBoundingClientRect();

          const targetCenterX = headerRect ? headerRect.left + headerRect.width / 2 : 18;
          const targetCenterY = headerRect ? headerRect.top + headerRect.height / 2 : 16;
          const curCenterX = currentStageRect.left + currentStageRect.width / 2;
          const curCenterY = currentStageRect.top + currentStageRect.height / 2;
          // Account for lockup's 1.02 dolly scale so the gliding icon lands dead-on the header target
          const parentScale = shortMode ? 1.0 : 1.02;
          const dx = Math.round((targetCenterX - curCenterX) / parentScale);
          const dy = Math.round((targetCenterY - curCenterY) / parentScale);
          const targetScale = headerRect
            ? Math.max(0.18, Math.min(0.6, headerRect.width / Math.max(1, currentStageRect.width)))
            : 0.25;

          // Gently fade down wordmark ("ForgeX MultiAgent") over first 600ms
          if (typeof wordWrap.animate === 'function') {
            animationsRef.current.push(
              wordWrap.animate(
                [
                  { opacity: 1, transform: 'translate3d(0px, 0px, 0px)' },
                  { opacity: 0, transform: 'translate3d(0px, 10px, 0px)' },
                ],
                { duration: Math.round(transDur * 0.42), easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          } else {
            wordWrap.style.opacity = '0';
          }

          // Glide & shrink F icon smoothly to top-left header corner over ~1.1s
          stage.style.willChange = 'transform, opacity';
          if (typeof stage.animate === 'function') {
            animationsRef.current.push(
              stage.animate(
                [
                  { transform: 'translate3d(0px, 0px, 0px) scale(1)', opacity: 1 },
                  {
                    transform: `translate3d(${dx}px, ${dy}px, 0px) scale(${targetScale.toFixed(4)})`,
                    opacity: 1,
                    offset: 0.78,
                  },
                  {
                    transform: `translate3d(${dx}px, ${dy}px, 0px) scale(${targetScale.toFixed(4)})`,
                    opacity: 0,
                  },
                ],
                { duration: transDur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          }

          // Subtle radial light bloom pulsing gently as black dissolves into the dark IDE workspace
          if (typeof bloom.animate === 'function') {
            animationsRef.current.push(
              bloom.animate(
                [
                  { opacity: 0, transform: 'scale(0.85)' },
                  { opacity: 0.36, transform: 'scale(1.08)', offset: 0.38 },
                  { opacity: 0, transform: 'scale(1.35)' },
                ],
                { duration: transDur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
              )
            );
          }

          // Soft radial dissolve of black background into dark IDE
          if (typeof backdrop.animate === 'function') {
            const bgDissolve = backdrop.animate(
              [{ opacity: 1 }, { opacity: 1, offset: 0.16 }, { opacity: 0 }],
              { duration: transDur, easing: INTRO_EASE_IN_OUT, fill: 'forwards' }
            );
            animationsRef.current.push(bgDissolve);
            bgDissolve.onfinish = () => complete();
            trackTimer(complete, transDur + 80);
          } else {
            complete();
          }
          return;
        }

        rafIdRef.current = requestAnimationFrame(tick);
      };

      rafIdRef.current = requestAnimationFrame(tick);
    });

    return () => {
      unmounted = true;
      scheduleTimerIds.forEach((id) => clearTimeout(id));
      cancelRunningAnimations();
    };
  }, [cancelRunningAnimations, complete, reducedMotion, shortMode, triggerRevealOnce]);

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label="ForgeX MultiAgent startup"
      data-testid="intro-splash"
      data-settled="false"
      onClick={handleSkip}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        userSelect: 'none',
        cursor: 'pointer',
      }}
    >
      {/* Pure black background that dissolves smoothly at 6.0-7.5s */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          backgroundColor: INTRO_COLORS.bg,
        }}
      />

      {/* Subtle radial light bloom during 6.0-7.5s workspace reveal */}
      <div
        ref={bloomRef}
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: '-15%',
          pointerEvents: 'none',
          opacity: 0,
          background:
            'radial-gradient(circle at 50% 50%, rgba(0,200,255,0.28) 0%, rgba(124,77,255,0.22) 28%, rgba(11,61,255,0.10) 52%, transparent 72%)',
        }}
      />

      {/* Subtle faint particle dust, 0-0.5s blue wisp, and 0.5-1.5s edge shimmer */}
      {!reducedMotion && <ParticleWave ref={particleWaveRef} />}

      {/* Centered Responsive Lockup ("F  ForgeX MultiAgent") */}
      <div
        ref={lockupRef}
        data-testid="intro-lockup"
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 'clamp(12px, 1.4vw, 48px)',
          maxWidth: '92vw',
        }}
      >
        <div
          ref={logoStageRef}
          style={{
            width: 'clamp(44px, 4.4vw, 168px)',
            aspectRatio: '240 / 272',
            opacity: reducedMotion ? 1 : 0,
            transformOrigin: 'center center',
            flexShrink: 0,
          }}
        >
          <div ref={glowLayerRef} style={{ width: '100%', height: '100%' }}>
            <LogoMark
              settled={reducedMotion}
              warmOverlayRef={warmOverlayRef}
              sheenRef={sheenRef}
              starRef={starRef}
            />
          </div>
        </div>

        <div
          ref={wordmarkWrapRef}
          data-testid="intro-wordmark"
          style={{
            fontFamily: '"ForgeX Sans", "Inter", system-ui, sans-serif',
            fontSize: 'clamp(26px, 3.2vw, 118px)',
            lineHeight: 1.05,
            letterSpacing: '-0.025em',
            whiteSpace: 'nowrap',
            display: 'inline-flex',
            alignItems: 'baseline',
            gap: '0.26em',
            flexShrink: 0,
          }}
        >
          <span
            ref={primaryWordRef}
            style={{
              position: 'relative',
              display: 'inline-block',
              overflow: 'hidden',
              fontWeight: 700,
              color: INTRO_COLORS.brandPrimary,
              opacity: reducedMotion ? 1 : 0,
            }}
          >
            {INTRO_BRAND.primary}
            {/* Subtle soft left-to-right light sweep overlay during 2.4-2.8s */}
            {!reducedMotion && (
              <span
                ref={primarySweepRef}
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  pointerEvents: 'none',
                  opacity: 0,
                  background:
                    'linear-gradient(105deg, transparent 20%, rgba(255,255,255,0.65) 50%, transparent 80%)',
                }}
              />
            )}
          </span>

          <span
            ref={secondaryWordRef}
            style={{
              fontWeight: 300,
              color: INTRO_COLORS.brandSecondaryEnd,
              opacity: reducedMotion ? 1 : 0,
            }}
          >
            {INTRO_BRAND.secondary}
          </span>
        </div>
      </div>
    </div>
  );
};
