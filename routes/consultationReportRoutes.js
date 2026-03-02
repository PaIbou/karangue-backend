// routes/consultationReportRoutes.js
//
// ─── ROUTES COMPTE-RENDU DE CONSULTATION ──────────────────────────────────────
//
// Le ConsultationReport est un acte de diagnostic, pas un module de prescription.
// La route /finalize valide le rapport et retourne les données de sortie.
// Elle ne crée RIEN d'autre — chaque module (Prescriptions, Traitements,
// Documents, Calendrier) s'en charge lui-même quand le médecin y navigue.
//
// Routes :
//   POST /api/consultation-reports/init/:appointmentId
//     → Créer le rapport en draft au début de l'appel (idempotent)
//
//   PUT  /api/consultation-reports/:id/autosave
//     → Auto-sauvegarde silencieuse toutes les 30s pendant l'appel
//
//   PUT  /api/consultation-reports/:id/finalize
//     → Finaliser le rapport (statut immuable). Retourne les données pour
//       la fiche de sortie PostCallSummary. Ne crée pas d'ordonnance.
//
//   POST /api/consultation-reports/:id/link-prescription
//     → Appelé par DoctorPrescriptions.js quand une ordonnance est créée
//       suite à cette consultation (pour la traçabilité)
//
//   POST /api/consultation-reports/:id/link-document
//     → Appelé par DoctorDocuments.js quand un document est demandé
//
//   GET  /api/consultation-reports/:id
//     → Lire un rapport complet (médecin uniquement)
//
//   GET  /api/consultation-reports/by-appointment/:appointmentId
//     → Rapport lié à un RDV (utilisé pendant et après l'appel)
//
//   GET  /api/consultation-reports/my-history
//     → Tous les rapports finalisés du médecin connecté (son historique)
//
//   GET  /api/consultation-reports/patient/:patientId
//     → Historique des consultations d'un patient vu par un médecin
//
// ──────────────────────────────────────────────────────────────────────────────

const express            = require('express');
const router             = express.Router();
const { authMiddleware } = require('../middleware/authMiddleware');
const ConsultationReport = require('../models/ConsultationReport');
const Appointment        = require('../models/Appointment');
const User               = require('../models/User');

// ─── Helpers ──────────────────────────────────────────────────────────────────

const isDoctor = (user) => user?.userType === 'medecin';

const sanitize = (val, max = 4000) =>
  val !== undefined ? String(val).trim().slice(0, max) : undefined;

