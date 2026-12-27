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
  file: File,
  onProgress?: (pct: number) => void,
  authToken?: string | null
): Promise<ProductUploadFile> {
  const ext = file.name.includes('.') ? `.${file.name.split('.').pop()?.toLowerCase()}` : '';
  const kind = detectProductFileKind(file.name, file.type);

  // 1. Prefer signed direct-to-Cloudinary upload (bypasses Vercel 4.5MB limit for videos/HEIC/PDFs)
  try {
    const sigRes = await apiFetch('/api/upload/signature', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder: 'sktbranding/product-uploads' }),
    });
    if (sigRes.ok) {
      const sig = await sigRes.json();
      if (sig?.cloudName && sig?.apiKey && sig?.signature) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('api_key', sig.apiKey);
        fd.append('timestamp', String(sig.timestamp));
        fd.append('signature', sig.signature);
        fd.append('folder', sig.folder || 'sktbranding/product-uploads');

        // PDFs and non-preview raw formats work cleanly with 'auto' on Cloudinary
        const endpoint = `https://api.cloudinary.com/v1_1/${sig.cloudName}/auto/upload`;
        const cloudRes = await uploadViaXhr(endpoint, fd, (loaded, total) => {
          onProgress?.(Math.min(100, Math.round((loaded / total) * 100)));
        });

        if (cloudRes?.secure_url || cloudRes?.url) {
          return {
            id: makeFileId(),
            name: file.name,
            url: cloudRes.secure_url || cloudRes.url,
            kind,
            mime: file.type || 'application/octet-stream',
            ext,
            size: cloudRes.bytes || file.size,
            storage: 'cloudinary',
            publicId: cloudRes.public_id || '',
            uploadedAt: new Date().toISOString(),
          };
        }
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
    throw new Error(`Failed to upload "${file.name}".`);
  }

  return {
    id: makeFileId(),
    name: file.name,
    url: serverRes.url,
    kind,
    mime: file.type || 'application/octet-stream',
    ext,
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
