'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Project } from '@/types';
import { getMediaFallbackUrl, resolveMediaUrl } from '@/lib/apiBase';

interface PortfolioProps {
  projects: Project[];
}

type WorkKey =
  | 'social'
  | 'logos'
  | 'videos'
  | 'branding'
  | 'packaging'
  | 'web'
  | 'carousels';

interface WorkButton {
  key: WorkKey;
  label: string;
}

const WORK_BUTTONS: WorkButton[] = [
  { key: 'social', label: 'Social Media Posters' },
  { key: 'logos', label: 'Logos' },
  { key: 'videos', label: 'Videos' },
  { key: 'branding', label: 'Branding' },
  { key: 'packaging', label: 'Packaging Design' },
  { key: 'web', label: 'Website Designing' },
  { key: 'carousels', label: 'Carousels' },
];

interface MediaItem {
  id: string;
  url: string;
  alt: string;
  type: 'image' | 'video' | 'embed';
  poster?: string;
}

function isVideoUrl(url?: string): boolean {
  if (!url) return false;
  const clean = url.split('?')[0].toLowerCase();
  return /\.(mp4|webm|mov|m4v|mkv|ogg)$/i.test(clean);
}

function getEmbedUrl(url?: string): string | null {
  if (!url) return null;
  const ytMatch = url.match(
    /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/i
  );
  if (ytMatch?.[1]) return `https://www.youtube.com/embed/${ytMatch[1]}`;
  const vimeoMatch = url.match(/(?:vimeo\.com\/)(\d+)/i);
  if (vimeoMatch?.[1]) return `https://player.vimeo.com/video/${vimeoMatch[1]}`;
  return null;
}

function matchCategory(project: Project, key: WorkKey): boolean {
  const cat = String(project.category || '').toLowerCase();
  const title = String(project.title || '').toLowerCase();
  const gallery = Array.isArray(project.galleryImages) ? project.galleryImages : [];

  switch (key) {
    case 'social':
      return cat.includes('social');
    case 'logos':
      return cat.includes('logo');
    case 'videos':
      return Boolean(project.videoUrl) || gallery.some((u) => isVideoUrl(u));
    case 'branding':
      return cat.includes('branding');
    case 'packaging':
      return cat.includes('packaging');
    case 'web':
      return cat.includes('web');
    case 'carousels':
      return (
        cat.includes('carousel') ||
        title.includes('carousel') ||
        gallery.length >= 2
      );
    default:
      return false;
  }
}

function collectMedia(projects: Project[], key: WorkKey): MediaItem[] {
  const seen = new Set<string>();
  const out: MediaItem[] = [];

  const pushUnique = (item: MediaItem) => {
    if (!item.url || seen.has(item.url)) return;
    seen.add(item.url);
    out.push(item);
  };

  for (const p of projects) {
    if (!matchCategory(p, key)) continue;

    if (key === 'videos') {
      if (p.videoUrl) {
        const embed = getEmbedUrl(p.videoUrl);
        pushUnique({
          id: `${p.id}-vid`,
          url: embed || p.videoUrl,
          alt: p.title,
          type: embed ? 'embed' : 'video',
          poster: p.coverImage,
        });
      }
      for (let i = 0; i < (p.galleryImages || []).length; i++) {
        const g = p.galleryImages[i];
        if (isVideoUrl(g)) {
          pushUnique({
            id: `${p.id}-gvid-${i}`,
            url: g,
            alt: p.title,
            type: 'video',
            poster: p.coverImage,
          });
        }
      }
      continue;
    }

    if (p.coverImage && !isVideoUrl(p.coverImage)) {
      pushUnique({
        id: `${p.id}-cover`,
        url: p.coverImage,
        alt: p.imageAlt || p.title,
        type: 'image',
      });
    }
    for (let i = 0; i < (p.galleryImages || []).length; i++) {
      const g = p.galleryImages[i];
      if (g && !isVideoUrl(g)) {
        pushUnique({
          id: `${p.id}-g-${i}`,
          url: g,
          alt: `${p.title} ${i + 1}`,
          type: 'image',
        });
      }
    }
  }

  return out;
}

/**
 * Circular Draggable Button:
 * - True round shape (equal width & height, rounded-full).
 * - Tap/click does NOT open the page; gently nudges toward the 3D glass box.
 * - Drag/swipe and drop inside the 3D glass box places it inside & opens that page.
 */
