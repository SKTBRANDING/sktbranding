const express = require('express');
const router = express.Router();
const Content = require('../models/Content');
const { requireAdmin } = require('../middleware/auth');
const {
  isMongoConnected,
  rejectIfNoMongoInServerless,
  stripImmutableFields,
  sendMongoError,
  getJsonDb,
  saveJsonDb,
} = require('../utils/dbFallback');

// GET /api/content
router.get('/', async (req, res) => {
  try {
    if (isMongoConnected()) {
      const content = await Content.findOne();
      if (content) return res.json(content);
    }
    const db = getJsonDb();
    return res.json(db.content || {});
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/content
router.put('/', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;

    if (isMongoConnected()) {
      try {
        const cleanBody = stripImmutableFields(req.body);
        let content = await Content.findOne();
        if (!content) {
          content = new Content(cleanBody);
        } else {
          Object.assign(content, cleanBody);
        }
        await content.save();
        return res.json(content);
      } catch (e) {
        return sendMongoError(res, e);
      }
    }

    let updated = null;
    saveJsonDb((db) => {
      db.content = { ...(db.content || {}), ...req.body };
      updated = db.content;
      return db;
    });

    return res.json(updated || req.body);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
