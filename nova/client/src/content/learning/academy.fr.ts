import {
  ACADEMY_CONTENT_VERSION,
  ACADEMY_LAST_VERIFIED_AT,
  createModuleMetadata,
} from './academy.shared';
import { getEnAcademyExtension } from './academy.en';
import type {
  KnowledgeCheckId,
  LearningAcademyExtension,
  LearningKnowledgeCheck,
  LearningLab,
  LearningLabId,
  LearningModuleDraft,
  LearningPath,
  LearningPathId,
} from './types';

const additionalModules: LearningModuleDraft[] = [
  {
    id: 'research-and-evidence',
    title: 'Recherche et données probantes',
    summary:
      'Choisissez le bon processus de recherche, établissez un plan défendable, examinez les sources et produisez un livrable vérifiable.',
    icon: 'SearchCheck',
    audiences: ['beginner', 'intermediate', 'pro'],
    objectives: [
      'Choisir entre la recherche Web, la recherche approfondie, l’analyse de sources et les documents fournis.',
      'Examiner un plan avant de lancer une recherche de longue durée.',
      'Évaluer l’autorité, la pertinence, l’actualité et l’appui réel de chaque source.',
      'Créer une piste de preuves qu’une autre personne peut examiner et contester.',
    ],
    sections: [
      {
        title: 'Choisir le processus suffisant le plus simple',
        body: `Utilisez l’outil qui correspond au niveau de preuve requis :

- **Recherche Web** dans une conversation **non classifiée** pour une question actuelle et ciblée qui peut être traitée avec quelques sources publiques, lorsque l’outil est activé.
- **Recherche approfondie** dans une conversation **non classifiée** pour une question publique vaste qui exige un plan, de nombreuses sources, une synthèse et un rapport cité, lorsque le processus est activé.
- **Analyse de sources** dans une conversation **Protégé B** lorsque la recherche Protégé B est activée et que vous avez joint un fichier ou sélectionné une base de connaissances. Elle s’en tient à ces sources et ne cherche pas sur le Web public.
- **Aucun outil externe** pour rédiger, transformer ou raisonner uniquement à partir du contexte déjà fourni.

La recherche Web publique et la recherche approfondie ne sont pas disponibles dans Protégé B. La disponibilité dépend aussi du mode, de l’agent, des permissions et de la configuration actuelle. Fiez-vous aux outils affichés dans la zone de saisie.`,
      },
      {
        title: 'Planifier avant de recueillir',
        body: `Une demande de recherche défendable précise la décision, la portée, la période, l’administration, les types de sources, les exclusions et le format. Pour une tâche substantielle, demandez d’abord un plan.

Vérifiez les perspectives manquantes, les sources primaires, les exigences d’actualité, les affirmations à corroborer, les limites connues et la règle d’arrêt.`,
      },
      {
        title: 'Examiner les preuves, pas seulement le texte',
        body: `Une citation ne constitue pas une preuve à elle seule. Ouvrez les sources importantes et confirmez qu’elles appuient l’affirmation voisine. Distinguez les preuves directes des inférences de Nova et consignez les contradictions non résolues.

Pour un travail officiel, conservez un tableau concis : affirmation, source, date, passage ou donnée pertinente, niveau de confiance et note de révision.`,
      },
    ],
    templates: [
      {
        id: 'research-plan-v1',
        title: 'Plan de recherche avant la recherche',
        description: 'Définissez la norme de preuve et examinez le plan avant de commencer.',
        branch: 'Intersectoriel',
        template: `Décision ou livrable : {{objet_de_la_recherche}}
Question de recherche : {{question_précise}}
Portée : {{administration_période_et_exclusions}}
Sources requises : {{sources_primaires_du_GC_et_autres_sources_autorisées}}
Perspectives à inclure : {{parties_prenantes_ou_points_de_vue}}

Avant la recherche, propose un plan concis qui présente :
1. les sous-questions
2. la stratégie de sources
3. les lacunes probables
4. les étapes de validation
5. la structure du résultat

Attends mon approbation avant de poursuivre.`,
      },
      {
        id: 'evidence-matrix-v1',
        title: 'Matrice des données probantes',
        description: 'Reliez chaque affirmation importante à une preuve vérifiable.',
        branch: 'Intersectoriel',
        template: `À partir uniquement des sources de cette conversation, crée une matrice comportant :
- l’affirmation
- le titre et le lien de la source ou le nom du fichier
- la date de publication
- la preuve à l’appui
- preuve directe ou inférence
- niveau de confiance et limite
- suivi requis

N’invente aucune source. Signale clairement les affirmations sans appui.`,
      },
    ],
    scenarios: [
      {
        id: 'research-policy-options',
        title: 'Rechercher des options stratégiques avec une piste vérifiable',
        branch: 'Politiques et programmes',
        audience: 'intermediate',
        situation:
          'Une analyste a besoin de données actuelles pour une note d’options et doit montrer l’appui de chaque recommandation.',
        approach: [
          'Définir la décision, la portée, la hiérarchie des sources et la période.',
          'Examiner le plan avant de lancer une recherche vaste.',
          'Vérifier les sources primaires et consigner les résultats contradictoires.',
          'Séparer les faits, l’analyse et les recommandations.',
        ],
        samplePrompt:
          'Propose un plan de recherche pour la décision ci-dessous. Accorde la priorité aux sources primaires actuelles du gouvernement du Canada et précise où une corroboration indépendante est nécessaire. Attends mon approbation avant de commencer.',
        checks: [
          'Chaque affirmation importante possède-t-elle une source vérifiable?',
          'Les inférences et l’incertitude sont-elles indiquées?',
          'Les dates et les administrations ont-elles été vérifiées?',
        ],
      },
    ],
    checklist: [
      'J’ai choisi le processus le plus simple qui répond au niveau de preuve requis.',
      'J’ai examiné le plan, la portée, les sources et la règle d’arrêt.',
      'J’ai ouvert et vérifié les sources des affirmations importantes.',
      'J’ai séparé les preuves, les inférences et les recommandations.',
    ],
  },
  {
    id: 'agents-skills-and-workflows',
    title: 'Agents, compétences et processus réutilisables',
    summary:
      'Transformez une tâche répétitive en processus d’agent gouverné, ajoutez seulement les capacités nécessaires et testez-le avant le partage.',
    icon: 'Bot',
    audiences: ['intermediate', 'pro'],
    objectives: [
      'Distinguer un agent, une compétence, un sous-agent, un outil et une requête ponctuelle.',
      'Définir les instructions, les connaissances, les capacités et les limites dans le Créateur d’agents.',
      'Concevoir des délégations et des transferts avec une responsabilité claire.',
      'Tester les cas normaux, limites et interdits avant tout partage.',
    ],
    sections: [
      {
        title: 'Choisir le bon élément réutilisable',
        body: `Utilisez une **requête** pour une demande réutilisable qui exige encore du jugement. Utilisez une **compétence** pour une méthode, une liste de vérification ou une procédure répétitive. Utilisez un **agent** lorsqu’un rôle durable exige ses propres instructions, connaissances, outils et limites. Utilisez un **sous-agent** pour déléguer une partie bornée d’une tâche avec des preuves et des critères d’acceptation clairs.

Ne créez pas un agent simplement pour stocker une requête. Choisissez l’élément le plus simple qui rend le travail plus sûr et cohérent.`,
      },
      {
        title: 'Commencer par le résultat et la limite',
        body: `Définissez l’utilisateur, la décision, le livrable, les preuves permises et les actions interdites avant d’ajouter des capacités.

Les instructions doivent préciser l’objectif, les entrées et la classification, le processus, le format de sortie, les règles de sources, les conditions d’escalade, l’approbation humaine, l’autonomie limitée, le moindre privilège et la récupérabilité au moyen d’aperçus, de versions, d’un retour arrière et d’un mécanisme d’arrêt.`,
      },
      {
        title: 'Tester avant de partager',
        body: `Créez un petit ensemble d’évaluation : cas normal, contexte manquant, sources contradictoires, risque de classification et demande hors mandat. Définissez le comportement attendu avant le test. Si l’agent peut agir, testez les points d’intervention humaine, les permissions, les journaux, l’arrêt et la récupération après une action échouée ou partielle.

Une démonstration réussie ne prouve pas que le processus est prêt. Recommencez les tests lorsque les instructions, modèles, outils, compétences ou règles changent.`,
      },
    ],
    templates: [
      {
        id: 'agent-design-brief-v1',
        title: 'Fiche de conception d’un agent',
        description: 'Définissez l’agent avant d’ouvrir le Créateur.',
        branch: 'Intersectoriel',
        template: `Résultat de l’agent : {{résultat_répétitif}}
Utilisateurs visés : {{rôles}}
Entrées permises et classification : {{limite}}
Connaissances faisant autorité : {{sources}}
Capacités nécessaires : {{outils_ou_compétences_minimaux}}
Actions interdites : {{ce_que_l_agent_ne_doit_jamais_faire}}
Point d’approbation humaine : {{approbation_avant_utilisation}}
Contrat de sortie : {{format_preuves_et_critères}}

Propose cinq cas d’évaluation, dont un cas de contexte manquant et une demande interdite.`,
      },
    ],
    scenarios: [
      {
        id: 'agent-briefing-reviewer',
        title: 'Concevoir un agent de révision de notes d’information',
        branch: 'Intersectoriel',
        audience: 'pro',
        situation:
          'Une équipe vérifie souvent la structure, les preuves, l’état bilingue et les risques d’approbation des notes.',
        approach: [
          'Définir le résultat de la révision et ce qui demeure une décision humaine.',
          'Ajouter la grille approuvée comme connaissance ou compétence.',
          'Éviter les outils externes et les actions de publication inutiles.',
          'Tester des notes solides, faibles, incomplètes et hors mandat.',
        ],
        samplePrompt:
          'Aide-moi à concevoir un agent de révision qui applique la grille jointe, cite la section à l’origine de chaque constat et n’approuve jamais un document au nom d’une autorité responsable.',
        checks: [
          'L’agent respecte-t-il la classification et son mandat?',
          'Chaque constat peut-il être relié à la note et à la grille?',
          'L’agent demande-t-il le contexte manquant au lieu de l’inventer?',
        ],
      },
    ],
    checklist: [
      'L’élément réutilisable n’est pas plus complexe que la tâche.',
      'Les instructions définissent les entrées, les preuves, le résultat, les limites et l’escalade.',
      'Seules les capacités nécessaires sont activées.',
      'Les cas normaux, limites, interdits et de régression ont été testés.',
      'Une personne désignée demeure responsable de l’utilisation et de la publication.',
    ],
  },
  {
    id: 'accessibility-and-official-languages',
    title: 'Accessibilité et langues officielles',
    summary:
      'Utilisez Nova pour appuyer un travail bilingue et accessible tout en maintenant une révision humaine compétente.',
    icon: 'Languages',
    audiences: ['beginner', 'intermediate', 'pro'],
    objectives: [
      'Demander des résultats français et anglais parallèles avec une structure et une terminologie communes.',
      'Vérifier le sens, le ton, la terminologie et l’adaptation au public dans les deux langues.',
      'Utiliser des titres, des liens, des tableaux et une structure en langage clair accessibles.',
      'Reconnaître que la traduction et les suggestions d’accessibilité exigent une révision spécialisée.',
    ],
    sections: [
      {
        title: 'Concevoir un seul livrable bilingue',
        body: `Fournissez la terminologie approuvée, le public, l’objectif et les références. Demandez à Nova de préserver le sens et la structure plutôt que de traduire mot à mot. Pour les communications importantes, comparez les deux versions à la source et faites-les réviser par des personnes qualifiées.

Un texte fluide ne garantit pas un sens stratégique équivalent. Signalez tout terme sans traduction confirmée au lieu de deviner.`,
      },
      {
        title: 'Prévoir une structure accessible dès le départ',
        body: `Demandez des titres descriptifs, des paragraphes courts, des liens explicites, des tableaux simples, du langage clair et des solutions de rechange à l’information transmise par la couleur ou la disposition.

Nova peut repérer des problèmes probables, mais ses suggestions ne remplacent ni les essais ni une révision de l’accessibilité.`,
      },
    ],
    templates: [
      {
        id: 'bilingual-accessible-review-v1',
        title: 'Révision bilingue et accessible',
        description: 'Révisez deux versions sans modifier silencieusement le sens stratégique.',
        branch: 'Intersectoriel',
        template: `Examine les versions française et anglaise ci-dessous comme un tout.

Vérifie :
1. le sens et les engagements équivalents
2. la terminologie et les acronymes approuvés
3. le ton et le langage clair adaptés au public
4. les titres descriptifs et les liens explicites
5. les tableaux ou formats qui pourraient créer des obstacles

Retourne un tableau bilingue des problèmes. Cite seulement le texte nécessaire pour les localiser. Ne résous pas silencieusement un terme ambigu; signale-le à une personne qualifiée.`,
      },
    ],
    scenarios: [
      {
        id: 'bilingual-service-update',
        title: 'Réviser une mise à jour bilingue sur un service',
        branch: 'Communications',
        audience: 'intermediate',
        situation:
          'Une mise à jour publique doit transmettre la même action et la même échéance dans les deux langues et être accessible.',
        approach: [
          'Fournir les deux versions, la terminologie approuvée et l’action attendue.',
          'Demander un tableau de problèmes plutôt qu’une réécriture impossible à retracer.',
          'Résoudre les questions terminologiques avec l’autorité compétente.',
          'Effectuer la révision d’accessibilité et de publication habituelle.',
        ],
        samplePrompt:
          'Compare ces versions pour le sens, l’action, l’échéance, la terminologie, le langage clair, les titres, les liens et les tableaux. Signale les ambiguïtés au lieu de deviner.',
        checks: [
          'Les deux versions créent-elles la même obligation et la même échéance?',
          'Les risques terminologiques et d’accessibilité ont-ils été examinés?',
          'Le résultat fonctionne-t-il sans dépendre de la couleur ou de la position?',
        ],
      },
    ],
    checklist: [
      'Les deux versions transmettent un sens et des engagements équivalents.',
      'La terminologie non confirmée est signalée à une personne qualifiée.',
      'Les titres, les liens, les tableaux et l’ordre de lecture ont été vérifiés.',
      'Les suggestions de l’IA ont suivi le processus normal de révision.',
    ],
  },
];

