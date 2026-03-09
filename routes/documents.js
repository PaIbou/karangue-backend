// routes/documents.js - VERSION CLOUDINARY
// ✅ Stockage persistant sur Cloudinary (fini les fichiers perdus sur Railway)
// ✅ Toutes les routes originales conservées
// ✅ download/:id redirige vers l'URL Cloudinary directement

const express = require('express');
const router = express.Router();
const multer = require('multer');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const cloudinary = require('cloudinary').v2;
const { authMiddleware } = require('../middleware/authMiddleware');
const Document = require('../models/Document');
const User = require('../models/User');

// =====================================================
// CONFIGURATION CLOUDINARY
// Variables à ajouter sur Railway :
//   CLOUDINARY_CLOUD_NAME=votre_cloud_name
//   CLOUDINARY_API_KEY=votre_api_key
//   CLOUDINARY_API_SECRET=votre_api_secret
// =====================================================
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// =====================================================
// CONFIGURATION MULTER → CLOUDINARY
// =====================================================
const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: async (req, file) => {
    // Dossier selon le type d'utilisateur
    const folder = req.user.userType === 'medecin'
      ? 'karangue/medical-documents'
      : 'karangue/patient-uploads';

    // Pour les PDFs : resource_type 'raw' (Cloudinary ne traite pas les PDFs comme images)
    const isPdf = file.mimetype === 'application/pdf';

    return {
      folder,
      resource_type: isPdf ? 'raw' : 'image',
      // Nom de fichier unique
      public_id: `${Date.now()}-${file.originalname.replace(/[^a-z0-9.]/gi, '_')}`,
      // Pour les images : pas de transformation (garder l'original)
      ...(isPdf ? {} : { format: undefined }),
    };
  },
});

// Filtre des fichiers (inchangé)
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
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB
});

// =====================================================
// ROUTES POST - UPLOADS
// =====================================================

// @route   POST /api/documents/upload
// @desc    Uploader un document médical (Médecin)
// @access  Private (Médecin seulement)
router.post('/upload', authMiddleware, upload.single('file'), async (req, res) => {
  try {
    if (req.user.userType !== 'medecin') {
      // Supprimer sur Cloudinary si upload a eu lieu
      if (req.file?.filename) await cloudinary.uploader.destroy(req.file.filename);
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }

    const { patientId, title, type, confidentiality, description, tags } = req.body;

    if (!patientId || !title || !req.file) {
      if (req.file?.filename) await cloudinary.uploader.destroy(req.file.filename);
      return res.status(400).json({ msg: 'Données manquantes (patientId, title, file requis)' });
    }

    const patient = await User.findById(patientId);
    if (!patient || patient.userType !== 'patient') {
      if (req.file?.filename) await cloudinary.uploader.destroy(req.file.filename);
      return res.status(404).json({ msg: 'Patient non trouvé' });
    }

    const document = new Document({
      title: title.trim(),
      description: description ? description.trim() : '',
      // ✅ filePath = URL Cloudinary (permanent, pas de chemin disque)
      filePath: req.file.path,
      fileName: req.file.originalname,
      fileSize: req.file.size,
      fileType: req.file.mimetype,
      type: type || 'other',
      confidentiality: confidentiality || 'normal',
      patient: patientId,
      doctor: req.user.id,
      uploadedBy: req.user.id,
      uploadedByType: 'medecin',
      tags: tags ? (typeof tags === 'string' ? JSON.parse(tags) : tags) : []
    });

    await document.save();
    await document.populate('patient', 'firstname lastname email');
    await document.populate('doctor', 'firstname lastname speciality');

    res.status(201).json({ msg: 'Document uploadé avec succès', document });

  } catch (error) {
    console.error('❌ Erreur upload document (médecin):', error);
    if (req.file?.filename) {
      try { await cloudinary.uploader.destroy(req.file.filename); } catch(e) {}
    }
    res.status(500).json({ msg: 'Erreur serveur', error: error.message });
  }
});

