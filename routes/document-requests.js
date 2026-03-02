// routes/document-requests.js
const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/authMiddleware');
const DocumentRequest = require('../models/DocumentRequest');
const User = require('../models/User');

// @route   POST /api/document-requests
// @desc    Créer une demande de document (Patient)
// @access  Private (Patient seulement)
router.post('/', authMiddleware, async (req, res) => {
  try {
    // Vérifier que l'utilisateur est un patient
    if (req.user.userType !== 'patient') {
      return res.status(403).json({ msg: 'Accès réservé aux patients' });
    }

    const { doctorId, documentType, title, description, urgency } = req.body;

    // Validation
    if (!doctorId || !documentType || !title) {
      return res.status(400).json({ msg: 'Données manquantes' });
    }

    // Vérifier que le médecin existe
    const doctor = await User.findById(doctorId);
    if (!doctor || doctor.userType !== 'medecin') {
      return res.status(404).json({ msg: 'Médecin non trouvé' });
    }

    // Créer la demande
    const documentRequest = new DocumentRequest({
      patient: req.user.id,
      doctor: doctorId,
      documentType,
      title,
      description: description || '',
      urgency: urgency || 'normal'
    });

    await documentRequest.save();

    // Populer pour la réponse
    await documentRequest.populate('patient', 'firstname lastname email');
    await documentRequest.populate('doctor', 'firstname lastname speciality');

    res.status(201).json({
      msg: 'Demande créée avec succès',
      request: documentRequest
    });

  } catch (error) {
    console.error('❌ Erreur création demande:', error);
    res.status(500).json({ 
      msg: 'Erreur serveur',
      error: error.message 
    });
  }
});