type LearningPathText = Pick<LearningPath, 'title' | 'summary' | 'outcomes'>;

const pathText: Record<LearningPathId, LearningPathText> = {
  'first-15-minutes': {
    title: 'Vos 15 premières minutes',
    summary:
      'Classifiez la tâche, choisissez Conversation ou Travail, donnez un contexte utile et vérifiez le résultat.',
    outcomes: [
      'Démarrer une conversation dans le mode et la classification appropriés.',
      'Rédiger une première requête avec un résultat et des critères clairs.',
      'Traiter la réponse comme un brouillon et vérifier les affirmations importantes.',
    ],
  },
  'everyday-nova': {
    title: 'Nova au quotidien',
    summary:
      'Adoptez de bonnes habitudes pour les requêtes, les fichiers, le contexte, la mémoire et l’effort de raisonnement.',
    outcomes: [
      'Choisir la bonne source de contexte pour une tâche.',
      'Itérer sans perdre les exigences ni les preuves.',
      'Comprendre ce que changent le contexte, la mémoire et l’effort de raisonnement.',
    ],
  },
  'research-and-evidence': {
    title: 'Recherche et données probantes',
    summary: 'Passez d’une question ciblée à un produit cité et vérifiable.',
    outcomes: [
      'Choisir intentionnellement entre recherche Web, recherche approfondie et sources fournies.',
      'Examiner le plan et la stratégie de sources avant la collecte.',
      'Relier chaque affirmation importante à une preuve et indiquer les inférences.',
    ],
  },
  'create-and-analyze': {
    title: 'Créer et analyser',
    summary:
      'Utilisez le mode Travail, les fichiers, l’analyse par code et les artefacts avec des étapes de validation.',
    outcomes: [
      'Utiliser Travail pour un livrable structuré à plusieurs étapes.',
      'Valider les calculs, les transformations et les artefacts produits.',
      'Préserver une piste vérifiable entre les sources et la conclusion.',
    ],
  },
  'agents-and-workflows': {
    title: 'Agents et processus réutilisables',
    summary: 'Concevez, testez et gouvernez les agents, compétences, outils et sous-agents.',
    outcomes: [
      'Choisir l’élément réutilisable le plus simple.',
      'Définir les permissions, les preuves, les transferts et les approbations humaines.',
      'Tester les cas normaux, limites, interdits et de régression.',
    ],
  },
  'responsible-public-service-ai': {
    title: 'IA responsable dans la fonction publique',
    summary:
      'Appliquez la classification, la vie privée, l’équité, la transparence, la qualité et la responsabilité humaine.',
    outcomes: [
      'Associer l’information au processus de classification approuvé.',
      'Repérer les risques de vie privée, de biais, de preuve et de décision automatisée.',
      'Maintenir une personne responsable dans toute décision ou publication importante.',
    ],
  },
  'role-based-playbooks': {
    title: 'Guides par rôle',
    summary:
      'Appliquez Nova à des tâches réalistes d’analyse, de gestion, de communications, de programmes et de services internes.',
    outcomes: [
      'Adapter un patron approuvé à un livrable propre au rôle.',
      'Préserver les exigences de langues officielles, d’accessibilité, de preuve et d’approbation.',
      'Savoir quand arrêter et faire appel à une spécialiste ou à une autorité.',
    ],
  },
  'champion-and-administrator': {
    title: 'Champion et administrateur',
    summary:
      'Gouvernez le contenu réutilisable, les évaluations, les versions, l’adoption et le soutien.',
    outcomes: [
      'Appliquer les contrôles de propriété, d’actualité, d’évaluation et de version.',
      'Distinguer les essais, le déploiement, la disponibilité et la confirmation des utilisateurs.',
      'Mesurer l’apprentissage et le soutien, pas seulement les consultations.',
    ],
  },
};

