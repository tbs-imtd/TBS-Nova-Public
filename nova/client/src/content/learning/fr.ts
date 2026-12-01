import type { LearningHubContent, LearningHubContentDraft } from './types';
import { getFrAcademyExtension } from './academy.fr';
import { buildLearningHubContent } from './model';

const getFrDisclaimer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? "Faites correspondre chaque conversation Nova à la bonne classification. Utilisez le flux Protégé B pour le matériel Protégé A ou Protégé B seulement lorsqu'il est activé et requis, vérifiez les faits, citez les sources officielles et appliquez le processus d'approbation de votre direction avant tout partage."
    : 'Utilisez uniquement de l’information non classifiée dans Nova. Vérifiez les faits, citez les sources officielles et appliquez le processus d’approbation de votre direction.';

const getFrOverviewBody = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? `Nova est un assistant IA sécurisé conçu pour le Secrétariat du Conseil du Trésor. Il offre les modèles et les capacités d’IA configurés pour le travail non classifié ainsi que le matériel Protégé A et Protégé B lorsque ce processus est activé.

Capacités principales :
- **Rédiger des documents** : notes d'information, courriels, résumés, analyses d'options
- **Analyser des fichiers** : téléverser des PDF, des feuilles de calcul et des images pour examen
- **Rechercher et synthétiser** : comparer des sources, extraire des points clés, identifier des lacunes
- **Traduire et adapter** : produire du contenu bilingue EN/FR

Limitations importantes :
- La recherche Web, la recherche approfondie, l’analyse de sources, les connexions internes et les autres outils sont disponibles seulement lorsqu’ils apparaissent dans le mode ou l’agent sélectionné; ne présumez jamais qu’un accès est activé
- Il peut générer des informations plausibles mais incorrectes (hallucinations d’IA)
- Les conversations Protégé B doivent rester dans le flux Protégé B et ne peuvent contenir que de l’information Protégé A ou Protégé B permise
- Les conversations non classifiées peuvent devenir Protégé B, mais les conversations Protégé B ne peuvent pas être ramenées au mode non classifié
- Tous les résultats doivent être traités comme des ébauches nécessitant une révision humaine`
    : `Nova est un assistant IA sécurisé conçu pour le Secrétariat du Conseil du Trésor. Il offre les modèles et les capacités d’IA configurés pour le travail gouvernemental non classifié.

Capacités principales :
- **Rédiger des documents** : notes d'information, courriels, résumés, analyses d'options
- **Analyser des fichiers** : téléverser des PDF, des feuilles de calcul et des images pour examen
- **Rechercher et synthétiser** : comparer des sources, extraire des points clés, identifier des lacunes
- **Traduire et adapter** : produire du contenu bilingue EN/FR

Limitations importantes :
- La recherche Web, la recherche approfondie, l’analyse de sources, les connexions internes et les autres outils sont disponibles seulement lorsqu’ils apparaissent dans le mode ou l’agent sélectionné; ne présumez jamais qu’un accès est activé
- Il peut générer des informations plausibles mais incorrectes (hallucinations d’IA)
- Il ne devrait jamais être utilisé avec des informations classifiées ou Protégé B/C
- Tous les résultats doivent être traités comme des ébauches nécessitant une révision humaine`;

const getFrSecurityBody = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? `Avant d'utiliser Nova, vérifiez toujours :

- Choisissez la bonne classification de conversation avant de saisir du contenu ou de téléverser des fichiers
- Utilisez le mode **non classifié** pour le travail non classifié et le flux **Protégé B** pour le matériel Protégé A ou Protégé B lorsqu'il est activé et requis
- Une conversation non classifiée peut devenir Protégé B, mais une conversation Protégé B ne peut pas être ramenée au mode non classifié
- Ne collez pas de contenu Protégé C ou classifié, y compris Confidentiel, Secret ou Très secret
- Saisissez des renseignements confidentiels du Cabinet, des renseignements protégés par le privilège relatif au litige, des renseignements confidentiels liés aux négociations ou des renseignements protégés par le secret professionnel de l'avocat seulement dans le flux Protégé B, lorsqu'un administrateur a activé la prise en charge des réserves, indiquée par l'étiquette **+ Réserves** sur l'option Protégé B; sinon, ne les saisissez jamais, quelle que soit la classification ou la cote
- N'incluez des renseignements personnels que si cela convient à la classification choisie et au processus de traitement approuvé
- Examinez tous les résultats avant de les partager - les réponses de Nova sont des ébauches générées par l'IA, pas des positions officielles du gouvernement
- Suivez le processus d'approbation normal de votre direction pour tout document qui quitte votre équipe`
    : `Avant d'utiliser Nova, vérifiez toujours :

- **Seules les informations non classifiées** peuvent être saisies dans Nova
- Ne collez pas de contenu provenant de documents Protégé, Confidentiel ou Secret
- N'incluez pas d'informations personnelles (noms, NAS, numéros d'employé) sauf si vous travaillez avec des données synthétiques
- Examinez tous les résultats avant de les partager - les réponses de Nova sont des ébauches générées par l'IA, pas des positions officielles du gouvernement
- Suivez le processus d'approbation normal de votre direction pour tout document qui quitte votre équipe`;

const getFrFirstScenarioCheck = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? "Avez-vous choisi la classification de conversation correspondant à l'information saisie?"
    : "Avez-vous évité d'entrer des informations protégées ou classifiées?";

const getFrGettingStartedChecklist = (protectedBEnabled: boolean) => [
  protectedBEnabled
    ? 'Je comprends quand utiliser le mode non classifié ou Protégé B dans Nova.'
    : 'Je comprends que Nova utilise uniquement des informations non classifiées.',
  'Je sais où trouver le clavardage, la bibliothèque de requêtes et les fonctions de téléversement.',
  "J'ai essayé de rédiger au moins une requête et d'examiner le résultat.",
];

const getFrPromptEngineeringChecklist = (protectedBEnabled: boolean) => [
  'La requête inclut rôle, tâche, contexte et format.',
  protectedBEnabled
    ? 'Le contenu de la requête correspond à la classification de conversation sélectionnée.'
    : 'Aucune information protégée ou classifiée n’est incluse.',
  'La sortie indique hypothèses et preuves manquantes.',
];

const getFrUploadingFilesBody = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? `Nova prend en charge le téléversement de fichiers directement dans le clavardage. Vous pouvez joindre :

- **Documents** : PDF, DOCX, XLSX, PPTX, TXT, CSV
- **Images** : PNG, JPG, GIF, WEBP (pour l'analyse visuelle)
- **Fichiers de code** : JS, PY, TS et autres formats textuels

Bonnes pratiques :
- Téléversez les fichiers au début de votre conversation pour que Nova ait le contexte complet
- Pour les documents volumineux, envisagez de téléverser les sections les plus pertinentes plutôt que le fichier entier
- Nommez clairement vos fichiers - Nova peut référencer les noms de fichiers dans ses réponses
- Les classifications de documents acceptées sont non classifié, Protégé A et Protégé B
- Utilisez le flux Protégé B pour les fichiers Protégé A ou Protégé B; ces fichiers peuvent promouvoir une conversation non classifiée vers Protégé B
- Ne téléversez pas de fichiers Protégé C ou classifiés, y compris Confidentiel, Secret ou Très secret
- Téléversez des renseignements confidentiels du Cabinet, des renseignements protégés par le privilège relatif au litige, des renseignements confidentiels liés aux négociations ou des renseignements protégés par le secret professionnel de l'avocat seulement dans le flux Protégé B, lorsqu'un administrateur a activé la prise en charge des réserves, indiquée par l'étiquette **+ Réserves** sur l'option Protégé B, et traitez-les comme des fichiers Protégé B; sinon, ne les téléversez jamais, quelle que soit la classification ou la cote`
    : `Nova prend en charge le téléversement de fichiers directement dans le clavardage. Vous pouvez joindre :

- **Documents** : PDF, DOCX, XLSX, PPTX, TXT, CSV
- **Images** : PNG, JPG, GIF, WEBP (pour l'analyse visuelle)
- **Fichiers de code** : JS, PY, TS et autres formats textuels

Bonnes pratiques :
- Téléversez les fichiers au début de votre conversation pour que Nova ait le contexte complet
- Pour les documents volumineux, envisagez de téléverser les sections les plus pertinentes plutôt que le fichier entier
- Nommez clairement vos fichiers - Nova peut référencer les noms de fichiers dans ses réponses
- Rappel : ne téléversez que des documents non classifiés`;

