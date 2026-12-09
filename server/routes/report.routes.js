const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const ClientReport = require('../models/ClientReport');
const Client = require('../models/Client');
const Task = require('../models/Task');
const { requireAdmin } = require('../middleware/auth');
const {
  isMongoConnected,
  rejectIfNoMongoInServerless,
  stripImmutableFields,
  sendMongoError,
  getJsonDb,
  saveJsonDb,
} = require('../utils/dbFallback');
const {
  DEFAULT_NARRATIVE_TEXT,
  cleanStringKey,
  extractApprovedDesignerDeliverables,
  findMatchingClient,
  formatReportMonth,
  createBaseReport,
  isMatchingReportForClientAndMonth,
  appendTaskDeliverablesToReport,
} = require('../utils/reportHelper');

// GET /api/reports
router.get('/', async (req, res) => {
  try {
    const { client, month } = req.query;

    if (isMongoConnected()) {
      const query = {};
      if (client) query.clientName = new RegExp(client, 'i');
      if (month) query.reportMonth = new RegExp(month, 'i');
      const reports = await ClientReport.find(query).sort({ updatedAt: -1 });
      return res.json(reports);
    }

    if (rejectIfNoMongoInServerless(res)) return;

    const db = getJsonDb();
    let reports = Array.isArray(db.reports) ? db.reports : [];

    if (client) {
      const cKey = cleanStringKey(client);
      reports = reports.filter((r) => cleanStringKey(r.clientName).includes(cKey) || cKey.includes(cleanStringKey(r.clientName)));
    }
    if (month) {
      const mKey = cleanStringKey(month);
      reports = reports.filter((r) => cleanStringKey(r.reportMonth).includes(mKey));
    }

    return res.json(reports);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to retrieve reports: ' + err.message });
  }
});

