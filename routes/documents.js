// routes/documents.js - VERSION PRODUCTION CORRIGÉE
// ✅ Ordre des routes corrigé
// ✅ Route upload patient ajoutée et corrigée (plus de dépendance aux RDV)
// ✅ Gestion d'erreurs complète
// ✅ Validation des permissions
// ✅ ✅ DOSSIERS SÉPARÉS : medical-documents/ et patient-uploads/

const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { authMiddleware } = require('../middleware/authMiddleware');
const Document = require('../models/Document');
const User = require('../models/User');

// =====================================================
// CONFIGURATION MULTER POUR UPLOAD - MODIFIÉE ✅
// =====================================================
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    // ✅ MODIFICATION : dossier selon le type d'utilisateur
    let uploadDir;
    if (req.user.userType === 'medecin') {
      uploadDir = 'uploads/medical-documents/';
    } else {
      uploadDir = 'uploads/patient-uploads/';
    }
    
    // Créer le dossier s'il n'existe pas
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    // Générer un nom de fichier unique (inchangé)
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname);
    const basename = path.basename(file.originalname, ext).replace(/[^a-z0-9]/gi, '_');
    cb(null, basename + '-' + uniqueSuffix + ext);
  }
});

// Filtre des fichiers
const fileFilter = (req, file, cb) => {
  const allowedTypes = [
    'application/pdf',
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/gif'
  ];
  
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Type de fichier non autorisé. Formats acceptés : PDF, JPEG, PNG, GIF'), false);
  }
};

const upload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB
  }
});

// =====================================================
// ROUTES POST - UPLOADS
// =====================================================

