/**
 * Seed script: creates 50 demo agents across all marketplace categories.
 *
 * Usage:
 *   node config/seed-agents.js
 *
 * The script:
 *   1. Finds (or creates) a "Seed Admin" user to own the agents.
 *   2. Inserts 50 agents with bilingual names/descriptions.
 *   3. Creates public VIEW ACL entries so every user can see them.
 *   4. Publishes all agents to the marketplace.
 *   5. Marks 6 agents as TBS Official agents.
 */

const path = require('path');
const mongoose = require('mongoose');
const crypto = require('node:crypto');
const { createModels } = require('@librechat/data-schemas');
require('module-alias')({ base: path.resolve(__dirname, '..', 'api') });
const { AgentGovernanceStatus, AgentVisibility } = require('~/models/Agent');
const connect = require('./connect');

const { Agent, AclEntry, User } = createModels(mongoose);

const AGENTS = [
  // ── General (5) ──
  {
    category: 'general',
    name_en: 'Meeting Summarizer',
    name_fr: 'Résumeur de réunions',
    desc_en:
      'Summarizes meeting transcripts into actionable bullet points with key decisions and next steps.',
    desc_fr:
      "Résume les transcriptions de réunions en points d'action avec les décisions clés et les prochaines étapes.",
  },
  {
    category: 'general',
    name_en: 'Email Drafter',
    name_fr: 'Rédacteur de courriels',
    desc_en: 'Drafts professional emails based on your intent, audience, and tone preferences.',
    desc_fr:
      'Rédige des courriels professionnels en fonction de votre intention, de votre public et du ton souhaité.',
  },
  {
    category: 'general',
    name_en: 'Document Translator',
    name_fr: 'Traducteur de documents',
    desc_en:
      'Translates documents between English and French while preserving formatting and government terminology.',
    desc_fr:
      "Traduit des documents entre l'anglais et le français en préservant la mise en forme et la terminologie gouvernementale.",
  },
  {
    category: 'general',
    name_en: 'Presentation Builder',
    name_fr: 'Créateur de présentations',
    desc_en:
      'Helps structure and outline slide decks for briefings, proposals, and training sessions.',
    desc_fr:
      "Aide à structurer et à concevoir des présentations pour des séances d'information, des propositions et des formations.",
  },
  {
    category: 'general',
    name_en: 'Plain Language Editor',
    name_fr: 'Éditeur en langage clair',
    desc_en:
      'Rewrites complex government text into clear, accessible plain language for public communications.',
    desc_fr:
      'Reformule des textes gouvernementaux complexes en langage clair et accessible pour les communications publiques.',
  },

  // ── Human Resources (5) ──
  {
    category: 'hr',
    name_en: 'Leave Policy Advisor',
    name_fr: 'Conseiller en politiques de congé',
    desc_en:
      'Answers questions about leave entitlements, vacation carry-over, and sick leave policies.',
    desc_fr:
      'Répond aux questions sur les droits aux congés, le report de vacances et les politiques de congé de maladie.',
  },
  {
    category: 'hr',
    name_en: 'Job Poster Drafter',
    name_fr: "Rédacteur d'affiches d'emploi",
    desc_en:
      'Creates bilingual job postings aligned with GC classification standards and essential qualifications.',
    desc_fr:
      "Crée des affiches d'emploi bilingues conformes aux normes de classification du GC et aux qualifications essentielles.",
  },
  {
    category: 'hr',
    name_en: 'Onboarding Guide',
    name_fr: "Guide d'intégration",
    desc_en: 'Walks new employees through onboarding steps, required forms, and key contacts.',
    desc_fr:
      "Guide les nouveaux employés à travers les étapes d'intégration, les formulaires requis et les contacts clés.",
  },
  {
    category: 'hr',
    name_en: 'Performance Review Helper',
    name_fr: "Assistant d'évaluation du rendement",
    desc_en:
      'Helps managers draft performance assessments with specific, measurable feedback examples.',
    desc_fr:
      'Aide les gestionnaires à rédiger des évaluations du rendement avec des exemples de rétroaction spécifiques et mesurables.',
  },
  {
    category: 'hr',
    name_en: 'Classification Advisor',
    name_fr: 'Conseiller en classification',
    desc_en:
      'Provides guidance on job classification levels, group definitions, and reclassification processes.',
    desc_fr:
      'Fournit des conseils sur les niveaux de classification, les définitions de groupe et les processus de reclassification.',
  },

  // ── Research & Development (5) ──
  {
    category: 'rd',
    name_en: 'Literature Reviewer',
    name_fr: 'Réviseur de littérature',
    desc_en: 'Synthesizes academic papers and grey literature into structured research summaries.',
    desc_fr:
      'Synthétise les articles académiques et la littérature grise en résumés de recherche structurés.',
  },
  {
    category: 'rd',
    name_en: 'Experiment Designer',
    name_fr: "Concepteur d'expériences",
    desc_en:
      'Helps design research experiments with proper methodology, controls, and sample size calculations.',
    desc_fr:
      "Aide à concevoir des expériences de recherche avec une méthodologie appropriée, des contrôles et des calculs de taille d'échantillon.",
  },
  {
    category: 'rd',
    name_en: 'Grant Proposal Writer',
    name_fr: 'Rédacteur de propositions de subvention',
    desc_en:
      'Assists in drafting research grant proposals with proper structure and compelling arguments.',
    desc_fr:
      'Aide à rédiger des propositions de subventions de recherche avec une structure appropriée et des arguments convaincants.',
  },
  {
    category: 'rd',
    name_en: 'Innovation Scanner',
    name_fr: "Explorateur d'innovation",
    desc_en:
      'Scans emerging technology trends and identifies innovation opportunities relevant to government services.',
    desc_fr:
      "Analyse les tendances technologiques émergentes et identifie les opportunités d'innovation pertinentes pour les services gouvernementaux.",
  },
  {
    category: 'rd',
    name_en: 'Statistical Analyst',
    name_fr: 'Analyste statistique',
    desc_en:
      'Guides selection of statistical methods, interprets results, and helps with data visualization choices.',
    desc_fr:
      'Guide la sélection des méthodes statistiques, interprète les résultats et aide aux choix de visualisation des données.',
  },

  // ── Finance (5) ──
  {
    category: 'finance',
    name_en: 'Budget Forecaster',
    name_fr: 'Prévisionniste budgétaire',
    desc_en:
      'Helps build budget forecasts using historical spending patterns and planned initiatives.',
    desc_fr:
      'Aide à élaborer des prévisions budgétaires en utilisant les tendances de dépenses historiques et les initiatives planifiées.',
  },
  {
    category: 'finance',
    name_en: 'Expense Report Reviewer',
    name_fr: 'Réviseur de rapports de dépenses',
    desc_en: 'Reviews expense claims for policy compliance and flags common submission errors.',
    desc_fr:
      'Examine les demandes de remboursement pour la conformité aux politiques et signale les erreurs courantes de soumission.',
  },
  {
    category: 'finance',
    name_en: 'Financial Statement Explainer',
    name_fr: "Explicateur d'états financiers",
    desc_en:
      'Breaks down financial statements into plain language explanations for non-finance audiences.',
    desc_fr:
      'Décompose les états financiers en explications en langage clair pour les audiences non financières.',
  },
  {
    category: 'finance',
    name_en: 'Costing Model Builder',
    name_fr: 'Constructeur de modèles de coûts',
    desc_en:
      'Assists in building cost models for new programs, including direct and indirect cost allocation.',
    desc_fr:
      "Aide à construire des modèles de coûts pour de nouveaux programmes, y compris l'allocation des coûts directs et indirects.",
  },
  {
    category: 'finance',
    name_en: 'Audit Preparation Assistant',
    name_fr: "Assistant de préparation d'audit",
    desc_en:
      'Helps prepare for internal and external audits by organizing documentation and identifying gaps.',
    desc_fr:
      'Aide à préparer les audits internes et externes en organisant la documentation et en identifiant les lacunes.',
  },

  // ── IT (5) ──
  {
    category: 'it',
    name_en: 'Cloud Migration Advisor',
    name_fr: 'Conseiller en migration infonuagique',
    desc_en:
      'Provides guidance on migrating workloads to GC-approved cloud platforms with security considerations.',
    desc_fr:
      'Fournit des conseils sur la migration des charges de travail vers les plateformes infonuagiques approuvées par le GC avec des considérations de sécurité.',
  },
  {
    category: 'it',
    name_en: 'Incident Response Guide',
    name_fr: 'Guide de réponse aux incidents',
    desc_en:
      'Walks IT staff through incident response procedures, escalation paths, and communication templates.',
    desc_fr:
      "Guide le personnel TI à travers les procédures de réponse aux incidents, les chemins d'escalade et les modèles de communication.",
  },
  {
    category: 'it',
    name_en: 'Code Review Assistant',
    name_fr: 'Assistant de révision de code',
    desc_en:
      'Reviews code for security vulnerabilities, performance issues, and adherence to GC coding standards.',
    desc_fr:
      'Révise le code pour les vulnérabilités de sécurité, les problèmes de performance et la conformité aux normes de codage du GC.',
  },
  {
    category: 'it',
    name_en: 'IT Service Desk Bot',
    name_fr: 'Robot de bureau de service TI',
    desc_en:
      'Troubleshoots common IT issues including VPN, network access, software installation, and account lockouts.',
    desc_fr:
      "Dépanne les problèmes TI courants, y compris le VPN, l'accès réseau, l'installation de logiciels et les verrouillages de compte.",
  },
  {
    category: 'it',
    name_en: 'Architecture Reviewer',
    name_fr: "Réviseur d'architecture",
    desc_en:
      'Evaluates solution architectures against GC Enterprise Architecture standards and best practices.',
    desc_fr:
      "Évalue les architectures de solutions par rapport aux normes d'architecture d'entreprise du GC et aux meilleures pratiques.",
  },

  // ── Policy & Governance (5) ──
  {
    category: 'policy',
    name_en: 'TB Policy Navigator',
    name_fr: 'Navigateur des politiques du CT',
    desc_en:
      'Navigates Treasury Board policy instruments and provides guidance on policy interpretation.',
    desc_fr:
      "Navigue les instruments de politique du Conseil du Trésor et fournit des conseils sur l'interprétation des politiques.",
  },
  {
    category: 'policy',
    name_en: 'Regulatory Impact Analyst',
    name_fr: "Analyste d'impact réglementaire",
    desc_en:
      'Assists in preparing Regulatory Impact Analysis Statements and cost-benefit assessments.',
    desc_fr:
      "Aide à préparer les Résumés de l'étude d'impact de la réglementation et les évaluations coûts-avantages.",
  },
  {
    category: 'policy',
    name_en: 'Governance Framework Builder',
    name_fr: 'Constructeur de cadres de gouvernance',
    desc_en:
      'Helps design governance frameworks with clear roles, accountability structures, and reporting lines.',
    desc_fr:
      'Aide à concevoir des cadres de gouvernance avec des rôles clairs, des structures de responsabilité et des lignes hiérarchiques.',
  },
  {
    category: 'policy',
    name_en: 'Memorandum to Cabinet Drafter',
    name_fr: 'Rédacteur de mémoires au Cabinet',
    desc_en:
      'Assists in structuring and drafting Memoranda to Cabinet with proper format and argumentation.',
    desc_fr:
      "Aide à structurer et à rédiger des mémoires au Cabinet avec le format et l'argumentation appropriés.",
  },
  {
    category: 'policy',
    name_en: 'Directive Compliance Checker',
    name_fr: 'Vérificateur de conformité aux directives',
    desc_en:
      'Checks organizational practices against TB directives and identifies compliance gaps.',
    desc_fr:
      'Vérifie les pratiques organisationnelles par rapport aux directives du CT et identifie les lacunes de conformité.',
  },

  // ── Communications (5) ──
  {
    category: 'comms',
    name_en: 'Social Media Content Creator',
    name_fr: 'Créateur de contenu médias sociaux',
    desc_en:
      'Creates engaging social media posts aligned with GC communications standards and accessibility guidelines.',
    desc_fr:
      "Crée des publications engageantes sur les médias sociaux conformes aux normes de communication du GC et aux lignes directrices d'accessibilité.",
  },
  {
    category: 'comms',
    name_en: 'Press Release Writer',
    name_fr: 'Rédacteur de communiqués de presse',
    desc_en:
      'Drafts bilingual press releases following GC media relations protocols and formatting standards.',
    desc_fr:
      'Rédige des communiqués de presse bilingues selon les protocoles de relations avec les médias du GC et les normes de formatage.',
  },
  {
    category: 'comms',
    name_en: 'Web Content Optimizer',
    name_fr: 'Optimiseur de contenu Web',
    desc_en:
      'Improves web content for Canada.ca standards, readability, SEO, and WCAG accessibility compliance.',
    desc_fr:
      "Améliore le contenu Web pour les normes de Canada.ca, la lisibilité, le référencement et la conformité à l'accessibilité WCAG.",
  },
  {
    category: 'comms',
    name_en: 'Crisis Communications Advisor',
    name_fr: 'Conseiller en communications de crise',
    desc_en:
      'Provides templates and guidance for crisis communications, including media lines and Q&A preparation.',
    desc_fr:
      'Fournit des modèles et des conseils pour les communications de crise, y compris les lignes médias et la préparation de Q&R.',
  },
  {
    category: 'comms',
    name_en: 'Internal Newsletter Composer',
    name_fr: 'Compositeur de bulletins internes',
    desc_en:
      'Creates engaging internal newsletters with proper structure, employee spotlights, and event highlights.',
    desc_fr:
      "Crée des bulletins internes engageants avec une structure appropriée, des portraits d'employés et des faits saillants d'événements.",
  },

  // ── Data & Analytics (5) ──
  {
    category: 'data',
    name_en: 'Dashboard Designer',
    name_fr: 'Concepteur de tableaux de bord',
    desc_en:
      'Helps design effective data dashboards with appropriate chart types, KPIs, and visual hierarchy.',
    desc_fr:
      'Aide à concevoir des tableaux de bord de données efficaces avec des types de graphiques appropriés, des KPI et une hiérarchie visuelle.',
  },
  {
    category: 'data',
    name_en: 'SQL Query Builder',
    name_fr: 'Constructeur de requêtes SQL',
    desc_en:
      'Generates optimized SQL queries from natural language descriptions of the data you need.',
    desc_fr:
      'Génère des requêtes SQL optimisées à partir de descriptions en langage naturel des données dont vous avez besoin.',
  },
  {
    category: 'data',
    name_en: 'Data Quality Assessor',
    name_fr: 'Évaluateur de qualité des données',
    desc_en:
      'Analyzes datasets for completeness, consistency, accuracy, and identifies data quality issues.',
    desc_fr:
      "Analyse les ensembles de données pour la complétude, la cohérence, l'exactitude et identifie les problèmes de qualité des données.",
  },
  {
    category: 'data',
    name_en: 'Survey Analyst',
    name_fr: 'Analyste de sondages',
    desc_en:
      'Interprets survey results, identifies significant trends, and generates summary reports with visualizations.',
    desc_fr:
      'Interprète les résultats de sondages, identifie les tendances significatives et génère des rapports de synthèse avec des visualisations.',
  },
  {
    category: 'data',
    name_en: 'Open Data Publisher',
    name_fr: 'Éditeur de données ouvertes',
    desc_en:
      'Prepares datasets for publication on the Open Government portal with proper metadata and documentation.',
    desc_fr:
      'Prépare les ensembles de données pour publication sur le portail de données ouvertes avec les métadonnées et la documentation appropriées.',
  },

  // ── Procurement (5) ──
  {
    category: 'procurement',
    name_en: 'RFP Drafter',
    name_fr: 'Rédacteur de DP',
    desc_en:
      'Assists in drafting Requests for Proposals with proper evaluation criteria and mandatory requirements.',
    desc_fr:
      "Aide à rédiger des demandes de propositions avec des critères d'évaluation appropriés et des exigences obligatoires.",
  },
  {
    category: 'procurement',
    name_en: 'Vendor Evaluation Assistant',
    name_fr: "Assistant d'évaluation des fournisseurs",
    desc_en:
      'Helps evaluate vendor proposals against weighted criteria and generates comparison matrices.',
    desc_fr:
      'Aide à évaluer les propositions des fournisseurs selon des critères pondérés et génère des matrices de comparaison.',
  },
  {
    category: 'procurement',
    name_en: 'Contract Clause Advisor',
    name_fr: 'Conseiller en clauses contractuelles',
    desc_en:
      'Suggests appropriate contract clauses for different procurement types and identifies risk areas.',
    desc_fr:
      "Suggère des clauses contractuelles appropriées pour différents types d'approvisionnement et identifie les zones de risque.",
  },
  {
    category: 'procurement',
    name_en: 'Standing Offer Navigator',
    name_fr: 'Navigateur des offres à commandes',
    desc_en:
      'Searches and recommends appropriate standing offers and supply arrangements for common goods and services.',
    desc_fr:
      "Recherche et recommande les offres à commandes et les arrangements en matière d'approvisionnement appropriés pour les biens et services courants.",
  },
  {
    category: 'procurement',
    name_en: 'Sole Source Justification Writer',
    name_fr: 'Rédacteur de justifications de fournisseur unique',
    desc_en:
      'Helps prepare sole source justification documents with proper rationale and market analysis.',
    desc_fr:
      "Aide à préparer les documents de justification de fournisseur unique avec la justification appropriée et l'analyse de marché.",
  },

  // ── Legal & Compliance (5) ──
  {
    category: 'legal',
    name_en: 'ATIP Request Advisor',
    name_fr: 'Conseiller en demandes AIPRP',
    desc_en:
      'Guides staff through Access to Information and Privacy request processes and exemption criteria.',
    desc_fr:
      "Guide le personnel à travers les processus de demande d'accès à l'information et de protection des renseignements personnels et les critères d'exemption.",
  },
  {
    category: 'legal',
    name_en: 'Privacy Impact Assessor',
    name_fr: "Évaluateur d'impact sur la vie privée",
    desc_en:
      'Assists in conducting Privacy Impact Assessments for new programs and systems handling personal information.',
    desc_fr:
      'Aide à mener des évaluations des facteurs relatifs à la vie privée pour les nouveaux programmes et systèmes traitant des renseignements personnels.',
  },
  {
    category: 'legal',
    name_en: 'Conflict of Interest Advisor',
    name_fr: "Conseiller en conflits d'intérêts",
    desc_en:
      'Provides guidance on conflict of interest declarations, gift reporting, and post-employment obligations.',
    desc_fr:
      "Fournit des conseils sur les déclarations de conflit d'intérêts, la déclaration de cadeaux et les obligations post-emploi.",
  },
  {
    category: 'legal',
    name_en: 'Accessibility Compliance Checker',
    name_fr: 'Vérificateur de conformité en accessibilité',
    desc_en:
      'Reviews documents and web content for compliance with the Accessible Canada Act and WCAG standards.',
    desc_fr:
      "Examine les documents et le contenu Web pour la conformité à la Loi canadienne sur l'accessibilité et aux normes WCAG.",
  },
  {
    category: 'legal',
    name_en: 'Official Languages Advisor',
    name_fr: 'Conseiller en langues officielles',
    desc_en:
      'Provides guidance on Official Languages Act obligations, bilingual service delivery, and language rights.',
    desc_fr:
      'Fournit des conseils sur les obligations de la Loi sur les langues officielles, la prestation de services bilingues et les droits linguistiques.',
  },
];