function RoundDraggableButton({
  btn,
  isActive,
  boxRef,
  onDragHover,
  onDropInBox,
  onNudgeHint,
}: {
  btn: WorkButton;
  isActive: boolean;
  boxRef: React.RefObject<HTMLDivElement | null>;
  onDragHover: (over: boolean, label: string | null) => void;
  onDropInBox: (key: WorkKey) => void;
  onNudgeHint: () => void;
}) {
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const movedRef = useRef(false);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [overBox, setOverBox] = useState(false);
  const [nudging, setNudging] = useState(false);

  const isInsideBox = (clientX: number, clientY: number) => {
    const el = boxRef.current;
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const pad = 28;
    return (
      clientX >= rect.left - pad &&
      clientX <= rect.right + pad &&
      clientY >= rect.top - pad &&
      clientY <= rect.bottom + pad
    );
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    originRef.current = { x: e.clientX, y: e.clientY };
    movedRef.current = false;
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!originRef.current) return;
    const dx = e.clientX - originRef.current.x;
    const dy = e.clientY - originRef.current.y;
    if (Math.hypot(dx, dy) > 6) movedRef.current = true;
    setOffset({ x: dx, y: dy });

    const inside = isInsideBox(e.clientX, e.clientY);
    setOverBox(inside);
    onDragHover(inside, btn.label);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!originRef.current) return;
    const didMove = movedRef.current;
    const inside = didMove && isInsideBox(e.clientX, e.clientY);

    originRef.current = null;
    setDragging(false);
    setOverBox(false);
    setOffset({ x: 0, y: 0 });
    onDragHover(false, null);

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}

    if (inside) {
      onDropInBox(btn.key);
    } else if (!didMove) {
      setNudging(true);
      onNudgeHint();
      setTimeout(() => setNudging(false), 450);
    }
  };

  return (
    <button
      type="button"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      style={{
        transform: dragging
          ? `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${overBox ? 1.1 : 1.06})`
          : nudging
          ? 'translate3d(0, -14px, 0)'
          : 'translate3d(0, 0, 0)',
        transition: dragging
          ? 'none'
          : 'transform 0.36s cubic-bezier(0.22, 1, 0.36, 1), background 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease',
        zIndex: dragging ? 60 : isActive ? 10 : 1,
        touchAction: 'none',
        position: 'relative',
      }}
      className={`w-[100px] h-[100px] sm:w-[116px] sm:h-[116px] rounded-full p-2.5 flex items-center justify-center text-center text-[11px] sm:text-xs font-extrabold tracking-tight leading-tight text-white select-none transition-opacity ${
        isActive && !dragging
          ? 'bg-transparent border border-dashed border-red-200/40 text-red-100/45 shadow-none cursor-grab'
          : dragging
          ? 'btn-3d-red is-active cursor-grabbing'
          : 'btn-3d-red cursor-grab'
      }`}
    >
      <span className="pointer-events-none relative z-10 drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]">
        {btn.label}
      </span>
    </button>
  );
}

function SmartWorkImage({
  src,
  alt,
  onClick,
  eager = false,
}: {
  src: string;
  alt: string;
  onClick: () => void;
  eager?: boolean;
}) {
  const primary = resolveMediaUrl(src);
  const fallback = getMediaFallbackUrl(src);
  const [currentSrc, setCurrentSrc] = useState(primary);
  const [triedFallback, setTriedFallback] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setCurrentSrc(primary);
    setTriedFallback(false);
    setFailed(false);
    setLoaded(false);
  }, [primary]);

  if (failed || !currentSrc) return null;

  return (
    <button
      type="button"
      onClick={onClick}
      className="block w-full break-inside-avoid overflow-hidden rounded-2xl bg-[#2a0407]/40 cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 transition-transform duration-300 hover:scale-[1.015]"
      aria-label={`View ${alt}`}
    >
      <img
        src={currentSrc}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => {
          if (!triedFallback && fallback && fallback !== currentSrc) {
            setTriedFallback(true);
            setCurrentSrc(fallback);
          } else {
            setFailed(true);
          }
        }}
        className={`w-full h-auto block transition-opacity duration-300 ${
          loaded ? 'opacity-100' : 'opacity-40'
        }`}
      />
    </button>
  );
}

