const ITEMS = [
  {
    id: 'inbrief-adm-2026-10',
    title: {
      en: 'Automated decision-making directive update',
      fr: 'Mise à jour de la Directive sur la prise de décisions automatisée',
    },
    summary: {
      en: 'Review upcoming requirements that may affect digital policy and AI governance work.',
      fr: "Examinez les exigences à venir susceptibles d'influencer les politiques numériques et la gouvernance de l'IA.",
    },
    category: { en: 'Policy', fr: 'Politique' },
  },
  {
    id: 'inbrief-pay-2026-09',
    title: {
      en: 'Pay system modernization: manager readiness',
      fr: 'Modernisation du système de paye : préparation des gestionnaires',
    },
    summary: {
      en: 'A short readiness checklist is available for managers and their teams.',
      fr: 'Une courte liste de préparation est offerte aux gestionnaires et à leurs équipes.',
    },
    category: { en: 'People', fr: 'Personnes' },
  },
  {
    id: 'inbrief-estimates-2026',
    title: {
      en: 'Supplementary Estimates update',
      fr: 'Mise à jour du Budget supplémentaire des dépenses',
    },
    summary: {
      en: 'New tabling information may be relevant to current financial planning work.',
      fr: 'Les nouveaux renseignements déposés pourraient être pertinents pour les travaux de planification financière en cours.',
    },
    category: { en: 'Finance', fr: 'Finances' },
  },
];

function getInBriefCandidates(now = new Date()) {
  return ITEMS.map((item) => ({ ...item, publishedAt: now, isMock: true }));
}

module.exports = { getInBriefCandidates };