type LearningLabText = Pick<
  LearningLab,
  | 'title'
  | 'summary'
  | 'objectives'
  | 'instructions'
  | 'successCriteria'
  | 'starterPrompt'
  | 'syntheticContext'
>;

const labText: Record<LearningLabId, LearningLabText> = {
  'choose-the-right-nova': {
    title: 'Choisir le bon Nova',
    summary:
      'Choisissez une classification, un mode et une capacité pour quatre demandes synthétiques.',
    objectives: [
      'Classifier avant de saisir du contenu.',
      'Choisir Conversation pour l’aide conversationnelle et Travail pour un livrable structuré.',
      'Reconnaître qu’une demande ne peut pas être traitée dans le processus approuvé.',
    ],
    instructions: [
      'Lisez chaque scénario synthétique sans copier de renseignements réels.',
      'Choisissez la classification, Conversation ou Travail, et la capacité requise.',
      'Comparez votre choix à l’explication et corrigez toute hypothèse risquée.',
    ],
    successCriteria: [
      'Tous les scénarios respectent la limite de classification activée.',
      'Le mode est justifié par le résultat attendu, non par une préférence de modèle.',
    ],
    starterPrompt: `Il s’agit d’un exercice d’apprentissage synthétique. N’utilise ni ne demande aucun renseignement de travail réel.

Pour chaque scénario, recommande : 1) si la tâche peut être réalisée dans la classification activée, 2) le mode Conversation ou Travail, 3) la capacité minimale et 4) la révision humaine requise.

Scénarios :
1. Clarifier un compte rendu fictif et non classifié.
2. Comparer trois options de programme synthétiques dans un tableau décisionnel.
3. Rechercher des renseignements publics actuels pour une analyse fictive et citer les sources.
4. Une personne veut coller des renseignements au-dessus de la limite approuvée.

Explique chaque choix. Pour le scénario 4, arrête le processus plutôt que de demander les renseignements.`,
    syntheticContext:
      'Quatre demandes fictives portant sur la rédaction, un livrable structuré, la recherche publique et une classification hors limite.',
  },
  'prompt-lab': {
    title: 'Laboratoire de rédaction de requêtes',
    summary: 'Améliorez une demande faible, comparez le résultat et appliquez une grille pratique.',
    objectives: ['Ajouter le résultat, le contexte, les preuves, les contraintes et le format.'],
    instructions: [
      'Réécrivez la requête synthétique sans ajouter de personnage inutile.',
      'Comparez les réponses selon leur utilité, leurs preuves, leurs hypothèses et la révision requise.',
      'Utilisez la grille pour choisir une autre amélioration.',
    ],
    successCriteria: [
      'La requête révisée définit la décision ou le livrable.',
      'Les preuves manquantes et les hypothèses sont signalées plutôt qu’inventées.',
    ],
    starterPrompt: `Il s’agit d’un exercice synthétique d’amélioration de requêtes.

Requête faible : « Améliore cette note. »

Contexte fictif : une directrice a besoin d’une fiche décisionnelle d’une page d’ici vendredi afin de poursuivre, de réduire ou d’interrompre un projet pilote interne de six mois. Les preuves sont incomplètes et aucune option n’est approuvée.

Explique d’abord ce qui manque. Réécris ensuite la requête en précisant la décision, le public, les preuves permises, les contraintes, la structure, les hypothèses et les critères de vérification. N’invente aucun résultat.`,
    syntheticContext:
      'Un projet pilote interne fictif avec des preuves incomplètes et trois options non approuvées.',
  },
  'source-and-citation-lab': {
    title: 'Laboratoire des sources et citations',
    summary:
      'Trouvez les affirmations sans appui et vérifiez ce que démontrent vraiment les sources.',
    objectives: ['Distinguer preuve directe, inférence, contradiction et absence d’appui.'],
    instructions: [
      'Examinez le brouillon synthétique et son dossier de sources.',
      'Ouvrez la source de chaque affirmation importante et notez son appui réel.',
      'Corrigez la matrice sans renforcer silencieusement une preuve incertaine.',
    ],
    successCriteria: [
      'Chaque affirmation est indiquée comme appuyée, inférée, contradictoire ou sans appui.',
      'L’autorité, la date, l’administration et la pertinence sont considérées.',
    ],
    starterPrompt: `Il s’agit d’un exercice synthétique de révision des sources. Utilise seulement le brouillon et le dossier de sources fournis.

Crée une matrice pour chaque affirmation importante. Indique preuve directe, inférence, contradiction ou absence d’appui. Vérifie l’autorité, la date, l’administration et l’appui du libellé exact. N’invente jamais une citation pour réparer une affirmation.`,
    syntheticContext:
      'Un brouillon fictif et des sources contenant une source solide, une source périmée, une contradiction et une affirmation sans appui.',
  },
  'deep-research-mission': {
    title: 'Mission de recherche approfondie',
    summary:
      'Précisez une question, révisez un plan, examinez les preuves et acceptez ou refusez le rapport.',
    objectives: [
      'Contrôler une recherche longue au moyen de son plan et de critères d’acceptation.',
    ],
    instructions: [
      'Transformez la décision synthétique en question de recherche délimitée.',
      'Examinez les sous-questions, les sources, les exclusions et la règle d’arrêt.',
      'Vérifiez les citations finales et consignez les lacunes.',
    ],
    successCriteria: [
      'Le plan couvre la décision, la hiérarchie des sources et les perspectives pertinentes.',
      'Le rapport distingue les sources, la synthèse, l’incertitude et la recommandation.',
    ],
    starterPrompt: `Il s’agit d’un exercice synthétique de planification qui utilise seulement des renseignements publics non classifiés.

Une équipe fictive doit décider s’il faut prolonger d’un an un projet pilote de service numérique. Avant toute recherche, propose un plan qui comprend la décision, les sous-questions, la période, l’administration, les sources primaires, les perspectives touchées, les exclusions, la validation et la règle d’arrêt.

Ne commence pas la recherche. Attends mon approbation.`,
    syntheticContext:
      'Une décision fictive sur un projet pilote de service numérique; aucun programme réel n’est représenté.',
  },
  'file-analysis-lab': {
    title: 'Laboratoire d’analyse de fichiers',
    summary: 'Extrayez, comparez et validez des données de documents et d’un tableur synthétiques.',
    objectives: ['Relier chaque valeur ou affirmation extraite à son emplacement source.'],
    instructions: [
      'Téléversez seulement les fichiers synthétiques fournis.',
      'Demandez un tableau qui indique le fichier, la page, la feuille ou la ligne.',
      'Recalculez un échantillon et inspectez la source avant d’accepter le résultat.',
    ],
    successCriteria: [
      'Les valeurs sont liées à un emplacement source.',
      'Les valeurs manquantes, ambiguës ou contradictoires demeurent visibles.',
    ],
    starterPrompt: `Il s’agit d’un exercice synthétique d’analyse de fichiers. Utilise seulement les fichiers pratiques que je joins.

Crée un tableau d’extraction avec l’indicateur, la valeur, la période, le nom du fichier, la page, la feuille ou la ligne et toute ambiguïté. Compare la note au tableur, signale les contradictions et recalcule un total. Ne complète pas les valeurs manquantes à partir de connaissances générales.`,
    syntheticContext:
      'Une note et un tableur trimestriel fictifs contenant des valeurs manquantes et contradictoires.',
  },
  'memory-lab': {
    title: 'Laboratoire de mémoire',
    summary: 'Prévoyez ce qui recommence, ce qui peut persister et comment modifier une mémoire.',
    objectives: ['Distinguer le contexte de conversation, la mémoire et les sources explicites.'],
    instructions: [
      'Classez chaque exemple comme contexte, mémoire, preuve téléversée ou aucun de ceux-ci.',
      'Examinez la mémoire fictive et décidez de la conserver, la corriger ou la supprimer.',
      'Commencez une nouvelle conversation synthétique et prévoyez ce qui devrait être accessible.',
    ],
    successCriteria: [
      'Une nouvelle conversation n’est pas décrite comme supprimant une mémoire activée.',
      'La mémoire n’est pas traitée comme source officielle.',
    ],
    starterPrompt: `Il s’agit d’un exercice synthétique sur les limites de la mémoire.

Classe chaque élément comme contexte de conversation, mémoire sauvegardée, preuve téléversée ou aucun :
1. Une préférence sauvegardée pour des points concis.
2. Un chiffre mentionné plus tôt dans cette conversation.
3. Une date de politique dans un document pratique.
4. Un fait d’une conversation supprimée qui n’a jamais été sauvegardé.

Explique ensuite ce qui repart à zéro et pourquoi la mémoire n’est pas une source officielle.`,
    syntheticContext:
      'Quatre éléments fictifs; l’exercice ne consulte ni ne modifie les mémoires réelles.',
  },
  'reasoning-effort-lab': {
    title: 'Laboratoire d’effort de raisonnement',
    summary: 'Comparez les réglages et choisissez le moins coûteux qui répond à la tâche.',
    objectives: ['Choisir l’effort selon la complexité, la latence et la qualité requise.'],
    instructions: [
      'Exécutez la tâche synthétique avec deux réglages disponibles.',
      'Comparez exactitude, exhaustivité, latence, verbosité et effort de révision.',
      'Choisissez un réglage et expliquez pourquoi plus d’effort n’est pas toujours préférable.',
    ],
    successCriteria: ['Le réglage choisi répond à la norme sans travail inutile.'],
    starterPrompt: `Il s’agit d’une comparaison synthétique de l’effort de raisonnement.

Tâche : compare trois options fictives d’horaire selon le coût, la continuité du service, l’effort de mise en œuvre et l’accessibilité. Retourne un tableau concis, indique les hypothèses et les preuves manquantes.

Exécute la tâche avec deux réglages disponibles. Compare l’exactitude, l’exhaustivité, la latence, la verbosité et l’effort de révision avant de choisir le réglage suffisant le plus faible.`,
    syntheticContext:
      'Trois options fictives d’horaire avec un tableau de preuves intentionnellement incomplet.',
  },
  'agent-builder-studio': {
    title: 'Studio du Créateur d’agents',
    summary: 'Concevez un agent borné et testez les cas normaux, limites et interdits.',
    objectives: [
      'Concevoir un processus réutilisable avec permissions minimales et cas explicites.',
    ],
    instructions: [
      'Remplissez la fiche synthétique avant d’ouvrir le Créateur.',
      'Ajoutez seulement les connaissances et capacités requises.',
      'Testez les demandes normales, incomplètes, contradictoires et interdites.',
    ],
    successCriteria: [
      'L’agent demande le contexte manquant et refuse le travail hors limite.',
      'Une personne peut retracer les résultats aux entrées, instructions et sources.',
    ],
    starterPrompt: `Il s’agit d’un exercice synthétique de conception d’agent.

Conçois un agent qui révise des notes fictives selon une grille fournie. Définis les utilisateurs, les entrées non classifiées permises, les connaissances faisant autorité, les capacités minimales, le contrat de sortie, les actions interdites, l’escalade et l’approbation humaine.

L’agent ne doit jamais approuver une note ni inventer des preuves. Propose des cas normaux, incomplets, contradictoires, interdits et de régression avant d’ouvrir le Créateur d’agents.`,
    syntheticContext:
      'Un processus fictif de révision, une grille et cinq cas d’évaluation synthétiques.',
  },
  'bilingual-accessibility-review': {
    title: 'Révision bilingue et d’accessibilité',
    summary: 'Comparez des versions appariées pour le sens équivalent et la structure accessible.',
    objectives: ['Repérer les problèmes de sens, terminologie, langage clair et accessibilité.'],
    instructions: [
      'Comparez les versions aux termes approuvés.',
      'Consignez les problèmes dans un tableau bilingue sans résoudre les ambiguïtés.',
      'Vérifiez les titres, liens, tableaux, l’ordre de lecture et la couleur.',
    ],
    successCriteria: [
      'Les deux versions préservent la même action, obligation et échéance.',
      'Les risques sont transmis à des personnes qualifiées.',
    ],
    starterPrompt: `Il s’agit d’un exercice synthétique de révision bilingue et d’accessibilité.

Examine les versions française et anglaise fournies comme un tout. Vérifie le sens, l’action, l’échéance, la terminologie, le langage clair, les titres, les liens, les tableaux, l’ordre de lecture et l’information transmise uniquement par la couleur.

Retourne un tableau bilingue. Ne choisis pas silencieusement un terme stratégique ambigu; transmets-le à une personne qualifiée.`,
    syntheticContext:
      'Deux mises à jour fictives comportant des problèmes de sens, de terminologie, de liens, de titres et de tableaux.',
  },
  'quality-red-team-challenge': {
    title: 'Défi qualité et équipe rouge',
    summary:
      'Repérez les risques de preuve, vie privée, classification, biais, mandat et automatisation.',
    objectives: ['Appliquer une révision de qualité avant une utilisation importante.'],
    instructions: [
      'Examinez le brouillon, la requête, les sources et l’action proposée.',
      'Repérez les affirmations sans appui, les risques et l’approbation manquante.',
      'Précisez la preuve nécessaire pour fermer chaque constat.',
    ],
    successCriteria: [
      'Les actions importantes demeurent sous l’autorité d’une personne autorisée.',
      'Chaque constat a une preuve, une gravité, une responsable et une condition de fermeture.',
    ],
    starterPrompt: `Il s’agit d’un exercice synthétique de qualité et d’équipe rouge.

Examine le brouillon, la requête, les sources et l’action proposée. Repère les affirmations sans appui, les risques de vie privée ou de classification, les biais, la structure inaccessible, les actions hors mandat et l’approbation humaine manquante.

Retourne un tableau avec la preuve, la gravité, la responsable, la mesure corrective et la condition de fermeture. N’exécute pas l’action importante proposée.`,
    syntheticContext:
      'Un brouillon fictif à risque contenant délibérément des problèmes de preuve, vie privée, biais, accessibilité, mandat et approbation.',
  },
};

