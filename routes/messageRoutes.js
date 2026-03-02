// routes/messageRoutes.js - VERSION COMPLÈTE AVEC UPLOAD ET SUPPRESSION
const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { authMiddleware } = require('../middleware/authMiddleware');
const Message = require('../models/Message');
const User = require('../models/User');
const Appointment = require('../models/Appointment');

//==============================================================
// CONFIGURATION MULTER POUR L'UPLOAD DE FICHIERS
//==============================================================

// Créer le dossier uploads s'il n'existe pas
const uploadsDir = './uploads';
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Configuration du stockage
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    // Nom unique : timestamp + nom original sécurisé
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const sanitizedName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
    cb(null, `${uniqueSuffix}-${sanitizedName}`);
  }
});

// Filtre de fichiers autorisés
const fileFilter = (req, file, cb) => {
  const allowedTypes = /jpeg|jpg|png|gif|pdf|doc|docx|txt|xlsx|xls/;
  const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
  const mimetype = allowedTypes.test(file.mimetype);
  
  if (mimetype && extname) {
    return cb(null, true);
  }
  cb(new Error('Type de fichier non supporté. Formats autorisés : images, PDF, Word, Excel, TXT'));
};

// Configuration Multer
const upload = multer({ 
  storage,
  limits: { 
    fileSize: 5 * 1024 * 1024, // 5MB max par fichier
    files: 5 // Max 5 fichiers simultanés
  },
  fileFilter
});

//==============================================================
// FONCTION UTILITAIRE - GÉNÉRATION ID CONVERSATION
//==============================================================

const getConversationId = (userId1, userId2) => {
  return [userId1, userId2].sort().join('_');
};

//==============================================================
// ROUTES PRINCIPALES - CONVERSATIONS ET MESSAGES
//==============================================================

