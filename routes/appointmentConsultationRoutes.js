// routes/appointmentConsultationRoutes.js
// Routes liées aux rendez-vous : notes de consultation, durée d'appel, etc.
// Modèle cible : Appointment (models/Appointment.js)
//
// Routes disponibles :
//   PUT  /api/appointments/:id/notes       → Sauvegarder les notes de consultation (médecin)
//   GET  /api/appointments/:id/notes       → Lire les notes d'un rendez-vous (médecin ou patient)
//   GET  /api/appointments/patient-appointments → RDV du patient connecté (déjà utilisé dans PatientCalling)
//   GET  /api/appointments/doctor-appointments  → RDV du médecin connecté

const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/authMiddleware');
const Appointment = require('../models/Appointment');
const User = require('../models/User');

// ══════════════════════════════════════════════════════════════════
// NOTES DE CONSULTATION
// ══════════════════════════════════════════════════════════════════

/**
 * @route   PUT /api/appointments/:id/notes
 * @desc    Sauvegarder les notes cliniques d'une consultation
 *          Appelé par DoctorCalling à la fin de chaque appel (ou manuellement)
 * @access  Private — Médecin du rendez-vous uniquement
 * @body    { notes: { symptoms, diagnosis, prescription, followUp } }
 */
router.put('/:id/notes', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;
    const userId = req.user.id;

    // 1. Vérifier que l'utilisateur est bien un médecin
    const user = await User.findById(userId);
    if (!user || user.userType !== 'medecin') {
      return res.status(403).json({
        success: false,
        msg: 'Accès réservé aux médecins'
      });
    }

    // 2. Trouver le rendez-vous
    const appointment = await Appointment.findById(id);
    if (!appointment) {
      return res.status(404).json({
        success: false,
        msg: 'Rendez-vous introuvable'
      });
    }

    // 3. Vérifier que CE médecin est bien celui du rendez-vous
    if (appointment.doctor.toString() !== userId) {
      return res.status(403).json({
        success: false,
        msg: 'Vous n\'êtes pas le médecin de ce rendez-vous'
      });
    }

    // 4. Valider et nettoyer les notes
    const allowedFields = ['symptoms', 'diagnosis', 'prescription', 'followUp'];
    const cleanNotes = {};
    allowedFields.forEach(field => {
      if (notes && notes[field] !== undefined) {
        cleanNotes[field] = String(notes[field]).trim().slice(0, 5000); // limite 5000 chars par champ
      }
    });

    // 5. Mettre à jour le rendez-vous
    appointment.consultationNotes = {
      ...appointment.consultationNotes,
      ...cleanNotes
    };
    appointment.notesUpdatedAt = new Date();

    await appointment.save();

    console.log(`📋 Notes sauvegardées — RDV: ${id}, Médecin: ${userId}`);

    res.json({
      success: true,
      msg: 'Notes sauvegardées avec succès',
      data: {
        consultationNotes: appointment.consultationNotes,
        notesUpdatedAt: appointment.notesUpdatedAt
      }
    });

  } catch (err) {
    console.error('❌ Erreur PUT /appointments/:id/notes:', err.message);
    res.status(500).json({
      success: false,
      msg: 'Erreur serveur lors de la sauvegarde des notes'
    });
  }
});

/**
 * @route   GET /api/appointments/:id/notes
 * @desc    Lire les notes cliniques d'un rendez-vous
 *          Accessible par le médecin ET le patient du rendez-vous
 * @access  Private — Médecin ou Patient du rendez-vous
 */
router.get('/:id/notes', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const appointment = await Appointment.findById(id)
      .populate('doctor', 'firstname lastname speciality')
      .populate('patient', 'firstname lastname');

    if (!appointment) {
      return res.status(404).json({
        success: false,
        msg: 'Rendez-vous introuvable'
      });
    }

    // Vérifier que l'utilisateur est le médecin ou le patient du rendez-vous
    const isDoctor  = appointment.doctor._id.toString() === userId;
    const isPatient = appointment.patient && appointment.patient._id.toString() === userId;

    if (!isDoctor && !isPatient) {
      return res.status(403).json({
        success: false,
        msg: 'Accès non autorisé à ce rendez-vous'
      });
    }

    res.json({
      success: true,
      data: {
        appointmentId:    appointment._id,
        date:             appointment.date,
        doctor:           appointment.doctor,
        patient:          appointment.patient,
        consultationNotes: appointment.consultationNotes,
        callDuration:     appointment.callDuration,
        callEndedAt:      appointment.callEndedAt,
        notesUpdatedAt:   appointment.notesUpdatedAt
      }
    });

  } catch (err) {
    console.error('❌ Erreur GET /appointments/:id/notes:', err.message);
    res.status(500).json({
      success: false,
      msg: 'Erreur serveur'
    });
  }
});

// ══════════════════════════════════════════════════════════════════
// DURÉE ET FIN D'APPEL
// ══════════════════════════════════════════════════════════════════

/**
 * @route   PUT /api/appointments/:id/call-ended
 * @desc    Enregistrer la durée réelle et l'heure de fin d'un appel
 *          Appelé automatiquement par le hook useWebRTCCall via endCallAndNotify
 * @access  Private — Médecin ou Patient du rendez-vous
 * @body    { duration: Number (secondes) }
 */