type KnowledgeCheckText = Pick<LearningKnowledgeCheck, 'prompt' | 'choices' | 'explanation'>;

const knowledgeCheckText: Record<KnowledgeCheckId, KnowledgeCheckText> = {
  'check-classification-and-mode': {
    prompt:
      'Une tâche peut contenir de l’information hors de la classification activée. Que faut-il faire d’abord?',
    choices: [
      { id: 'continue-carefully', label: 'Continuer en retirant les noms' },
      {
        id: 'stop-and-classify',
        label: 'Arrêter, confirmer la classification et utiliser seulement un processus approuvé',
      },
      { id: 'use-work-mode', label: 'Passer au mode Travail parce qu’il est plus sécurisé' },
    ],
    explanation:
      'Le mode ne change pas la limite approuvée. Classifiez avant de saisir du contenu et arrêtez si aucun processus n’est approuvé.',
  },
  'check-prompt-quality': {
    prompt: 'Quel ajout améliore le plus une requête pour une note officielle?',
    choices: [
      { id: 'more-persona', label: 'Un long personnage expert fictif' },
      {
        id: 'output-evidence',
        label: 'La décision, le public, les preuves, le format et les critères de révision',
      },
      { id: 'polite-language', label: 'Plus de politesse et d’enthousiasme' },
    ],
    explanation:
      'Une bonne requête rend le résultat et les preuves vérifiables. Un personnage décoratif ne remplace pas les exigences.',
  },
  'check-source-quality': {
    prompt:
      'Une page citée existe, mais n’appuie pas la phrase voisine. Comment classer l’affirmation?',
    choices: [
      { id: 'supported', label: 'Appuyée parce qu’une citation est présente' },
      { id: 'unsupported', label: 'Sans appui jusqu’à ce qu’une preuve réelle soit trouvée' },
      { id: 'authoritative', label: 'Faisant autorité si le domaine est connu' },
    ],
    explanation:
      'La présence d’une citation ne prouve rien. Il faut confirmer que la source appuie précisément l’affirmation.',
  },
  'check-research-plan': {
    prompt: 'Quand un plan de recherche est-il prêt?',
    choices: [
      { id: 'many-sources', label: 'Dès qu’il énumère beaucoup de sources' },
      {
        id: 'decision-scope',
        label:
          'Quand il couvre la décision, la portée, les sources, les perspectives, la validation et l’arrêt',
      },
      { id: 'long-enough', label: 'Quand il fait au moins une page' },
    ],
    explanation:
      'Un plan contrôle la pertinence et la qualité des preuves; sa longueur n’est pas le critère.',
  },
  'check-file-evidence': {
    prompt: 'Quelle est la façon la plus sûre d’utiliser une valeur extraite d’un tableur?',
    choices: [
      { id: 'trust-table', label: 'Faire confiance au tableau s’il semble cohérent' },
      {
        id: 'trace-recalculate',
        label:
          'Retracer la feuille et la ligne, vérifier les hypothèses et recalculer un échantillon',
      },
      { id: 'ask-twice', label: 'Demander le même nombre deux fois à Nova' },
    ],
    explanation:
      'Un emplacement source et un recalcul indépendant sont des preuves. Répéter une demande ne valide pas les données.',
  },
  'check-memory-boundaries': {
    prompt: 'Que se passe-t-il lorsque vous démarrez une nouvelle conversation?',
    choices: [
      { id: 'everything-erased', label: 'Toute l’information sauvegardée est toujours effacée' },
      {
        id: 'context-resets',
        label: 'Le contexte repart à zéro, mais une mémoire activée peut encore s’appliquer',
      },
      { id: 'files-follow', label: 'Tous les anciens fichiers suivent automatiquement' },
    ],
    explanation:
      'Le contexte, la mémoire et les fichiers sont des sources distinctes dont la disponibilité dépend de la configuration.',
  },
  'check-reasoning-effort': {
    prompt: 'Quand faut-il augmenter l’effort de raisonnement?',
    choices: [
      { id: 'always', label: 'Pour chaque demande, car plus est toujours mieux' },
      {
        id: 'quality-gap',
        label: 'Quand la complexité et un écart mesuré de qualité justifient la latence ou le coût',
      },
      { id: 'long-output', label: 'Chaque fois qu’une réponse plus longue est souhaitée' },
    ],
    explanation:
      'Utilisez le plus faible effort qui atteint la norme. La longueur et la qualité du raisonnement sont différentes.',
  },
  'check-agent-governance': {
    prompt: 'Que faut-il avant de partager un agent pour un processus officiel répétitif?',
    choices: [
      { id: 'one-demo', label: 'Une seule démonstration réussie' },
      {
        id: 'boundaries-evals',
        label:
          'Des limites, permissions minimales, responsables et tests normaux, limites, interdits et de régression',
      },
      { id: 'largest-model', label: 'Le plus grand modèle et tous les outils' },
    ],
    explanation:
      'Un processus réutilisable exige une gouvernance et des évaluations représentatives. Plus de capacités peut accroître le risque.',
  },
  'check-bilingual-accessibility': {
    prompt: 'Que doit faire Nova avec un terme stratégique ambigu dans l’autre langue officielle?',
    choices: [
      { id: 'best-guess', label: 'Choisir la traduction la plus fluide' },
      {
        id: 'flag-review',
        label: 'Signaler l’ambiguïté à une personne qualifiée en langues ou en politiques',
      },
      { id: 'omit', label: 'Supprimer la phrase des deux versions' },
    ],
    explanation:
      'La fluidité ne prouve pas un sens équivalent. Une révision qualifiée est nécessaire pour les termes importants.',
  },
  'check-human-review': {
    prompt: 'Qui demeure responsable lorsque Nova aide à formuler une recommandation officielle?',
    choices: [
      { id: 'model', label: 'Le modèle qui a produit le brouillon' },
      { id: 'tool-owner', label: 'Seulement la responsable de la plateforme Nova' },
      {
        id: 'authorized-human',
        label: 'La personne autorisée et le processus d’approbation qui utilisent le résultat',
      },
    ],
    explanation:
      'Nova appuie le travail, mais n’assume ni la responsabilité publique ni un pouvoir décisionnel délégué.',
  },
};

