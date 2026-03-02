// routes/adminRoutes.js
// ─────────────────────────────────────────────────────────────────────────────
// Toutes les routes consommées par AdminDashboard.js
//
// Routes du TABLEAU DE BORD (déjà gérées inline dans server.js — répliquées ici
// pour centraliser, mais server.js peut garder les siennes si vous préférez) :
//   GET  /api/admin/stats                → statistiques globales
//   GET  /api/admin/recent-users         → 10 derniers inscrits
//   GET  /api/admin/recent-appointments  → 10 derniers rendez-vous
//
// Routes des ONGLETS (manquantes — c'est la cause des erreurs) :
//   GET  /api/admin/users                → liste complète des utilisateurs
//   PUT  /api/admin/users/:id/suspend    → suspendre / réactiver un compte
//   DEL  /api/admin/users/:id            → supprimer un compte
//   GET  /api/admin/appointments         → tous les rendez-vous (paginés)
//   GET  /api/admin/consultations-stats  → statistiques agrégées téléconsultations
// ─────────────────────────────────────────────────────────────────────────────

const express     = require('express');
const router      = express.Router();
const mongoose    = require('mongoose');

const User               = require('../models/User');
const Appointment        = require('../models/Appointment');
const SuspensionRequest  = require('../models/SuspensionRequest');

// Charge ConsultationRecord seulement si le modèle existe dans votre projet
let ConsultationRecord = null;
try { ConsultationRecord = require('../models/ConsultationRecord'); } catch (_) {}

const { authMiddleware, isAdmin } = require('../middleware/authMiddleware');

// Raccourci : toutes les routes admin exigent auth + rôle admin
const guard = [authMiddleware, isAdmin];

