import React, { useEffect, useState } from 'react';
import {
  Search,
  LayoutGrid,
  List,
  Image as ImageIcon,
  FileText,
  Film,
  Download,
  Trash2,
  X,
  Plus,
  ExternalLink,
  Copy,
  Check,
  Palette,
  KeyRound,
  Package,
  Loader2,
  Phone,
  User,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { adminFetch } from '@/lib/adminApi';
import {
  PRODUCT_FILE_ACCEPT,
  formatFileSize,
  uploadProductFile,
} from '@/lib/productUploadHelper';
import type {
  ProductPortalConfig,
  ProductPortalUser,
  ProductSubmission,
  ProductSubmissionStatus,
  ProductUploadFile,
} from '@/types';

interface AdminProductUploadsProps {
  showToast: (message: string, type?: 'success' | 'error') => void;
  initialSubTab?: 'products' | 'design' | 'logins';
}

const DEFAULT_CONFIG: ProductPortalConfig = {
  brandName: 'SKT Branding',
  brandMonogram: 'S',
  brandLogoUrl: '',
  pageTitle: 'Upload Your Product Details',
  pageSubtitle:
    'Upload product photos, HEIC images, PDF brochures, and videos along with your contact details.',
  welcomeNote:
    'Accepted formats: JPG, JPEG, PNG, WEBP, GIF, HEIC, HEIF, PDF, and Videos (MP4, MOV, WEBM, MKV, AVI).',
  footerText:
    'All uploaded files are private and reviewed exclusively by the SKT Branding admin team.',
  accentColor: '#DC2626',
  showCategoryField: true,
  allowMultipleFiles: true,
};

const SWATCHES = ['#DC2626', '#9A5B2F', '#2563EB', '#10B981', '#8B5CF6', '#EC4899'];

function statusPillClass(status: string) {
  if (status === 'Approved') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
  if (status === 'In Review') return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
  if (status === 'Completed') return 'bg-white/10 text-[#D4D4D4] border-white/20';
  return 'bg-sky-500/15 text-sky-300 border-sky-500/40';
}

function fmtDate(iso?: string) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export default function AdminProductUploads({
  showToast,
  initialSubTab = 'products',
}: AdminProductUploadsProps) {
  const [subTab, setSubTab] = useState<'products' | 'design' | 'logins'>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // Products state
  const [submissions, setSubmissions] = useState<ProductSubmission[]>([]);
  const [stats, setStats] = useState({
    totalProducts: 0,
    totalPhotos: 0,
    totalVideos: 0,
    totalPdfs: 0,
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Edit product modal
  const [active, setActive] = useState<ProductSubmission | null>(null);
  const [editName, setEditName] = useState('');
  const [editProductNumber, setEditProductNumber] = useState('');
  const [editClient, setEditClient] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editStatus, setEditStatus] = useState<ProductSubmissionStatus>('New');
  const [editDetails, setEditDetails] = useState('');
  const [savingProduct, setSavingProduct] = useState(false);
  const [addingFiles, setAddingFiles] = useState(false);

  // Lightbox
  const [lightboxFile, setLightboxFile] = useState<ProductUploadFile | null>(null);

  // Designer Page Config
  const [config, setConfig] = useState<ProductPortalConfig>(DEFAULT_CONFIG);
  const [savingConfig, setSavingConfig] = useState(false);

  // Client Logins
  const [users, setUsers] = useState<ProductPortalUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState('');
  const [newUserDisplay, setNewUserDisplay] = useState('');
  const [newUserId, setNewUserId] = useState('');
  const [newUserPw, setNewUserPw] = useState('');
  const [newUserLogo, setNewUserLogo] = useState('');
  const [uploadingNewLogo, setUploadingNewLogo] = useState(false);
  const [creatingUser, setCreatingUser] = useState(false);
  const [editingUser, setEditingUser] = useState<ProductPortalUser | null>(null);
  const [euDisplay, setEuDisplay] = useState('');
  const [euUsername, setEuUsername] = useState('');
  const [euPassword, setEuPassword] = useState('');
  const [euLogo, setEuLogo] = useState('');
  const [uploadingEuLogo, setUploadingEuLogo] = useState(false);
  const [uploadingBrandLogo, setUploadingBrandLogo] = useState(false);
  const [euActive, setEuActive] = useState(true);
  const [savingUser, setSavingUser] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const generatePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#';
    let out = '';
    for (let i = 0; i < 10; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  };

  const portalUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/product-upload`
      : 'https://www.sktbranding.com/product-upload';

  const loadSubmissions = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (typeFilter) params.set('type', typeFilter);
      const res = await adminFetch(`/api/product-portal/admin/submissions?${params.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to load uploads');
      setSubmissions(Array.isArray(json.submissions) ? json.submissions : []);
      if (json.stats) setStats(json.stats);
    } catch (err: any) {
      showToast(err?.message || 'Failed to load product uploads', 'error');
    } finally {
      setLoading(false);
    }
  };

  const loadConfig = async () => {
    try {
      const res = await adminFetch('/api/product-portal/admin/config');
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.config) setConfig({ ...DEFAULT_CONFIG, ...json.config });
    } catch {}
  };

  const loadUsers = async () => {
    setLoadingUsers(true);
    setUsersError('');
    try {
      const res = await adminFetch('/api/product-portal/admin/users');
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || `Failed to load client logins (${res.status})`);
      }
      setUsers(Array.isArray(json.users) ? json.users : []);
    } catch (err: any) {
      setUsersError(err?.message || 'Unable to load client logins. Please check server connection.');
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    loadConfig();
    loadUsers();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      loadSubmissions();
    }, 180);
    return () => clearTimeout(t);
  }, [search, typeFilter, statusFilter]);

  const openProduct = (item: ProductSubmission) => {
    setActive(item);
    setEditName(item.productName);
    setEditProductNumber(item.productNumber || '');
    setEditClient(item.clientName || '');
    setEditPhone(item.clientPhone || '');
    setEditCategory(item.category || '');
    setEditStatus(item.status || 'New');
    setEditDetails(item.details || '');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active) return;
    setSavingProduct(true);
    try {
      const res = await adminFetch(`/api/product-portal/admin/submissions/${active.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productName: editName.trim(),
          productNumber: editProductNumber.trim(),
          clientName: editClient.trim(),
          clientPhone: editPhone.trim(),
          category: editCategory.trim(),
          status: editStatus,
          details: editDetails.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to update product');
      setActive(json.submission);
      showToast('Product updated successfully.');
      loadSubmissions();
    } catch (err: any) {
      showToast(err?.message || 'Update failed', 'error');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleAddFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    if (!active || fileList.length === 0) return;
    setAddingFiles(true);
    try {
      const uploaded = await Promise.all(fileList.map((f) => uploadProductFile(f)));
      const res = await adminFetch(`/api/product-portal/admin/submissions/${active.id}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: uploaded }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to attach files');
      setActive(json.submission);
      showToast(`Added ${uploaded.length} file${uploaded.length === 1 ? '' : 's'}.`);
      loadSubmissions();
    } catch (err: any) {
      showToast(err?.message || 'Failed to add files', 'error');
    } finally {
      setAddingFiles(false);
    }
  };

  const handleDeleteFile = async (fileId: string) => {
    if (!active || !window.confirm('Delete this file from the product?')) return;
    try {
      const res = await adminFetch(
        `/api/product-portal/admin/submissions/${active.id}/files/${fileId}`,
        { method: 'DELETE' }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to remove file');
      setActive(json.submission);
      showToast('File removed.');
      loadSubmissions();
    } catch (err: any) {
      showToast(err?.message || 'Delete failed', 'error');
    }
  };

  const handleDeleteProduct = async () => {
    if (!active || !window.confirm(`Delete "${active.productName}" permanently?`)) return;
    try {
      const res = await adminFetch(`/api/product-portal/admin/submissions/${active.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to delete product');
      setActive(null);
      showToast('Product deleted.');
      loadSubmissions();
    } catch (err: any) {
      showToast(err?.message || 'Delete failed', 'error');
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await adminFetch('/api/product-portal/admin/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to save design');
      setConfig({ ...DEFAULT_CONFIG, ...json.config });
      showToast('Client upload page design saved!');
    } catch (err: any) {
      showToast(err?.message || 'Save failed', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const uploadLogoImage = async (
    file: File,
    setBusy: (b: boolean) => void,
    onDone: (url: string) => void
  ) => {
    setBusy(true);
    try {
      const uploaded = await uploadProductFile(file);
      onDone(uploaded.url);
      showToast('Logo uploaded!');
    } catch (err: any) {
      showToast(err?.message || 'Logo upload failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingUser(true);
    try {
      const res = await adminFetch('/api/product-portal/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: newUserDisplay.trim(),
          username: newUserId.trim(),
          password: newUserPw,
          logoUrl: newUserLogo.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to create login');
      setNewUserDisplay('');
      setNewUserId('');
      setNewUserPw('');
      setNewUserLogo('');
      showToast(`Created client login "${json.user.username}"!`);
      loadUsers();
    } catch (err: any) {
      showToast(err?.message || 'Create failed', 'error');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingUser(true);
    try {
      const payload: Record<string, any> = {
        displayName: euDisplay.trim(),
        username: euUsername.trim(),
        logoUrl: euLogo.trim(),
        active: euActive,
      };
      const newPw = euPassword.trim();
      if (newPw) payload.password = newPw;
      const res = await adminFetch(`/api/product-portal/admin/users/${editingUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to update login');
      if (newPw) {
        copyShareInfo(
          `Product Upload Link: ${portalUrl}\nUser ID: ${json.user.username}\nPassword: ${newPw}`,
          'updated-login'
        );
        showToast('User ID & Password updated and copied to clipboard!');
      } else {
        showToast('Client login updated!');
      }
      setEditingUser(null);
      setEuPassword('');
      loadUsers();
    } catch (err: any) {
      showToast(err?.message || 'Update failed', 'error');
    } finally {
      setSavingUser(false);
    }
  };

  const handleDeleteUser = async (u: ProductPortalUser) => {
    if (!window.confirm(`Delete client login "${u.username}"?`)) return;
    try {
      const res = await adminFetch(`/api/product-portal/admin/users/${u.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to delete account');
      showToast('Account deleted.');
      loadUsers();
    } catch (err: any) {
      showToast(err?.message || 'Delete failed', 'error');
    }
  };

  const copyShareInfo = (text: string, id: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      showToast('Copied to clipboard!');
      setTimeout(() => setCopiedId(null), 2000);
    });
  };

  const renderThumb = (file?: ProductUploadFile, alt = '') => {
    if (!file) return <span className="text-[11px] text-[#666]">No file</span>;
    if (file.kind === 'image') {
      return <img src={file.url} alt={alt || file.name} loading="lazy" className="w-full h-full object-cover" />;
    }
    if (file.kind === 'video') {
      return <video src={file.url} muted playsInline preload="metadata" className="w-full h-full object-cover" />;
    }
    if (file.kind === 'pdf') {
      return (
        <div className="flex flex-col items-center gap-1 text-[#A3A3A3]">
          <FileText className="w-6 h-6" />
          <span className="text-[10px] font-bold">PDF</span>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center gap-1 text-[#A3A3A3]">
        <ImageIcon className="w-6 h-6" />
        <span className="text-[10px] font-bold">HEIC</span>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-[#DC2626]">
            Client Submissions
          </span>
          <h1 className="text-2xl sm:text-3xl font-black text-white mt-0.5">
            Client Product Uploads
          </h1>
          <p className="text-xs text-[#A3A3A3] mt-1">
            Simple gallery of every uploaded product name &amp; its photos, HEIC, PDF, and videos.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setSubTab('logins');
              loadUsers();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#DC2626]" />
            Change Client ID &amp; PW
          </button>
          <button
            type="button"
            onClick={() => copyShareInfo(portalUrl, 'portal-url')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white cursor-pointer"
          >
            {copiedId === 'portal-url' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#DC2626]" />
            )}
            Copy Upload Link
          </button>
          <a
            href="/product-upload"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-extrabold"
          >
            Open Upload Page
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-2 border-b border-white/[0.08] overflow-x-auto pb-0">
        {[
          { id: 'products', label: 'Products & Photos', icon: Package },
          { id: 'design', label: 'Designer Page Settings', icon: Palette },
          { id: 'logins', label: 'Client User ID & Password', icon: KeyRound },
        ].map((t) => {
          const Icon = t.icon;
          const activeTab = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as any)}
              className={`px-4 py-3 text-xs font-bold inline-flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab
                  ? 'border-[#DC2626] text-[#DC2626]'
                  : 'border-transparent text-[#888] hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ================== SUB-TAB 1: PRODUCTS & PHOTOS ================== */}
      {subTab === 'products' && (
        <div className="space-y-5">
          {/* Stats */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Products', value: stats.totalProducts },
              { label: 'Photos & HEIC', value: stats.totalPhotos },
              { label: 'Videos', value: stats.totalVideos },
              { label: 'PDF Docs', value: stats.totalPdfs },
            ].map((s) => (
              <div
                key={s.label}
                className="p-4 rounded-2xl bg-[#0e0e0e] border border-white/[0.08]"
              >
                <div className="text-[10px] font-bold uppercase tracking-widest text-[#737373]">
                  {s.label}
                </div>
                <div className="text-2xl font-black text-white mt-1">{s.value}</div>
              </div>
            ))}
          </div>

          {/* Search & Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 text-[#737373] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search product name, client, or number..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0e0e0e] border border-white/10 text-xs text-white placeholder-[#666] focus:outline-none focus:border-[#DC2626]/60"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {[
                { val: '', label: 'All' },
                { val: 'photos', label: 'Photos' },
                { val: 'heic', label: 'HEIC' },
                { val: 'pdfs', label: 'PDF' },
                { val: 'videos', label: 'Videos' },
              ].map((f) => (
                <button
                  key={f.val}
                  type="button"
                  onClick={() => setTypeFilter(f.val)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                    typeFilter === f.val
                      ? 'bg-[#DC2626] text-white border-[#DC2626]'
                      : 'bg-[#0e0e0e] text-[#A3A3A3] border-white/10 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-[#0e0e0e] border border-white/10 text-xs text-white focus:outline-none"
              >
                <option value="all">All Status</option>
                <option value="New">New</option>
                <option value="In Review">In Review</option>
                <option value="Approved">Approved</option>
                <option value="Completed">Completed</option>
              </select>

              <div className="inline-flex rounded-xl border border-white/10 overflow-hidden bg-[#0e0e0e]">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`p-2 cursor-pointer ${
                    viewMode === 'grid' ? 'bg-white/15 text-white' : 'text-[#737373]'
                  }`}
                  title="Gallery View"
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`p-2 cursor-pointer ${
                    viewMode === 'list' ? 'bg-white/15 text-white' : 'text-[#737373]'
                  }`}
                  title="List View"
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Content */}
          {loading ? (
            <div className="py-16 text-center text-xs text-[#737373] flex flex-col items-center gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-[#DC2626]" />
              Loading uploaded products...
            </div>
          ) : submissions.length === 0 ? (
            <div className="py-16 px-6 rounded-3xl border border-dashed border-white/15 bg-[#0a0a0a] text-center space-y-3">
              <Package className="w-10 h-10 text-[#555] mx-auto" />
              <h3 className="text-base font-bold text-white">No product uploads yet</h3>
              <p className="text-xs text-[#888] max-w-md mx-auto">
                Share <strong className="text-white">{portalUrl}</strong> with your client along
                with a User ID &amp; Password from the Client Logins tab.
              </p>
            </div>
          ) : viewMode === 'list' ? (
            <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#0e0e0e]">
              <table className="w-full min-w-[680px] text-left">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-wider text-[#737373]">
                    <th className="p-3.5">Photos</th>
                    <th className="p-3.5">Product Name</th>
                    <th className="p-3.5">Client &amp; Number</th>
                    <th className="p-3.5">Files</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {submissions.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => openProduct(item)}
                      className="border-b border-white/[0.06] last:border-0 hover:bg-white/[0.03] cursor-pointer"
                    >
                      <td className="p-3.5">
                        <div className="flex gap-1.5">
                          {item.files.slice(0, 3).map((f) => (
                            <div
                              key={f.id}
                              className="w-11 h-11 rounded-lg overflow-hidden bg-[#161616] border border-white/10 flex items-center justify-center flex-shrink-0"
                            >
                              {renderThumb(f)}
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="text-sm font-bold text-white">{item.productName}</div>
                        {(item.productNumber || item.category) && (
                          <div className="text-[11px] text-[#888]">
                            {[item.category, item.productNumber ? `#${item.productNumber}` : ''].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="p-3.5">
                        <div className="text-xs font-semibold text-white">
                          {item.clientName || item.submittedByUsername || '—'}
                        </div>
                        {item.clientPhone && (
                          <div className="text-[11px] text-[#888]">{item.clientPhone}</div>
                        )}
                      </td>
                      <td className="p-3.5 text-xs text-[#A3A3A3]">{item.files.length} total</td>
                      <td className="p-3.5">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${statusPillClass(
                            item.status
                          )}`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="p-3.5 text-xs text-[#737373]">{fmtDate(item.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {submissions.map((item) => {
                const cover =
                  item.files.find((f) => f.kind === 'image') ||
                  item.files.find((f) => f.kind === 'video') ||
                  item.files[0];
                const extras = item.files.filter((f) => f !== cover).slice(0, 4);
                return (
                  <article
                    key={item.id}
                    onClick={() => openProduct(item)}
                    className="group rounded-2xl overflow-hidden bg-[#0e0e0e] border border-white/10 hover:border-[#DC2626]/60 transition-all cursor-pointer flex flex-col"
                  >
                    <div className="relative aspect-[4/3] bg-[#080808] flex items-center justify-center overflow-hidden">
                      {renderThumb(cover, item.productName)}
                      <span
                        className={`absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border backdrop-blur-sm ${statusPillClass(
                          item.status
                        )}`}
                      >
                        {item.status}
                      </span>
                      <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/80 text-[10px] font-bold text-white">
                        {item.files.length} file{item.files.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    {extras.length > 0 && (
                      <div className="grid grid-cols-4 gap-1 p-1 bg-[#0a0a0a]">
                        {extras.map((f) => (
                          <div
                            key={f.id}
                            className="aspect-square rounded-md overflow-hidden bg-[#161616] flex items-center justify-center"
                          >
                            {renderThumb(f)}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="p-4 space-y-1.5">
                      <h3 className="text-base font-extrabold text-white group-hover:text-[#DC2626] transition-colors truncate">
                        {item.productName}
                      </h3>
                      {(item.category || item.productNumber) && (
                        <div className="text-[11px] text-[#A3A3A3] flex items-center gap-2 flex-wrap">
                          {item.category && (
                            <span className="px-2 py-0.5 rounded-md bg-white/5 border border-white/10">
                              {item.category}
                            </span>
                          )}
                          {item.productNumber && (
                            <span className="font-mono text-[#D4D4D4]">#{item.productNumber}</span>
                          )}
                        </div>
                      )}
                      {(item.clientName || item.clientPhone || item.submittedByUsername) && (
                        <div className="text-[11px] text-[#888] flex items-center gap-3 flex-wrap pt-0.5">
                          <span className="inline-flex items-center gap-1">
                            <User className="w-3 h-3 text-[#666]" />
                            {item.clientName || item.submittedByUsername}
                          </span>
                          {item.clientPhone && (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="w-3 h-3 text-[#666]" />
                              {item.clientPhone}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================== SUB-TAB 2: DESIGNER PAGE SETTINGS ================== */}
      {subTab === 'design' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveConfig}
            className="lg:col-span-7 p-6 rounded-3xl bg-[#0e0e0e] border border-white/10 space-y-4"
          >
            <div>
              <h2 className="text-lg font-black text-white">Edit Designer Upload Page</h2>
              <p className="text-xs text-[#888]">
                Only Admin can edit this page. Changes apply live at{' '}
                <span className="text-white">/product-upload</span>.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#D4D4D4]">Brand / Studio Name</label>
                <input
                  type="text"
                  required
                  value={config.brandName}
                  onChange={(e) => setConfig({ ...config, brandName: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#D4D4D4]">Monogram (1–4 chars)</label>
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={config.brandMonogram}
                  onChange={(e) => setConfig({ ...config, brandMonogram: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#D4D4D4]">
                Default Logo on Top <span className="text-[#737373] font-normal">(Optional)</span>
              </label>
              <div className="flex items-center gap-3 flex-wrap">
                {config.brandLogoUrl && (
                  <div className="h-11 px-3 rounded-xl bg-white/95 border border-white/20 flex items-center gap-2">
                    <img
                      src={config.brandLogoUrl}
                      alt="Brand Logo"
                      className="h-7 w-auto max-w-[140px] object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setConfig({ ...config, brandLogoUrl: '' })}
                      className="text-black/60 hover:text-red-600 cursor-pointer"
                      title="Remove logo"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                <label className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-2 cursor-pointer">
                  {uploadingBrandLogo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5 text-[#DC2626]" />}
                  {uploadingBrandLogo ? 'Uploading...' : config.brandLogoUrl ? 'Change Logo' : 'Upload Logo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingBrandLogo}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) uploadLogoImage(f, setUploadingBrandLogo, (url) => setConfig((prev) => ({ ...prev, brandLogoUrl: url })));
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#D4D4D4]">Main Page Heading</label>
              <input
                type="text"
                required
                value={config.pageTitle}
                onChange={(e) => setConfig({ ...config, pageTitle: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#D4D4D4]">Subtitle / Description</label>
              <textarea
                rows={2}
                value={config.pageSubtitle}
                onChange={(e) => setConfig({ ...config, pageSubtitle: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#D4D4D4]">Notice Banner Text</label>
              <input
                type="text"
                value={config.welcomeNote}
                onChange={(e) => setConfig({ ...config, welcomeNote: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#D4D4D4]">Footer Text</label>
              <input
                type="text"
                value={config.footerText}
                onChange={(e) => setConfig({ ...config, footerText: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#D4D4D4] block">Accent Color</label>
              <div className="flex items-center gap-2.5 flex-wrap">
                {SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setConfig({ ...config, accentColor: c })}
                    className={`w-7 h-7 rounded-full border-2 cursor-pointer ${
                      config.accentColor.toUpperCase() === c ? 'border-white scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <input
                  type="color"
                  value={config.accentColor}
                  onChange={(e) => setConfig({ ...config, accentColor: e.target.value })}
                  className="w-9 h-8 rounded bg-transparent border border-white/20 cursor-pointer"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/10 text-xs text-white cursor-pointer">
                <span>Show Category Field</span>
                <input
                  type="checkbox"
                  checked={config.showCategoryField}
                  onChange={(e) => setConfig({ ...config, showCategoryField: e.target.checked })}
                  className="w-4 h-4 accent-[#DC2626]"
                />
              </label>
              <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/10 text-xs text-white cursor-pointer">
                <span>Allow Multiple Files</span>
                <input
                  type="checkbox"
                  checked={config.allowMultipleFiles}
                  onChange={(e) => setConfig({ ...config, allowMultipleFiles: e.target.checked })}
                  className="w-4 h-4 accent-[#DC2626]"
                />
              </label>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <a
                href="/product-upload"
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-white"
              >
                Preview Live Page
              </a>
              <button
                type="submit"
                disabled={savingConfig}
                className="px-5 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
              >
                {savingConfig ? 'Saving...' : 'Save Page Design'}
              </button>
            </div>
          </form>

          {/* Mini Preview */}
          <div className="lg:col-span-5 rounded-3xl overflow-hidden bg-[#050505] border border-white/15 shadow-2xl">
            <div className="px-4 py-3 bg-[#0a0a0a] border-b border-white/10 flex items-center gap-2.5">
              {config.brandLogoUrl ? (
                <div className="h-7 px-2 rounded-lg bg-white/95 flex items-center">
                  <img
                    src={config.brandLogoUrl}
                    alt="Logo"
                    className="h-5 w-auto max-w-[90px] object-contain"
                  />
                </div>
              ) : (
                <div
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-black text-black"
                  style={{ backgroundColor: config.accentColor }}
                >
                  {(config.brandMonogram || 'S').slice(0, 4)}
                </div>
              )}
              <span className="text-xs font-bold text-white">{config.brandName}</span>
            </div>
            <div className="p-5 space-y-3">
              <div
                className="text-[10px] font-bold uppercase tracking-widest"
                style={{ color: config.accentColor }}
              >
                Product Submission
              </div>
              <div className="text-xl font-black text-white leading-tight">{config.pageTitle}</div>
              <div className="text-xs text-[#A3A3A3]">{config.pageSubtitle}</div>
              {config.welcomeNote && (
                <div
                  className="p-2.5 rounded-xl border text-[11px] text-[#E5E5E5]"
                  style={{
                    backgroundColor: `${config.accentColor}15`,
                    borderColor: `${config.accentColor}44`,
                  }}
                >
                  {config.welcomeNote}
                </div>
              )}
              <div className="p-3.5 rounded-2xl bg-[#0f0f0f] border border-white/10 space-y-2">
                <div className="px-2.5 py-2 rounded-lg bg-[#050505] border border-white/10 text-[10px] text-[#737373]">
                  Product Name *
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {config.showCategoryField && (
                    <div className="px-2.5 py-2 rounded-lg bg-[#050505] border border-white/10 text-[10px] text-[#737373]">
                      Category (Optional)
                    </div>
                  )}
                  <div
                    className={`px-2.5 py-2 rounded-lg bg-[#050505] border border-white/10 text-[10px] text-[#737373] ${
                      config.showCategoryField ? '' : 'col-span-2'
                    }`}
                  >
                    Product Number (Optional)
                  </div>
                </div>
                <div className="px-2.5 py-2 rounded-lg bg-[#050505] border border-white/10 text-[10px] text-[#737373]">
                  Details &amp; Notes (Optional)
                </div>
                <div className="p-4 rounded-xl border border-dashed border-white/20 text-center text-[10px] text-[#888]">
                  Photos or Videos * (JPG · PNG · HEIC · PDF · Videos)
                </div>
                <div className="flex justify-end">
                  <span
                    className="px-3.5 py-1.5 rounded-lg text-[10px] font-extrabold text-black"
                    style={{ backgroundColor: config.accentColor }}
                  >
                    Upload Product
                  </span>
                </div>
              </div>
              <div className="text-center text-[10px] text-[#666]">{config.footerText}</div>
            </div>
          </div>
        </div>
      )}

      {/* ================== SUB-TAB 3: CLIENT LOGINS ================== */}
      {subTab === 'logins' && (
        <div className="space-y-4">
          {usersError && (
            <div className="p-4 rounded-2xl bg-red-950/50 border border-red-500/40 text-red-200 text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 flex-shrink-0" />
                <span>{usersError}</span>
              </div>
              <button
                type="button"
                onClick={loadUsers}
                className="px-3 py-1.5 rounded-lg bg-red-900/50 hover:bg-red-900/80 text-white font-bold cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 overflow-x-auto rounded-2xl border border-white/10 bg-[#0e0e0e]">
              <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
                <div className="text-xs font-bold text-white">
                  Client Upload Accounts ({users.length})
                </div>
                <button
                  type="button"
                  onClick={loadUsers}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-[#D4D4D4] cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingUsers ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
              <table className="w-full min-w-[460px] text-left">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-wider text-[#737373]">
                    <th className="p-3.5">User ID</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loadingUsers && users.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="p-8 text-center text-xs text-[#737373]">
                        <Loader2 className="w-5 h-5 animate-spin text-[#DC2626] mx-auto mb-2" />
                        Loading client logins...
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => (
                      <tr
                        key={u.id}
                        className="border-b border-white/[0.06] last:border-0"
                      >
                        <td className="p-3.5">
                          <div className="flex items-center gap-3">
                            {u.logoUrl ? (
                              <div className="w-10 h-10 rounded-lg bg-white/95 border border-white/20 p-1 flex items-center justify-center flex-shrink-0">
                                <img
                                  src={u.logoUrl}
                                  alt={u.displayName || u.username}
                                  className="w-full h-full object-contain"
                                />
                              </div>
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-xs font-black text-[#DC2626] flex-shrink-0 uppercase">
                                {(u.displayName || u.username || 'C').slice(0, 1)}
                              </div>
                            )}
                            <div>
                              <div className="text-sm font-bold text-white">{u.username}</div>
                              <div className="text-[11px] text-[#888]">{u.displayName || 'Client Account'}</div>
                            </div>
                          </div>
                        </td>
                        <td className="p-3.5">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                              u.active
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                                : 'bg-white/10 text-[#999] border-white/15'
                            }`}
                          >
                            {u.active ? 'Active' : 'Disabled'}
                          </span>
                        </td>
                        <td className="p-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                copyShareInfo(
                                  `Product Upload Link: ${portalUrl}\nUser ID: ${u.username}`,
                                  u.id
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-white cursor-pointer"
                              title="Copy upload link & User ID"
                            >
                              {copiedId === u.id ? 'Copied' : 'Copy Link'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingUser(u);
                                setEuDisplay(u.displayName || '');
                                setEuUsername(u.username);
                                setEuLogo(u.logoUrl || '');
                                setEuPassword('');
                                setEuActive(u.active !== false);
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[#DC2626]/15 hover:bg-[#DC2626] border border-[#DC2626]/40 text-[11px] font-bold text-[#DC2626] hover:text-white transition-colors cursor-pointer"
                            >
                              Change ID &amp; Password
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(u)}
                              className="p-1.5 rounded-lg bg-red-950/40 hover:bg-red-900/60 text-red-300 cursor-pointer"
                              title="Delete account"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                  {!loadingUsers && users.length === 0 && (
                    <tr>
                      <td colSpan={3} className="p-8 text-center text-xs text-[#737373]">
                        No client logins found yet. Create one on the right.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <form
              onSubmit={handleCreateUser}
              className="lg:col-span-5 p-6 rounded-3xl bg-[#0e0e0e] border border-white/10 space-y-4"
            >
              <div>
                <h3 className="text-base font-black text-white">Create Client Login</h3>
                <p className="text-xs text-[#888]">
                  Give clients their own User ID &amp; Password to upload products at /product-upload.
                </p>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#D4D4D4]">Client / Label Name</label>
                <input
                  type="text"
                  value={newUserDisplay}
                  onChange={(e) => setNewUserDisplay(e.target.value)}
                  placeholder="e.g., Baithulrasa Client"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#D4D4D4]">User ID *</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={newUserId}
                  onChange={(e) => setNewUserId(e.target.value)}
                  placeholder="e.g., client2"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#D4D4D4]">Password *</label>
                  <button
                    type="button"
                    onClick={() => setNewUserPw(generatePassword())}
                    className="text-[11px] font-bold text-[#DC2626] hover:underline cursor-pointer"
                  >
                    Generate Password
                  </button>
                </div>
                <input
                  type="text"
                  required
                  minLength={6}
                  value={newUserPw}
                  onChange={(e) => setNewUserPw(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#D4D4D4]">
                  Client Logo <span className="text-[#737373] font-normal">(Shown on top of upload page)</span>
                </label>
                <div className="flex items-center gap-3 flex-wrap">
                  {newUserLogo && (
                    <div className="h-10 px-2.5 rounded-xl bg-white/95 border border-white/20 flex items-center gap-2">
                      <img src={newUserLogo} alt="Client Logo" className="h-6 w-auto max-w-[100px] object-contain" />
                      <button
                        type="button"
                        onClick={() => setNewUserLogo('')}
                        className="text-black/60 hover:text-red-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                  <label className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer">
                    {uploadingNewLogo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5 text-[#DC2626]" />}
                    {uploadingNewLogo ? 'Uploading...' : newUserLogo ? 'Change Logo' : 'Upload Logo'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={uploadingNewLogo}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) uploadLogoImage(f, setUploadingNewLogo, (url) => setNewUserLogo(url));
                      }}
                    />
                  </label>
                </div>
              </div>
              <button
                type="submit"
                disabled={creatingUser || uploadingNewLogo}
                className="w-full py-3 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
              >
                {creatingUser ? 'Creating...' : 'Create Client User ID & Password'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ================== PRODUCT DETAIL & EDITOR MODAL ================== */}
      {active && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActive(null)}
        >
          <div
            className="w-full max-w-5xl max-h-[92vh] bg-[#0e0e0e] border border-white/15 rounded-3xl overflow-hidden flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h2 className="text-lg font-black text-white truncate">{active.productName}</h2>
                <p className="text-[11px] text-[#888]">
                  Uploaded {fmtDate(active.createdAt)} · By login: {active.submittedByUsername || 'unknown'}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={handleDeleteProduct}
                  className="px-3 py-1.5 rounded-xl bg-red-950/50 hover:bg-red-900/70 border border-red-500/40 text-red-300 text-xs font-bold cursor-pointer"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setActive(null)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: Media Gallery */}
              <div className="lg:col-span-7 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white">
                    Photos &amp; Files ({active.files.length})
                  </h3>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white cursor-pointer">
                    {addingFiles ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5 text-[#DC2626]" />
                    )}
                    {addingFiles ? 'Uploading...' : 'Add Files'}
                    <input
                      type="file"
                      multiple
                      accept={PRODUCT_FILE_ACCEPT}
                      className="hidden"
                      onChange={handleAddFiles}
                      disabled={addingFiles}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {active.files.map((f) => (
                    <div
                      key={f.id}
                      className="rounded-xl overflow-hidden bg-[#141414] border border-white/10 flex flex-col"
                    >
                      <div
                        onClick={() => setLightboxFile(f)}
                        className="aspect-[4/3] bg-[#080808] flex items-center justify-center overflow-hidden cursor-pointer relative"
                      >
                        {renderThumb(f)}
                        <span className="absolute left-1.5 bottom-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[9px] font-bold uppercase text-white">
                          {(f.ext || f.kind).replace('.', '')}
                        </span>
                      </div>
                      <div className="p-2.5 space-y-2">
                        <div className="text-[11px] font-semibold text-white truncate" title={f.name}>
                          {f.name}
                        </div>
                        <div className="text-[10px] text-[#737373]">{formatFileSize(f.size)}</div>
                        <div className="flex gap-1.5">
                          <a
                            href={f.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={f.name}
                            className="flex-1 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[10px] font-bold text-white flex items-center justify-center gap-1"
                          >
                            <Download className="w-3 h-3" />
                            Open
                          </a>
                          <button
                            type="button"
                            onClick={() => handleDeleteFile(f.id)}
                            className="px-2 py-1 rounded-lg bg-red-950/40 hover:bg-red-900/60 text-red-300 text-[10px] font-bold cursor-pointer"
                          >
                            Del
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right: Admin Edit Form */}
              <form onSubmit={handleSaveProduct} className="lg:col-span-5 space-y-3.5">
                <h3 className="text-sm font-bold text-white">Edit Details (Admin Only)</h3>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#D4D4D4]">Product Name *</label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#D4D4D4]">Category</label>
                    <input
                      type="text"
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#D4D4D4]">Product Number</label>
                    <input
                      type="text"
                      value={editProductNumber}
                      onChange={(e) => setEditProductNumber(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
                    />
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-[#DC2626]">
                    Client Details (Admin Only)
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-[#A3A3A3]">Client Name</label>
                      <input
                        type="text"
                        value={editClient}
                        onChange={(e) => setEditClient(e.target.value)}
                        placeholder="Optional"
                        className="w-full px-3 py-2 rounded-xl bg-[#050505] border border-white/15 text-xs text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-[#A3A3A3]">Phone Number</label>
                      <input
                        type="tel"
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        placeholder="Optional"
                        className="w-full px-3 py-2 rounded-xl bg-[#050505] border border-white/15 text-xs text-white"
                      />
                    </div>
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#D4D4D4]">Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as ProductSubmissionStatus)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
                  >
                    <option value="New">New</option>
                    <option value="In Review">In Review</option>
                    <option value="Approved">Approved</option>
                    <option value="Completed">Completed</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#D4D4D4]">Details &amp; Notes</label>
                  <textarea
                    rows={4}
                    value={editDetails}
                    onChange={(e) => setEditDetails(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="w-full py-3 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
                >
                  {savingProduct ? 'Saving...' : 'Save Changes'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ================== EDIT USER MODAL ================== */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingUser(null)}
        >
          <form
            onSubmit={handleUpdateUser}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md p-6 rounded-3xl bg-[#0e0e0e] border border-white/15 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-white">Edit Client Login</h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1.5 rounded-lg bg-white/5 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#D4D4D4]">Label / Display Name</label>
              <input
                type="text"
                value={euDisplay}
                onChange={(e) => setEuDisplay(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#D4D4D4]">User ID</label>
              <input
                type="text"
                required
                minLength={3}
                value={euUsername}
                onChange={(e) => setEuUsername(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#D4D4D4]">
                  New Password <span className="text-[#737373] font-normal">(blank keeps current)</span>
                </label>
                <button
                  type="button"
                  onClick={() => setEuPassword(generatePassword())}
                  className="text-[11px] font-bold text-[#DC2626] hover:underline cursor-pointer"
                >
                  Generate
                </button>
              </div>
              <input
                type="text"
                minLength={6}
                value={euPassword}
                onChange={(e) => setEuPassword(e.target.value)}
                placeholder="Enter new password (min 6 chars)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#050505] border border-white/15 text-sm text-white"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#D4D4D4]">
                Client Logo <span className="text-[#737373] font-normal">(Shown on top of upload page)</span>
              </label>
              <div className="flex items-center gap-3 flex-wrap">
                {euLogo && (
                  <div className="h-11 px-3 rounded-xl bg-white/95 border border-white/20 flex items-center gap-2">
                    <img src={euLogo} alt="Client Logo" className="h-7 w-auto max-w-[120px] object-contain" />
                    <button
                      type="button"
                      onClick={() => setEuLogo('')}
                      className="text-black/60 hover:text-red-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                <label className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer">
                  {uploadingEuLogo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5 text-[#DC2626]" />}
                  {uploadingEuLogo ? 'Uploading...' : euLogo ? 'Change Logo' : 'Upload Logo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingEuLogo}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) uploadLogoImage(f, setUploadingEuLogo, (url) => setEuLogo(url));
                    }}
                  />
                </label>
              </div>
            </div>
            <label className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/10 text-xs text-white cursor-pointer">
              <span>Account Active</span>
              <input
                type="checkbox"
                checked={euActive}
                onChange={(e) => setEuActive(e.target.checked)}
                className="w-4 h-4 accent-[#DC2626]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 rounded-xl bg-white/5 text-xs font-bold text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingUser}
                className="px-5 py-2 rounded-xl bg-[#DC2626] text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
              >
                {savingUser ? 'Saving...' : 'Save ID & Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================== LIGHTBOX ================== */}
      {lightboxFile && (
        <div
          className="fixed inset-0 z-[60] bg-black/95 flex flex-col items-center justify-center p-5 gap-4"
          onClick={() => setLightboxFile(null)}
        >
          <div onClick={(e) => e.stopPropagation()} className="max-w-[92vw] max-h-[80vh] flex items-center justify-center">
            {lightboxFile.kind === 'image' ? (
              <img
                src={lightboxFile.url}
                alt={lightboxFile.name}
                className="max-w-[90vw] max-h-[78vh] rounded-xl object-contain"
              />
            ) : lightboxFile.kind === 'video' ? (
              <video
                src={lightboxFile.url}
                controls
                autoPlay
                playsInline
                className="max-w-[90vw] max-h-[78vh] rounded-xl bg-black"
              />
            ) : lightboxFile.kind === 'pdf' ? (
              <iframe
                src={lightboxFile.url}
                title={lightboxFile.name}
                className="w-[min(90vw,960px)] h-[78vh] rounded-xl bg-white"
              />
            ) : (
              <div className="p-8 rounded-2xl bg-[#141414] border border-white/15 text-center space-y-3 max-w-sm">
                <Film className="w-8 h-8 text-[#DC2626] mx-auto" />
                <div className="text-sm font-bold text-white">{lightboxFile.name}</div>
                <p className="text-xs text-[#A3A3A3]">
                  HEIC files may not display inline in all browsers. Click Download to open it.
                </p>
              </div>
            )}
          </div>
          <div
            className="flex items-center gap-3 text-xs text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="max-w-[260px] truncate">{lightboxFile.name}</span>
            <a
              href={lightboxFile.url}
              target="_blank"
              rel="noopener noreferrer"
              download={lightboxFile.name}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 font-bold"
            >
              Download
            </a>
            <button
              type="button"
              onClick={() => setLightboxFile(null)}
              className="px-4 py-2 rounded-xl bg-[#DC2626] text-white font-extrabold cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