// @route   GET /api/messages/conversations
// @desc    Récupérer la liste des conversations (utilisateurs avec qui on a eu un RDV confirmé)
// @access  Private
router.get('/conversations', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const userType = req.user.userType;

    let conversations = [];

    if (userType === 'patient') {
      // Patient : trouver tous les médecins avec qui il a eu un RDV confirmé
      const appointments = await Appointment.find({
        patient: userId,
        doctor: { $ne: null }
      })
      .populate('doctor', 'firstname lastname speciality email')
      .sort({ date: -1 });

      // Extraire les médecins uniques
      const doctorsMap = new Map();
      for (const apt of appointments) {
        if (apt.doctor && !doctorsMap.has(apt.doctor._id.toString())) {
          doctorsMap.set(apt.doctor._id.toString(), apt.doctor);
        }
      }

      // Pour chaque médecin, récupérer le dernier message
      for (const [doctorId, doctor] of doctorsMap) {
        const conversationId = getConversationId(userId, doctorId);
        
        const lastMessage = await Message.findOne({ conversationId })
          .sort({ createdAt: -1 })
          .populate('sender', 'firstname lastname');

        const unreadCount = await Message.countDocuments({
          conversationId,
          receiver: userId,
          isRead: false
        });

        // ✅ FIX 1 : sender peut être null si l'utilisateur a été supprimé
        const senderSafe = lastMessage?.sender?._id
          ? { ...lastMessage.sender.toObject?.() || lastMessage.sender }
          : null;

        conversations.push({
          user: {
            _id: doctor._id,
            firstname: doctor.firstname,
            lastname: doctor.lastname,
            speciality: doctor.speciality,
            email: doctor.email,
            userType: 'medecin'
          },
          conversationId,
          lastMessage: lastMessage ? {
            _id: lastMessage._id,
            content: lastMessage.content,
            createdAt: lastMessage.createdAt,
            sender: senderSafe,
            isOwn: senderSafe ? senderSafe._id.toString() === userId : false
          } : null,
          unreadCount,
          // ✅ FIX 2 : apt est hors scope ici, on utilise new Date(0) comme fallback
          updatedAt: lastMessage ? lastMessage.createdAt : new Date(0)
        });
      }

    } else if (userType === 'medecin') {
      // Médecin : trouver tous les patients avec qui il a eu un RDV confirmé
      const appointments = await Appointment.find({
        doctor: userId,
        patient: { $ne: null }
      })
      .populate('patient', 'firstname lastname email phone')
      .sort({ date: -1 });

      // Extraire les patients uniques
      const patientsMap = new Map();
      for (const apt of appointments) {
        if (apt.patient && !patientsMap.has(apt.patient._id.toString())) {
          patientsMap.set(apt.patient._id.toString(), apt.patient);
        }
      }

      // Pour chaque patient, récupérer le dernier message
      for (const [patientId, patient] of patientsMap) {
        const conversationId = getConversationId(userId, patientId);
        
        const lastMessage = await Message.findOne({ conversationId })
          .sort({ createdAt: -1 })
          .populate('sender', 'firstname lastname');

        const unreadCount = await Message.countDocuments({
          conversationId,
          receiver: userId,
          isRead: false
        });

        // ✅ FIX 1 : sender peut être null si l'utilisateur a été supprimé
        const senderSafe = lastMessage?.sender?._id
          ? { ...lastMessage.sender.toObject?.() || lastMessage.sender }
          : null;

        conversations.push({
          user: {
            _id: patient._id,
            firstname: patient.firstname,
            lastname: patient.lastname,
            email: patient.email,
            phone: patient.phone,
            userType: 'patient'
          },
          conversationId,
          lastMessage: lastMessage ? {
            _id: lastMessage._id,
            content: lastMessage.content,
            createdAt: lastMessage.createdAt,
            sender: senderSafe,
            isOwn: senderSafe ? senderSafe._id.toString() === userId : false
          } : null,
          unreadCount,
          // ✅ FIX 2 : apt est hors scope ici, on utilise new Date(0) comme fallback
          updatedAt: lastMessage ? lastMessage.createdAt : new Date(0)
        });
      }
    }

    // Trier par date du dernier message (plus récent en premier)
    conversations.sort((a, b) => {
      const dateA = a.lastMessage ? new Date(a.lastMessage.createdAt) : new Date(0);
      const dateB = b.lastMessage ? new Date(b.lastMessage.createdAt) : new Date(0);
      return dateB - dateA;
    });

    res.json(conversations);
  } catch (error) {
    console.error('❌ Erreur récupération conversations:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/messages/conversation/:otherUserId
// @desc    Récupérer les messages d'une conversation
// @access  Private
router.get('/conversation/:otherUserId', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const { otherUserId } = req.params;

    // Vérifier que l'autre utilisateur existe
    const otherUser = await User.findById(otherUserId);
    if (!otherUser) {
      return res.status(404).json({ msg: 'Utilisateur non trouvé' });
    }

    const conversationId = getConversationId(userId, otherUserId);

    const messages = await Message.find({ conversationId })
      .populate('sender', 'firstname lastname userType')
      .populate('receiver', 'firstname lastname userType')
      .sort({ createdAt: 1 });

    res.json(messages);
  } catch (error) {
    console.error('❌ Erreur récupération messages:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   POST /api/messages/send
// @desc    Envoyer un message
// @access  Private
router.post('/send', authMiddleware, async (req, res) => {
  try {
    const { receiverId, content, attachments, replyTo } = req.body;
    const senderId = req.user.id;

    // Validation du contenu
    if ((!content || content.trim() === '') && (!attachments || attachments.length === 0)) {
      return res.status(400).json({ msg: 'Le message ne peut pas être vide' });
    }

    // Vérifier que l'autre utilisateur existe
    const receiver = await User.findById(receiverId);
    if (!receiver) {
      return res.status(404).json({ msg: 'Destinataire non trouvé' });
    }

    // Vérifier qu'ils ont bien eu un RDV ensemble
    const hasAppointment = await Appointment.findOne({
      $or: [
        { doctor: senderId, patient: receiverId },
        { doctor: receiverId, patient: senderId }
      ],
      patient: { $ne: null }
    });

    if (!hasAppointment) {
      return res.status(403).json({ 
        msg: 'Vous ne pouvez envoyer des messages qu\'aux personnes avec qui vous avez eu un rendez-vous' 
      });
    }

    const conversationId = getConversationId(senderId, receiverId);

    // Créer le nouveau message
    const newMessage = new Message({
      sender: senderId,
      receiver: receiverId,
      content: content ? content.trim() : '',
      conversationId,
      attachments: attachments || [],
      replyTo: replyTo || null
    });

    await newMessage.save();
    
    // Populate les références
    await newMessage.populate('sender', 'firstname lastname userType');
    await newMessage.populate('receiver', 'firstname lastname userType');
    
    if (replyTo) {
      await newMessage.populate('replyTo', 'content sender');
    }

    console.log('✅ Message envoyé:', newMessage._id);
    res.status(201).json({ message: newMessage });
  } catch (error) {
    console.error('❌ Erreur envoi message:', error);
    res.status(500).json({ msg: 'Erreur serveur lors de l\'envoi du message' });
  }
});

//==============================================================
// NOUVELLE ROUTE - UPLOAD DE FICHIERS
//==============================================================

// @route   POST /api/messages/upload
// @desc    Upload d'un fichier (image, PDF, document)
// @access  Private
router.post('/upload', authMiddleware, upload.single('attachment'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ msg: 'Aucun fichier uploadé' });
    }

    // Déterminer le type de fichier
    let fileType = 'file';
    if (req.file.mimetype.startsWith('image/')) {
      fileType = 'image';
    } else if (req.file.mimetype === 'application/pdf') {
      fileType = 'pdf';
    } else if (req.file.mimetype.includes('word') || req.file.mimetype.includes('document')) {
      fileType = 'document';
    }

    const fileInfo = {
      _id: req.file.filename,
      originalName: req.file.originalname,
      filename: req.file.filename,
      size: req.file.size,
      type: fileType,
      mimetype: req.file.mimetype,
      url: `/uploads/${req.file.filename}`,
      uploadedAt: new Date(),
      uploadedBy: req.user.id
    };

    console.log('✅ Fichier uploadé:', fileInfo.originalName);
    res.json({ file: fileInfo });
    
  } catch (error) {
    console.error('❌ Erreur upload fichier:', error);
    res.status(500).json({ msg: 'Erreur lors de l\'upload du fichier' });
  }
});

