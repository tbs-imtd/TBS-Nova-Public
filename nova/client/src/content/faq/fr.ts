import type { FAQContent, FAQContentDraft } from './types';
import { getFrFAQExtension } from './academy.fr';
import { buildFAQContent } from './model';

const getFrProtectedBAnswer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? '**Protégé A et Protégé B : oui, avec des limites. Renseignements classifiés : non.** Vous pouvez utiliser des renseignements Protégé A et Protégé B seulement dans le flux Protégé B avec l’agent Protégé B sélectionné. Utilisez les conversations non classifiées pour le travail non classifié.\n\nNe saisissez pas de renseignements Protégé C ou classifiés, y compris Confidentiel, Secret ou Très secret. Les renseignements confidentiels du Cabinet, les renseignements protégés par le privilège relatif au litige, les renseignements confidentiels liés aux négociations et les renseignements protégés par le secret professionnel de l’avocat peuvent être saisis seulement dans le flux Protégé B, lorsqu’un administrateur a activé la prise en charge des réserves, indiquée par l’étiquette **+ Réserves** sur l’option Protégé B. Si cette étiquette n’est pas affichée, ne saisissez jamais ces renseignements, quelle que soit la classification ou la cote.\n\nConsultez toujours les directives de classification des données du SCT avant de partager du contenu avec Nova.'
    : '**Non.** Nova est approuvé pour les renseignements **non classifiés** uniquement. N’entrez pas de données Protégé A, Protégé B ou classifiées dans les conversations.\n\nCela inclut :\n- Les renseignements personnels (NAS, numéros d’employé, évaluations de rendement)\n- Les documents confidentiels du Cabinet ou les avis stratégiques avant publication\n- Les détails opérationnels sensibles en matière de sécurité\n\nConsultez toujours les directives de classification des données du SCT avant de partager du contenu avec Nova.';

const getFrAllowedClassificationsAnswer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? 'Nova prend en charge le travail **non classifié** dans les conversations non classifiées. Lorsque le flux Protégé B est activé, les renseignements **Protégé A** et **Protégé B** peuvent être utilisés dans une conversation Protégé B avec l’agent Protégé B.\n\nUne conversation non classifiée peut devenir Protégé B si vous sélectionnez Protégé B ou téléversez du contenu protégé. Une fois qu’une conversation est Protégé B, elle ne peut pas être ramenée au mode non classifié. Si vous n’êtes pas certain de la classification de votre contenu, consultez votre gestionnaire ou votre équipe de gestion de l’information ministérielle avant de le saisir.'
    : 'Seuls les renseignements **non classifiés** peuvent être utilisés avec Nova. Si vous n’êtes pas certain de la classification de votre contenu, consultez votre gestionnaire ou votre équipe de gestion de l’information ministérielle avant de le saisir.';

const getFrUploadedFilesAnswer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? 'Les fichiers téléversés sont traités pour fournir la fonction demandée et peuvent être conservés avec la conversation ou selon les exigences de sécurité, d’audit, juridiques ou de gestion des documents. Consultez l’Avis de Nova sur le traitement des données et l’avis de conservation intégré pour connaître le cycle de vie applicable.\n\nLes classifications de documents acceptées sont **non classifié**, **Protégé A** et **Protégé B**. Les fichiers Protégé A et Protégé B doivent être utilisés dans le flux Protégé B et peuvent promouvoir la conversation vers Protégé B. Les fichiers Protégé C et classifiés, y compris Confidentiel, Secret ou Très secret, ne sont pas permis. Les renseignements confidentiels du Cabinet, les renseignements protégés par le privilège relatif au litige, les renseignements confidentiels liés aux négociations et les renseignements protégés par le secret professionnel de l’avocat peuvent être téléversés seulement dans le flux Protégé B, lorsqu’un administrateur a activé la prise en charge des réserves, indiquée par l’étiquette **+ Réserves** sur l’option Protégé B; ces fichiers sont traités comme Protégé B. Si cette étiquette n’est pas affichée, ne téléversez jamais ces renseignements, quelle que soit la classification ou la cote.'
    : 'Les fichiers téléversés sont traités pour fournir la fonction demandée et peuvent être conservés avec la conversation ou selon les exigences de sécurité, d’audit, juridiques ou de gestion des documents. Consultez l’Avis de Nova sur le traitement des données et l’avis de conservation intégré pour connaître le cycle de vie applicable. Ne téléversez pas de renseignements protégés ou classifiés, de renseignements confidentiels du Cabinet, de contenu privilégié, de justificatifs d’identité ou de secrets.';

