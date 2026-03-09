const mongoose = require('mongoose');
const Document = require('../models/Document');
require('dotenv').config();

async function diagnostic() {
  await mongoose.connect(process.env.MONGODB_URI);
  
  const total = await Document.countDocuments();
  const withFilePath = await Document.countDocuments({ filePath: { $exists: true, $ne: null } });
  const withFileUrl = await Document.countDocuments({ fileUrl: { $exists: true, $ne: null } });
  const withFilePublicId = await Document.countDocuments({ filePublicId: { $exists: true, $ne: null } });
  
  console.log('🔍 DIAGNOSTIC DES DOCUMENTS');
  console.log('===========================');
  console.log(`Total documents: ${total}`);
  console.log(`✅ Avec filePath: ${withFilePath}`);
  console.log(`✅ Avec fileUrl: ${withFileUrl}`);
  console.log(`✅ Avec filePublicId: ${withFilePublicId}`);
  
  // Documents qui ont filePath mais PAS fileUrl
  const toMigrate = await Document.find({
    filePath: { $exists: true, $ne: null },
    $or: [
      { fileUrl: { $exists: false } },
      { fileUrl: null }
    ]
  }).select('_id fileName filePath fileUrl');
  
  console.log(`\n📄 Documents à migrer: ${toMigrate.length}`);
  
  if (toMigrate.length > 0) {
    console.log('\nDétails:');
    toMigrate.forEach((doc, i) => {
      console.log(`${i+1}. ${doc._id}`);
      console.log(`   Nom: ${doc.fileName}`);
      console.log(`   Chemin: ${doc.filePath}`);
      console.log(`   URL actuelle: ${doc.fileUrl || 'aucune'}`);
      
      // Vérifier si le fichier existe
      const fs = require('fs');
      const exists = fs.existsSync(doc.filePath);
      console.log(`   Fichier existant: ${exists ? '✅' : '❌'}`);
    });
  }
  
  // Vérifier les chemins de fichiers
  console.log('\n📁 Vérification des dossiers:');
  const fs = require('fs');
  const dirs = ['uploads/medical-documents/', 'uploads/patient-uploads/'];
  
  dirs.forEach(dir => {
    if (fs.existsSync(dir)) {
      const files = fs.readdirSync(dir);
      console.log(`📂 ${dir}: ${files.length} fichiers`);
    } else {
      console.log(`❌ ${dir}: dossier inexistant`);
    }
  });
  
  await mongoose.disconnect();
}

diagnostic();