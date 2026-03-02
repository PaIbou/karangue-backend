// routes/callRoutes.js - Routes pour la gestion des appels vidéo WebRTC
const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/authMiddleware');
const User = require('../models/User');
const Appointment = require('../models/Appointment');

// Stockage en mémoire des appels actifs (à remplacer par Redis en production)
const activeCalls = new Map();
const iceCandidatesStore = new Map();

//==============================================================
// ROUTES PATIENT (INITIATION D'APPEL)
//==============================================================

// @route   POST /api/calls/initiate
// @desc    Patient démarre un appel vidéo avec un médecin
// @access  Private (Patient)
router.post('/initiate', authMiddleware, async (req, res) => {
  const { doctorId, offer } = req.body;
  const patientId = req.user.id;

  try {
    const user = await User.findById(patientId);
    if (user.userType !== 'patient') {
      return res.status(403).json({ msg: 'Accès réservé aux patients' });
    }

    // Vérifier qu'il existe un rendez-vous confirmé entre le patient et le médecin
    const appointment = await Appointment.findOne({
      patient: patientId,
      doctor: doctorId,
      date: { $gte: new Date(Date.now() - 3600000) } // Dans la dernière heure ou à venir
    });

    if (!appointment) {
      return res.status(403).json({ 
        msg: 'Aucun rendez-vous trouvé. Vous ne pouvez appeler que les médecins avec qui vous avez un rendez-vous.' 
      });
    }

    // Vérifier si le médecin existe
    const doctor = await User.findById(doctorId);
    if (!doctor || doctor.userType !== 'medecin') {
      return res.status(404).json({ msg: 'Médecin non trouvé' });
    }

    // Créer l'ID de la salle d'appel
    const roomId = `call_${appointment._id}`;

    // Stocker les informations de l'appel
    activeCalls.set(roomId, {
      patientId,
      doctorId,
      offer,
      status: 'calling',
      appointmentId: appointment._id,
      createdAt: new Date(),
      answer: null
    });

    console.log(`📞 Appel initié: Patient ${patientId} -> Docteur ${doctorId} (Salle: ${roomId})`);

    res.json({ 
      msg: 'Appel initié avec succès',
      roomId,
      appointmentId: appointment._id
    });

  } catch (error) {
    console.error('Erreur initiation appel:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/calls/check-answer/:doctorId
// @desc    Patient vérifie si le médecin a répondu
// @access  Private (Patient)
router.get('/check-answer/:doctorId', authMiddleware, async (req, res) => {
  const { doctorId } = req.params;
  const patientId = req.user.id;

  try {
    // Trouver l'appel actif entre ce patient et ce médecin
    let callInfo = null;
    for (const [roomId, call] of activeCalls.entries()) {
      if (call.patientId === patientId && call.doctorId === doctorId) {
        callInfo = { roomId, ...call };
        break;
      }
    }

    if (!callInfo) {
      return res.json({ answer: null, msg: 'Aucun appel actif trouvé' });
    }

    if (callInfo.answer) {
      // Récupérer les candidats ICE du médecin
      const candidates = iceCandidatesStore.get(`${callInfo.roomId}_doctor`) || [];
      
      return res.json({ 
        answer: callInfo.answer,
        candidates,
        roomId: callInfo.roomId
      });
    }

    res.json({ answer: null, msg: 'En attente de réponse du médecin' });

  } catch (error) {
    console.error('Erreur vérification réponse:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

//==============================================================
// ROUTES MÉDECIN (RÉCEPTION ET GESTION D'APPELS)
//==============================================================

// @route   GET /api/calls/incoming
// @desc    Médecin récupère la liste des appels entrants
// @access  Private (Médecin)
router.get('/incoming', authMiddleware, async (req, res) => {
  const doctorId = req.user.id;

  try {
    const user = await User.findById(doctorId);
    if (user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    const incomingCalls = [];

    // Parcourir tous les appels actifs
    for (const [roomId, call] of activeCalls.entries()) {
      if (call.doctorId === doctorId && call.status === 'calling') {
        // Récupérer les informations du patient
        const patient = await User.findById(call.patientId).select('-password');
        
        incomingCalls.push({
          _id: roomId,
          patient: patient,
          offer: call.offer,
          createdAt: call.createdAt,
          appointmentId: call.appointmentId,
          // Récupérer les candidats ICE du patient
          candidates: iceCandidatesStore.get(`${roomId}_patient`) || []
        });
      }
    }

    res.json(incomingCalls);

  } catch (error) {
    console.error('Erreur récupération appels entrants:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   POST /api/calls/answer
// @desc    Médecin répond à un appel
// @access  Private (Médecin)
router.post('/answer', authMiddleware, async (req, res) => {
  const { patientId, answer } = req.body;
  const doctorId = req.user.id;

  try {
    const user = await User.findById(doctorId);
    if (user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    // Trouver l'appel correspondant
    let roomId = null;
    for (const [room, call] of activeCalls.entries()) {
      if (call.patientId === patientId && call.doctorId === doctorId) {
        roomId = room;
        // Mettre à jour l'appel avec la réponse
        call.answer = answer;
        call.status = 'active';
        break;
      }
    }

    if (!roomId) {
      return res.status(404).json({ msg: 'Appel non trouvé' });
    }

    console.log(`✅ Appel accepté: Docteur ${doctorId} a répondu au patient ${patientId}`);

    res.json({ 
      msg: 'Appel accepté avec succès',
      roomId
    });

  } catch (error) {
    console.error('Erreur acceptation appel:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   POST /api/calls/reject
// @desc    Médecin refuse un appel
// @access  Private (Médecin)
router.post('/reject', authMiddleware, async (req, res) => {
  const { patientId } = req.body;
  const doctorId = req.user.id;

  try {
    const user = await User.findById(doctorId);
    if (user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    // Trouver et supprimer l'appel
    let roomId = null;
    for (const [room, call] of activeCalls.entries()) {
      if (call.patientId === patientId && call.doctorId === doctorId) {
        roomId = room;
        activeCalls.delete(room);
        // Nettoyer les candidats ICE
        iceCandidatesStore.delete(`${room}_patient`);
        iceCandidatesStore.delete(`${room}_doctor`);
        break;
      }
    }

    if (!roomId) {
      return res.status(404).json({ msg: 'Appel non trouvé' });
    }

    console.log(`❌ Appel refusé: Docteur ${doctorId} a refusé l'appel du patient ${patientId}`);

    res.json({ msg: 'Appel refusé' });

  } catch (error) {
    console.error('Erreur rejet appel:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

//==============================================================
// ROUTES COMMUNES (GESTION D'APPEL EN COURS)
//==============================================================

// @route   POST /api/calls/ice-candidate
// @desc    Enregistrer un candidat ICE
// @access  Private
router.post('/ice-candidate', authMiddleware, async (req, res) => {
  const { doctorId, patientId, candidate } = req.body;
  const userId = req.user.id;

  try {
    // Déterminer le rôle de l'utilisateur (patient ou médecin)
    const user = await User.findById(userId);
    const role = user.userType === 'patient' ? 'patient' : 'doctor';

    // Trouver la salle d'appel
    let roomId = null;
    const targetId = role === 'patient' ? doctorId : patientId;
    
    for (const [room, call] of activeCalls.entries()) {
      if ((role === 'patient' && call.patientId === userId && call.doctorId === targetId) ||
          (role === 'doctor' && call.doctorId === userId && call.patientId === targetId)) {
        roomId = room;
        break;
      }
    }

    if (!roomId) {
      return res.status(404).json({ msg: 'Appel non trouvé' });
    }

    // Stocker le candidat ICE
    const storeKey = `${roomId}_${role}`;
    if (!iceCandidatesStore.has(storeKey)) {
      iceCandidatesStore.set(storeKey, []);
    }
    iceCandidatesStore.get(storeKey).push(candidate);

    res.json({ msg: 'Candidat ICE enregistré' });

  } catch (error) {
    console.error('Erreur enregistrement ICE candidate:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   POST /api/calls/end
// @desc    Terminer un appel
// @access  Private
router.post('/end', authMiddleware, async (req, res) => {
  const { patientId, doctorId } = req.body;
  const userId = req.user.id;

  try {
    // Vérifier que l'utilisateur fait partie de l'appel
    if (userId !== patientId && userId !== doctorId) {
      return res.status(403).json({ msg: 'Non autorisé' });
    }

    // Trouver et supprimer l'appel
    let roomId = null;
    for (const [room, call] of activeCalls.entries()) {
      if ((call.patientId === patientId && call.doctorId === doctorId) ||
          (call.patientId === doctorId && call.doctorId === patientId)) {
        roomId = room;
        activeCalls.delete(room);
        // Nettoyer les candidats ICE
        iceCandidatesStore.delete(`${room}_patient`);
        iceCandidatesStore.delete(`${room}_doctor`);
        break;
      }
    }

    if (!roomId) {
      return res.status(404).json({ msg: 'Appel non trouvé' });
    }

    console.log(`📞 Appel terminé: ${roomId}`);

    res.json({ msg: 'Appel terminé avec succès' });

  } catch (error) {
    console.error('Erreur fin appel:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/calls/active
// @desc    Récupérer les statistiques des appels actifs (admin/debug)
// @access  Private
router.get('/active', authMiddleware, async (req, res) => {
  try {
    const activeCallsList = [];
    
    for (const [roomId, call] of activeCalls.entries()) {
      activeCallsList.push({
        roomId,
        patientId: call.patientId,
        doctorId: call.doctorId,
        status: call.status,
        createdAt: call.createdAt,
        duration: Math.floor((new Date() - call.createdAt) / 1000) // en secondes
      });
    }

    res.json({
      totalActiveCalls: activeCalls.size,
      calls: activeCallsList
    });

  } catch (error) {
    console.error('Erreur récupération appels actifs:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

//==============================================================
// ROUTE POUR NETTOYER LES APPELS EXPIRÉS (CRON JOB)
//==============================================================

// @route   POST /api/calls/cleanup
// @desc    Nettoyer les appels expirés (> 1 heure sans activité)
// @access  Private (À appeler périodiquement)
router.post('/cleanup', authMiddleware, async (req, res) => {
  try {
    const now = new Date();
    const expirationTime = 3600000; // 1 heure en millisecondes
    let cleanedCount = 0;

    for (const [roomId, call] of activeCalls.entries()) {
      if (now - call.createdAt > expirationTime) {
        activeCalls.delete(roomId);
        iceCandidatesStore.delete(`${roomId}_patient`);
        iceCandidatesStore.delete(`${roomId}_doctor`);
        cleanedCount++;
      }
    }

    console.log(`🧹 Nettoyage: ${cleanedCount} appel(s) expiré(s) supprimé(s)`);

    res.json({ 
      msg: 'Nettoyage effectué',
      cleaned: cleanedCount,
      remaining: activeCalls.size
    });

  } catch (error) {
    console.error('Erreur nettoyage appels:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

module.exports = router;