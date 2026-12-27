const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const path = require('path');
const jwt = require('jsonwebtoken');
const ProductSubmission = require('../models/ProductSubmission');
const ProductPortalUser = require('../models/ProductPortalUser');
const ProductPortalConfig = require('../models/ProductPortalConfig');
const { requireAdmin, getAdminPassword, ADMIN_PASSWORD, JWT_SECRET } = require('../middleware/auth');
const {
  isMongoConnected,
  rejectIfNoMongoInServerless,
  sendMongoError,
  getJsonDb,
  saveJsonDb,
} = require('../utils/dbFallback');

const CLIENT_COOKIE_NAME = 'skt_product_client_token';
const VALID_STATUSES = ['New', 'In Review', 'Approved', 'Completed'];
const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.sh', '.msi', '.vbs', '.js', '.ts', '.html', '.htm', '.php', '.phtml',
]);

const DEFAULT_CONFIG = {
  key: 'default',
  brandName: 'SKT Branding',
  brandMonogram: 'S',
  brandLogoUrl: '',
  pageTitle: 'Upload Your Product Details',
  pageSubtitle: 'Upload product photos, HEIC images, PDF brochures, and videos along with your contact details.',
  welcomeNote: 'Accepted formats: JPG, JPEG, PNG, WEBP, GIF, HEIC, HEIF, PDF, and Videos (MP4, MOV, WEBM, MKV, AVI).',
  footerText: 'All uploaded files are private and reviewed exclusively by the SKT Branding admin team.',
  accentColor: '#FF4D00',
  showCategoryField: true,
  allowMultipleFiles: true,
};

// ---------------------------------------------------------------------------
// Security & Validation Helpers
// ---------------------------------------------------------------------------

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string' || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

function sanitizeText(value, maxLen = 2000) {
  if (value === undefined || value === null) return '';
  return String(value).replace(/\r\n/g, '\n').trim().slice(0, maxLen);
}

