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

    // Images only for non-video categories — preserve natural uploaded dimensions!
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
  const sectionRef = useRef<HTMLElement | null>(null);
  const activeBtnRef = useRef<HTMLButtonElement | null>(null);

  const visibleButtons = useMemo(
    () =>
      WORK_BUTTONS.filter(
        (b) => collectMedia(projects, b.key).length > 0 || b.key !== 'carousels'
      ),
    [projects]
  );

  const activeMedia = useMemo(
    () => (activeKey ? collectMedia(projects, activeKey) : []),
    [projects, activeKey]
  );

  const imageOnlyMedia = useMemo(
    () => activeMedia.filter((m) => m.type === 'image'),
    [activeMedia]
  );

  const handleSelect = (key: WorkKey) => {
    setActiveKey(key);
    setLightboxIndex(null);
    // Smoothly bring the swipe buttons bar to the top when opening a work page
    requestAnimationFrame(() => {
      sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  // Auto-scroll selected pill into view inside the horizontal swipe bar
  useEffect(() => {
    activeBtnRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [activeKey]);

  // Keyboard navigation in lightbox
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
      ref={sectionRef}
      className={`relative bg-transparent border-b border-red-300/15 transition-all duration-300 scroll-mt-16 ${
        activeKey ? 'py-10 sm:py-14 min-h-[70vh]' : 'py-24 sm:py-32'
      }`}
    >
      {/* Rounded Swipeable Buttons — centered minimally at first, smoothly pinned to TOP when a button is tapped */}
      <div
        className={
          activeKey
            ? 'sticky top-16 z-30 bg-[#46050a]/88 backdrop-blur-md border-y border-red-300/15 py-3 mb-8'
            : 'max-w-5xl mx-auto px-5 sm:px-8'
        }
      >
        <div
          className={`flex items-center gap-2.5 sm:gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory ${
            activeKey ? 'max-w-7xl mx-auto px-4 sm:px-8 justify-start' : 'justify-start sm:justify-center flex-nowrap sm:flex-wrap pb-2'
          }`}
          role="tablist"
          aria-label="Work Categories"
        >
          {activeKey && (
            <button
              type="button"
              onClick={() => {
                setActiveKey(null);
                setLightboxIndex(null);
              }}
              aria-label="Close category"
              className="snap-start flex-shrink-0 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center border border-red-200/20 cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          {visibleButtons.map((btn) => {
            const isSelected = activeKey === btn.key;
            return (
              <button
                key={btn.key}
                ref={isSelected ? activeBtnRef : null}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleSelect(btn.key)}
                className={`snap-start flex-shrink-0 rounded-full font-semibold tracking-wide transition-all duration-300 cursor-pointer whitespace-nowrap border ${
                  activeKey ? 'px-5 py-2.5 text-xs sm:text-sm' : 'px-7 py-4 text-sm sm:text-base'
                } ${
                  isSelected
                    ? 'bg-gradient-to-r from-[#EF4444] via-[#DC2626] to-[#991B1B] text-white border-red-300/50 shadow-[0_0_26px_rgba(239,68,68,0.5)]'
                    : 'bg-[#3d050a]/75 text-white/90 border-red-300/20 hover:bg-gradient-to-r hover:from-[#b91c1c] hover:to-[#7f1d1d] hover:border-red-300/45'
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Category Design Gallery — ONLY images/videos at their EXACT natural uploaded size */}
      {activeKey && (
        <div className="max-w-7xl mx-auto px-4 sm:px-8">
          {activeMedia.length === 0 ? (
            <p className="text-center py-20 text-sm text-red-100/70">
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