// @route   POST /api/documents/upload
// @desc    Uploader un document médical (Médecin)
// @access  Private (Médecin seulement)
router.post('/upload', authMiddleware, upload.single('file'), async (req, res) => {
  try {
    // Vérifier que l'utilisateur est un médecin
    if (req.user.userType !== 'medecin') {
      // Supprimer le fichier uploadé
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    const { patientId, title, type, confidentiality, description, tags } = req.body;

    // Validation
    if (!patientId || !title || !req.file) {
      // Supprimer le fichier uploadé
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      return res.status(400).json({ msg: 'Données manquantes (patientId, title, file requis)' });
    }

    // Vérifier que le patient existe
    const patient = await User.findById(patientId);
    if (!patient || patient.userType !== 'patient') {
      // Supprimer le fichier uploadé
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      return res.status(404).json({ msg: 'Patient non trouvé' });
    }

    // Créer le document
    const document = new Document({
      title: title.trim(),
      description: description ? description.trim() : '',
      filePath: req.file.path,
      fileName: req.file.originalname,
      fileSize: req.file.size,
      fileType: req.file.mimetype,
      type: type || 'other',
      confidentiality: confidentiality || 'normal',
      patient: patientId,
      doctor: req.user.id,
      uploadedBy: req.user.id,
      uploadedByType: 'medecin',  // ✅ AJOUTÉ : type d'uploader
      tags: tags ? (typeof tags === 'string' ? JSON.parse(tags) : tags) : []
    });

    await document.save();

    // Populer pour la réponse
    await document.populate('patient', 'firstname lastname email');
    await document.populate('doctor', 'firstname lastname speciality');

    res.status(201).json({
      msg: 'Document uploadé avec succès',
      document
    });

  } catch (error) {
    console.error('❌ Erreur upload document (médecin):', error);
    
    // Supprimer le fichier en cas d'erreur
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    
    res.status(500).json({ 
      msg: 'Erreur serveur',
      error: error.message 
    });
  }
});

// @route   POST /api/documents/patient/upload
// @desc    Uploader un document médical (Patient)
// @access  Private (Patient seulement)
router.post('/patient/upload', authMiddleware, upload.single('file'), async (req, res) => {
  try {
    // Vérifier que l'utilisateur est un patient
    if (req.user.userType !== 'patient') {
      // Supprimer le fichier uploadé
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      return res.status(403).json({ msg: 'Accès réservé aux patients' });
    }

    // Récupération des données
    const { title, category, description, doctorId } = req.body;

    // Validation incluant doctorId
    if (!title || !req.file || !doctorId) {
      // Supprimer le fichier uploadé
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      return res.status(400).json({ 
        msg: 'Données manquantes (title, file, doctorId requis)' 
      });
    }

    // Vérifier que le médecin existe
    const doctor = await User.findById(doctorId);
    if (!doctor || doctor.userType !== 'medecin') {
      // Supprimer le fichier uploadé
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      return res.status(404).json({ msg: 'Médecin non trouvé' });
    }

    // Créer le document
    const document = new Document({
      title: title.trim(),
      description: description ? description.trim() : '',
      filePath: req.file.path,
      fileName: req.file.originalname,
      fileSize: req.file.size,
      fileType: req.file.mimetype,
      type: 'other',
      confidentiality: 'normal',
      patient: req.user.id,
      doctor: doctorId,
      uploadedBy: req.user.id,
      uploadedByType: 'patient',  // ✅ AJOUTÉ : type d'uploader
      tags: category ? [category] : []
    });

    await document.save();

    // Populer pour la réponse
    await document.populate('patient', 'firstname lastname email');
    await document.populate('doctor', 'firstname lastname speciality');

    res.status(201).json({
      msg: 'Document partagé avec succès',
      document
    });

  } catch (error) {
    console.error('❌ Erreur upload document (patient):', error);
    
    // Supprimer le fichier en cas d'erreur
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    
    res.status(500).json({ 
      msg: 'Erreur serveur',
      error: error.message 
    });
  }
});

// =====================================================
// ROUTES GET - LISTINGS
// =====================================================

// @route   GET /api/documents/doctor
// @desc    Récupérer les documents d'un médecin
// @access  Private (Médecin)
router.get('/doctor', authMiddleware, async (req, res) => {
  try {
    if (req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    const documents = await Document.find({ doctor: req.user.id })
      .populate('patient', 'firstname lastname email')
      .populate('doctor', 'firstname lastname speciality')
      .sort({ createdAt: -1 });

    res.json(documents);
  } catch (error) {
    console.error('❌ Erreur récupération documents (médecin):', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/documents/patient/me
// @desc    Récupérer tous les documents du patient connecté
// @access  Private (Patient seulement)
router.get('/patient/me', authMiddleware, async (req, res) => {
  try {
    if (req.user.userType !== 'patient') {
      return res.status(403).json({ msg: 'Accès réservé aux patients' });
    }

    const documents = await Document.find({
      patient: req.user.id,
      isArchived: false
    })
      .populate('patient', 'firstname lastname email')
      .populate('doctor', 'firstname lastname speciality')
      .sort({ createdAt: -1 });

    res.json(documents);
  } catch (error) {
    console.error('❌ Erreur récupération documents (patient):', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/documents/patient/:patientId
// @desc    Récupérer les documents d'un patient spécifique
// @access  Private (Médecin)
router.get('/patient/:patientId', authMiddleware, async (req, res) => {
  try {
    if (req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    const documents = await Document.find({
      patient: req.params.patientId,
      doctor: req.user.id,
      isArchived: false
    })
      .populate('patient', 'firstname lastname email')
      .populate('doctor', 'firstname lastname speciality')
      .sort({ createdAt: -1 });

    res.json(documents);
  } catch (error) {
    console.error('❌ Erreur récupération documents (patient):', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/documents/stats/doctor
// @desc    Récupérer les statistiques des documents
// @access  Private (Médecin)
router.get('/stats/doctor', authMiddleware, async (req, res) => {
  try {
    if (req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    const stats = await Document.aggregate([
      {
        $match: {
          doctor: req.user.id
        }
      },
      {
        $facet: {
          total: [{ $count: "count" }],
          byType: [
            { $group: { _id: "$type", count: { $sum: 1 } } }
          ],
          byConfidentiality: [
            { $group: { _id: "$confidentiality", count: { $sum: 1 } } }
          ],
          recent: [
            { $sort: { createdAt: -1 } },
            { $limit: 10 }
          ]
        }
      }
    ]);

    res.json(stats[0]);
  } catch (error) {
    console.error('❌ Erreur statistiques:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/documents/download/:id
// @desc    Télécharger un document
// @access  Private
router.get('/download/:id', authMiddleware, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id);

    if (!document) {
      return res.status(404).json({ msg: 'Document non trouvé' });
    }

    // Vérifier les permissions
    const isDoctor = document.doctor.toString() === req.user.id;
    const isPatient = document.patient.toString() === req.user.id;
    
    if (!isDoctor && !isPatient) {
      return res.status(403).json({ msg: 'Accès non autorisé à ce document' });
    }

    // Vérifier que le fichier existe
    if (!fs.existsSync(document.filePath)) {
      return res.status(404).json({ msg: 'Fichier physique non trouvé sur le serveur' });
    }

    // Stream le fichier
    res.download(document.filePath, document.fileName);

  } catch (error) {
    console.error('❌ Erreur téléchargement:', error);
    res.status(500).json({ msg: 'Erreur serveur lors du téléchargement' });
  }
});

// @route   GET /api/documents/:id
// @desc    Récupérer un document spécifique
// @access  Private
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id)
      .populate('patient', 'firstname lastname email')
      .populate('doctor', 'firstname lastname speciality');

    if (!document) {
      return res.status(404).json({ msg: 'Document non trouvé' });
    }

    // Vérifier les permissions
    const isDoctor = document.doctor._id.toString() === req.user.id;
    const isPatient = document.patient._id.toString() === req.user.id;
    
    if (!isDoctor && !isPatient) {
      return res.status(403).json({ msg: 'Accès non autorisé à ce document' });
    }

    res.json(document);
  } catch (error) {
    console.error('❌ Erreur récupération document:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// =====================================================
// ROUTES PUT - UPDATES
// =====================================================

// @route   PUT /api/documents/:id
// @desc    Mettre à jour un document
// @access  Private (Propriétaire seulement)
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const { title, description, type, confidentiality, tags } = req.body;
    
    const document = await Document.findById(req.params.id);

    if (!document) {
      return res.status(404).json({ msg: 'Document non trouvé' });
    }

    // Vérifier que l'utilisateur est le propriétaire (uploadedBy)
    if (document.uploadedBy.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Vous ne pouvez modifier que vos propres documents' });
    }

    // Mettre à jour les champs
    if (title) document.title = title.trim();
    if (description !== undefined) document.description = description.trim();
    if (type) document.type = type;
    if (confidentiality) document.confidentiality = confidentiality;
    if (tags) document.tags = tags;

    await document.save();

    // Populer pour la réponse
    await document.populate('patient', 'firstname lastname email');
    await document.populate('doctor', 'firstname lastname speciality');

    res.json({
      msg: 'Document mis à jour',
      document
    });

  } catch (error) {
    console.error('❌ Erreur mise à jour document:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   PUT /api/documents/:id/archive
// @desc    Archiver un document
// @access  Private (Médecin propriétaire seulement)
router.put('/:id/archive', authMiddleware, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id);

    if (!document) {
      return res.status(404).json({ msg: 'Document non trouvé' });
    }

    // Vérifier que l'utilisateur est le médecin propriétaire
    if (document.doctor.toString() !== req.user.id || req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Seul le médecin propriétaire peut archiver' });
    }

    await document.archive();

    res.json({ msg: 'Document archivé avec succès' });

  } catch (error) {
    console.error('❌ Erreur archivage:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   PUT /api/documents/:id/restore
// @desc    Restaurer un document archivé
// @access  Private (Médecin propriétaire seulement)
router.put('/:id/restore', authMiddleware, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id);

    if (!document) {
      return res.status(404).json({ msg: 'Document non trouvé' });
    }

    // Vérifier que l'utilisateur est le médecin propriétaire
    if (document.doctor.toString() !== req.user.id || req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Seul le médecin propriétaire peut restaurer' });
    }

    await document.restore();

    res.json({ msg: 'Document restauré avec succès' });

  } catch (error) {
    console.error('❌ Erreur restauration:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// =====================================================
// ROUTES DELETE
// =====================================================

// @route   DELETE /api/documents/:id
// @desc    Supprimer un document
// @access  Private
//   - Médecin : peut supprimer tout document dont il est le doctor
//   - Patient : peut supprimer uniquement ses propres uploads (uploadedByPatient)
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id);

    if (!document) {
      return res.status(404).json({ msg: 'Document non trouvé' });
    }

    const isDoctor = req.user.userType === 'medecin';
    const isPatient = req.user.userType === 'patient';

    if (isDoctor) {
      // Le médecin peut supprimer tout document de son espace
      if (document.doctor.toString() !== req.user.id) {
        return res.status(403).json({ msg: 'Vous ne pouvez supprimer que les documents de vos patients' });
      }
    } else if (isPatient) {
      // Le patient peut seulement supprimer ses propres uploads
      if (document.uploadedBy.toString() !== req.user.id) {
        return res.status(403).json({ msg: 'Vous ne pouvez supprimer que vos propres documents partagés' });
      }
    } else {
      return res.status(403).json({ msg: 'Accès non autorisé' });
    }

    // Supprimer le fichier physique
    if (fs.existsSync(document.filePath)) {
      fs.unlinkSync(document.filePath);
    }

    // Supprimer le document de la base
    await document.deleteOne();

    res.json({ msg: 'Document supprimé avec succès' });

  } catch (error) {
    console.error('❌ Erreur suppression document:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// =====================================================
// GESTION D'ERREURS MULTER
// =====================================================
router.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ 
        msg: 'Fichier trop volumineux (maximum 10 MB)' 
      });
    }
    return res.status(400).json({ 
      msg: 'Erreur lors de l\'upload du fichier',
      error: error.message 
    });
  }
  
  if (error) {
    return res.status(400).json({ 
      msg: error.message 
    });
  }
  
  next();
});

module.exports = router;