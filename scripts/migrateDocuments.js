const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const cloudinary = require('cloudinary').v2;
const Document = require('../models/Document');
require('dotenv').config();

// Configuration Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

async function migrateDocuments() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connecté à MongoDB');

    const documents = await Document.find({
      $or: [
        { fileUrl: { $exists: false } },
        { fileUrl: null }
      ]
    });

    console.log(`📄 ${documents.length} documents à migrer`);

    for (const doc of documents) {
      try {
        // ✅ Convertir les backslashes Windows en forward slashes
        const filePath = doc.filePath.replace(/\\/g, '/');

        if (!filePath || !fs.existsSync(filePath)) {
          console.log(`⚠️ Fichier non trouvé: ${filePath}`);
          continue;
        }

        const isPdf = doc.fileType === 'application/pdf';
        const folder = doc.uploadedByType === 'medecin'
          ? 'karangue/medical-documents'
          : 'karangue/patient-uploads';

        console.log(`📤 Upload de ${doc.fileName}...`);

        // ✅ Upload avec gestion correcte PDF vs image
        const result = await cloudinary.uploader.upload(filePath, {
          folder,
          resource_type: isPdf ? 'raw' : 'image',
          public_id: `doc-${doc._id}`,
          overwrite: true,
          access_mode: 'public' 
        });

        // ✅ Mettre à jour filePath avec l'URL Cloudinary
        doc.filePath = result.secure_url;
        await doc.save();

        console.log(`✅ Migré: ${doc.fileName}`);
        console.log(`   URL: ${result.secure_url}`);

      } catch (err) {
        console.error(`❌ Erreur pour ${doc.fileName}:`, err.message || err);
      }
    }

    console.log('\n✅ Migration terminée !');
    process.exit(0);

  } catch (error) {
    console.error('❌ Erreur migration:', error);
    process.exit(1);
  }
}

migrateDocuments();