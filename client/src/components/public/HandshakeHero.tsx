'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { WebsiteContent } from '@/types';

gsap.registerPlugin(ScrollTrigger);

/**
 * Drop a real live-action handshake video at:
 *   client/public/hero-sequence/handshake.mp4
 * When present (and served as video/*), the hero automatically switches to
 * real frame-accurate HTML5 <video> scroll scrubbing (zero code changes).
 * Tip: encode with frequent keyframes for instant backward/forward scrubbing:
 *   ffmpeg -i input.mp4 -c:v libx264 -g 1 -keyint_min 1 -pix_fmt yuv420p -movflags +faststart -an handshake.mp4
 */
const VIDEO_URL = '/hero-sequence/handshake.mp4';

const SEQUENCE_CONFIG = {
  folder: '/hero-sequence',
  prefix: 'frame-',
  ext: '.webp',
  count: 6,
  pad: 2,
};

function frameUrl(index: number) {
  return `${SEQUENCE_CONFIG.folder}/${SEQUENCE_CONFIG.prefix}${String(index).padStart(
    SEQUENCE_CONFIG.pad,
    '0'
  )}${SEQUENCE_CONFIG.ext}`;
}

/**
 * Draws an image edge-to-edge on a DPR-scaled canvas without whole-image zooming.
 * On portrait mobile, adjusts focus horizontally between the face (~50%) and reaching hand (~28%)
 * so both stay clearly visible, with soft feathered top/bottom blending into the studio backdrop.
 */
