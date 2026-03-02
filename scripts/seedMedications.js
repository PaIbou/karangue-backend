// scripts/seedMedications.js - BASE DE DONNÉES MÉDICAMENTS COMPLÈTE
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

// Charger les variables d'environnement
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const Medication = require('../models/Medication');

// =====================================================
// 📋 BASE DE DONNÉES MÉDICAMENTS (20+ médicaments)
// =====================================================
const medications = [
  // ===== ANTALGIQUES / ANTIPYRÉTIQUES =====
  {
    name: 'Doliprane 1000mg',
    genericName: 'Paracétamol',
    category: 'Antalgique',
    forms: [
      { type: 'Comprimé', dosage: '1000mg', presentation: 'Boîte de 8' }
    ],
    contraindications: ['Insuffisance hépatique sévère', 'Hypersensibilité au paracétamol'],
    interactions: [],
    relatedAllergies: ['Paracétamol'],
    requiresPrescription: false,
    maxPrescriptionDays: 30,
    status: 'Actif'
  },
  {
    name: 'Efferalgan 500mg',
    genericName: 'Paracétamol',
    category: 'Antalgique',
    forms: [
      { type: 'Comprimé', dosage: '500mg', presentation: 'Boîte de 16' }
    ],
    contraindications: ['Insuffisance hépatique sévère'],
    interactions: [],
    relatedAllergies: ['Paracétamol'],
    requiresPrescription: false,
    maxPrescriptionDays: 30,
    status: 'Actif'
  },
  
  // ===== ANTI-INFLAMMATOIRES =====
  {
    name: 'Ibuprofène 400mg',
    genericName: 'Ibuprofène',
    category: 'Anti-inflammatoire',
    forms: [
      { type: 'Comprimé', dosage: '400mg', presentation: 'Boîte de 20' }
    ],
    contraindications: [
      'Ulcère gastroduodénal actif',
      'Insuffisance rénale sévère',
      'Grossesse 3e trimestre',
      'Insuffisance cardiaque sévère',
      'Hémorragie gastro-intestinale'
    ],
    interactions: [
      {
        medicationName: 'Aspirine',
        severity: 'Critique',
        description: 'Risque majeur d\'hémorragie digestive',
        recommendation: 'CONTRE-INDICATION ABSOLUE - Ne jamais associer'
      },
      {
        medicationName: 'Anticoagulants',
        severity: 'Majeure',
        description: 'Augmentation du risque hémorragique',
        recommendation: 'Surveillance étroite si association nécessaire'
      }
    ],
    relatedAllergies: ['AINS', 'Aspirine', 'Ibuprofène'],
    requiresPrescription: false,
    maxPrescriptionDays: 5,
    status: 'Actif'
  },
  {
    name: 'Advil 400mg',
    genericName: 'Ibuprofène',
    category: 'Anti-inflammatoire',
    forms: [
      { type: 'Comprimé', dosage: '400mg', presentation: 'Boîte de 30' }
    ],
    contraindications: [
      'Ulcère gastroduodénal',
      'Insuffisance rénale',
      'Grossesse 3e trimestre'
    ],
    interactions: [
      {
        medicationName: 'Aspirine',
        severity: 'Critique',
        description: 'Risque d\'hémorragie digestive',
        recommendation: 'CONTRE-INDICATION - Ne pas associer'
      }
    ],
    relatedAllergies: ['AINS', 'Aspirine'],
    requiresPrescription: false,
    maxPrescriptionDays: 5,
    status: 'Actif'
  },
  
  // ===== ANTIBIOTIQUES =====
  {
    name: 'Amoxicilline 500mg',
    genericName: 'Amoxicilline',
    category: 'Antibiotique',
    forms: [
      { type: 'Gélule', dosage: '500mg', presentation: 'Boîte de 21' }
    ],
    contraindications: [
      'Allergie pénicilline',
      'Mononucléose infectieuse',
      'Hypersensibilité aux béta-lactamines'
    ],
    interactions: [
      {
        medicationName: 'Méthotrexate',
        severity: 'Majeure',
        description: 'Augmentation de la toxicité du méthotrexate par diminution de son élimination rénale',
        recommendation: 'Surveillance étroite, ajuster les doses de méthotrexate'
      },
      {
        medicationName: 'Allopurinol',
        severity: 'Modérée',
        description: 'Augmentation du risque d\'éruptions cutanées',
        recommendation: 'Surveillance clinique renforcée'
      }
    ],
    relatedAllergies: ['Pénicilline', 'Béta-lactamines', 'Amoxicilline'],
    requiresPrescription: true,
    maxPrescriptionDays: 10,
    status: 'Actif'
  },
  {
    name: 'Augmentin 1g/125mg',
    genericName: 'Amoxicilline + Acide clavulanique',
    category: 'Antibiotique',
    forms: [
      { type: 'Comprimé', dosage: '1g/125mg', presentation: 'Boîte de 14' }
    ],
    contraindications: [
      'Allergie pénicilline',
      'Antécédents d\'hépatite due à amoxicilline/acide clavulanique',
      'Mononucléose'
    ],
    interactions: [
      {
        medicationName: 'Méthotrexate',
        severity: 'Majeure',
        description: 'Toxicité accrue du méthotrexate',
        recommendation: 'Surveillance biologique stricte'
      }
    ],
    relatedAllergies: ['Pénicilline', 'Béta-lactamines'],
    requiresPrescription: true,
    maxPrescriptionDays: 10,
    status: 'Actif'
  },
  {
    name: 'Azithromycine 250mg',
    genericName: 'Azithromycine',
    category: 'Antibiotique',
    forms: [
      { type: 'Comprimé', dosage: '250mg', presentation: 'Boîte de 6' }
    ],
    contraindications: [
      'Hypersensibilité aux macrolides',
      'Insuffisance hépatique sévère'
    ],
    interactions: [
      {
        medicationName: 'Anticoagulants',
        severity: 'Modérée',
        description: 'Potentialisation de l\'effet anticoagulant',
        recommendation: 'Surveillance INR renforcée'
      }
    ],
    relatedAllergies: ['Macrolides', 'Azithromycine'],
    requiresPrescription: true,
    maxPrescriptionDays: 3,
    status: 'Actif'
  },
  
  // ===== ANTIHYPERTENSEURS =====
  {
    name: 'Amlodipine 5mg',
    genericName: 'Amlodipine',
    category: 'Antihypertenseur',
    forms: [
      { type: 'Comprimé', dosage: '5mg', presentation: 'Boîte de 30' }
    ],
    contraindications: [
      'Choc cardiogénique',
      'Hypotension sévère',
      'Sténose aortique serrée'
    ],
    interactions: [
      {
        medicationName: 'Simvastatine',
        severity: 'Modérée',
        description: 'Augmentation des concentrations de simvastatine',
        recommendation: 'Limiter la dose de simvastatine à 20mg/jour'
      }
    ],
    relatedAllergies: ['Amlodipine', 'Dihydropyridines'],
    requiresPrescription: true,
    maxPrescriptionDays: 90,
    status: 'Actif'
  },
  {
    name: 'Ramipril 5mg',
    genericName: 'Ramipril',
    category: 'Antihypertenseur',
    forms: [
      { type: 'Comprimé', dosage: '5mg', presentation: 'Boîte de 28' }
    ],
    contraindications: [
      'Grossesse',
      'Antécédent d\'angio-œdème',
      'Sténose bilatérale des artères rénales'
    ],
    interactions: [
      {
        medicationName: 'AINS',
        severity: 'Majeure',
        description: 'Risque d\'insuffisance rénale aiguë et diminution de l\'effet antihypertenseur',
        recommendation: 'Éviter l\'association, surveillance rénale si nécessaire'
      },
      {
        medicationName: 'Diurétiques épargneurs de potassium',
        severity: 'Majeure',
        description: 'Risque d\'hyperkaliémie',
        recommendation: 'Surveillance stricte de la kaliémie'
      }
    ],
    relatedAllergies: ['IEC', 'Ramipril'],
    requiresPrescription: true,
    maxPrescriptionDays: 90,
    status: 'Actif'
  },
  
  // ===== ANTIDIABÉTIQUES =====
  {
    name: 'Metformine 850mg',
    genericName: 'Metformine',
    category: 'Antidiabétique',
    forms: [
      { type: 'Comprimé', dosage: '850mg', presentation: 'Boîte de 90' }
    ],
    contraindications: [
      'Insuffisance rénale sévère',
      'Acidose métabolique',
      'Insuffisance hépatique',
      'Insuffisance cardiaque instable'
    ],
    interactions: [
      {
        medicationName: 'Produits de contraste iodés',
        severity: 'Majeure',
        description: 'Risque d\'acidose lactique en cas d\'insuffisance rénale aiguë',
        recommendation: 'Arrêter la metformine 48h avant l\'examen'
      }
    ],
    relatedAllergies: ['Metformine', 'Biguanides'],
    requiresPrescription: true,
    maxPrescriptionDays: 90,
    status: 'Actif'
  },
  
  // ===== ANXIOLYTIQUES / HYPNOTIQUES =====
  {
    name: 'Alprazolam 0.25mg',
    genericName: 'Alprazolam',
    category: 'Anxiolytique',
    forms: [
      { type: 'Comprimé', dosage: '0.25mg', presentation: 'Boîte de 30' }
    ],
    contraindications: [
      'Myasthénie',
      'Insuffisance respiratoire sévère',
      'Syndrome d\'apnée du sommeil',
      'Insuffisance hépatique sévère'
    ],
    interactions: [
      {
        medicationName: 'Alcool',
        severity: 'Critique',
        description: 'Majoration de la sédation et risque de dépression respiratoire',
        recommendation: 'CONTRE-INDICATION - Proscrire la consommation d\'alcool'
      },
      {
        medicationName: 'Opioïdes',
        severity: 'Critique',
        description: 'Risque de dépression respiratoire potentiellement fatale',
        recommendation: 'Éviter l\'association, surveillance stricte si nécessaire'
      }
    ],
    relatedAllergies: ['Benzodiazépines', 'Alprazolam'],
    requiresPrescription: true,
    isNarcotic: true,
    maxPrescriptionDays: 30,
    status: 'Actif'
  },
  
  // ===== ANTIDÉPRESSEURS =====
  {
    name: 'Sertraline 50mg',
    genericName: 'Sertraline',
    category: 'Antidépresseur',
    forms: [
      { type: 'Comprimé', dosage: '50mg', presentation: 'Boîte de 28' }
    ],
    contraindications: [
      'Association aux IMAO',
      'Hypersensibilité à la sertraline'
    ],
    interactions: [
      {
        medicationName: 'IMAO',
        severity: 'Critique',
        description: 'Syndrome sérotoninergique potentiellement mortel',
        recommendation: 'CONTRE-INDICATION ABSOLUE - Délai de 14 jours entre les traitements'
      },
      {
        medicationName: 'Anticoagulants',
        severity: 'Modérée',
        description: 'Augmentation du risque hémorragique',
        recommendation: 'Surveillance de l\'INR'
      }
    ],
    relatedAllergies: ['ISRS', 'Sertraline'],
    requiresPrescription: true,
    maxPrescriptionDays: 90,
    status: 'Actif'
  },
  
  // ===== ANTICOAGULANTS =====
  {
    name: 'Warfarine 5mg',
    genericName: 'Warfarine',
    category: 'Anticoagulant',
    forms: [
      { type: 'Comprimé', dosage: '5mg', presentation: 'Boîte de 30' }
    ],
    contraindications: [
      'Hémorragie en cours',
      'Grossesse',
      'HTA non contrôlée',
      'Intervention chirurgicale récente'
    ],
    interactions: [
      {
        medicationName: 'Aspirine',
        severity: 'Critique',
        description: 'Risque hémorragique majeur',
        recommendation: 'Éviter l\'association, surveillance INR très stricte si nécessaire'
      },
      {
        medicationName: 'AINS',
        severity: 'Critique',
        description: 'Majoration du risque hémorragique',
        recommendation: 'Contre-indication relative, préférer le paracétamol'
      },
      {
        medicationName: 'Antibiotiques',
        severity: 'Majeure',
        description: 'Modification de l\'INR par modification de la flore intestinale',
        recommendation: 'Surveillance INR renforcée pendant et après le traitement'
      }
    ],
    relatedAllergies: ['Warfarine', 'AVK'],
    requiresPrescription: true,
    maxPrescriptionDays: 90,
    status: 'Actif'
  },
  
  // ===== ANTIULCÉREUX =====
  {
    name: 'Oméprazole 20mg',
    genericName: 'Oméprazole',
    category: 'Antiulcéreux',
    forms: [
      { type: 'Gélule', dosage: '20mg', presentation: 'Boîte de 14' }
    ],
    contraindications: [
      'Hypersensibilité à l\'oméprazole',
      'Association au nelfinavir'
    ],
    interactions: [
      {
        medicationName: 'Clopidogrel',
        severity: 'Majeure',
        description: 'Diminution de l\'efficacité du clopidogrel',
        recommendation: 'Préférer le pantoprazole, éviter l\'oméprazole'
      }
    ],
    relatedAllergies: ['IPP', 'Oméprazole'],
    requiresPrescription: false,
    maxPrescriptionDays: 28,
    status: 'Actif'
  },
  
  // ===== BRONCHODILATATEURS =====
  {
    name: 'Ventoline 100µg',
    genericName: 'Salbutamol',
    category: 'Bronchodilatateur',
    forms: [
      { type: 'Inhalateur', dosage: '100µg/dose', presentation: 'Flacon de 200 doses' }
    ],
    contraindications: [
      'Hypersensibilité au salbutamol'
    ],
    interactions: [
      {
        medicationName: 'Bêta-bloquants',
        severity: 'Majeure',
        description: 'Antagonisme réciproque, risque de bronchospasme',
        recommendation: 'Éviter l\'association'
      }
    ],
    relatedAllergies: ['Salbutamol', 'Bêta-2-agonistes'],
    requiresPrescription: true,
    maxPrescriptionDays: 365,
    status: 'Actif'
  },
  
  // ===== CORTICOÏDES =====
  {
    name: 'Prednisolone 20mg',
    genericName: 'Prednisolone',
    category: 'Corticoïde',
    forms: [
      { type: 'Comprimé', dosage: '20mg', presentation: 'Boîte de 20' }
    ],
    contraindications: [
      'Infection non contrôlée',
      'Ulcère gastroduodénal en évolution',
      'Psychose non contrôlée'
    ],
    interactions: [
      {
        medicationName: 'AINS',
        severity: 'Modérée',
        description: 'Majoration du risque ulcérogène',
        recommendation: 'Prudence, surveillance clinique'
      },
      {
        medicationName: 'Vaccins vivants',
        severity: 'Majeure',
        description: 'Risque de maladie généralisée potentiellement mortelle',
        recommendation: 'CONTRE-INDICATION si immunodépression'
      }
    ],
    relatedAllergies: ['Prednisolone', 'Corticoïdes'],
    requiresPrescription: true,
    maxPrescriptionDays: 30,
    status: 'Actif'
  },
  
  // ===== ANTIHISTAMINIQUES =====
  {
    name: 'Cetirizine 10mg',
    genericName: 'Cetirizine',
    category: 'Antihistaminique',
    forms: [
      { type: 'Comprimé', dosage: '10mg', presentation: 'Boîte de 7' }
    ],
    contraindications: [
      'Insuffisance rénale sévère',
      'Hypersensibilité à la cetirizine'
    ],
    interactions: [],
    relatedAllergies: ['Cetirizine', 'Antihistaminiques'],
    requiresPrescription: false,
    maxPrescriptionDays: 30,
    status: 'Actif'
  },
  
  // ===== ANTITUSSIFS =====
  {
    name: 'Codéine 20mg',
    genericName: 'Codéine',
    category: 'Antitussif',
    forms: [
      { type: 'Comprimé', dosage: '20mg', presentation: 'Boîte de 20' }
    ],
    contraindications: [
      'Insuffisance respiratoire',
      'Enfant < 12 ans',
      'Allaitement',
      'Asthme non contrôlé'
    ],
    interactions: [
      {
        medicationName: 'Alcool',
        severity: 'Majeure',
        description: 'Majoration de la sédation',
        recommendation: 'Proscrire la consommation d\'alcool'
      },
      {
        medicationName: 'Benzodiazépines',
        severity: 'Majeure',
        description: 'Risque de dépression respiratoire',
        recommendation: 'Éviter l\'association'
      }
    ],
    relatedAllergies: ['Codéine', 'Opioïdes'],
    requiresPrescription: true,
    isNarcotic: true,
    maxPrescriptionDays: 5,
    status: 'Actif'
  },
  
  // ===== STATINES =====
  {
    name: 'Atorvastatine 20mg',
    genericName: 'Atorvastatine',
    category: 'Hypolipémiant',
    forms: [
      { type: 'Comprimé', dosage: '20mg', presentation: 'Boîte de 28' }
    ],
    contraindications: [
      'Maladie hépatique évolutive',
      'Grossesse',
      'Allaitement'
    ],
    interactions: [
      {
        medicationName: 'Amlodipine',
        severity: 'Modérée',
        description: 'Augmentation des concentrations d\'atorvastatine',
        recommendation: 'Limiter la dose à 20mg/jour'
      },
      {
        medicationName: 'Clarithromycine',
        severity: 'Majeure',
        description: 'Risque accru de rhabdomyolyse',
        recommendation: 'Suspendre temporairement l\'atorvastatine'
      }
    ],
    relatedAllergies: ['Atorvastatine', 'Statines'],
    requiresPrescription: true,
    maxPrescriptionDays: 90,
    status: 'Actif'
  }
];

// =====================================================
// 🚀 FONCTION DE SEEDING
// =====================================================
async function seedDB() {
  try {
    console.log('📡 Connexion à MongoDB...');
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connecté à MongoDB');
    
    console.log('🗑️  Suppression des anciennes données...');
    await Medication.deleteMany({});
    console.log('✅ Anciennes données supprimées');
    
    console.log('📦 Insertion des nouveaux médicaments...');
    const insertedMeds = await Medication.insertMany(medications);
    console.log(`✅ ${insertedMeds.length} médicaments insérés avec succès`);
    
    // Afficher un résumé
    console.log('\n📊 RÉSUMÉ:');
    const categories = {};
    insertedMeds.forEach(med => {
      if (!categories[med.category]) {
        categories[med.category] = 0;
      }
      categories[med.category]++;
    });
    
    Object.keys(categories).forEach(cat => {
      console.log(`   - ${cat}: ${categories[cat]} médicament(s)`);
    });
    
    console.log('\n🎉 Base de données alimentée avec succès !');
    console.log('💡 Vous pouvez maintenant tester les routes API');
    
    process.exit(0);
  } catch (error) {
    console.error('❌ ERREUR:', error);
    process.exit(1);
  }
}

// Exécuter le seeding
seedDB();