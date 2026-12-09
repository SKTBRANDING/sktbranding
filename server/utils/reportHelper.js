const crypto = require('crypto');

const DEFAULT_NARRATIVE_TEXT = `We take immense pride in presenting the comprehensive visual deliverables and creative campaign progress executed across this billing cycle. Every assignment was strategically developed to elevate brand recall, reinforce market authority, and drive targeted consumer engagement across digital touchpoints.

Our creative trajectory continues to prioritize strategic visual direction, coherent brand aesthetics, and maximum campaign resonance. Consistent aesthetics and high-fidelity typography selections across all creative formats have solidified an unmistakable and polished visual identity. Visual cohesion is paramount in capturing consumer mindshare, and this month's execution guarantees prominent standing against regional competition.

Through strategic communication architecture, high-impact poster storytelling, and meticulously crafted promotional collateral, we maintained consistent brand visibility and premium market positioning. Every visual asset was engineered to resonate with core demographics, supporting measurable brand growth and sustained customer loyalty.

Moving forward, our studio remains committed to introducing progressive creative assets, refined brand collateral, and forward-looking visual strategies that command lasting attention across every digital and retail medium.`;

function cleanStringKey(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchReportSectionFromText(text) {
  const value = String(text || '').trim().toLowerCase();
  if (!value) return '';
  if (/carousel|slide/i.test(value)) return 'CAROUSEL DESIGN';
  if (/poster/i.test(value)) return 'POSTER DESIGN';
  if (/sticker|rate/i.test(value)) return 'RATE STICKER';
  if (/menu|card/i.test(value)) return 'MENU CARD DESIGN';
  if (/growth|metric|analytic/i.test(value)) return 'SOCIAL MEDIA GROWTH';
  if (/video|motion|reel|animation/i.test(value)) return 'VIDEO & MOTION DELIVERABLES';
  if (/logo|monogram|icon/i.test(value)) return 'LOGO DESIGN & MONOGRAM';
  if (/brand|identity|guideline/i.test(value)) return 'BRAND IDENTITY & GUIDELINES';
  if (/packag|label|box/i.test(value)) return 'PACKAGING & LABEL DESIGN';
  if (/brochure|catalog|lookbook|print|flyer/i.test(value)) return 'BROCHURE & PRINT DESIGN';
  if (/3d|mockup|model/i.test(value)) return '3D MODELING & MOCKUPS';
  if (/web|ui|website/i.test(value)) return 'WEBSITE & UI DESIGN';
  if (/social|creative|banner/i.test(value)) return 'SOCIAL MEDIA CREATIVES';
  return '';
}

function isGenericCategory(category) {
  const value = String(category || '').trim().toLowerCase();
  return !value || /^(custom|custom design service|social media post & creatives|social media|design deliverables)$/i.test(value);
}

/**
 * Resolves the report section title for a deliverable.
 * Prioritizes explicit workCategory/serviceCategory (e.g. Carousel Design, Poster Design),
 * while inspecting title/workSummary when the category is generic.
 */
function getReportSectionName(category, title, workSummary) {
  const catStr = String(category || '').trim();
  const detailCombined = `${title || ''} ${workSummary || ''}`.trim();

  if (!isGenericCategory(catStr)) {
    const matchedCat = matchReportSectionFromText(catStr);
    if (matchedCat) return matchedCat;
    return catStr.toUpperCase();
  }

  const matchedDetail = matchReportSectionFromText(detailCombined);
  if (matchedDetail) return matchedDetail;

  const matchedCat = matchReportSectionFromText(catStr);
  if (matchedCat) return matchedCat;

  return (catStr || title || 'CREATIVE DELIVERABLES').toUpperCase().trim();
}

/**
 * Resolves standardized service name for billing & rate matching.
 */
function getBillingServiceName(category, title) {
  const catStr = String(category || '').trim();
  const detailStr = String(title || '').trim();

  const matchBilling = (text) => {
    if (!text) return '';
    if (/carousel|slide/i.test(text)) return 'CAROUSEL DESIGN';
    if (/poster/i.test(text)) return 'POSTER DESIGN';
    if (/video|motion|reel|animation/i.test(text)) return 'VIDEO / MOTION GRAPHICS';
    if (/logo|monogram|icon/i.test(text)) return 'LOGO DESIGN & MONOGRAM';
    if (/brand|identity|guideline/i.test(text)) return 'BRAND IDENTITY & GUIDELINES';
    if (/packag|label|box/i.test(text)) return 'PACKAGING & LABEL DESIGN';
    if (/brochure|catalog|lookbook|print|flyer/i.test(text)) return 'BROCHURE & PRINT DESIGN';
    if (/social|creative|banner/i.test(text)) return 'SOCIAL MEDIA POST & CREATIVES';
    return '';
  };

  if (!isGenericCategory(catStr)) {
    const m = matchBilling(catStr);
    if (m) return m;
    return catStr.toUpperCase();
  }

  const fromTitle = matchBilling(detailStr);
  if (fromTitle) return fromTitle;

  const fromCat = matchBilling(catStr);
  if (fromCat) return fromCat;

  return (catStr || detailStr || 'CREATIVE DELIVERABLE').toUpperCase().trim();
}

function isVisualDeliverableFile(file) {
  if (!file || !file.url) return false;
  if (file.category === 'image') return true;
  if (file.type && String(file.type).toLowerCase().includes('image')) return true;
  if (file.mimeType && String(file.mimeType).toLowerCase().includes('image')) return true;
  return /\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i.test(String(file.url));
}

/**
 * Extracts ONLY designer-submitted AND admin-approved files from a completed task.
 * Never includes admin referenceFiles or unapproved/pending submissions.
 */
function extractApprovedDesignerDeliverables(task) {
  if (!task || task.status !== 'completed') {
    return { files: [], approvedSubmission: null };
  }

  const submissions = Array.isArray(task.submissions) ? task.submissions : [];
  const approvedSubmissions = submissions.filter((sub) => sub && sub.reviewStatus === 'approved');
  if (approvedSubmissions.length === 0) {
    return { files: [], approvedSubmission: null };
  }

  const latestApproved = approvedSubmissions[0];
  const seenUrls = new Set();
  const files = [];

  approvedSubmissions.forEach((sub) => {
    const subFiles = Array.isArray(sub.files) ? sub.files : [];
    subFiles.forEach((f) => {
      if (isVisualDeliverableFile(f) && !seenUrls.has(f.url)) {
        seenUrls.add(f.url);
        files.push(f);
      }
    });
  });

  return { files, approvedSubmission: latestApproved };
}

function findMatchingClient(clients, rawClientName, rawClientId) {
  if (!Array.isArray(clients) || clients.length === 0) return null;
  if (rawClientId) {
    const byId = clients.find((c) => c.id === rawClientId || (c._id && String(c._id) === String(rawClientId)));
    if (byId) return byId;
  }

  const rawKey = cleanStringKey(rawClientName);
  if (!rawKey) return null;

  return (
    clients.find((c) => {
      const cKey = cleanStringKey(c.name);
      const compKey = cleanStringKey(c.company);
      return cKey === rawKey || (compKey && compKey === rawKey);
    }) || null
  );
}

function formatReportMonth(dateInput) {
  const parsed = dateInput ? new Date(dateInput) : new Date();
  const validDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return validDate.toLocaleString('en-US', { month: 'long', year: 'numeric' });
}

function createBaseReport({ clientId, clientName, clientLogo, reportMonth }) {
  const nowIso = new Date().toISOString();
  return {
    id: `rep-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
    clientId: clientId || '',
    clientName: String(clientName || '').trim(),
    clientLogo: clientLogo || '',
    reportMonth,
    reportTitle: `${String(clientName || '').trim().toUpperCase()} MONTHLY REPORT`,
    executiveSummaryTitle: `Social Media Report – ${reportMonth}`,
    executiveSummaryText: DEFAULT_NARRATIVE_TEXT,
    sections: [],
    thankYouTitle: 'THANK YOU',
    status: 'finalized',
    theme: {
      coverBackground: 'dark_gradient',
      pageBackground: '#FAF7F2',
      primaryColor: '#D60000',
      textColor: '#1A1A1A',
    },
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function isMatchingReportForClientAndMonth(report, { clientId, clientName, reportMonth }) {
  if (!report) return false;
  const targetClientKey = cleanStringKey(clientName);
  const reportClientKey = cleanStringKey(report.clientName);

  const clientMatches =
    (clientId && report.clientId && report.clientId === clientId) ||
    (targetClientKey && reportClientKey === targetClientKey);

  if (!clientMatches) return false;

  if (reportMonth) {
    return cleanStringKey(report.reportMonth) === cleanStringKey(reportMonth);
  }
  return true;
}

function appendTaskDeliverablesToReport(report, task, files, approvedSub) {
  if (!report || !task || !Array.isArray(files) || files.length === 0) return false;
  if (!Array.isArray(report.sections)) report.sections = [];

  const category = (
    (approvedSub && approvedSub.workCategory) ||
    task.serviceCategory ||
    task.serviceName ||
    task.category ||
    'Design Deliverables'
  ).trim();
  const sectionTitle = getReportSectionName(
    category,
    task.title,
    approvedSub && approvedSub.workSummary
  );

  const newItems = files.map((f) => ({
    id: `item-${Date.now()}-${crypto.randomUUID().slice(0, 4)}`,
    taskId: task.id,
    title: task.title || sectionTitle,
    imageUrl: f.url,
    category,
    dimensions: task.dimensions || '',
  }));

  let section = report.sections.find(
    (s) => String(s.title || '').toUpperCase().trim() === sectionTitle.toUpperCase().trim()
  );

  let changed = false;
  if (section) {
    if (!Array.isArray(section.items)) section.items = [];
    newItems.forEach((newItem) => {
      if (!section.items.some((it) => it.imageUrl === newItem.imageUrl)) {
        section.items.push(newItem);
        changed = true;
      }
    });
  } else {
    report.sections.push({
      id: `sec-${Date.now()}-${crypto.randomUUID().slice(0, 4)}`,
      title: sectionTitle,
      category,
      items: newItems,
    });
    changed = true;
  }

  return changed;
}

module.exports = {
  DEFAULT_NARRATIVE_TEXT,
  cleanStringKey,
  escapeRegex,
  getReportSectionName,
  getBillingServiceName,
  isVisualDeliverableFile,
  extractApprovedDesignerDeliverables,
  findMatchingClient,
  formatReportMonth,
  createBaseReport,
  isMatchingReportForClientAndMonth,
  appendTaskDeliverablesToReport,
};
