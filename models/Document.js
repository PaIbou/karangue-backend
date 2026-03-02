// models/Document.js
const mongoose = require('mongoose');

const DocumentSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true
  },
  description: {
    type: String,
    trim: true
  },
  filePath: {
    type: String,
    required: true
  },
  fileName: {
    type: String,
    required: true
  },
  fileSize: {
    type: Number,
    required: true
  },
  fileType: {
    type: String,
    required: true
  },
  type: {
    type: String,
    enum: ['prescription', 'medical_report', 'lab_results', 'imaging', 'consultation', 'other'],
    default: 'other'
  },
  confidentiality: {
    type: String,
    enum: ['public', 'normal', 'confidential', 'secret'],
    default: 'normal'
  },
  patient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  doctor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  uploadedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  uploadedByType: {
    type: String,
    enum: ['patient', 'medecin']
  },
  tags: [{
    type: String,
    trim: true
  }],
  metadata: {
    type: Map,
    of: String
  },
  isArchived: {
    type: Boolean,
    default: false
  },
  archivedAt: {
    type: Date
  }
}, {
  timestamps: true
});

// Index pour des recherches rapides
DocumentSchema.index({ patient: 1, createdAt: -1 });
DocumentSchema.index({ doctor: 1, type: 1 });
DocumentSchema.index({ confidentiality: 1 });
DocumentSchema.index({ tags: 1 });

// Méthode virtuelle pour l'URL de téléchargement
DocumentSchema.virtual('downloadUrl').get(function() {
  return `/uploads/documents/${this._id}/${this.fileName}`;
});

// Méthode pour archiver un document
DocumentSchema.methods.archive = function() {
  this.isArchived = true;
  this.archivedAt = new Date();
  return this.save();
};

// Méthode pour restaurer un document
DocumentSchema.methods.restore = function() {
  this.isArchived = false;
  this.archivedAt = null;
  return this.save();
};

module.exports = mongoose.model('Document', DocumentSchema);