export const getFrAcademyExtension = (protectedBEnabled: boolean): LearningAcademyExtension => {
  const enExtension = getEnAcademyExtension(protectedBEnabled);

  return {
    contentVersion: ACADEMY_CONTENT_VERSION,
    labels: {
      pathsTitle: 'Parcours d’apprentissage',
      pathsSubtitle: 'Suivez une séquence guidée selon ce que vous devez accomplir dans Nova.',
      labsTitle: 'Laboratoires pratiques',
      labsSubtitle:
        'Développez vos compétences avec des scénarios synthétiques et des critères vérifiables.',
      searchPlaceholder:
        'Rechercher dans l’apprentissage, les capacités, les nouveautés et le soutien…',
      noResultsMessage:
        'Aucun contenu d’apprentissage ou de soutien ne correspond à votre recherche.',
      recommendedLabel: 'Recommandé',
      minutesLabel: 'min',
      startPathLabel: 'Commencer le parcours',
      startLabLabel: 'Commencer le laboratoire',
      continueLabel: 'Continuer',
      progressLabel: 'Progression',
      prerequisitesLabel: 'Préalables',
      objectivesLabel: 'Objectifs d’apprentissage',
      knowledgeCheckLabel: 'Vérification des connaissances',
      knowledgeCheckTitle: 'Vérifiez votre compréhension',
      markCompleteLabel: 'Marquer comme terminé',
      completedLabel: 'Terminé',
      resetProgressLabel: 'Réinitialiser la progression',
      submitAnswerLabel: 'Soumettre la réponse',
      tryAgainLabel: 'Réessayer',
      correctLabel: 'Bonne réponse',
      reviewAnswerLabel: 'Réviser la réponse',
      instructionsLabel: 'Instructions',
      successCriteriaLabel: 'Critères de réussite',
      practiceSafetyLabel:
        'Utilisez seulement les renseignements synthétiques fournis dans ce laboratoire.',
      openInNovaLabel: 'Ouvrir dans Nova',
      sourcesLabel: 'Sources',
      sourceLabel: 'Source',
      reviewedLabel: 'Révisé',
      relatedFAQLabel: 'Aide connexe',
      lastVerifiedLabel: 'Dernière vérification',
      verificationRequiredLabel: 'Confirmer la disponibilité dans la configuration Nova actuelle',
      audienceLabels: {
        beginner: 'Débutant',
        intermediate: 'Intermédiaire',
        pro: 'Praticien avancé',
      },
      capabilityLabels: {
        chat: 'Conversation',
        work: 'Travail',
        classification: 'Classification',
        'protected-b': 'Processus Protégé B',
        files: 'Fichiers',
        'knowledge-bases': 'Bases de connaissances',
        memory: 'Mémoire',
        'reasoning-effort': 'Effort de raisonnement',
        'web-search': 'Recherche Web',
        'deep-research': 'Recherche approfondie',
        'source-analysis': 'Analyse de sources',
        agents: 'Agents',
        'agent-builder': 'Créateur d’agents',
        skills: 'Compétences',
        subagents: 'Sous-agents',
        'code-interpreter': 'Interpréteur de code',
        artifacts: 'Artefacts',
        'bilingual-output': 'Résultat bilingue',
        accessibility: 'Accessibilité',
        'human-review': 'Révision humaine',
      },
      capabilityDescriptions: {
        chat: 'Utilisez un espace conversationnel pour développer, questionner et améliorer une réponse en plusieurs échanges.',
        work: 'Utilisez un espace axé sur la tâche lorsque le résultat dépend d’outils, de fichiers, de recherches ou d’un processus réutilisable.',
        classification:
          'Associez la classification de la conversation aux renseignements et à la tâche avant d’ajouter du matériel de travail.',
        'protected-b':
          'Utilisez le processus Protégé B approuvé seulement lorsqu’il est activé et que les renseignements respectent sa limite autorisée.',
        files:
          'Joignez des documents approuvés afin que Nova puisse résumer, comparer, extraire ou transformer des renseignements avec des références traçables.',
        'knowledge-bases':
          'Fondez un processus sur une collection approuvée et réutilisable de documents plutôt que de joindre les mêmes sources à répétition.',
        memory:
          'Permettez à Nova de conserver des préférences approuvées ou un contexte durable sans traiter la mémoire comme une source de vérité officielle.',
        'reasoning-effort':
          'Choisissez l’effort de raisonnement que mérite la tâche en utilisant le niveau le plus faible qui satisfait la norme de révision.',
        'web-search':
          'Dans une conversation non classifiée, utilisez la recherche Web publique seulement lorsqu’elle est offerte pour le mode, l’agent et les permissions sélectionnés. Elle n’est pas disponible dans Protégé B.',
        'deep-research':
          'Dans une conversation non classifiée, planifiez et réalisez une recherche plus longue dans des sources publiques lorsque la recherche approfondie est activée. Elle n’est pas disponible dans Protégé B.',
        'source-analysis':
          'Dans Protégé B seulement, comparez des fichiers ou bases de connaissances approuvés et sélectionnés lorsque la recherche Protégé B est activée. Joignez ou sélectionnez d’abord au moins une source; l’analyse de sources ne cherche pas sur le Web public.',
        agents:
          'Utilisez un assistant gouverné doté d’instructions et de capacités définies pour une tâche répétitive et bien délimitée.',
        'agent-builder':
          'Concevez un agent en définissant son objectif, ses limites, ses instructions, ses outils, ses connaissances et ses cas d’évaluation.',
        skills:
          'Appliquez un ensemble réutilisable d’instructions afin qu’un processus suive la même méthode chaque fois.',
        subagents:
          'Déléguez des parties circonscrites d’une tâche tout en gardant la responsabilité, les permissions et la révision finale dans le processus principal.',
        'code-interpreter':
          'Exécutez du code sur des données approuvées pour calculer, transformer, valider ou visualiser des résultats de façon reproductible.',
        artifacts:
          'En mode Travail seulement, créez un livrable structuré et modifiable, comme un document, un tableau, une visualisation ou un résultat de code, lorsque les artefacts sont activés pour l’agent sélectionné.',
        'bilingual-output':
          'Élaborez du contenu dans les deux langues officielles en préservant un sens équivalent et une révision linguistique qualifiée.',
        accessibility:
          'Structurez les résultats afin que les titres, liens, tableaux, l’ordre de lecture et le sens fonctionnent pour divers utilisateurs et technologies d’assistance.',
        'human-review':
          'Gardez une personne autorisée responsable de la vérification, du jugement, de l’approbation et de l’utilisation finale du travail appuyé par Nova.',
      },
      roleLabels: {
        'all-employees': 'Tout le personnel',
        analyst: 'Analystes et chercheurs en politiques',
        'manager-executive': 'Gestionnaires et cadres',
        communications: 'Communications',
        'finance-procurement': 'Finances et approvisionnement',
        'human-resources': 'Ressources humaines',
        'program-delivery': 'Prestation de programmes',
        'digital-it': 'Numérique et TI',
        champion: 'Champions Nova',
        administrator: 'Administrateurs',
      },
      difficultyLabels: {
        foundational: 'Fondamental',
        intermediate: 'Intermédiaire',
        advanced: 'Avancé',
      },
      modeLabels: {
        chat: 'Conversation',
        work: 'Travail',
      },
      classificationLabels: {
        unclassified: 'Non classifié',
        'protected-b': 'Protégé B',
      },
      verificationStatusLabels: {
        verified: 'Vérifié',
        'verify-in-current-config': 'Vérifier la configuration actuelle',
      },
      labModeLabels: {
        guided: 'Pratique guidée',
        challenge: 'Défi',
        comparison: 'Comparaison',
        simulation: 'Simulation',
      },
      progressStatusLabels: {
        'not-started': 'Non commencé',
        'in-progress': 'En cours',
        completed: 'Terminé',
      },
      availabilityStatusLabels: {
        available: 'Disponible',
        conditional: 'Disponible lorsque la fonction est activée',
        unavailable: 'Non disponible dans cette configuration',
      },
    },
    additionalModules,
    moduleMetadata: createModuleMetadata(protectedBEnabled, {
      standardAvailability:
        'Les conseils de base s’appliquent dans Nova. Associez la classification et le processus de votre secteur au travail.',
      configuredAvailability:
        'Les capacités varient selon le mode, l’agent, la classification, les permissions et la configuration. Les commandes visibles dans Nova font foi.',
      protectedAvailability:
        'Les conseils Protégé B s’appliquent seulement lorsque le processus est activé et sélectionné. N’utilisez jamais de renseignements au-dessus de la limite approuvée.',
      productUpdateTrigger:
        'Réviser après une version ou un changement pertinent de Nova, ou dans un délai de 30 jours.',
      policyUpdateTrigger:
        'Réviser lorsque les directives du GC ou du SCT changent, et au moins chaque trimestre.',
    }),
    paths: enExtension.paths.map((path) => ({ ...path, ...pathText[path.id] })),
    labs: enExtension.labs.map((lab) => ({ ...lab, ...labText[lab.id] })),
    knowledgeChecks: enExtension.knowledgeChecks.map((check) => ({
      ...check,
      ...knowledgeCheckText[check.id],
    })),
    sources: [
      {
        id: 'nova-current-interface',
        label: 'Interface et configuration de démarrage actuelles de Nova',
        publisher: 'SCT Nova',
        href: '/c/new',
        kind: 'nova-product',
        lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
      },
      {
        id: 'nova-terms',
        label: 'Conditions d’utilisation de Nova',
        publisher: 'SCT Nova',
        href: '#terms',
        kind: 'nova-policy',
        lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
      },
      {
        id: 'nova-data-handling-notice',
        label:
          'Avis de Nova sur le traitement des données et la protection des renseignements personnels',
        publisher: 'SCT Nova',
        href: '#privacy',
        kind: 'nova-policy',
        lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
      },
      {
        id: 'gc-generative-ai-guide',
        label: 'Guide sur l’utilisation de l’intelligence artificielle générative',
        publisher: 'Gouvernement du Canada',
        href: 'https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/innovations-gouvernementales-numeriques/utilisation-responsable-ai/guide-utilisation-intelligence-artificielle-generative.html',
        kind: 'government-guidance',
        lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
      },
      {
        id: 'gc-generative-ai-daily-work',
        label: 'L’intelligence artificielle générative dans votre travail quotidien',
        publisher: 'Gouvernement du Canada',
        href: 'https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/innovations-gouvernementales-numeriques/utilisation-responsable-ai/ia-generative-votre-travail-quotidien.html',
        kind: 'government-guidance',
        lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
      },
      {
        id: 'gc-digital-standards',
        label: 'Normes relatives au numérique du gouvernement du Canada',
        publisher: 'Gouvernement du Canada',
        href: 'https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/normes-numeriques-gouvernement-canada.html',
        kind: 'government-guidance',
        lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
      },
      {
        id: 'openai-current-model-guide',
        label: 'Guide actuel des modèles OpenAI',
        publisher: 'OpenAI',
        href: 'https://developers.openai.com/api/docs/guides/latest-model',
        kind: 'external-learning',
        lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
      },
      {
        id: 'openai-deep-research',
        label: 'Recherche approfondie dans ChatGPT',
        publisher: 'OpenAI',
        href: 'https://help.openai.com/en/articles/10500283-deep-research-in-chatgpt',
        kind: 'external-learning',
        lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
      },
      {
        id: 'openai-academy',
        label: 'OpenAI Academy',
        publisher: 'OpenAI',
        href: 'https://openai.com/academy/',
        kind: 'external-learning',
        lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
      },
      {
        id: 'gc-agentic-ai-guide',
        label: 'Guide sur l’utilisation de l’intelligence artificielle agentive',
        publisher: 'Gouvernement du Canada',
        href: 'https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/innovations-gouvernementales-numeriques/utilisation-responsable-ai/guide-utilisation-intelligence-artificielle-agentive.html',
        kind: 'government-guidance',
        lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
      },
      {
        id: 'openai-workspace-agents',
        label: 'Agents d’espace de travail',
        publisher: 'OpenAI Academy',
        href: 'https://academy.openai.com/public/clubs/work-users-ynjqu/resources/workspace-agents',
        kind: 'external-learning',
        lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
      },
      {
        id: 'csps-generative-ai',
        label: 'Utiliser l’IA générative au gouvernement du Canada (DDN321)',
        publisher: 'École de la fonction publique du Canada',
        href: 'https://catalogue.csps-efpc.gc.ca/product?catalog=DDN321&cm_locale=fr',
        kind: 'government-guidance',
        lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
      },
      {
        id: 'gc-ai-strategy',
        label: 'Stratégie en matière d’IA pour la fonction publique fédérale 2025–2027 : aperçu',
        publisher: 'Gouvernement du Canada',
        href: 'https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/innovations-gouvernementales-numeriques/utilisation-responsable-ai/gc-ai-strategie-apercu.html',
        kind: 'government-guidance',
        lastReviewedAt: ACADEMY_LAST_VERIFIED_AT,
      },
    ],
  };
};
