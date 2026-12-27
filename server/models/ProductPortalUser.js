const mongoose = require('mongoose');

const ProductPortalUserSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    username: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    displayName: { type: String, default: '', trim: true },
    passwordHash: { type: String, required: true },
    logoUrl: { type: String, default: '', trim: true },
    active: { type: Boolean, default: true },
    notes: { type: String, default: '', trim: true },
    lastLoginAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('ProductPortalUser', ProductPortalUserSchema);
