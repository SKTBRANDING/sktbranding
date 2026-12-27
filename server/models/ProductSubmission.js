const mongoose = require('mongoose');

const ProductUploadFileSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    url: { type: String, required: true },
    kind: { type: String, enum: ['image', 'heic', 'pdf', 'video', 'other'], default: 'image' },
    mime: { type: String, default: 'application/octet-stream' },
    ext: { type: String, default: '' },
    size: { type: Number, default: 0 },
    storage: { type: String, default: 'cloudinary' },
    publicId: { type: String, default: '' },
    uploadedAt: { type: String, default: () => new Date().toISOString() },
  },
  { _id: false }
);

const ProductSubmissionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    productName: { type: String, required: true, trim: true, index: true },
    productNumber: { type: String, default: '', trim: true, index: true },
    clientName: { type: String, default: '', trim: true, index: true },
    clientPhone: { type: String, default: '', trim: true, index: true },
    category: { type: String, default: '', trim: true },
    details: { type: String, default: '', trim: true },
    status: {
      type: String,
      enum: ['New', 'In Review', 'Approved', 'Completed'],
      default: 'New',
      index: true,
    },
    files: { type: [ProductUploadFileSchema], default: [] },
    submittedByUserId: { type: String, default: '', index: true },
    submittedByUsername: { type: String, default: '' },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('ProductSubmission', ProductSubmissionSchema);
