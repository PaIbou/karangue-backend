// models/Patient.js - VERSION COMPLÈTE AVEC VACCINATIONS ET PRESCRIPTION ID
// MODIFICATION: gender rendu non requis (required: false)
// AJOUT: sparse: true sur le champ user pour résoudre l'erreur E11000
'use strict';

const mongoose = require('mongoose');
const Schema = mongoose.Schema;

// =====================================================
// 1. SOUS-SCHÉMAS EXISTANTS (CONSERVÉS) AVEC PRESCRIPTION ID
// =====================================================

const medicalHistoryEntrySchema = new Schema({
  date: { type: Date, required: true, default: Date.now },
  type: { type: String, enum: ['consultation', 'hospitalisation', 'chirurgie', 'vaccination', 'examen', 'traitement', 'allergie', 'diagnostic', 'suivi', 'autre'], required: true },
  title: { type: String, required: true, trim: true, maxlength: 200 },
  description: { type: String, trim: true, maxlength: 2000 },
  doctor: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  documents: [{ 
    name: { type: String, required: true, maxlength: 100 },
    url: { type: String, required: true, maxlength: 500 },
    uploadedAt: { type: Date, default: Date.now } 
  }],
  severity: { type: String, enum: ['faible', 'modérée', 'élevée', 'critique'], default: 'modérée' },
  location: { type: String, trim: true, maxlength: 100 }
}, { timestamps: true, _id: true });

const allergySchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  type: { type: String, enum: ['médicament', 'aliment', 'environnement', 'insecte', 'latex', 'autre'], required: true },
  severity: { type: String, enum: ['légère', 'modérée', 'sévère', 'anaphylaxie'], default: 'modérée' },
  symptoms: { type: String, trim: true, maxlength: 500 },
  diagnosedDate: { type: Date, default: Date.now },
  notes: { type: String, trim: true, maxlength: 1000 },
  reactionTime: { type: String, enum: ['immédiate', 'retardée', 'les deux'], default: 'immédiate' }
}, { timestamps: true, _id: true });

const currentTreatmentSchema = new Schema({
  medicationName: { type: String, required: true, trim: true, maxlength: 100 },
  genericName: { type: String, trim: true, maxlength: 100 },
  dosage: { type: String, required: true, trim: true, maxlength: 50 },
  frequency: { type: String, required: true, trim: true, maxlength: 50 },
  route: { type: String, enum: ['orale', 'intraveineuse', 'intramusculaire', 'sous-cutanée', 'topique', 'inhalée', 'autre'], default: 'orale' },
  startDate: { type: Date, required: true, default: Date.now },
  endDate: { type: Date },
  prescribedBy: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  prescriptionId: { type: Schema.Types.ObjectId, ref: 'Prescription', index: true },
  reason: { type: String, trim: true, maxlength: 500 },
  sideEffects: { type: String, trim: true, maxlength: 1000 },
  instructions: { type: String, trim: true, maxlength: 1000 },
  active: { type: Boolean, default: true },

  // NOUVEAUX CHAMPS POUR LE SUIVI MÉDICAL
  statusReason: { 
    type: String, 
    trim: true, 
    maxlength: 500
  },
  
  medicalNotes: [{
    date: { type: Date, required: true, default: Date.now },
    note: { type: String, required: true, trim: true, maxlength: 2000 },
    addedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
  }],
  
  extensions: [{
    date: { type: Date, required: true, default: Date.now },
    previousEndDate: { type: Date },
    newEndDate: { type: Date, required: true },
    reason: { type: String, trim: true, maxlength: 500 },
    extendedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
  }]

}, { timestamps: true, _id: true });

const vaccinationSchema = new Schema({
  vaccineName: { type: String, required: true, trim: true, maxlength: 100 },
  date: { type: Date, required: true, default: Date.now },
  lotNumber: { type: String, trim: true, maxlength: 50 },
  administeredBy: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  nextDueDate: { type: Date },
  location: { type: String, trim: true, maxlength: 100 },
  reactions: { type: String, trim: true, maxlength: 500 },
  brand: { type: String, trim: true, maxlength: 100 },
  // Nouveaux champs étendus
  vaccineType: { type: String, trim: true, maxlength: 100 },
  doseNumber: { type: Number, min: 1, max: 10, default: 1 },
  totalDoses: { type: Number, min: 1, max: 10, default: 1 },
  category: { type: String, enum: ['OBLIGATOIRE', 'RECOMMANDÉ', 'OPTIONNEL'], default: 'RECOMMANDÉ' },
  isMandatory: { type: Boolean, default: false },
  administeredByName: { type: String, trim: true, maxlength: 100, default: 'Professionnel de santé' },
  administrationRoute: { type: String, enum: ['orale', 'intramusculaire', 'sous-cutanée', 'intradermique', 'intranasale', 'autre'], default: 'intramusculaire' },
  administrationLocation: { type: String, trim: true, maxlength: 200 },
  validityYears: { type: Number, min: 1, max: 100, default: 10 },
  reaction: { type: String, enum: ['Aucune', 'Légère', 'Modérée', 'Sévère'], default: 'Aucune' },
  reactionNotes: { type: String, trim: true, maxlength: 1000 },
  notes: { type: String, trim: true, maxlength: 2000 }
}, { timestamps: true, _id: true });

const communicationPreferencesSchema = new Schema({
  preferredMethod: { type: String, enum: ['email', 'sms', 'app', 'téléphone', 'courrier'], default: 'email' },
  consentSMS: { type: Boolean, default: false },
  consentEmail: { type: Boolean, default: true },
  consentAppNotifications: { type: Boolean, default: true },
  timezone: { type: String, default: 'Europe/Paris', maxlength: 50 },
  appointmentReminderHours: { type: Number, min: 1, max: 168, default: 24 },
  language: { type: String, enum: ['fr', 'en', 'es', 'de', 'ar', 'autre'], default: 'fr' },
  accessibilityNeeds: { type: String, trim: true, maxlength: 500 }
}, { timestamps: true, _id: true });

const healthInsuranceSchema = new Schema({
  insuranceCompany: { type: String, trim: true, maxlength: 100 },
  policyNumber: { type: String, trim: true, maxlength: 50 },
  primaryHolder: {
    name: { type: String, trim: true, maxlength: 100 },
    relationship: { type: String, enum: ['titulaire', 'conjoint', 'enfant', 'autre'], default: 'titulaire' }
  },
  coverage: { type: String, enum: ['tiers payant', 'avance de frais', 'mixte'], default: 'tiers payant' },
  mutuelleNumber: { type: String, trim: true, maxlength: 50 },
  mutuelleCompany: { type: String, trim: true, maxlength: 100 },
  carteVitale: {
    hasCard: { type: Boolean, default: false },
    cardNumber: { type: String, trim: true, maxlength: 19 }
  },
  validityDate: { type: Date },
  notes: { type: String, trim: true, maxlength: 500 }
}, { timestamps: true, _id: true });

