// migration_fix_endDates.js
// Script de migration pour corriger les dates de fin manquantes des traitements existants

const mongoose = require('mongoose');
const dotenv = require('dotenv');

// Charger les variables d'environnement
dotenv.config();

// Importer les modèles
const Patient = require('./models/Patient');
const Prescription = require('./models/Prescription');

// ✅ FONCTION HELPER pour calculer la date de fin à partir de la durée
function calculateEndDate(duration, startDate) {
  if (!duration) return null;
  
  // Expression régulière pour capturer les formats avec ou sans "s" pluriel
  const match = duration.match(/(\d+)\s*(jour|semaine|mois|an|année|jours|semaines|années|ans)/i);
  if (!match) {
    console.warn(`⚠️ Format de durée non reconnu: "${duration}"`);
    return null;
  }
  
  const value = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  
  const endDate = new Date(startDate || new Date());
  
  switch(unit) {
    case 'jour':
    case 'jours':
      endDate.setDate(endDate.getDate() + value);
      break;
    case 'semaine':
    case 'semaines':
      endDate.setDate(endDate.getDate() + (value * 7));
      break;
    case 'mois':
      endDate.setMonth(endDate.getMonth() + value);
      break;
    case 'an':
    case 'ans':
    case 'année':
    case 'années':
      endDate.setFullYear(endDate.getFullYear() + value);
      break;
    default:
      console.warn(`⚠️ Unité de temps non supportée: "${unit}"`);
      return null;
  }
  
  return endDate;
}

// =====================================================
// SCRIPT DE MIGRATION PRINCIPAL
// =====================================================

