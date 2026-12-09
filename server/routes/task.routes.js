const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Task = require('../models/Task');
const Designer = require('../models/Designer');
const Invoice = require('../models/Invoice');
const Client = require('../models/Client');
const ClientReport = require('../models/ClientReport');
const { requireAdmin, requireDesigner, requireAnyAuth } = require('../middleware/auth');
const { upload, getFileCategory } = require('../middleware/upload');
const { isCloudinaryConfigured, uploadToCloudinary } = require('../config/cloudinary');
const {
  isMongoConnected,
  rejectIfNoMongoInServerless,
  sendMongoError,
  getJsonDb,
  saveJsonDb,
} = require('../utils/dbFallback');
const {
  cleanStringKey,
  escapeRegex,
  getBillingServiceName,
  extractApprovedDesignerDeliverables,
  findMatchingClient,
  formatReportMonth,
  createBaseReport,
  isMatchingReportForClientAndMonth,
  appendTaskDeliverablesToReport,
} = require('../utils/reportHelper');

// ==========================================
// File Upload Endpoint (Audio, 3D models, PDF, PNG, etc.)
// POST /api/tasks/upload
// ==========================================
router.post('/upload', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file provided' });
  }

  const category = getFileCategory(req.file.originalname, req.file.mimetype);

  // If Cloudinary is configured, upload to Cloudinary CDN
  if (isCloudinaryConfigured() && req.file.buffer) {
    try {
      const cloudRes = await uploadToCloudinary(req.file.buffer, req.file.originalname, 'sktbranding/tasks');
      return res.json({
        id: crypto.randomUUID(),
        name: req.file.originalname,
        url: cloudRes.secure_url || cloudRes.url,
        size: cloudRes.bytes || req.file.size,
        type: req.file.mimetype || req.file.originalname.split('.').pop() || 'unknown',
        uploadedAt: new Date().toISOString(),
        category,
        storage: 'cloudinary',
      });
    } catch (err) {
      console.warn('[Server Upload] Cloudinary error, using local disk fallback:', err.message);
    }
  }

  // Local or data URL fallback
  const ext = path.extname(req.file.originalname).toLowerCase();
  const safeBase = path.basename(req.file.originalname, ext).replace(/[^a-zA-Z0-9_\-\.]/g, '_').slice(0, 30);
  const filename = `${crypto.randomUUID().slice(0, 10)}_${safeBase}${ext}`;
  const targetDir = path.join(__dirname, '..', 'public', 'uploads', 'tasks');

  let finalUrl = '';
  let storageType = 'local';

  try {
    if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, filename), req.file.buffer);

    finalUrl = `/uploads/tasks/${filename}`;
  } catch (err) {
    const mime = req.file.mimetype || 'application/octet-stream';
    finalUrl = `data:${mime};base64,${req.file.buffer.toString('base64')}`;
    storageType = 'inline';
  }

  return res.json({
    id: crypto.randomUUID(),
    name: req.file.originalname,
    url: finalUrl,
    size: req.file.size,
    type: req.file.mimetype || req.file.originalname.split('.').pop() || 'unknown',
    uploadedAt: new Date().toISOString(),
    category,
    storage: storageType,
  });
});

// ==========================================
// GET /api/tasks
// ==========================================
router.get('/', async (req, res) => {
  try {
    const { status, priority, designerId } = req.query;

    if (isMongoConnected()) {
      const filter = {};
      if (status && status !== 'all') {
        if (status === 'in_progress') {
          filter.status = { $in: ['assigned', 'in_progress'] };
        } else if (status === 'awaiting_review') {
          filter.status = { $in: ['submitted', 'resubmitted'] };
        } else {
          filter.status = status;
        }
      }
      if (priority && priority !== 'all') {
        filter.priority = priority;
      }
      if (designerId && designerId !== 'all') {
        filter.assignedDesignerId = designerId === 'unassigned' ? null : designerId;
      }

      const tasks = await Task.find(filter).sort({ createdAt: -1 });
      return res.json(tasks);
    }

    if (rejectIfNoMongoInServerless(res)) return;

    const db = getJsonDb();
    let tasks = Array.isArray(db.tasks) ? [...db.tasks] : [];
    if (status && status !== 'all') {
      if (status === 'in_progress') {
        tasks = tasks.filter((t) => t.status === 'assigned' || t.status === 'in_progress');
      } else if (status === 'awaiting_review') {
        tasks = tasks.filter((t) => t.status === 'submitted' || t.status === 'resubmitted');
      } else {
        tasks = tasks.filter((t) => t.status === status);
      }
    }
    if (priority && priority !== 'all') {
      tasks = tasks.filter((t) => t.priority === priority);
    }
    if (designerId && designerId !== 'all') {
      tasks = tasks.filter((t) =>
        designerId === 'unassigned' ? !t.assignedDesignerId : t.assignedDesignerId === designerId
      );
    }
    return res.json(tasks);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch tasks: ' + err.message });
  }
});

function getDefaultRateForService(serviceName) {
  const s = String(serviceName || '').toLowerCase();
  if (/video|motion|reel/i.test(s)) return 500;
  if (/carousel|slide/i.test(s)) return 500;
  if (/logo|monogram/i.test(s)) return 1500;
  if (/brand|identity|guideline/i.test(s)) return 3500;
  if (/packag|label/i.test(s)) return 2000;
  if (/web|ui/i.test(s)) return 4000;
  if (/brochure|lookbook|print/i.test(s)) return 1200;
  if (/3d|mockup/i.test(s)) return 1000;
  return 300;
}

/**
 * Automatically creates or updates the client profile and service rate in
 * Clients & Rates whenever a task is assigned for a client.
 */