const getFrResponsibleUseAnswer = (protectedBEnabled: boolean) =>
  protectedBEnabled
    ? 'Les orientations du gouvernement du Canada sur l’utilisation responsable de l’IA comprennent :\n\n- **Transparence :** Soyez ouvert lorsque des outils d’IA ont aidé votre travail.\n- **Responsabilité :** Vous êtes responsable des résultats, pas l’IA.\n- **Équité :** Soyez conscient des biais potentiels dans le contenu généré par l’IA.\n- **Confidentialité :** Les renseignements personnels ou sensibles doivent correspondre à la classification sélectionnée et au processus de traitement approuvé.\n- **Qualité :** Vérifiez et affinez toujours les résultats de l’IA avant utilisation.\n\nConsultez le guide *Utilisation responsable de l’IA générative* accessible depuis le pied de page de Nova.'
    : 'Les orientations du gouvernement du Canada sur l’utilisation responsable de l’IA comprennent :\n\n- **Transparence :** Soyez ouvert lorsque des outils d’IA ont aidé votre travail.\n- **Responsabilité :** Vous êtes responsable des résultats, pas l’IA.\n- **Équité :** Soyez conscient des biais potentiels dans le contenu généré par l’IA.\n- **Confidentialité :** Ne saisissez jamais de renseignements personnels ou sensibles.\n- **Qualité :** Vérifiez et affinez toujours les résultats de l’IA avant utilisation.\n\nConsultez le guide *Utilisation responsable de l’IA générative* accessible depuis le pied de page de Nova.';