router.put('/:id/call-ended', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { duration } = req.body;
    const userId = req.user.id;

    const appointment = await Appointment.findById(id);
    if (!appointment) {
      return res.status(404).json({ success: false, msg: 'Rendez-vous introuvable' });
    }

    // Vérifier que l'utilisateur appartient à ce rendez-vous
    const isDoctor  = appointment.doctor.toString() === userId;
    const isPatient = appointment.patient && appointment.patient.toString() === userId;

    if (!isDoctor && !isPatient) {
      return res.status(403).json({ success: false, msg: 'Accès non autorisé' });
    }

    // Enregistrer la durée uniquement si elle est valide et > 0
    if (typeof duration === 'number' && duration > 0) {
      appointment.callDuration = Math.round(duration);
    }
    appointment.callEndedAt = new Date();

    await appointment.save();

    console.log(`⏱️ Appel terminé — RDV: ${id}, Durée: ${duration}s`);

    res.json({
      success: true,
      msg: 'Durée d\'appel enregistrée',
      data: {
        callDuration: appointment.callDuration,
        callEndedAt:  appointment.callEndedAt
      }
    });

  } catch (err) {
    console.error('❌ Erreur PUT /appointments/:id/call-ended:', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// ══════════════════════════════════════════════════════════════════
// LISTE DES RENDEZ-VOUS
// ══════════════════════════════════════════════════════════════════

/**
 * @route   GET /api/appointments/patient-appointments
 * @desc    Récupérer les rendez-vous du patient connecté
 *          Déjà utilisé dans PatientCalling.js
 * @access  Private — Patient
 */
router.get('/patient-appointments', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;

    const user = await User.findById(userId);
    if (!user || user.userType !== 'patient') {
      return res.status(403).json({ success: false, msg: 'Accès réservé aux patients' });
    }

    const appointments = await Appointment.find({ patient: userId })
      .populate('doctor', 'firstname lastname speciality email phone')
      .sort({ date: 1 });

    res.json(appointments);

  } catch (err) {
    console.error('❌ Erreur GET /appointments/patient-appointments:', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

/**
 * @route   GET /api/appointments/doctor-appointments
 * @desc    Récupérer les rendez-vous du médecin connecté
 * @access  Private — Médecin
 */
router.get('/doctor-appointments', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;

    const user = await User.findById(userId);
    if (!user || user.userType !== 'medecin') {
      return res.status(403).json({ success: false, msg: 'Accès réservé aux médecins' });
    }

    const appointments = await Appointment.find({ doctor: userId })
      .populate('patient', 'firstname lastname email phone')
      .sort({ date: 1 });

    res.json(appointments);

  } catch (err) {
    console.error('❌ Erreur GET /appointments/doctor-appointments:', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// ══════════════════════════════════════════════════════════════════
// HISTORIQUE PATIENT AVEC NOTES DE CONSULTATION
// ══════════════════════════════════════════════════════════════════

/**
 * @route   GET /api/appointments/patient-history/:patientId
 * @desc    Récupérer l'historique complet des RDV d'un patient
 *          AVEC les notes de consultation et la durée d'appel
 *          Utilisé par DoctorDashboard pour le modal historique patient
 * @access  Private — Médecin
 */
router.get('/patient-history/:patientId', authMiddleware, async (req, res) => {
  try {
    const { patientId } = req.params;
    const doctorId = req.user.id;

    const user = await User.findById(doctorId);
    if (!user || user.userType !== 'medecin') {
      return res.status(403).json({ success: false, msg: 'Accès réservé aux médecins' });
    }

    // Récupérer tous les RDV entre ce médecin et ce patient
    // consultationNotes, callDuration et callEndedAt sont inclus automatiquement
    const appointments = await Appointment.find({
      doctor:  doctorId,
      patient: patientId,
    })
      .populate('patient', 'firstname lastname email phone dateOfBirth')
      .sort({ date: -1 });

    if (!appointments.length) {
      const patientUser = await User.findById(patientId).select('firstname lastname email phone');
      return res.json({
        success: true,
        patient: patientUser || null,
        appointments: [],
        stats: { total: 0, withNotes: 0, totalCallDuration: 0 }
      });
    }

    const withNotes = appointments.filter(apt =>
      apt.consultationNotes &&
      (apt.consultationNotes.diagnosis ||
       apt.consultationNotes.symptoms ||
       apt.consultationNotes.prescription ||
       apt.consultationNotes.followUp)
    ).length;

    const totalCallDuration = appointments.reduce(
      (sum, apt) => sum + (apt.callDuration || 0), 0
    );

    console.log(`📋 Historique patient ${patientId} — ${appointments.length} RDV, ${withNotes} avec notes`);

    res.json({
      success: true,
      patient: appointments[0].patient,
      appointments,
      stats: { total: appointments.length, withNotes, totalCallDuration }
    });

  } catch (err) {
    console.error('❌ Erreur GET /appointments/patient-history/:patientId:', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

module.exports = router;