function sanitizeColor(value) {
  const s = String(value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  return DEFAULT_CONFIG.accentColor;
}

function detectFileKind(name = '', mime = '') {
  const ext = path.extname(String(name || '')).toLowerCase();
  if (ext === '.heic' || ext === '.heif' || /heic|heif/i.test(mime)) return 'heic';
  if (ext === '.pdf' || /pdf/i.test(mime)) return 'pdf';
  if (['.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi', '.3gp', '.wmv'].includes(ext) || /^video\//i.test(mime)) return 'video';
  if (['.jpg', '.jpeg', '.jfif', '.png', '.webp', '.gif', '.bmp', '.avif', '.tif', '.tiff', '.svg'].includes(ext) || /^image\//i.test(mime)) return 'image';
  return 'other';
}

function isSafeUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const u = url.trim();
  return (
    u.startsWith('https://') ||
    u.startsWith('http://') ||
    u.startsWith('/uploads/') ||
    /^data:(image|video|application\/pdf|application\/octet-stream)[a-zA-Z0-9.+/-]*;base64,/i.test(u)
  );
}

function normalizeFiles(rawFiles) {
  if (!Array.isArray(rawFiles)) return [];
  const clean = [];
  for (const f of rawFiles.slice(0, 30)) {
    if (!f || !isSafeUrl(f.url)) continue;
    const name = sanitizeText(f.name || 'file', 180) || 'file';
    const ext = path.extname(name).toLowerCase();
    if (BLOCKED_EXTENSIONS.has(ext)) {
      throw Object.assign(new Error(`File type "${ext}" is blocked for security reasons.`), { status: 400 });
    }
    const mime = sanitizeText(f.mime || f.type || 'application/octet-stream', 100);
    const kind = ['image', 'heic', 'pdf', 'video', 'other'].includes(f.kind)
      ? f.kind
      : detectFileKind(name, mime);
    clean.push({
      id: sanitizeText(f.id, 60) || `f_${crypto.randomBytes(6).toString('hex')}`,
      name,
      url: f.url.trim(),
      kind,
      mime,
      ext: ext || sanitizeText(f.ext, 12),
      size: Math.max(0, Number(f.size) || 0),
      storage: sanitizeText(f.storage || 'cloudinary', 32),
      publicId: sanitizeText(f.publicId || f.public_id || '', 200),
      uploadedAt: f.uploadedAt || new Date().toISOString(),
    });
  }
  return clean;
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    logoUrl: user.logoUrl || '',
    active: user.active !== false,
    notes: user.notes || '',
    lastLoginAt: user.lastLoginAt || null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function resolveClientLogo(user) {
  if (user && user.logoUrl && isSafeUrl(user.logoUrl)) return user.logoUrl;
  // Optional auto-match against existing SKT Clients directory logo
  const targets = [user?.displayName, user?.username]
    .map((s) => String(s || '').trim().toLowerCase())
    .filter(Boolean);
  if (targets.length === 0) return '';
  try {
    if (isMongoConnected()) {
      const Client = require('../models/Client');
      const clients = await Client.find({ logo: { $exists: true, $ne: '' } }).select('name logo');
      const match = clients.find((c) => c.logo && targets.includes(String(c.name || '').trim().toLowerCase()));
      if (match && isSafeUrl(match.logo)) return match.logo;
    } else {
      const db = getJsonDb();
      const match = (db.clients || []).find(
        (c) => c.logo && targets.includes(String(c.name || '').trim().toLowerCase())
      );
      if (match && isSafeUrl(match.logo)) return match.logo;
    }
  } catch {}
  return '';
}

async function getPortalMeta() {
  let docs = [];
  if (isMongoConnected()) {
    docs = await ProductSubmission.find({}, 'category productNumber productName').sort({ createdAt: -1 }).lean();
  } else {
    const db = getJsonDb();
    docs = db.productSubmissions || [];
  }

  const catSeen = new Set();
  const categories = [];
  const numSeen = new Set();
  const productNumbers = [];

  for (const d of docs) {
    const cat = String(d.category || '').trim();
    if (cat && !catSeen.has(cat.toLowerCase())) {
      catSeen.add(cat.toLowerCase());
      categories.push(cat);
    }
    const num = String(d.productNumber || '').trim();
    if (num && !numSeen.has(num.toLowerCase())) {
      numSeen.add(num.toLowerCase());
      productNumbers.push({
        number: num,
        productName: String(d.productName || '').trim(),
      });
    }
  }

  return { categories, productNumbers };
}

async function findDuplicateProductNumber(productNumber, excludeId = null) {
  const num = String(productNumber || '').trim();
  if (!num) return null;
  if (isMongoConnected()) {
    const query = {
      productNumber: { $regex: `^${escapeRegex(num)}$`, $options: 'i' },
    };
    if (excludeId) query.id = { $ne: excludeId };
    return ProductSubmission.findOne(query, 'id productName productNumber').lean();
  }
  const db = getJsonDb();
  const lower = num.toLowerCase();
  return (
    (db.productSubmissions || []).find(
      (p) =>
        p.id !== excludeId &&
        String(p.productNumber || '').trim().toLowerCase() === lower
    ) || null
  );
}

function serializeSubmission(doc) {
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const files = Array.isArray(obj.files) ? obj.files : [];
  return {
    id: obj.id,
    productName: obj.productName,
    productNumber: obj.productNumber || '',
    clientName: obj.clientName || '',
    clientPhone: obj.clientPhone || '',
    category: obj.category || '',
    details: obj.details || '',
    status: obj.status || 'New',
    files,
    submittedByUserId: obj.submittedByUserId || '',
    submittedByUsername: obj.submittedByUsername || '',
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
    counts: {
      total: files.length,
      images: files.filter((f) => f.kind === 'image' || f.kind === 'heic').length,
      heic: files.filter((f) => f.kind === 'heic').length,
      pdfs: files.filter((f) => f.kind === 'pdf').length,
      videos: files.filter((f) => f.kind === 'video').length,
    },
  };
}

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return req.cookies?.[CLIENT_COOKIE_NAME] || null;
}

async function getOrInitConfig() {
  if (isMongoConnected()) {
    let cfg = await ProductPortalConfig.findOne({ key: 'default' });
    if (!cfg) {
      cfg = await ProductPortalConfig.create(DEFAULT_CONFIG);
    }
    const obj = cfg.toObject();
    return {
      brandName: obj.brandName || DEFAULT_CONFIG.brandName,
      brandMonogram: obj.brandMonogram || DEFAULT_CONFIG.brandMonogram,
      brandLogoUrl: obj.brandLogoUrl || '',
      pageTitle: obj.pageTitle || DEFAULT_CONFIG.pageTitle,
      pageSubtitle: obj.pageSubtitle || '',
      welcomeNote: obj.welcomeNote || '',
      footerText: obj.footerText || '',
      accentColor: obj.accentColor || DEFAULT_CONFIG.accentColor,
      showCategoryField: obj.showCategoryField !== false,
      allowMultipleFiles: obj.allowMultipleFiles !== false,
    };
  }
  const db = getJsonDb();
  if (!db.productPortalConfig) {
    db.productPortalConfig = { ...DEFAULT_CONFIG };
    saveJsonDb(db);
  }
  return { ...DEFAULT_CONFIG, ...db.productPortalConfig };
}

async function ensureDefaultClientUser() {
  if (isMongoConnected()) {
    const count = await ProductPortalUser.countDocuments();
    if (count === 0) {
      await ProductPortalUser.create({
        id: 'pu_default_client',
        username: 'client',
        displayName: 'Default Client Login',
        passwordHash: hashPassword('Client@2026'),
        active: true,
        notes: 'Initial client upload login — update password in Admin.',
      });
    }
    return;
  }
  const db = getJsonDb();
  if (!Array.isArray(db.productPortalUsers) || db.productPortalUsers.length === 0) {
    const now = new Date().toISOString();
    db.productPortalUsers = [
      {
        id: 'pu_default_client',
        username: 'client',
        displayName: 'Default Client Login',
        passwordHash: hashPassword('Client@2026'),
        active: true,
        notes: 'Initial client upload login — update password in Admin.',
        createdAt: now,
        updatedAt: now,
      },
    ];
    saveJsonDb(db);
  }
}

async function findPortalUserByUsername(username) {
  const lower = String(username || '').trim().toLowerCase();
  if (!lower) return null;
  if (isMongoConnected()) {
    return ProductPortalUser.findOne({ username: lower });
  }
  const db = getJsonDb();
  return (db.productPortalUsers || []).find((u) => (u.username || '').toLowerCase() === lower) || null;
}

async function findPortalUserById(id) {
  if (!id) return null;
  if (isMongoConnected()) {
    return ProductPortalUser.findOne({ id });
  }
  const db = getJsonDb();
  return (db.productPortalUsers || []).find((u) => u.id === id) || null;
}

async function resolveSession(req) {
  const token = extractToken(req);
  const adminCookie = req.cookies?.admin_token || req.cookies?.admin_session;
  const candidateTokens = [token, adminCookie].filter(Boolean);

  // 1. Check product_client JWT first
  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      if (decoded && decoded.role === 'product_client' && decoded.sub) {
        await ensureDefaultClientUser();
        const user = await findPortalUserById(decoded.sub);
        if (user && user.active !== false) {
          const logoUrl = await resolveClientLogo(user);
          return {
            role: 'client',
            userId: user.id,
            username: user.username,
            displayName: user.displayName || user.username,
            logoUrl,
          };
        }
      }
    } catch {
      // Not a product_client token — try admin check
    }
  }

  // 2. Check Admin auth (cookie or bearer)
  if (candidateTokens.length > 0) {
    const currentAdminPassword = await getAdminPassword();
    for (const t of candidateTokens) {
      if (t === currentAdminPassword || t === ADMIN_PASSWORD || t === 'admin_authenticated_session') {
        return { role: 'admin', userId: 'admin', username: 'admin', displayName: 'SKT Admin' };
      }
      try {
        const decoded = jwt.verify(t, JWT_SECRET);
        if (decoded && decoded.role === 'admin') {
          return { role: 'admin', userId: 'admin', username: 'admin', displayName: 'SKT Admin' };
        }
      } catch {
        // continue
      }
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Public & Auth Routes
// ---------------------------------------------------------------------------

router.get('/config/public', async (req, res) => {
  try {
    const config = await getOrInitConfig();
    return res.json({ config });
  } catch (err) {
    console.error('[ProductPortal config error]:', err);
    return res.json({ config: DEFAULT_CONFIG });
  }
});

router.post('/auth/login', async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;
    await ensureDefaultClientUser();

    const username = sanitizeText(req.body?.username, 80).toLowerCase();
    const password = String(req.body?.password || '');

    if (!username || !password) {
      return res.status(400).json({ error: 'Please enter both User ID and Password.' });
    }

    // Allow Admin to sign into the upload page with username "admin" & admin password
    const currentAdminPassword = await getAdminPassword();
    if (username === 'admin' && (password === currentAdminPassword || password === ADMIN_PASSWORD)) {
      const token = jwt.sign({ role: 'admin', username: 'admin' }, JWT_SECRET, { expiresIn: '7d' });
      res.cookie('admin_token', token, {
        httpOnly: true,
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 1000 * 60 * 60 * 24 * 7,
      });
      return res.json({
        token,
        user: { id: 'admin', username: 'admin', displayName: 'SKT Admin', role: 'admin' },
      });
    }

    const user = await findPortalUserByUsername(username);
    if (!user || user.active === false || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid User ID or Password.' });
    }

    if (isMongoConnected() && typeof user.save === 'function') {
      user.lastLoginAt = new Date();
      await user.save().catch(() => {});
    } else {
      const db = getJsonDb();
      const idx = (db.productPortalUsers || []).findIndex((u) => u.id === user.id);
      if (idx !== -1) {
        db.productPortalUsers[idx].lastLoginAt = new Date().toISOString();
        saveJsonDb(db);
      }
    }

    const token = jwt.sign(
      { sub: user.id, username: user.username, role: 'product_client' },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.cookie(CLIENT_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 24 * 7,
    });

    const logoUrl = await resolveClientLogo(user);
    return res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName || user.username,
        logoUrl,
        role: 'client',
      },
    });
  } catch (err) {
    console.error('[ProductPortal login error]:', err);
    return res.status(500).json({ error: 'Sign in failed. Please try again.' });
  }
});