// GET /api/reports/:id
router.get('/:id', async (req, res) => {
  try {
    if (isMongoConnected()) {
      const report = await ClientReport.findOne({ id: req.params.id });
      if (!report) return res.status(404).json({ error: 'Report not found' });
      return res.json(report);
    }

    if (rejectIfNoMongoInServerless(res)) return;

    const db = getJsonDb();
    const reports = Array.isArray(db.reports) ? db.reports : [];
    const report = reports.find((r) => r.id === req.params.id);
    if (!report) return res.status(404).json({ error: 'Report not found' });
    return res.json(report);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/reports
router.post('/', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;

    const {
      clientName,
      clientId = '',
      clientLogo = '',
      reportMonth,
      reportTitle,
      executiveSummaryTitle,
      executiveSummaryText,
      sections = [],
      thankYouTitle = 'THANK YOU',
    } = req.body;

    if (!clientName || !clientName.trim()) {
      return res.status(400).json({ error: 'Client name is required.' });
    }

    const now = new Date();
    const month = (reportMonth || now.toLocaleString('en-US', { month: 'long', year: 'numeric' })).trim();
    const id = `rep-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const finalTitle = reportTitle || `${clientName.toUpperCase()} MONTHLY REPORT`;
    const finalSummaryTitle = executiveSummaryTitle || `Social Media Report – ${month}`;
    const finalSummaryText = executiveSummaryText || DEFAULT_NARRATIVE_TEXT;

    const newReport = {
      id,
      clientId,
      clientName: clientName.trim(),
      clientLogo,
      reportMonth: month,
      reportTitle: finalTitle,
      executiveSummaryTitle: finalSummaryTitle,
      executiveSummaryText: finalSummaryText,
      sections: Array.isArray(sections) ? sections : [],
      thankYouTitle,
      status: 'finalized',
      theme: {
        coverBackground: 'dark_gradient',
        pageBackground: '#FAF7F2',
        primaryColor: '#D60000',
        textColor: '#1A1A1A',
      },
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    if (isMongoConnected()) {
      try {
        const doc = new ClientReport(newReport);
        await doc.save();
        return res.status(201).json(doc);
      } catch (err) {
        return sendMongoError(res, err);
      }
    }

    saveJsonDb((db) => {
      if (!Array.isArray(db.reports)) db.reports = [];
      db.reports.unshift(newReport);
      return db;
    });

    return res.status(201).json(newReport);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to create report: ' + err.message });
  }
});

// PUT /api/reports/:id
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;

    const body = stripImmutableFields(req.body);
    body.updatedAt = new Date().toISOString();

    if (isMongoConnected()) {
      try {
        const updatedDoc = await ClientReport.findOneAndUpdate(
          { id: req.params.id },
          { $set: body },
          { new: true }
        );
        if (!updatedDoc) return res.status(404).json({ error: 'Report not found' });
        return res.json(updatedDoc);
      } catch (err) {
        return sendMongoError(res, err);
      }
    }

    let updated = null;
    saveJsonDb((db) => {
      if (!Array.isArray(db.reports)) db.reports = [];
      const idx = db.reports.findIndex((r) => r.id === req.params.id);
      if (idx !== -1) {
        db.reports[idx] = { ...db.reports[idx], ...body };
        updated = db.reports[idx];
      }
      return db;
    });

    if (!updated) return res.status(404).json({ error: 'Report not found' });
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update report: ' + err.message });
  }
});

// DELETE /api/reports/:id
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;

    if (isMongoConnected()) {
      const deleted = await ClientReport.findOneAndDelete({ id: req.params.id });
      if (!deleted) return res.status(404).json({ error: 'Report not found' });
      return res.json({ success: true, message: 'Report deleted successfully' });
    }

    saveJsonDb((db) => {
      if (!Array.isArray(db.reports)) db.reports = [];
      db.reports = db.reports.filter((r) => r.id !== req.params.id);
      return db;
    });

    return res.json({ success: true, message: 'Report deleted successfully' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/reports/sync-tasks (Compile designer-submitted & admin-approved tasks into per-client reports)
router.post('/sync-tasks', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;

    const { clientName = '', reportMonth = '', syncAll = false } = req.body || {};
    const filterBySingleClient = Boolean(clientName && clientName.trim() && !syncAll);
    const filterClientKey = cleanStringKey(clientName);

    let allTasks = [];
    let allReports = [];
    let allClients = [];

    if (isMongoConnected()) {
      [allTasks, allReports, allClients] = await Promise.all([
        Task.find({ status: 'completed' }),
        ClientReport.find().sort({ updatedAt: -1 }),
        Client.find(),
      ]);
    } else {
      const db = getJsonDb();
      allTasks = (db.tasks || []).filter((t) => t.status === 'completed');
      allReports = db.reports || [];
      allClients = db.clients || [];
    }

    // Build lookup of valid approved designer-submitted image URLs per taskId
    const approvedByTaskId = new Map();
    const eligibleTasks = [];

    allTasks.forEach((t) => {
      const { files, approvedSubmission } = extractApprovedDesignerDeliverables(t);
      if (files.length === 0 || !approvedSubmission) return;

      approvedByTaskId.set(
        t.id,
        new Set(files.map((f) => f.url))
      );

      if (filterBySingleClient) {
        const clientObj = findMatchingClient(allClients, t.client);
        const tClientName = (clientObj && clientObj.name) || t.client || '';
        const tKey = cleanStringKey(tClientName);
        const rawTKey = cleanStringKey(t.client);
        if (tKey !== filterClientKey && rawTKey !== filterClientKey) {
          return;
        }
      }

      eligibleTasks.push({ task: t, files, approvedSubmission });
    });

    // Clean out any stale task-linked items that are no longer approved designer deliverables
    const touchedReports = new Set();
    const pruneReportInvalidTaskItems = (report) => {
      if (!report || !Array.isArray(report.sections)) return false;
      let modified = false;
      report.sections.forEach((sec) => {
        if (!Array.isArray(sec.items)) return;
        const beforeLen = sec.items.length;
        sec.items = sec.items.filter((item) => {
          if (!item || !item.taskId) return true; // Keep manually uploaded items
          const validUrls = approvedByTaskId.get(item.taskId);
          return Boolean(validUrls && validUrls.has(item.imageUrl));
        });
        if (sec.items.length !== beforeLen) modified = true;
      });
      const beforeSecLen = report.sections.length;
      report.sections = report.sections.filter((sec) => Array.isArray(sec.items) && sec.items.length > 0);
      if (report.sections.length !== beforeSecLen) modified = true;
      return modified;
    };

    allReports.forEach((r) => {
      if (pruneReportInvalidTaskItems(r)) {
        touchedReports.add(r);
      }
    });

    // Group eligible approved tasks by client & month, creating a separate report per client
    const syncedReports = [];
    for (const { task, files, approvedSubmission } of eligibleTasks) {
      const rawClientName = (task.client || '').trim();
      if (!rawClientName) continue;

      const clientObj = findMatchingClient(allClients, rawClientName);
      const canonicalClientName = (clientObj && clientObj.name) || rawClientName.toUpperCase();
      const canonicalClientId = (clientObj && (clientObj.id || (clientObj._id ? String(clientObj._id) : ''))) || '';
      const canonicalClientLogo = (clientObj && clientObj.logo) || '';

      const month =
        (filterBySingleClient && reportMonth) ||
        formatReportMonth(approvedSubmission.reviewedAt || approvedSubmission.submittedAt || new Date().toISOString());

      let report = allReports.find((r) =>
        isMatchingReportForClientAndMonth(r, {
          clientId: canonicalClientId,
          clientName: canonicalClientName,
          reportMonth: month,
        })
      );

      if (!report) {
        const base = createBaseReport({
          clientId: canonicalClientId,
          clientName: canonicalClientName,
          clientLogo: canonicalClientLogo,
          reportMonth: month,
        });
        report = isMongoConnected() ? new ClientReport(base) : base;
        allReports.unshift(report);
        touchedReports.add(report);
      }

      if (canonicalClientLogo && !report.clientLogo) {
        report.clientLogo = canonicalClientLogo;
        touchedReports.add(report);
      }
      if (canonicalClientId && !report.clientId) {
        report.clientId = canonicalClientId;
        touchedReports.add(report);
      }

      if (appendTaskDeliverablesToReport(report, task, files, approvedSubmission)) {
        touchedReports.add(report);
      }
      if (!syncedReports.includes(report)) {
        syncedReports.push(report);
      }
    }

    if (isMongoConnected()) {
      for (const rep of touchedReports) {
        await rep.save();
      }
    } else {
      const nowIso = new Date().toISOString();
      touchedReports.forEach((rep) => {
        rep.updatedAt = nowIso;
      });
      saveJsonDb((db) => {
        db.reports = allReports;
        return db;
      });
    }

    const primaryReport =
      syncedReports[0] ||
      (filterBySingleClient
        ? allReports.find((r) =>
            isMatchingReportForClientAndMonth(r, {
              clientName,
              reportMonth,
            })
          )
        : allReports[0]) ||
      null;

    return res.json({
      success: true,
      syncedCount: syncedReports.length,
      taskCount: eligibleTasks.length,
      report: primaryReport,
      reports: syncedReports,
      message:
        eligibleTasks.length > 0
          ? `Synced ${eligibleTasks.length} approved designer work(s) across ${syncedReports.length} client report(s).`
          : 'No approved designer-submitted deliverables found to sync.',
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to sync tasks: ' + err.message });
  }
});

module.exports = router;