// @route   POST /api/documents/patient/upload
// @desc    Uploader un document médical (Patient)
// @access  Private (Patient seulement)
router.post('/patient/upload', authMiddleware, upload.single('file'), async (req, res) => {
  try {
    if (req.user.userType !== 'patient') {
      if (req.file?.filename) await cloudinary.uploader.destroy(req.file.filename);
      return res.status(403).json({ msg: 'Accès réservé aux patients' });
    }

    const { title, category, description, doctorId } = req.body;

    if (!title || !req.file || !doctorId) {
      if (req.file?.filename) await cloudinary.uploader.destroy(req.file.filename);
      return res.status(400).json({ msg: 'Données manquantes (title, file, doctorId requis)' });
    }

    const doctor = await User.findById(doctorId);
    if (!doctor || doctor.userType !== 'medecin') {
      if (req.file?.filename) await cloudinary.uploader.destroy(req.file.filename);
      return res.status(404).json({ msg: 'Médecin non trouvé' });
    }

    const document = new Document({
      title: title.trim(),
      description: description ? description.trim() : '',
      filePath: req.file.path,   // ✅ URL Cloudinary
      fileName: req.file.originalname,
      fileSize: req.file.size,
      fileType: req.file.mimetype,
      type: 'other',
      confidentiality: 'normal',
      patient: req.user.id,
      doctor: doctorId,
      uploadedBy: req.user.id,
      uploadedByType: 'patient',
      tags: category ? [category] : []
    });

    await document.save();
    await document.populate('patient', 'firstname lastname email');
    await document.populate('doctor', 'firstname lastname speciality');

    res.status(201).json({ msg: 'Document partagé avec succès', document });

  } catch (error) {
    console.error('❌ Erreur upload document (patient):', error);
    if (req.file?.filename) {
      try { await cloudinary.uploader.destroy(req.file.filename); } catch(e) {}
    }
    res.status(500).json({ msg: 'Erreur serveur', error: error.message });
  }
});

