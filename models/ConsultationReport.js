// models/ConsultationReport.js
//
// ─── PHILOSOPHIE ──────────────────────────────────────────────────────────────
//
// Un ConsultationReport = l'acte médical de diagnostic d'une séance.
// Il répond à UNE seule question : "Qu'est-ce que le médecin a constaté ?"
//
// Ce qu'il FAIT :
//   → Enregistrer le diagnostic posé pendant la téléconsultation
//   → Tracer la durée et les métadonnées de l'appel
//   → Référencer (sans les créer) les actions prises après la consultation
//
// Ce qu'il NE FAIT PAS :
//   → Prescrire des médicaments  (→ DoctorPrescriptions.js)
//   → Gérer les traitements      (→ routes /api/patients/:id/treatments)
//   → Créer des documents        (→ DoctorDocuments.js)
//   → Planifier des rendez-vous  (→ DoctorCalendar.js)
//
// Cycle de vie :
//   draft      → créé automatiquement à l'ouverture de l'appel
//              → auto-sauvegardé toutes les 30s pendant la consultation
//   finalized  → validé par le médecin sur la fiche de sortie (immuable)
//
// Accès :
//   Médecin → voit TOUS ses rapports (draft + finalized) dans son historique
//   Patient → ne voit RIEN directement
//             Il reçoit à la place : son ordonnance, sa demande d'examen, son RDV
//
// ──────────────────────────────────────────────────────────────────────────────

const mongoose = require('mongoose');
const Schema   = mongoose.Schema;

// ── Schéma principal ───────────────────────────────────────────────────────────
const ConsultationReportSchema = new Schema({

  // ── Relations ──────────────────────────────────────────────────────────────
  appointment: {
    type:     Schema.Types.ObjectId,
    ref:      'Appointment',
    required: true,
    unique:   true,   // 1 rapport par rendez-vous, jamais plus
    index:    true,
  },
  doctor: {
    type:     Schema.Types.ObjectId,
    ref:      'User',
    required: true,
    index:    true,
  },
  patient: {
    type:     Schema.Types.ObjectId,
    ref:      'User',
    required: true,
    index:    true,
  },

  // ── Données cliniques ──────────────────────────────────────────────────────
  // Uniquement ce que le médecin observe et diagnostique pendant l'appel.
  // Saisie rapide — 4 champs, pas de formulaire complexe.

  // Motif de consultation (connu dès la réservation, éditable pendant l'appel)
  chiefComplaint: {
    type:    String,
    trim:    true,
    default: '',
    maxlength: 1000,
  },

  // Symptômes rapportés par le patient
  symptoms: {
    type:    String,
    trim:    true,
    default: '',
    maxlength: 4000,
  },

  // Examen clinique / observations du médecin
  clinicalFindings: {
    type:    String,
    trim:    true,
    default: '',
    maxlength: 4000,
  },

  // Diagnostic
  diagnosis: {
    primary: {
      type:      String,
      trim:      true,
      default:   '',
      maxlength: 500,
    },
    icdCode: {
      type:      String,
      trim:      true,
      default:   '',
      maxlength: 20,   // ex: "J20.9"
    },
  },

  // Notes libres / recommandations au patient (pas de médicaments ici)
  // Ce texte peut alimenter le champ "instructions" dans DoctorPrescriptions
  // quand le médecin crée l'ordonnance après la consultation.
  patientNotes: {
    type:    String,
    trim:    true,
    default: '',
    maxlength: 4000,
  },

  // ── Références vers les actions prises APRÈS la consultation ──────────────
  // Ces objets sont créés dans leurs propres modules, pas ici.
  // Le rapport les référence uniquement pour la traçabilité.

  // Ordonnances créées depuis DoctorPrescriptions.js après cette consultation
  prescriptions: [{
    type: Schema.Types.ObjectId,
    ref:  'Prescription',
  }],

  // Documents créés ou demandés depuis DoctorDocuments.js
  documents: [{
    type: Schema.Types.ObjectId,
    ref:  'Document',
  }],

  // ── Métadonnées de l'appel ─────────────────────────────────────────────────
  callDuration:  { type: Number, default: 0 },   // en secondes
  callStartedAt: { type: Date },
  callEndedAt:   { type: Date },

  // ── Cycle de vie ──────────────────────────────────────────────────────────
  // draft     : en cours pendant la consultation, modifiable, invisible au patient
  // finalized : validé par le médecin sur la fiche de sortie, immuable
  status: {
    type:    String,
    enum:    ['draft', 'finalized'],
    default: 'draft',
    index:   true,
  },
  finalizedAt: { type: Date },

  // Dernière sauvegarde automatique (toutes les 30s pendant l'appel)
  lastAutoSaveAt: { type: Date },

}, {
  timestamps: true,  // createdAt + updatedAt automatiques
});

// ── Index composés ────────────────────────────────────────────────────────────
// Historique d'un patient vu par un médecin
ConsultationReportSchema.index({ doctor: 1, patient: 1, createdAt: -1 });
// Tableau de bord médecin : ses rapports récents
ConsultationReportSchema.index({ doctor: 1, status: 1, createdAt: -1 });

// ── Guard : empêcher toute modification d'un rapport finalisé ─────────────────
ConsultationReportSchema.pre('save', function (next) {
  if (!this.isNew && this._previousStatus === 'finalized') {
    return next(new Error('Un compte-rendu finalisé ne peut plus être modifié.'));
  }
  next();
});

ConsultationReportSchema.post('init', function () {
  this._previousStatus = this.status;
});

// ── Méthode : résumé court pour les listes ────────────────────────────────────
ConsultationReportSchema.methods.getSummary = function () {
  return {
    _id:              this._id,
    appointment:      this.appointment,
    status:           this.status,
    callDuration:     this.callDuration,
    callStartedAt:    this.callStartedAt,
    chiefComplaint:   this.chiefComplaint,
    symptoms:         this.symptoms,
    clinicalFindings: this.clinicalFindings,
    diagnosisPrimary: this.diagnosis?.primary,
    patientNotes:     this.patientNotes,
    prescriptionsCount: this.prescriptions?.length || 0,
    finalizedAt:      this.finalizedAt,
    createdAt:        this.createdAt,
  };
};

module.exports = mongoose.model('ConsultationReport', ConsultationReportSchema);