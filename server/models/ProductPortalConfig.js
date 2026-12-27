const mongoose = require('mongoose');

const ProductPortalConfigSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'default', unique: true, index: true },
    brandName: { type: String, default: 'SKT Branding', trim: true },
    brandMonogram: { type: String, default: 'S', trim: true },
    brandLogoUrl: { type: String, default: '', trim: true },
    pageTitle: { type: String, default: 'Upload Your Product Details', trim: true },
    pageSubtitle: {
      type: String,
      default: 'Upload product photos, HEIC images, PDF brochures, and videos along with your contact details.',
      trim: true,
    },
    welcomeNote: {
      type: String,
      default: 'Accepted formats: JPG, JPEG, PNG, WEBP, GIF, HEIC, HEIF, PDF, and Videos (MP4, MOV, WEBM, MKV, AVI).',
      trim: true,
    },
    footerText: {
      type: String,
      default: 'All uploaded files are private and reviewed exclusively by the SKT Branding admin team.',
      trim: true,
    },
    accentColor: { type: String, default: '#DC2626', trim: true },
    showCategoryField: { type: Boolean, default: true },
    allowMultipleFiles: { type: Boolean, default: true },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('ProductPortalConfig', ProductPortalConfigSchema);