//==============================================================
// NOUVELLE ROUTE - SUPPRESSION DE MESSAGE
//==============================================================

// @route   DELETE /api/messages/:messageId
// @desc    Supprimer un message (seul l'expéditeur peut supprimer)
// @access  Private
router.delete('/:messageId', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const { messageId } = req.params;

    // Trouver le message
    const message = await Message.findById(messageId);
    
    if (!message) {
      return res.status(404).json({ msg: 'Message non trouvé' });
    }

    // Vérifier que l'utilisateur est bien l'expéditeur
    if (message.sender.toString() !== userId) {
      return res.status(403).json({ msg: 'Non autorisé à supprimer ce message. Seul l\'expéditeur peut supprimer un message.' });
    }

    // Supprimer les fichiers attachés si présents
    if (message.attachments && message.attachments.length > 0) {
      for (const attachment of message.attachments) {
        const filePath = path.join(__dirname, '..', 'uploads', attachment.filename);
        if (fs.existsSync(filePath)) {
          try {
            fs.unlinkSync(filePath);
            console.log('🗑️  Fichier supprimé:', attachment.filename);
          } catch (err) {
            console.error('⚠️  Erreur suppression fichier:', err);
          }
        }
      }
    }

    // Supprimer le message de la base de données
    await message.deleteOne();
    
    console.log('✅ Message supprimé:', messageId);
    res.json({ msg: 'Message supprimé avec succès' });
    
  } catch (error) {
    console.error('❌ Erreur suppression message:', error);
    res.status(500).json({ msg: 'Erreur serveur lors de la suppression du message' });
  }
});

//==============================================================
// ROUTES UTILITAIRES
//==============================================================

// @route   GET /api/messages/unread-count
// @desc    Récupérer le nombre total de messages non lus
// @access  Private
router.get('/unread-count', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;

    const unreadCount = await Message.countDocuments({
      receiver: userId,
      isRead: false
    });

    res.json({ count: unreadCount });
  } catch (error) {
    console.error('❌ Erreur comptage messages non lus:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   PUT /api/messages/mark-read/:otherUserId
// @desc    Marquer une conversation comme lue
// @access  Private
router.put('/mark-read/:otherUserId', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const { otherUserId } = req.params;

    const conversationId = getConversationId(userId, otherUserId);

    const result = await Message.updateMany(
      {
        conversationId,
        receiver: userId,
        isRead: false
      },
      { isRead: true }
    );

    console.log(`✅ ${result.modifiedCount} message(s) marqué(s) comme lu(s)`);
    res.json({ msg: 'Messages marqués comme lus', count: result.modifiedCount });
  } catch (error) {
    console.error('❌ Erreur marquage messages lus:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

// @route   GET /api/messages/search
// @desc    Rechercher des messages dans toutes les conversations
// @access  Private
router.get('/search', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    const { query } = req.query;

    if (!query || query.trim() === '') {
      return res.status(400).json({ msg: 'Veuillez fournir un terme de recherche' });
    }

    // Récupérer tous les IDs de conversation de l'utilisateur
    const userConversations = await Message.distinct('conversationId', {
      $or: [
        { sender: userId },
        { receiver: userId }
      ]
    });

    // Rechercher dans le contenu des messages
    const messages = await Message.find({
      conversationId: { $in: userConversations },
      content: { $regex: query, $options: 'i' }
    })
    .populate('sender', 'firstname lastname')
    .populate('receiver', 'firstname lastname')
    .sort({ createdAt: -1 })
    .limit(50);

    res.json(messages);
  } catch (error) {
    console.error('❌ Erreur recherche messages:', error);
    res.status(500).json({ msg: 'Erreur serveur' });
  }
});

//==============================================================
// GESTION DES ERREURS MULTER
//==============================================================

// Middleware de gestion d'erreurs pour Multer
router.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ msg: 'Fichier trop volumineux. Taille maximale : 5MB' });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ msg: 'Trop de fichiers. Maximum : 5 fichiers' });
    }
    return res.status(400).json({ msg: `Erreur upload: ${err.message}` });
  }
  
  if (err) {
    return res.status(400).json({ msg: err.message });
  }
  
  next();
});

module.exports = router;