function SmartWorkVideo({ item }: { item: MediaItem }) {
  const primary = resolveMediaUrl(item.url);
  const fallback = getMediaFallbackUrl(item.url);
  const [currentSrc, setCurrentSrc] = useState(primary);
  const [triedFallback, setTriedFallback] = useState(false);

  useEffect(() => {
    setCurrentSrc(primary);
    setTriedFallback(false);
  }, [primary]);

  if (item.type === 'embed') {
    return (
      <div className="w-full break-inside-avoid overflow-hidden rounded-2xl bg-black aspect-video">
        <iframe
          src={currentSrc}
          title={item.alt}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          className="w-full h-full border-0"
        />
      </div>
    );
  }

  return (
    <div className="w-full break-inside-avoid overflow-hidden rounded-2xl bg-black">
      <video
        src={currentSrc}
        poster={item.poster ? resolveMediaUrl(item.poster) : undefined}
        controls
        playsInline
        preload="metadata"
        onError={() => {
          if (!triedFallback && fallback && fallback !== currentSrc) {
            setTriedFallback(true);
            setCurrentSrc(fallback);
          }
        }}
        className="w-full h-auto block"
      />
    </div>
  );
}

export default function Portfolio({ projects }: PortfolioProps) {
  const [activeKey, setActiveKey] = useState<WorkKey | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [boxHover, setBoxHover] = useState(false);
  const [draggingLabel, setDraggingLabel] = useState<string | null>(null);
  const [hintFlash, setHintFlash] = useState(false);

  const boxRef = useRef<HTMLDivElement | null>(null);
  const galleryRef = useRef<HTMLDivElement | null>(null);

  const visibleButtons = useMemo(
    () =>
      WORK_BUTTONS.filter(
        (b) => collectMedia(projects, b.key).length > 0 || b.key !== 'carousels'
      ),
    [projects]
  );

  const activeButton = useMemo(
    () => visibleButtons.find((b) => b.key === activeKey) || null,
    [visibleButtons, activeKey]
  );

  const activeMedia = useMemo(
    () => (activeKey ? collectMedia(projects, activeKey) : []),
    [projects, activeKey]
  );

  const imageOnlyMedia = useMemo(
    () => activeMedia.filter((m) => m.type === 'image'),
    [activeMedia]
  );

  const handleDropInBox = (key: WorkKey) => {
    setActiveKey(key);
    setLightboxIndex(null);
    setBoxHover(false);
    setDraggingLabel(null);
    setHintFlash(false);
    setTimeout(() => {
      galleryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  };

  const handleNudgeHint = () => {
    setHintFlash(true);
    setTimeout(() => setHintFlash(false), 1600);
  };

  useEffect(() => {
    if (lightboxIndex === null) return;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIndex(null);
      if (e.key === 'ArrowRight') {
        setLightboxIndex((i) => (i === null ? null : (i + 1) % imageOnlyMedia.length));
      }
      if (e.key === 'ArrowLeft') {
        setLightboxIndex((i) =>
          i === null ? null : (i - 1 + imageOnlyMedia.length) % imageOnlyMedia.length
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [lightboxIndex, imageOnlyMedia.length]);

  const currentLightboxItem =
    lightboxIndex !== null ? imageOnlyMedia[lightboxIndex] : null;

  return (
    <section
      id="works"
      className="relative bg-transparent border-b border-red-300/15 py-20 sm:py-28 scroll-mt-16"
    >
      <div className="max-w-5xl mx-auto px-5 sm:px-8 flex flex-col items-center">
        {/* 3D ROTATED TRANSPARENT GLASS CUBE (Drop Target) */}
        <div
          ref={boxRef}
          className="relative flex items-center justify-center w-[240px] h-[240px] sm:w-[290px] sm:h-[290px] mb-4"
        >
          {/* Subtle crimson ambient shadow beneath the floating blended glass cube */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute bottom-3 w-36 sm:w-44 h-6 rounded-full blur-xl transition-all duration-300 ${
              boxHover ? 'bg-red-500/45 scale-110' : 'bg-[#2a0205]/70'
            }`}
          />

          {/* 3D Rotating Transparent Glass Cube — button physically lives INSIDE the 6 panes */}
          <div className="glass-cube-stage">
            <div className={`glass-cube ${boxHover ? 'cube-hover' : ''}`}>
              <div className="glass-face glass-back" />
              <div className="glass-face glass-bottom" />
              <div className="glass-face glass-left" />
              <div className="glass-face glass-right" />

              {/* Center slot physically INSIDE the rotating 3D glass cube (counter-rotated to stay upright!) */}
              <div className="glass-cube-inner">
                {boxHover ? (
                  <div className="btn-3d-red is-active w-[96px] h-[96px] sm:w-[112px] sm:h-[112px] rounded-full flex items-center justify-center text-center p-2.5 text-[11px] sm:text-xs font-extrabold text-white opacity-90">
                    <span className="relative z-10">Drop {draggingLabel}</span>
                  </div>
                ) : activeButton ? (
                  <div
                    key={activeButton.key}
                    className="btn-3d-red is-active glass-drop-bounce w-[102px] h-[102px] sm:w-[120px] sm:h-[120px] rounded-full flex items-center justify-center text-center p-3 text-[11px] sm:text-xs font-extrabold text-white leading-tight"
                  >
                    <span className="relative z-10">{activeButton.label}</span>
                  </div>
                ) : (
                  <span
                    className={`text-[10.5px] font-mono uppercase tracking-[0.2em] text-center transition-colors ${
                      hintFlash ? 'text-white font-bold' : 'text-red-100/60'
                    }`}
                  >
                    Drop Here
                  </span>
                )}
              </div>

              {/* Front & Top glass panes rendered AFTER the button so they genuinely glaze in front of it */}
              <div className="glass-face glass-front" />
              <div className="glass-face glass-top" />
            </div>
          </div>
        </div>

        {/* Minimal clear pill when a button is inside the glass cube, or helper line */}
        <div className="h-9 flex items-center justify-center mb-6">
          {activeButton ? (
            <button
              type="button"
              onClick={() => {
                setActiveKey(null);
                setLightboxIndex(null);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/25 text-xs font-semibold text-white cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              Remove from glass box
            </button>
          ) : (
            <span
              className={`text-xs transition-colors ${
                hintFlash ? 'text-white font-semibold' : 'text-red-100/70'
              }`}
            >
              Swipe a round button into the 3D glass box — tapping won’t open
            </span>
          )}
        </div>

        {/* Round Draggable Category Buttons */}
        <div
          className="flex flex-wrap items-center justify-center gap-4 sm:gap-5 pt-2 overflow-visible"
          role="list"
          aria-label="Round Category Buttons"
        >
          {visibleButtons.map((btn) => (
            <RoundDraggableButton
              key={btn.key}
              btn={btn}
              isActive={activeKey === btn.key}
              boxRef={boxRef}
              onDragHover={(over, label) => {
                setBoxHover(over);
                setDraggingLabel(label);
              }}
              onDropInBox={handleDropInBox}
              onNudgeHint={handleNudgeHint}
            />
          ))}
        </div>
      </div>

      {/* Category Designs — ONLY images/videos at their EXACT natural uploaded size */}
      {activeKey && (
        <div
          ref={galleryRef}
          className="max-w-7xl mx-auto px-4 sm:px-8 pt-14 scroll-mt-20"
        >
          {activeMedia.length === 0 ? (
            <p className="text-center py-16 text-sm text-red-100/70">
              No designs uploaded in this category yet.
            </p>
          ) : (
            <div className="columns-1 sm:columns-2 lg:columns-3 gap-4 space-y-4">
              {activeMedia.map((item, idx) =>
                item.type === 'image' ? (
                  <SmartWorkImage
                    key={item.id}
                    src={item.url}
                    alt={item.alt}
                    eager={idx < 4}
                    onClick={() => {
                      const pos = imageOnlyMedia.findIndex((m) => m.id === item.id);
                      if (pos !== -1) setLightboxIndex(pos);
                    }}
                  />
                ) : (
                  <SmartWorkVideo key={item.id} item={item} />
                )
              )}
            </div>
          )}
        </div>
      )}

      {/* Fullscreen Lightbox */}
      {currentLightboxItem && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxIndex(null)}
          className="fixed inset-0 z-[70] bg-[#160103]/95 backdrop-blur-md flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxIndex(null)}
            aria-label="Close"
            className="absolute top-5 right-5 w-11 h-11 rounded-full bg-white/10 hover:bg-[#DC2626] text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          {imageOnlyMedia.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex(
                  (i) => ((i ?? 0) - 1 + imageOnlyMedia.length) % imageOnlyMedia.length
                );
              }}
              aria-label="Previous"
              className="absolute left-3 sm:left-6 w-11 h-11 rounded-full bg-white/10 hover:bg-[#DC2626] text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}

          <img
            src={resolveMediaUrl(currentLightboxItem.url)}
            alt={currentLightboxItem.alt}
            onClick={(e) => e.stopPropagation()}
            onError={(e) => {
              const fb = getMediaFallbackUrl(currentLightboxItem.url);
              if (fb && e.currentTarget.src !== fb) e.currentTarget.src = fb;
            }}
            className="max-w-[92vw] max-h-[88dvh] w-auto h-auto rounded-2xl shadow-2xl object-contain"
          />

          {imageOnlyMedia.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex((i) => ((i ?? 0) + 1) % imageOnlyMedia.length);
              }}
              aria-label="Next"
              className="absolute right-3 sm:right-6 w-11 h-11 rounded-full bg-white/10 hover:bg-[#DC2626] text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}
        </div>
      )}
    </section>
  );
}
