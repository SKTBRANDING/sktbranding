'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { WebsiteContent } from '@/types';

gsap.registerPlugin(ScrollTrigger);

/**
 * Swap `count` (and `pad`) here if dropping in a higher-FPS ffmpeg WebP extract
 * from a video into `client/public/hero-sequence/`.
 * Example: ffmpeg -i handshake.mp4 -vf "fps=24,scale=1600:-2" -c:v libwebp -q:v 80 frame-%03d.webp
 */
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

const STAGE_LABELS = [
  { at: 0, text: 'Stand Ready' },
  { at: 0.25, text: 'Stepping In' },
  { at: 0.5, text: 'Extending Trust' },
  { at: 0.75, text: 'Reaching Out' },
  { at: 1, text: 'Let’s Build Something Iconic' },
];

function getStageLabel(progress: number) {
  let label = STAGE_LABELS[0].text;
  for (const s of STAGE_LABELS) {
    if (progress >= s.at - 0.08) label = s.text;
  }
  return label;
}

/**
 * Draws an image onto a full-bleed DPR-scaled canvas without ever scaling/zooming the character
 * for animation. Dynamically adapts focus horizontally on portrait mobile so BOTH the face
 * (top-center) and the reaching right hand (lower-left) stay completely visible.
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
    // Wide desktop: edge-to-edge cover while locking top-center so face & crown stay preserved
    drawW = cssWidth;
    drawH = cssWidth / imgAspect;
    drawX = 0;
    drawY = Math.min(0, (cssHeight - drawH) * 0.14);
  } else if (viewAspect < 0.85) {
    // Portrait mobile: keep width generous enough to show BOTH face and extended right hand
    // smoothly blended into the deep crimson/black studio backdrop (never cropped awkwardly)
    drawW = cssWidth * 1.38;
    drawH = drawW / imgAspect;
    // Focus slightly left-of-center (between face at ~50% and reaching hand at ~28%)
    drawX = cssWidth * 0.5 - drawW * 0.46;
    drawY = cssHeight * 0.5 - drawH * 0.5;
  } else {
    // Tablet / square: full cover centered slightly left to protect face & hand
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
  const imagesRef = useRef<(HTMLImageElement | null)[]>(
    new Array(SEQUENCE_CONFIG.count).fill(null)
  );
  const progressRef = useRef<number>(0);

  const [firstFrameReady, setFirstFrameReady] = useState(false);
  const [loadedCount, setLoadedCount] = useState(0);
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

  // Render helper (draws interpolated pair of closest loaded WebP sequence frames — zero zoom/scale!)
  const renderFrame = (rawProgress: number) => {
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
    // Smooth cosine easing ONLY for cross-blend opacity between adjacent keyframes
    const blend = 0.5 - 0.5 * Math.cos(localT * Math.PI);

    // Clear with matching edge-to-edge deep red/black radial backdrop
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

    if (imgA) {
      drawSequenceFrame(ctx, imgA, cssWidth, cssHeight, 1);
    }
    if (imgB && imgB !== imgA && blend > 0.005) {
      drawSequenceFrame(ctx, imgB, cssWidth, cssHeight, blend);
    }

    // Soft top/bottom feathered blend into pure black/deep-red on portrait mobile
    // so there is zero visible frame seam while preserving face & hand 100%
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

  // Resize canvas to crisp DPR dimensions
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
    renderFrame(reducedMotion ? 1 : progressRef.current);
  };

  // Progressive WebP Sequence Preloader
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
          setLoadedCount((prev) => prev + 1);
          if (idx === 0) {
            setFirstFrameReady(true);
            renderFrame(reducedMotion ? 1 : progressRef.current);
          } else if (reducedMotion && idx === SEQUENCE_CONFIG.count - 1) {
            renderFrame(1);
          } else {
            // Repaint if current scroll sits near this frame
            const cur = progressRef.current * (SEQUENCE_CONFIG.count - 1);
            if (Math.abs(cur - idx) <= 1.2) {
              renderFrame(progressRef.current);
            }
          }
          resolve();
        };
        img.onerror = () => resolve();
      });

    // Load frame 0 (or final frame for reduced-motion) FIRST for instant paint
    const priorityIdx = reducedMotion ? SEQUENCE_CONFIG.count - 1 : 0;
    loadImage(priorityIdx).then(() => {
      if (cancelled || reducedMotion) return;
      // Then progressively load all remaining WebP frames in parallel
      const rest: Promise<void>[] = [];
      for (let i = 0; i < SEQUENCE_CONFIG.count; i++) {
        if (i !== priorityIdx) rest.push(loadImage(i));
      }
      Promise.all(rest).catch(() => {});
    });

    const onResize = () => syncCanvasSize();
    window.addEventListener('resize', onResize);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', onResize);
    };
  }, [reducedMotion]);

  // GSAP ScrollTrigger — pinned 250vh scroll-scrubbed experience (NO autoplay, NO loop)
  useEffect(() => {
    if (reducedMotion) {
      progressRef.current = 1;
      setScrollProgress(1);
      renderFrame(1);
      return;
    }

    const section = sectionRef.current;
    if (!section) return;

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: section,
        start: 'top top',
        end: '+=250%',
        pin: true,
        pinSpacing: true,
        scrub: true,
        anticipatePin: 1,
        onUpdate: (self) => {
          progressRef.current = self.progress;
          setScrollProgress(self.progress);
          renderFrame(self.progress);
        },
      });
    }, section);

    return () => {
      ctx.revert();
    };
  }, [reducedMotion]);

  // Smooth headline reveal after completing the handshake (starts at 78%, full at 94%)
  const revealT = reducedMotion
    ? 1
    : Math.max(0, Math.min(1, (scrollProgress - 0.76) / 0.18));
  const cueOpacity = reducedMotion ? 0 : Math.max(0, 1 - scrollProgress / 0.1);
  const headlineLines = headline.split('\n');

  return (
    <section
      id="hero"
      ref={sectionRef}
      aria-label="SKT Branding Interactive Handshake Hero"
      className="relative w-full h-[100svh] min-h-[560px] overflow-hidden select-none"
      style={{
        background:
          'radial-gradient(circle at 50% 42%, #5a0707 0%, #1d0202 56%, #040000 100%)',
      }}
    >
      {/* Full-bleed HTML5 Canvas rendering the optimized WebP sequence */}
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 w-full h-full block transition-opacity duration-500 ${
          firstFrameReady || reducedMotion ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Edge-to-edge subtle crimson/black vignette so nothing feels boxed */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, transparent 46%, rgba(4,0,0,0.62) 100%)',
        }}
      />

      {/* Seamless bottom scrim that activates ONLY as the headline reveals after the handshake */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[56vh] transition-opacity duration-200"
        style={{
          opacity: revealT,
          background:
            'linear-gradient(to top, rgba(5,5,5,0.96) 0%, rgba(12,2,2,0.72) 48%, transparent 100%)',
        }}
      />

      {/* Minimal Scroll Cue (fades out immediately on scroll) */}
      {!reducedMotion && cueOpacity > 0.01 && (
        <div
          className="pointer-events-none absolute bottom-10 inset-x-0 flex flex-col items-center gap-2 z-20"
          style={{ opacity: cueOpacity }}
        >
          <span className="text-[11px] font-mono uppercase tracking-[0.28em] text-white/75">
            Scroll to Connect
          </span>
          <ArrowDown className="w-4 h-4 text-[#FF4D00] animate-bounce" />
        </div>
      )}

      {/* Subtle stage indicator (no box, border, or card — pure floating editorial type) */}
      {!reducedMotion && scrollProgress > 0.06 && revealT < 0.7 && (
        <div
          className="pointer-events-none absolute bottom-10 right-6 sm:right-10 z-20 text-right"
          style={{ opacity: Math.min(1, (1 - revealT / 0.7) * 0.9) }}
        >
          <div className="text-[10px] font-mono uppercase tracking-[0.24em] text-[#FF4D00]">
            {String(Math.round(scrollProgress * 100)).padStart(2, '0')}%
          </div>
          <div className="text-xs sm:text-sm font-medium tracking-wide text-white/80">
            {getStageLabel(scrollProgress)}
          </div>
        </div>
      )}

      {/* Agency Headline & CTAs — revealed cleanly at the bottom edge once handshake completes */}
      <div
        className="absolute inset-x-0 bottom-10 sm:bottom-14 z-20 px-6 sm:px-12 max-w-6xl mx-auto"
        style={{
          opacity: revealT,
          transform: `translate3d(0, ${(1 - revealT) * 28}px, 0)`,
          pointerEvents: revealT > 0.4 ? 'auto' : 'none',
        }}
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <span className="inline-block text-[11px] font-mono font-semibold uppercase tracking-[0.28em] text-[#FF4D00]">
              SKT Branding · Creative Direction
            </span>
            <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-white leading-[1.06]">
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

          <div className="flex flex-wrap items-center gap-3">
            <a
              href={primaryButtonLink}
              className="group inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#FF4D00] hover:bg-[#ff6a26] text-black text-xs font-extrabold uppercase tracking-wider transition-all"
            >
              <span>{primaryButtonText}</span>
              <ArrowDown className="w-3.5 h-3.5 transition-transform group-hover:translate-y-0.5" />
            </a>
            <a
              href={secondaryButtonLink}
              className="group inline-flex items-center gap-2 px-6 py-3 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold uppercase tracking-wider backdrop-blur-sm transition-all"
            >
              <span>{secondaryButtonText}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#FF4D00] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </a>
          </div>
        </div>
      </div>

      {/* Ultra-slim edge-to-edge progress line at the very bottom */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white/10 z-30"
      >
        <div
          className="h-full bg-[#FF4D00]"
          style={{
            width: `${Math.round((reducedMotion ? 1 : scrollProgress) * 100)}%`,
          }}
        />
      </div>

      {/* Progressive load hint only while initial frame decodes */}
      {!firstFrameReady && !reducedMotion && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-24 right-6 text-[10px] font-mono uppercase tracking-widest text-white/40 z-20"
        >
          Loading {loadedCount}/{SEQUENCE_CONFIG.count}
        </div>
      )}
    </section>
  );
}