// @route   POST /api/documents/patient/check-similar
// @desc    Vérifier si un document similaire existe déjà
// @access  Private (Patient)
router.post('/patient/check-similar', authMiddleware, async (req, res) => {
  try {
    const { title, doctorId } = req.body;
    const similar = await Document.findOne({
      title: title?.trim(),
      patient: req.user.id,
      doctor: doctorId,
      isArchived: false
    });
    res.json({ exists: !!similar, document: similar });
  } catch (error) {
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// =====================================================
// ROUTES GET - LISTINGS
// =====================================================

// @route   GET /api/documents/doctor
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
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/documents/patient/me
router.get('/patient/me', authMiddleware, async (req, res) => {
  try {
    if (req.user.userType !== 'patient') {
      return res.status(403).json({ msg: 'Accès réservé aux patients' });
    }
    const documents = await Document.find({ patient: req.user.id, isArchived: false })
      .populate('patient', 'firstname lastname email')
      .populate('doctor', 'firstname lastname speciality')
      .sort({ createdAt: -1 });
    res.json(documents);
  } catch (error) {
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/documents/patient/:patientId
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
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/documents/stats/doctor
router.get('/stats/doctor', authMiddleware, async (req, res) => {
  try {
    if (req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Accès réservé aux médecins' });
    }
    const stats = await Document.aggregate([
      { $match: { doctor: req.user.id } },
      {
        $facet: {
          total: [{ $count: "count" }],
          byType: [{ $group: { _id: "$type", count: { $sum: 1 } } }],
          byConfidentiality: [{ $group: { _id: "$confidentiality", count: { $sum: 1 } } }],
          recent: [{ $sort: { createdAt: -1 } }, { $limit: 10 }]
        }
      }
    ]);
    res.json(stats[0]);
  } catch (error) {
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// =====================================================
// ROUTE DOWNLOAD — ✅ CLOUDINARY : redirection directe
// =====================================================

// @route   GET /api/documents/download/:id
// @desc    Télécharger / visualiser un document
// @access  Private
router.get('/download/:id', authMiddleware, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id);

    if (!document) {
      return res.status(404).json({ msg: 'Document non trouvé' });
    }

    // Vérifier les permissions
    const isDoctor  = document.doctor.toString()  === req.user.id;
    const isPatient = document.patient.toString() === req.user.id;

    if (!isDoctor && !isPatient) {
      return res.status(403).json({ msg: 'Accès non autorisé à ce document' });
    }

    // ✅ filePath contient désormais l'URL Cloudinary directe
    // On redirige le navigateur vers Cloudinary — fonctionne sur iOS, Android, Desktop
    return res.redirect(document.filePath);

  } catch (error) {
    console.error('❌ Erreur téléchargement:', error);
    res.status(500).json({ msg: 'Erreur serveur lors du téléchargement' });
  }
});

// =====================================================
// ROUTES GET/PUT/DELETE individuelles
// =====================================================

// @route   GET /api/documents/:id
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id)
      .populate('patient', 'firstname lastname email')
      .populate('doctor', 'firstname lastname speciality');

    if (!document) return res.status(404).json({ msg: 'Document non trouvé' });

    const isDoctor  = document.doctor._id.toString()  === req.user.id;
    const isPatient = document.patient._id.toString() === req.user.id;
    if (!isDoctor && !isPatient) return res.status(403).json({ msg: 'Accès non autorisé' });

    res.json(document);
  } catch (error) {
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   PUT /api/documents/:id
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const { title, description, type, confidentiality, tags } = req.body;
    const document = await Document.findById(req.params.id);

    if (!document) return res.status(404).json({ msg: 'Document non trouvé' });
    if (document.uploadedBy.toString() !== req.user.id) {
      return res.status(403).json({ msg: 'Vous ne pouvez modifier que vos propres documents' });
    }

    if (title)                       document.title           = title.trim();
    if (description !== undefined)   document.description     = description.trim();
    if (type)                        document.type            = type;
    if (confidentiality)             document.confidentiality = confidentiality;
    if (tags)                        document.tags            = tags;

    await document.save();
    await document.populate('patient', 'firstname lastname email');
    await document.populate('doctor', 'firstname lastname speciality');

    res.json({ msg: 'Document mis à jour', document });
  } catch (error) {
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   PUT /api/documents/:id/archive
router.put('/:id/archive', authMiddleware, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id);
    if (!document) return res.status(404).json({ msg: 'Document non trouvé' });
    if (document.doctor.toString() !== req.user.id || req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Seul le médecin propriétaire peut archiver' });
    }
    await document.archive();
    res.json({ msg: 'Document archivé avec succès' });
  } catch (error) {
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   PUT /api/documents/:id/restore
router.put('/:id/restore', authMiddleware, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id);
    if (!document) return res.status(404).json({ msg: 'Document non trouvé' });
    if (document.doctor.toString() !== req.user.id || req.user.userType !== 'medecin') {
      return res.status(403).json({ msg: 'Seul le médecin propriétaire peut restaurer' });
    }
    await document.restore();
    res.json({ msg: 'Document restauré avec succès' });
  } catch (error) {
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   DELETE /api/documents/:id
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id);
    if (!document) return res.status(404).json({ msg: 'Document non trouvé' });

    const isDoctor  = req.user.userType === 'medecin';
    const isPatient = req.user.userType === 'patient';

    if (isDoctor) {
      if (document.doctor.toString() !== req.user.id) {
        return res.status(403).json({ msg: 'Vous ne pouvez supprimer que les documents de vos patients' });
      }
    } else if (isPatient) {
      if (document.uploadedBy.toString() !== req.user.id) {
        return res.status(403).json({ msg: 'Vous ne pouvez supprimer que vos propres documents partagés' });
      }
    } else {
      return res.status(403).json({ msg: 'Accès non autorisé' });
    }

    // ✅ Supprimer sur Cloudinary (extraire le public_id depuis l'URL)
    try {
      // L'URL Cloudinary ressemble à :
      // https://res.cloudinary.com/CLOUD/image/upload/v123/karangue/patient-uploads/nom.jpg
      // https://res.cloudinary.com/CLOUD/raw/upload/v123/karangue/medical-documents/nom.pdf
      const urlParts  = document.filePath.split('/upload/');
      if (urlParts.length === 2) {
        // Enlever la version (v1234/) et l'extension
        const withoutVersion = urlParts[1].replace(/^v\d+\//, '');
        const publicId = withoutVersion.replace(/\.[^/.]+$/, ''); // sans extension
        const isPdf = document.fileType === 'application/pdf';
        await cloudinary.uploader.destroy(publicId, {
          resource_type: isPdf ? 'raw' : 'image'
        });
      }
    } catch (cloudErr) {
      console.warn('⚠️ Impossible de supprimer sur Cloudinary:', cloudErr.message);
      // On continue quand même la suppression en BDD
    }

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
      return res.status(400).json({ msg: 'Fichier trop volumineux. Maximum : 10MB' });
    }
    return res.status(400).json({ msg: `Erreur upload : ${error.message}` });
  }
  if (error) {
    return res.status(400).json({ msg: error.message });
  }
  next();
});

module.exports = router;