async function ensureClientRecordedFromTask(taskData) {
  try {
    if (!taskData || !taskData.client) return { created: false, client: null };
    const rawName = String(taskData.client).trim();
    if (!rawName) return { created: false, client: null };

    const serviceName = String(taskData.serviceCategory || taskData.serviceName || 'Poster Design').trim();
    const serviceRate = Math.max(
      0,
      Number(taskData.rate !== undefined ? taskData.rate : getDefaultRateForService(serviceName)) || 0
    );

    const defaultPresets = [
      { serviceName, rate: serviceRate, category: serviceName },
      { serviceName: 'Poster Design', rate: 300, category: 'Poster Design' },
      { serviceName: 'Carousel Design', rate: 500, category: 'Carousel Design' },
      { serviceName: 'Video / Motion Graphics', rate: 500, category: 'Video' },
    ];
    const dedupedRates = [];
    const seenServices = new Set();
    defaultPresets.forEach((sr) => {
      const key = cleanStringKey(sr.serviceName);
      if (key && !seenServices.has(key)) {
        seenServices.add(key);
        dedupedRates.push(sr);
      }
    });

    if (isMongoConnected()) {
      const allClients = await Client.find();
      let existing = findMatchingClient(allClients, rawName);
      if (!existing) {
        const created = await Client.create({
          id: `client-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          name: rawName,
          logo: '',
          company: String(taskData.clientCompany || '').trim() || rawName,
          phone: String(taskData.clientPhone || '').trim(),
          email: String(taskData.clientEmail || '').trim().toLowerCase(),
          address: String(taskData.clientAddress || '').trim(),
          notes: 'Auto-added when assigning work',
          serviceRates: dedupedRates,
        });
        return { created: true, client: created };
      }

      let modified = false;
      if (!existing.company && taskData.clientCompany) {
        existing.company = String(taskData.clientCompany).trim();
        modified = true;
      }
      if (!existing.phone && taskData.clientPhone) {
        existing.phone = String(taskData.clientPhone).trim();
        modified = true;
      }
      if (!existing.email && taskData.clientEmail) {
        existing.email = String(taskData.clientEmail).trim().toLowerCase();
        modified = true;
      }
      if (!existing.address && taskData.clientAddress) {
        existing.address = String(taskData.clientAddress).trim();
        modified = true;
      }
      if (!Array.isArray(existing.serviceRates)) existing.serviceRates = [];
      const hasService = existing.serviceRates.some(
        (sr) => cleanStringKey(sr.serviceName) === cleanStringKey(serviceName)
      );
      if (!hasService && serviceName) {
        existing.serviceRates.push({
          serviceName,
          rate: serviceRate,
          category: serviceName,
        });
        modified = true;
      }
      if (modified) {
        await existing.save();
      }
      return { created: false, client: existing };
    }

    let result = { created: false, client: null };
    saveJsonDb((db) => {
      if (!Array.isArray(db.clients)) db.clients = [];
      const existing = findMatchingClient(db.clients, rawName);
      if (!existing) {
        const nowIso = new Date().toISOString();
        const newClient = {
          id: `client-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          name: rawName,
          logo: '',
          company: String(taskData.clientCompany || '').trim() || rawName,
          phone: String(taskData.clientPhone || '').trim(),
          email: String(taskData.clientEmail || '').trim().toLowerCase(),
          address: String(taskData.clientAddress || '').trim(),
          notes: 'Auto-added when assigning work',
          serviceRates: dedupedRates,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.clients.unshift(newClient);
        result = { created: true, client: newClient };
      } else {
        let modified = false;
        if (!existing.company && taskData.clientCompany) {
          existing.company = String(taskData.clientCompany).trim();
          modified = true;
        }
        if (!existing.phone && taskData.clientPhone) {
          existing.phone = String(taskData.clientPhone).trim();
          modified = true;
        }
        if (!existing.email && taskData.clientEmail) {
          existing.email = String(taskData.clientEmail).trim().toLowerCase();
          modified = true;
        }
        if (!existing.address && taskData.clientAddress) {
          existing.address = String(taskData.clientAddress).trim();
          modified = true;
        }
        if (!Array.isArray(existing.serviceRates)) existing.serviceRates = [];
        const hasService = existing.serviceRates.some(
          (sr) => cleanStringKey(sr.serviceName) === cleanStringKey(serviceName)
        );
        if (!hasService && serviceName) {
          existing.serviceRates.push({
            serviceName,
            rate: serviceRate,
            category: serviceName,
          });
          modified = true;
        }
        if (modified) {
          existing.updatedAt = new Date().toISOString();
        }
        result = { created: false, client: existing };
      }
      return db;
    });
    return result;
  } catch (err) {
    console.warn('[Task Route] ensureClientRecordedFromTask failed:', err.message);
    return { created: false, client: null };
  }
}

// ==========================================
// POST /api/tasks (Create & Assign Task)
// ==========================================
router.post('/', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;

    const {
      title,
      client,
      clientCompany = '',
      clientPhone = '',
      clientEmail = '',
      clientAddress = '',
      serviceCategory = 'Poster Design',
      serviceName = '',
      brief,
      textContent = '',
      voiceBrief = null,
      deliverables,
      dimensions = '',
      fileFormats = 'AI, PSD, PDF, PNG',
      priority = 'medium',
      deadline,
      assignedDesignerId,
      referenceFiles = [],
    } = req.body;

    if (!title || !client || !brief) {
      return res.status(400).json({ error: 'Work title, client name, and project brief are required.' });
    }

    let assignedDesignerName = null;
    let initialStatus = 'available';
    let assignedAt = req.body.assignedAt ? new Date(req.body.assignedAt).toISOString() : undefined;

    if (assignedDesignerId) {
      let matchedDesigner = null;
      if (isMongoConnected()) {
        matchedDesigner = await Designer.findOne({ id: assignedDesignerId });
      } else {
        const db = getJsonDb();
        const designers = Array.isArray(db.designers) ? db.designers : [];
        matchedDesigner = designers.find((x) => x.id === assignedDesignerId);
      }
      if (matchedDesigner) {
        assignedDesignerName = matchedDesigner.name;
        initialStatus = 'assigned';
        assignedAt = req.body.assignedAt ? new Date(req.body.assignedAt).toISOString() : new Date().toISOString();
      }
    }

    const rate =
      req.body.rate !== undefined
        ? Math.max(0, Number(req.body.rate))
        : getDefaultRateForService(serviceCategory || serviceName);

    const newTaskData = {
      id: `task-${crypto.randomUUID().slice(0, 8)}`,
      title: title.trim(),
      client: client.trim(),
      clientCompany: String(clientCompany || '').trim(),
      clientPhone: String(clientPhone || '').trim(),
      clientEmail: String(clientEmail || '').trim(),
      clientAddress: String(clientAddress || '').trim(),
      serviceCategory: String(serviceCategory || 'Poster Design').trim(),
      serviceName: String(serviceName || serviceCategory || 'Poster Design').trim(),
      brief: brief.trim(),
      textContent: textContent.trim(),
      voiceBrief,
      deliverables: deliverables ? deliverables.trim() : '',
      dimensions: dimensions.trim(),
      fileFormats: fileFormats.trim(),
      rate,
      priority,
      status: initialStatus,
      assignedDesignerId: assignedDesignerId || null,
      assignedDesignerName,
      assignedAt,
      deadline: deadline || '',
      referenceFiles: Array.isArray(referenceFiles) ? referenceFiles : [],
      submissions: [],
      createdAt: new Date().toISOString(),
    };

    if (isMongoConnected()) {
      try {
        const newTask = new Task(newTaskData);
        await newTask.save();
        await ensureClientRecordedFromTask(newTaskData);
        return res.status(201).json(newTask);
      } catch (e) {
        return sendMongoError(res, e);
      }
    }

    saveJsonDb((db) => {
      if (!Array.isArray(db.tasks)) db.tasks = [];
      db.tasks.unshift(newTaskData);
      return db;
    });
    await ensureClientRecordedFromTask(newTaskData);

    return res.status(201).json(newTaskData);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to create task: ' + err.message });
  }
});

