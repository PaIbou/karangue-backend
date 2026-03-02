// models/DocumentRequest.js
const mongoose = require('mongoose');

const DocumentRequestSchema = new mongoose.Schema({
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
  documentType: {
    type: String,
    enum: ['prescription', 'medical_report', 'lab_results', 'imaging', 'consultation', 'certificate', 'other'],
    required: true
  },
  title: {
    type: String,
    required: true,
    trim: true
  },
  description: {
    type: String,
    trim: true
  },
  urgency: {
    type: String,
    enum: ['low', 'normal', 'high', 'urgent'],
    default: 'normal'
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'completed'],
    default: 'pending'
  },
  responseMessage: {
    type: String,
    trim: true
  },
  respondedAt: {
    type: Date
  },
  completedDocument: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Document'
  },
  completedAt: {
    type: Date
  }
}, {
  timestamps: true
});

// Index pour des recherches rapides
DocumentRequestSchema.index({ patient: 1, status: 1 });
DocumentRequestSchema.index({ doctor: 1, status: 1 });
DocumentRequestSchema.index({ createdAt: -1 });

// Méthode pour approuver une demande
DocumentRequestSchema.methods.approve = function(message) {
  this.status = 'approved';
  this.responseMessage = message;
  this.respondedAt = new Date();
  return this.save();
};

// Méthode pour rejeter une demande
DocumentRequestSchema.methods.reject = function(message) {
  this.status = 'rejected';
  this.responseMessage = message;
  this.respondedAt = new Date();
  return this.save();
};

// Méthode pour marquer comme complétée
DocumentRequestSchema.methods.complete = function(documentId) {
  this.status = 'completed';
  this.completedDocument = documentId;
  this.completedAt = new Date();
  return this.save();
};

module.exports = mongoose.model('DocumentRequest', DocumentRequestSchema);