const express = require('express');
const router = express.Router();
const Setting = require('../models/Setting');
const { requireAdmin } = require('../middleware/auth');
const {
  isMongoConnected,
  rejectIfNoMongoInServerless,
  stripImmutableFields,
  sendMongoError,
  getJsonDb,
  saveJsonDb,
} = require('../utils/dbFallback');

// GET /api/settings
router.get('/', async (req, res) => {
  try {
    if (isMongoConnected()) {
      const setting = await Setting.findOne();
      if (setting) return res.json(setting);
    }
    const db = getJsonDb();
    return res.json(db.settings || {});
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/settings
router.put('/', requireAdmin, async (req, res) => {
  try {
    if (rejectIfNoMongoInServerless(res)) return;

    if (isMongoConnected()) {
      try {
        const cleanBody = stripImmutableFields(req.body);
        let setting = await Setting.findOne();
        if (!setting) {
          setting = new Setting(cleanBody);
        } else {
          Object.assign(setting, cleanBody);
        }
        await setting.save();
        return res.json(setting);
      } catch (e) {
        return sendMongoError(res, e);
      }
    }

    let updated = null;
    saveJsonDb((db) => {
      db.settings = { ...(db.settings || {}), ...req.body };
      updated = db.settings;
      return db;
    });

    return res.json(updated || req.body);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
