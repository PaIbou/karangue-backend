// models/User.js
const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const userSchema = new Schema({
  firstname: {
    type: String,
    required: true,
    trim: true,
  },
  lastname: {
    type: String,
    required: true,
    trim: true,
  },
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
  },
  password: {
    type: String,
    required: true,
  },
  userType: {
    type: String,
    enum: ['patient', 'medecin', 'admin'], 
    required: true,
  },

  speciality: {
    type: String,
    trim: true,
    required: function() {
      return this.userType === 'medecin';
    },
  },

  // =======================================================
  // NOUVEAUX CHAMPS POUR LE PROFIL PATIENT
  // =======================================================
  address: {
    type: String,
    trim: true,
  },
  phone: {
    type: String,
    trim: true,
  },
  weight: {
    type: Number, // En kilogrammes
  },
  dateOfBirth: {
    type: Date,
  },
  bloodType: {
    type: String,
    enum: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Inconnu', null],
  },
  medicalHistoryNotes: { 
    type: String, // Pour "autres infos necessaires aux medecins"
    trim: true,
  },
  // =======================================================

  createdAt: {
    type: Date,
    default: Date.now,
  },

  suspended: {
    type: Boolean,
    default: false,
  },

  // ✅ Champs de suspension — date et raison interne (usage admin uniquement)
  suspendedAt: {
    type: Date,
    default: null,
  },
  suspensionReason: {
    type: String,
    trim: true,
    default: '',
  },

  // =====================================================
  // ✅ VÉRIFICATION EMAIL
  // =====================================================
  emailVerified: {
    type: Boolean,
    default: false,
  },
  verificationToken: {
    type: String,
    default: null,
  },
  verificationTokenExpiry: {
    type: Date,
    default: null,
  },

  // =====================================================
  // ✅ RÉINITIALISATION MOT DE PASSE
  // =====================================================
  resetToken: {
    type: String,
    default: null,
  },
  resetTokenExpiry: {
    type: Date,
    default: null,
  },
});

const User = mongoose.model('User', userSchema);
module.exports = User;