const getFrDraft = (protectedBEnabled = false): FAQContentDraft => ({
  title: 'Foire aux questions',
  subtitle: 'Trouvez des r\u00e9ponses aux questions courantes sur SCT Nova',
  searchPlaceholder: 'Rechercher dans les questions et r\u00e9ponses\u2026',
  noResultsMessage:
    'Aucun r\u00e9sultat trouv\u00e9. Essayez un autre terme de recherche ou parcourez les cat\u00e9gories.',
  contactTitle: 'Vous avez encore des questions\u00a0?',
  contactDescription:
    'Rejoignez le {{SUPPORT_TEAMS_CHANNEL}} ou communiquez avec le bureau de service du SCT et nous serons heureux de vous aider.',
  categories: [
    {
      id: 'getting-started',
      title: 'Pour commencer',
      description: 'Apprenez les bases de SCT Nova et comment d\u00e9marrer.',
      icon: 'Rocket',
      items: [
        {
          id: 'gs-1',
          question: 'Qu\u2019est-ce que SCT Nova\u00a0?',
          answer:
            'SCT Nova est un assistant IA sécurisé et interne conçu pour les employés du Secrétariat du Conseil du Trésor du Canada. Il vous aide à rédiger du contenu, résumer des documents, faire du remue-méninges et explorer des sujets complexes\u2014le tout dans un environnement sécurisé du gouvernement du Canada.\n\n**Important\u00a0:** Vérifiez et validez toujours les résultats avant de les utiliser dans votre travail officiel.',
        },
        {
          id: 'gs-2',
          question: 'Comment puis-je acc\u00e9der \u00e0 Nova\u00a0?',
          answer:
            'Nova est accessible via votre navigateur Web \u00e0 l\u2019aide de vos identifiants du GC. Naviguez simplement vers l\u2019URL de Nova fournie par votre minist\u00e8re et connectez-vous avec votre compte Microsoft. Aucune installation de logiciel suppl\u00e9mentaire n\u2019est requise.',
        },
        {
          id: 'gs-3',
          question: 'Quels navigateurs sont pris en charge\u00a0?',
          answer:
            'Utilisez la version actuelle de **Microsoft Edge** ou de **Google Chrome** gérée par votre ministère sur un appareil approuvé. La prise en charge peut changer selon les exigences de sécurité et de la plateforme. Si Nova ne fonctionne pas, consignez la version du navigateur et l’erreur exacte, puis communiquez avec le soutien au lieu d’installer un logiciel non approuvé.',
        },
        {
          id: 'gs-4',
          question: 'Comment naviguer dans l\u2019interface\u00a0?',
          answer:
            'Utilisez la **barre latérale** pour les conversations et les espaces activés comme les agents, les compétences, les requêtes, les mémoires, les fichiers et les bases de connaissances. La zone centrale présente la conversation ou la tâche Travail. La zone de saisie montre le mode, la classification, le modèle ou l’agent, l’effort de raisonnement, les pièces jointes et les outils disponibles. **Nouvelle discussion** crée un contexte frais. Les commandes exactes varient selon la configuration.',
        },
        {
          id: 'gs-5',
          question: 'Puis-je utiliser Nova sur un appareil mobile\u00a0?',
          answer:
            'La prise en charge des appareils et des appareils mobiles est une décision opérationnelle qui peut changer indépendamment de cette FAQ. Utilisez Nova seulement sur un appareil et un navigateur approuvés. Consultez les directives de service actuelles ou le soutien avant de dépendre d’un processus mobile; l’affichage de la page de connexion ne constitue pas une approbation.',
        },
        {
          id: 'gs-6',
          question: 'O\u00f9 puis-je trouver des tutoriels et des guides\u00a0?',
          answer:
            'Visitez le **Centre d\u2019apprentissage** depuis le menu Aide dans le coin sup\u00e9rieur droit. Il comprend des modules \u00e9tape par \u00e9tape, des mod\u00e8les de requ\u00eates et des sc\u00e9narios concrets adapt\u00e9s aux employ\u00e9s du SCT de tous les niveaux.',
        },
      ],
    },
    {
      id: 'privacy-security',
      title: 'Confidentialit\u00e9 et s\u00e9curit\u00e9',
      description:
        'Comprenez le traitement des donn\u00e9es, la classification et les pratiques de s\u00e9curit\u00e9.',
      icon: 'Shield',
      items: [
        {
          id: 'ps-1',
          question:
            'Puis-je entrer des renseignements Prot\u00e9g\u00e9 B? Qu’en est-il des renseignements classifi\u00e9s\u00a0?',
          answer: getFrProtectedBAnswer(protectedBEnabled),
        },
        {
          id: 'ps-2',
          question: 'Quels niveaux de classification des donn\u00e9es sont permis\u00a0?',
          answer: getFrAllowedClassificationsAnswer(protectedBEnabled),
        },
        {
          id: 'ps-3',
          question:
            'Mes donn\u00e9es de conversation sont-elles stock\u00e9es\u00a0? O\u00f9\u00a0?',
          answer:
            'Nova conserve les données nécessaires au service, à l’historique et aux fonctions activées. L’emplacement, les sous-traitants, la période de conservation et l’accès administratif applicables sont régis par les Conditions d’utilisation, l’avis de confidentialité, l’autorisation de sécurité et les avis intégrés actuels. Consultez ces sources pour une réponse officielle plutôt qu’un nombre copié dans cette FAQ.',
        },
        {
          id: 'ps-4',
          question: 'Qui peut voir mes conversations\u00a0?',
          answer:
            'L’accès aux conversations est contrôlé par les permissions de Nova et les Conditions d’utilisation actuelles. Des administrateurs ou des membres autorisés du soutien peuvent y accéder pour la sécurité, l’exploitation, le dépannage, les obligations juridiques ou la conformité. Les fonctions de partage peuvent aussi changer les personnes qui ont accès à un élément. Ne supposez pas qu’aucun accès opérationnel autorisé n’est possible.',
        },
        {
          id: 'ps-5',
          question:
            'Nova utilise-t-il mes donn\u00e9es pour entra\u00eener les mod\u00e8les d\u2019IA\u00a0?',
          answer:
            'Les conditions d’utilisation des données dépendent des contrats, de l’architecture et des Conditions d’utilisation actuels de Nova. Consultez les avis de confidentialité et de service pour l’engagement officiel concernant l’entraînement par les fournisseurs, l’amélioration du service et la conservation. Ne transposez pas à Nova les conditions d’un produit d’IA grand public.',
        },
        {
          id: 'ps-6',
          question: 'Comment signaler un probl\u00e8me de s\u00e9curit\u00e9\u00a0?',
          answer:
            'Si vous soup\u00e7onnez un probl\u00e8me de s\u00e9curit\u00e9, une violation de donn\u00e9es ou une utilisation inappropri\u00e9e de Nova\u00a0:\n\n1. Cessez imm\u00e9diatement de saisir des renseignements.\n2. Communiquez avec l\u2019\u00e9quipe de s\u00e9curit\u00e9 informatique de votre minist\u00e8re.\n3. Signalez le probl\u00e8me via le {{SUPPORT_TEAMS_CHANNEL}} ou le bureau de service du SCT.\n\nN\u2019essayez pas de tester ou d\u2019exploiter des vuln\u00e9rabilit\u00e9s potentielles.',
        },
        {
          id: 'ps-7',
          question: '\u00c0 quelles normes de conformit\u00e9 Nova r\u00e9pond-il\u00a0?',
          answer:
            'Nova doit respecter les politiques applicables de sécurité et de vie privée du Conseil du Trésor, les exigences infonuagiques du GC, son autorisation de sécurité et ses cas d’utilisation approuvés. La **Directive sur la prise de décisions automatisée** peut s’appliquer à un système décisionnel, mais l’utilisation d’un assistant ne détermine pas à elle seule la portée. Demandez aux responsables de la sécurité, de la vie privée ou des politiques les preuves actuelles lorsqu’une déclaration formelle est requise.',
        },
      ],
    },
    {
      id: 'conversations-prompts',
      title: 'Conversations et requêtes',
      description: 'Tirez le meilleur parti de vos interactions avec Nova.',
      icon: 'MessageSquare',
      items: [
        {
          id: 'cp-1',
          question: 'Comment d\u00e9marrer une nouvelle conversation\u00a0?',
          answer:
            'Cliquez sur **Nouvelle discussion**. La conversation commence avec un contexte frais : les anciens messages et fichiers ne deviennent pas automatiquement des preuves dans la nouvelle discussion. Toutefois, une **mémoire** sauvegardée et activée peut encore personnaliser les conversations. Utilisez les commandes visibles pour examiner ou supprimer les mémoires et ne les traitez jamais comme une source faisant autorité.',
        },
        {
          id: 'cp-2',
          question: 'Puis-je avoir plusieurs conversations en m\u00eame temps\u00a0?',
          answer:
            'Oui. Toutes vos conversations sont list\u00e9es dans la barre lat\u00e9rale. Cliquez sur n\u2019importe quelle conversation pour y revenir. Vous pouvez renommer les conversations en cliquant sur le titre pour mieux vous organiser.',
        },
        {
          id: 'cp-3',
          question: 'Comment r\u00e9diger des requêtes efficaces\u00a0?',
          answer:
            'Les bonnes requêtes sont sp\u00e9cifiques et fournissent du contexte. Voici quelques conseils\u00a0:\n\n- **Soyez pr\u00e9cis\u00a0:** Au lieu de \u00ab\u00a0R\u00e9sume ceci\u00a0\u00bb, essayez \u00ab\u00a0R\u00e9sume cette note d\u2019information en 3 points pour un auditoire de niveau DG.\u00a0\u00bb\n- **Fournissez du contexte\u00a0:** Indiquez \u00e0 Nova votre r\u00f4le, l\u2019auditoire et le format souhait\u00e9.\n- **It\u00e9rez\u00a0:** Si la premi\u00e8re r\u00e9ponse n\u2019est pas tout \u00e0 fait juste, affinez votre requête plut\u00f4t que de recommencer.\n- **Utilisez des exemples\u00a0:** Montrez \u00e0 Nova le format souhait\u00e9 en fournissant un mod\u00e8le.\n\nVisitez le **Centre d\u2019apprentissage** pour plus de strat\u00e9gies et de mod\u00e8les de requ\u00eates.',
        },
        {
          id: 'cp-4',
          question: 'Qu\u2019est-ce que le contexte au niveau du syst\u00e8me\u00a0?',
          answer:
            'Certaines conversations peuvent avoir des instructions pr\u00e9d\u00e9finies (requ\u00eates syst\u00e8me) qui guident le comportement de Nova\u2014par exemple, r\u00e9pondre dans un ton ou un format particulier. Celles-ci sont configur\u00e9es par les administrateurs ou via des pr\u00e9r\u00e9glages de requ\u00eates et aident \u00e0 adapter Nova pour des t\u00e2ches sp\u00e9cifiques.',
        },
        {
          id: 'cp-5',
          question: 'Puis-je modifier ou supprimer des messages\u00a0?',
          answer:
            'Vous pouvez modifier un message que vous avez d\u00e9j\u00e0 envoy\u00e9 en survolant celui-ci et en cliquant sur l\u2019ic\u00f4ne de modification. L\u2019IA reg\u00e9n\u00e9rera sa r\u00e9ponse en fonction de votre message mis \u00e0 jour. Vous pouvez \u00e9galement supprimer des conversations individuelles depuis la barre lat\u00e9rale.',
        },
        {
          id: 'cp-6',
          question: 'Combien de temps les conversations sont-elles conserv\u00e9es\u00a0?',
          answer:
            'L’avis de conservation affiché dans l’interface actuelle de Nova et les Conditions d’utilisation font foi. La période peut changer selon le déploiement, la classification ou la politique et ne doit pas être figée dans le contenu. La suppression dans l’interface et les cycles de sauvegarde, d’audit ou de conservation juridique peuvent être différents. Consultez la responsable du service ou de la gestion de l’information pour une réponse officielle.',
        },
        {
          id: 'cp-7',
          question: 'Que sont les mod\u00e8les de requ\u00eates et comment les utiliser\u00a0?',
          answer:
            'Les mod\u00e8les de requ\u00eates sont des requ\u00eates pr\u00e9r\u00e9dig\u00e9es con\u00e7ues pour des t\u00e2ches courantes comme r\u00e9sumer des documents, r\u00e9diger des courriels ou cr\u00e9er des notes d\u2019information. Vous pouvez les trouver dans\u00a0:\n\n- Le **Centre d\u2019apprentissage** (organis\u00e9 par cas d\u2019utilisation)\n- La biblioth\u00e8que de **requ\u00eates** (accessible depuis le tableau de bord)\n\nLes mod\u00e8les vous font gagner du temps et vous aident \u00e0 obtenir des r\u00e9sultats coh\u00e9rents et de haute qualit\u00e9.',
        },
      ],
    },
    {
      id: 'files-documents',
      title: 'Fichiers et documents',
      description:
        'Apprenez \u00e0 t\u00e9l\u00e9verser, analyser et travailler avec des fichiers.',
      icon: 'FileText',
      items: [
        {
          id: 'fd-1',
          question: 'Comment joindre des fichiers \u00e0 une conversation\u00a0?',
          answer:
            'Cliquez sur l\u2019**ic\u00f4ne de trombone** dans la barre d\u2019outils des messages pour joindre un fichier. Vous pouvez ensuite demander \u00e0 Nova de lire, r\u00e9sumer, analyser ou r\u00e9pondre \u00e0 des questions sur le contenu t\u00e9l\u00e9vers\u00e9.',
        },
        {
          id: 'fd-2',
          question: 'Quels types de fichiers sont pris en charge\u00a0?',
          answer:
            'Nova prend en charge une vari\u00e9t\u00e9 de formats de fichiers courants, notamment\u00a0:\n\n- **Documents\u00a0:** PDF, DOCX, TXT, PPTX, XLSX\n- **Code\u00a0:** Python, JavaScript, TypeScript et autres fichiers sources textuels\n- **Donn\u00e9es\u00a0:** CSV, JSON\n- **Images\u00a0:** PNG, JPG, GIF (pour les mod\u00e8les avec capacit\u00e9 visuelle)\n\nLa liste exacte peut varier selon votre configuration. Si un type de fichier n\u2019est pas accept\u00e9, essayez de le convertir en PDF ou TXT.',
        },
        {
          id: 'fd-3',
          question: 'Y a-t-il une limite de taille de fichier\u00a0?',
          answer:
            'Oui. La taille, le nombre, le type et les limites de traitement sont définis par la configuration actuelle et peuvent varier selon le modèle, l’agent, le mode ou l’outil. Fiez-vous à la limite affichée par le contrôle de téléversement ou le message d’erreur. Divisez un document seulement si cela ne retire pas le contexte nécessaire, et identifiez clairement chaque partie pour préserver la traçabilité.',
        },
        {
          id: 'fd-4',
          question: 'Nova peut-il lire et r\u00e9sumer des documents\u00a0?',
          answer:
            'Oui, c\u2019est l\u2019une des fonctionnalit\u00e9s les plus utiles de Nova. T\u00e9l\u00e9versez un document et demandez \u00e0 Nova de\u00a0:\n\n- Le r\u00e9sumer en points ou en paragraphe\n- Extraire les conclusions cl\u00e9s, les dates ou les mesures \u00e0 prendre\n- Le comparer avec un autre document\n- Traduire le contenu dans une autre langue\n\nV\u00e9rifiez toujours les r\u00e9sultats par rapport au document original pour en assurer l\u2019exactitude.',
        },
        {
          id: 'fd-5',
          question: 'Mes fichiers t\u00e9l\u00e9vers\u00e9s sont-ils stock\u00e9s\u00a0?',
          answer: getFrUploadedFilesAnswer(protectedBEnabled),
        },
      ],
    },
    {
      id: 'models-features',
      title: 'Mod\u00e8les et fonctionnalit\u00e9s',
      description:
        'Comprenez les mod\u00e8les d\u2019IA et les capacit\u00e9s \u00e0 votre disposition.',
      icon: 'Cpu',
      items: [
        {
          id: 'mf-1',
          question: 'Quels mod\u00e8les d\u2019IA sont disponibles\u00a0?',
          answer:
            'Les noms et versions de modèles changent plus vite que le contenu d’apprentissage. Consultez le **sélecteur de modèle** de la conversation ou le modèle attribué à l’agent sélectionné. Cette interface fait foi. Un modèle décrit dans une documentation externe n’est pas nécessairement activé dans Nova, et un modèle offert dans un mode ou une classification peut ne pas l’être dans un autre.',
        },
        {
          id: 'mf-2',
          question: 'Quelle est la diff\u00e9rence entre les mod\u00e8les\u00a0?',
          answer:
            'Les modèles diffèrent par le raisonnement, la latence, le contexte, les outils, les modalités et les quotas ou coûts. Un modèle plus récent ou plus puissant n’est pas toujours le meilleur choix. Commencez par le modèle ou l’agent par défaut du processus, testez un cas représentatif selon des critères explicites, puis changez seulement si un besoin mesuré le justifie. Vérifiez les outils et contrôles visibles, car le soutien du modèle et l’activation dans Nova sont deux questions distinctes.',
        },
        {
          id: 'mf-3',
          question: 'Y a-t-il des limites d\u2019utilisation ou des quotas\u00a0?',
          answer:
            'L\u2019utilisation peut \u00eatre soumise \u00e0 des quotas quotidiens ou mensuels selon la politique de votre minist\u00e8re. Si vous atteignez une limite, vous verrez une notification. Les quotas aident \u00e0 assurer un acc\u00e8s \u00e9quitable pour tous les utilisateurs. Pour toute question sur vos limites sp\u00e9cifiques, communiquez avec votre administrateur.',
        },
        {
          id: 'mf-4',
          question: 'Nova peut-il g\u00e9n\u00e9rer des images ou du code\u00a0?',
          answer:
            'Nova peut rédiger ou expliquer du code comme texte lorsque le modèle sélectionné le permet. L’exécution de code, la création d’artefacts et la génération d’images sont des capacités distinctes. **Les artefacts sont disponibles seulement en mode Travail**, lorsqu’ils sont activés pour l’agent sélectionné et permis par la classification, les permissions et la politique. Utilisez seulement les outils visibles. Révisez le code avant toute exécution et ne considérez pas un artefact comme preuve de l’exactitude des calculs ou des transformations.',
        },
        {
          id: 'mf-5',
          question: 'Quelles langues Nova prend-il en charge\u00a0?',
          answer:
            'Les mod\u00e8les d\u2019IA prennent en charge de nombreuses langues, avec les meilleures performances en **anglais et en fran\u00e7ais**\u2014les langues officielles du gouvernement du Canada. L\u2019interface elle-m\u00eame peut \u00eatre commut\u00e9e entre l\u2019anglais et le fran\u00e7ais \u00e0 l\u2019aide du bouton de changement de langue.\n\nD\u2019autres langues (espagnol, allemand, arabe, etc.) sont \u00e9galement prises en charge \u00e0 des niveaux de qualit\u00e9 variables.',
        },
      ],
    },
    {
      id: 'troubleshooting',
      title: 'D\u00e9pannage',
      description: 'Solutions aux probl\u00e8mes courants et comment obtenir de l\u2019aide.',
      icon: 'Wrench',
      items: [
        {
          id: 'ts-1',
          question: 'Je ne peux pas me connecter ou ma session a expir\u00e9.',
          answer:
            'Essayez ces \u00e9tapes\u00a0:\n\n1. **D\u00e9connectez-vous** et reconnectez-vous avec votre compte Microsoft du GC.\n2. **Videz le cache** et les t\u00e9moins de votre navigateur pour le domaine Nova.\n3. Essayez d\u2019utiliser une fen\u00eatre de navigateur **priv\u00e9e/navigation priv\u00e9e**.\n4. Assurez-vous d\u2019\u00eatre sur le **r\u00e9seau du GC** ou le VPN.\n\nSi le probl\u00e8me persiste, communiquez avec le soutien en indiquant le message d\u2019erreur exact.',
        },
        {
          id: 'ts-2',
          question: 'Les messages ne s\u2019envoient pas ou l\u2019application est lente.',
          answer:
            'Cela peut se produire pendant les p\u00e9riodes de forte demande ou en cas de probl\u00e8me r\u00e9seau.\n\n- V\u00e9rifiez votre **connexion Internet** et essayez de rafra\u00eechir la page.\n- **Attendez un moment** et r\u00e9essayez\u2014le service peut \u00eatre temporairement occup\u00e9.\n- Si le probl\u00e8me persiste, notez l\u2019**heure et les \u00e9tapes** que vous avez suivies et signalez-le au soutien.\n\nLes requêtes plus longues ou plus complexes prennent naturellement plus de temps \u00e0 traiter.',
        },
        {
          id: 'ts-3',
          question: 'J\u2019obtiens des r\u00e9ponses inattendues ou incorrectes.',
          answer:
            'Les mod\u00e8les d\u2019IA peuvent parfois produire des r\u00e9sultats inexacts ou inattendus. Pour am\u00e9liorer les r\u00e9sultats\u00a0:\n\n- **Reformulez votre requête** avec des directives plus pr\u00e9cises.\n- **Fournissez plus de contexte** sur ce dont vous avez besoin.\n- **Essayez un autre mod\u00e8le** \u00e0 partir du s\u00e9lecteur de mod\u00e8le.\n- **D\u00e9marrez une nouvelle conversation** si la conversation actuelle est devenue longue ou confuse.\n\nV\u00e9rifiez toujours les faits et chiffres importants de mani\u00e8re ind\u00e9pendante.',
        },
        {
          id: 'ts-4',
          question: 'Une fonctionnalit\u00e9 que je m\u2019attendais \u00e0 voir est manquante.',
          answer:
            'Certaines fonctionnalit\u00e9s peuvent \u00eatre d\u00e9sactiv\u00e9es en fonction de votre r\u00f4le, de la configuration minist\u00e9rielle ou de la politique de s\u00e9curit\u00e9. Si vous croyez que vous devriez avoir acc\u00e8s \u00e0 une fonctionnalit\u00e9 qui n\u2019est pas disponible, communiquez avec votre administrateur ou l\u2019\u00e9quipe de soutien.',
        },
        {
          id: 'ts-5',
          question: 'Comment effacer mon historique de conversations\u00a0?',
          answer:
            'Utilisez les commandes de suppression actuellement visibles dans la barre latérale ou les paramètres du compte. Les options individuelles et en bloc peuvent changer selon la configuration; cette FAQ ne promet pas leur disponibilité. Confirmez la cible avant de supprimer. La suppression de l’interface, la récupération, les sauvegardes, les audits et la conservation réglementaire peuvent suivre des cycles différents; consultez les Conditions d’utilisation pour une réponse officielle.',
        },
        {
          id: 'ts-6',
          question: 'Comment obtenir du soutien\u00a0?',
          answer:
            'Vous pouvez joindre l\u2019\u00e9quipe de soutien Nova par\u00a0:\n\n- **Teams\u00a0:** Rejoignez le {{SUPPORT_TEAMS_CHANNEL}} pour de l\u2019aide communautaire et des annonces.\n- **Bureau de service du SCT\u00a0:** Communiquez avec le bureau de service pour une assistance directe.\n\nVeuillez inclure des d\u00e9tails sur votre probl\u00e8me (messages d\u2019erreur, captures d\u2019\u00e9cran, \u00e9tapes pour reproduire) pour nous aider \u00e0 le r\u00e9soudre rapidement.',
        },
      ],
    },
    {
      id: 'policies-responsible-use',
      title: 'Politiques et utilisation responsable',
      description:
        'Lignes directrices pour utiliser l\u2019IA de mani\u00e8re responsable dans votre travail.',
      icon: 'BookOpen',
      items: [
        {
          id: 'pr-1',
          question: 'Quelles sont les conditions d\u2019utilisation\u00a0?',
          answer:
            'Les Conditions d\u2019utilisation sont pr\u00e9sent\u00e9es lors de votre premi\u00e8re connexion \u00e0 Nova et sont disponibles en tout temps depuis le pied de page ou le menu utilisateur. Elles d\u00e9crivent vos responsabilit\u00e9s, l\u2019utilisation acceptable, le traitement des donn\u00e9es et les engagements en mati\u00e8re de confidentialit\u00e9. Tous les utilisateurs doivent accepter les Conditions d\u2019utilisation avant d\u2019acc\u00e9der \u00e0 la plateforme.',
        },
        {
          id: 'pr-2',
          question: 'Comment dois-je v\u00e9rifier les r\u00e9sultats de Nova\u00a0?',
          answer:
            'Le contenu g\u00e9n\u00e9r\u00e9 par l\u2019IA doit toujours \u00eatre trait\u00e9 comme un **point de d\u00e9part, et non un produit final**. Avant d\u2019utiliser tout r\u00e9sultat dans un travail officiel\u00a0:\n\n- **V\u00e9rifiez les faits et les chiffres** aupr\u00e8s de sources faisant autorit\u00e9.\n- **R\u00e9visez le ton et l\u2019exactitude** pour vous assurer qu\u2019ils r\u00e9pondent aux normes du GC.\n- **Faites r\u00e9viser le contenu** par un expert en la mati\u00e8re lorsque c\u2019est appropri\u00e9.\n- **Ne pr\u00e9sentez jamais les r\u00e9sultats de l\u2019IA comme votre propre recherche originale** sans v\u00e9rification.',
        },
        {
          id: 'pr-3',
          question:
            'Puis-je utiliser le contenu g\u00e9n\u00e9r\u00e9 par Nova dans des documents officiels\u00a0?',
          answer:
            'Oui, mais avec une r\u00e9vision appropri\u00e9e. Le texte g\u00e9n\u00e9r\u00e9 par Nova peut \u00eatre un brouillon ou un point de d\u00e9part utile pour des documents officiels comme des notes d\u2019information, des rapports ou des communications. Cependant\u00a0:\n\n- Vous \u00eates **responsable de l\u2019exactitude** de tout contenu que vous publiez ou soumettez.\n- **R\u00e9visez et modifiez** toujours les r\u00e9sultats pour respecter vos normes de qualit\u00e9.\n- Suivez les directives de votre minist\u00e8re sur la divulgation du contenu assist\u00e9 par l\u2019IA.',
        },
        {
          id: 'pr-4',
          question:
            'Quelles sont les lignes directrices pour l\u2019utilisation responsable de l\u2019IA\u00a0?',
          answer: getFrResponsibleUseAnswer(protectedBEnabled),
        },
        {
          id: 'pr-5',
          question: 'Comment puis-je fournir des commentaires sur Nova\u00a0?',
          answer:
            'Vos commentaires sont les bienvenus\u00a0! Vous pouvez\u00a0:\n\n- Partager vos suggestions dans le {{SUPPORT_TEAMS_CHANNEL}}.\n- Communiquer avec le bureau de service du SCT.\n- Utiliser les m\u00e9canismes de r\u00e9troaction dans l\u2019interface Nova (si disponible).\n\nVotre contribution nous aide \u00e0 am\u00e9liorer la plateforme pour tous les utilisateurs du SCT.',
        },
      ],
    },
  ],
});

const getFrContent = (protectedBEnabled = false): FAQContent =>
  buildFAQContent(getFrDraft(protectedBEnabled), getFrFAQExtension(protectedBEnabled));

const frContent = getFrContent();

export { getFrContent };
export default frContent;