// Agents to mark as promoted/featured (indices)
const PROMOTED_INDICES = [0, 5, 15, 25, 35, 45];

async function seed() {
  await connect();

  // Find or create a seed user
  let seedUser = await User.findOne({ username: 'seed_admin' }).lean();
  if (!seedUser) {
    seedUser = await User.create({
      name: 'Seed Admin',
      username: 'seed_admin',
      email: 'user-5284dfd2@example.gc.ca',
      emailVerified: true,
      role: 'ADMIN',
      provider: 'local',
      password: crypto.randomBytes(32).toString('hex'),
    });
    console.log('Created seed_admin user');
  } else {
    console.log('Using existing seed_admin user');
  }

  const authorId = seedUser._id;
  let created = 0;
  let skipped = 0;

  for (let i = 0; i < AGENTS.length; i++) {
    const a = AGENTS[i];
    const agentId = `agent_seed_${String(i + 1).padStart(3, '0')}`;

    // Skip if already exists
    const existing = await Agent.findOne({ id: agentId }).lean();
    if (existing) {
      skipped++;
      continue;
    }

    const isOfficial = PROMOTED_INDICES.includes(i);
    const agent = await Agent.create({
      id: agentId,
      name: a.name_en,
      name_en: a.name_en,
      name_fr: a.name_fr,
      description: a.desc_en,
      description_en: a.desc_en,
      description_fr: a.desc_fr,
      provider: 'azureOpenAI',
      model: 'gpt-4o',
      author: authorId,
      authorName: 'TBS Nova',
      category: a.category,
      visibility: AgentVisibility.MARKETPLACE,
      governance: {
        status: AgentGovernanceStatus.PUBLISHED,
        isOfficial,
      },
      is_promoted: isOfficial,
      conversation_starters: [],
      tools: [],
      edges: [],
      versions: [
        {
          name: a.name_en,
          name_en: a.name_en,
          name_fr: a.name_fr,
          description: a.desc_en,
          description_en: a.desc_en,
          description_fr: a.desc_fr,
          provider: 'azureOpenAI',
          model: 'gpt-4o',
          category: a.category,
          visibility: AgentVisibility.MARKETPLACE,
          governance: {
            status: AgentGovernanceStatus.PUBLISHED,
            isOfficial,
          },
          is_promoted: isOfficial,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });

    // Create public VIEW permission so all users can see this agent
    await AclEntry.create({
      principalType: 'public',
      resourceType: 'agent',
      resourceId: agent._id,
      permBits: 1, // VIEW
      grantedBy: authorId,
    });

    created++;
  }

  console.log(`Done — created ${created} agents, skipped ${skipped} (already exist).`);
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