router.post('/auth/logout', (req, res) => {
  res.clearCookie(CLIENT_COOKIE_NAME, {
    httpOnly: true,
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
  return res.json({ ok: true });
});

router.get('/auth/me', async (req, res) => {
  try {
    const config = await getOrInitConfig();
    const session = await resolveSession(req);
    if (!session) {
      return res.json({ authenticated: false, user: null, config });
    }
    const meta = await getPortalMeta();
    return res.json({
      authenticated: true,
      user: {
        id: session.userId,
        username: session.username,
        displayName: session.displayName,
        logoUrl: session.logoUrl || '',
        role: session.role,
      },
      config,
      meta,
    });
  } catch (err) {
    console.error('[ProductPortal me error]:', err);
    return res.json({ authenticated: false, user: null, config: DEFAULT_CONFIG });
  }
});

// Meta endpoint: saved categories + existing product numbers for duplicate check
router.get('/meta', async (req, res) => {
  try {
    const session = await resolveSession(req);
    if (!session) return res.status(401).json({ error: 'Authentication required.' });
    const meta = await getPortalMeta();
    return res.json(meta);
  } catch (err) {
    console.error('[ProductPortal meta error]:', err);
    return res.status(500).json({ error: 'Failed to load portal metadata.' });
  }
});

// ---------------------------------------------------------------------------
// Client & Admin Submission Routes
// ---------------------------------------------------------------------------

router.post('/submissions', async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;
    const session = await resolveSession(req);
    if (!session) {
      return res.status(401).json({ error: 'Please sign in to upload products.' });
    }

    const productName = sanitizeText(req.body?.productName, 200);
    const productNumber = sanitizeText(req.body?.productNumber, 100);
    const clientName = sanitizeText(req.body?.clientName, 160);
    const clientPhone = sanitizeText(req.body?.clientPhone, 40);
    const category = sanitizeText(req.body?.category, 100);
    const details = sanitizeText(req.body?.details, 4000);

    if (!productName) {
      return res.status(400).json({
        error: 'Product Name is required.',
      });
    }

    let files;
    try {
      files = normalizeFiles(req.body?.files);
    } catch (err) {
      return res.status(err.status || 400).json({ error: err.message });
    }

    if (files.length === 0) {
      return res.status(400).json({
        error: 'Please upload at least one photo or video (JPG, PNG, HEIC, PDF, or Video).',
      });
    }

    if (productNumber) {
      const dup = await findDuplicateProductNumber(productNumber);
      if (dup) {
        return res.status(409).json({
          error: `Product Number "${productNumber}" is already used by "${dup.productName}". Please enter a different number.`,
          duplicate: {
            number: dup.productNumber,
            productName: dup.productName,
          },
        });
      }
    }

    const payload = {
      id: `ps_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      productName,
      productNumber,
      clientName: clientName || (session.role === 'client' ? sanitizeText(session.displayName || '', 160) : ''),
      clientPhone,
      category,
      details,
      status: 'New',
      files,
      submittedByUserId: session.userId,
      submittedByUsername: session.username,
    };

    if (isMongoConnected()) {
      try {
        const created = await ProductSubmission.create(payload);
        return res.status(201).json({ submission: serializeSubmission(created) });
      } catch (err) {
        return sendMongoError(res, err);
      }
    }

    const db = getJsonDb();
    if (!Array.isArray(db.productSubmissions)) db.productSubmissions = [];
    const now = new Date().toISOString();
    const record = { ...payload, createdAt: now, updatedAt: now };
    db.productSubmissions.unshift(record);
    saveJsonDb(db);
    return res.status(201).json({ submission: serializeSubmission(record) });
  } catch (err) {
    console.error('[ProductPortal create submission error]:', err);
    return res.status(500).json({ error: 'Failed to save product submission.' });
  }
});

router.get('/submissions/mine', async (req, res) => {
  try {
    const session = await resolveSession(req);
    if (!session) return res.status(401).json({ error: 'Authentication required.' });

    if (isMongoConnected()) {
      const items = await ProductSubmission.find({ submittedByUserId: session.userId })
        .sort({ createdAt: -1 })
        .limit(20);
      return res.json({ submissions: items.map(serializeSubmission) });
    }

    const db = getJsonDb();
    const items = (db.productSubmissions || [])
      .filter((p) => p.submittedByUserId === session.userId)
      .slice(0, 20)
      .map(serializeSubmission);
    return res.json({ submissions: items });
  } catch (err) {
    console.error('[ProductPortal mine error]:', err);
    return res.status(500).json({ error: 'Failed to load submissions.' });
  }
});

// ---------------------------------------------------------------------------
// Admin-Only Routes (Products, Page Design, Client Logins)
// ---------------------------------------------------------------------------

router.get('/admin/submissions', requireAdmin, async (req, res) => {
  try {
    const q = sanitizeText(req.query.q || '', 120).toLowerCase();
    const status = sanitizeText(req.query.status || 'all', 40);
    const type = sanitizeText(req.query.type || '', 20).toLowerCase();

    let allItems = [];
    if (isMongoConnected()) {
      const docs = await ProductSubmission.find().sort({ createdAt: -1 });
      allItems = docs.map(serializeSubmission);
    } else {
      const db = getJsonDb();
      allItems = (db.productSubmissions || []).map(serializeSubmission);
    }

    const stats = {
      totalProducts: allItems.length,
      totalFiles: allItems.reduce((a, p) => a + p.counts.total, 0),
      totalPhotos: allItems.reduce((a, p) => a + p.counts.images, 0),
      totalHeic: allItems.reduce((a, p) => a + p.counts.heic, 0),
      totalVideos: allItems.reduce((a, p) => a + p.counts.videos, 0),
      totalPdfs: allItems.reduce((a, p) => a + p.counts.pdfs, 0),
      newCount: allItems.filter((p) => p.status === 'New').length,
    };

    let filtered = allItems;
    if (q) {
      filtered = filtered.filter(
        (p) =>
          p.productName.toLowerCase().includes(q) ||
          (p.productNumber || '').toLowerCase().includes(q) ||
          (p.clientName || '').toLowerCase().includes(q) ||
          (p.clientPhone || '').toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q) ||
          (p.details || '').toLowerCase().includes(q) ||
          (p.submittedByUsername || '').toLowerCase().includes(q)
      );
    }
    if (status && status !== 'all') {
      filtered = filtered.filter((p) => p.status === status);
    }
    if (type === 'photos') filtered = filtered.filter((p) => p.counts.images > 0);
    else if (type === 'heic') filtered = filtered.filter((p) => p.counts.heic > 0);
    else if (type === 'pdfs') filtered = filtered.filter((p) => p.counts.pdfs > 0);
    else if (type === 'videos') filtered = filtered.filter((p) => p.counts.videos > 0);

    return res.json({ submissions: filtered, stats });
  } catch (err) {
    console.error('[ProductPortal admin list error]:', err);
    return res.status(500).json({ error: 'Failed to load product uploads.' });
  }
});

router.patch('/admin/submissions/:id', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;
    const { id } = req.params;
    const updates = {};

    if (req.body.productName !== undefined) {
      const val = sanitizeText(req.body.productName, 200);
      if (!val) return res.status(400).json({ error: 'Product Name cannot be empty.' });
      updates.productName = val;
    }
    if (req.body.productNumber !== undefined) {
      const num = sanitizeText(req.body.productNumber, 100);
      if (num) {
        const dup = await findDuplicateProductNumber(num, id);
        if (dup) {
          return res.status(409).json({
            error: `Product Number "${num}" is already used by "${dup.productName}". Please enter a different number.`,
          });
        }
      }
      updates.productNumber = num;
    }
    if (req.body.clientName !== undefined) {
      updates.clientName = sanitizeText(req.body.clientName, 160);
    }
    if (req.body.clientPhone !== undefined) {
      updates.clientPhone = sanitizeText(req.body.clientPhone, 40);
    }
    if (req.body.category !== undefined) updates.category = sanitizeText(req.body.category, 100);
    if (req.body.details !== undefined) updates.details = sanitizeText(req.body.details, 4000);
    if (req.body.status !== undefined) {
      if (!VALID_STATUSES.includes(req.body.status)) {
        return res.status(400).json({ error: 'Invalid status value.' });
      }
      updates.status = req.body.status;
    }

    if (isMongoConnected()) {
      const doc = await ProductSubmission.findOneAndUpdate(
        { id },
        { $set: updates },
        { new: true }
      );
      if (!doc) return res.status(404).json({ error: 'Product not found.' });
      return res.json({ submission: serializeSubmission(doc) });
    }

    const db = getJsonDb();
    const list = db.productSubmissions || [];
    const idx = list.findIndex((p) => p.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Product not found.' });
    list[idx] = { ...list[idx], ...updates, updatedAt: new Date().toISOString() };
    saveJsonDb(db);
    return res.json({ submission: serializeSubmission(list[idx]) });
  } catch (err) {
    console.error('[ProductPortal update error]:', err);
    return res.status(500).json({ error: 'Failed to update product.' });
  }
});

router.post('/admin/submissions/:id/files', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;
    const { id } = req.params;
    let newFiles;
    try {
      newFiles = normalizeFiles(req.body?.files);
    } catch (err) {
      return res.status(err.status || 400).json({ error: err.message });
    }
    if (newFiles.length === 0) return res.status(400).json({ error: 'No valid files provided.' });

    if (isMongoConnected()) {
      const doc = await ProductSubmission.findOneAndUpdate(
        { id },
        { $push: { files: { $each: newFiles } } },
        { new: true }
      );
      if (!doc) return res.status(404).json({ error: 'Product not found.' });
      return res.json({ submission: serializeSubmission(doc) });
    }

    const db = getJsonDb();
    const list = db.productSubmissions || [];
    const idx = list.findIndex((p) => p.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Product not found.' });
    list[idx].files = [...(list[idx].files || []), ...newFiles];
    list[idx].updatedAt = new Date().toISOString();
    saveJsonDb(db);
    return res.json({ submission: serializeSubmission(list[idx]) });
  } catch (err) {
    console.error('[ProductPortal add files error]:', err);
    return res.status(500).json({ error: 'Failed to add files.' });
  }
});

router.delete('/admin/submissions/:id/files/:fileId', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;
    const { id, fileId } = req.params;

    if (isMongoConnected()) {
      const doc = await ProductSubmission.findOneAndUpdate(
        { id },
        { $pull: { files: { id: fileId } } },
        { new: true }
      );
      if (!doc) return res.status(404).json({ error: 'Product not found.' });
      return res.json({ submission: serializeSubmission(doc) });
    }

    const db = getJsonDb();
    const list = db.productSubmissions || [];
    const idx = list.findIndex((p) => p.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Product not found.' });
    list[idx].files = (list[idx].files || []).filter((f) => f.id !== fileId);
    list[idx].updatedAt = new Date().toISOString();
    saveJsonDb(db);
    return res.json({ submission: serializeSubmission(list[idx]) });
  } catch (err) {
    console.error('[ProductPortal delete file error]:', err);
    return res.status(500).json({ error: 'Failed to remove file.' });
  }
});

router.delete('/admin/submissions/:id', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;
    const { id } = req.params;

    if (isMongoConnected()) {
      const deleted = await ProductSubmission.findOneAndDelete({ id });
      if (!deleted) return res.status(404).json({ error: 'Product not found.' });
      return res.json({ ok: true });
    }

    const db = getJsonDb();
    db.productSubmissions = (db.productSubmissions || []).filter((p) => p.id !== id);
    saveJsonDb(db);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[ProductPortal delete submission error]:', err);
    return res.status(500).json({ error: 'Failed to delete product.' });
  }
});

// Admin: Designer Page Config
router.get('/admin/config', requireAdmin, async (req, res) => {
  try {
    const config = await getOrInitConfig();
    return res.json({ config });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load page config.' });
  }
});

router.put('/admin/config', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;
    const next = {
      key: 'default',
      brandName: sanitizeText(req.body?.brandName, 80) || DEFAULT_CONFIG.brandName,
      brandMonogram: (sanitizeText(req.body?.brandMonogram, 4) || 'S').toUpperCase(),
      brandLogoUrl: isSafeUrl(req.body?.brandLogoUrl) ? req.body.brandLogoUrl.trim() : '',
      pageTitle: sanitizeText(req.body?.pageTitle, 140) || DEFAULT_CONFIG.pageTitle,
      pageSubtitle: sanitizeText(req.body?.pageSubtitle, 320),
      welcomeNote: sanitizeText(req.body?.welcomeNote, 400),
      footerText: sanitizeText(req.body?.footerText, 240),
      accentColor: sanitizeColor(req.body?.accentColor),
      showCategoryField: Boolean(req.body?.showCategoryField),
      allowMultipleFiles: req.body?.allowMultipleFiles !== false,
    };

    if (isMongoConnected()) {
      const saved = await ProductPortalConfig.findOneAndUpdate(
        { key: 'default' },
        { $set: next },
        { upsert: true, new: true }
      );
      return res.json({ config: saved.toObject() });
    }

    const db = getJsonDb();
    db.productPortalConfig = next;
    saveJsonDb(db);
    return res.json({ config: next });
  } catch (err) {
    console.error('[ProductPortal save config error]:', err);
    return res.status(500).json({ error: 'Failed to save designer page settings.' });
  }
});

// Admin: Client User ID & Password Management
router.get('/admin/users', requireAdmin, async (req, res) => {
  try {
    await ensureDefaultClientUser();
    if (isMongoConnected()) {
      const docs = await ProductPortalUser.find().sort({ createdAt: -1 });
      return res.json({ users: docs.map(publicUser) });
    }
    const db = getJsonDb();
    return res.json({ users: (db.productPortalUsers || []).map(publicUser) });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load client logins.' });
  }
});

router.post('/admin/users', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;
    await ensureDefaultClientUser();

    const username = sanitizeText(req.body?.username, 60).toLowerCase();
    const displayName = sanitizeText(req.body?.displayName, 100) || username;
    const password = String(req.body?.password || '');
    const notes = sanitizeText(req.body?.notes, 240);

    if (!/^[a-z0-9._@-]{3,40}$/.test(username)) {
      return res.status(400).json({
        error: 'User ID must be 3–40 characters (letters, numbers, ., _, @, -).',
      });
    }
    if (username === 'admin') {
      return res.status(400).json({ error: '"admin" is reserved for the studio admin account.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const existing = await findPortalUserByUsername(username);
    if (existing) {
      return res.status(409).json({ error: `User ID "${username}" already exists.` });
    }

    const payload = {
      id: `pu_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      username,
      displayName,
      logoUrl: isSafeUrl(req.body?.logoUrl) ? req.body.logoUrl.trim() : '',
      passwordHash: hashPassword(password),
      active: true,
      notes,
    };

    if (isMongoConnected()) {
      try {
        const created = await ProductPortalUser.create(payload);
        return res.status(201).json({ user: publicUser(created) });
      } catch (err) {
        return sendMongoError(res, err);
      }
    }

    const db = getJsonDb();
    if (!Array.isArray(db.productPortalUsers)) db.productPortalUsers = [];
    const now = new Date().toISOString();
    const user = { ...payload, createdAt: now, updatedAt: now };
    db.productPortalUsers.unshift(user);
    saveJsonDb(db);
    return res.status(201).json({ user: publicUser(user) });
  } catch (err) {
    console.error('[ProductPortal create user error]:', err);
    return res.status(500).json({ error: 'Failed to create client login.' });
  }
});