const getFrFilesChecklist = (protectedBEnabled: boolean) => [
  protectedBEnabled
    ? 'Je ne téléverse que des fichiers non classifiés, Protégé A ou Protégé B dans le flux Nova correspondant.'
    : 'Je ne téléverse que des documents non classifiés dans Nova.',
  'Je vérifie les données extraites par rapport au document source avant de les utiliser.',
  "J'utilise des requêtes spécifiques qui indiquent à Nova exactement quoi extraire ou analyser.",
];

const getFrPolicyInputBody = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? `Avant d'utiliser Nova:

- retirer les identifiants et détails sensibles non requis
- confirmer si le travail doit rester non classifié ou passer dans le flux Protégé B pour le traitement Protégé A ou Protégé B
- partager le minimum nécessaire
- ne pas coller de contenu Protégé C ou classifié
- saisir des renseignements confidentiels du Cabinet, des renseignements protégés par le privilège relatif au litige, des renseignements confidentiels liés aux négociations ou des renseignements protégés par le secret professionnel de l'avocat seulement dans le flux Protégé B, lorsqu'un administrateur a activé la prise en charge des réserves (indiquée par l'étiquette **+ Réserves**); sinon, ne jamais les saisir, quelle que soit la classification ou la cote
- indiquer les hypothèses de classification`
    : `Avant d'utiliser Nova:

- retirer identifiants et détails sensibles
- éviter les documents protégés
- partager le minimum nécessaire
- indiquer les hypothèses de classification`;

const getFrPolicyWorkflowBody = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? `Lorsque Protégé B est activé :

- choisissez la classification avant d'envoyer votre premier message ou de téléverser des fichiers
- utilisez le flux d'agent Protégé B pour le matériel Protégé A ou Protégé B
- prévoyez que les téléversements protégés peuvent promouvoir une conversation non classifiée vers Protégé B
- certaines actions peuvent être limitées ou verrouillées après le début d'une conversation Protégé B
- ne ramenez pas une tâche Protégé B au mode non classifié; les conversations Protégé B demeurent Protégé B`
    : `Lorsque Protégé B est désactivé :

- Nova demeure un espace réservé au travail non classifié
- les utilisateurs ne devraient pas s'attendre à voir des options de clavardage ou d'agent Protégé B dans le produit
- si le travail exige un traitement Protégé B, arrêtez-vous et utilisez le processus approuvé à l'extérieur de ce flux Nova
- continuez à documenter les hypothèses de classification dans votre brouillon et votre parcours d'approbation`;

const getFrPolicyChecklist = (protectedBEnabled: boolean) => [
  'Les entrées ont été assainies.',
  protectedBEnabled
    ? 'La classification de la conversation a été confirmée avant le partage de requêtes ou de fichiers.'
    : 'Seul du contenu non classifié a été partagé dans Nova.',
  'La sortie est revue par le responsable désigné.',
  'Les affirmations clés sont traçables aux sources.',
];

