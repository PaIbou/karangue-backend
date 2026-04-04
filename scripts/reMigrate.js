const mongoose = require('mongoose');
const fs = require('fs');
const cloudinary = require('cloudinary').v2;
const Document = require('../models/Document');
require('dotenv').config();

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// Chemins locaux originaux des fichiers
// (avant la première migration qui a échoué)
const LOCAL_PATHS = {
  '6992f5bc046679739cc97793': 'uploads/medical-documents/CV_1_Page_Reseaux_Systemes__1_-1771238844400-504364762.pdf',
  '699303db046679739cc97c94': 'uploads/patient-uploads/disque_40cm_poster-1771242459425-32188836.pdf',
  '6994a3ed8a711508d6be3a47': 'uploads/patient-uploads/30477244_prise_chauffe_fume-1771348968817-542737570.jpg',
  '699507588a711508d6be4779': 'uploads/medical-documents/dossier_27591415-1771374424810-785684144.pdf'
};

async function reMigrate() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connecté à MongoDB');

    const documents = await Document.find({
      _id: { $in: Object.keys(LOCAL_PATHS) }
    });

    console.log(`📄 ${documents.length} documents à migrer\n`);

    for (const doc of documents) {
      try {
        const localPath = LOCAL_PATHS[doc._id.toString()];

        if (!localPath || !fs.existsSync(localPath)) {
          console.log(`⚠️ Fichier non trouvé en local: ${localPath}`);
          continue;
        }

        const isPdf = doc.fileType === 'application/pdf';
        const folder = doc.uploadedByType === 'medecin'
          ? 'karangue/medical-documents'
          : 'karangue/patient-uploads';

        console.log(`📤 Upload de ${doc.fileName}...`);

        const result = await cloudinary.uploader.upload(localPath, {
          folder,
          resource_type: isPdf ? 'raw' : 'image',
          public_id: `doc-${doc._id}`,
          overwrite: true,
          type: 'upload',        // ✅ accès public
          access_mode: 'public'  // ✅ accès public
        });

        // Mettre à jour filePath avec l'URL Cloudinary permanente
        doc.filePath = result.secure_url;
        await doc.save();

        console.log(`✅ ${doc.fileName}`);
        console.log(`   URL: ${result.secure_url}\n`);

      } catch (err) {
        console.error(`❌ Erreur pour ${doc.fileName}:`, err.message || err);
      }
    }

    console.log('✅ Migration terminée !');
    process.exit(0);

  } catch (error) {
    console.error('❌ Erreur:', error);
    process.exit(1);
  }
}

reMigrate();