router.patch('/admin/users/:id', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;
    const { id } = req.params;
    const updates = {};

    if (req.body.username !== undefined) {
      const username = sanitizeText(req.body.username, 60).toLowerCase();
      if (!/^[a-z0-9._@-]{3,40}$/.test(username)) {
        return res.status(400).json({
          error: 'User ID must be 3–40 characters (letters, numbers, ., _, @, -).',
        });
      }
      if (username === 'admin') {
        return res.status(400).json({ error: '"admin" is reserved for the studio admin account.' });
      }
      const conflict = await findPortalUserByUsername(username);
      if (conflict && conflict.id !== id) {
        return res.status(409).json({ error: `User ID "${username}" is already taken.` });
      }
      updates.username = username;
    }
    if (req.body.displayName !== undefined) {
      updates.displayName = sanitizeText(req.body.displayName, 100);
    }
    if (req.body.logoUrl !== undefined) {
      updates.logoUrl = isSafeUrl(req.body.logoUrl) ? req.body.logoUrl.trim() : '';
    }
    if (req.body.notes !== undefined) {
      updates.notes = sanitizeText(req.body.notes, 240);
    }
    if (req.body.active !== undefined) {
      updates.active = Boolean(req.body.active);
    }
    if (req.body.password !== undefined && String(req.body.password).length > 0) {
      if (String(req.body.password).length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters.' });
      }
      updates.passwordHash = hashPassword(String(req.body.password));
    }

    if (isMongoConnected()) {
      try {
        const doc = await ProductPortalUser.findOneAndUpdate(
          { id },
          { $set: updates },
          { new: true }
        );
        if (!doc) return res.status(404).json({ error: 'Account not found.' });
        return res.json({ user: publicUser(doc) });
      } catch (err) {
        return sendMongoError(res, err);
      }
    }

    const db = getJsonDb();
    const list = db.productPortalUsers || [];
    const idx = list.findIndex((u) => u.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Account not found.' });
    list[idx] = { ...list[idx], ...updates, updatedAt: new Date().toISOString() };
    saveJsonDb(db);
    return res.json({ user: publicUser(list[idx]) });
  } catch (err) {
    console.error('[ProductPortal update user error]:', err);
    return res.status(500).json({ error: 'Failed to update client login.' });
  }
});

router.delete('/admin/users/:id', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;
    const { id } = req.params;

    if (isMongoConnected()) {
      const deleted = await ProductPortalUser.findOneAndDelete({ id });
      if (!deleted) return res.status(404).json({ error: 'Account not found.' });
      return res.json({ ok: true });
    }

    const db = getJsonDb();
    db.productPortalUsers = (db.productPortalUsers || []).filter((u) => u.id !== id);
    saveJsonDb(db);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[ProductPortal delete user error]:', err);
    return res.status(500).json({ error: 'Failed to delete client login.' });
  }
});

module.exports = router;