// @route   GET /api/document-requests/patient/me
// @desc    Récupérer les demandes du patient connecté
// @access  Private (Patient seulement)
router.get('/patient/me', authMiddleware, async (req, res) => {
  try {
    // Vérifier que l'utilisateur est un patient
    if (req.user.userType !== 'patient') {
      return res.status(403).json({ msg: 'Accès réservé aux patients' });
    }

    const { status } = req.query;
    const filter = { patient: req.user.id };
    
    if (status) {
      filter.status = status;
    }

    const requests = await DocumentRequest.find(filter)
      .populate('patient', 'firstname lastname email')
      .populate('doctor', 'firstname lastname speciality')
      .populate('completedDocument')
      .sort({ createdAt: -1 });

    res.json(requests);
  } catch (error) {
    console.error('❌ Erreur récupération demandes patient:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/document-requests/doctor
// @desc    Récupérer les demandes reçues par le médecin connecté
// @access  Private (Médecin seulement)
router.get('/doctor', authMiddleware, async (req, res) => {
  try {
    // Vérifier que l'utilisateur est un médecin
    if (req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    const { status } = req.query;
    const filter = { doctor: req.user.id };
    
    if (status) {
      filter.status = status;
    }

    const requests = await DocumentRequest.find(filter)
      .populate('patient', 'firstname lastname email')
      .populate('doctor', 'firstname lastname speciality')
      .populate('completedDocument')
      .sort({ createdAt: -1 });

    res.json(requests);
  } catch (error) {
    console.error('❌ Erreur récupération demandes médecin:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/document-requests/doctor/pending-count
// @desc    Compter les demandes en attente pour le médecin
// @access  Private (Médecin seulement)
router.get('/doctor/pending-count', authMiddleware, async (req, res) => {
  try {
    if (req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    const count = await DocumentRequest.countDocuments({
      doctor: req.user.id,
      status: 'pending'
    });

    res.json({ count });
  } catch (error) {
    console.error('❌ Erreur comptage demandes:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/document-requests/:id
// @desc    Récupérer une demande spécifique
// @access  Private
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const request = await DocumentRequest.findById(req.params.id)
      .populate('patient', 'firstname lastname email')
      .populate('doctor', 'firstname lastname speciality')
      .populate('completedDocument');

    if (!request) {
      return res.status(404).json({ msg: 'Demande non trouvée' });
    }

    // Vérifier les permissions
    if (request.doctor._id.toString() !== req.user.id && 
        request.patient._id.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Accès non autorisé' });
    }

    res.json(request);
  } catch (error) {
    console.error('❌ Erreur récupération demande:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   PUT /api/document-requests/:id/approve
// @desc    Approuver une demande
// @access  Private (Médecin seulement)
router.put('/:id/approve', authMiddleware, async (req, res) => {
  try {
    if (req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    const request = await DocumentRequest.findById(req.params.id);

    if (!request) {
      return res.status(404).json({ msg: 'Demande non trouvée' });
    }

    // Vérifier que c'est bien le médecin concerné
    if (request.doctor.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Accès non autorisé' });
    }

    // Vérifier le statut
    if (request.status !== 'pending') {
      return res.status(400).json({ msg: 'Cette demande a déjà été traitée' });
    }

    const { message } = req.body;
    await request.approve(message);

    await request.populate('patient', 'firstname lastname email');
    await request.populate('doctor', 'firstname lastname speciality');

    res.json({
      msg: 'Demande approuvée',
      request
    });

  } catch (error) {
    console.error('❌ Erreur approbation demande:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   PUT /api/document-requests/:id/reject
// @desc    Rejeter une demande
// @access  Private (Médecin seulement)
router.put('/:id/reject', authMiddleware, async (req, res) => {
  try {
    if (req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    const request = await DocumentRequest.findById(req.params.id);

    if (!request) {
      return res.status(404).json({ msg: 'Demande non trouvée' });
    }

    // Vérifier que c'est bien le médecin concerné
    if (request.doctor.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Accès non autorisé' });
    }

    // Vérifier le statut
    if (request.status !== 'pending') {
      return res.status(400).json({ msg: 'Cette demande a déjà été traitée' });
    }

    const { message } = req.body;
    
    if (!message) {
      return res.status(400).json({ msg: 'Un message de justification est requis' });
    }

    await request.reject(message);

    await request.populate('patient', 'firstname lastname email');
    await request.populate('doctor', 'firstname lastname speciality');

    res.json({
      msg: 'Demande rejetée',
      request
    });

  } catch (error) {
    console.error('❌ Erreur rejet demande:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   PUT /api/document-requests/:id/complete
// @desc    Marquer une demande comme complétée (après upload du document)
// @access  Private (Médecin seulement)
router.put('/:id/complete', authMiddleware, async (req, res) => {
  try {
    if (req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    const request = await DocumentRequest.findById(req.params.id);

    if (!request) {
      return res.status(404).json({ msg: 'Demande non trouvée' });
    }

    // Vérifier que c'est bien le médecin concerné
    if (request.doctor.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Accès non autorisé' });
    }

    // Vérifier le statut
    if (request.status !== 'approved') {
      return res.status(400).json({ msg: 'La demande doit être approuvée avant d\'être complétée' });
    }

    const { documentId } = req.body;

    if (!documentId) {
      return res.status(400).json({ msg: 'L\'ID du document est requis' });
    }

    await request.complete(documentId);

    await request.populate('patient', 'firstname lastname email');
    await request.populate('doctor', 'firstname lastname speciality');
    await request.populate('completedDocument');

    res.json({
      msg: 'Demande complétée',
      request
    });

  } catch (error) {
    console.error('❌ Erreur complétion demande:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   DELETE /api/document-requests/:id
// @desc    Supprimer une demande (Patient seulement si pending)
// @access  Private
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const request = await DocumentRequest.findById(req.params.id);

    if (!request) {
      return res.status(404).json({ msg: 'Demande non trouvée' });
    }

    // Vérifier que c'est le patient qui a créé la demande
    if (request.patient.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Accès non autorisé' });
    }

    // On ne peut supprimer que les demandes en attente
    if (request.status !== 'pending') {
      return res.status(400).json({ msg: 'Seules les demandes en attente peuvent être supprimées' });
    }

    await request.deleteOne();

    res.json({ msg: 'Demande supprimée avec succès' });

  } catch (error) {
    console.error('❌ Erreur suppression demande:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/document-requests/stats/doctor
// @desc    Statistiques des demandes pour le médecin
// @access  Private (Médecin seulement)
router.get('/stats/doctor', authMiddleware, async (req, res) => {
  try {
    if (req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    const stats = await DocumentRequest.aggregate([
      {
        $match: {
          doctor: req.user.id
        }
      },
      {
        $facet: {
          total: [{ $count: "count" }],
          byStatus: [
            { $group: { _id: "$status", count: { $sum: 1 } } }
          ],
          byUrgency: [
            { $group: { _id: "$urgency", count: { $sum: 1 } } }
          ],
          byType: [
            { $group: { _id: "$documentType", count: { $sum: 1 } } }
          ]
        }
      }
    ]);

    res.json(stats[0]);
  } catch (error) {
    console.error('❌ Erreur statistiques demandes:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

module.exports = router;