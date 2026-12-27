import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  UploadCloud,
  FileText,
  Image as ImageIcon,
  Film,
  X,
  CheckCircle2,
  AlertCircle,
  Lock,
  Eye,
  EyeOff,
  LogOut,
  ArrowLeft,
  Loader2,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { apiFetch } from '@/lib/apiBase';
import {
  ACCEPTED_PRODUCT_EXTS,
  PRODUCT_FILE_ACCEPT,
  clearProductClientToken,
  detectProductFileKind,
  formatFileSize,
  getProductClientToken,
  prefetchUploadSignature,
  setProductClientToken,
  uploadProductFile,
} from '@/lib/productUploadHelper';
import type { ProductPortalConfig, ProductSubmission, ProductUploadFile } from '@/types';

const DEFAULT_CONFIG: ProductPortalConfig = {
  brandName: 'SKT Branding',
  brandMonogram: 'S',
  brandLogoUrl: '',
  pageTitle: 'Upload Your Product Details',
  pageSubtitle:
    'Upload product photos, HEIC images, PDF brochures, and videos along with your product details.',
  welcomeNote:
    'Accepted formats: JPG, JPEG, PNG, WEBP, GIF, HEIC, HEIF, PDF, and Videos (MP4, MOV, WEBM, MKV, AVI).',
  footerText:
    'All uploaded files are private and reviewed exclusively by the SKT Branding admin team.',
  accentColor: '#DC2626',
  showCategoryField: true,
  allowMultipleFiles: true,
};

interface QueuedFile {
  localId: string;
  file: File;
  kind: ProductUploadFile['kind'];
  previewUrl?: string;
  status: 'uploading' | 'ready' | 'error';
  progress: number;
  uploaded?: ProductUploadFile;
  error?: string;
}

interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  logoUrl?: string;
  role: 'client' | 'admin';
}

interface ExistingNumber {
  number: string;
  productName: string;
}