// ==========================================
// GET /api/tasks/:id
// ==========================================
router.get('/:id', requireAnyAuth, async (req, res) => {
  try {
    if (isMongoConnected()) {
      const task = await Task.findOne({ id: req.params.id });
      if (!task) return res.status(404).json({ error: 'Task not found' });
      return res.json(task);
    }

    if (rejectIfNoMongoInServerless(res)) return;

    const db = getJsonDb();
    const tasks = Array.isArray(db.tasks) ? db.tasks : [];
    const found = tasks.find((t) => t.id === req.params.id);
    if (!found) return res.status(404).json({ error: 'Task not found' });
    return res.json(found);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch task: ' + err.message });
  }
});

// ==========================================
// PUT /api/tasks/:id (Admin Update Task)
// ==========================================
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;

    const body = req.body;

    if (isMongoConnected()) {
      try {
        const task = await Task.findOne({ id: req.params.id });
        if (!task) return res.status(404).json({ error: 'Task not found' });

        if (body.title !== undefined) task.title = body.title.trim();
        if (body.client !== undefined) task.client = body.client.trim();
        if (body.clientCompany !== undefined) task.clientCompany = String(body.clientCompany).trim();
        if (body.clientPhone !== undefined) task.clientPhone = String(body.clientPhone).trim();
        if (body.clientEmail !== undefined) task.clientEmail = String(body.clientEmail).trim();
        if (body.clientAddress !== undefined) task.clientAddress = String(body.clientAddress).trim();
        if (body.serviceCategory !== undefined) task.serviceCategory = String(body.serviceCategory).trim();
        if (body.serviceName !== undefined) task.serviceName = String(body.serviceName).trim();
        if (body.brief !== undefined) task.brief = body.brief.trim();
        if (body.textContent !== undefined) task.textContent = body.textContent.trim();
        if (body.voiceBrief !== undefined) task.voiceBrief = body.voiceBrief;
        if (body.deliverables !== undefined) task.deliverables = body.deliverables.trim();
        if (body.dimensions !== undefined) task.dimensions = body.dimensions.trim();
        if (body.fileFormats !== undefined) task.fileFormats = body.fileFormats.trim();
        if (body.rate !== undefined) task.rate = Math.max(0, Number(body.rate));
        if (body.priority !== undefined) task.priority = body.priority;
        if (body.deadline !== undefined) task.deadline = body.deadline || '';

        const wasCompleted = task.status === 'completed';

        if (body.assignedDesignerId !== undefined) {
          const nextDesignerId = body.assignedDesignerId ? String(body.assignedDesignerId).trim() : '';
          if (nextDesignerId) {
            const matchedDesigner = await Designer.findOne({ id: nextDesignerId });
            task.assignedDesignerId = nextDesignerId;
            task.assignedDesignerName = matchedDesigner
              ? matchedDesigner.name
              : (body.assignedDesignerName || task.assignedDesignerName || null);
            if (!task.assignedAt && body.assignedAt === undefined) {
              task.assignedAt = new Date().toISOString();
            }
            if (task.status === 'available' && body.status === undefined) {
              task.status = 'assigned';
            }
          } else {
            task.assignedDesignerId = null;
            task.assignedDesignerName = null;
            if (task.status === 'assigned' && body.status === undefined) {
              task.status = 'available';
            }
          }
        }

        if (body.assignedAt !== undefined) task.assignedAt = body.assignedAt;
        if (body.status !== undefined) task.status = body.status;
        if (body.referenceFiles !== undefined) task.referenceFiles = body.referenceFiles;
        await task.save();

        await ensureClientRecordedFromTask(task);

        if (task.status === 'completed' && !wasCompleted) {
          await recordApprovedTaskToClientInvoice(task);
          await recordApprovedTaskToClientReport(task);
        }

        return res.json(task);
      } catch (e) {
        return sendMongoError(res, e);
      }
    }

    let updated = null;
    let shouldRecordBilling = false;
    saveJsonDb((db) => {
      if (!Array.isArray(db.tasks)) db.tasks = [];
      const idx = db.tasks.findIndex((t) => t.id === req.params.id);
      if (idx !== -1) {
        const prevStatus = db.tasks[idx].status;
        db.tasks[idx] = { ...db.tasks[idx], ...body };
        updated = db.tasks[idx];
        if (updated.status === 'completed' && prevStatus !== 'completed') {
          shouldRecordBilling = true;
        }
      }
      return db;
    });

    if (!updated) return res.status(404).json({ error: 'Task not found' });
    await ensureClientRecordedFromTask(updated);
    if (shouldRecordBilling) {
      await recordApprovedTaskToClientInvoice(updated);
      await recordApprovedTaskToClientReport(updated);
    }
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update task: ' + err.message });
  }
});