const getFrDraft = (protectedBEnabled = false): LearningHubContentDraft => ({
  title: 'Centre d’apprentissage SCT Nova',
  subtitle:
    'Guides par niveau pour les débutants, utilisateurs intermédiaires et praticiens avancés dans les équipes du Secrétariat du Conseil du Trésor.',
  disclaimer: getFrDisclaimer(protectedBEnabled),
  modules: [
    {
      id: 'getting-started',
      title: 'Premiers pas avec Nova',
      summary:
        "Une introduction à Nova — ce qu'il peut faire, comment l'utiliser et les points importants à retenir.",
      icon: 'Rocket',
      audiences: ['beginner'],
      objectives: [
        "Comprendre ce qu'est Nova et quels modèles d'IA l'alimentent.",
        "Naviguer dans l'interface de clavardage, la bibliothèque de requêtes et le téléversement de fichiers.",
        'Savoir quelles informations sont sécuritaires à utiliser et lesquelles ne le sont pas.',
        'Rédiger votre première requête efficace.',
      ],
      sections: [
        {
          title: "Qu'est-ce que Nova?",
          body: getFrOverviewBody(protectedBEnabled),
        },
        {
          title: "Navigation dans l'interface",
          body: `Nova comprend trois zones principales :

1. **Clavardage** : Votre espace de travail principal. Tapez des requêtes, recevez des réponses et itérez.
2. **Bibliothèque de requêtes** (\`/d/prompts\`) : Des modèles préconstruits pour les tâches courantes du SCT. Parcourez, copiez et personnalisez.
3. **Téléversement de fichiers** : Joignez des documents directement à votre conversation pour analyse. Les formats pris en charge incluent PDF, DOCX, XLSX, images et plus.

Conseils :
- Commencez une nouvelle conversation pour chaque tâche distincte afin de garder le contexte propre
- Utilisez l'historique des conversations dans la barre latérale pour revenir à des travaux antérieurs
- Épinglez les conversations importantes avec des signets pour un accès facile`,
        },
        {
          title: 'Sécurité et classification',
          body: getFrSecurityBody(protectedBEnabled),
        },
      ],
      templates: [
        {
          id: 'first-prompt-v1',
          title: 'Ma première requête',
          description: 'Une requête simple et bien structurée pour commencer avec Nova.',
          branch: 'Inter-directions',
          template: `Vous êtes un assistant utile pour un analyste du gouvernement du Canada.

J'ai besoin d'aide pour : {{description_tache}}

Contexte :
- Direction : {{nom_direction}}
- Auditoire : {{qui_lira_ceci}}
- Échéance : {{quand_necessaire}}

Veuillez fournir une réponse claire et concise. Signalez toute hypothèse que vous faites et indiquez si vous avez besoin de plus d'informations.`,
        },
        {
          id: 'explain-capabilities-v1',
          title: "Demander à Nova ce qu'il peut faire",
          description: 'Découvrir les capacités de Nova en lui posant directement la question.',
          branch: 'Inter-directions',
          template: `Je suis nouveau sur Nova. Veuillez expliquer :
1. Quels types de tâches vous pouvez m'aider à accomplir en tant qu'analyste du SCT
2. Quels formats de fichiers vous pouvez lire si je les téléverse
3. Ce que vous ne pouvez pas faire ou ne devriez pas être utilisé pour
4. Trois exemples pratiques de la façon dont les employés du SCT vous utilisent efficacement

Gardez votre réponse concise et organisée avec des puces.`,
        },
      ],
      scenarios: [
        {
          id: 'first-briefing-draft',
          title: "Votre première ébauche de note d'information",
          branch: 'Inter-directions',
          audience: 'beginner',
          situation:
            "Vous n'avez jamais utilisé Nova et devez rédiger une courte mise à jour interne pour votre directeur.",
          approach: [
            'Commencez avec le modèle « Ma première requête » ci-dessus.',
            'Remplissez les espaces réservés avec les détails réels de votre tâche.',
            'Examinez le résultat, puis demandez à Nova de réviser des sections spécifiques.',
            "Copiez l'ébauche finale et appliquez le processus d'approbation de votre direction.",
          ],
          samplePrompt:
            "Vous êtes un assistant analyste de politique du SCT. Rédigez une mise à jour interne de 200 mots pour mon directeur sur l'état de notre processus de rapports trimestriels. Nous sommes en bonne voie pour 3 des 4 livrables. L'évaluation des risques est retardée d'une semaine en raison de la disponibilité des données. Utilisez un ton neutre de la fonction publique.",
          checks: [
            getFrFirstScenarioCheck(protectedBEnabled),
            'Le résultat est-il clairement une ébauche, pas un produit final?',
            'Avez-vous vérifié les affirmations factuelles avant de les partager?',
          ],
        },
      ],
      checklist: getFrGettingStartedChecklist(protectedBEnabled),
    },
    {
      id: 'prompt-engineering',
      title: 'Fondamentaux de la rédactique',
      summary:
        'Rédiger des requêtes claires pour produire des premières versions constantes et sûres.',
      icon: 'Wand2',
      audiences: ['beginner'],
      objectives: [
        'Rédiger des requêtes avec rôle, tâche et format de sortie explicites.',
        'Réduire les allers-retours avec des contraintes claires.',
        'Faciliter les flux bilingues EN/FR.',
        'Appliquer les règles officielles OpenAI: instructions en premier, délimiteurs clairs et schéma de sortie explicite.',
      ],
      sections: [
        {
          title: 'Structure recommandée',
          body: `Utilisez cette structure:

1. **Rôle**: qui Nova doit être.
2. **Tâche**: livrable exact attendu.
3. **Contexte**: programme, audience, échéance, contraintes.
4. **Format**: sections, tableau ou limites de longueur.
5. **Qualité**: critères d'acceptation.`,
        },
        {
          title: 'Réglages utiles',
          body: `Par défaut pour les brouillons internes:

- ton neutre de la fonction publique
- hypothèses explicites
- section "inconnues"
- options + recommandation`,
        },
        {
          title: 'Règles OpenAI adaptées à Nova',
          body: `Les guides officiels OpenAI s'appliquent directement aux flux SCT:

1. Mettre les instructions en premier, puis le contexte dans des délimiteurs clairs.
2. Être précis sur le format, la longueur et le ton.
3. Commencer en zero-shot, puis ajouter des exemples few-shot au besoin.
4. Indiquer ce qu'il faut faire, pas seulement ce qu'il faut éviter.
5. Découper les demandes complexes en étapes (brouillon, critique, révision).
6. Réduire l'ambiguïté avec critères de décision et exclusions explicites.
7. Tester les changements de requête sur un petit jeu de cas avant réutilisation large.`,
        },
      ],
      templates: [
        {
          id: 'briefing-note-v1',
          title: 'Ébauche de note de breffage',
          description: 'Première version pour breffage ADMA/SMA avec options.',
          branch: 'Interdirection',
          template: `Vous soutenez un analyste du SCT.
Rédigez une note de breffage prête pour un usage bilingue pour {{audience}}.

Sujet: {{topic}}
Objectif: {{purpose}}
Échéance: {{deadline}}
Contraintes: {{constraints}}

Format attendu:
1) Enjeu
2) Contexte
3) Analyse (2-3 options)
4) Recommandation
5) Risques et atténuations
6) Questions à confirmer avant approbation

Maximum {{word_limit}} mots et hypothèses explicites.`,
        },
        {
          id: 'email-to-exec-v1',
          title: 'Courriel à la haute direction',
          description: 'Mise à jour structurée avec demande de décision.',
          branch: 'Interdirection',
          template: `Rédigez un courriel exécutif en {{language}}.

Contexte:
- Sujet: {{subject_area}}
- Décision requise: {{decision_needed}}
- Échéance: {{deadline}}
- Intervenants: {{stakeholders}}

Format:
- Objet (1 option)
- Résumé en 3 puces
- Décision demandée
- Prochaines étapes`,
        },
        {
          id: 'instruction-first-brief-v1',
          title: 'Breffage structuré instruction-first',
          description:
            'Gabarit style OpenAI avec instructions en premier pour sorties décisionnelles.',
          branch: 'Interdirection',
          template: `Tu agis comme assistant d'analyste au Secrétariat du Conseil du Trésor.
Respecte les instructions exactement et pose jusqu'à 3 questions si des données essentielles manquent.

Instructions:
1) Utilise uniquement le contexte fourni et les sources approuvées.
2) Distingue faits, hypothèses et inconnues.
3) Retourne la sortie selon le schéma exact ci-dessous.

Contexte:
"""
{{context_packet}}
"""

Schéma de sortie:
- Résumé exécutif (max {{summary_word_limit}} mots)
- Tableau des options (Option | Avantages | Risques | Solidité des preuves)
- Option recommandée et justification
- Vérifications requises avant approbation`,
        },
      ],
      scenarios: [
        {
          id: 'ocg-variance-brief',
          title: 'Sommaire mensuel des écarts',
          branch: 'Bureau du contrôleur général',
          audience: 'beginner',
          situation: 'Préparer un court sommaire des écarts pour la gouvernance financière.',
          approach: [
            'Donner les trois plus grands écarts et leurs causes probables.',
            'Demander une mesure d’atténuation par écart.',
            'Terminer avec les preuves manquantes.',
          ],
          samplePrompt:
            'Résumez ces écarts mensuels pour la direction du BCG et proposez une atténuation par écart. Ajoutez les preuves encore requises.',
          checks: [
            'Les chiffres sont-ils traçables aux sources?',
            'Les hypothèses sont-elles séparées des faits?',
          ],
        },
        {
          id: 'cio-status-update',
          title: 'Mise à jour initiative numérique',
          branch: 'Bureau du dirigeant principal de l’information',
          audience: 'beginner',
          situation:
            'Préparer une mise à jour concise sur une initiative numérique interorganisationnelle.',
          approach: [
            'Présenter jalons, blocages et dépendances.',
            'Limiter la sortie à une page.',
            'Exiger un langage clair pour cadres supérieurs.',
          ],
          samplePrompt:
            'Créez une mise à jour OCIO sur une page avec jalons, blocages, dépendances et décisions requises cette semaine.',
          checks: [
            'Chaque blocage a-t-il un responsable et une date?',
            'Le texte est-il compréhensible pour non spécialistes?',
          ],
        },
      ],
      checklist: getFrPromptEngineeringChecklist(protectedBEnabled),
    },
    {
      id: 'files-and-documents',
      title: 'Travail avec les fichiers et documents',
      summary: 'Téléversez, analysez et extrayez des informations de vos documents avec Nova.',
      icon: 'FileText',
      audiences: ['beginner', 'intermediate'],
      objectives: [
        'Téléverser des fichiers et comprendre les formats et limites de taille pris en charge.',
        'Utiliser des requêtes pour résumer, extraire et comparer le contenu des documents.',
        "Construire des flux de travail d'analyse multi-documents.",
        'Éviter les pièges courants des requêtes basées sur les fichiers.',
      ],
      sections: [
        {
          title: 'Téléversement de fichiers',
          body: getFrUploadingFilesBody(protectedBEnabled),
        },
        {
          title: 'Résumé et extraction',
          body: `Modèles d'analyse de fichiers courants :

**Résumer** : Demandez à Nova de condenser un long document en points clés.
- « Résumez ce rapport en 5 puces pour un auditoire de direction. »

**Extraire** : Tirez des données spécifiques de documents structurés.
- « Extrayez tous les éléments d'action et leurs responsables de ce compte rendu de réunion. »

**Comparer** : Téléversez plusieurs documents et demandez les différences.
- « Comparez ces deux ébauches de politique et listez les changements clés entre elles. »

**Traduire** : Obtenez des versions bilingues du contenu documentaire.
- « Traduisez le résumé de ce document en anglais, en maintenant la terminologie gouvernementale. »

Conseils :
- Soyez précis sur ce que vous voulez extraire — les demandes vagues produisent des résultats vagues
- Demandez à Nova de citer les numéros de page ou les en-têtes de section du document source
- Pour les feuilles de calcul, spécifiez les colonnes ou plages de données à cibler`,
        },
        {
          title: 'Flux de travail multi-documents',
          body: `Pour les analyses complexes couvrant plusieurs fichiers :

1. **Téléversez tous les documents pertinents** dans la même conversation
2. **Établissez le contexte** : Dites à Nova ce que sont les documents et comment ils sont liés
3. **Posez des questions ciblées** qui font référence à des documents spécifiques
4. **Construisez progressivement** : Commencez par des résumés individuels, puis croisez les références

Exemple de flux de travail :
- Téléversez les rapports financiers T1 et T2
- Demandez : « Résumez les principales conclusions de chaque rapport séparément »
- Puis : « Comparez les deux trimestres et soulignez les trois changements les plus significatifs »
- Enfin : « Rédigez une note explicative des écarts pour la direction financière »`,
        },
      ],
      templates: [
        {
          id: 'document-summary-v1',
          title: 'Résumé de document',
          description: "Résumé structuré d'un document téléversé.",
          branch: 'Inter-directions',
          template: `Examinez le document ci-joint et fournissez :

1. **Résumé exécutif** (3-5 phrases)
2. **Conclusions principales** (puces)
3. **Éléments d'action** (le cas échéant, avec les responsables mentionnés)
4. **Lacunes ou préoccupations** (informations manquantes ou peu claires)
5. **Prochaines étapes recommandées**

Auditoire : {{auditoire}}
Objectif : {{raison_resume}}

Citez des sections ou numéros de page spécifiques dans la mesure du possible.`,
        },
        {
          id: 'document-comparison-v1',
          title: 'Comparaison de documents',
          description: 'Comparer deux ou plusieurs documents téléversés.',
          branch: 'Inter-directions',
          template: `Comparez les documents ci-joints et fournissez :

1. **Résumé de chaque document** (2-3 phrases chacun)
2. **Différences clés** (format tableau : Domaine | Document A | Document B)
3. **Thèmes communs** entre les deux documents
4. **Recommandations** basées sur la comparaison

Domaine d'intérêt : {{domaine_interet}}
Contexte : {{raison_comparaison}}`,
        },
        {
          id: 'data-extraction-v1',
          title: 'Extraction de données',
          description:
            "Extraire des données structurées d'un document ou d'une feuille de calcul téléversé.",
          branch: 'Inter-directions',
          template: `Extrayez les informations suivantes du document ci-joint :

Données nécessaires : {{quoi_extraire}}
Format de sortie : {{tableau_ou_liste_ou_json}}

Règles :
- N'extrayez que les données explicitement énoncées dans le document
- Signalez toute valeur qui semble incohérente ou peu claire
- Notez l'emplacement source (page, section ou référence de cellule) pour chaque élément extrait
- Si les données demandées ne sont pas trouvées, indiquez « Non trouvé dans le document » plutôt que de deviner`,
        },
      ],
      scenarios: [
        {
          id: 'quarterly-report-analysis',
          title: 'Analyse de rapport trimestriel',
          branch: 'Bureau du contrôleur général',
          audience: 'beginner',
          situation:
            'Vous devez résumer un rapport financier trimestriel de 30 pages pour votre directeur avant une réunion de gouvernance.',
          approach: [
            'Téléversez le PDF dans une nouvelle conversation Nova.',
            'Demandez un résumé structuré avec résumé exécutif, conclusions clés et risques.',
            "Demandez à Nova d'identifier les 3 principaux écarts avec des explications.",
            "Demandez une ébauche de notes d'allocution basée sur les conclusions principales.",
          ],
          samplePrompt:
            'Résumez le rapport financier trimestriel ci-joint. Fournissez : (1) un résumé exécutif de 5 phrases, (2) les 5 principales conclusions, (3) les 3 plus grands écarts budgétaires avec les causes probables, et (4) les questions recommandées pour la réunion de gouvernance.',
          checks: [
            'Les chiffres cités proviennent-ils réellement du document téléversé?',
            'Avez-vous vérifié les affirmations numériques par rapport à la source?',
            "Le résumé est-il approprié pour le niveau d'auditoire visé?",
          ],
        },
        {
          id: 'policy-draft-comparison',
          title: "Comparaison d'ébauches de politique",
          branch: 'Secteur des affaires réglementaires',
          audience: 'intermediate',
          situation:
            "Vous avez deux versions d'un document de politique et devez identifier ce qui a changé entre les ébauches.",
          approach: [
            'Téléversez les deux versions du document dans la même conversation.',
            "Demandez à Nova de résumer chaque document séparément d'abord.",
            'Puis demandez un tableau comparatif des différences clés.',
            'Concentrez la comparaison sur les domaines spécifiques pertinents pour votre examen.',
          ],
          samplePrompt:
            "J'ai téléversé deux versions de notre document de politique réglementaire (v1 et v2). Veuillez : (1) résumer chaque version en 3 phrases, (2) créer un tableau montrant les différences clés par section, et (3) souligner tout changement affectant les exigences de conformité.",
          checks: [
            'Les différences sont-elles correctement identifiées à partir des documents sources?',
            'Avez-vous vérifié au moins 2-3 changements identifiés par rapport aux originaux?',
          ],
        },
      ],
      checklist: getFrFilesChecklist(protectedBEnabled),
    },
    {
      id: 'context-engineering',
      title: 'Ingénierie du contexte',
      summary: 'Fournir le bon paquet de contexte pour améliorer la précision.',
      icon: 'Layers',
      audiences: ['intermediate'],
      objectives: [
        'Créer des paquets de contexte réutilisables.',
        'Limiter la dérive en définissant sources et exclusions.',
        'Séparer le contexte de fond des critères décisionnels.',
        'Ajuster les contrôles GPT-5 (effort de raisonnement et verbosité) selon la complexité.',
      ],
      sections: [
        {
          title: 'Paquet de contexte',
          body: `Pour les tâches récurrentes:

- **Mission**
- **État actuel**
- **Contraintes**
- **Cadre de décision**
- **Sources autorisées**`,
        },
        {
          title: 'Limiter la dérive',
          body: `Ajoutez des garde-fous:

- "N'infère pas les faits manquants"
- "Associe chaque affirmation à une source"
- "Pose des questions si le contexte est incomplet"`,
        },
        {
          title: 'Contrôles du modèle actuel',
          body: `Utilisez les contrôles offerts par le modèle sélectionné et la configuration actuelle de Nova :

- choisir l’**effort de raisonnement** selon la complexité et la qualité mesurée requise
- préciser dans l’instruction la longueur et le niveau de détail souhaités
- définir des conditions d'arrêt explicites pour les tâches multi-étapes
- imposer un schéma de sortie pour une structure prévisible
- utiliser des cas d’évaluation lors de la mise à jour des instructions, agents ou modèles

Les noms de modèles et les contrôles changent. Le sélecteur et les commandes visibles dans Nova font foi.`,
        },
      ],
      templates: [
        {
          id: 'context-packet-v1',
          title: 'Gabarit de paquet de contexte',
          description: 'Bloc de cadrage pour flux récurrents.',
          branch: 'Interdirection',
          template: `Utilise ce paquet de contexte avant de répondre:

Mission: {{mission}}
État actuel: {{current_state}}
Contraintes: {{constraints}}
Critères de décision: {{criteria}}
Sources approuvées: {{sources}}
Hors portée: {{out_of_scope}}

Tâche: {{task}}
Format: {{format}}

Si l'information manque, pose 3 questions avant de rédiger.`,
        },
        {
          id: 'options-analysis-v1',
          title: 'Analyse d’options',
          description: 'Comparer des options selon des critères explicites.',
          branch: 'Secteur de la gestion des dépenses',
          template: `Évalue les options suivantes pour {{initiative_name}}.

Options:
{{options_list}}

Critères pondérés:
{{criteria_with_weights}}

Fournis:
1) Tableau de pointage
2) Analyse des compromis
3) Option recommandée
4) Risques et atténuations
5) Information manquante avant approbation`,
        },
        {
          id: 'model-steering-controller-v1',
          title: 'Contrôleur de modèle',
          description: 'Requête de pilotage avec effort de raisonnement et verbosité explicites.',
          branch: 'Interdirection',
          template: `Exécute cette tâche avec des contrôles explicites.

Tâche: {{task}}
Audience: {{audience}}
Reasoning effort: {{reasoning_effort}}
Verbosity: {{verbosity}}

Sources autorisées:
{{sources}}

Contraintes:
{{constraints}}

Format de sortie:
1) Réponse
2) Correspondance avec les preuves
3) Hypothèses et inconnues
4) 3 questions de clarification si le niveau de confiance est faible`,
        },
      ],
      scenarios: [
        {
          id: 'ems-options-review',
          title: 'Comparaison d’options de dépenses',
          branch: 'Secteur de la gestion des dépenses',
          audience: 'intermediate',
          situation: 'Préparer des options comparables pour avis à la haute direction.',
          approach: [
            'Définir les critères pondérés.',
            'Forcer une sortie en tableau.',
            'Ajouter un niveau de confiance.',
          ],
          samplePrompt:
            'Comparez ces options de dépenses avec critères pondérés et indiquez un niveau de confiance pour chaque critère.',
          checks: [
            'Chaque score est-il justifié?',
            'Les contraintes de politique sont-elles visibles?',
          ],
        },
        {
          id: 'ras-risk-brief',
          title: 'Cadrage des risques réglementaires',
          branch: 'Secteur des affaires réglementaires',
          audience: 'intermediate',
          situation: 'Préparer un court cadrage des risques avant examen juridique.',
          approach: [
            'Fournir contraintes juridiques et politiques au départ.',
            'Demander scénario meilleur/attendu/pire cas.',
            'Inclure section "validation juridique requise".',
          ],
          samplePrompt:
            'Rédigez un cadrage des risques réglementaires avec meilleur cas, cas attendu, pire cas, et points à valider juridiquement.',
          checks: [
            'Les hypothèses juridiques sont-elles explicites?',
            'La recommandation dépend-elle des validations requises?',
          ],
        },
      ],
      checklist: [
        'Le paquet de contexte inclut contraintes et sources autorisées.',
        'La requête demande des clarifications si nécessaire.',
        'La sortie est structurée pour la décision.',
      ],
    },
    {
      id: 'multi-turn-conversations',
      title: 'Conversations multi-tours efficaces',
      summary:
        'Itérez, affinez et développez les réponses de Nova pour des résultats de meilleure qualité.',
      icon: 'MessageSquare',
      audiences: ['intermediate'],
      objectives: [
        "Savoir quand poursuivre une conversation plutôt que d'en commencer une nouvelle.",
        'Utiliser des modèles de raffinement itératif pour améliorer la qualité des ébauches.',
        'Gérer efficacement le contexte dans les longues conversations.',
        'Appliquer des boucles critique-révision pour des résultats peaufinés.',
      ],
      sections: [
        {
          title: 'Quand continuer vs. recommencer',
          body: `**Continuez la même conversation** quand :
- Vous itérez sur le même document ou livrable
- Vous avez besoin que Nova se souvienne du contexte ou des décisions antérieures
- Vous construisez une analyse complexe étape par étape

**Commencez une nouvelle conversation** quand :
- Vous passez à une tâche ou un sujet complètement différent
- La conversation est devenue longue et les réponses de Nova deviennent incohérentes
- Vous voulez une perspective fraîche sans que le contexte antérieur influence le résultat
- La conversation précédente contenait des erreurs que vous voulez éviter de reporter

Règle générale : si votre nouvelle question nécessite la compréhension de 3+ messages précédents pour avoir du sens, restez dans la même conversation. Si elle est autonome, recommencez.`,
        },
        {
          title: 'Raffinement itératif',
          body: `Les utilisateurs les plus efficaces de Nova acceptent rarement la première réponse. Ils affinent plutôt :

**La boucle critique-révision :**
1. Obtenez une ébauche initiale
2. Examinez-la et identifiez les problèmes spécifiques
3. Demandez à Nova de corriger ces problèmes précis
4. Répétez jusqu'à satisfaction

**Requêtes de raffinement efficaces :**
- « Le ton est trop formel. Réécrivez le deuxième paragraphe en langage simple. »
- « Ajoutez une section sur les risques entre l'analyse et la recommandation. »
- « Le troisième point est vague. Rendez-le plus spécifique avec un exemple concret. »
- « Raccourcissez le résumé exécutif à 3 phrases maximum. »

**Évitez les commentaires vagues :**
- Mauvais : « Améliorez-le »
- Bon : « La recommandation a besoin de preuves plus solides. Ajoutez 2 points de données à l'appui et reconnaissez le principal contre-argument. »`,
        },
        {
          title: 'Gestion des longues conversations',
          body: `Au fur et à mesure que les conversations s'allongent, gardez-les productives :

- **Résumez périodiquement** : « Résumez ce que nous avons jusqu'ici avant de continuer. »
- **Établissez des points de contrôle** : « Faisons une pause et confirmons l'approche avant de rédiger le document complet. »
- **Redirigez explicitement** : « Ignorez la version précédente. Utilisez cette approche mise à jour : ... »
- **Consolidez** : « Combinez les meilleures parties des versions 2 et 4 en une ébauche finale. »

Surveillez les signes de dégradation du contexte :
- Nova commence à répéter des erreurs antérieures que vous avez déjà corrigées
- Les réponses contredisent les instructions données plus tôt dans la conversation
- La qualité baisse notablement par rapport aux réponses antérieures

Quand cela se produit, commencez une nouvelle conversation avec un résumé clair de vos exigences et la meilleure version de votre ébauche jusqu'ici.`,
        },
      ],
      templates: [
        {
          id: 'iterative-draft-v1',
          title: "Raffinement itératif d'ébauche",
          description: 'Une approche structurée pour améliorer une ébauche en plusieurs tours.',
          branch: 'Inter-directions',
          template: `Examinez l'ébauche que je viens de fournir et donnez-moi :

1. **Points forts** (2-3 éléments qui fonctionnent bien)
2. **Faiblesses** (2-3 problèmes spécifiques)
3. **Version révisée** intégrant vos améliorations suggérées

Concentrez-vous sur : {{domaine_interet}}
Auditoire cible : {{auditoire}}
Ton : {{ton_desire}}

Après la révision, expliquez ce que vous avez changé et pourquoi.`,
        },
        {
          id: 'structured-feedback-v1',
          title: 'Demande de rétroaction structurée',
          description: 'Demander à Nova de critiquer votre travail selon des critères spécifiques.',
          branch: 'Inter-directions',
          template: `Agissez en tant que réviseur critique. Évaluez l'ébauche suivante selon ces critères :

1. Clarté : Le message principal est-il immédiatement évident?
2. Preuves : Les affirmations sont-elles appuyées par des données ou sources spécifiques?
3. Exhaustivité : Y a-t-il des lacunes dans l'analyse ou des perspectives manquantes?
4. Ton : Est-il approprié pour {{auditoire}}?
5. Actionnabilité : Les recommandations sont-elles spécifiques et réalisables?

Ébauche :
"""
{{coller_ebauche_ici}}
"""

Fournissez une note (Fort / Adéquat / À améliorer) pour chaque critère avec des commentaires spécifiques.`,
        },
      ],
      scenarios: [
        {
          id: 'briefing-note-refinement',
          title: "Raffinement d'une note d'information",
          branch: 'Secteur des priorités et de la planification',
          audience: 'intermediate',
          situation:
            "Votre première ébauche de note d'information est trop longue et les recommandations sont vagues. Vous devez la resserrer avant que votre directeur ne l'examine.",
          approach: [
            "Partagez l'ébauche complète avec Nova et demandez une révision critique.",
            'Traitez les faiblesses spécifiques identifiées par Nova, une à la fois.',
            'Demandez à Nova de raccourcir le document tout en préservant les arguments clés.',
            'Faites un passage final demandant des améliorations en langage simple.',
          ],
          samplePrompt:
            "Examinez cette ébauche de note d'information. Elle doit être plus courte (moins de 500 mots) et les trois recommandations doivent être plus spécifiques avec des prochaines étapes concrètes, des échéanciers et des parties responsables. Gardez la structure actuelle mais resserrez chaque section.",
          checks: [
            'La version finale respecte-t-elle le nombre de mots cible?',
            'Les recommandations incluent-elles des actions spécifiques, des échéanciers et des responsables?',
            'La substance a-t-elle été préservée malgré le raccourcissement?',
          ],
        },
        {
          id: 'presentation-building',
          title: "Construction itérative d'une présentation",
          branch: 'Services ministériels',
          audience: 'intermediate',
          situation:
            'Vous devez créer une présentation de 10 diapositives pour une réunion avec le sous-ministre, en la construisant diapositive par diapositive avec Nova.',
          approach: [
            'Commencez par esquisser la structure de la présentation avec Nova.',
            'Générez le contenu pour chaque diapositive individuellement.',
            "Demandez à Nova d'assurer la cohérence des messages dans toutes les diapositives.",
            "Demandez une révision finale axée sur l'adéquation au niveau exécutif.",
          ],
          samplePrompt:
            "Nous avons esquissé 10 diapositives pour la présentation au SM. Maintenant, générez les notes d'allocution pour les diapositives 3 à 5 (la section d'analyse). Chaque diapositive devrait avoir un maximum de 3 puces et des notes d'allocution de 30 secondes. Maintenez le fil narratif établi dans les diapositives 1-2.",
          checks: [
            'Les diapositives racontent-elles une histoire cohérente du début à la fin?',
            "Les notes d'allocution sont-elles assez concises pour le temps alloué?",
            'Le contenu est-il approprié pour un auditoire de sous-ministre?',
          ],
        },
      ],
      checklist: [
        'Je fournis des commentaires spécifiques plutôt que des demandes vagues du type « améliorez-le ».',
        'Je commence de nouvelles conversations quand le contexte devient trop long ou incohérent.',
        'Je vérifie que les révisions préservent la substance tout en améliorant la forme.',
      ],
    },
    {
      id: 'policy-and-security',
      title: 'Garde-fous politiques et sécurité',
      summary: 'Appliquer les contrôles d’usage responsable dans chaque flux Nova.',
      icon: 'ShieldCheck',
      audiences: ['beginner', 'intermediate'],
      objectives: [
        'Prévenir l’exposition d’information sensible.',
        'Maintenir les points de contrôle d’approbation.',
        'Documenter limites et niveau de confiance.',
      ],
      sections: [
        {
          title: 'Discipline des entrées',
          body: getFrPolicyInputBody(protectedBEnabled),
        },
        {
          title: 'Traitement des sorties',
          body: `Traitez la sortie comme un brouillon:

- vérifier les affirmations de politique
- respecter les approbations normales
- conserver la traçabilité
- ne pas publier sans validation humaine`,
        },
        {
          title: 'Flux Protégé B',
          body: getFrPolicyWorkflowBody(protectedBEnabled),
        },
      ],
      templates: [
        {
          id: 'safe-red-team-v1',
          title: 'Vérification sécurité/politiques',
          description: 'Deuxième passe avant diffusion.',
          branch: 'Services internes',
          template: `Examine ce brouillon pour les risques de politique et de sécurité.

Brouillon:
{{draft_text}}

Retourne:
1) Conflits possibles avec politiques
2) Enjeux sécurité/confidentialité
3) Affirmations à vérifier
4) Reformulations plus sûres
5) Points de contrôle d'approbation`,
        },
      ],
      scenarios: [
        {
          id: 'pmcd-hr-note',
          title: 'Note d’orientation en gestion des personnes',
          branch: 'Secteur de la gestion des personnes et du développement des communautés',
          audience: 'beginner',
          situation: 'Rédiger une note RH sans surinterpréter les politiques.',
          approach: [
            'Demander un brouillon en langage clair.',
            'Exiger les éléments à confirmer par autorité de politique.',
            'Soumettre la version finale aux responsables RH.',
          ],
          samplePrompt:
            'Rédigez une note RH en langage clair et indiquez chaque affirmation qui exige confirmation par l’autorité de politique.',
          checks: [
            'Les références officielles sont-elles listées?',
            'La note évite-t-elle les interprétations juridiques définitives?',
          ],
        },
        {
          id: 'gos-incident-summary',
          title: 'Résumé d’incident opérationnel',
          branch: 'Secteur des opérations gouvernementales',
          audience: 'intermediate',
          situation: 'Produire un résumé d’incident sans divulguer de détails sensibles.',
          approach: [
            'Remplacer les identifiants sensibles par des descripteurs.',
            'Séparer version publiable et suivi interne.',
            'Terminer avec enjeux non résolus.',
          ],
          samplePrompt:
            'Créez un résumé d’incident en deux volets: (A) version publiable, (B) suivi interne sans identifiants sensibles.',
          checks: [
            'Le niveau de détail convient-il à l’audience?',
            'Les enjeux ouverts ont-ils un responsable?',
          ],
        },
      ],
      checklist: getFrPolicyChecklist(protectedBEnabled),
    },
    {
      id: 'branch-playbooks',
      title: 'Playbooks par direction (cas prioritaires)',
      summary: 'Patrons de requêtes pratiques alignés sur les flux fréquents du SCT.',
      icon: 'BookMarked',
      audiences: ['beginner', 'intermediate', 'pro'],
      objectives: [
        'Réutiliser des structures testées pour livrables fréquents.',
        'Accélérer la rédaction sans perdre la qualité de gouvernance.',
        'Adapter selon l’audience: analyste, direction, cadre supérieur.',
      ],
      sections: [
        {
          title: 'Mode d’emploi',
          body: `Chaque playbook contient:

- un cas d'usage
- une direction de référence
- une requête suggérée
- des vérifications avant diffusion`,
        },
      ],
      templates: [
        {
          id: 'playbook-exec-summary-v1',
          title: 'Playbook résumé exécutif',
          description: 'Convertir un contenu long en résumé décisionnel.',
          branch: 'Secteur des priorités et de la planification',
          template: `Crée un résumé exécutif pour {{document_type}}.

Audience: {{audience}}
Décision requise: {{decision_required}}
Échéance: {{deadline}}

Sortie:
- résumé en 5 puces
- options de décision
- risques et atténuations
- recommandation
- questions de suivi`,
        },
        {
          id: 'playbook-committee-brief-v1',
          title: 'Playbook note de comité',
          description: 'Format structuré pour comités de gouvernance.',
          branch: 'Secteur des services ministériels',
          template: `Rédige une note pour {{committee_name}}.

Sujet: {{topic}}
État actuel: {{status}}
Décisions: {{decision_points}}
Dépendances: {{dependencies}}

Inclure:
1) Contexte
2) Analyse
3) Recommandation
4) Risques
5) Approbations requises`,
        },
      ],
      scenarios: [
        {
          id: 'playbook-01',
          title: 'Préparation décision dépenses',
          branch: 'Secteur de la gestion des dépenses',
          audience: 'intermediate',
          situation: 'Préparer des options de recommandation avec compromis clairs.',
          approach: [
            'Utiliser critères pondérés.',
            'Présenter un tableau.',
            'Signaler hypothèses.',
          ],
          samplePrompt:
            'Préparez une note décisionnelle avec trois options de dépenses, critères pondérés, hypothèses et recommandation.',
          checks: ['Hypothèses vérifiables.', 'Recommandation alignée sur les critères.'],
        },
        {
          id: 'playbook-02',
          title: 'Message contrôles financiers',
          branch: 'Bureau du contrôleur général',
          audience: 'beginner',
          situation: 'Rédiger un message interne sur des contrôles financiers.',
          approach: [
            'Demander version en langage clair.',
            'Associer exigence et justification.',
            'Ajouter vérifications de conformité.',
          ],
          samplePrompt:
            'Rédigez des directives internes sur les contrôles financiers en langage clair avec points de conformité.',
          checks: ['Responsables des contrôles identifiés.', 'Exigences non ambiguës.'],
        },
        {
          id: 'playbook-03',
          title: 'Breffage progrès services numériques',
          branch: 'Bureau du dirigeant principal de l’information',
          audience: 'intermediate',
          situation: 'Résumer progrès et blocages de modernisation.',
          approach: [
            'Inclure une chronologie des jalons.',
            'Séparer terminé/en cours/bloqué.',
            'Nommer responsables des dépendances.',
          ],
          samplePrompt:
            'Résumez la modernisation numérique avec jalons, blocages, responsables et décisions requises ce mois-ci.',
          checks: ['Blocages actionnables.', 'Dépendances attribuées.'],
        },
        {
          id: 'playbook-04',
          title: 'Aperçu proposition réglementaire',
          branch: 'Secteur des affaires réglementaires',
          audience: 'intermediate',
          situation: 'Préparer un aperçu avant discussion interministérielle.',
          approach: [
            'Inclure bénéfices, risques, fardeau de mise en oeuvre.',
            'Ajouter section de confirmations juridiques.',
          ],
          samplePrompt:
            'Créez un aperçu de proposition réglementaire avec objectif, impacts, risques, fardeau et éléments à confirmer.',
          checks: ['Risques avec mesures d’atténuation.', 'Réserves juridiques explicites.'],
        },
        {
          id: 'playbook-05',
          title: 'Communication politiques RH',
          branch: 'Secteur de la gestion des personnes et du développement des communautés',
          audience: 'beginner',
          situation: 'Rédiger une communication gestionnaires sur des mises à jour RH.',
          approach: [
            'Utiliser langage clair pour gestionnaires.',
            'Séparer actions requises et contexte.',
          ],
          samplePrompt:
            'Rédigez une communication aux gestionnaires avec actions requises, échéances et canaux de soutien.',
          checks: ['Actions mesurables.', 'Ton clair et neutre.'],
        },
        {
          id: 'playbook-06',
          title: 'Sommaire de préparation opérationnelle',
          branch: 'Secteur des opérations gouvernementales',
          audience: 'intermediate',
          situation: 'Préparer un sommaire de préparation avant un jalon opérationnel.',
          approach: [
            'Présenter la préparation par capacité.',
            'Mettre l’accent sur risques ambre/rouge.',
          ],
          samplePrompt:
            'Préparez un sommaire de préparation opérationnelle par capacité avec risques ambre/rouge et atténuations.',
          checks: ['Atténuations avec responsables.', 'Conditions de déclenchement explicites.'],
        },
        {
          id: 'playbook-07',
          title: 'Breffage priorités stratégiques',
          branch: 'Secteur des priorités et de la planification',
          audience: 'pro',
          situation: 'Soutenir le cycle de planification stratégique des cadres.',
          approach: [
            'Ancrer sur résultats stratégiques.',
            'Inclure séquencement et dépendances.',
            'Proposer options de désétendue.',
          ],
          samplePrompt:
            'Rédigez un breffage de priorités stratégiques avec séquencement, dépendances et options de désétendue.',
          checks: ['Priorités liées aux résultats.', 'Impacts de désétendue explicités.'],
        },
        {
          id: 'playbook-08',
          title: 'Note décisionnelle services internes',
          branch: 'Services ministériels / Services internes',
          audience: 'intermediate',
          situation: 'Préparer une note décisionnelle pour gouvernance interne.',
          approach: [
            'Inclure coûts, échéancier et capacité.',
            'Fournir option principale et option de repli.',
          ],
          samplePrompt:
            'Rédigez une note décisionnelle services internes avec recommandation principale, option de repli et impacts de mise en oeuvre.',
          checks: ['Compromis explicites.', 'Dépendances documentées.'],
        },
        {
          id: 'playbook-09',
          title: 'Ébauche de rapport de résultats',
          branch: 'Équipes résultats et livraison',
          audience: 'beginner',
          situation: 'Consolider plusieurs notes source en résumé de résultats.',
          approach: ['Normaliser définitions des indicateurs.', 'Lister limites de comparabilité.'],
          samplePrompt:
            'Créez un résumé de résultats avec définitions normalisées des indicateurs et limites de comparabilité.',
          checks: ['Définitions explicites.', 'Limites non cachées.'],
        },
        {
          id: 'playbook-10',
          title: 'Breffage gouvernance des achats',
          branch: 'Équipes approvisionnement et matériel',
          audience: 'intermediate',
          situation: 'Préparer un breffage achats avec contrôles de conformité et d’équité.',
          approach: [
            'Inclure une checklist de conformité.',
            'Inclure garde-fous d’équité et transparence.',
          ],
          samplePrompt:
            'Rédigez un breffage de gouvernance des achats avec points de conformité, garde-fous d’équité et enjeux non résolus.',
          checks: ['Points de conformité actionnables.', 'Garde-fous précis et vérifiables.'],
        },
      ],
      checklist: [
        'Le playbook choisi correspond au flux et à l’audience.',
        'La requête inclut contraintes et approbations de la direction.',
        'La sortie est revue avant diffusion.',
      ],
    },
    {
      id: 'review-and-quality',
      title: 'Révision, validation et contrôle qualité',
      summary: 'Appliquer un processus QA répétable avant diffusion.',
      icon: 'SearchCheck',
      audiences: ['intermediate', 'pro'],
      objectives: [
        'Détecter les affirmations non fondées et incohérences.',
        'Mettre en place un point de contrôle qualité léger.',
        'Documenter preuves et incertitudes.',
      ],
      sections: [
        {
          title: 'Méthode QA en trois passes',
          body: `1. **Faits**: vérifier chiffres et affirmations.
2. **Politiques**: vérifier conformité.
3. **Audience**: vérifier clarté et utilité décisionnelle.`,
        },
        {
          title: 'Porte de qualité',
          body: `Avant approbation finale:

- preuves pour les affirmations critiques
- incertitudes explicites
- recommandation alignée sur l'analyse
- décisions ouvertes assignées`,
        },
      ],
      templates: [
        {
          id: 'qa-check-v1',
          title: 'Réviseur QA de brouillon',
          description: 'Révision structurée faits/politiques/audience.',
          branch: 'Interdirection',
          template: `Révise ce brouillon en trois passes: faits, politiques, audience.

Brouillon:
{{draft_text}}

Retourne:
- affirmations confirmées
- affirmations non appuyées
- enjeux de politique
- problèmes de clarté
- corrections obligatoires`,
        },
      ],
      scenarios: [
        {
          id: 'qa-scenario-1',
          title: 'Contrôle qualité pré-breffage',
          branch: 'Services exécutifs',
          audience: 'pro',
          situation: 'Valider un paquet de breffage juste avant révision de la direction.',
          approach: [
            'Inclure extraits de sources dans la revue.',
            'Traiter d’abord les affirmations à haut risque.',
            'Produire une liste courte de corrections.',
          ],
          samplePrompt:
            'Faites une revue QA à haut risque de ce paquet de breffage et retournez seulement les éléments à corriger avant révision.',
          checks: [
            'Éléments obligatoires séparés des améliorations facultatives.',
            'Chaque correction obligatoire est liée à une preuve.',
          ],
        },
        {
          id: 'cross-branch-policy-review',
          title: 'Examen de politique inter-directions',
          branch: 'Secteur des affaires réglementaires',
          audience: 'intermediate',
          situation:
            "Une proposition de politique nécessite un examen de la part de plusieurs perspectives de direction avant d'aller à une présentation au CT.",
          approach: [
            "Demandez à Nova d'examiner le document du point de vue de chaque intervenant séquentiellement.",
            'Demandez un tableau consolidé des enjeux avec des cotes de gravité.',
            'Faites rédiger par Nova des notes de réponse pour chaque préoccupation identifiée.',
            "Faites une vérification finale de cohérence sur l'ensemble du dossier.",
          ],
          samplePrompt:
            'Examinez cette proposition de politique de trois perspectives : (1) impact financier (optique du BCG), (2) faisabilité de la mise en œuvre numérique (optique du DPI), et (3) implications pour la gestion des personnes (optique du BDPRH). Pour chaque perspective, identifiez 2-3 préoccupations et évaluez leur gravité comme Élevée/Moyenne/Faible.',
          checks: [
            'Chaque perspective reflète-t-elle les préoccupations réelles de cette direction?',
            'Les cotes de gravité sont-elles justifiées par un raisonnement spécifique?',
            'Avez-vous vérifié que le texte de la politique soutient réellement les préoccupations identifiées?',
          ],
        },
        {
          id: 'data-accuracy-validation',
          title: "Validation de l'exactitude des données",
          branch: 'Secteur de la gestion des dépenses',
          audience: 'pro',
          situation:
            'Un document de synthèse financière contient plusieurs points de données qui doivent être vérifiés avant que le SMA ne donne son approbation.',
          approach: [
            'Téléversez les données sources à côté du document de synthèse.',
            'Demandez à Nova de croiser chaque point de données du résumé avec la source.',
            "Demandez un rapport d'écarts en format tableau.",
            'Faites suggérer par Nova les valeurs corrigées avec des citations de la source.',
          ],
          samplePrompt:
            'Croisez les points de données dans la note de synthèse ci-jointe avec la feuille de calcul source. Créez un tableau avec les colonnes : Point de donnée | Valeur résumé | Valeur source | Concordance (Oui/Non) | Notes. Signalez tout écart et suggérez des corrections.',
          checks: [
            'Avez-vous vérifié indépendamment au moins les écarts signalés?',
            'Les citations de la source sont-elles exactes et traçables?',
            'Y avait-il des points de données dans le résumé non trouvés dans la source?',
          ],
        },
      ],
      checklist: [
        'Affirmations critiques vérifiées aux sources.',
        'Éléments sensibles validés par responsables.',
        'Recommandation appuyée par preuves et limites connues.',
      ],
    },
    {
      id: 'advanced-operations',
      title: 'Opérations avancées (fonctionnalités activées)',
      summary:
        'Exploiter de façon responsable les capacités avancées activées: contexte fichier, requêtes réutilisables, sorties structurées.',
      icon: 'Zap',
      audiences: ['pro'],
      objectives: [
        'Concevoir des flux réutilisables pour tâches récurrentes.',
        'Combiner contexte fichier et gabarits de requêtes.',
        'Capitaliser l’apprentissage d’équipe avec versions de requêtes.',
      ],
      sections: [
        {
          title: 'Patron de flux avancé',
          body: `Découpez le travail complexe en étapes:

- Étape 1: ingestion et normalisation
- Étape 2: analyse selon critères
- Étape 3: QA puis version finale`,
        },
        {
          title: 'Gouvernance de bibliothèque de requêtes',
          body: `Pour les requêtes partagées:

- audience et cas d'usage explicites
- limites connues
- mise à jour après changement de politique
- suivi des versions et du propriétaire`,
        },
        {
          title: 'Patron de fiabilité agentique',
          body: `Pour les tâches plus sensibles, appliquez un patron de fiabilité:

- demander les hypothèses avant la réponse finale
- séparer la planification de l'exécution
- prévoir une branche explicite "information insuffisante"
- imposer une auto-vérification finale contre le schéma demandé`,
        },
      ],
      templates: [
        {
          id: 'advanced-workflow-v1',
          title: 'Contrôleur de flux en trois étapes',
          description: 'Orchestration ingestion, analyse et QA.',
          branch: 'Interdirection',
          template: `Exécute ce flux en séquence:

Étape 1 - Normaliser les sources:
{{source_material}}

Étape 2 - Analyser selon critères:
{{criteria}}

Étape 3 - QA:
- affirmations non appuyées
- enjeux de politique
- problèmes de clarté

Sortie finale:
{{final_output_format}}`,
        },
      ],
      scenarios: [
        {
          id: 'advanced-scenario-1',
          title: 'Cycle d’amélioration de groupe de requêtes',
          branch: 'Utilisateurs avancés interdirections',
          audience: 'pro',
          situation: 'Réduire les cycles de révision sur des livrables récurrents.',
          approach: [
            'Partir d’une requête de base et documenter les échecs.',
            'Ajuster contexte et contraintes après chaque revue.',
            'Publier la version stable dans la bibliothèque partagée.',
          ],
          samplePrompt:
            'À partir de ces commentaires de relecture, améliorez ce gabarit de requête pour réduire l’ambiguïté et produire des brouillons plus décisionnels.',
          checks: [
            'Les révisions répondent à des problèmes observés.',
            'Les notes de version expliquent le changement.',
          ],
        },
        {
          id: 'multi-stage-document-pipeline',
          title: 'Pipeline de documents multi-étapes',
          branch: "Bureau du dirigeant principal de l'information",
          audience: 'pro',
          situation:
            "Vous devez traiter un lot de rapports d'état de projet à travers un pipeline d'analyse cohérent.",
          approach: [
            'Concevez une chaîne de requêtes en 3 étapes : ingestion → analyse → AQ.',
            'Testez la chaîne avec un document avant de traiter le lot.',
            'Utilisez des schémas de sortie cohérents à chaque étape pour la comparabilité.',
            'Construisez une requête de synthèse finale qui agrège les analyses individuelles.',
          ],
          samplePrompt:
            "Étape 1 (Ingestion) : Extrayez de ce rapport d'état de projet : nom du projet, statut RAG, risques clés (max 3), bloqueurs (max 3), et prochaine étape importante avec date. Sortie en JSON. Étape 2 (Analyse) : En utilisant les données extraites, évaluez si le projet est en bonne voie et identifiez l'action prioritaire la plus importante. Étape 3 (AQ) : Examinez l'analyse par rapport au rapport original et signalez toute affirmation non étayée.",
          checks: [
            'Chaque étape produit-elle des résultats cohérents qui alimentent proprement la suivante?',
            "Avez-vous validé le pipeline avec au moins 2 documents d'entrée différents?",
            "Les résultats de l'étape AQ détectent-ils réellement les erreurs des étapes précédentes?",
          ],
        },
        {
          id: 'prompt-template-governance',
          title: 'Gouvernance des modèles de requêtes',
          branch: 'Inter-directions',
          audience: 'pro',
          situation:
            "Votre équipe a créé 15+ modèles de requêtes et a besoin d'un processus de gouvernance pour maintenir la qualité et la cohérence.",
          approach: [
            "Demandez à Nova d'examiner chaque modèle selon une grille de qualité.",
            'Identifiez les modèles avec des objectifs qui se chevauchent pour consolidation.',
            'Créez une structure de versionnement et de journal des modifications.',
            "Rédigez une politique de gouvernance des modèles pour adoption par l'équipe.",
          ],
          samplePrompt:
            'Examinez ces 5 modèles de requêtes et évaluez chacun selon : (1) clarté des instructions, (2) utilisation appropriée des variables, (3) spécificité du schéma de sortie, (4) alignement avec les lignes directrices de ton du SCT. Notez chacun de 1 à 5 et recommandez des améliorations spécifiques. Identifiez également les modèles qui se chevauchent dans leur objectif et devraient être consolidés.',
          checks: [
            'Les notes de qualité sont-elles cohérentes et justifiées?',
            "Les recommandations d'amélioration traitent-elles des faiblesses réelles?",
            'Le processus de gouvernance est-il pratique pour la taille de votre équipe?',
          ],
        },
      ],
      checklist: [
        'Le flux utilise uniquement les fonctions Nova activées.',
        'Les requêtes partagées incluent propriétaire, audience et limites.',
        'Les mises à jour sont versionnées après rétroaction.',
      ],
    },
  ],
  resources: [
    {
      id: 'tbs-responsible-ai',
      label: 'Utilisation responsable de l’IA générative (Gouvernement du Canada)',
      description: 'Guide de base pour un usage sûr et responsable dans la fonction publique.',
      href: 'https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/innovations-gouvernementales-numeriques/utilisation-responsable-ai/guide-utilisation-intelligence-artificielle-generative.html',
    },
    {
      id: 'nova-terms',
      label: 'Conditions générales Nova',
      description: 'Ouvrir la fenêtre des conditions générales utilisée pour l’accès à Nova.',
      href: '#terms',
    },
    {
      id: 'nova-data-handling-notice',
      label:
        'Avis de Nova sur le traitement des données et la protection des renseignements personnels',
      description:
        'Consultez les règles concernant les conversations, les fichiers, les mémoires, les accès, la conservation, les fournisseurs et les incidents.',
      href: '#privacy',
    },
    {
      id: 'prompt-library',
      label: 'Bibliothèque de requêtes Nova',
      description: 'Parcourir et adapter des requêtes partagées pour les flux du SCT.',
      href: '/prompts',
    },
    {
      id: 'openai-prompt-best-practices',
      label: 'OpenAI - meilleures pratiques de rédactique',
      description: 'Référence officielle OpenAI pour les fondamentaux appliqués dans ce centre.',
      href: 'https://help.openai.com/en/articles/6654000-best-practices-for-prompt-engineering-with-the-openai-api',
    },
    {
      id: 'gc-generative-ai-daily-work',
      label: 'L’IA générative dans votre travail quotidien (Gouvernement du Canada)',
      description: 'Conseils pratiques pour un usage responsable dans la fonction publique.',
      href: 'https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/innovations-gouvernementales-numeriques/utilisation-responsable-ai/ia-generative-votre-travail-quotidien.html',
    },
    {
      id: 'openai-current-model-guide',
      label: 'OpenAI - guide actuel des modèles',
      description: 'Guide officiel actuel; confirmez les contrôles exposés par Nova.',
      href: 'https://developers.openai.com/api/docs/guides/latest-model',
    },
    {
      id: 'openai-deep-research',
      label: 'OpenAI - guide de recherche approfondie',
      description:
        'Contexte externe sur les plans, les sources, la progression et les rapports cités.',
      href: 'https://help.openai.com/en/articles/10500283-deep-research-in-chatgpt',
    },
    {
      id: 'openai-academy',
      label: 'OpenAI Academy',
      description: 'Ressources externes sur les fondements, l’IA appliquée et les processus.',
      href: 'https://openai.com/academy/',
    },
    {
      id: 'gc-agentic-ai-guide',
      label: 'Guide du GC sur l’intelligence artificielle agentive',
      description:
        'Conseils actuels sur l’autonomie limitée, la récupérabilité, les permissions, la surveillance et les points d’intervention humaine.',
      href: 'https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/innovations-gouvernementales-numeriques/utilisation-responsable-ai/guide-utilisation-intelligence-artificielle-agentive.html',
    },
    {
      id: 'csps-generative-ai',
      label: 'EFPC : Utiliser l’IA générative au gouvernement du Canada',
      description: 'Cours fondamental actuel du gouvernement du Canada (DDN321).',
      href: 'https://catalogue.csps-efpc.gc.ca/product?catalog=DDN321&cm_locale=fr',
    },
    {
      id: 'gc-ai-strategy',
      label: 'Stratégie en matière d’IA pour la fonction publique fédérale 2025–2027',
      description:
        'Contexte stratégique pour l’adoption responsable, les talents, l’infrastructure et la confiance.',
      href: 'https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/innovations-gouvernementales-numeriques/utilisation-responsable-ai/gc-ai-strategie-apercu.html',
    },
    {
      id: 'openai-workspace-agents',
      label: 'OpenAI Academy : agents d’espace de travail',
      description:
        'Contenu externe; appliquez les règles Nova de classification, de permission et de gouvernance.',
      href: 'https://academy.openai.com/public/clubs/work-users-ynjqu/resources/workspace-agents',
    },
  ],
});

const getFrContent = (protectedBEnabled = false): LearningHubContent =>
  buildLearningHubContent(getFrDraft(protectedBEnabled), getFrAcademyExtension(protectedBEnabled));

const frContent = getFrContent();

export { getFrContent };
export default frContent;