export default function ProductUploadPage() {
  const [config, setConfig] = useState<ProductPortalConfig>(DEFAULT_CONFIG);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(() => getProductClientToken());
  const [checking, setChecking] = useState(true);

  // Meta: submitted categories & existing product numbers (for instant duplicate detection)
  const [savedCategories, setSavedCategories] = useState<string[]>([]);
  const [existingNumbers, setExistingNumbers] = useState<ExistingNumber[]>([]);

  // Login state
  const [loginId, setLoginId] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  // Upload form state
  const [productName, setProductName] = useState('');
  const [productNumber, setProductNumber] = useState('');
  const [category, setCategory] = useState('');
  const [details, setDetails] = useState('');
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastCreated, setLastCreated] = useState<ProductSubmission | null>(null);
  const [recentSubmissions, setRecentSubmissions] = useState<ProductSubmission[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const accent = config.accentColor || '#DC2626';
  const activeLogo = user?.logoUrl || config.brandLogoUrl || '';

  const authHeaders = useMemo<Record<string, string>>(() => {
    const h: Record<string, string> = {};
    const adminTok = typeof window !== 'undefined' ? localStorage.getItem('skt_admin_token') : null;
    const tok = authToken || adminTok;
    if (tok) h.Authorization = `Bearer ${tok}`;
    return h;
  }, [authToken]);

  // Instant 0ms duplicate Product Number detection as user types
  const duplicateNumberMatch = useMemo(() => {
    const num = productNumber.trim().toLowerCase();
    if (!num) return null;
    return existingNumbers.find((item) => item.number.trim().toLowerCase() === num) || null;
  }, [productNumber, existingNumbers]);

  // Fast upload counts
  const uploadingCount = useMemo(() => queue.filter((q) => q.status === 'uploading').length, [queue]);
  const readyCount = useMemo(() => queue.filter((q) => q.status === 'ready').length, [queue]);
  const errorCount = useMemo(() => queue.filter((q) => q.status === 'error').length, [queue]);
  const overallProgress = useMemo(() => {
    if (queue.length === 0) return 0;
    const sum = queue.reduce((a, q) => a + (q.status === 'ready' ? 100 : q.progress), 0);
    return Math.round(sum / queue.length);
  }, [queue]);

  const loadMetaAndRecent = async (tokOverride?: string | null) => {
    const headers: Record<string, string> = {};
    const tok =
      tokOverride ??
      authToken ??
      (typeof window !== 'undefined' ? localStorage.getItem('skt_admin_token') : null);
    if (tok) headers.Authorization = `Bearer ${tok}`;

    try {
      const [metaRes, mineRes] = await Promise.all([
        apiFetch('/api/product-portal/meta', { credentials: 'include', headers }),
        apiFetch('/api/product-portal/submissions/mine', { credentials: 'include', headers }),
      ]);
      if (metaRes.ok) {
        const meta = await metaRes.json();
        if (Array.isArray(meta.categories)) setSavedCategories(meta.categories);
        if (Array.isArray(meta.productNumbers)) setExistingNumbers(meta.productNumbers);
      }
      if (mineRes.ok) {
        const mine = await mineRes.json();
        if (Array.isArray(mine.submissions)) setRecentSubmissions(mine.submissions);
      }
    } catch {
      // ignore transient
    }
  };

  useEffect(() => {
    let active = true;
    prefetchUploadSignature(); // Warm Cloudinary signature immediately!

    async function init() {
      try {
        const savedClient = getProductClientToken();
        const savedAdmin =
          typeof window !== 'undefined' ? localStorage.getItem('skt_admin_token') : null;
        const headers: Record<string, string> = {};
        if (savedClient) headers.Authorization = `Bearer ${savedClient}`;
        else if (savedAdmin) headers.Authorization = `Bearer ${savedAdmin}`;

        const res = await apiFetch('/api/product-portal/auth/me', {
          credentials: 'include',
          headers,
        });
        const json = await res.json().catch(() => ({}));
        if (!active) return;
        if (json.config) setConfig({ ...DEFAULT_CONFIG, ...json.config });
        if (json.meta) {
          if (Array.isArray(json.meta.categories)) setSavedCategories(json.meta.categories);
          if (Array.isArray(json.meta.productNumbers)) setExistingNumbers(json.meta.productNumbers);
        }
        if (json.authenticated && json.user) {
          setUser(json.user);
          // Load recent submissions in background without blocking UI render
          apiFetch('/api/product-portal/submissions/mine', { credentials: 'include', headers })
            .then((r) => (r.ok ? r.json() : null))
            .then((mine) => {
              if (active && mine?.submissions) setRecentSubmissions(mine.submissions);
            })
            .catch(() => {});
        }
      } catch {
        // Keep defaults
      } finally {
        if (active) setChecking(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, []);

  // Cleanup preview object URLs on unmount
  useEffect(() => {
    return () => {
      queue.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    try {
      const res = await apiFetch('/api/product-portal/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: loginId.trim(),
          password: loginPassword,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.user) {
        setLoginError(json.error || 'Invalid User ID or Password.');
        return;
      }
      if (json.token) {
        if (json.user.role === 'admin') {
          localStorage.setItem('skt_admin_token', json.token);
        } else {
          setProductClientToken(json.token);
        }
        setAuthToken(json.token);
      }
      setUser(json.user);
      setLoginPassword('');
      prefetchUploadSignature();
      loadMetaAndRecent(json.token);
    } catch {
      setLoginError('Unable to reach server. Please try again.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/product-portal/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } catch {}
    clearProductClientToken();
    setAuthToken(null);
    setUser(null);
    setRecentSubmissions([]);
    setLastCreated(null);
  };

  // Start uploading a single queued file IMMEDIATELY in background
  const startBackgroundUpload = (item: QueuedFile) => {
    uploadProductFile(
      item.file,
      (pct) => {
        setQueue((prev) =>
          prev.map((q) => (q.localId === item.localId ? { ...q, progress: pct } : q))
        );
      },
      authToken
    )
      .then((uploaded) => {
        setQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? { ...q, status: 'ready', progress: 100, uploaded, error: undefined }
              : q
          )
        );
      })
      .catch((err: any) => {
        setQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? { ...q, status: 'error', error: err?.message || 'Upload failed' }
              : q
          )
        );
      });
  };

  const addFiles = (fileList: FileList | null) => {
    if (!fileList) return;
    setFormError('');
    const incoming = Array.from(fileList);
    const rejected: string[] = [];
    const accepted: QueuedFile[] = [];

    for (const file of incoming) {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      if (!ACCEPTED_PRODUCT_EXTS.has(ext)) {
        rejected.push(file.name);
        continue;
      }
      if (file.size > 100 * 1024 * 1024) {
        rejected.push(`${file.name} (> 100 MB)`);
        continue;
      }
      const kind = detectProductFileKind(file.name, file.type);
      const previewUrl =
        kind === 'image' || kind === 'video' ? URL.createObjectURL(file) : undefined;
      accepted.push({
        localId: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        kind,
        previewUrl,
        status: 'uploading',
        progress: 2,
      });
    }

    if (rejected.length > 0) {
      setFormError(
        `Skipped unsupported file(s): ${rejected.join(', ')}. Supported: JPG, PNG, WEBP, GIF, HEIC, HEIF, PDF, MP4, MOV, WEBM, MKV, AVI.`
      );
    }

    if (accepted.length > 0) {
      const toAdd = config.allowMultipleFiles === false ? [accepted[0]] : accepted;
      setQueue((prev) => {
        if (config.allowMultipleFiles === false) {
          prev.forEach((p) => p.previewUrl && URL.revokeObjectURL(p.previewUrl));
          return toAdd;
        }
        return [...prev, ...toAdd].slice(0, 30);
      });

      // Kick off parallel background uploads right now (4 at a time)!
      const MAX_CONCURRENCY = 4;
      let cursor = 0;
      const runNext = () => {
        if (cursor >= toAdd.length) return;
        const nextItem = toAdd[cursor++];
        uploadProductFile(
          nextItem.file,
          (pct) => {
            setQueue((prev) =>
              prev.map((q) => (q.localId === nextItem.localId ? { ...q, progress: pct } : q))
            );
          },
          authToken
        )
          .then((uploaded) => {
            setQueue((prev) =>
              prev.map((q) =>
                q.localId === nextItem.localId
                  ? { ...q, status: 'ready', progress: 100, uploaded, error: undefined }
                  : q
              )
            );
          })
          .catch((err: any) => {
            setQueue((prev) =>
              prev.map((q) =>
                q.localId === nextItem.localId
                  ? { ...q, status: 'error', error: err?.message || 'Upload failed' }
                  : q
              )
            );
          })
          .finally(() => {
            runNext();
          });
      };
      const starters = Math.min(MAX_CONCURRENCY, toAdd.length);
      for (let i = 0; i < starters; i++) runNext();
    }
  };

  const retryFile = (localId: string) => {
    const item = queue.find((q) => q.localId === localId);
    if (!item) return;
    setQueue((prev) =>
      prev.map((q) =>
        q.localId === localId ? { ...q, status: 'uploading', progress: 2, error: undefined } : q
      )
    );
    startBackgroundUpload(item);
  };

  const removeQueued = (localId: string) => {
    setQueue((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.localId !== localId);
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanName = productName.trim();
    const cleanNum = productNumber.trim();
    const cleanCat = category.trim();

    if (!cleanName) return setFormError('Please enter the Product Name.');
    if (duplicateNumberMatch) {
      return setFormError(
        `Product Number "${cleanNum}" is already used by "${duplicateNumberMatch.productName}". Please enter a different number.`
      );
    }
    if (queue.length === 0) {
      return setFormError('Please upload at least one photo or video.');
    }
    if (uploadingCount > 0) {
      return setFormError('Please wait a moment for the remaining file(s) to finish uploading.');
    }
    const readyFiles = queue.filter((q) => q.status === 'ready' && q.uploaded).map((q) => q.uploaded!);
    if (readyFiles.length === 0) {
      return setFormError('No files finished uploading. Please retry failed files.');
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/product-portal/submissions', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          productName: cleanName,
          productNumber: cleanNum,
          category: cleanCat,
          details: details.trim(),
          files: readyFiles,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.submission) {
        if (res.status === 409 && json.duplicate) {
          setExistingNumbers((prev) => [
            { number: json.duplicate.number, productName: json.duplicate.productName },
            ...prev,
          ]);
        }
        throw new Error(json.error || 'Failed to save product.');
      }

      const created: ProductSubmission = json.submission;

      // Instantly update local category list & product number list (zero wait!)
      if (cleanCat) {
        setSavedCategories((prev) =>
          prev.some((c) => c.toLowerCase() === cleanCat.toLowerCase()) ? prev : [cleanCat, ...prev]
        );
      }
      if (cleanNum) {
        setExistingNumbers((prev) => [{ number: cleanNum, productName: cleanName }, ...prev]);
      }

      setRecentSubmissions((prev) => [created, ...prev].slice(0, 20));
      setLastCreated(created);
      queue.forEach((i) => i.previewUrl && URL.revokeObjectURL(i.previewUrl));
      setQueue([]);
      setProductName('');
      setProductNumber('');
      setCategory('');
      setDetails('');
    } catch (err: any) {
      setFormError(err?.message || 'Submit failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-[#050505] text-white flex items-center justify-center p-6">
        <Loader2 className="w-7 h-7 animate-spin" style={{ color: accent }} />
      </div>
    );
  }

  // ---------------- LOGIN SCREEN ----------------
  if (!user) {
    return (
      <div className="min-h-screen bg-[#050505] text-[#F5F5F5] flex flex-col lg:flex-row">
        <aside className="lg:w-[48%] bg-[#0a0a0a] border-b lg:border-b-0 lg:border-r border-white/[0.08] p-8 sm:p-12 lg:p-16 flex flex-col justify-between relative overflow-hidden">
          <div
            className="absolute -top-24 -right-24 w-96 h-96 rounded-full blur-3xl opacity-20 pointer-events-none"
            style={{ backgroundColor: accent }}
          />
          <div className="relative z-10 flex items-center gap-3">
            {config.brandLogoUrl ? (
              <div className="h-11 px-3 rounded-xl bg-white/95 border border-white/20 flex items-center justify-center shadow-lg">
                <img
                  src={config.brandLogoUrl}
                  alt={config.brandName}
                  className="h-7 w-auto max-w-[140px] object-contain"
                />
              </div>
            ) : (
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center font-black text-black shadow-lg"
                style={{ backgroundColor: accent }}
              >
                {(config.brandMonogram || 'S').slice(0, 4)}
              </div>
            )}
            <div>
              <div className="font-bold tracking-wide text-white">{config.brandName}</div>
              <div className="text-[11px] uppercase tracking-widest text-[#888]">
                Client Product Portal
              </div>
            </div>
          </div>

          <div className="relative z-10 my-12 lg:my-0 max-w-md space-y-5">
            <span
              className="inline-block px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest border"
              style={{
                color: accent,
                borderColor: `${accent}55`,
                backgroundColor: `${accent}18`,
              }}
            >
              Protected Client Upload
            </span>
            <h1 className="text-3xl sm:text-5xl font-black tracking-tight leading-tight text-white">
              {config.pageTitle}
            </h1>
            <p className="text-sm text-[#A3A3A3] leading-relaxed">{config.pageSubtitle}</p>
            <div className="flex flex-wrap gap-2 pt-2">
              {['JPG / JPEG', 'PNG / WEBP', 'HEIC / HEIF', 'PDF', 'MP4 / MOV Videos'].map((f) => (
                <span
                  key={f}
                  className="px-3 py-1 rounded-full text-[11px] font-semibold bg-white/5 border border-white/10 text-[#D4D4D4]"
                >
                  {f}
                </span>
              ))}
            </div>
          </div>

          <div className="relative z-10 text-xs text-[#737373]">{config.footerText}</div>
        </aside>

        <main className="flex-1 flex items-center justify-center p-6 sm:p-10">
          <div className="w-full max-w-md bg-[#0f0f0f] border border-white/10 rounded-3xl p-8 shadow-2xl space-y-6">
            <div className="space-y-1">
              <div className="w-11 h-11 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mb-4">
                <Lock className="w-5 h-5" style={{ color: accent }} />
              </div>
              <h2 className="text-2xl font-black text-white">Sign In</h2>
              <p className="text-xs text-[#A3A3A3]">
                Enter the User ID and Password provided by {config.brandName}.
              </p>
            </div>

            {loginError && (
              <div className="p-3.5 rounded-2xl bg-red-950/50 border border-red-500/40 text-red-200 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
                <span>{loginError}</span>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#D4D4D4]" htmlFor="pu-user">
                  User ID
                </label>
                <input
                  id="pu-user"
                  type="text"
                  required
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="Enter User ID"
                  autoComplete="username"
                  className="w-full px-4 py-3 rounded-xl bg-[#050505] border border-white/15 text-sm text-white placeholder-[#666] focus:outline-none focus:border-white/40"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#D4D4D4]" htmlFor="pu-pass">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="pu-pass"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter Password"
                    autoComplete="current-password"
                    className="w-full px-4 py-3 pr-11 rounded-xl bg-[#050505] border border-white/15 text-sm text-white placeholder-[#666] focus:outline-none focus:border-white/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#888] hover:text-white"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loggingIn}
                className="w-full py-3.5 rounded-xl font-extrabold text-sm text-black transition-all disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                style={{ backgroundColor: accent }}
              >
                {loggingIn && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{loggingIn ? 'Signing In...' : 'Open Upload Page'}</span>
              </button>
            </form>

            <div className="pt-2 text-center">
              <Link
                to="/"
                className="text-xs text-[#737373] hover:text-white inline-flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to {config.brandName}
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // ---------------- AUTHENTICATED UPLOAD PORTAL ----------------
  return (
    <div className="min-h-screen bg-[#050505] text-[#F5F5F5] flex flex-col">
      <header className="sticky top-0 z-30 bg-[#0a0a0a]/90 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-5xl mx-auto px-5 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {activeLogo ? (
              <div className="h-10 px-2.5 rounded-xl bg-white/95 border border-white/20 flex items-center justify-center flex-shrink-0 shadow">
                <img
                  src={activeLogo}
                  alt={user.displayName || config.brandName}
                  className="h-7 w-auto max-w-[130px] object-contain"
                />
              </div>
            ) : (
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center font-black text-black flex-shrink-0"
                style={{ backgroundColor: accent }}
              >
                {(config.brandMonogram || 'S').slice(0, 4)}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">
                {user.role === 'client' && user.displayName ? user.displayName : config.brandName}
              </div>
              <div className="text-[10px] uppercase tracking-widest text-[#888]">
                Product Upload Portal
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-shrink-0">
            {user.role === 'admin' && (
              <Link
                to="/admin"
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Admin Panel
              </Link>
            )}
            <span className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs text-[#D4D4D4]">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: accent }} />
              {user.username}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-red-950/30 hover:bg-red-900/50 border border-red-500/30 text-xs font-semibold text-red-300 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-5 py-8 space-y-6">
        {/* Prominent Client Logo Banner on Top */}
        {activeLogo && (
          <div className="flex justify-center pb-1">
            <div className="px-6 py-3 rounded-2xl bg-white/[0.97] border border-white/20 shadow-xl inline-flex items-center justify-center">
              <img
                src={activeLogo}
                alt={user.displayName || config.brandName}
                className="h-14 sm:h-16 w-auto max-w-[260px] object-contain"
              />
            </div>
          </div>
        )}

        <div className="space-y-1.5 text-center sm:text-left">
          <span
            className="text-[11px] font-bold uppercase tracking-widest"
            style={{ color: accent }}
          >
            Product Submission
          </span>
          <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-white">
            {config.pageTitle}
          </h1>
          <p className="text-sm text-[#A3A3A3] max-w-2xl leading-relaxed">
            {config.pageSubtitle}
          </p>
        </div>

        {config.welcomeNote && (
          <div
            className="px-4 py-2.5 rounded-2xl border text-xs leading-relaxed"
            style={{
              backgroundColor: `${accent}14`,
              borderColor: `${accent}44`,
              color: '#F5F5F5',
            }}
          >
            {config.welcomeNote}
          </div>
        )}

        {lastCreated ? (
          <section className="bg-[#0f0f0f] border border-white/10 rounded-3xl p-10 text-center space-y-5">
            <div className="w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-2xl font-black text-white">Product Submitted!</h2>
              <p className="text-sm text-[#A3A3A3]">
                <strong className="text-white">{lastCreated.productName}</strong>
                {lastCreated.productNumber ? ` (#${lastCreated.productNumber})` : ''}
                {lastCreated.category ? ` · ${lastCreated.category}` : ''} (
                {lastCreated.files.length} file{lastCreated.files.length === 1 ? '' : 's'}) saved
                instantly.
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 flex-wrap pt-2">
              <button
                type="button"
                onClick={() => setLastCreated(null)}
                className="px-6 py-3 rounded-xl font-bold text-sm text-black inline-flex items-center gap-2 cursor-pointer"
                style={{ backgroundColor: accent }}
              >
                <Plus className="w-4 h-4" />
                Upload Another Product
              </button>
              {user.role === 'admin' && (
                <Link
                  to="/admin"
                  className="px-6 py-3 rounded-xl font-bold text-sm bg-white/10 hover:bg-white/20 text-white border border-white/10"
                >
                  View in Admin Gallery
                </Link>
              )}
            </div>
          </section>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="bg-[#0f0f0f] border border-white/10 rounded-3xl p-6 sm:p-8 space-y-6"
          >
            {formError && (
              <div className="p-3.5 rounded-2xl bg-red-950/50 border border-red-500/40 text-red-200 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            {/* Step 1: Product Details */}
            <div className="space-y-4">
              <div className="flex items-center gap-2.5">
                <span
                  className="w-6 h-6 rounded-full text-xs font-black text-black flex items-center justify-center"
                  style={{ backgroundColor: accent }}
                >
                  1
                </span>
                <h2 className="text-sm font-bold uppercase tracking-wider text-white">
                  Product Details
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-semibold text-[#D4D4D4]" htmlFor="productName">
                    Product Name <span style={{ color: accent }}>*</span>
                  </label>
                  <input
                    id="productName"
                    type="text"
                    required
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    placeholder="e.g., Handcrafted Luxury Gift Box"
                    className="w-full px-4 py-3 rounded-xl bg-[#050505] border border-white/15 text-sm text-white placeholder-[#666] focus:outline-none focus:border-white/40"
                  />
                </div>

                {config.showCategoryField !== false && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#D4D4D4]" htmlFor="category">
                      Category <span className="text-[#737373] font-normal">(Optional)</span>
                    </label>
                    <input
                      id="category"
                      type="text"
                      list="skt-category-list"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      placeholder="Type or select a category"
                      className="w-full px-4 py-3 rounded-xl bg-[#050505] border border-white/15 text-sm text-white placeholder-[#666] focus:outline-none focus:border-white/40"
                    />
                    <datalist id="skt-category-list">
                      {savedCategories.map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                    {savedCategories.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {savedCategories.slice(0, 14).map((c) => {
                          const selected = category.trim().toLowerCase() === c.toLowerCase();
                          return (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setCategory(c)}
                              className="px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-all cursor-pointer"
                              style={{
                                backgroundColor: selected ? accent : 'rgba(255,255,255,0.05)',
                                color: selected ? '#000000' : '#D4D4D4',
                                borderColor: selected ? accent : 'rgba(255,255,255,0.12)',
                              }}
                            >
                              {c}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <div
                  className={`space-y-1.5 ${
                    config.showCategoryField === false ? 'sm:col-span-2' : ''
                  }`}
                >
                  <label className="text-xs font-semibold text-[#D4D4D4]" htmlFor="productNumber">
                    Product Number <span className="text-[#737373] font-normal">(Optional)</span>
                  </label>
                  <input
                    id="productNumber"
                    type="text"
                    value={productNumber}
                    onChange={(e) => {
                      setProductNumber(e.target.value);
                      if (formError) setFormError('');
                    }}
                    placeholder="e.g., PRD-102 or Model No."
                    className={`w-full px-4 py-3 rounded-xl bg-[#050505] border text-sm text-white placeholder-[#666] focus:outline-none ${
                      duplicateNumberMatch
                        ? 'border-red-500 ring-1 ring-red-500/40'
                        : 'border-white/15 focus:border-white/40'
                    }`}
                  />
                  {duplicateNumberMatch && (
                    <div className="p-2.5 rounded-xl bg-red-950/60 border border-red-500/50 text-red-200 text-[11.5px] flex items-start gap-2">
                      <AlertCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0 mt-0.5" />
                      <span>
                        Product Number <strong>{duplicateNumberMatch.number}</strong> is already
                        added for <strong>&ldquo;{duplicateNumberMatch.productName}&rdquo;</strong>.
                        Please use a different number.
                      </span>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-semibold text-[#D4D4D4]" htmlFor="details">
                    Details &amp; Notes <span className="text-[#737373] font-normal">(Optional)</span>
                  </label>
                  <textarea
                    id="details"
                    rows={3}
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                    placeholder="Size, colors, materials, price, quantity, or special instructions..."
                    className="w-full px-4 py-3 rounded-xl bg-[#050505] border border-white/15 text-sm text-white placeholder-[#666] focus:outline-none focus:border-white/40 resize-y"
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-white/[0.08]" />

            {/* Step 2: Instant Multi-format Upload */}
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-6 h-6 rounded-full text-xs font-black text-black flex items-center justify-center"
                    style={{ backgroundColor: accent }}
                  >
                    2
                  </span>
                  <h2 className="text-sm font-bold uppercase tracking-wider text-white">
                    Upload Photos or Videos <span style={{ color: accent }}>*</span>
                  </h2>
                </div>
                {queue.length > 0 && (
                  <span className="text-[11px] font-semibold">
                    {uploadingCount > 0 ? (
                      <span style={{ color: accent }}>
                        Uploading in background ({overallProgress}%)...
                      </span>
                    ) : errorCount > 0 ? (
                      <span className="text-red-400">{errorCount} failed — tap retry</span>
                    ) : (
                      <span className="text-emerald-400">
                        All {readyCount} file{readyCount === 1 ? '' : 's'} ready — instant submit!
                      </span>
                    )}
                  </span>
                )}
              </div>

              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  addFiles(e.dataTransfer.files);
                }}
                className="rounded-2xl border-2 border-dashed p-7 text-center cursor-pointer transition-all"
                style={{
                  borderColor: dragActive ? accent : 'rgba(255,255,255,0.18)',
                  backgroundColor: dragActive ? `${accent}14` : '#080808',
                }}
              >
                <UploadCloud className="w-9 h-9 mx-auto mb-2.5" style={{ color: accent }} />
                <div className="text-sm font-bold text-white mb-1">
                  Drag &amp; drop files here, or click to browse
                </div>
                <div className="text-xs text-[#888] mb-3.5">
                  Files upload instantly in parallel while you type
                </div>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {['JPG', 'JPEG', 'PNG', 'WEBP', 'GIF', 'HEIC / HEIF', 'PDF', 'MP4 / MOV / WEBM'].map(
                    (fmt) => (
                      <span
                        key={fmt}
                        className="px-2.5 py-1 rounded-md bg-white/5 border border-white/10 text-[10px] font-bold text-[#D4D4D4]"
                      >
                        {fmt}
                      </span>
                    )
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  multiple={config.allowMultipleFiles !== false}
                  accept={PRODUCT_FILE_ACCEPT}
                  onChange={(e) => {
                    addFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>

              {queue.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                  {queue.map((item) => {
                    const ext = (item.file.name.split('.').pop() || '').toUpperCase();
                    return (
                      <div
                        key={item.localId}
                        className="relative rounded-xl overflow-hidden bg-[#141414] border border-white/10 flex flex-col"
                      >
                        <button
                          type="button"
                          onClick={() => removeQueued(item.localId)}
                          className="absolute top-1.5 right-1.5 z-20 w-6 h-6 rounded-full bg-black/80 hover:bg-red-600 text-white flex items-center justify-center cursor-pointer"
                          aria-label={`Remove ${item.file.name}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                        <div className="aspect-[4/3] bg-[#080808] flex flex-col items-center justify-center overflow-hidden relative">
                          {item.kind === 'image' && item.previewUrl && (
                            <img
                              src={item.previewUrl}
                              alt={item.file.name}
                              className="w-full h-full object-cover"
                            />
                          )}
                          {item.kind === 'video' && item.previewUrl && (
                            <video
                              src={item.previewUrl}
                              muted
                              playsInline
                              preload="metadata"
                              className="w-full h-full object-cover"
                            />
                          )}
                          {item.kind === 'pdf' && (
                            <div className="text-center text-[#A3A3A3] space-y-1">
                              <FileText className="w-7 h-7 mx-auto" />
                              <div className="text-[10px] font-bold">PDF DOC</div>
                            </div>
                          )}
                          {item.kind === 'heic' && (
                            <div className="text-center text-[#A3A3A3] space-y-1">
                              <ImageIcon className="w-7 h-7 mx-auto" />
                              <div className="text-[10px] font-bold">HEIC IMAGE</div>
                            </div>
                          )}
                          {item.kind === 'other' && (
                            <div className="text-center text-[#A3A3A3] space-y-1">
                              <Film className="w-7 h-7 mx-auto" />
                              <div className="text-[10px] font-bold">{ext}</div>
                            </div>
                          )}

                          {/* Live status overlay */}
                          {item.status === 'uploading' && (
                            <div className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center gap-1.5 z-10">
                              <Loader2 className="w-5 h-5 animate-spin text-white" />
                              <span className="text-[11px] font-bold text-white">
                                {item.progress}%
                              </span>
                            </div>
                          )}
                          {item.status === 'ready' && (
                            <span className="absolute top-1.5 left-1.5 z-10 w-5 h-5 rounded-full bg-emerald-500 text-black flex items-center justify-center shadow">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </span>
                          )}
                          {item.status === 'error' && (
                            <button
                              type="button"
                              onClick={() => retryFile(item.localId)}
                              className="absolute inset-0 bg-red-950/80 flex flex-col items-center justify-center gap-1 z-10 text-red-100 text-[11px] font-bold cursor-pointer"
                            >
                              <RotateCcw className="w-4 h-4" />
                              Retry
                            </button>
                          )}

                          <span className="absolute left-1.5 bottom-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[9px] font-bold uppercase text-white">
                            {ext}
                          </span>
                        </div>
                        <div className="p-2">
                          <div className="text-[11px] font-semibold text-white truncate">
                            {item.file.name}
                          </div>
                          <div className="text-[10px] text-[#737373]">
                            {formatFileSize(item.file.size)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {uploadingCount > 0 && (
                <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full transition-all duration-150"
                    style={{ width: `${overallProgress}%`, backgroundColor: accent }}
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-4 flex-wrap pt-2">
              <div className="text-xs text-[#888]">
                {queue.length === 0
                  ? 'No files selected yet.'
                  : `${readyCount}/${queue.length} uploaded · ${formatFileSize(
                      queue.reduce((a, i) => a + i.file.size, 0)
                    )}`}
              </div>
              <button
                type="submit"
                disabled={submitting || uploadingCount > 0 || Boolean(duplicateNumberMatch)}
                className="px-7 py-3.5 rounded-xl font-extrabold text-sm text-black inline-flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                style={{ backgroundColor: accent }}
              >
                {(submitting || uploadingCount > 0) && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {submitting
                    ? 'Saving...'
                    : uploadingCount > 0
                    ? `Uploading ${overallProgress}%`
                    : 'Submit Product'}
                </span>
              </button>
            </div>
          </form>
        )}

        {/* Recent Submissions */}
        {recentSubmissions.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#A3A3A3]">
              Your Recent Submissions
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {recentSubmissions.map((item) => {
                const cover =
                  item.files.find((f) => f.kind === 'image') ||
                  item.files.find((f) => f.kind === 'video') ||
                  item.files[0];
                return (
                  <div
                    key={item.id}
                    className="rounded-2xl overflow-hidden bg-[#0f0f0f] border border-white/10"
                  >
                    <div className="aspect-[4/3] bg-[#080808] flex items-center justify-center overflow-hidden">
                      {cover?.kind === 'image' ? (
                        <img
                          src={cover.url}
                          alt={item.productName}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : cover?.kind === 'video' ? (
                        <video
                          src={cover.url}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-[11px] font-bold text-[#737373] uppercase">
                          {cover?.kind || 'FILE'}
                        </span>
                      )}
                    </div>
                    <div className="p-3">
                      <div className="text-xs font-bold text-white truncate">
                        {item.productName}
                      </div>
                      <div className="text-[10px] text-[#737373] truncate">
                        {[
                          item.productNumber ? `#${item.productNumber}` : '',
                          item.category || '',
                          `${item.files.length} file${item.files.length === 1 ? '' : 's'}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <footer className="text-center text-xs text-[#666] pt-4">{config.footerText}</footer>
      </main>
    </div>
  );
}