const advanceDirectivesSchema = new Schema({
  hasAdvanceDirectives: { type: Boolean, default: false },
  directivesDocument: {
    url: { type: String, maxlength: 500 },
    uploadedAt: { type: Date },
    verified: { type: Boolean, default: false }
  },
  trustedPerson: {
    name: { type: String, trim: true, maxlength: 100 },
    relationship: { type: String, trim: true, maxlength: 50 },
    phone: { type: String, trim: true, maxlength: 20 },
    email: { type: String, trim: true, maxlength: 100 }
  },
  organDonor: { type: String, enum: ['oui', 'non', 'indécis', 'non spécifié'], default: 'non spécifié' },
  lastReviewed: { type: Date, default: Date.now },
  notes: { type: String, trim: true, maxlength: 1000 }
}, { timestamps: true, _id: true });

// =====================================================
// 2. SCHÉMA DES SIGNES VITAUX (CRITIQUE POUR PERSISTANCE)
// =====================================================

const vitalSignSchema = new Schema({
  date: { 
    type: Date, 
    required: true, 
    default: Date.now,
    index: true
  },
  
  // Tension artérielle
  bloodPressure: {
    systolic: { 
      type: Number, 
      min: 40, 
      max: 300,
      set: v => Math.round(v * 10) / 10
    },
    diastolic: { 
      type: Number, 
      min: 20, 
      max: 200,
      set: v => Math.round(v * 10) / 10
    }
  },
  
  // Champs vitaux
  heartRate: { 
    type: Number, 
    min: 20, 
    max: 300,
    set: v => Math.round(v)
  },
  
  temperature: { 
    type: Number, 
    min: 30, 
    max: 45,
    set: v => Math.round(v * 10) / 10
  },
  
  weight: { 
    type: Number, 
    min: 0.5, 
    max: 300,
    set: v => Math.round(v * 10) / 10
  },
  
  height: { 
    type: Number, 
    min: 30, 
    max: 250,
    set: v => Math.round(v)
  },
  
  // BMI CALCULÉ AUTOMATIQUEMENT
  bmi: { 
    type: Number, 
    min: 10, 
    max: 80,
    set: v => Math.round(v * 10) / 10
  },
  
  oxygenSaturation: { 
    type: Number, 
    min: 70, 
    max: 100,
    set: v => Math.round(v)
  },
  
  bloodSugar: { 
    type: Number, 
    min: 0.1, 
    max: 30,
    set: v => Math.round(v * 10) / 10
  },
  
  respiratoryRate: { 
    type: Number, 
    min: 5, 
    max: 60,
    set: v => Math.round(v)
  },
  
  painLevel: { 
    type: Number, 
    min: 0, 
    max: 10, 
    default: 0,
    set: v => Math.round(v)
  },
  
  // Notes et métadonnées
  notes: { 
    type: String, 
    trim: true, 
    maxlength: 500,
    default: ''
  },
  
  recordedBy: { 
    type: Schema.Types.ObjectId, 
    ref: 'User', 
    index: true,
    required: true
  },
  
  recordedByName: { 
    type: String, 
    trim: true, 
    maxlength: 100,
    default: 'Utilisateur'
  },
  
  // Timestamps
  createdAt: { 
    type: Date, 
    default: Date.now,
    index: true
  },
  
  updatedAt: { 
    type: Date, 
    default: Date.now 
  }
}, {
  _id: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// =====================================================
// 3. SCHÉMA PRINCIPAL DU PATIENT
// =====================================================

const patientSchema = new Schema({
  // Référence utilisateur
  user: { 
    type: Schema.Types.ObjectId, 
    ref: 'User', 
    required: [true, 'L\'utilisateur est requis'],
    unique: true,
    sparse: true, // AJOUTÉ: résout l'erreur E11000 pour les valeurs nulles
    index: true
  },

  // Informations de base
  gender: { 
    type: String, 
    required: false, // MODIFICATION: rendu optionnel
    enum: ['homme', 'femme', 'non-binaire', 'autre', 'non-spécifié'],
    default: 'non-spécifié' // Valeur par défaut ajoutée
  },
  
  // SIGNES VITAUX DIRECTS
  vitalSigns: {
    type: [vitalSignSchema],
    default: [],
    validate: {
      validator: function(v) {
        return v.length <= 1000;
      },
      message: 'Maximum 1000 relevés de signes vitaux autorisés'
    }
  },
  
  // ============ AUTRES SECTIONS ============
  
  // Préférences et assurance
  communicationPreferences: { type: communicationPreferencesSchema, default: () => ({}) },
  healthInsurance: { type: healthInsuranceSchema, default: () => ({}) },
  advanceDirectives: { type: advanceDirectivesSchema, default: () => ({}) },
  
  // Adresse
  address: {
    street: { type: String, trim: true, maxlength: 200 },
    street2: { type: String, trim: true, maxlength: 200 },
    city: { type: String, trim: true, maxlength: 100 },
    postalCode: { type: String, trim: true, maxlength: 10 },
    country: { type: String, trim: true, default: 'France', maxlength: 100 },
    coordinates: {
      latitude: { type: Number, min: -90, max: 90 },
      longitude: { type: Number, min: -180, max: 180 }
    }
  },
  
  // Contacts d'urgence
  emergencyContacts: [{
    name: { type: String, required: true, trim: true, maxlength: 100 },
    relationship: { type: String, required: true, trim: true, maxlength: 50 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    priority: { type: Number, default: 1, min: 1, max: 3 }
  }],
  
  // Collections médicales
  allergies: [allergySchema],
  medicalHistory: [medicalHistoryEntrySchema],
  currentTreatments: [currentTreatmentSchema],
  vaccinations: [vaccinationSchema],
  
  // Conditions chroniques
  chronicConditions: [{
    name: { type: String, required: true, trim: true, maxlength: 100 },
    diagnosedDate: { type: Date, default: Date.now },
    status: { type: String, enum: ['active', 'en rémission', 'guéri', 'stabilisé', 'progression'], default: 'active' },
    severity: { type: String, enum: ['faible', 'modérée', 'sévère'], default: 'modérée' },
    notes: { type: String, maxlength: 1000 }
  }],
  
  // Mode de vie
  lifestyle: {
    smoking: { type: String, enum: ['non-fumeur', 'fumeur', 'ancien fumeur'], default: 'non-fumeur' },
    alcohol: { type: String, enum: ['non-buveur', 'occasionnel', 'régulier', 'excessif', 'ancien buveur'], default: 'non-buveur' },
    diet: { type: String, enum: ['standard', 'végétarien', 'végétalien', 'sans gluten', 'sans lactose', 'autre'], default: 'standard' }
  },
  
  // Alertes médicales
  medicalAlerts: [{
    type: { type: String, enum: ['allergie', 'contre-indication', 'urgence', 'autre'], required: true },
    priority: { type: String, enum: ['faible', 'moyenne', 'élevée', 'critique'], default: 'moyenne' },
    title: { type: String, required: true, maxlength: 100 },
    description: { type: String, required: true, maxlength: 500 },
    createdAt: { type: Date, default: Date.now },
    active: { type: Boolean, default: true }
  }],
  
  // Médecin traitant
  primaryDoctor: { 
    type: Schema.Types.ObjectId, 
    ref: 'User', 
    index: true 
  },
  
  // Notes générales
  generalNotes: { type: String, trim: true, maxlength: 2000 },
  
  // Métadonnées
  lastUpdated: { 
    type: Date, 
    default: Date.now,
    index: true 
  },
  
  isActive: { 
    type: Boolean, 
    default: true, 
    index: true 
  },
  
  deletedAt: { 
    type: Date, 
    default: null 
  },
  
  deletedBy: { 
    type: Schema.Types.ObjectId, 
    ref: 'User', 
    default: null 
  }
  
}, { 
  timestamps: true,
  toJSON: { 
    virtuals: true,
    transform: function(doc, ret) {
      if (ret.vitalSigns && Array.isArray(ret.vitalSigns)) {
        ret.vitalSigns.sort((a, b) => new Date(b.date) - new Date(a.date));
      }
      if (ret.vaccinations && Array.isArray(ret.vaccinations)) {
        ret.vaccinations.sort((a, b) => new Date(b.date) - new Date(a.date));
      }
      if (ret.currentTreatments && Array.isArray(ret.currentTreatments)) {
        ret.currentTreatments.sort((a, b) => new Date(b.startDate) - new Date(a.startDate));
      }
      return ret;
    }
  },
  toObject: { 
    virtuals: true,
    transform: function(doc, ret) {
      if (ret.vitalSigns && Array.isArray(ret.vitalSigns)) {
        ret.vitalSigns.sort((a, b) => new Date(b.date) - new Date(a.date));
      }
      if (ret.vaccinations && Array.isArray(ret.vaccinations)) {
        ret.vaccinations.sort((a, b) => new Date(b.date) - new Date(a.date));
      }
      if (ret.currentTreatments && Array.isArray(ret.currentTreatments)) {
        ret.currentTreatments.sort((a, b) => new Date(b.startDate) - new Date(a.startDate));
      }
      return ret;
    }
  }
});

// =====================================================
// 4. INDEXES POUR PERFORMANCE
// =====================================================

// Index pour signes vitaux
patientSchema.index({ 'vitalSigns.date': -1 });
patientSchema.index({ 'vitalSigns.recordedBy': 1 });
patientSchema.index({ user: 1, 'vitalSigns.date': -1 });

// Index pour vaccinations
patientSchema.index({ 'vaccinations.date': -1 });
patientSchema.index({ 'vaccinations.vaccineName': 1 });
patientSchema.index({ 'vaccinations.isMandatory': 1 });
patientSchema.index({ 'vaccinations.nextDueDate': 1 });
patientSchema.index({ user: 1, 'vaccinations.date': -1 });

// Index pour allergies
patientSchema.index({ 'allergies.name': 1 });
patientSchema.index({ 'allergies.severity': 1 });

// NOUVEAUX INDEX POUR PRESCRIPTION ID
patientSchema.index({ 'currentTreatments.prescriptionId': 1 });
patientSchema.index({ user: 1, 'currentTreatments.prescriptionId': 1 });
patientSchema.index({ 'currentTreatments.active': 1, 'currentTreatments.prescriptionId': 1 });

// =====================================================
// 5. MIDDLEWARE PRE-SAVE
// =====================================================

patientSchema.pre('save', async function(next) {
  try {
    console.log(`🔍 Pre-save patient ${this._id}`);
    
    // 1. CALCUL AUTOMATIQUE DU BMI POUR LES SIGNES VITAUX
    if (this.vitalSigns && this.vitalSigns.length > 0) {
      const modifiedPaths = this.modifiedPaths ? this.modifiedPaths() : [];
      const isVitalSignsModified = modifiedPaths.some(path => 
        path.startsWith('vitalSigns') || path === 'vitalSigns'
      );
      
      if (isVitalSignsModified || this.isNew) {
        this.vitalSigns.forEach((vitalSign, index) => {
          if (vitalSign.weight && vitalSign.height && (!vitalSign.bmi || vitalSign.bmi <= 0)) {
            const heightInMeters = vitalSign.height / 100;
            vitalSign.bmi = parseFloat(
              (vitalSign.weight / (heightInMeters * heightInMeters)).toFixed(1)
            );
          }
          
          // VALIDATION tension artérielle
          if (vitalSign.bloodPressure) {
            const { systolic, diastolic } = vitalSign.bloodPressure;
            if (systolic && diastolic && systolic <= diastolic) {
              throw new Error(`La tension systolique (${systolic}) doit être supérieure à la diastolique (${diastolic})`);
            }
          }
          
          if (vitalSign.isModified && vitalSign.isModified()) {
            vitalSign.updatedAt = new Date();
          }
        });
      }
    }
    
    // 2. VALIDATION VACCINATIONS
    if (this.vaccinations && this.vaccinations.length > 0) {
      const modifiedPaths = this.modifiedPaths ? this.modifiedPaths() : [];
      const isVaccinationsModified = modifiedPaths.some(path => 
        path.startsWith('vaccinations') || path === 'vaccinations'
      );
      
      if (isVaccinationsModified || this.isNew) {
        this.vaccinations.forEach((vaccination, index) => {
          // Vérifier que la date de vaccin n'est pas dans le futur
          if (vaccination.date && new Date(vaccination.date) > new Date()) {
            console.warn(`⚠️ Date de vaccination ${vaccination.vaccineName} dans le futur`);
          }
          
          // Valider les doses
          if (vaccination.doseNumber && vaccination.totalDoses) {
            if (vaccination.doseNumber > vaccination.totalDoses) {
              throw new Error(`Le numéro de dose (${vaccination.doseNumber}) ne peut pas dépasser le nombre total de doses (${vaccination.totalDoses})`);
            }
          }
          
          // Valider que nextDueDate est après la date de vaccination
          if (vaccination.nextDueDate && vaccination.date) {
            if (new Date(vaccination.nextDueDate) <= new Date(vaccination.date)) {
              throw new Error(`La date de prochain rappel doit être après la date de vaccination`);
            }
          }
          
          if (vaccination.isModified && vaccination.isModified()) {
            vaccination.updatedAt = new Date();
          }
        });
      }
    }
    
    // 3. VALIDATION PATIENT/USER
    if (this.isNew || this.isModified('user')) {
      // Ne valider que si user n'est pas null/undefined
      if (this.user) {
        const User = mongoose.model('User');
        const user = await User.findById(this.user);
        
        if (!user) throw new Error('Utilisateur associé introuvable');
        if (user.userType !== 'patient') {
          throw new Error('L\'utilisateur doit être de type "patient"');
        }
      } else {
        console.warn('⚠️ Patient créé sans référence utilisateur');
      }
    }
    
    // 4. Mise à jour du timestamp global
    this.lastUpdated = new Date();
    
    console.log(`✅ Pre-save patient ${this._id} terminé`);
    next();
    
  } catch (error) {
    console.error(`❌ Erreur pre-save patient ${this._id}:`, error.message);
    next(error);
  }
});

// =====================================================
// 6. VIRTUALS ET MÉTHODES D'INSTANCE
// =====================================================

/**
 * Virtual : Dernier signe vital
 */
patientSchema.virtual('latestVitalSign').get(function() {
  if (!this.vitalSigns || this.vitalSigns.length === 0) return null;
  
  const sorted = [...this.vitalSigns].sort((a, b) => 
    new Date(b.date) - new Date(a.date)
  );
  return sorted[0];
});

/**
 * Virtual : Nombre total de signes vitaux
 */
patientSchema.virtual('vitalSignsCount').get(function() {
  return this.vitalSigns ? this.vitalSigns.length : 0;
});

/**
 * Virtual : Traitements actifs liés à une prescription
 */
patientSchema.virtual('activePrescriptionTreatments').get(function() {
  if (!this.currentTreatments || this.currentTreatments.length === 0) return [];
  
  return this.currentTreatments.filter(treatment => 
    treatment.active === true && treatment.prescriptionId
  );
});

/**
 * Virtual : Statistiques de vaccination résumées
 */
patientSchema.virtual('vaccinationSummary').get(function() {
  if (!this.vaccinations || this.vaccinations.length === 0) {
    return {
      total: 0,
      valid: 0,
      overdue: 0,
      mandatory: 0,
      lastVaccination: null,
      nextDue: null
    };
  }
  
  const now = new Date();
  const sorted = [...this.vaccinations].sort((a, b) => 
    new Date(b.date) - new Date(a.date)
  );
  
  const valid = sorted.filter(v => {
    const vaccDate = new Date(v.date);
    const validityYears = v.validityYears || 10;
    const expiryDate = new Date(vaccDate);
    expiryDate.setFullYear(expiryDate.getFullYear() + validityYears);
    return expiryDate > now;
  }).length;
  
  return {
    total: sorted.length,
    valid: valid,
    overdue: sorted.length - valid,
    mandatory: sorted.filter(v => v.isMandatory === true).length,
    lastVaccination: sorted[0]?.date || null,
    nextDue: sorted[0]?.nextDueDate || null
  };
});

// =====================================================
// 6.1 MÉTHODES POUR SIGNES VITAUX
// =====================================================

/**
 * MÉTHODE : Ajouter un signe vital
 */
patientSchema.methods.addVitalSign = async function(vitalSignData, userId) {
  try {
    console.log(`➕ Ajout signe vital pour patient ${this._id} par utilisateur ${userId}`);
    
    const newVitalSign = {
      date: vitalSignData.date || new Date(),
      bloodPressure: vitalSignData.bloodPressure || null,
      heartRate: vitalSignData.heartRate,
      temperature: vitalSignData.temperature,
      weight: vitalSignData.weight,
      height: vitalSignData.height,
      oxygenSaturation: vitalSignData.oxygenSaturation,
      bloodSugar: vitalSignData.bloodSugar,
      respiratoryRate: vitalSignData.respiratoryRate,
      painLevel: vitalSignData.painLevel || 0,
      notes: vitalSignData.notes || '',
      recordedBy: userId,
      recordedByName: vitalSignData.recordedByName || 'Utilisateur',
      createdAt: new Date(),
      updatedAt: new Date()
    };
    
    if (newVitalSign.weight && newVitalSign.height) {
      const heightInMeters = newVitalSign.height / 100;
      newVitalSign.bmi = parseFloat(
        (newVitalSign.weight / (heightInMeters * heightInMeters)).toFixed(1)
      );
      console.log(`📊 BMI calculé: ${newVitalSign.bmi}`);
    }
    
    this.vitalSigns.unshift(newVitalSign);
    this.markModified('vitalSigns');
    this.lastUpdated = new Date();
    
    await this.save();
    console.log(`✅ Signe vital ajouté avec succès, total: ${this.vitalSigns.length}`);
    
    return this.vitalSigns[0];
    
  } catch (error) {
    console.error('❌ Erreur addVitalSign:', error);
    throw error;
  }
};

/**
 * MÉTHODE : Mettre à jour un signe vital
 */
patientSchema.methods.updateVitalSign = async function(vitalSignId, updateData) {
  try {
    console.log(`✏️ Mise à jour signe vital ${vitalSignId} pour patient ${this._id}`);
    
    const vitalSign = this.vitalSigns.id(vitalSignId);
    
    if (!vitalSign) {
      throw new Error('Relevé de signes vitaux non trouvé');
    }
    
    Object.keys(updateData).forEach(key => {
      if (key !== '_id' && key !== 'createdAt' && key !== 'recordedBy' && key !== 'recordedByName') {
        vitalSign[key] = updateData[key];
      }
    });
    
    if (updateData.weight || updateData.height) {
      const weight = updateData.weight || vitalSign.weight;
      const height = updateData.height || vitalSign.height;
      
      if (weight && height) {
        const heightInMeters = height / 100;
        vitalSign.bmi = parseFloat(
          (weight / (heightInMeters * heightInMeters)).toFixed(1)
        );
        console.log(`📊 BMI recalculé: ${vitalSign.bmi}`);
      }
    }
    
    vitalSign.updatedAt = new Date();
    this.markModified('vitalSigns');
    this.lastUpdated = new Date();
    
    await this.save();
    console.log(`✅ Signe vital ${vitalSignId} mis à jour avec succès`);
    
    return vitalSign;
    
  } catch (error) {
    console.error('❌ Erreur updateVitalSign:', error);
    throw error;
  }
};

/**
 * MÉTHODE : Supprimer un signe vital
 */
patientSchema.methods.deleteVitalSign = async function(vitalSignId) {
  try {
    console.log(`🗑️ Suppression signe vital ${vitalSignId} pour patient ${this._id}`);
    
    const initialLength = this.vitalSigns.length;
    this.vitalSigns = this.vitalSigns.filter(vs => vs._id.toString() !== vitalSignId);
    
    if (this.vitalSigns.length === initialLength) {
      throw new Error('Relevé de signes vitaux non trouvé');
    }
    
    this.markModified('vitalSigns');
    this.lastUpdated = new Date();
    
    await this.save();
    console.log(`✅ Signe vital ${vitalSignId} supprimé avec succès, restants: ${this.vitalSigns.length}`);
    
    return true;
    
  } catch (error) {
    console.error('❌ Erreur deleteVitalSign:', error);
    throw error;
  }
};

/**
 * MÉTHODE : Récupérer les signes vitaux d'une période
 */
patientSchema.methods.getVitalSignsByDateRange = function(startDate, endDate = new Date()) {
  if (!this.vitalSigns || this.vitalSigns.length === 0) return [];
  
  return this.vitalSigns.filter(vs => {
    const vsDate = new Date(vs.date);
    return vsDate >= new Date(startDate) && vsDate <= new Date(endDate);
  }).sort((a, b) => new Date(b.date) - new Date(a.date));
};

/**
 * MÉTHODE : Calculer les statistiques
 */
patientSchema.methods.getVitalSignsStats = function() {
  if (!this.vitalSigns || this.vitalSigns.length === 0) {
    return {
      total: 0,
      averages: {},
      latest: null
    };
  }
  
  const stats = {
    total: this.vitalSigns.length,
    averages: {},
    latest: this.latestVitalSign
  };
  
  const validBloodPressures = this.vitalSigns.filter(vs => vs.bloodPressure?.systolic && vs.bloodPressure?.diastolic);
  if (validBloodPressures.length > 0) {
    stats.averages.bloodPressure = {
      systolic: parseFloat((validBloodPressures.reduce((sum, vs) => sum + vs.bloodPressure.systolic, 0) / validBloodPressures.length).toFixed(1)),
      diastolic: parseFloat((validBloodPressures.reduce((sum, vs) => sum + vs.bloodPressure.diastolic, 0) / validBloodPressures.length).toFixed(1))
    };
  }
  
  const validHeartRates = this.vitalSigns.filter(vs => vs.heartRate);
  if (validHeartRates.length > 0) {
    stats.averages.heartRate = parseFloat((validHeartRates.reduce((sum, vs) => sum + vs.heartRate, 0) / validHeartRates.length).toFixed(1));
  }
  
  return stats;
};

// =====================================================
// 6.2 MÉTHODES POUR ALLERGIES
// =====================================================

/**
 * MÉTHODE : Ajouter une allergie
 */
patientSchema.methods.addAllergy = async function(allergyData, userId) {
  try {
    console.log(`➕ Ajout allergie pour patient ${this._id} par utilisateur ${userId}`);
    
    const newAllergy = {
      name: allergyData.name,
      type: allergyData.type,
      severity: allergyData.severity || 'modérée',
      symptoms: allergyData.symptoms || '',
      diagnosedDate: allergyData.diagnosedDate || new Date(),
      notes: allergyData.notes || '',
      reactionTime: allergyData.reactionTime || 'immédiate',
      createdAt: new Date(),
      updatedAt: new Date()
    };
    
    this.allergies.push(newAllergy);
    this.markModified('allergies');
    this.lastUpdated = new Date();
    
    await this.save();
    console.log(`✅ Allergie ajoutée avec succès, total: ${this.allergies.length}`);
    
    return this.allergies[this.allergies.length - 1];
    
  } catch (error) {
    console.error('❌ Erreur addAllergy:', error);
    throw error;
  }
};

/**
 * MÉTHODE : Mettre à jour une allergie
 */
patientSchema.methods.updateAllergy = async function(allergyId, updateData) {
  try {
    console.log(`✏️ Mise à jour allergie ${allergyId} pour patient ${this._id}`);
    
    const allergy = this.allergies.id(allergyId);
    
    if (!allergy) {
      throw new Error('Allergie non trouvée');
    }
    
    Object.keys(updateData).forEach(key => {
      if (key !== '_id' && key !== 'createdAt') {
        allergy[key] = updateData[key];
      }
    });
    
    allergy.updatedAt = new Date();
    this.markModified('allergies');
    this.lastUpdated = new Date();
    
    await this.save();
    console.log(`✅ Allergie ${allergyId} mise à jour avec succès`);
    
    return allergy;
    
  } catch (error) {
    console.error('❌ Erreur updateAllergy:', error);
    throw error;
  }
};

/**
 * MÉTHODE : Supprimer une allergie
 */
patientSchema.methods.deleteAllergy = async function(allergyId) {
  try {
    console.log(`🗑️ Suppression allergie ${allergyId} pour patient ${this._id}`);
    
    const initialLength = this.allergies.length;
    this.allergies = this.allergies.filter(a => a._id.toString() !== allergyId);
    
    if (this.allergies.length === initialLength) {
      throw new Error('Allergie non trouvée');
    }
    
    this.markModified('allergies');
    this.lastUpdated = new Date();
    
    await this.save();
    console.log(`✅ Allergie ${allergyId} supprimée avec succès, restantes: ${this.allergies.length}`);
    
    return true;
    
  } catch (error) {
    console.error('❌ Erreur deleteAllergy:', error);
    throw error;
  }
};

/**
 * MÉTHODE : Récupérer les allergies actives
 */
patientSchema.methods.getActiveAllergies = function() {
  return this.allergies || [];
};

/**
 * MÉTHODE : Récupérer les allergies sévères/critiques
 */
patientSchema.methods.getSevereAllergies = function() {
  if (!this.allergies || this.allergies.length === 0) return [];
  
  return this.allergies.filter(a => 
    a.severity === 'sévère' || a.severity === 'anaphylaxie'
  );
};

/**
 * MÉTHODE : Vérifier si le patient a une allergie spécifique
 */
patientSchema.methods.hasAllergy = function(allergyName) {
  if (!this.allergies || this.allergies.length === 0) return false;
  
  return this.allergies.some(a => 
    a.name.toLowerCase().includes(allergyName.toLowerCase())
  );
};

// =====================================================
// 6.3 MÉTHODES POUR VACCINATIONS
// =====================================================

/**
 * Vérifier si un vaccin similaire existe déjà
 */
patientSchema.methods.vaccinationExists = function(vaccineName, date) {
  if (!this.vaccinations || this.vaccinations.length === 0) return false;
  
  const vaccDate = new Date(date).toDateString();
  
  return this.vaccinations.some(v => 
    v.vaccineName.toLowerCase() === vaccineName.toLowerCase() &&
    new Date(v.date).toDateString() === vaccDate
  );
};

/**
 * MÉTHODE : Ajouter une vaccination
 */
patientSchema.methods.addVaccination = async function(vaccinationData, userId) {
  try {
    console.log(`➕ Ajout vaccination pour patient ${this._id} par utilisateur ${userId}`);
    
    // Vérifier si la vaccination existe déjà
    if (this.vaccinationExists(vaccinationData.vaccineName, vaccinationData.date || new Date())) {
      throw new Error('Ce vaccin a déjà été enregistré à cette date');
    }
    
    const newVaccination = {
      vaccineName: vaccinationData.vaccineName,
      date: vaccinationData.date || new Date(),
      lotNumber: vaccinationData.lotNumber || '',
      administeredBy: userId,
      nextDueDate: vaccinationData.nextDueDate || null,
      location: vaccinationData.location || '',
      reactions: vaccinationData.reactions || '',
      brand: vaccinationData.brand || '',
      vaccineType: vaccinationData.vaccineType || '',
      doseNumber: vaccinationData.doseNumber || 1,
      totalDoses: vaccinationData.totalDoses || 1,
      category: vaccinationData.category || 'RECOMMANDÉ',
      isMandatory: vaccinationData.isMandatory || false,
      administeredByName: vaccinationData.administeredByName || 'Professionnel de santé',
      administrationRoute: vaccinationData.administrationRoute || 'intramusculaire',
      administrationLocation: vaccinationData.administrationLocation || '',
      validityYears: vaccinationData.validityYears || 10,
      reaction: vaccinationData.reaction || 'Aucune',
      reactionNotes: vaccinationData.reactionNotes || '',
      notes: vaccinationData.notes || '',
      createdAt: new Date(),
      updatedAt: new Date()
    };
    
    this.vaccinations.push(newVaccination);
    this.markModified('vaccinations');
    this.lastUpdated = new Date();
    
    await this.save();
    console.log(`✅ Vaccination ajoutée avec succès, total: ${this.vaccinations.length}`);
    
    return this.vaccinations[this.vaccinations.length - 1];
    
  } catch (error) {
    console.error('❌ Erreur addVaccination:', error);
    throw error;
  }
};

/**
 * MÉTHODE : Mettre à jour une vaccination
 */
patientSchema.methods.updateVaccination = async function(vaccinationId, updateData) {
  try {
    console.log(`✏️ Mise à jour vaccination ${vaccinationId} pour patient ${this._id}`);
    
    const vaccination = this.vaccinations.id(vaccinationId);
    
    if (!vaccination) {
      throw new Error('Vaccination non trouvée');
    }
    
    Object.keys(updateData).forEach(key => {
      if (key !== '_id' && key !== 'createdAt') {
        vaccination[key] = updateData[key];
      }
    });
    
    vaccination.updatedAt = new Date();
    this.markModified('vaccinations');
    this.lastUpdated = new Date();
    
    await this.save();
    console.log(`✅ Vaccination ${vaccinationId} mise à jour avec succès`);
    
    return vaccination;
    
  } catch (error) {
    console.error('❌ Erreur updateVaccination:', error);
    throw error;
  }
};

/**
 * MÉTHODE : Supprimer une vaccination
 */
patientSchema.methods.deleteVaccination = async function(vaccinationId) {
  try {
    console.log(`🗑️ Suppression vaccination ${vaccinationId} pour patient ${this._id}`);
    
    const initialLength = this.vaccinations.length;
    this.vaccinations = this.vaccinations.filter(v => v._id.toString() !== vaccinationId);
    
    if (this.vaccinations.length === initialLength) {
      throw new Error('Vaccination non trouvée');
    }
    
    this.markModified('vaccinations');
    this.lastUpdated = new Date();
    
    await this.save();
    console.log(`✅ Vaccination ${vaccinationId} supprimée avec succès, restantes: ${this.vaccinations.length}`);
    
    return true;
    
  } catch (error) {
    console.error('❌ Erreur deleteVaccination:', error);
    throw error;
  }
};

// =====================================================
// MÉTHODES TREATMENTS - MISE À JOUR AVEC PRESCRIPTION ID
// =====================================================

/**
 * Ajouter un traitement
 */
patientSchema.methods.addTreatment = async function(treatmentData, userId) {
  try {
    console.log(`➕ Ajout traitement pour patient ${this._id}`);
    
    // Déterminer le prescribedBy valide
    let prescribedById = null;
    
    // 1. Si treatmentData.prescribedBy est un ObjectId valide, l'utiliser
    if (treatmentData.prescribedBy && mongoose.Types.ObjectId.isValid(treatmentData.prescribedBy)) {
      prescribedById = treatmentData.prescribedBy;
    } 
    // 2. Sinon, utiliser userId (l'utilisateur connecté)
    else if (userId && mongoose.Types.ObjectId.isValid(userId)) {
      prescribedById = userId;
    }
    // 3. Sinon, laisser null (optionnel)
    
    const newTreatment = {
      medicationName: treatmentData.medicationName,
      genericName: treatmentData.genericName || '',
      dosage: treatmentData.dosage,
      frequency: treatmentData.frequency,
      route: treatmentData.route || 'orale',
      startDate: treatmentData.startDate || new Date(),
      endDate: treatmentData.endDate || null,
      prescribedBy: prescribedById,
      prescriptionId: treatmentData.prescriptionId || null,
      reason: treatmentData.reason || '',
      sideEffects: treatmentData.sideEffects || '',
      instructions: treatmentData.instructions || '',
      active: treatmentData.active !== undefined ? treatmentData.active : true,
    };

    this.currentTreatments.push(newTreatment);
    this.markModified('currentTreatments');
    await this.save();
    
    const createdTreatment = this.currentTreatments[this.currentTreatments.length - 1];
    console.log(`✅ Traitement créé avec ID: ${createdTreatment._id}, Prescription ID: ${createdTreatment.prescriptionId || 'aucun'}`);
    
    return createdTreatment;
  } catch (error) {
    console.error('❌ Erreur addTreatment:', error);
    throw new Error(`Impossible d'ajouter le traitement: ${error.message}`);
  }
};

/**
 * Mettre à jour un traitement
 */
patientSchema.methods.updateTreatment = async function(treatmentId, treatmentData, userId) {
  try {
    console.log(`📝 Mise à jour traitement ${treatmentId}`);
    
    const treatment = this.currentTreatments.id(treatmentId);
    if (!treatment) {
      throw new Error(`Traitement ${treatmentId} introuvable`);
    }

    if (treatmentData.medicationName !== undefined) treatment.medicationName = treatmentData.medicationName;
    if (treatmentData.genericName !== undefined) treatment.genericName = treatmentData.genericName;
    if (treatmentData.dosage !== undefined) treatment.dosage = treatmentData.dosage;
    if (treatmentData.frequency !== undefined) treatment.frequency = treatmentData.frequency;
    if (treatmentData.route !== undefined) treatment.route = treatmentData.route;
    if (treatmentData.startDate !== undefined) treatment.startDate = treatmentData.startDate;
    if (treatmentData.endDate !== undefined) treatment.endDate = treatmentData.endDate;
    
    // Correction pour prescribedBy
    if (treatmentData.prescribedBy !== undefined) {
      if (mongoose.Types.ObjectId.isValid(treatmentData.prescribedBy)) {
        treatment.prescribedBy = treatmentData.prescribedBy;
      } else if (userId && mongoose.Types.ObjectId.isValid(userId)) {
        treatment.prescribedBy = userId;
      }
    }
    
    // Mise à jour de prescriptionId
    if (treatmentData.prescriptionId !== undefined) {
      treatment.prescriptionId = treatmentData.prescriptionId;
    }
    
    if (treatmentData.reason !== undefined) treatment.reason = treatmentData.reason;
    if (treatmentData.sideEffects !== undefined) treatment.sideEffects = treatmentData.sideEffects;
    if (treatmentData.instructions !== undefined) treatment.instructions = treatmentData.instructions;
    if (treatmentData.active !== undefined) treatment.active = treatmentData.active;

    this.markModified('currentTreatments');
    await this.save();
    
    console.log(`✅ Traitement ${treatmentId} mis à jour, Prescription ID: ${treatment.prescriptionId || 'aucun'}`);
    return treatment;
  } catch (error) {
    console.error('❌ Erreur updateTreatment:', error);
    throw new Error(`Impossible de mettre à jour le traitement: ${error.message}`);
  }
};

/**
 * Supprimer un traitement
 */
patientSchema.methods.deleteTreatment = async function(treatmentId, userId) {
  try {
    console.log(`🗑️ Suppression traitement ${treatmentId}`);
    
    const index = this.currentTreatments.findIndex(
      t => t._id.toString() === treatmentId.toString()
    );
    
    if (index === -1) {
      throw new Error(`Traitement ${treatmentId} introuvable`);
    }

    this.currentTreatments.splice(index, 1);
    this.markModified('currentTreatments');
    await this.save();
    
    console.log(`✅ Traitement ${treatmentId} supprimé`);
    return true;
  } catch (error) {
    console.error('❌ Erreur deleteTreatment:', error);
    throw new Error(`Impossible de supprimer le traitement: ${error.message}`);
  }
};

/**
 * MÉTHODE : Récupérer les traitements par prescription ID
 */
patientSchema.methods.getTreatmentsByPrescription = function(prescriptionId) {
  if (!this.currentTreatments || this.currentTreatments.length === 0) return [];
  
  return this.currentTreatments.filter(treatment => 
    treatment.prescriptionId && treatment.prescriptionId.toString() === prescriptionId.toString()
  );
};

/**
 * MÉTHODE : Récupérer les traitements actifs d'une prescription
 */
patientSchema.methods.getActiveTreatmentsByPrescription = function(prescriptionId) {
  const treatments = this.getTreatmentsByPrescription(prescriptionId);
  return treatments.filter(treatment => treatment.active === true);
};

/**
 * MÉTHODE : Désactiver tous les traitements d'une prescription
 */
patientSchema.methods.deactivatePrescriptionTreatments = async function(prescriptionId, reason = 'Prescription annulée') {
  try {
    console.log(`✏️ Désactivation des traitements pour prescription ${prescriptionId}`);
    
    let updatedCount = 0;
    
    this.currentTreatments.forEach(treatment => {
      if (treatment.prescriptionId && treatment.prescriptionId.toString() === prescriptionId.toString() && treatment.active === true) {
        treatment.active = false;
        treatment.endDate = new Date();
        treatment.statusReason = reason;
        updatedCount++;
      }
    });
    
    if (updatedCount > 0) {
      this.markModified('currentTreatments');
      await this.save();
      console.log(`✅ ${updatedCount} traitement(s) désactivé(s) pour prescription ${prescriptionId}`);
    }
    
    return updatedCount;
    
  } catch (error) {
    console.error('❌ Erreur deactivationPrescriptionTreatments:', error);
    throw error;
  }
};

/**
 * MÉTHODE AMÉLIORÉE : Récupérer les vaccinations valides
 */
patientSchema.methods.getValidVaccinations = function() {
  if (!this.vaccinations || this.vaccinations.length === 0) return [];
  
  const now = new Date();
  const validVaccinations = [];
  const vaccineGroups = {};
  
  // Grouper les vaccins par nom
  this.vaccinations.forEach(v => {
    const key = v.vaccineName.toLowerCase();
    if (!vaccineGroups[key]) {
      vaccineGroups[key] = [];
    }
    vaccineGroups[key].push(v);
  });
  
  // Pour chaque type de vaccin, déterminer la dose valide la plus récente
  Object.values(vaccineGroups).forEach(vaccList => {
    // Trier par date (plus récent en premier)
    const sorted = vaccList.sort((a, b) => new Date(b.date) - new Date(a.date));
    const latest = sorted[0];
    
    // Vérifier si la dose est complète (pour les vaccins multi-doses)
    const isComplete = !latest.totalDoses || latest.doseNumber >= latest.totalDoses;
    
    if (isComplete) {
      // Calculer la date d'expiration
      const vaccDate = new Date(latest.date);
      const validityYears = latest.validityYears || 10;
      const expiryDate = new Date(vaccDate);
      expiryDate.setFullYear(expiryDate.getFullYear() + validityYears);
      
      if (expiryDate > now) {
        validVaccinations.push(latest);
      }
    }
  });
  
  return validVaccinations;
};

/**
 * MÉTHODE : Récupérer les vaccinations expirées ou à renouveler
 */
patientSchema.methods.getOverdueVaccinations = function() {
  if (!this.vaccinations || this.vaccinations.length === 0) return [];
  
  const now = new Date();
  const overdueVaccinations = [];
  const vaccineGroups = {};
  
  // Grouper les vaccins par nom
  this.vaccinations.forEach(v => {
    const key = v.vaccineName.toLowerCase();
    if (!vaccineGroups[key]) {
      vaccineGroups[key] = [];
    }
    vaccineGroups[key].push(v);
  });
  
  // Pour chaque type de vaccin, vérifier la dernière dose
  Object.values(vaccineGroups).forEach(vaccList => {
    const sorted = vaccList.sort((a, b) => new Date(b.date) - new Date(a.date));
    const latest = sorted[0];
    
    // Vérifier la date de prochain rappel
    if (latest.nextDueDate && new Date(latest.nextDueDate) < now) {
      overdueVaccinations.push(latest);
    } else {
      // Vérifier l'expiration basée sur validityYears
      const vaccDate = new Date(latest.date);
      const validityYears = latest.validityYears || 10;
      const expiryDate = new Date(vaccDate);
      expiryDate.setFullYear(expiryDate.getFullYear() + validityYears);
      
      if (expiryDate < now) {
        overdueVaccinations.push(latest);
      }
    }
  });
  
  return overdueVaccinations;
};

/**
 * MÉTHODE : Récupérer les vaccinations obligatoires
 */
patientSchema.methods.getMandatoryVaccinations = function() {
  if (!this.vaccinations || this.vaccinations.length === 0) return [];
  
  return this.vaccinations.filter(v => v.isMandatory === true);
};

/**
 * MÉTHODE : Vérifier si le patient a reçu un vaccin spécifique
 */
patientSchema.methods.hasVaccination = function(vaccineName) {
  if (!this.vaccinations || this.vaccinations.length === 0) return false;
  
  return this.vaccinations.some(v => 
    v.vaccineName.toLowerCase().includes(vaccineName.toLowerCase())
  );
};

/**
 * MÉTHODE : Obtenir la date de prochain rappel pour un vaccin
 */
patientSchema.methods.getNextVaccinationDue = function(vaccineName) {
  if (!this.vaccinations || this.vaccinations.length === 0) return null;
  
  const patientVaccines = this.vaccinations
    .filter(v => v.vaccineName.toLowerCase().includes(vaccineName.toLowerCase()))
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  
  if (patientVaccines.length === 0) return null;
  
  const latest = patientVaccines[0];
  
  // Priorité à nextDueDate
  if (latest.nextDueDate) {
    return new Date(latest.nextDueDate);
  }
  
  // Sinon calculer à partir de la date et validité
  const vaccDate = new Date(latest.date);
  const validityYears = latest.validityYears || 10;
  const nextDue = new Date(vaccDate);
  nextDue.setFullYear(nextDue.getFullYear() + validityYears);
  
  return nextDue;
};

/**
 * MÉTHODE : Générer un calendrier vaccinal personnalisé
 */
patientSchema.methods.generateVaccinationSchedule = function(ageGroup = 'adulte') {
  const standardSchedule = {
    enfant: [
      { vaccine: 'BCG', age: 'naissance', mandatory: true, validityYears: 15 },
      { vaccine: 'DTaP', age: '2 mois', mandatory: true, validityYears: 10 },
      { vaccine: 'DTaP', age: '4 mois', mandatory: true, validityYears: 10 },
      { vaccine: 'DTaP', age: '11 mois', mandatory: true, validityYears: 10 },
      { vaccine: 'ROR', age: '12 mois', mandatory: true, validityYears: 30 },
      { vaccine: 'Méningocoque C', age: '12 mois', mandatory: true, validityYears: 5 },
    ],
    adulte: [
      { vaccine: 'DTP', age: 'tous les 20 ans', mandatory: false, validityYears: 20 },
      { vaccine: 'Grippe', age: 'annuel', mandatory: false, validityYears: 1 },
      { vaccine: 'Coqueluche', age: '25 ans', mandatory: false, validityYears: 10 },
    ],
    senior: [
      { vaccine: 'Grippe', age: 'annuel', mandatory: false, validityYears: 1 },
      { vaccine: 'Pneumocoque', age: 'après 65 ans', mandatory: false, validityYears: 5 },
      { vaccine: 'Zona', age: '65 ans', mandatory: false, validityYears: 10 },
    ]
  };
  
  const schedule = standardSchedule[ageGroup] || standardSchedule.adulte;
  
  // Marquer les vaccins déjà reçus
  return schedule.map(item => ({
    ...item,
    received: this.hasVaccination(item.vaccine),
    nextDue: this.getNextVaccinationDue(item.vaccine),
    status: this.hasVaccination(item.vaccine) ? 'reçu' : 'à faire',
    priority: item.mandatory ? 'élevée' : 'moyenne'
  }));
};

/**
 * MÉTHODE : Calculer le taux de couverture vaccinale
 */
patientSchema.methods.getVaccinationCoverage = function(requiredVaccines = []) {
  const stats = {
    total: this.vaccinations?.length || 0,
    valid: 0,
    overdue: 0,
    mandatory: 0,
    coverage: 0
  };
  
  if (!this.vaccinations || this.vaccinations.length === 0) {
    return stats;
  }
  
  stats.valid = this.getValidVaccinations().length;
  stats.overdue = this.getOverdueVaccinations().length;
  stats.mandatory = this.getMandatoryVaccinations().length;
  
  // Calculer le taux de couverture
  if (requiredVaccines.length > 0) {
    const receivedRequired = requiredVaccines.filter(rv => 
      this.hasVaccination(rv)
    ).length;
    stats.coverage = (receivedRequired / requiredVaccines.length) * 100;
  } else {
    stats.coverage = stats.total > 0 ? (stats.valid / stats.total) * 100 : 0;
  }
  
  return stats;
};

// =====================================================
// 7. MÉTHODES STATIQUES
// =====================================================

/**
 * Méthode statique : Trouver les patients avec des signes vitaux critiques
 */
patientSchema.statics.findWithCriticalVitals = async function() {
  return this.aggregate([
    { $unwind: '$vitalSigns' },
    {
      $match: {
        $or: [
          { 'vitalSigns.bloodPressure.systolic': { $gte: 180 } },
          { 'vitalSigns.bloodPressure.diastolic': { $gte: 120 } },
          { 'vitalSigns.heartRate': { $gte: 140 } },
          { 'vitalSigns.heartRate': { $lte: 40 } },
          { 'vitalSigns.temperature': { $gte: 39.5 } },
          { 'vitalSigns.oxygenSaturation': { $lte: 90 } }
        ]
      }
    },
    {
      $group: {
        _id: '$_id',
        criticalVitalsCount: { $sum: 1 },
        patient: { $first: '$$ROOT' }
      }
    },
    { $sort: { criticalVitalsCount: -1 } }
  ]);
};

/**
 * Méthode statique : Trouver les patients avec vaccinations en retard
 */
patientSchema.statics.findWithOverdueVaccinations = async function() {
  return this.aggregate([
    { $unwind: '$vaccinations' },
    {
      $match: {
        $or: [
          { 'vaccinations.nextDueDate': { $lt: new Date() } },
          {
            $expr: {
              $lt: [
                { 
                  $add: [
                    '$vaccinations.date',
                    { $multiply: ['$vaccinations.validityYears', 365 * 24 * 60 * 60 * 1000] }
                  ]
                },
                new Date()
              ]
            }
          }
        ]
      }
    },
    {
      $group: {
        _id: '$_id',
        overdueVaccinationsCount: { $sum: 1 },
        overdueVaccinations: { $push: '$vaccinations' },
        patient: { $first: '$$ROOT' }
      }
    },
    { $sort: { overdueVaccinationsCount: -1 } }
  ]);
};

/**
 * Méthode statique : Statistiques globales des patients
 */
patientSchema.statics.getGlobalStats = async function() {
  return this.aggregate([
    {
      $group: {
        _id: null,
        totalPatients: { $sum: 1 },
        activePatients: { 
          $sum: { $cond: [{ $eq: ['$isActive', true] }, 1, 0] }
        },
        avgVitalSignsCount: { $avg: { $size: '$vitalSigns' } },
        avgVaccinationsCount: { $avg: { $size: '$vaccinations' } },
        totalVaccinations: { $sum: { $size: '$vaccinations' } },
        patientsWithAllergies: { 
          $sum: { $cond: [{ $gt: [{ $size: '$allergies' }, 0] }, 1, 0] }
        },
        patientsWithTreatments: { 
          $sum: { $cond: [{ $gt: [{ $size: '$currentTreatments' }, 0] }, 1, 0] }
        }
      }
    }
  ]);
};

// =====================================================
// 8. MIDDLEWARE POST-SAVE
// =====================================================

patientSchema.post('save', function(doc) {
  console.log(`💾 Patient ${doc._id} sauvegardé avec:
  - ${doc.vitalSigns?.length || 0} signes vitaux
  - ${doc.vaccinations?.length || 0} vaccinations
  - ${doc.allergies?.length || 0} allergies
  - ${doc.currentTreatments?.length || 0} traitements courants`);
});

// =====================================================
// 9. EXPORT
// =====================================================

const Patient = mongoose.model('Patient', patientSchema);

module.exports = Patient;