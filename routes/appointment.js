const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/authMiddleware');
const Appointment = require('../models/Appointment');
const User = require('../models/User');

//==============================================================
// ROUTES MÉDECIN (CRÉATION/MODIFICATION/SUPPRESSION/AFFICHAGE)
//==============================================================

// @route   POST /api/appointments/create
// @desc    Créer un nouveau créneau de rendez-vous (réservé aux médecins)
// @access  Private
router.post('/create', authMiddleware, async (req, res) => {
  const { date } = req.body;
  const doctorId = req.user.id;

  try {
    const user = await User.findById(doctorId);
    if (user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès non autorisé' });
    }

    const newAppointment = new Appointment({
      doctor: doctorId,
      date: new Date(date),
      // Le champ 'patient' est laissé vide (null/undefined) par défaut, indiquant la disponibilité
    });

    await newAppointment.save();
    res.status(201).json({ msg: 'Créneau créé avec succès', appointment: newAppointment });

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

// @route   DELETE /api/appointments/:id
// @desc    Supprimer un créneau de rendez-vous (réservé aux médecins)
// @access  Private
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const appointment = await Appointment.findById(req.params.id);

    if (!appointment) {
      return res.status(404).json({ msg: 'Créneau non trouvé' });
    }

    // Vérifie que le médecin est bien l'auteur du créneau
    if (appointment.doctor.toString() !== req.user.id) {
      return res.status(401).json({ msg: 'Non autorisé à supprimer ce créneau' });
    }

    // Si le créneau est déjà réservé, on peut choisir de l'interdire ou d'envoyer une notification
    if (appointment.patient) {
      return res.status(400).json({ msg: 'Impossible de supprimer un créneau déjà réservé. Veuillez l\'annuler d\'abord.' });
    }

    await appointment.deleteOne();

    res.json({ msg: 'Créneau supprimé' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

// @route   PUT /api/appointments/:id
// @desc    Mettre à jour un créneau (changer l'heure) (réservé aux médecins)
// @access  Private
router.put('/:id', authMiddleware, async (req, res) => {
  const { date } = req.body;
  
  // S'assurer que la date est fournie
  if (!date) {
    return res.status(400).json({ msg: 'Veuillez fournir une nouvelle date' });
  }

  try {
    let appointment = await Appointment.findById(req.params.id);

    if (!appointment) {
      return res.status(404).json({ msg: 'Créneau non trouvé' });
    }

    // Vérifie que le médecin est bien l'auteur du créneau
    if (appointment.doctor.toString() !== req.user.id) {
      return res.status(401).json({ msg: 'Non autorisé à modifier ce créneau' });
    }

    // Mise à jour de la date
    appointment.date = new Date(date);
    
    await appointment.save();

    res.json({ msg: 'Créneau mis à jour avec succès', appointment });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});


// @route   GET /api/appointments/doctor-appointments
// @desc    Récupérer tous les rendez-vous et créneaux d'un médecin
// @access  Private
router.get('/doctor-appointments', authMiddleware, async (req, res) => {
  const doctorId = req.user.id;
  try {
    // S'assurer que l'utilisateur est un médecin (bonne pratique)
    const user = await User.findById(doctorId);
    if (user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès non autorisé : réservé aux médecins.' });
    }

    // NOUVEAU: Ajout de la condition pour ne prendre que les rendez-vous qui sont dans le futur ($gt: new Date())
    const appointments = await Appointment.find({ 
        doctor: doctorId,
        date: { $gt: new Date() } // Seuls les rendez-vous futurs seront affichés
    })
      .populate('patient', 'firstname lastname') // Popule le patient si le créneau est réservé
      .sort('date'); // Trie par ordre chronologique
      
    res.json(appointments);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

// @route   GET /api/appointments/patient-appointments
// @desc    Récupérer les rendez-vous réservés par le patient connecté
// @access  Private
router.get('/patient-appointments', authMiddleware, async (req, res) => {
    const patientId = req.user.id;
    try {
        const appointments = await Appointment.find({ patient: patientId })
            .populate('doctor', 'firstname lastname speciality') // Popule le médecin
            .sort('date'); // Trie par date
        res.json(appointments);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Erreur serveur');
    }
});


//==============================================================
// NOUVELLES ROUTES PATIENT (RECHERCHE ET RÉSERVATION)
//==============================================================

// @route   GET /api/appointments/specialties
// @desc    Récupérer la liste des spécialités uniques des médecins
// @access  Private (Patient doit être connecté)
router.get('/specialties', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (user.userType !== 'patient') {
      return res.status(403).json({ msg: 'Accès non autorisé : réservé aux patients.' });
    }

    // Aggregation pour trouver toutes les spécialités uniques des utilisateurs de type 'medecin'
    const specialties = await User.aggregate([
      { $match: { userType: 'medecin', speciality: { $ne: null } } }, 
      { $group: { _id: '$speciality' } }, 
      { $sort: { _id: 1 } } 
    ]);

    // Mappe pour retourner juste un tableau de chaînes
    const specialtyList = specialties.map(s => s._id);

    res.json(specialtyList);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

// @route   GET /api/appointments/doctors-by-specialty/:speciality
// @desc    Récupérer les médecins pour une spécialité donnée
// @access  Private (Patient doit être connecté)
router.get('/doctors-by-specialty/:speciality', authMiddleware, async (req, res) => {
  const { speciality } = req.params;
  try {
    const user = await User.findById(req.user.id);
    if (user.userType !== 'patient') {
      return res.status(403).json({ msg: 'Accès non autorisé : réservé aux patients.' });
    }

    const doctors = await User.find({
      userType: 'medecin',
      speciality: speciality
    }).select('id firstname lastname speciality'); 

    res.json(doctors);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

// @route   GET /api/appointments/available-slots/:doctorId
// @desc    Récupérer les créneaux disponibles pour un médecin spécifique
// @access  Private (Patient doit être connecté)
router.get('/available-slots/:doctorId', authMiddleware, async (req, res) => {
  const { doctorId } = req.params;
  try {
    const user = await User.findById(req.user.id);
    if (user.userType !== 'patient') {
      return res.status(403).json({ msg: 'Accès non autorisé : réservé aux patients.' });
    }

    // Vérification que le doctorId est bien un médecin (optionnel mais prudent)
    const doctor = await User.findById(doctorId);
    if (!doctor || doctor.userType !== 'medecin') {
      return res.status(404).json({ msg: 'Médecin non trouvé.' });
    }

    // Trouver les créneaux futurs, disponibles (où patient est null) pour ce docteur
    const availableSlots = await Appointment.find({
      doctor: doctorId,
      patient: { $exists: false }, // Le champ patient est absent ou null
      date: { $gt: new Date() } // Seulement les rendez-vous futurs
    }).sort('date'); 

    res.json(availableSlots);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});


// @route   POST /api/appointments/reserve/:appointmentId
// @desc    Réserver un créneau disponible
// @access  Private (Patient doit être connecté)
router.post('/reserve/:appointmentId', authMiddleware, async (req, res) => {
  const { appointmentId } = req.params;
  const patientId = req.user.id;

  try {
    const user = await User.findById(patientId);
    if (user.userType !== 'patient') {
      return res.status(403).json({ msg: 'Accès non autorisé : réservé aux patients.' });
    }

    // Trouver et mettre à jour le créneau en une seule opération pour garantir l'atomicité
    const appointment = await Appointment.findOneAndUpdate(
      {
        _id: appointmentId,
        patient: { $exists: false }, // Vérifie qu'il est disponible
        date: { $gt: new Date() }    // Vérifie qu'il est futur
      },
      {
        $set: { patient: patientId }
      },
      {
        new: true // Retourne le document mis à jour
      }
    ).populate('doctor', 'firstname lastname speciality');

    if (!appointment) {
      return res.status(404).json({ msg: 'Créneau non trouvé, déjà réservé ou passé.' });
    }

    res.json({ msg: 'Rendez-vous réservé avec succès ! ✅', appointment });

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

// @route   POST /api/appointments/cancel/:appointmentId
// @desc    Annuler un rendez-vous réservé par le patient
// @access  Private (Patient doit être connecté)
router.post('/cancel/:appointmentId', authMiddleware, async (req, res) => {
  const { appointmentId } = req.params;
  const patientId = req.user.id;

  try {
    const user = await User.findById(patientId);
    if (user.userType !== 'patient') {
      return res.status(403).json({ msg: 'Accès non autorisé : réservé aux patients.' });
    }

    // Trouver le rendez-vous et vérifier qu'il appartient bien au patient
    const appointment = await Appointment.findOne({
      _id: appointmentId,
      patient: patientId,
      date: { $gt: new Date() } // Ne peut annuler que les rendez-vous futurs
    });

    if (!appointment) {
      return res.status(404).json({ 
        msg: 'Rendez-vous non trouvé, déjà passé ou ne vous appartenant pas.' 
      });
    }

    // Libérer le créneau en retirant le patient
    appointment.patient = undefined;
    await appointment.save();

    res.json({ msg: 'Rendez-vous annulé avec succès ! ✅', appointment });

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

// routes/appointment.js (Ajouter cette route avant 'module.exports = router;')

// @route   GET /api/appointments/patients
// @desc    Récupérer la liste des patients uniques ayant eu un RDV confirmé avec le docteur
// @access  Private (Médecin doit être connecté)
router.get('/patients', authMiddleware, async (req, res) => {
  const doctorId = req.user.id;

  try {
    const user = await User.findById(doctorId);
    if (user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès non autorisé : réservé aux médecins.' });
    }

    // 1. Trouver tous les rendez-vous confirmés pour ce docteur
    const confirmedAppointments = await Appointment.find({
      doctor: doctorId,
      patient: { $ne: null } 
    })
    .select('patient date')
    .populate({
      path: 'patient',
      select: '-password -userType'
    })
    .sort({ date: -1 }); // Trier par date décroissante

    // 2. Grouper les rendez-vous par patient
    const patientsWithHistory = {};
    
    confirmedAppointments.forEach(appointment => {
      if (appointment.patient) {
        const patientId = appointment.patient._id.toString();
        
        if (!patientsWithHistory[patientId]) {
          patientsWithHistory[patientId] = {
            patient: appointment.patient,
            appointments: []
          };
        }
        
        patientsWithHistory[patientId].appointments.push({
          _id: appointment._id,
          date: appointment.date,
          status: appointment.date < new Date() ? 'Terminé' : 'À venir'
        });
      }
    });

    // 3. Convertir l'objet en tableau
    const patientsList = Object.values(patientsWithHistory);

    res.json(patientsList);

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

// @route   GET /api/appointments/patient-history/:patientId
// @desc    Récupérer l'historique complet des rendez-vous avec un patient spécifique
// @access  Private (Médecin doit être connecté)
router.get('/patient-history/:patientId', authMiddleware, async (req, res) => {
  const doctorId = req.user.id;
  const { patientId } = req.params;

  try {
    const user = await User.findById(doctorId);
    if (user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès non autorisé : réservé aux médecins.' });
    }

    // Récupérer tous les rendez-vous avec ce patient
    const patientAppointments = await Appointment.find({
      doctor: doctorId,
      patient: patientId
    })
    .select('date')
    .sort({ date: -1 })
    .populate({
      path: 'patient',
      select: '-password -userType'
    });

    if (patientAppointments.length === 0) {
      return res.status(404).json({ msg: 'Aucun rendez-vous trouvé avec ce patient.' });
    }

    // Structurer la réponse
    const patientHistory = {
      patient: patientAppointments[0].patient, // Le patient est le même pour tous les rendez-vous
      appointments: patientAppointments.map(apt => ({
        _id: apt._id,
        date: apt.date,
        status: apt.date < new Date() ? 'Terminé' : 'À venir',
        formattedDate: apt.date.toLocaleString('fr-FR')
      }))
    };

    res.json(patientHistory);

  } catch (err) {
    console.error(err.message);
    res.status(500).send('Erreur serveur');
  }
});

// @route   GET /api/appointments/check-teleconsultation
// @desc    Vérifier si le patient a un rendez-vous imminent (dans les 10 minutes)
// @access  Private (Patient doit être connecté)
router.get('/check-teleconsultation', authMiddleware, async (req, res) => {
  const userId = req.user.id;
  const now = new Date();
  
  // Fenêtre de temps: du passé très récent (tolérance de 10 min) jusqu'à +10 minutes dans le futur
  const pastTenMinutes = new Date(now.getTime() - 10 * 60000); // 10 minutes en arrière (tolérance d'arrivée tardive)
  const futureTenMinutes = new Date(now.getTime() + 10 * 60000); // 10 minutes en avant (accès anticipé)

  try {
    const user = await User.findById(userId);
    
    // Vérifier si l'utilisateur est un patient
    if (user.userType !== 'patient') {
      // Les médecins ont toujours accès à la salle, mais vérifions s'ils ont un rdv pour la sécurité
      // Si l'appel vient du docteur, on peut lui laisser l'accès pour tous ses prochains rdv.
      // Pour être strict, on renvoie une erreur si ce n'est pas un patient dans cette route patient.
      return res.status(403).json({ accessGranted: false, msg: 'Accès non autorisé : réservé aux patients.' });
    }

    // Rechercher un rendez-vous confirmé (patient non nul) pour ce patient
    const appointment = await Appointment.findOne({
      patient: userId,
      date: {
        $gte: pastTenMinutes, // Date du rdv est après il y a 10 minutes (déjà commencé)
        $lte: futureTenMinutes, // Date du rdv est avant dans 10 minutes
      },
    }).select('doctor date'); // On sélectionne le docteur pour l'ID de la salle d'appel

    if (appointment) {
      // On retourne l'ID du rendez-vous et du docteur (pour la room WebRTC)
      return res.json({
        accessGranted: true,
        appointment: {
          _id: appointment._id,
          date: appointment.date,
          doctorId: appointment.doctor // ID du docteur pour la salle
        }
      });
    } else {
      return res.json({ accessGranted: false, msg: 'Aucun rendez-vous imminent trouvé.' });
    }
  } catch (err) {
    console.error('Erreur de vérification téléconsultation:', err.message);
    res.status(500).json({ accessGranted: false, msg: 'Erreur serveur.' });
  }
});

// @route   PUT /api/appointments/:id/notes
// @desc    Sauvegarder les notes cliniques d'une consultation (médecin uniquement)
// @access  Private
router.put('/:id/notes', authMiddleware, async (req, res) => {
  try {
    const { notes } = req.body;

    const user = await User.findById(req.user.id);
    if (!user || user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Réservé aux médecins' });
    }

    const appointment = await Appointment.findOneAndUpdate(
      { _id: req.params.id, doctor: req.user.id },
      {
        $set: {
          consultationNotes: notes,
          notesUpdatedAt: new Date(),
        }
      },
      { new: true }
    );

    if (!appointment) {
      return res.status(404).json({ msg: 'Rendez-vous non trouvé ou accès non autorisé' });
    }

    res.json({ msg: 'Notes sauvegardées', appointment });
  } catch (err) {
    console.error('Erreur PUT /appointments/:id/notes :', err.message);
    res.status(500).send('Erreur serveur');
  }
});

module.exports = router;