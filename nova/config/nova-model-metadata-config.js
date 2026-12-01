const NOVA_MODEL_METADATA = [
  {
    modelKey: 'gpt-6.1-terra',
    displayNameEn: 'Everyday Nova',
    displayNameFr: 'Nova au quotidien',
    descriptionEn: 'For everyday writing, analysis and visual work. Balances speed and capability.',
    descriptionFr:
      'Pour la rédaction, l’analyse et les tâches visuelles au quotidien. Allie rapidité et polyvalence.',
  },
  {
    modelKey: 'gpt-6-luna',
    displayNameEn: 'Quick Tasks',
    displayNameFr: 'Tâches rapides',
    descriptionEn:
      'Best for most chats, drafting, summaries and straightforward tasks. Fast and efficient.',
    descriptionFr:
      'Le meilleur choix pour la plupart des conversations, la rédaction, les résumés et les tâches simples. Rapide et efficace.',
  },
  {
    modelKey: 'gpt-6.1-sol',
    displayNameEn: 'Complex Work',
    displayNameFr: 'Travail complexe',
    descriptionEn:
      'For complex analysis, coding and specialised work that needs deeper reasoning. Uses more resources than Everyday Nova.',
    descriptionFr:
      'Pour les analyses complexes, le code et les travaux spécialisés qui nécessitent un raisonnement approfondi. Utilise plus de ressources que Nova au quotidien.',
  },
];

function getMissingDisplayNames(existing, desired) {
  const update = {};
  if (!existing?.displayNameEn?.trim()) {
    update.displayNameEn = desired.displayNameEn;
  }
  if (!existing?.displayNameFr?.trim()) {
    update.displayNameFr = desired.displayNameFr;
  }
  return update;
}

module.exports = { NOVA_MODEL_METADATA, getMissingDisplayNames };