// ─────────────────────────────────────────────────────────────────────────────
// TABLEAU DE BORD
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/admin/stats
router.get('/stats', guard, async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayEnd = new Date(today);
    todayEnd.setHours(23, 59, 59, 999);

    const [
      totalPatients,
      totalDoctors,
      totalAppointments,
      todayAppointments,
      pendingAppointments,   // créneaux sans patient (libres)
      totalConsultations,    // fiches finalisées si ConsultationRecord existe
    ] = await Promise.all([
      User.countDocuments({ userType: 'patient' }),
      User.countDocuments({ userType: 'medecin' }),
      Appointment.countDocuments(),
      Appointment.countDocuments({ date: { $gte: today, $lte: todayEnd } }),
      Appointment.countDocuments({ patient: { $exists: false } }),
      ConsultationRecord
        ? ConsultationRecord.countDocuments({ status: 'finalized' })
        : Promise.resolve(null),
    ]);

    res.json({
      success: true,
      stats: {
        totalPatients,
        totalDoctors,
        totalAppointments,
        todayAppointments,
        pendingAppointments,
        totalConsultations,   // null si le modèle n'existe pas encore
      },
    });
  } catch (err) {
    console.error('❌ GET /admin/stats :', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// GET /api/admin/recent-users
router.get('/recent-users', guard, async (req, res) => {
  try {
    const users = await User.find()
      .select('firstname lastname email userType createdAt suspended')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();
    res.json({ success: true, data: users });
  } catch (err) {
    console.error('❌ GET /admin/recent-users :', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// GET /api/admin/recent-appointments
router.get('/recent-appointments', guard, async (req, res) => {
  try {
    const appointments = await Appointment.find()
      .populate('doctor',  'firstname lastname speciality')
      .populate('patient', 'firstname lastname email')
      .sort({ date: -1 })
      .limit(10)
      .lean();
    res.json({ success: true, data: appointments });
  } catch (err) {
    console.error('❌ GET /admin/recent-appointments :', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// ONGLET UTILISATEURS
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/admin/users
// Retourne tous les utilisateurs (sans le mot de passe)
// Paramètres query optionnels : ?type=patient|medecin|admin&search=texte
router.get('/users', guard, async (req, res) => {
  try {
    const { type, search } = req.query;

    const filter = {};
    if (type && type !== 'all') filter.userType = type;
    if (search) {
      const q = search.trim();
      filter.$or = [
        { firstname: { $regex: q, $options: 'i' } },
        { lastname:  { $regex: q, $options: 'i' } },
        { email:     { $regex: q, $options: 'i' } },
      ];
    }

    const users = await User.find(filter)
      .select('-password')          // ne jamais renvoyer le mot de passe
      .sort({ createdAt: -1 })
      .lean();

    res.json({ success: true, users });
  } catch (err) {
    console.error('❌ GET /admin/users :', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// PUT /api/admin/users/:id/suspend
// Body : { suspended: true|false }
// Bascule le statut suspended d'un compte (interdit sur les admins)
router.put('/users/:id/suspend', guard, async (req, res) => {
  try {
    const target = await User.findById(req.params.id);
    if (!target) {
      return res.status(404).json({ success: false, msg: 'Utilisateur introuvable' });
    }
    if (target.userType === 'admin') {
      return res.status(403).json({ success: false, msg: 'Impossible de suspendre un administrateur' });
    }

    // On lit la valeur envoyée par le frontend, ou on bascule si absent
    const newState = req.body.suspended !== undefined
      ? Boolean(req.body.suspended)
      : !target.suspended;

    target.suspended = newState;
    await target.save();

    console.log(`🔐 Compte ${newState ? 'suspendu' : 'réactivé'} — ${target.email} (par admin ${req.user.id})`);

    res.json({
      success: true,
      msg: `Compte ${newState ? 'suspendu' : 'réactivé'} avec succès`,
      user: {
        _id:       target._id,
        suspended: target.suspended,
        firstname: target.firstname,
        lastname:  target.lastname,
      },
    });
  } catch (err) {
    console.error('❌ PUT /admin/users/:id/suspend :', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// POST /api/admin/users/:id/reset-password
// Génère un lien de réinitialisation et l'envoie par email à l'utilisateur
router.post('/users/:id/reset-password', guard, async (req, res) => {
  try {
    const target = await User.findById(req.params.id);
    if (!target) {
      return res.status(404).json({ success: false, msg: 'Utilisateur introuvable' });
    }
    if (target.userType === 'admin') {
      return res.status(403).json({ success: false, msg: 'Impossible de réinitialiser le mot de passe d\'un administrateur' });
    }

    // Générer un token de reset sécurisé (expire dans 1h)
    const crypto = require('crypto');
    const resetToken = crypto.randomBytes(32).toString('hex');
    target.resetToken       = resetToken;
    target.resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1h
    await target.save();

    // Envoyer l'email de réinitialisation
    const { sendResetPasswordEmail } = require('../utils/mailer');
    await sendResetPasswordEmail(target.email, target.firstname, resetToken);

    console.log(`🔑 Reset password envoyé à ${target.email} (par admin ${req.user.id})`);

    res.json({
      success: true,
      msg: `Un email de réinitialisation a été envoyé à ${target.email}`,
    });

  } catch (err) {
    console.error('❌ POST /admin/users/:id/reset-password :', err.message);
    res.status(500).json({ success: false, msg: 'Erreur lors de l\'envoi de l\'email' });
  }
});

// DELETE /api/admin/users/:id
// Supprime définitivement un compte (interdit sur les admins)
router.delete('/users/:id', guard, async (req, res) => {
  try {
    // Empêcher l'auto-suppression
    if (req.params.id === req.user.id) {
      return res.status(403).json({ success: false, msg: 'Vous ne pouvez pas supprimer votre propre compte' });
    }

    const target = await User.findById(req.params.id);
    if (!target) {
      return res.status(404).json({ success: false, msg: 'Utilisateur introuvable' });
    }
    if (target.userType === 'admin') {
      return res.status(403).json({ success: false, msg: 'Impossible de supprimer un administrateur' });
    }

    const name = `${target.firstname} ${target.lastname}`;
    await User.findByIdAndDelete(req.params.id);

    console.log(`🗑️  Compte supprimé — ${target.email} (par admin ${req.user.id})`);

    res.json({ success: true, msg: `Compte de ${name} supprimé définitivement` });
  } catch (err) {
    console.error('❌ DELETE /admin/users/:id :', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// ONGLET RENDEZ-VOUS
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/admin/appointments
// Retourne tous les rendez-vous, peuplés médecin + patient
router.get('/appointments', guard, async (req, res) => {
  try {
    const appointments = await Appointment.find()
      .populate('doctor',  'firstname lastname speciality')
      .populate('patient', 'firstname lastname email')
      .sort({ date: -1 })
      .lean();

    res.json({ success: true, appointments });
  } catch (err) {
    console.error('❌ GET /admin/appointments :', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// ONGLET CONSULTATIONS — statistiques agrégées uniquement
// (le contenu médical n'est PAS exposé à l'admin — confidentialité)
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/admin/consultations-stats
router.get('/consultations-stats', guard, async (req, res) => {
  try {

    // ── Cas 1 : ConsultationRecord existe → agrégation complète ──────────────
    if (ConsultationRecord) {
      const [
        total,
        finalized,
        withDiagnosis,
        withPrescription,
        durationAgg,
        topDoctorsRaw,
        byMonthRaw,
      ] = await Promise.all([

        ConsultationRecord.countDocuments(),
        ConsultationRecord.countDocuments({ status: 'finalized' }),

        ConsultationRecord.countDocuments({
          status: 'finalized',
          diagnosis: { $exists: true, $ne: '' },
        }),

        ConsultationRecord.countDocuments({
          status: 'finalized',
          'medications.0': { $exists: true },
        }),

        // Durée moyenne des appels (en secondes)
        ConsultationRecord.aggregate([
          { $match: { status: 'finalized', callDuration: { $gt: 0 } } },
          { $group: { _id: null, avg: { $avg: '$callDuration' }, total: { $sum: '$callDuration' } } },
        ]),

        // Top 10 médecins par nombre de consultations finalisées
        ConsultationRecord.aggregate([
          { $match: { status: 'finalized' } },
          { $group: {
            _id:           '$doctor',
            count:         { $sum: 1 },
            totalDuration: { $sum: '$callDuration' },
          }},
          { $sort: { count: -1 } },
          { $limit: 10 },
          { $lookup: {
            from:         'users',
            localField:   '_id',
            foreignField: '_id',
            as:           'doctorInfo',
          }},
          { $unwind: { path: '$doctorInfo', preserveNullAndEmptyArrays: true } },
          { $project: {
            _id:           1,
            count:         1,
            totalDuration: 1,
            firstname:     '$doctorInfo.firstname',
            lastname:      '$doctorInfo.lastname',
            speciality:    '$doctorInfo.speciality',
          }},
        ]),

        // Activité par mois (6 derniers mois)
        ConsultationRecord.aggregate([
          { $match: {
            status: 'finalized',
            finalizedAt: { $gte: new Date(Date.now() - 180 * 24 * 3600 * 1000) },
          }},
          { $group: {
            _id: {
              year:  { $year:  '$finalizedAt' },
              month: { $month: '$finalizedAt' },
            },
            count: { $sum: 1 },
          }},
          { $sort: { '_id.year': 1, '_id.month': 1 } },
        ]),
      ]);

      // Formater byMonth pour le graphique
      const MONTHS = ['Jan','Fév','Mar','Avr','Mai','Jun','Jul','Aoû','Sep','Oct','Nov','Déc'];
      const byMonth = byMonthRaw.map(m => ({
        label: `${MONTHS[m._id.month - 1]} ${m._id.year}`,
        count: m.count,
      }));

      const avgDuration    = durationAgg[0]?.avg  || 0;
      const totalDuration  = durationAgg[0]?.total || 0;
      const finalizedRate  = total > 0 ? Math.round((finalized / total) * 100) : 0;

      return res.json({
        success: true,
        stats: {
          total,
          finalized,
          finalizedRate,
          withDiagnosis,
          withPrescription,
          avgDuration,    // secondes
          totalDuration,  // secondes
          topDoctors: topDoctorsRaw,
          byMonth,
        },
      });
    }

    // ── Cas 2 : ConsultationRecord n'existe pas encore ────────────────────────
    // On agrège depuis le champ callDuration des Appointments (données legacy)
    const [
      totalAppointments,
      withCallDuration,
      durationAgg,
      topDoctorsRaw,
    ] = await Promise.all([
      Appointment.countDocuments({ patient: { $exists: true, $ne: null } }),
      Appointment.countDocuments({ callDuration: { $gt: 0 } }),
      Appointment.aggregate([
        { $match: { callDuration: { $gt: 0 } } },
        { $group: { _id: null, avg: { $avg: '$callDuration' }, total: { $sum: '$callDuration' } } },
      ]),
      Appointment.aggregate([
        { $match: { callDuration: { $gt: 0 } } },
        { $group: { _id: '$doctor', count: { $sum: 1 }, totalDuration: { $sum: '$callDuration' } } },
        { $sort: { count: -1 } },
        { $limit: 10 },
        { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'doctorInfo' } },
        { $unwind: { path: '$doctorInfo', preserveNullAndEmptyArrays: true } },
        { $project: { _id: 1, count: 1, totalDuration: 1, firstname: '$doctorInfo.firstname', lastname: '$doctorInfo.lastname', speciality: '$doctorInfo.speciality' } },
      ]),
    ]);

    return res.json({
      success: true,
      stats: {
        total:           withCallDuration,
        finalized:       withCallDuration,
        finalizedRate:   totalAppointments > 0 ? Math.round((withCallDuration / totalAppointments) * 100) : 0,
        withDiagnosis:   null,
        withPrescription: null,
        avgDuration:     durationAgg[0]?.avg   || 0,
        totalDuration:   durationAgg[0]?.total || 0,
        topDoctors:      topDoctorsRaw,
        byMonth:         [],
      },
    });

  } catch (err) {
    console.error('❌ GET /admin/consultations-stats :', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});



// ─────────────────────────────────────────────────────────────────────────────
// DEMANDES DE DÉBLOCAGE DE COMPTE
// ─────────────────────────────────────────────────────────────────────────────

// POST /api/admin/suspension-requests
// Route PUBLIQUE — aucun token requis (l'utilisateur ne peut pas se connecter)
// Body : { firstname, lastname, email, message }
router.post('/suspension-requests', async (req, res) => {
  try {
    const { firstname, lastname, email, message } = req.body;

    if (!firstname?.trim() || !lastname?.trim() || !email?.trim() || !message?.trim()) {
      return res.status(400).json({ success: false, msg: 'Tous les champs sont obligatoires.' });
    }
    if (message.trim().length < 20) {
      return res.status(400).json({ success: false, msg: 'Le message doit faire au moins 20 caractères.' });
    }

    // Essayer de retrouver l'utilisateur par email pour lier la demande
    const linkedUser = await User.findOne({ email: email.trim().toLowerCase(), suspended: true }).lean();

    const request = new SuspensionRequest({
      firstname: firstname.trim(),
      lastname:  lastname.trim(),
      email:     email.trim().toLowerCase(),
      message:   message.trim(),
      user:      linkedUser?._id || null,
    });

    await request.save();
    console.log(`📬 Demande de déblocage reçue — ${email}`);

    res.status(201).json({
      success: true,
      msg: "Votre demande a bien été envoyée. L'administrateur vous contactera dès que possible.",
    });

  } catch (err) {
    console.error('❌ POST /admin/suspension-requests :', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur. Veuillez réessayer.' });
  }
});

// GET /api/admin/suspension-requests
// Route PRIVÉE admin — liste toutes les demandes, non-lues en premier
router.get('/suspension-requests', guard, async (req, res) => {
  try {
    const requests = await SuspensionRequest.find()
      .populate('user', 'firstname lastname email suspended userType')
      .sort({ read: 1, createdAt: -1 }) // non-lus en premier, puis par date
      .lean();

    const unreadCount = requests.filter(r => !r.read).length;

    res.json({ success: true, data: requests, unreadCount });

  } catch (err) {
    console.error('❌ GET /admin/suspension-requests :', err.message);
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// PUT /api/admin/suspension-requests/:id/read
// Marquer une demande comme lue
router.put('/suspension-requests/:id/read', guard, async (req, res) => {
  try {
    await SuspensionRequest.findByIdAndUpdate(req.params.id, { read: true });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

// DELETE /api/admin/suspension-requests/:id
// Supprimer une demande traitée
router.delete('/suspension-requests/:id', guard, async (req, res) => {
  try {
    await SuspensionRequest.findByIdAndDelete(req.params.id);
    res.json({ success: true, msg: 'Demande supprimée' });
  } catch (err) {
    res.status(500).json({ success: false, msg: 'Erreur serveur' });
  }
});

module.exports = router;