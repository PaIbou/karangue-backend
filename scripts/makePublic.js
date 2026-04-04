const mongoose = require('mongoose');
const cloudinary = require('cloudinary').v2;
const Document = require('../models/Document');
require('dotenv').config();

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

async function makePublic() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connecté à MongoDB');

    const documents = await Document.find({
      filePath: { $regex: 'cloudinary.com' }
    });

    console.log(`📄 ${documents.length} documents Cloudinary trouvés`);

    for (const doc of documents) {
      try {
        const isPdf = doc.fileType === 'application/pdf';
        
        // Extraire le public_id depuis l'URL
        // URL exemple: https://res.cloudinary.com/dw1apdcpx/raw/upload/v123/karangue/medical-documents/doc-xxx.pdf
        const urlParts = doc.filePath.split('/upload/');
        if (urlParts.length < 2) {
          console.log(`⚠️ URL invalide pour ${doc.fileName}`);
          continue;
        }
        
        // Enlever la version (v1234/) et l'extension pour les raw
        let publicId = urlParts[1].replace(/^v\d+\//, '');
        if (isPdf) {
          publicId = publicId.replace(/\.pdf$/, '');
        }

        console.log(`🔓 Rendre public: ${publicId}`);

        await cloudinary.api.update(publicId, {
          resource_type: isPdf ? 'raw' : 'image',
          access_mode: 'public'
        });

        console.log(`✅ ${doc.fileName} → public`);

      } catch (err) {
        console.error(`❌ Erreur pour ${doc.fileName}:`, err.message || err);
      }
    }

    console.log('\n✅ Terminé !');
    process.exit(0);

  } catch (error) {
    console.error('❌ Erreur:', error);
    process.exit(1);
  }
}

makePublic();