async function migrateTreatmentEndDates() {
  try {
    console.log('🚀 Début de la migration des dates de fin des traitements...\n');
    
    // Vérifier que MONGO_URI est défini
    const mongoUri = process.env.MONGO_URI || process.env.MONGODB_URI || process.env.DB_URI;
    
    if (!mongoUri) {
      console.error('❌ ERREUR: Variable d\'environnement MONGO_URI non trouvée');
      console.error('📋 Vérifiez que votre fichier .env contient:');
      console.error('   MONGO_URI=mongodb://...');
      console.error('   ou MONGODB_URI=mongodb://...');
      console.error('   ou DB_URI=mongodb://...\n');
      process.exit(1);
    }
    
    console.log('🔗 Connexion à MongoDB...');
    console.log(`   URI: ${mongoUri.substring(0, 20)}...`);
    
    // Connexion à MongoDB
    await mongoose.connect(mongoUri, {
      useNewUrlParser: true,
      useUnifiedTopology: true
    });
    console.log('✅ Connecté à MongoDB\n');

    // Statistiques
    let stats = {
      totalPatients: 0,
      totalTreatments: 0,
      treatmentsWithoutEndDate: 0,
      treatmentsFixed: 0,
      treatmentsWithoutPrescription: 0,
      treatmentsWithoutDuration: 0,
      errors: 0
    };

    // Récupérer tous les patients
    const patients = await Patient.find({});
    stats.totalPatients = patients.length;
    console.log(`📋 ${patients.length} patients trouvés\n`);

    // Parcourir chaque patient
    for (const patient of patients) {
      if (!patient.currentTreatments || patient.currentTreatments.length === 0) {
        continue;
      }

      let patientModified = false;
      console.log(`\n👤 Patient: ${patient._id}`);
      console.log(`   Traitements: ${patient.currentTreatments.length}`);

      // Parcourir chaque traitement
      for (let i = 0; i < patient.currentTreatments.length; i++) {
        const treatment = patient.currentTreatments[i];
        stats.totalTreatments++;

        // Vérifier si le traitement n'a pas de date de fin
        if (!treatment.endDate) {
          stats.treatmentsWithoutEndDate++;
          console.log(`   ⚠️ Traitement sans endDate: ${treatment.medicationName}`);

          // Vérifier s'il a un prescriptionId
          if (!treatment.prescriptionId) {
            stats.treatmentsWithoutPrescription++;
            console.log(`      ❌ Pas de prescriptionId - impossible de corriger`);
            continue;
          }

          try {
            // Récupérer l'ordonnance associée
            const prescription = await Prescription.findById(treatment.prescriptionId);
            
            if (!prescription) {
              stats.treatmentsWithoutPrescription++;
              console.log(`      ❌ Ordonnance ${treatment.prescriptionId} non trouvée`);
              continue;
            }

            // Trouver le médicament correspondant dans l'ordonnance
            const medication = prescription.medications.find(
              med => med.name === treatment.medicationName
            );

            if (!medication || !medication.duration) {
              stats.treatmentsWithoutDuration++;
              console.log(`      ❌ Durée non trouvée dans l'ordonnance`);
              continue;
            }

            // Calculer la date de fin
            const endDate = calculateEndDate(medication.duration, treatment.startDate);

            if (endDate) {
              // Mettre à jour le traitement
              patient.currentTreatments[i].endDate = endDate;
              patientModified = true;
              stats.treatmentsFixed++;
              
              console.log(`      ✅ Date de fin calculée: ${endDate.toLocaleDateString('fr-FR')}`);
              console.log(`         Durée: ${medication.duration}`);
              console.log(`         Début: ${new Date(treatment.startDate).toLocaleDateString('fr-FR')}`);
            } else {
              stats.treatmentsWithoutDuration++;
              console.log(`      ❌ Impossible de calculer la date de fin (format invalide)`);
            }

          } catch (error) {
            stats.errors++;
            console.error(`      ❌ Erreur lors du traitement: ${error.message}`);
          }
        }
      }

      // Sauvegarder le patient si modifié
      if (patientModified) {
        try {
          patient.markModified('currentTreatments');
          await patient.save();
          console.log(`   💾 Patient sauvegardé avec succès`);
        } catch (error) {
          stats.errors++;
          console.error(`   ❌ Erreur sauvegarde patient: ${error.message}`);
        }
      }
    }

    // Afficher les statistiques finales
    console.log('\n' + '='.repeat(60));
    console.log('📊 STATISTIQUES DE MIGRATION');
    console.log('='.repeat(60));
    console.log(`Patients analysés:                     ${stats.totalPatients}`);
    console.log(`Traitements analysés:                  ${stats.totalTreatments}`);
    console.log(`Traitements sans date de fin:          ${stats.treatmentsWithoutEndDate}`);
    console.log(`Traitements corrigés:                  ${stats.treatmentsFixed} ✅`);
    console.log(`Traitements sans ordonnance:           ${stats.treatmentsWithoutPrescription}`);
    console.log(`Traitements sans durée:                ${stats.treatmentsWithoutDuration}`);
    console.log(`Erreurs rencontrées:                   ${stats.errors}`);
    console.log('='.repeat(60));

    if (stats.treatmentsFixed > 0) {
      console.log('\n✅ Migration terminée avec succès !');
      console.log(`   ${stats.treatmentsFixed} traitement(s) ont été corrigé(s)`);
    } else {
      console.log('\n⚠️ Aucun traitement n\'a été corrigé');
    }

  } catch (error) {
    console.error('\n❌ Erreur fatale lors de la migration:', error);
    process.exit(1);
  } finally {
    // Fermer la connexion MongoDB
    await mongoose.connection.close();
    console.log('\n🔌 Connexion MongoDB fermée');
    process.exit(0);
  }
}

// =====================================================
// EXÉCUTION DU SCRIPT
// =====================================================

// Vérifier que l'utilisateur veut vraiment lancer la migration
console.log('⚠️  ATTENTION: Ce script va modifier les données en base de données');
console.log('📋 Il va ajouter les dates de fin manquantes aux traitements existants\n');

// Demander confirmation (peut être commenté pour exécution automatique)
const readline = require('readline').createInterface({
  input: process.stdin,
  output: process.stdout
});

readline.question('Voulez-vous continuer ? (oui/non): ', async (answer) => {
  readline.close();
  
  if (answer.toLowerCase() === 'oui' || answer.toLowerCase() === 'o') {
    await migrateTreatmentEndDates();
  } else {
    console.log('❌ Migration annulée');
    process.exit(0);
  }
});