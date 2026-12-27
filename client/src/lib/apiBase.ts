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
 * Resolves relative `/uploads/...` media paths against the backend API origin
 * so images uploaded in Admin display properly on the public site and admin panel.
 * Leaves absolute URLs, `data:`, `blob:`, and static frontend paths (`/logos/...`) unchanged.
 */
export function resolveMediaUrl(url?: string | null): string {
  if (!url) return '';
  const s = String(url).trim();
  if (!s) return '';
  if (
    s.startsWith('http://') ||
    s.startsWith('https://') ||
    s.startsWith('data:') ||
    s.startsWith('blob:')
  ) {
    return s;
  }
  if (s.startsWith('/uploads/') && API_ORIGIN) {
    return `${API_ORIGIN}${s}`;
  }
  if (s.startsWith('uploads/') && API_ORIGIN) {
    return `${API_ORIGIN}/${s}`;
  }
  return s;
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
