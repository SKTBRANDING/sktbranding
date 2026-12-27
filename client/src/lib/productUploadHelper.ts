import { apiFetch, resolveApiUrl } from './apiBase';
import type { ProductUploadFile } from '@/types';

export const ACCEPTED_PRODUCT_EXTS = new Set([
  'jpg', 'jpeg', 'jfif', 'png', 'webp', 'gif', 'bmp', 'avif', 'tif', 'tiff', 'svg',
  'heic', 'heif',
  'pdf',
  'mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', '3gp', 'wmv',
]);

export const PRODUCT_FILE_ACCEPT =
  '.jpg,.jpeg,.jfif,.png,.webp,.gif,.bmp,.avif,.tif,.tiff,.svg,.heic,.heif,.pdf,.mp4,.m4v,.mov,.webm,.mkv,.avi,.3gp,.wmv,image/*,video/*,application/pdf';

export function detectProductFileKind(filename = '', mime = ''): ProductUploadFile['kind'] {
  const ext = String(filename).toLowerCase().split('.').pop() || '';
  if (ext === 'heic' || ext === 'heif' || /heic|heif/i.test(mime)) return 'heic';
  if (ext === 'pdf' || /pdf/i.test(mime)) return 'pdf';
  if (['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', '3gp', 'wmv'].includes(ext) || /^video\//i.test(mime)) {
    return 'video';
  }
  if (
    ['jpg', 'jpeg', 'jfif', 'png', 'webp', 'gif', 'bmp', 'avif', 'tif', 'tiff', 'svg'].includes(ext) ||
    /^image\//i.test(mime)
  ) {
    return 'image';
  }
  return 'other';
}

