import { getFrAcademyExtension } from '../learning/academy.fr';
import { ACADEMY_CONTENT_VERSION } from '../learning/academy.shared';
import { createFAQMetadataResolver } from './academy.shared';
import type { FAQCategoryId, FAQContentExtension } from './types';

const availabilityByCategory: Record<FAQCategoryId, string> = {
  'getting-started':
    'Les conseils de navigation de base s’appliquent dans Nova. Les commandes peuvent évoluer avec le produit.',
  'privacy-security':
    'Respectez toujours la classification affichée dans Nova et les politiques actuelles. Arrêtez lorsqu’aucun processus approuvé n’est disponible.',
  'conversations-prompts':
    'Le contexte, la mémoire et les commandes dépendent de la configuration actuelle de Nova.',
  'files-documents':
    'Les formats, limites, bases de connaissances et outils d’analyse dépendent du mode, de l’agent, de la classification et de la configuration.',
  'models-features':
    'Les modèles, contrôles, quotas et outils changent. Les sélecteurs et commandes visibles dans Nova font foi.',
  'research-evidence':
    'La recherche Web publique et la recherche approfondie sont réservées au mode non classifié et dépendent de la configuration, de l’agent, du mode et des permissions. Protégé B n’offre aucun de ces outils Web publics. L’analyse de sources est réservée à Protégé B et exige la recherche Protégé B ainsi qu’un fichier ou une base de connaissances sélectionné.',
  'agents-workflows':
    'Les agents, le Créateur d’agents, les compétences et les sous-agents apparaissent seulement lorsqu’ils sont activés pour votre rôle et processus.',
  'accessibility-official-languages':
    'Nova peut appuyer des brouillons bilingues et accessibles, mais les révisions linguistique, spécialisée, d’accessibilité et de publication demeurent nécessaires.',
  troubleshooting:
    'Les mesures de récupération dépendent du navigateur, de la session, du rôle, de la configuration et de l’état du service.',
  'policies-responsible-use':
    'Les politiques actuelles du SCT et du gouvernement du Canada ainsi que le processus normal d’approbation ont préséance.',
};

const categoryKeywords: Record<FAQCategoryId, string[]> = {
  'getting-started': ['commencer', 'accès', 'navigateur', 'navigation', 'tutoriel'],
  'privacy-security': ['vie privée', 'sécurité', 'classification', 'protégé', 'conservation'],
  'conversations-prompts': ['conversation', 'requête', 'contexte', 'mémoire', 'modèle'],
  'files-documents': ['fichier', 'téléverser', 'document', 'tableur', 'base de connaissances'],
  'models-features': ['modèle', 'mode', 'conversation', 'travail', 'raisonnement', 'capacité'],
  'research-evidence': [
    'recherche Web',
    'recherche approfondie',
    'sources',
    'citations',
    'preuves',
  ],
  'agents-workflows': ['agent', 'créateur', 'compétence', 'sous-agent', 'processus'],
  'accessibility-official-languages': [
    'français',
    'anglais',
    'langues officielles',
    'accessibilité',
    'traduction',
  ],
  troubleshooting: ['erreur', 'lent', 'manquant', 'soutien', 'supprimer'],
  'policies-responsible-use': [
    'politique',
    'responsable',
    'vérifier',
    'approbation',
    'commentaires',
  ],
};

