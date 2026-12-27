import React, { useState, useEffect, Suspense, lazy } from 'react';
import { Routes, Route } from 'react-router-dom';
import PublicWebsite from './components/public/PublicWebsite';
import { initialData as fallbackData } from './lib/initialData';
import { api } from './api';
import { apiFetch } from './lib/apiBase';

// Route-level code splitting: visitors on the homepage never download Admin, Designer, or Upload JS
const AdminRoot = lazy(() => import('./components/admin/AdminRoot'));
const DesignerRoot = lazy(() => import('./components/designer/DesignerRoot'));
const ProductUploadPage = lazy(() => import('./components/product-upload/ProductUploadPage'));

const PUBLIC_CACHE_KEY = 'skt_public_site_cache_v1';

function readCachedPublicData() {
  try {
    const raw = sessionStorage.getItem(PUBLIC_CACHE_KEY);
    if (!raw) return fallbackData;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return { ...fallbackData, ...parsed };
    }
  } catch {}
  return fallbackData;
}

function RouteFallback() {
  return (
    <div className="min-h-screen bg-[#050505] flex items-center justify-center p-6">
      <div className="w-8 h-8 border-2 border-[#DC2626] border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

// ==========================================
// 1. Public Website Page Component
// ==========================================
function PublicWebsitePage() {
  const [data, setData] = useState(() => readCachedPublicData());

  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      try {
        const [projects, services, content, settings, testimonials] = await Promise.all([
          api.getProjects(false).catch(() => null),
          api.getServices(false).catch(() => null),
          api.getContent().catch(() => null),
          api.getSettings().catch(() => null),
          api.getTestimonials(false).catch(() => null),
        ]);

        if (isMounted) {
          setData((prev) => {
            const next = {
              projects: projects && projects.length ? projects : prev.projects,
              services: services && services.length ? services : prev.services,
              content: content || prev.content,
              settings: settings || prev.settings,
              testimonials: testimonials && testimonials.length ? testimonials : prev.testimonials,
              inquiries: prev.inquiries || [],
              tasks: prev.tasks || [],
              designers: prev.designers || [],
            };
            try {
              sessionStorage.setItem(PUBLIC_CACHE_KEY, JSON.stringify({
                projects: next.projects,
                services: next.services,
                content: next.content,
                settings: next.settings,
                testimonials: next.testimonials,
              }));
            } catch {}
            return next;
          });
        }
      } catch (err) {
        console.warn('Using offline cached dataset:', err);
      }
    }
    loadData();
    return () => {
      isMounted = false;
    };
  }, []);

  return <PublicWebsite initialData={data} />;
}

// ==========================================
// 2. Admin Studio Portal Route
// ==========================================
function AdminPage() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [data, setData] = useState(fallbackData);
  const [checkingAuth, setCheckingAuth] = useState(true);

  useEffect(() => {
    let isMounted = true;
    async function checkAdmin() {
      try {
        const savedToken = typeof window !== 'undefined' ? localStorage.getItem('skt_admin_token') : null;
        const authHeaders = savedToken ? { Authorization: `Bearer ${savedToken}` } : {};
        const authRes = await apiFetch('/api/auth/me', { credentials: 'include', headers: authHeaders });
        const authJson = await authRes.json().catch(() => ({}));
        if (isMounted && authJson.authenticated) {
          setIsAuthenticated(true);
        }

        // Fetch current studio dataset
        const [projects, services, content, settings, testimonials, inquiries, tasks, designers, invoices, clients, reports] =
          await Promise.all([
            apiFetch('/api/projects?all=true', { credentials: 'include', headers: authHeaders }).then((r) => r.json()).catch(() => null),
            apiFetch('/api/services?all=true', { credentials: 'include', headers: authHeaders }).then((r) => r.json()).catch(() => null),
            apiFetch('/api/content', { credentials: 'include', headers: authHeaders }).then((r) => r.json()).catch(() => null),
            apiFetch('/api/settings', { credentials: 'include', headers: authHeaders }).then((r) => r.json()).catch(() => null),
            apiFetch('/api/testimonials?all=true', { credentials: 'include', headers: authHeaders }).then((r) => r.json()).catch(() => null),
            apiFetch('/api/inquiries', { credentials: 'include', headers: authHeaders }).then((r) => r.json()).catch(() => null),
            apiFetch('/api/tasks', { credentials: 'include', headers: authHeaders }).then((r) => r.json()).catch(() => null),
            apiFetch('/api/designers', { credentials: 'include', headers: authHeaders }).then((r) => r.json()).catch(() => null),
            apiFetch('/api/invoices', { credentials: 'include', headers: authHeaders }).then((r) => r.json()).catch(() => null),
            apiFetch('/api/clients', { credentials: 'include', headers: authHeaders }).then((r) => r.json()).catch(() => null),
            apiFetch('/api/reports', { credentials: 'include', headers: authHeaders }).then((r) => r.json()).catch(() => null),
          ]);

        if (isMounted) {
          setData((prev) => ({
            projects: Array.isArray(projects) ? projects : prev.projects,
            services: Array.isArray(services) ? services : prev.services,
            content: content && !content.error && content.hero ? content : prev.content,
            settings: settings && !settings.error && settings.agencyName ? settings : prev.settings,
            testimonials: Array.isArray(testimonials) ? testimonials : prev.testimonials,
            inquiries: Array.isArray(inquiries) ? inquiries : prev.inquiries || [],
            tasks: Array.isArray(tasks) ? tasks : prev.tasks || [],
            designers: Array.isArray(designers) ? designers : prev.designers || [],
            invoices: Array.isArray(invoices) ? invoices : prev.invoices || [],
            clients: Array.isArray(clients) ? clients : prev.clients || [],
            reports: Array.isArray(reports) ? reports : prev.reports || [],
          }));
        }
      } catch (err) {
        console.error('Admin bootstrap error:', err);
      } finally {
        if (isMounted) setCheckingAuth(false);
      }
    }

    checkAdmin();
    return () => {
      isMounted = false;
    };
  }, []);

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#050505] flex items-center justify-center p-6">
        <div className="space-y-4 text-center">
          <div className="w-10 h-10 border-2 border-[#DC2626] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-[#A3A3A3] font-mono tracking-wider uppercase">
            Loading SKT Admin Studio...
          </p>
        </div>
      </div>
    );
  }

  return (
    <AdminRoot
      initialAuthenticated={isAuthenticated}
      initialData={data}
    />
  );
}