function drawSequenceFrame(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  cssWidth: number,
  cssHeight: number,
  alpha = 1
) {
  if (!img.complete || img.naturalWidth === 0) return;

  const imgAspect = img.naturalWidth / img.naturalHeight;
  const viewAspect = cssWidth / cssHeight;

  let drawW: number;
  let drawH: number;
  let drawX: number;
  let drawY: number;

  if (viewAspect >= imgAspect) {
    drawW = cssWidth;
    drawH = cssWidth / imgAspect;
    drawX = 0;
    drawY = Math.min(0, (cssHeight - drawH) * 0.14);
  } else if (viewAspect < 0.85) {
    drawW = cssWidth * 1.38;
    drawH = drawW / imgAspect;
    drawX = cssWidth * 0.5 - drawW * 0.46;
    drawY = cssHeight * 0.5 - drawH * 0.5;
  } else {
    drawH = cssHeight;
    drawW = cssHeight * imgAspect;
    drawX = (cssWidth - drawW) * 0.45;
    drawY = 0;
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  ctx.restore();
}

interface HandshakeHeroProps {
  content?: WebsiteContent['hero'];
}

export default function HandshakeHero({ content }: HandshakeHeroProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imagesRef = useRef<(HTMLImageElement | null)[]>(
    new Array(SEQUENCE_CONFIG.count).fill(null)
  );

  // Target progress from ScrollTrigger (0..1) and smoothed inertia progress
  const targetProgressRef = useRef<number>(0);
  const smoothProgressRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const useVideoRef = useRef<boolean>(false);

  const [hasRealVideo, setHasRealVideo] = useState(false);
  const [firstFrameReady, setFirstFrameReady] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  const headline = content?.headline || 'Design That Makes\nYour Brand Stand Out.';
  const supportingCopy =
    content?.supportingCopy ||
    'We craft unforgettable brand identities, tactile packaging, and digital experiences built to command attention.';
  const primaryButtonText = content?.primaryButtonText || 'Explore Our Work';
  const primaryButtonLink = content?.primaryButtonLink || '#works';
  const secondaryButtonText = content?.secondaryButtonText || 'Start a Project';
  const secondaryButtonLink = content?.secondaryButtonLink || '#contact';

  // Detect prefers-reduced-motion
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  // Auto-detect real live-action handshake.mp4 (verifies Content-Type is actually video/*)
  useEffect(() => {
    let active = true;
    fetch(VIDEO_URL, { method: 'HEAD' })
      .then((res) => {
        if (!active) return;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && ct.includes('video')) {
          useVideoRef.current = true;
          setHasRealVideo(true);
        }
      })
      .catch(() => {
        // Silently stay on optimized WebP sequence fallback
      });
    return () => {
      active = false;
    };
  }, []);

  // Draw current WebP sequence frame (sharp transitions with brief cinematic blend — zero zoom)
  const renderCanvas = (rawProgress: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssWidth = canvas.width / dpr;
    const cssHeight = canvas.height / dpr;
    if (cssWidth <= 0 || cssHeight <= 0) return;

    const imgs = imagesRef.current;
    const maxIdx = SEQUENCE_CONFIG.count - 1;
    const clamped = Math.max(0, Math.min(1, rawProgress));
    const exactFrame = clamped * maxIdx;
    const idxA = Math.floor(exactFrame);
    const idxB = Math.min(maxIdx, idxA + 1);
    const localT = exactFrame - idxA;

    // Tighter transition window keeps frames crisp like real motion instead of hazy dissolves
    const blend = Math.max(0, Math.min(1, (localT - 0.15) / 0.7));
    const eased = blend * blend * (3 - 2 * blend);

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const grad = ctx.createRadialGradient(
      cssWidth * 0.5,
      cssHeight * 0.42,
      Math.min(cssWidth, cssHeight) * 0.08,
      cssWidth * 0.5,
      cssHeight * 0.5,
      Math.max(cssWidth, cssHeight) * 0.72
    );
    grad.addColorStop(0, '#5a0707');
    grad.addColorStop(0.55, '#1e0202');
    grad.addColorStop(1, '#040000');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    const findLoadedFallback = (target: number): HTMLImageElement | null => {
      if (imgs[target]?.complete && imgs[target]!.naturalWidth > 0) return imgs[target];
      for (let d = 1; d <= maxIdx; d++) {
        if (target - d >= 0 && imgs[target - d]?.complete && imgs[target - d]!.naturalWidth > 0) {
          return imgs[target - d];
        }
        if (target + d <= maxIdx && imgs[target + d]?.complete && imgs[target + d]!.naturalWidth > 0) {
          return imgs[target + d];
        }
      }
      return null;
    };

    const imgA = findLoadedFallback(idxA);
    const imgB = findLoadedFallback(idxB);

    if (imgA) drawSequenceFrame(ctx, imgA, cssWidth, cssHeight, 1);
    if (imgB && imgB !== imgA && eased > 0.005) {
      drawSequenceFrame(ctx, imgB, cssWidth, cssHeight, eased);
    }

    if (cssWidth / cssHeight < 0.85) {
      const topFade = ctx.createLinearGradient(0, 0, 0, cssHeight * 0.24);
      topFade.addColorStop(0, 'rgba(6,0,0,0.92)');
      topFade.addColorStop(1, 'rgba(6,0,0,0)');
      ctx.fillStyle = topFade;
      ctx.fillRect(0, 0, cssWidth, cssHeight * 0.24);

      const botFade = ctx.createLinearGradient(0, cssHeight * 0.74, 0, cssHeight);
      botFade.addColorStop(0, 'rgba(4,0,0,0)');
      botFade.addColorStop(1, 'rgba(4,0,0,0.96)');
      ctx.fillStyle = botFade;
      ctx.fillRect(0, cssHeight * 0.74, cssWidth, cssHeight * 0.26);
    }

    ctx.restore();
  };

  // Sync canvas dimensions to DPR
  const syncCanvasSize = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    renderCanvas(reducedMotion ? 1 : smoothProgressRef.current);
  };

  // Progressive WebP sequence loader (instant fallback when no handshake.mp4 is present)
  useEffect(() => {
    let cancelled = false;
    syncCanvasSize();

    const loadImage = (idx: number) =>
      new Promise<void>((resolve) => {
        const img = new Image();
        img.decoding = 'async';
        img.src = frameUrl(idx);
        img.onload = () => {
          if (cancelled) return resolve();
          imagesRef.current[idx] = img;
          if (idx === 0 || (reducedMotion && idx === SEQUENCE_CONFIG.count - 1)) {
            setFirstFrameReady(true);
            renderCanvas(reducedMotion ? 1 : smoothProgressRef.current);
          } else {
            renderCanvas(smoothProgressRef.current);
          }
          resolve();
        };
        img.onerror = () => resolve();
      });

    const priorityIdx = reducedMotion ? SEQUENCE_CONFIG.count - 1 : 0;
    loadImage(priorityIdx).then(() => {
      if (cancelled || reducedMotion) return;
      for (let i = 0; i < SEQUENCE_CONFIG.count; i++) {
        if (i !== priorityIdx) loadImage(i);
      }
    });

    const onResize = () => syncCanvasSize();
    window.addEventListener('resize', onResize);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', onResize);
    };
  }, [reducedMotion]);

  // Smooth inertia render loop (feels like weighty live-action video scrubbing)
  useEffect(() => {
    if (reducedMotion) return;
    let running = true;

    const tick = () => {
      if (!running) return;
      const target = targetProgressRef.current;
      const current = smoothProgressRef.current;
      const diff = target - current;

      if (Math.abs(diff) > 0.0005) {
        const next = current + diff * 0.16;
        smoothProgressRef.current = next;
        setScrollProgress(next);

        if (useVideoRef.current && videoRef.current && videoRef.current.duration) {
          const desiredTime = next * videoRef.current.duration;
          if (Math.abs(videoRef.current.currentTime - desiredTime) > 0.01) {
            try {
              videoRef.current.currentTime = desiredTime;
            } catch {}
          }
        } else {
          renderCanvas(next);
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      running = false;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [reducedMotion]);

  // GSAP ScrollTrigger — tuned to ~3 comfortable scroll gestures (+=180%)
  useEffect(() => {
    if (reducedMotion) {
      targetProgressRef.current = 1;
      smoothProgressRef.current = 1;
      setScrollProgress(1);
      if (useVideoRef.current && videoRef.current && videoRef.current.duration) {
        videoRef.current.currentTime = videoRef.current.duration;
      } else {
        renderCanvas(1);
      }
      return;
    }

    const section = sectionRef.current;
    if (!section) return;

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: section,
        start: 'top top',
        end: '+=180%',
        pin: true,
        pinSpacing: true,
        scrub: true,
        anticipatePin: 1,
        onUpdate: (self) => {
          targetProgressRef.current = self.progress;
        },
      });
    }, section);

    return () => {
      ctx.revert();
    };
  }, [reducedMotion]);

  // Headline reveals cleanly once the handshake completes (78%–95%)
  const revealT = reducedMotion
    ? 1
    : Math.max(0, Math.min(1, (scrollProgress - 0.78) / 0.17));
  const cueOpacity = reducedMotion ? 0 : Math.max(0, 1 - scrollProgress / 0.09);
  const headlineLines = headline.split('\n');

  return (
    <section
      id="hero"
      ref={sectionRef}
      aria-label="SKT Branding Interactive Handshake Hero"
      className="relative w-full h-[100dvh] min-h-[540px] overflow-hidden select-none"
      style={{
        background:
          'radial-gradient(circle at 50% 42%, #5a0707 0%, #1d0202 56%, #040000 100%)',
      }}
    >
      {/* Instant LCP poster image — shows frame 0 on first paint before JS/canvas hydrates */}
      {!hasRealVideo && (
        <img
          src={frameUrl(reducedMotion ? SEQUENCE_CONFIG.count - 1 : 0)}
          alt="SKT Branding"
          fetchPriority="high"
          decoding="sync"
          className={`absolute inset-0 w-full h-full object-cover object-[48%_22%] sm:object-[50%_14%] pointer-events-none transition-opacity duration-300 ${
            firstFrameReady ? 'opacity-0' : 'opacity-100'
          }`}
        />
      )}
      {/* Real live-action HTML5 video (activates automatically when /hero-sequence/handshake.mp4 is present) */}
      {hasRealVideo && (
        <video
          ref={videoRef}
          src={VIDEO_URL}
          muted
          playsInline
          preload="auto"
          poster={frameUrl(0)}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            v.pause();
            v.currentTime = reducedMotion ? v.duration : smoothProgressRef.current * v.duration;
          }}
          className="absolute inset-0 w-full h-full object-cover object-[48%_25%] sm:object-center block"
        />
      )}

      {/* Optimized WebP Image Sequence Canvas (active until handshake.mp4 is supplied) */}
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 w-full h-full block transition-opacity duration-500 ${
          hasRealVideo ? 'opacity-0 pointer-events-none' : firstFrameReady || reducedMotion ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Edge-to-edge vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, transparent 46%, rgba(4,0,0,0.62) 100%)',
        }}
      />

      {/* Soft bottom scrim active only during headline reveal */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[56vh]"
        style={{
          opacity: revealT,
          background:
            'linear-gradient(to top, rgba(5,5,5,0.96) 0%, rgba(12,2,2,0.72) 48%, transparent 100%)',
        }}
      />

      {/* Minimal scroll cue (disappears immediately when scrolling begins) */}
      {!reducedMotion && cueOpacity > 0.01 && (
        <div
          className="pointer-events-none absolute bottom-10 inset-x-0 flex flex-col items-center gap-2 z-20"
          style={{ opacity: cueOpacity }}
        >
          <span className="text-[11px] font-mono uppercase tracking-[0.28em] text-white/75">
            Scroll
          </span>
          <ArrowDown className="w-4 h-4 text-[#FF4D00] animate-bounce" />
        </div>
      )}

      {/* Agency Headline & CTAs — smoothly revealed after handshake completes */}
      <div
        className="absolute inset-x-0 bottom-8 sm:bottom-14 z-20 px-5 sm:px-12 max-w-6xl mx-auto pb-[env(safe-area-inset-bottom)]"
        style={{
          opacity: revealT,
          transform: `translate3d(0, ${(1 - revealT) * 26}px, 0)`,
          pointerEvents: revealT > 0.4 ? 'auto' : 'none',
        }}
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 sm:gap-6">
          <div className="space-y-2 max-w-2xl">
            <span className="inline-block text-[10px] sm:text-[11px] font-mono font-semibold uppercase tracking-[0.24em] text-[#FF4D00]">
              SKT Branding · Creative Direction
            </span>
            <h1 className="text-[28px] sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-white leading-[1.06]">
              {headlineLines.map((line, i) => (
                <span key={i} className="block">
                  {i === 1 ? (
                    <span className="font-serif italic font-normal orange-gradient-text">
                      {line}
                    </span>
                  ) : (
                    line
                  )}
                </span>
              ))}
            </h1>
            <p className="text-xs sm:text-sm text-white/75 max-w-lg leading-relaxed">
              {supportingCopy}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <a
              href={primaryButtonLink}
              className="group flex-1 sm:flex-initial justify-center inline-flex items-center gap-2 px-5 sm:px-6 py-3 rounded-full bg-[#FF4D00] hover:bg-[#ff6a26] text-black text-[11px] sm:text-xs font-extrabold uppercase tracking-wider transition-all"
            >
              <span>{primaryButtonText}</span>
              <ArrowDown className="w-3.5 h-3.5 transition-transform group-hover:translate-y-0.5" />
            </a>
            <a
              href={secondaryButtonLink}
              className="group flex-1 sm:flex-initial justify-center inline-flex items-center gap-2 px-5 sm:px-6 py-3 rounded-full bg-white/10 hover:bg-white/20 text-white text-[11px] sm:text-xs font-semibold uppercase tracking-wider backdrop-blur-sm transition-all"
            >
              <span>{secondaryButtonText}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#FF4D00] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </a>
          </div>
        </div>
      </div>

      {/* Ultra-slim edge progress line */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white/10 z-30"
      >
        <div
          className="h-full bg-[#FF4D00]"
          style={{ width: `${Math.round((reducedMotion ? 1 : scrollProgress) * 100)}%` }}
        />
      </div>
    </section>
  );
}