// ==========================================
// DELETE /api/tasks/:id
// ==========================================
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;

    if (isMongoConnected()) {
      const deleted = await Task.findOneAndDelete({ id: req.params.id });
      if (!deleted) return res.status(404).json({ error: 'Task not found' });
      return res.json({ success: true, message: 'Task deleted successfully' });
    }

    let found = false;
    saveJsonDb((db) => {
      if (!Array.isArray(db.tasks)) db.tasks = [];
      const len = db.tasks.length;
      db.tasks = db.tasks.filter((t) => t.id !== req.params.id);
      found = db.tasks.length < len;
      return db;
    });

    if (!found) return res.status(404).json({ error: 'Task not found' });
    return res.json({ success: true, message: 'Task deleted successfully' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==========================================
// POST /api/tasks/:id/claim (Designer Claim Work)
// ==========================================
router.post('/:id/claim', requireDesigner, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;

    const designer = req.designer;

    if (isMongoConnected()) {
      try {
        const task = await Task.findOne({ id: req.params.id });
        if (!task || (task.status !== 'available' && task.assignedDesignerId)) {
          return res.status(404).json({ error: 'Task not found or unavailable' });
        }
        task.assignedDesignerId = designer.id;
        task.assignedDesignerName = designer.name;
        task.assignedAt = new Date().toISOString();
        task.status = 'assigned';
        await task.save();
        return res.json({ success: true, message: `Task successfully claimed by ${designer.name}`, task });
      } catch (e) {
        return sendMongoError(res, e);
      }
    }

    let updated = null;
    saveJsonDb((db) => {
      if (!Array.isArray(db.tasks)) db.tasks = [];
      const idx = db.tasks.findIndex((t) => t.id === req.params.id);
      if (idx !== -1) {
        db.tasks[idx].assignedDesignerId = designer.id;
        db.tasks[idx].assignedDesignerName = designer.name;
        db.tasks[idx].assignedAt = new Date().toISOString();
        db.tasks[idx].status = 'assigned';
        updated = db.tasks[idx];
      }
      return db;
    });

    if (!updated) return res.status(404).json({ error: 'Task not found or unavailable' });
    return res.json({ success: true, message: `Task successfully claimed by ${designer.name}`, task: updated });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

function isDesignerAssignedToTask(task, designer) {
  if (!task || !designer) return false;
  if (!task.assignedDesignerId) return true;
  if (task.assignedDesignerId === designer.id) return true;
  if (task.assignedDesignerName && designer.name) {
    const taskName = task.assignedDesignerName.trim().toLowerCase();
    const desName = designer.name.trim().toLowerCase();
    if (taskName === desName || desName.includes(taskName) || taskName.includes(desName)) {
      return true;
    }
  }
  return false;
}

// ==========================================
// POST /api/tasks/:id/start (Designer Start Work)
// ==========================================
router.post('/:id/start', requireDesigner, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;

    if (isMongoConnected()) {
      try {
        const task = await Task.findOne({ id: req.params.id });
        if (!task || !isDesignerAssignedToTask(task, req.designer)) {
          return res.status(403).json({ error: 'Task not found or unauthorized' });
        }
        task.assignedDesignerId = req.designer.id;
        task.assignedDesignerName = req.designer.name;
        if (!task.assignedAt) {
          task.assignedAt = new Date().toISOString();
        }
        task.status = 'in_progress';
        await task.save();
        return res.json({ success: true, message: 'Task is now in progress', task });
      } catch (e) {
        return sendMongoError(res, e);
      }
    }

    let updated = null;
    saveJsonDb((db) => {
      if (!Array.isArray(db.tasks)) db.tasks = [];
      const idx = db.tasks.findIndex((t) => t.id === req.params.id);
      if (idx !== -1 && isDesignerAssignedToTask(db.tasks[idx], req.designer)) {
        db.tasks[idx].assignedDesignerId = req.designer.id;
        db.tasks[idx].assignedDesignerName = req.designer.name;
        if (!db.tasks[idx].assignedAt) {
          db.tasks[idx].assignedAt = new Date().toISOString();
        }
        db.tasks[idx].status = 'in_progress';
        updated = db.tasks[idx];
      }
      return db;
    });

    if (!updated) return res.status(403).json({ error: 'Task not found or unauthorized' });
    return res.json({ success: true, message: 'Task is now in progress', task: updated });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==========================================
// Helper: Automatically Accumulate Deliverables on One Monthly Client Billing Invoice Upon Admin Approval
// ==========================================
async function recordApprovedTaskToClientInvoice(task) {
  try {
    if (!task) return;
    const rawClientName = (task.client || '').trim();
    if (!rawClientName) return;

    // Prevent double-billing if task is already billed
    if (task.billedAt && task.billedToInvoiceId) {
      console.log(`[Billing] Task ${task.id} was already billed to invoice ${task.billedInvoiceNumber || task.billedToInvoiceId}. Skipping.`);
      return;
    }

    const rawKey = cleanStringKey(rawClientName);
    const category = (task.serviceCategory || task.serviceName || 'Design Deliverables').trim();
    const standardServiceName = getBillingServiceName(category, task.title);

    // 1. Resolve registered client profile from Mongo or JSON DB for consistent naming & custom rates
    let clientRecord = null;
    if (isMongoConnected()) {
      try {
        const allClients = await Client.find();
        clientRecord = findMatchingClient(allClients, rawClientName);
      } catch (err) {}
    }

    const jsonDb = getJsonDb();
    const dbClient = findMatchingClient(jsonDb.clients || [], rawClientName);

    const canonicalClientName = (clientRecord && clientRecord.name) || (dbClient && dbClient.name) || rawClientName.toUpperCase();
    const canonicalClientId = (clientRecord && clientRecord.id) || (dbClient && dbClient.id) || '';
    const canonicalCompany = (clientRecord && clientRecord.company) || (dbClient && dbClient.company) || task.clientCompany || canonicalClientName;
    const canonicalPhone = (clientRecord && clientRecord.phone) || (dbClient && dbClient.phone) || task.clientPhone || '+91 9544931226';
    const canonicalEmail = (clientRecord && clientRecord.email) || (dbClient && dbClient.email) || task.clientEmail || `billing@${cleanStringKey(canonicalClientName)}.com`;
    const canonicalAddress = (clientRecord && clientRecord.address) || (dbClient && dbClient.address) || task.clientAddress || '';

    // Determine accurate service rate (e.g. Poster ₹300, Video ₹500)
    let rate = Number(task.rate) || 0;
    if (!rate) {
      const clientRates = (clientRecord && clientRecord.serviceRates) || (dbClient && dbClient.serviceRates) || [];
      const matched = clientRates.find(
        (r) => getBillingServiceName(r.serviceName, r.category) === standardServiceName
      );
      if (matched && Number(matched.rate)) {
        rate = Number(matched.rate);
      }
    }
    if (!rate) {
      rate = getDefaultRateForService(standardServiceName);
    }

    // Monthly billing cycle identification (Year-Month: e.g. "2026-11")
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const monthName = now.toLocaleString('en-US', { month: 'long' });
    const todayStr = now.toISOString().split('T')[0];
    const dueDateStr = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const monthlyProjectTitle = `${canonicalClientName} - ${monthName} ${year} Creative Deliverables`;

    let assignedInvoiceId = null;
    let assignedInvoiceNumber = null;

    // Helper to check if an invoice belongs to the same client
    const isMatchingClientInvoice = (inv) => {
      if (!inv) return false;
      if (['paid', 'cancelled'].includes(inv.status)) return false;
      if (canonicalClientId && inv.clientId === canonicalClientId) return true;
      const invKey = cleanStringKey(inv.clientName);
      const targetKey = cleanStringKey(canonicalClientName);
      if (invKey === targetKey) return true;
      if (invKey.length >= 4 && (invKey.includes(targetKey) || targetKey.includes(invKey))) return true;
      return false;
    };

    // Helper to add or increment item count on an invoice
    const applyServiceItemToInvoice = (invoice) => {
      if (!Array.isArray(invoice.items)) invoice.items = [];
      const existingItem = invoice.items.find(
        (it) => getBillingServiceName(it.category, it.description) === standardServiceName
      );

      if (existingItem) {
        existingItem.quantity = (Number(existingItem.quantity) || 1) + 1;
        existingItem.rate = rate || existingItem.rate || 300;
        existingItem.amount = Number((existingItem.quantity * existingItem.rate).toFixed(2));
        existingItem.description = standardServiceName;
        existingItem.category = category;
      } else {
        invoice.items.push({
          id: `item-${Date.now()}-${crypto.randomUUID().slice(0, 4)}`,
          description: standardServiceName,
          category: category,
          quantity: 1,
          rate: rate,
          amount: rate,
        });
      }

      const subtotal = Number(invoice.items.reduce((acc, it) => acc + (Number(it.amount) || 0), 0).toFixed(2));
      const discountAmount = Number(((subtotal * (invoice.discountRate || 0)) / 100).toFixed(2));
      const taxable = Math.max(0, subtotal - discountAmount);
      const taxAmount = Number(((taxable * (invoice.taxRate || 0)) / 100).toFixed(2));
      const total = Number((taxable + taxAmount).toFixed(2));
      const balanceDue = Number(Math.max(0, total - (invoice.amountPaid || 0)).toFixed(2));

      invoice.subtotal = subtotal;
      invoice.taxAmount = taxAmount;
      invoice.discountAmount = discountAmount;
      invoice.total = total;
      invoice.balanceDue = balanceDue;
      invoice.projectName = monthlyProjectTitle;
      if (!invoice.currency) invoice.currency = 'INR';
      invoice.clientName = canonicalClientName;
      if (canonicalClientId && !invoice.clientId) invoice.clientId = canonicalClientId;
      if (canonicalCompany) invoice.clientCompany = canonicalCompany;
      if (canonicalPhone) invoice.clientPhone = canonicalPhone;
      if (canonicalEmail) invoice.clientEmail = canonicalEmail;
      if (canonicalAddress) invoice.clientAddress = canonicalAddress;
      invoice.notes = `Monthly consolidated billing invoice for ${monthName} ${year}. Includes all approved creative deliverables.`;
    };

    // 1. Sync to Mongo if connected
    if (isMongoConnected()) {
      try {
        const openInvoices = await Invoice.find({
          status: { $in: ['pending', 'draft', 'partially_paid'] },
        }).sort({ createdAt: -1 });

        let invoice = openInvoices.find(isMatchingClientInvoice);

        if (invoice) {
          applyServiceItemToInvoice(invoice);
          await invoice.save();
          assignedInvoiceId = invoice.id;
          assignedInvoiceNumber = invoice.invoiceNumber;
        } else {
          const count = await Invoice.countDocuments();
          assignedInvoiceNumber = `SKT-INV-${year}-${String(count + 1).padStart(3, '0')}`;
          assignedInvoiceId = `inv-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

          const newInv = new Invoice({
            id: assignedInvoiceId,
            invoiceNumber: assignedInvoiceNumber,
            clientId: canonicalClientId,
            clientName: canonicalClientName,
            clientEmail: canonicalEmail,
            clientCompany: canonicalCompany,
            clientPhone: canonicalPhone,
            clientAddress: canonicalAddress,
            projectName: monthlyProjectTitle,
            issueDate: todayStr,
            dueDate: dueDateStr,
            items: [
              {
                id: `item-${Date.now()}`,
                description: standardServiceName,
                category: category,
                quantity: 1,
                rate: rate,
                amount: rate,
              },
            ],
            subtotal: rate,
            taxRate: 0,
            taxAmount: 0,
            discountRate: 0,
            discountAmount: 0,
            total: rate,
            amountPaid: 0,
            balanceDue: rate,
            status: 'pending',
            currency: 'INR',
            paymentMethod: 'bank_transfer',
            paymentDetails: 'SKT BRANDING AGENCY • Wire / UPI / Bank Transfer',
            notes: `Monthly consolidated billing invoice for ${monthName} ${year}. Includes all approved creative deliverables.`,
          });
          await newInv.save();
        }
        await Task.updateOne(
          { id: task.id },
          {
            $set: {
              billedAt: new Date().toISOString(),
              billedToInvoiceId: assignedInvoiceId,
              billedInvoiceNumber: assignedInvoiceNumber,
            },
          }
        );
        console.log(`[Billing Success] Task "${task.title}" billed to invoice ${assignedInvoiceNumber} for client ${canonicalClientName} (Service: ${standardServiceName}, Qty incremented).`);
        return;
      } catch (mongoErr) {
        console.warn('[Task Route] Error recording invoice in Mongo:', mongoErr.message);
        return;
      }
    }

    // 2. JSON DB fallback (local non-Mongo mode)
    saveJsonDb((db) => {
      if (!Array.isArray(db.invoices)) db.invoices = [];

      let existingInv = db.invoices.find(isMatchingClientInvoice);

      if (existingInv) {
        applyServiceItemToInvoice(existingInv);
        existingInv.updatedAt = new Date().toISOString();
        if (!assignedInvoiceId) assignedInvoiceId = existingInv.id;
        if (!assignedInvoiceNumber) assignedInvoiceNumber = existingInv.invoiceNumber;
      } else {
        const count = db.invoices.length;
        if (!assignedInvoiceNumber) {
          assignedInvoiceNumber = `SKT-INV-${year}-${String(count + 1).padStart(3, '0')}`;
        }
        if (!assignedInvoiceId) {
          assignedInvoiceId = `inv-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
        }

        const newInv = {
          id: assignedInvoiceId,
          invoiceNumber: assignedInvoiceNumber,
          clientId: canonicalClientId,
          clientName: canonicalClientName,
          clientEmail: canonicalEmail,
          clientPhone: canonicalPhone,
          clientCompany: canonicalCompany,
          clientAddress: canonicalAddress,
          projectId: '',
          projectName: monthlyProjectTitle,
          issueDate: todayStr,
          dueDate: dueDateStr,
          items: [
            {
              id: `item-${Date.now()}`,
              description: standardServiceName,
              category: category,
              quantity: 1,
              rate: rate,
              amount: rate,
            },
          ],
          subtotal: rate,
          taxRate: 0,
          taxAmount: 0,
          discountRate: 0,
          discountAmount: 0,
          total: rate,
          amountPaid: 0,
          balanceDue: rate,
          status: 'pending',
          currency: 'INR',
          paymentMethod: 'bank_transfer',
          paymentDetails: 'SKT BRANDING AGENCY • Wire / UPI / Bank Transfer',
          notes: `Monthly consolidated billing invoice for ${monthName} ${year}. Includes all approved creative deliverables.`,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        db.invoices.unshift(newInv);
      }

      // Mark the task as billed to avoid duplicate accumulation
      if (Array.isArray(db.tasks)) {
        const taskInDb = db.tasks.find((t) => t.id === task.id);
        if (taskInDb) {
          taskInDb.billedAt = new Date().toISOString();
          taskInDb.billedToInvoiceId = assignedInvoiceId;
          taskInDb.billedInvoiceNumber = assignedInvoiceNumber;
        }
      }

      return db;
    });

    if (isMongoConnected()) {
      try {
        await Task.updateOne(
          { id: task.id },
          {
            $set: {
              billedAt: new Date().toISOString(),
              billedToInvoiceId: assignedInvoiceId,
              billedInvoiceNumber: assignedInvoiceNumber,
            },
          }
        );
      } catch (e) {}
    }

    console.log(`[Billing Success] Task "${task.title}" billed to invoice ${assignedInvoiceNumber} for client ${canonicalClientName} (Service: ${standardServiceName}, Qty incremented).`);
  } catch (err) {
    console.warn('[Task Route] recordApprovedTaskToClientInvoice failed:', err.message);
  }
}

// ==========================================
// Helper: Automatically Accumulate Deliverables on Client Presentation Report Upon Admin Approval
// Only adds designer-submitted & admin-approved deliverables, creating a separate report per client.
// ==========================================
async function recordApprovedTaskToClientReport(task) {
  try {
    if (!task) return;
    const rawClientName = (task.client || '').trim();
    if (!rawClientName) return;

    // Strictly extract ONLY designer-submitted AND admin-approved files (never referenceFiles)
    const { files: imageFiles, approvedSubmission } = extractApprovedDesignerDeliverables(task);
    if (imageFiles.length === 0 || !approvedSubmission) return;

    // Resolve registered client for canonical name, id & logo
    let clientRecord = null;
    if (isMongoConnected()) {
      try {
        const allClients = await Client.find();
        clientRecord = findMatchingClient(allClients, rawClientName);
      } catch (err) {}
    }

    const jsonDb = getJsonDb();
    const dbClient = findMatchingClient(jsonDb.clients || [], rawClientName);

    const canonicalClientName =
      (clientRecord && clientRecord.name) || (dbClient && dbClient.name) || rawClientName.toUpperCase();
    const canonicalClientId = (clientRecord && clientRecord.id) || (dbClient && dbClient.id) || '';
    const canonicalClientLogo = (clientRecord && clientRecord.logo) || (dbClient && dbClient.logo) || '';

    const monthName = formatReportMonth(
      approvedSubmission.reviewedAt || approvedSubmission.submittedAt || new Date().toISOString()
    );

    // Ingest into Mongo
    if (isMongoConnected()) {
      try {
        const clientOrFilters = [
          { clientName: new RegExp(`^${escapeRegex(canonicalClientName)}$`, 'i') },
        ];
        if (canonicalClientId) {
          clientOrFilters.unshift({ clientId: canonicalClientId });
        }

        let report = await ClientReport.findOne({
          reportMonth: new RegExp(`^${escapeRegex(monthName)}$`, 'i'),
          $or: clientOrFilters,
        }).sort({ updatedAt: -1 });

        if (!report) {
          report = new ClientReport(
            createBaseReport({
              clientId: canonicalClientId,
              clientName: canonicalClientName,
              clientLogo: canonicalClientLogo,
              reportMonth: monthName,
            })
          );
        }

        if (canonicalClientLogo && !report.clientLogo) {
          report.clientLogo = canonicalClientLogo;
        }
        if (canonicalClientId && !report.clientId) {
          report.clientId = canonicalClientId;
        }

        appendTaskDeliverablesToReport(report, task, imageFiles, approvedSubmission);
        await report.save();
        console.log(`[Report Ingestion Success] Added ${imageFiles.length} approved designer deliverable(s) for task "${task.title}" to client report for ${canonicalClientName}.`);
        return;
      } catch (mongoErr) {
        console.warn('[Task Route] Error recording report in Mongo:', mongoErr.message);
        return;
      }
    }

    // JSON DB fallback (local non-Mongo mode)
    saveJsonDb((db) => {
      if (!Array.isArray(db.reports)) db.reports = [];
      let report = db.reports.find((r) =>
        isMatchingReportForClientAndMonth(r, {
          clientId: canonicalClientId,
          clientName: canonicalClientName,
          reportMonth: monthName,
        })
      );

      if (!report) {
        report = createBaseReport({
          clientId: canonicalClientId,
          clientName: canonicalClientName,
          clientLogo: canonicalClientLogo,
          reportMonth: monthName,
        });
        db.reports.unshift(report);
      }

      if (canonicalClientLogo && !report.clientLogo) {
        report.clientLogo = canonicalClientLogo;
      }
      if (canonicalClientId && !report.clientId) {
        report.clientId = canonicalClientId;
      }

      appendTaskDeliverablesToReport(report, task, imageFiles, approvedSubmission);
      report.updatedAt = new Date().toISOString();
      return db;
    });

    console.log(`[Report Ingestion Success] Added ${imageFiles.length} approved designer deliverable(s) for task "${task.title}" to client report for ${canonicalClientName}.`);
  } catch (err) {
    console.warn('[Task Route] recordApprovedTaskToClientReport error:', err.message);
  }
}

// ==========================================
// POST /api/tasks/:id/submit (Designer Submit Deliverables & Voice Walkthrough)
// ==========================================
const ALLOWED_ATTACHMENT_CATEGORIES = new Set([
  'image',
  'pdf',
  'model',
  'audio',
  'archive',
  'video',
  'design',
  'doc',
  'document',
  'other',
]);

function normalizeAttachment(file, idx) {
  if (!file || typeof file !== 'object') return null;
  const rawCategory = file.category || getFileCategory(file.name || '', file.type || '');
  const category = ALLOWED_ATTACHMENT_CATEGORIES.has(rawCategory) ? rawCategory : 'other';
  return {
    id: file.id || `att-${Date.now()}-${idx}`,
    name: file.name || `Deliverable_${idx + 1}`,
    url: file.url || '',
    size: Number(file.size) || 0,
    type: file.type || file.mimeType || 'application/octet-stream',
    uploadedAt: file.uploadedAt || new Date().toISOString(),
    category,
    duration: Number(file.duration) || 0,
  };
}

router.post('/:id/submit', requireDesigner, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;

    const {
      workCategory = '',
      workSummary = '',
      deliverableLink = '',
      notes = '',
      files = [],
      designerVoiceNote = null,
    } = req.body;

    const normalizedFiles = Array.isArray(files)
      ? files.map(normalizeAttachment).filter((f) => f && f.url)
      : [];
    const trimmedCategory = String(workCategory || '').trim();
    const trimmedNotes = String(notes || '').trim();
    const trimmedSummary = String(workSummary || '').trim();
    const trimmedLink = String(deliverableLink || '').trim();

    if (
      normalizedFiles.length === 0 &&
      !trimmedNotes &&
      !trimmedSummary &&
      !trimmedLink &&
      !designerVoiceNote
    ) {
      return res.status(400).json({
        error: 'Please upload at least one deliverable file, provide a work link, or enter submission work details.',
      });
    }

    const newSubmission = {
      id: `sub-${crypto.randomUUID().slice(0, 8)}`,
      version: 1,
      versionLabel: 'Deliverables Submission',
      submittedAt: new Date().toISOString(),
      designerId: req.designer.id,
      designerName: req.designer.name,
      workCategory: trimmedCategory,
      workSummary: trimmedSummary,
      deliverableLink: trimmedLink,
      notes: trimmedNotes,
      files: normalizedFiles,
      designerVoiceNote: designerVoiceNote || null,
      reviewStatus: 'pending',
    };

    if (isMongoConnected()) {
      try {
        const task = await Task.findOne({ id: req.params.id });
        if (!task) return res.status(404).json({ error: 'Task not found' });

        if (!isDesignerAssignedToTask(task, req.designer)) {
          return res.status(403).json({ error: 'Forbidden: You are not assigned to this work.' });
        }

        task.assignedDesignerId = req.designer.id;
        task.assignedDesignerName = req.designer.name;
        const versionNumber = (task.submissions?.length || 0) + 1;
        newSubmission.version = versionNumber;
        newSubmission.versionLabel = versionNumber === 1 ? 'Original Submission' : `Revision ${versionNumber - 1}`;
        const newStatus = versionNumber === 1 ? 'submitted' : 'resubmitted';

        if (!Array.isArray(task.submissions)) task.submissions = [];
        task.submissions.unshift(newSubmission);
        task.status = newStatus;
        await task.save();

        return res.json({
          success: true,
          message: `${newSubmission.versionLabel} successfully submitted for admin review!`,
          submission: newSubmission,
          task,
        });
      } catch (e) {
        return sendMongoError(res, e);
      }
    }

    let updated = null;
    saveJsonDb((db) => {
      if (!Array.isArray(db.tasks)) db.tasks = [];
      const idx = db.tasks.findIndex((t) => t.id === req.params.id);
      if (idx !== -1) {
        const t = db.tasks[idx];
        if (isDesignerAssignedToTask(t, req.designer)) {
          t.assignedDesignerId = req.designer.id;
          t.assignedDesignerName = req.designer.name;
          const versionNumber = (t.submissions?.length || 0) + 1;
          newSubmission.version = versionNumber;
          newSubmission.versionLabel = versionNumber === 1 ? 'Original Submission' : `Revision ${versionNumber - 1}`;
          if (!Array.isArray(t.submissions)) t.submissions = [];
          t.submissions.unshift(newSubmission);
          t.status = versionNumber === 1 ? 'submitted' : 'resubmitted';
          updated = t;
        }
      }
      return db;
    });

    if (!updated) return res.status(403).json({ error: 'Forbidden: You are not assigned to this work.' });

    return res.json({
      success: true,
      message: `${newSubmission.versionLabel} successfully submitted for admin review!`,
      submission: newSubmission,
      task: updated,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to submit work: ' + err.message });
  }
});

// ==========================================
// POST /api/tasks/:id/review (Admin Review Decision)
// ==========================================
router.post('/:id/review', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;

    const { action, feedback = '', voiceFeedback = null, attachments = [] } = req.body;

    if (!action || (action !== 'request_revision' && action !== 'approve')) {
      return res.status(400).json({ error: 'Valid review action required (request_revision or approve).' });
    }

    if (isMongoConnected()) {
      try {
        const task = await Task.findOne({ id: req.params.id });
        if (!task || !task.submissions || task.submissions.length === 0) {
          return res.status(404).json({ error: 'Task or submissions not found' });
        }

        const latestSubmission = task.submissions[0];
        if (action === 'request_revision') {
          latestSubmission.reviewStatus = 'revision_requested';
          latestSubmission.adminFeedback = feedback.trim() || 'Please check requested revisions.';
          latestSubmission.adminVoiceFeedback = voiceFeedback || null;
          latestSubmission.adminFeedbackAttachments = Array.isArray(attachments) ? attachments : [];
          latestSubmission.reviewedAt = new Date().toISOString();
          task.status = 'revision_requested';
        } else {
          latestSubmission.reviewStatus = 'approved';
          latestSubmission.adminFeedback = feedback.trim() || 'Work approved without modifications!';
          if (voiceFeedback) latestSubmission.adminVoiceFeedback = voiceFeedback;
          if (attachments?.length) latestSubmission.adminFeedbackAttachments = attachments;
          latestSubmission.reviewedAt = new Date().toISOString();
          task.status = 'completed';
        }
        await task.save();

        if (action === 'approve') {
          await recordApprovedTaskToClientInvoice(task);
          await recordApprovedTaskToClientReport(task);
        }

        return res.json({
          success: true,
          message: action === 'approve' ? 'Work approved!' : 'Revisions requested.',
          task,
        });
      } catch (e) {
        return sendMongoError(res, e);
      }
    }

    let updated = null;
    saveJsonDb((db) => {
      if (!Array.isArray(db.tasks)) db.tasks = [];
      const idx = db.tasks.findIndex((t) => t.id === req.params.id);
      if (idx !== -1 && db.tasks[idx].submissions && db.tasks[idx].submissions.length > 0) {
        const t = db.tasks[idx];
        const latestSubmission = t.submissions[0];
        if (action === 'request_revision') {
          latestSubmission.reviewStatus = 'revision_requested';
          latestSubmission.adminFeedback = feedback.trim() || 'Please check requested revisions.';
          latestSubmission.adminVoiceFeedback = voiceFeedback || null;
          latestSubmission.adminFeedbackAttachments = Array.isArray(attachments) ? attachments : [];
          latestSubmission.reviewedAt = new Date().toISOString();
          t.status = 'revision_requested';
        } else {
          latestSubmission.reviewStatus = 'approved';
          latestSubmission.adminFeedback = feedback.trim() || 'Work approved!';
          if (voiceFeedback) latestSubmission.adminVoiceFeedback = voiceFeedback;
          if (attachments?.length) latestSubmission.adminFeedbackAttachments = attachments;
          latestSubmission.reviewedAt = new Date().toISOString();
          t.status = 'completed';
        }
        updated = t;
      }
      return db;
    });

    if (!updated) return res.status(404).json({ error: 'Task or submissions not found' });

    if (action === 'approve') {
      await recordApprovedTaskToClientInvoice(updated);
      await recordApprovedTaskToClientReport(updated);
    }

    return res.json({
      success: true,
      message: action === 'approve' ? 'Work approved!' : 'Revisions requested.',
      task: updated,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to record task review: ' + err.message });
  }
});

module.exports = router;
