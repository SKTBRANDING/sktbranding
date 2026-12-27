const isLocalBrowser =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

const rawEnvApi = (isLocalBrowser ? '/api' : import.meta.env.VITE_API_URL || '/api')
  .trim()
  .replace(/^(?:VITE_API_URL=)+/i, '')
  .replace(/^(https?:)\/([^/])/i, '$1//$2')
  .replace(/\/+$/, '');

export const API_BASE =
  rawEnvApi.startsWith('http://') || rawEnvApi.startsWith('https://')
    ? rawEnvApi.endsWith('/api')
      ? rawEnvApi
      : `${rawEnvApi}/api`
    : rawEnvApi || '/api';

/**
 * Origin of the backend API server (e.g. "https://api-server.vercel.app"),
 * or "" when using same-origin `/api`.
 */
export const API_ORIGIN =
  API_BASE.startsWith('http://') || API_BASE.startsWith('https://')
    ? API_BASE.replace(/\/api$/i, '')
    : '';

/**
 * Returns the primary URL to load a media asset from.
 * Relative `/uploads/...` paths are served directly from Vercel CDN (`client/public/uploads/`)
 * first for instant load speed; use `getMediaFallbackUrl` on `<img>` error to fall back to `API_ORIGIN`.
 */
export function resolveMediaUrl(url?: string | null): string {
  if (!url) return '';
  const s = String(url).trim();
  if (!s) return '';
  return s;
}

/**
 * Fallback media URL on the backend server origin if a newly uploaded `/uploads/...`
 * file is not yet bundled inside the frontend static CDN.
 */
export function getMediaFallbackUrl(url?: string | null): string {
  if (!url) return '';
  const s = String(url).trim();
  if (!s || !API_ORIGIN) return '';
  if (s.startsWith('/uploads/')) return `${API_ORIGIN}${s}`;
  if (s.startsWith('uploads/')) return `${API_ORIGIN}/${s}`;
  return '';
}

/**
 * Resolves relative `/api/...` paths against `VITE_API_URL` when configured.
 */
export function resolveApiUrl(path: string): string {
  if (!path) return API_BASE;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  if (path.startsWith('/api/')) return `${API_BASE}${path.slice(4)}`;
  if (path === '/api') return API_BASE;
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

export function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(resolveApiUrl(input), {
    cache: 'no-store',
    ...init,
  });
}