export function formatFileSize(bytes: number): string {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function makeFileId() {
  return `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// ---------------------------------------------------------------------------
// Fast Client-Side Signature Caching (avoids a round-trip per file)
// ---------------------------------------------------------------------------
interface CachedSignature {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  fetchedAt: number;
}

let cachedSig: CachedSignature | null = null;
let sigPromise: Promise<CachedSignature | null> | null = null;
const SIG_CACHE_TTL_MS = 45 * 60 * 1000; // 45 minutes

export async function getUploadSignature(forceRefresh = false): Promise<CachedSignature | null> {
  if (!forceRefresh && cachedSig && Date.now() - cachedSig.fetchedAt < SIG_CACHE_TTL_MS) {
    return cachedSig;
  }
  if (!forceRefresh && sigPromise) return sigPromise;

  sigPromise = (async () => {
    try {
      const res = await apiFetch('/api/upload/signature', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder: 'sktbranding/product-uploads' }),
      });
      if (!res.ok) return null;
      const sig = await res.json();
      if (sig?.cloudName && sig?.apiKey && sig?.signature) {
        cachedSig = {
          cloudName: sig.cloudName,
          apiKey: sig.apiKey,
          timestamp: sig.timestamp,
          signature: sig.signature,
          folder: sig.folder || 'sktbranding/product-uploads',
          fetchedAt: Date.now(),
        };
        return cachedSig;
      }
      return null;
    } catch {
      return null;
    } finally {
      sigPromise = null;
    }
  })();

  return sigPromise;
}

// Warm signature in the background on page load for instant uploads
export function prefetchUploadSignature() {
  getUploadSignature().catch(() => {});
}

// ---------------------------------------------------------------------------
// Fast Image Compression (ONLY oversized JPG/PNG/WEBP > 1.2 MB)
// HEIC, PDF, GIF, SVG, and Videos stay 100% untouched!
// ---------------------------------------------------------------------------
async function maybeCompressImage(file: File): Promise<File> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!['jpg', 'jpeg', 'jfif', 'png', 'webp'].includes(ext)) return file;
  if (file.size <= 1.2 * 1024 * 1024) return file; // Already small & fast

  try {
    const imgUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = imgUrl;
      });

      const MAX_DIM = 2000;
      let { width, height } = img;
      if (width > MAX_DIM || height > MAX_DIM) {
        const scale = MAX_DIM / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      ctx.drawImage(img, 0, 0, width, height);

      const targetType = ext === 'png' ? 'image/webp' : 'image/jpeg';
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), targetType, 0.84)
      );
      if (!blob || blob.size >= file.size * 0.92) return file;

      const outExt = targetType === 'image/webp' ? '.webp' : '.jpg';
      const outName = file.name.replace(/\.[^/.]+$/, '') + outExt;
      return new File([blob], outName, { type: targetType, lastModified: file.lastModified });
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  } catch {
    return file;
  }
}

function uploadViaXhr(
  url: string,
  formData: FormData,
  onProgress?: (loaded: number, total: number) => void,
  withCredentials = false,
  headers?: Record<string, string>
): Promise<any> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = withCredentials;
    if (headers) {
      Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    }
    xhr.upload.addEventListener('progress', (ev) => {
      if (ev.lengthComputable && onProgress) onProgress(ev.loaded, ev.total);
    });
    xhr.addEventListener('load', () => {
      let json: any = {};
      try {
        json = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(json);
      } else {
        reject(new Error(json?.error?.message || json?.error || `Upload failed (${xhr.status})`));
      }
    });
    xhr.addEventListener('error', () => reject(new Error('Network error during file upload')));
    xhr.send(formData);
  });
}

export async function uploadProductFile(
  rawFile: File,
  onProgress?: (pct: number) => void,
  authToken?: string | null
): Promise<ProductUploadFile> {
  const originalName = rawFile.name;
  const origExt = originalName.includes('.') ? `.${originalName.split('.').pop()?.toLowerCase()}` : '';
  const origKind = detectProductFileKind(originalName, rawFile.type);

  // Compress oversized raster photos for super-fast uploads
  const file = origKind === 'image' ? await maybeCompressImage(rawFile) : rawFile;

  // 1. Direct-to-Cloudinary upload using cached signature (fastest, bypasses Vercel 4.5MB limit)
  try {
    let sig = await getUploadSignature(false);
    if (sig) {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('api_key', sig.apiKey);
      fd.append('timestamp', String(sig.timestamp));
      fd.append('signature', sig.signature);
      fd.append('folder', sig.folder);

      const endpoint = `https://api.cloudinary.com/v1_1/${sig.cloudName}/auto/upload`;
      let cloudRes: any;
      try {
        cloudRes = await uploadViaXhr(endpoint, fd, (loaded, total) => {
          onProgress?.(Math.min(100, Math.round((loaded / total) * 100)));
        });
      } catch (firstErr) {
        // Retry once with a fresh signature in case cached signature expired
        sig = await getUploadSignature(true);
        if (!sig) throw firstErr;
        const fdRetry = new FormData();
        fdRetry.append('file', file);
        fdRetry.append('api_key', sig.apiKey);
        fdRetry.append('timestamp', String(sig.timestamp));
        fdRetry.append('signature', sig.signature);
        fdRetry.append('folder', sig.folder);
        cloudRes = await uploadViaXhr(endpoint, fdRetry, (loaded, total) => {
          onProgress?.(Math.min(100, Math.round((loaded / total) * 100)));
        });
      }

      if (cloudRes?.secure_url || cloudRes?.url) {
        return {
          id: makeFileId(),
          name: originalName,
          url: cloudRes.secure_url || cloudRes.url,
          kind: origKind,
          mime: file.type || rawFile.type || 'application/octet-stream',
          ext: origExt,
          size: cloudRes.bytes || file.size,
          storage: 'cloudinary',
          publicId: cloudRes.public_id || '',
          uploadedAt: new Date().toISOString(),
        };
      }
    }
  } catch (err) {
    console.warn('[uploadProductFile] Direct Cloudinary failed, falling back to server upload:', err);
  }

  // 2. Fallback to backend /api/upload
  const fd = new FormData();
  fd.append('file', file);
  const headers: Record<string, string> = {};
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  const serverRes = await uploadViaXhr(
    resolveApiUrl('/api/upload'),
    fd,
    (loaded, total) => {
      onProgress?.(Math.min(100, Math.round((loaded / total) * 100)));
    },
    true,
    headers
  );

  if (!serverRes?.url) {
    throw new Error(`Failed to upload "${originalName}".`);
  }

  return {
    id: makeFileId(),
    name: originalName,
    url: serverRes.url,
    kind: origKind,
    mime: file.type || rawFile.type || 'application/octet-stream',
    ext: origExt,
    size: serverRes.size || file.size,
    storage: serverRes.storage || 'server',
    publicId: serverRes.public_id || '',
    uploadedAt: new Date().toISOString(),
  };
}

export function getProductClientToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('skt_product_client_token');
}

export function setProductClientToken(token: string) {
  if (typeof window !== 'undefined') {
    localStorage.setItem('skt_product_client_token', token);
  }
}

export function clearProductClientToken() {
  if (typeof window !== 'undefined') {
    localStorage.removeItem('skt_product_client_token');
  }
}