// ==========================================
// 3. Designer Studio Route
// ==========================================
function DesignerPage() {
  let token = null;
  if (typeof window !== 'undefined' && window.location?.search) {
    try {
      token = new URLSearchParams(window.location.search).get('token');
    } catch {
      token = null;
    }
  }

  return (
    <DesignerRoot
      initialDesigner={null}
      initialTasks={[]}
      initialToken={token}
    />
  );
}

// ==========================================
// 4. Error Boundary & Main App Routing
// ==========================================
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error('App crashed with uncaught error:', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#050505] flex items-center justify-center p-6 text-center text-white">
          <div className="space-y-4 max-w-lg w-full">
            <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-[#DC2626]/15 text-[#DC2626] border border-[#DC2626]/30 inline-block">
              SKT BRANDING RECOVERY
            </span>
            <h1 className="text-2xl font-black">Something went wrong</h1>
            <p className="text-xs text-[#A3A3A3] leading-relaxed">
              We encountered a temporary rendering issue.
            </p>
            {this.state.error && (
              <div className="p-4 bg-red-950/60 border border-red-500/50 rounded-2xl text-left text-xs font-mono text-red-200 overflow-auto max-h-56">
                <p className="font-bold text-red-300 mb-1">
                  {this.state.error.message || String(this.state.error)}
                </p>
                {this.state.error.stack && (
                  <pre className="text-[10px] text-red-400/80 whitespace-pre-wrap leading-tight">
                    {this.state.error.stack}
                  </pre>
                )}
              </div>
            )}
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, error: null });
                }}
                className="inline-block px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white font-bold text-xs uppercase tracking-wider transition-all cursor-pointer border border-white/20"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== 'undefined') window.location.reload();
                }}
                className="inline-block px-6 py-2.5 rounded-full bg-[#DC2626] text-white font-extrabold text-xs tracking-wider uppercase hover:bg-[#EF4444] transition-all cursor-pointer shadow-[0_0_20px_rgba(220, 38, 38,0.3)]"
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<PublicWebsitePage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/designer" element={<DesignerPage />} />
          <Route path="/product-upload" element={<ProductUploadPage />} />
          <Route path="/upload" element={<ProductUploadPage />} />
          <Route
            path="*"
            element={
              <div className="min-h-screen bg-[#050505] flex items-center justify-center p-6 text-center">
                <div className="space-y-4 max-w-md">
                  <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-[#DC2626]/15 text-[#DC2626] border border-[#DC2626]/30 inline-block">
                    404 Not Found
                  </span>
                  <h1 className="text-3xl font-black text-white">Route Not Discovered</h1>
                  <p className="text-xs text-[#A3A3A3] leading-relaxed">
                    The requested URL does not exist or has been migrated.
                  </p>
                  <a
                    href="/"
                    className="inline-block px-5 py-2.5 rounded-full bg-[#DC2626] text-white font-extrabold text-xs tracking-wider uppercase hover:bg-[#EF4444] transition-all"
                  >
                    Return to SKT Branding
                  </a>
                </div>
              </div>
            }
          />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}