// Extrait uniquement les champs cliniques du body (diagnostic pur)
function extractClinicalData(body) {
  const data = {};

  if (body.chiefComplaint   !== undefined) data.chiefComplaint   = sanitize(body.chiefComplaint, 1000);
  if (body.symptoms         !== undefined) data.symptoms         = sanitize(body.symptoms);
  if (body.clinicalFindings !== undefined) data.clinicalFindings = sanitize(body.clinicalFindings);
  if (body.patientNotes     !== undefined) data.patientNotes     = sanitize(body.patientNotes);

  if (body.diagnosis) {
    data.diagnosis = {};
    if (body.diagnosis.primary !== undefined) data.diagnosis.primary = sanitize(body.diagnosis.primary, 500);
    if (body.diagnosis.icdCode !== undefined) data.diagnosis.icdCode = sanitize(body.diagnosis.icdCode, 20);
  }

  return data;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. INITIALISER LE RAPPORT
//    Appelé dès que la connexion WebRTC est établie.
//    Idempotent : reconnexion safe.
// ─────────────────────────────────────────────────────────────────────────────

router.post('/init/:appointmentId', authMiddleware, async (req, res) => {
  try {
    const doctorId      = req.user.id;
    const { appointmentId } = req.params;

    const user = await User.findById(doctorId);
    if (!isDoctor(user)) {
      return res.status(403).json({ success: false, msg: 'Accès réservé aux médecins' });
    }

    const appointment = await Appointment.findOne({ _id: appointmentId, doctor: doctorId });
    if (!appointment) {
      return res.status(404).json({ success: false, msg: 'Rendez-vous introuvable ou accès refusé' });
    }
    if (!appointment.patient) {
      return res.status(400).json({ success: false, msg: 'Ce créneau n\'a pas encore de patient assigné' });
    }

    // Idempotent : retourner le rapport existant si reconnexion
    let report = await ConsultationReport.findOne({ appointment: appointmentId });
    if (report) {
      return res.json({ success: true, created: false, data: report });
    }

    report = new ConsultationReport({
      appointment:   appointmentId,
      doctor:        doctorId,
      patient:       appointment.patient,
      // Pré-remplir le motif depuis le rendez-vous si disponible
      chiefComplaint: appointment.reason || '',
      callStartedAt:  new Date(),
      status:         'draft',
    });

    await report.save();
    console.log(`📋 Rapport créé — RDV: ${appointmentId}`);

    res.status(201).json({ success: true, created: true, data: report });

  } catch (err) {
    console.error('❌ Erreur /init:', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. AUTO-SAUVEGARDE
//    Appelée toutes les 30s depuis ConsultationPanel.js.
//    Réponse légère — pas de repopulate du document complet.
// ─────────────────────────────────────────────────────────────────────────────

router.put('/:id/autosave', authMiddleware, async (req, res) => {
  try {
    const doctorId = req.user.id;
    const user = await User.findById(doctorId);
    if (!isDoctor(user)) {
      return res.status(403).json({ success: false, msg: 'Accès réservé aux médecins' });
    }

    const report = await ConsultationReport.findOne({ _id: req.params.id, doctor: doctorId });
    if (!report) {
      return res.status(404).json({ success: false, msg: 'Rapport introuvable' });
    }
    if (report.status === 'finalized') {
      // Pas d'erreur bloquante — l'appel a peut-être pris du retard. On ignore silencieusement.
      return res.json({ success: true, msg: 'Rapport déjà finalisé, autosave ignoré' });
    }

    const updates = extractClinicalData(req.body);
    Object.assign(report, updates);

    if (typeof req.body.callDuration === 'number' && req.body.callDuration >= 0) {
      report.callDuration = Math.round(req.body.callDuration);
    }

    report.lastAutoSaveAt = new Date();
    await report.save();

    res.json({
      success:        true,
      lastAutoSaveAt: report.lastAutoSaveAt,
    });

  } catch (err) {
    console.error('❌ Erreur /autosave:', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. FINALISER LE RAPPORT
//    Appelée quand le médecin clique "Finaliser" sur la fiche de sortie.
//    Le rapport passe en statut finalisé (immuable).
//    Retourne toutes les données nécessaires à PostCallSummary.js.
//    NE CRÉE PAS d'ordonnance ni de document — chaque module le fait lui-même.
// ─────────────────────────────────────────────────────────────────────────────

router.put('/:id/finalize', authMiddleware, async (req, res) => {
  try {
    const doctorId = req.user.id;
    const user = await User.findById(doctorId);
    if (!isDoctor(user)) {
      return res.status(403).json({ success: false, msg: 'Accès réservé aux médecins' });
    }

    const report = await ConsultationReport.findOne({ _id: req.params.id, doctor: doctorId })
      .populate('patient', 'firstname lastname dateOfBirth')
      .populate('appointment', 'date');

    if (!report) {
      return res.status(404).json({ success: false, msg: 'Rapport introuvable' });
    }
    if (report.status === 'finalized') {
      // Idempotent : renvoyer le rapport sans erreur (double-clic possible)
      return res.json({ success: true, alreadyFinalized: true, data: report });
    }

    // Sauvegarder les dernières données cliniques envoyées avec la finalisation
    const updates = extractClinicalData(req.body);
    Object.assign(report, updates);

    if (typeof req.body.callDuration === 'number' && req.body.callDuration > 0) {
      report.callDuration = Math.round(req.body.callDuration);
    }
    report.callEndedAt  = new Date();
    report.status       = 'finalized';
    report.finalizedAt  = new Date();

    await report.save();

    // Synchroniser le statut du rendez-vous
    await Appointment.findByIdAndUpdate(report.appointment, {
      $set: { status: 'completed' }
    });

    console.log(`✅ Rapport finalisé — ID: ${report._id}, Durée: ${report.callDuration}s`);

    res.json({
      success: true,
      data: {
        reportId:         report._id,
        patientId:        report.patient._id,
        patientName:      `${report.patient.firstname} ${report.patient.lastname}`,
        appointmentDate:  report.appointment?.date,
        callDuration:     report.callDuration,
        callStartedAt:    report.callStartedAt,
        callEndedAt:      report.callEndedAt,
        chiefComplaint:   report.chiefComplaint,
        symptoms:         report.symptoms,
        clinicalFindings: report.clinicalFindings,
        diagnosis:        report.diagnosis,
        patientNotes:     report.patientNotes,
        finalizedAt:      report.finalizedAt,
      },
    });

  } catch (err) {
    console.error('❌ Erreur /finalize:', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur lors de la finalisation' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. LIER UNE ORDONNANCE AU RAPPORT (traçabilité)
//    Appelé depuis DoctorPrescriptions.js après création d'une ordonnance
//    issue de cette consultation. Paramètre URL optionnel fromReportId.
// ─────────────────────────────────────────────────────────────────────────────

router.post('/:id/link-prescription', authMiddleware, async (req, res) => {
  try {
    const doctorId       = req.user.id;
    const { prescriptionId } = req.body;

    if (!prescriptionId) {
      return res.status(400).json({ success: false, msg: 'prescriptionId requis' });
    }

    const report = await ConsultationReport.findOne({ _id: req.params.id, doctor: doctorId });
    if (!report) {
      return res.status(404).json({ success: false, msg: 'Rapport introuvable' });
    }

    // Éviter les doublons
    if (!report.prescriptions.map(String).includes(String(prescriptionId))) {
      report.prescriptions.push(prescriptionId);
      await report.save();
    }

    res.json({ success: true });

  } catch (err) {
    console.error('❌ Erreur /link-prescription:', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. LIER UN DOCUMENT AU RAPPORT (traçabilité)
//    Appelé depuis DoctorDocuments.js après une demande d'examen.
// ─────────────────────────────────────────────────────────────────────────────

router.post('/:id/link-document', authMiddleware, async (req, res) => {
  try {
    const doctorId    = req.user.id;
    const { documentId } = req.body;

    if (!documentId) {
      return res.status(400).json({ success: false, msg: 'documentId requis' });
    }

    const report = await ConsultationReport.findOne({ _id: req.params.id, doctor: doctorId });
    if (!report) {
      return res.status(404).json({ success: false, msg: 'Rapport introuvable' });
    }

    if (!report.documents.map(String).includes(String(documentId))) {
      report.documents.push(documentId);
      await report.save();
    }

    res.json({ success: true });

  } catch (err) {
    console.error('❌ Erreur /link-document:', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. LIRE UN RAPPORT (médecin uniquement)
// ─────────────────────────────────────────────────────────────────────────────

router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const doctorId = req.user.id;
    const user = await User.findById(doctorId);
    if (!isDoctor(user)) {
      return res.status(403).json({ success: false, msg: 'Accès réservé aux médecins' });
    }

    const report = await ConsultationReport.findOne({ _id: req.params.id, doctor: doctorId })
      .populate('patient',      'firstname lastname dateOfBirth email phone')
      .populate('doctor',       'firstname lastname speciality')
      .populate('appointment',  'date typeOfConsultation')
      .populate('prescriptions', 'medications diagnosis createdAt')
      .populate('documents',    'title type createdAt');

    if (!report) {
      return res.status(404).json({ success: false, msg: 'Rapport introuvable' });
    }

    res.json({ success: true, data: report });

  } catch (err) {
    console.error('❌ Erreur GET /:id:', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. RAPPORT PAR RENDEZ-VOUS
//    Utilisé pendant l'appel (ConsultationPanel) et après (PostCallSummary)
// ─────────────────────────────────────────────────────────────────────────────

router.get('/by-appointment/:appointmentId', authMiddleware, async (req, res) => {
  try {
    const doctorId = req.user.id;
    const { appointmentId } = req.params;

    const appointment = await Appointment.findOne({ _id: appointmentId, doctor: doctorId });
    if (!appointment) {
      return res.status(404).json({ success: false, msg: 'Rendez-vous introuvable' });
    }

    const report = await ConsultationReport.findOne({ appointment: appointmentId });

    res.json({ success: true, data: report || null });

  } catch (err) {
    console.error('❌ Erreur /by-appointment:', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 8. HISTORIQUE DU MÉDECIN
//    Tous ses rapports finalisés — pour son tableau de bord
// ─────────────────────────────────────────────────────────────────────────────

router.get('/my-history', authMiddleware, async (req, res) => {
  try {
    const doctorId = req.user.id;
    const user = await User.findById(doctorId);
    if (!isDoctor(user)) {
      return res.status(403).json({ success: false, msg: 'Accès réservé aux médecins' });
    }

    const { page = 1, limit = 20 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const [reports, total] = await Promise.all([
      ConsultationReport.find({ doctor: doctorId, status: 'finalized' })
        .populate('patient',     'firstname lastname dateOfBirth')
        .populate('appointment', 'date')
        .sort({ finalizedAt: -1 })
        .skip(skip)
        .limit(parseInt(limit)),
      ConsultationReport.countDocuments({ doctor: doctorId, status: 'finalized' }),
    ]);

    res.json({
      success: true,
      data:    reports.map(r => r.getSummary()),
      pagination: { total, page: parseInt(page), limit: parseInt(limit) },
    });

  } catch (err) {
    console.error('❌ Erreur /my-history:', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 9. HISTORIQUE D'UN PATIENT (vue médecin)
//    Le médecin consulte toutes les séances d'un patient avec lui
// ─────────────────────────────────────────────────────────────────────────────

router.get('/patient/:patientId', authMiddleware, async (req, res) => {
  try {
    const doctorId  = req.user.id;
    const { patientId } = req.params;

    const user = await User.findById(doctorId);
    if (!isDoctor(user)) {
      return res.status(403).json({ success: false, msg: 'Accès réservé aux médecins' });
    }

    const [reports, patient] = await Promise.all([
      ConsultationReport.find({ doctor: doctorId, patient: patientId, status: 'finalized' })
        .populate('appointment',   'date typeOfConsultation')
        .populate('prescriptions', 'medications diagnosis createdAt')
        .sort({ finalizedAt: -1 }),
      User.findById(patientId).select('firstname lastname dateOfBirth email phone bloodType'),
    ]);

    if (!patient) {
      return res.status(404).json({ success: false, msg: 'Patient introuvable' });
    }

    res.json({
      success:  true,
      patient,
      reports:  reports.map(r => r.getSummary()),
      stats: {
        total:             reports.length,
        totalCallDuration: reports.reduce((s, r) => s + (r.callDuration || 0), 0),
        withPrescriptions: reports.filter(r => r.prescriptions?.length > 0).length,
      },
    });

  } catch (err) {
    console.error('❌ Erreur /patient/:patientId:', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

module.exports = router;