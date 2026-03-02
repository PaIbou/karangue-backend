// models/Prescription.js - VERSION CORRIGÉE
const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const prescriptionSchema = new Schema({
  prescriptionNumber: {
    type: String,
    unique: true,
    sparse: true // ✅ PERMET LES VALEURS NULL SANS CONFLIT
  },
  doctor: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  patient: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  medications: [{
    name: {
      type: String,
      required: true
    },
    dosage: {
      type: String,
      required: true
    },
    frequency: {
      type: String,
      required: true
    },
    duration: {
      type: String,
      required: true
    },
    instructions: {
      type: String
    }
  }],
  instructions: {
    type: String,
    trim: true
  },
  diagnosis: {
    type: String,
    trim: true
  },
  status: {
    type: String,
    enum: ['draft', 'issued', 'cancelled'],
    default: 'draft'
  },
  issuedAt: {
    type: Date
  },
  expiresAt: {
    type: Date
  },
  digitalSignature: {
    doctorName: String,
    licenseNumber: String,
    signedAt: Date
  }
}, {
  timestamps: true
});

// ✅ GÉNÉRER UN NUMÉRO D'ORDONNANCE AUTOMATIQUE AVANT SAUVEGARDE
prescriptionSchema.pre('save', async function(next) {
  if (this.isNew && !this.prescriptionNumber) {
    const count = await mongoose.model('Prescription').countDocuments();
    this.prescriptionNumber = `RX-${Date.now()}-${count + 1}`;
  }
  next();
});

const Prescription = mongoose.model('Prescription', prescriptionSchema);
module.exports = Prescription;