export const getFrFAQExtension = (protectedBEnabled: boolean): FAQContentExtension => ({
  contentVersion: ACADEMY_CONTENT_VERSION,
  labels: {
    lastVerifiedLabel: 'Dernière vérification',
    sourcesLabel: 'Sources',
    relatedLearningLabel: 'Apprentissage connexe',
    openFeatureLabel: 'Ouvrir dans Nova',
    configurationNoticeLabel: 'La disponibilité dépend de votre configuration Nova actuelle.',
  },
  additionalItemsByCategory: {
    'privacy-security': [
      {
        id: 'ps-8',
        question: 'Comment la mémoire et la personnalisation touchent-elles la vie privée?',
        answer:
          'Une nouvelle conversation commence avec un contexte vierge, mais une mémoire sauvegardée et activée peut encore personnaliser les conversations. Ne traitez pas la mémoire comme une source faisant autorité et n’y conservez rien hors des limites approuvées de classification et de vie privée. Utilisez les commandes visibles dans Nova pour examiner, corriger ou supprimer une mémoire. Si elles ne sont pas visibles, la fonction peut ne pas être activée.',
      },
    ],
    'conversations-prompts': [
      {
        id: 'cp-8',
        question: 'Quelle est la différence entre le contexte de conversation et la mémoire?',
        answer:
          'Le **contexte de conversation** regroupe les messages et les documents disponibles dans la conversation actuelle. Une nouvelle conversation repart avec un contexte vierge. La **mémoire**, lorsqu’elle est activée, peut conserver certaines préférences ou informations utiles entre les conversations. Les fichiers ne suivent pas automatiquement et la mémoire n’est pas une preuve vérifiée. Utilisez les commandes visibles pour examiner ou supprimer l’information sauvegardée.',
      },
    ],
    'files-documents': [
      {
        id: 'fd-6',
        question: 'Quand utiliser un fichier, une base de connaissances ou l’analyse de sources?',
        answer:
          'Joignez un **fichier** pour du matériel nécessaire dans une conversation. Utilisez une **base de connaissances** lorsqu’un agent ou un processus activé doit réutiliser un ensemble approuvé de références. L’**analyse de sources** est réservée à Protégé B : la recherche Protégé B doit être activée et vous devez d’abord joindre un fichier ou sélectionner une base de connaissances. Elle s’en tient à ces sources et ne cherche pas sur le Web public. Demandez toujours l’emplacement source des affirmations importantes.',
      },
    ],
    'models-features': [
      {
        id: 'mf-6',
        question: 'Quand utiliser Conversation plutôt que Travail?',
        answer:
          'Utilisez **Conversation** pour des questions rapides, la rédaction, l’exploration et l’itération. Utilisez **Travail** pour un livrable structuré ou une tâche à plusieurs étapes qui bénéficie d’un plan, d’outils ou de fichiers. Travail ne change pas la limite de classification et n’est pas automatiquement plus exact. Choisissez selon le résultat, puis utilisez seulement les capacités visibles et activées.',
      },
      {
        id: 'mf-7',
        question: 'Que change l’effort de raisonnement?',
        answer:
          'L’effort de raisonnement contrôle la quantité de travail appliquée avant la réponse lorsque le modèle sélectionné offre ce réglage. Un effort supérieur peut aider pour une analyse difficile, mais peut prendre plus de temps et n’est pas toujours préférable. Commencez par Auto ou le réglage le plus faible qui atteint votre norme, puis comparez un cas représentatif. Précisez la longueur séparément dans la requête.',
      },
    ],
  },
  additionalCategories: [
    {
      id: 'research-evidence',
      title: 'Recherche et données probantes',
      description:
        'Choisissez un processus, examinez les sources et produisez des preuves défendables.',
      icon: 'SearchCheck',
      items: [
        {
          id: 're-1',
          question:
            'Quand utiliser la recherche Web, la recherche approfondie ou l’analyse de sources?',
          answer:
            'Dans une conversation **non classifiée**, utilisez la **recherche Web** pour une question actuelle ciblée fondée sur quelques sources publiques, ou la **recherche approfondie** pour une question publique plus vaste exigeant un plan, une synthèse et un rapport cité. Les deux dépendent du mode, de l’agent, des permissions et de la configuration, et aucun n’est disponible dans Protégé B. Utilisez l’**analyse de sources** seulement dans **Protégé B**, lorsque la recherche Protégé B est activée et qu’un fichier ou une base de connaissances est sélectionné; elle ne cherche pas sur le Web public.',
        },
        {
          id: 're-2',
          question: 'Comment planifier une recherche approfondie?',
          answer:
            'Précisez la décision ou le livrable, la question, l’administration, la période, les types de sources, les perspectives touchées, les exclusions et le format. Demandez un plan avant le début. Examinez les sous-questions, la hiérarchie des sources, la corroboration, les limites et la règle d’arrêt. La qualité du plan tient à sa capacité de rendre la pertinence et les preuves vérifiables, non à sa longueur.',
        },
        {
          id: 're-3',
          question: 'Puis-je faire confiance à une réponse parce qu’elle contient des citations?',
          answer:
            'Non. Une citation peut exister sans appuyer la phrase voisine. Ouvrez les sources des affirmations importantes et vérifiez le passage, l’autorité, la date, l’administration et le contexte. Indiquez preuve directe, inférence, contradiction ou absence d’appui. Ne citez pas un extrait de résultats de recherche comme s’il s’agissait de la source et n’acceptez pas une liste impossible à vérifier.',
        },
        {
          id: 're-4',
          question:
            'Les outils de recherche peuvent-ils accéder à de l’information interne ou protégée?',
          answer:
            'La recherche Web publique et la recherche approfondie sont réservées au mode non classifié et ne peuvent pas être utilisées dans Protégé B. Elles n’accèdent pas aux systèmes internes. Dans Protégé B, utilisez l’analyse de sources seulement lorsque la recherche Protégé B est activée et après avoir joint un fichier approuvé ou sélectionné une base de connaissances approuvée. Elle s’en tient à ces sources et n’accède pas au Web public. Si la source ou la classification requise n’est pas disponible, arrêtez et utilisez le processus approuvé.',
        },
      ],
    },
    {
      id: 'agents-workflows',
      title: 'Agents, compétences et processus',
      description: 'Comprenez les agents, les compétences, les sous-agents et leur gouvernance.',
      icon: 'Bot',
      items: [
        {
          id: 'aw-1',
          question: 'Qu’est-ce qu’un agent dans Nova?',
          answer:
            'Un agent est une configuration réutilisable de Nova avec un objectif, des instructions, des connaissances, des capacités et des limites. Utilisez-le lorsqu’un rôle répétitif exige plus qu’une requête ponctuelle. L’agent ne devient pas une autorité responsable : les utilisateurs et le processus d’approbation demeurent responsables des preuves, des décisions et de la publication.',
        },
        {
          id: 'aw-2',
          question: 'Dois-je créer une requête, une compétence ou un agent?',
          answer:
            'Utilisez une **requête** pour une demande réutilisable qui exige encore du jugement. Utilisez une **compétence** pour une méthode, une liste ou une procédure répétitive qu’un agent activé peut appliquer. Utilisez un **agent** lorsqu’un rôle durable exige ses propres instructions, connaissances, capacités et limites. Choisissez l’élément le plus simple qui rend le travail sûr et cohérent.',
        },
        {
          id: 'aw-3',
          question: 'Que sont les sous-agents et quand faut-il les utiliser?',
          answer:
            'Un sous-agent traite une partie bornée d’un processus et retourne son résultat. Utilisez-en un lorsque le travail possède une entrée, une limite de preuves, un format et des critères d’acceptation clairs. Évitez la délégation si la tâche est petite, le mandat ambigu ou le résultat impossible à inspecter. Un sous-agent n’élargit jamais la classification ni les permissions du processus.',
        },
        {
          id: 'aw-4',
          question: 'Comment créer un agent sûr?',
          answer:
            'Avant d’ouvrir le Créateur d’agents, définissez les utilisateurs, le résultat, les entrées permises, la classification, les connaissances faisant autorité, les capacités minimales, les actions interdites, le format, l’escalade et les points d’intervention humaine. Appliquez l’autonomie limitée et le moindre privilège. Si l’agent peut agir, prévoyez des aperçus, journaux, mécanismes d’arrêt, versions, retours arrière ou une autre voie de récupération. Testez aussi les actions partielles, la récupération et les régressions.',
        },
        {
          id: 'aw-5',
          question: 'Quelles preuves faut-il avant de partager un agent ou une compétence?',
          answer:
            'Une démonstration réussie ne suffit pas. Désignez une responsable, consignez le public et les limites, définissez le comportement attendu et testez les cas normaux, limites, interdits et de régression. Recommencez après tout changement aux instructions, modèles, connaissances, outils, compétences, sous-agents ou politiques. L’approbation et la publication importantes demeurent humaines.',
        },
      ],
    },
    {
      id: 'accessibility-official-languages',
      title: 'Accessibilité et langues officielles',
      description: 'Créez des brouillons bilingues équivalents et des structures accessibles.',
      icon: 'Languages',
      items: [
        {
          id: 'ol-1',
          question: 'Comment créer du contenu bilingue avec Nova?',
          answer:
            'Fournissez l’objectif, le public, les sources et la terminologie approuvée. Demandez des versions française et anglaise appariées avec la même structure et les mêmes engagements, plutôt qu’une traduction mot à mot. Comparez les deux versions à la source. Le matériel important ou public exige toujours une révision qualifiée des langues officielles, du contenu et de l’approbation.',
        },
        {
          id: 'ol-2',
          question: 'Nova peut-il rendre un document accessible?',
          answer:
            'Nova peut suggérer des titres descriptifs, du langage clair, des liens explicites, des tableaux simples, des ébauches de texte de remplacement et des solutions à l’information transmise uniquement par la couleur ou la position. Ces suggestions ne prouvent pas que le résultat final est accessible. Appliquez les directives approuvées et effectuez la révision d’accessibilité requise.',
        },
        {
          id: 'ol-3',
          question: 'Puis-je me fier à Nova pour traduire un document officiel?',
          answer:
            'Traitez la traduction générée comme un brouillon. Un texte fluide ne prouve pas un sens juridique, stratégique, opérationnel ou de programme équivalent. Fournissez la terminologie approuvée, conservez les ambiguïtés plutôt que de deviner et transmettez les formulations importantes à des personnes qualifiées. Les deux versions doivent suivre le processus normal d’approbation.',
        },
      ],
    },
  ],
  resolveItemMetadata: createFAQMetadataResolver(protectedBEnabled, {
    availabilityByCategory,
    categoryKeywords,
    productUpdateTrigger:
      'Réviser après une version ou un changement pertinent de Nova, ou dans un délai de 30 jours.',
    policyUpdateTrigger:
      'Réviser lorsque les directives du GC ou du SCT changent, et au moins chaque trimestre.',
  }),
  sources: getFrAcademyExtension(protectedBEnabled).sources,
});
