/* ============================================================
   SF+ — SERVEUR COMMUNAUTAIRE
   Version 0.5.6
   Création : Eowine
   ============================================================ */

const SFPLUS_DB = '1KEvXMgUcfnI6gJ7BYRpPzrS6KmNyT24UuiYUMbORXzc';

const SFPLUS_VERSION = '0.5.6';
// Taille d’un fragment de stockage, pas une limite de création.
const SFPLUS_FRAGMENT_CELLULE = 40000;
const SFPLUS_ORIGIN = 'https://www.sailorfuku.com';

const SFPLUS_VERIFICATION_MS = 15 * 60 * 1000;
const SFPLUS_SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const SFPLUS_CLUB_CACHE_SECONDS = 300;

const SFPLUS_SCHEMA = {

    COMPTES: [
        'sailor_id',
        'profil',
        'session_hash',
        'verification',
        'expiration_session',
        'etat'
    ],

    VERIFICATIONS: [
        'code',
        'sailor_id',
        'profil',
        'session_hash',
        'creation',
        'expiration',
        'tentatives',
        'etat'
    ],

    DROITS_CLUBS: [
        'club_id',
        'sailor_id',
        'expiration',
        'etat'
    ],

    PERSONNALISATIONS: [
        'espace',
        'proprietaire',
        'configuration',
        'modification'
    ],

    MODERATION: [
        'espace',
        'etat',
        'motif'
    ]

};


/* ============================================================
   INITIALISATION
   ============================================================ */

function initialiserSFPlus() {

    const lock = LockService.getScriptLock();
    lock.waitLock(30000);

    try {

        const ss = SpreadsheetApp.openById(SFPLUS_DB);

        Object.keys(SFPLUS_SCHEMA).forEach(nom => {

            const colonnes = SFPLUS_SCHEMA[nom];

            let feuille = ss.getSheetByName(nom);

            if (!feuille) {
                feuille = ss.insertSheet(nom);
            }

            if (feuille.getLastRow() === 0) {

                feuille.getRange(
                    1, 1, 1, colonnes.length
                ).setValues([colonnes]);

                feuille.getRange(
                    1, 1, 1, colonnes.length
                )
                .setBackground('#303030')
                .setFontColor('#ffffff')
                .setFontWeight('bold');

                feuille.setFrozenRows(1);

                feuille.setColumnWidths(
                    1, colonnes.length, 165
                );

            } else {

                const existantes = feuille.getRange(
                    1, 1, 1, colonnes.length
                ).getDisplayValues()[0];

                if (
                    JSON.stringify(existantes) !==
                    JSON.stringify(colonnes)
                ) {
                    throw new Error(
                        'Structure inattendue : ' + nom
                    );
                }

            }

        });

        SpreadsheetApp.flush();

        Logger.log(
            'SF+ ' + SFPLUS_VERSION +
            ' — Base initialisée.'
        );

    } finally {

        lock.releaseLock();

    }

}


/* ============================================================
   ACCÈS AUX DONNÉES
   ============================================================ */

function feuille_(nom) {

    const feuille = SpreadsheetApp
        .openById(SFPLUS_DB)
        .getSheetByName(nom);

    if (!feuille) {
        throw new Error('Base non initialisée.');
    }

    return feuille;

}

function lignes_(nom) {

    const feuille = feuille_(nom);
    const derniere = feuille.getLastRow();

    if (derniere < 2) return [];

    return feuille.getRange(
        2,
        1,
        derniere - 1,
        nom === 'PERSONNALISATIONS'
            ? Math.max(SFPLUS_SCHEMA[nom].length, feuille.getLastColumn())
            : SFPLUS_SCHEMA[nom].length
    ).getValues().map((valeurs, index) => ({
        numero: index + 2,
        valeurs: valeurs
    }));

}

function trouver_(nom, predicat) {

    return lignes_(nom).find(
        ligne => predicat(ligne.valeurs)
    ) || null;

}

function enregistrer_(nom, numero, valeurs) {

    const feuille = feuille_(nom);

    const ligne = numero ||
        Math.max(2, feuille.getLastRow() + 1);

    // Les quatre colonnes historiques sont conservées. Les fragments suivants
    // sont ajoutés à droite, sur la même ligne, sans limite SF+ de longueur.
    if (nom === 'PERSONNALISATIONS') {
        const largeur = Math.max(valeurs.length, feuille.getLastColumn(), 4);
        if (largeur > feuille.getMaxColumns()) {
            feuille.insertColumnsAfter(feuille.getMaxColumns(), largeur - feuille.getMaxColumns());
        }
        // Efface aussi les anciens fragments si la création devient plus courte.
        valeurs = valeurs.concat(Array(largeur - valeurs.length).fill(''));
    }
    feuille.getRange(
        ligne, 1, 1, valeurs.length
    ).setValues([valeurs]);

}

function dateMS_(valeur) {

    if (valeur instanceof Date) {
        return valeur.getTime();
    }

    if (typeof valeur === 'number') {
        return valeur;
    }

    return Date.parse(String(valeur));

}


/* ============================================================
   VALIDATION ET SÉCURITÉ
   ============================================================ */

function erreur_(message) {

    throw new Error(message);

}

function identifiant_(valeur) {

    const id = String(valeur || '');

    if (!/^[1-9]\d{0,11}$/.test(id)) {
        erreur_('Identifiant invalide.');
    }

    return id;

}

function espace_(valeur) {

    const espace = String(valeur || '');

    if (!/^(sailor|club)-[1-9]\d{0,11}$/.test(espace)) {
        erreur_('Espace invalide.');
    }

    return espace;

}

function secret_(valeur) {

    const secret = String(valeur || '');

    if (!/^[a-f0-9]{64}$/.test(secret)) {
        erreur_('Jeton de session invalide.');
    }

    return secret;

}

function hash_(valeur) {

    const octets = Utilities.computeDigest(
        Utilities.DigestAlgorithm.SHA_256,
        valeur,
        Utilities.Charset.UTF_8
    );

    return octets.map(octet =>
        ('0' + ((octet + 256) % 256)
            .toString(16)).slice(-2)
    ).join('');

}

function profil_(url, id) {

    const valeur = String(url || '');

    const match = valeur.match(
        /^https:\/\/www\.sailorfuku\.com\/sailor-([1-9]\d*)(?:-[A-Za-z0-9_%.-]+)?$/
    );

    if (
        !match ||
        match[1] !== id ||
        valeur.length > 300 ||
        /%2f|%5c|%2e/i.test(valeur)
    ) {
        erreur_('Adresse de profil invalide.');
    }

    return valeur;

}

function moderation_(espace) {

    return lignes_('MODERATION').some(ligne =>

        String(ligne.valeurs[0]) === espace &&

        String(ligne.valeurs[1])
            .toUpperCase() === 'BLOQUE'

    );

}


/* ============================================================
   CONSULTATION PUBLIQUE DE SAILORFUKU
   ============================================================ */

function lireSailorFuku_(url) {

    const reponse = UrlFetchApp.fetch(url, {

        method: 'get',
        followRedirects: false,
        muteHttpExceptions: true,

        headers: {
            'Accept': 'text/html'
        }

    });

    if (reponse.getResponseCode() !== 200) {

        erreur_(
            'Page SailorFuku inaccessible.'
        );

    }

    const html = reponse.getContentText();

    if (html.length > 3000000) {
        erreur_('Page trop volumineuse.');
    }

    return html;

}


/* ============================================================
   EXTRACTION DE LA PRÉSENTATION
   ============================================================ */

function presentation_(html) {

    const debut = '<!-- <Presentation> -->';
    const fin = '<!-- </Presentation> -->';

    const premier = html.indexOf(debut);
    const dernier = html.indexOf(fin);

    if (
        premier === -1 ||
        dernier === -1 ||
        dernier <= premier ||
        html.indexOf(
            debut, premier + debut.length
        ) !== -1 ||
        html.indexOf(
            fin, dernier + fin.length
        ) !== -1
    ) {

        erreur_(
            'Présentation non identifiable.'
        );

    }

    const zone = html.slice(
        premier + debut.length,
        dernier
    );

    if (
        !/<div\b[^>]*class=["']presentation-content["']/i
            .test(zone)
    ) {

        erreur_('Présentation inattendue.');

    }

    return zone

        .replace(
            /<!--[\s\S]*?-->/g, ' '
        )

        .replace(
            /<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,
            ' '
        )

        .replace(/<[^>]*>/g, ' ');

}


/* ============================================================
   DEMANDE DE VÉRIFICATION
   ============================================================ */

function demanderVerification_(data) {

    const id = identifiant_(data.sailorId);
    const profil = profil_(data.profil, id);

    const sessionHash = hash_(
        secret_(data.secret)
    );

    const maintenant = Date.now();

    const recentes = lignes_('VERIFICATIONS')
        .filter(ligne =>

            maintenant -
            dateMS_(ligne.valeurs[4]) < 3600000

        );

    if (recentes.length >= 80) {
        erreur_('Serveur occupé. Réessaie plus tard.');
    }

    const personnelles = recentes.filter(
        ligne => String(ligne.valeurs[1]) === id
    );

    if (personnelles.length >= 4) {
        erreur_('Trop de demandes pour ce profil.');
    }

    const code = 'SFPLUS-' +
        Utilities.getUuid().replace(/-/g, '');

    const expiration =
        maintenant + SFPLUS_VERIFICATION_MS;

    enregistrer_('VERIFICATIONS', null, [

        code,
        id,
        profil,
        sessionHash,
        maintenant,
        expiration,
        0,
        'ATTENTE'

    ]);

    return {

        ok: true,
        code: code,
        expiration: expiration

    };

}


/* ============================================================
   VALIDATION DU COMPTE
   ============================================================ */

function verifierCompte_(data) {

    const code = String(data.code || '');

    if (!/^SFPLUS-[a-f0-9]{32}$/.test(code)) {
        erreur_('Code de vérification invalide.');
    }

    const sessionHash = hash_(
        secret_(data.secret)
    );

    const demande = trouver_(
        'VERIFICATIONS',
        valeurs => String(valeurs[0]) === code
    );

    if (!demande) {
        erreur_('Vérification inconnue.');
    }

    const valeurs = demande.valeurs;

    if (
        valeurs[3] !== sessionHash ||
        valeurs[7] !== 'ATTENTE' ||
        Date.now() >= dateMS_(valeurs[5]) ||
        Number(valeurs[6]) >= 5
    ) {
        erreur_('Vérification refusée ou expirée.');
    }

    valeurs[6] = Number(valeurs[6]) + 1;

    enregistrer_(
        'VERIFICATIONS',
        demande.numero,
        valeurs
    );

    SpreadsheetApp.flush();

    const id = String(valeurs[1]);

    const html = lireSailorFuku_(
        profil_(valeurs[2], id)
    );

    const texte = presentation_(html);

    const expression = new RegExp(
        '(^|[^a-zA-Z0-9-])' +
        code +
        '([^a-zA-Z0-9-]|$)'
    );

    if (!expression.test(texte)) {

        return {

            ok: false,

            erreur:
                'Code introuvable dans ta présentation.'

        };

    }

    const compte = trouver_(
        'COMPTES',
        ligne => String(ligne[0]) === id
    );

    if (
        compte &&
        compte.valeurs[5] === 'BLOQUE'
    ) {
        erreur_('Compte SF+ suspendu.');
    }

    const expiration =
        Date.now() + SFPLUS_SESSION_MS;

    enregistrer_(
        'COMPTES',
        compte ? compte.numero : null,
        [
            id,
            valeurs[2],
            sessionHash,
            Date.now(),
            expiration,
            'ACTIF'
        ]
    );

    valeurs[7] = 'UTILISE';

    enregistrer_(
        'VERIFICATIONS',
        demande.numero,
        valeurs
    );

    return {

        ok: true,
        sailorId: id,
        expiration: expiration

    };

}


/* ============================================================
   AUTHENTIFICATION
   ============================================================ */

function authentifier_(data) {

    const id = identifiant_(data.sailorId);

    const sessionHash = hash_(
        secret_(data.secret)
    );

    const compte = trouver_(
        'COMPTES',
        valeurs => String(valeurs[0]) === id
    );

    if (
        !compte ||
        compte.valeurs[2] !== sessionHash ||
        compte.valeurs[5] !== 'ACTIF' ||
        Date.now() >= dateMS_(compte.valeurs[4])
    ) {

        erreur_(
            'Compte non vérifié ou session expirée.'
        );

    }

    return id;

}

function compteActif_(id) {

    const compte = trouver_(
        'COMPTES',
        ligne => String(ligne[0]) === String(id)
    );

    return !!compte &&
        compte.valeurs[5] === 'ACTIF';

}


/* ============================================================
   CLUBS — NORMALISATION DES ADRESSES
   ============================================================ */

function adresseClub_(valeur, clubId) {

    clubId = identifiant_(clubId);

    const texte = String(valeur || '').trim();

    const match = texte.match(
        /^(?:https:\/\/www\.sailorfuku\.com\/|\/)?club-([1-9]\d{0,11})(?:-([A-Za-z0-9_%.-]+))?\/?(?:[?#][^\s"'<>]*)?$/i
    );

    if (
        !match ||
        match[1] !== clubId ||
        texte.length > 500 ||
        /%2f|%5c|%2e/i.test(match[2] || '')
    ) {

        return null;

    }

    return SFPLUS_ORIGIN +
        '/club-' + clubId +
        (match[2] ? '-' + match[2] : '');

}


/* ============================================================
   CLUBS — RECHERCHE DE LA PRÉSIDENCE DANS LE PROFIL NATIF

   V.0.5.3 : seule la liste officielle des clubs, après la
   présentation, est consultée. Le HTML natif peut omettre
   l'espace entre deux attributs (class="club_presidente"href=...).
   La présidence est ensuite confirmée sur la page du club.
   ============================================================ */

function attributsLienClub_(lien) {

    const texte = lien.replace(/^<a\b/i, '').replace(/>$/, '');
    const attributs = Object.create(null);
    const expression = /\s*([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/gy;
    let position = 0;

    while (position < texte.length) {
        if (!texte.slice(position).trim()) break;
        expression.lastIndex = position;
        const match = expression.exec(texte);
        if (!match) return null;

        const nom = match[1].toLowerCase();
        if (Object.prototype.hasOwnProperty.call(attributs, nom)) {
            return null;
        }

        attributs[nom] = match[2] !== undefined ? match[2] :
            match[3] !== undefined ? match[3] :
            match[4] !== undefined ? match[4] : '';
        position = expression.lastIndex;
    }

    return attributs;

}

function adressesClubDansProfil_(html, clubId) {

    clubId = identifiant_(clubId);

    // Vérifie les bornes uniques de la présentation avec le
    // contrôle existant, sans utiliser son contenu pour les droits.
    presentation_(html);
    const fin = '<!-- </Presentation> -->';
    const suite = html.slice(html.indexOf(fin) + fin.length);

    // Structure native constatée : titre Clubs, puis liste officielle.
    // Le menu « Rejoindre un club » peut être absent en vue publique.
    const bloc = suite.match(
        /^\s*<h2\b[^>]*>\s*Clubs\s*(?:<div\s+class=["']title-menu["']\s*>[\s\S]*?<\/div\s*>\s*)?<\/h2\s*>\s*<div\s+class=["']profile-clubs-list["']\s*>([\s\S]*?)<\/div\s*>/i
    );

    if (!bloc) {
        erreur_('Liste native des clubs introuvable dans le profil public.');
    }

    const zone = bloc[1]
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');

    const resultat = new Set();
    const liens = zone.match(/<a\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi) || [];

    for (const lien of liens) {

        const attributs = attributsLienClub_(lien);
        if (!attributs || !attributs.href) continue;
        if (!(attributs.class || '').split(/\s+/).includes('club_presidente')) {
            continue;
        }

        const adresse = adresseClub_(attributs.href, clubId);
        if (adresse) resultat.add(adresse);

    }

    return Array.from(resultat);

}


/* ============================================================
   CLUBS — ADRESSES CANDIDATES
   ============================================================ */

function trouverAdressesClub_(clubId, sailorId) {

    clubId = identifiant_(clubId);
    sailorId = identifiant_(sailorId);

    const compte = trouver_(
        'COMPTES',
        valeurs =>
            String(valeurs[0]) === sailorId
    );

    if (
        !compte ||
        compte.valeurs[5] !== 'ACTIF'
    ) {

        erreur_('Compte SF+ non reconnu.');

    }

    const adresseProfil = profil_(
        compte.valeurs[1],
        sailorId
    );

    const html = lireSailorFuku_(adresseProfil);

    const adresses = adressesClubDansProfil_(
        html,
        clubId
    );

    if (!adresses.length) {

        erreur_(
            'Aucune présidence native trouvée pour le club ' +
            clubId +
            ' dans le profil public.'
        );

    }

    if (adresses.length > 5) {

        erreur_(
            'Trop d’adresses différentes pour ce club.'
        );

    }

    return adresses;

}


/* ============================================================
   CLUBS — IDENTITÉ CANONIQUE
   ============================================================ */

function verifierIdentiteClub_(html, clubId) {

    clubId = identifiant_(clubId);

    const head = html.match(
        /<head\b[^>]*>([\s\S]*?)<\/head\s*>/i
    );

    if (!head) {

        erreur_('En-tête du club introuvable.');

    }

    const liens = head[1].match(
        /<link\b[^>]*>/gi
    ) || [];

    const canoniques = [];

    for (const lien of liens) {

        if (
            !/\s+rel\s*=\s*(["'])canonical\1/i
                .test(lien)
        ) {
            continue;
        }

        const href = lien.match(
            /\s+href\s*=\s*(["'])(.*?)\1/i
        );

        if (href) {

            canoniques.push(href[2]);

        }

    }

    if (
        canoniques.length !== 1 ||
        !adresseClub_(canoniques[0], clubId)
    ) {

        erreur_(
            'Identité du club non confirmée.'
        );

    }

    return true;

}


/* ============================================================
   CLUBS — EXTRACTION DE LA PRÉSIDENCE NATIVE
   ============================================================ */

function extrairePresidenceClub_(html, clubId) {

    verifierIdentiteClub_(html, clubId);

    const debutPage = html.search(
        /<div\s+class=["']club-page["']\s*>/i
    );

    if (debutPage === -1) {

        erreur_(
            'Structure native du club introuvable.'
        );

    }

    const page = html.slice(debutPage);

    const debutPresentation = page.search(
        /<section\s+class=["']club-presentation["'][^>]*>/i
    );

    if (debutPresentation === -1) {

        erreur_(
            'Limite de la présentation non identifiable.'
        );

    }

    const zoneNative = page.slice(
        0,
        debutPresentation
    );

    const debutLayout = zoneNative.search(
        /<div\s+class=["']club-layout["']\s*>/i
    );

    if (debutLayout === -1) {

        erreur_(
            'Informations natives du club introuvables.'
        );

    }

    const layout = zoneNative.slice(debutLayout);

    const bloc = layout.match(
        /^<div\s+class=["']club-layout["']\s*>\s*<aside\s+class=["']club-side["']\s*>\s*<h2>\s*Le club\s*<\/h2>\s*<div\s+class=["']club-about["']\s*>\s*<dl\s+class=["']club-facts["']\s*>\s*<dt>\s*Pr(?:é|&eacute;|&#233;|&#x[eE]9;)sident(?:e)?\s*<\/dt>\s*<dd\s+class=["']club-person["']\s*>([\s\S]*?)<\/dd\s*>/i
    );

    if (!bloc) {

        erreur_(
            'Bloc officiel de présidence non reconnu.'
        );

    }

    const liens = bloc[1].match(
        /<a\b[^>]*>/gi
    ) || [];

    const identifiants = [];

    for (const lien of liens) {

        const href = lien.match(
            /\s+href\s*=\s*(["'])(.*?)\1/i
        );

        if (!href) continue;

        const match = href[2].match(
            /^(?:https:\/\/www\.sailorfuku\.com\/|\/)?sailor-([1-9]\d{0,11})(?:-[^"'/?#\s]+)?\/?$/i
        );

        if (match) {

            identifiants.push(match[1]);

        }

    }

    if (
        identifiants.length < 2 ||
        new Set(identifiants).size !== 1
    ) {

        erreur_(
            'Identité de la présidence ambiguë.'
        );

    }

    return identifiant_(identifiants[0]);

}


/* ============================================================
   CLUBS — CONSULTATION DES ADRESSES CANDIDATES
   ============================================================ */

function lireClubDepuisProfil_(clubId, sailorId) {

    const adresses = trouverAdressesClub_(
        clubId,
        sailorId
    );

    let derniereErreur =
        'Page du club inaccessible.';

    for (const adresse of adresses) {

        try {

            const html = lireSailorFuku_(adresse);

            const president = extrairePresidenceClub_(
                html,
                clubId
            );

            return {

                adresse: adresse,
                president: president

            };

        } catch (erreur) {

            derniereErreur = erreur.message;

        }

    }

    erreur_(derniereErreur);

}


/* ============================================================
   CLUBS — VÉRIFICATION INDÉPENDANTE
   ============================================================ */

function cleCacheClub_(clubId) {

    return 'SFPLUS_053_PRESIDENCE_' +
        identifiant_(clubId);

}

function verifierPresidenceClub_(
    clubId,
    sailorId,
    forcer
) {

    clubId = identifiant_(clubId);
    sailorId = identifiant_(sailorId);

    const cache = CacheService.getScriptCache();

    const cle = cleCacheClub_(clubId);

    if (!forcer) {

        const memorise = cache.get(cle);

        if (memorise !== null) {

            return memorise === sailorId;

        }

    }

    if (forcer) {

        cache.remove(cle);

    }

    const club = lireClubDepuisProfil_(
        clubId,
        sailorId
    );

    cache.put(
        cle,
        club.president,
        SFPLUS_CLUB_CACHE_SECONDS
    );

    return club.president === sailorId;

}


/* ============================================================
   CLUBS — REGISTRE DES VÉRIFICATIONS
   ============================================================ */

function enregistrerDroitClub_(clubId, sailorId) {

    const precedent = trouver_(
        'DROITS_CLUBS',
        valeurs =>
            String(valeurs[0]) === clubId
    );

    enregistrer_(
        'DROITS_CLUBS',
        precedent ? precedent.numero : null,
        [
            clubId,
            sailorId,

            Date.now() +
                SFPLUS_CLUB_CACHE_SECONDS * 1000,

            'ACTIF'
        ]
    );

}

function droitClub_(clubId, sailorId) {

    try {

        return verifierPresidenceClub_(
            clubId,
            sailorId,
            false
        );

    } catch (erreur) {

        return false;

    }

}


/* ============================================================
   AUTORISATION DE PUBLICATION
   ============================================================ */

function autoriserPublication_(id, espace) {

    if (moderation_(espace)) {

        erreur_('Publication suspendue.');

    }

    if (espace.startsWith('sailor-')) {

        if (espace !== 'sailor-' + id) {

            erreur_(
                'Ce profil ne t’appartient pas.'
            );

        }

        return true;

    }

    const clubId = identifiant_(
        espace.slice(5)
    );

    const president = verifierPresidenceClub_(
        clubId,
        id,
        true
    );

    if (!president) {

        erreur_(
            'SailorFuku ne reconnaît pas ton compte comme présidence de ce club.'
        );

    }

    enregistrerDroitClub_(clubId, id);

    return true;

}


/* ============================================================
   VALIDATION DES PERSONNALISATIONS
   ============================================================ */

function couleursInterface_(value) {
    const result = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
    const keys = ['hub','hubText','sfplusBar','sfplusBarText','buttons','buttonText',
        'mainPanel','profileBlocks','profileHeadings','profileText','profileFriendNames',
        'statusBubble','statusBubbleText'];
    keys.forEach(key => {
        if (typeof value[key] === 'string' && /^#[a-f0-9]{6}$/i.test(value[key])) result[key] = value[key];
    });
    return result;
}

function musiqueProfil_(value) {
    if (value === null || value === undefined) return null;
    if (typeof value !== 'object' || Array.isArray(value) || typeof value.id !== 'string') {
        erreur_('Musique invalide.');
    }
    if (!(value.type === 'video' && /^[A-Za-z0-9_-]{11}$/.test(value.id)) &&
        !(value.type === 'playlist' && /^[A-Za-z0-9_-]{1,100}$/.test(value.id))) {
        erreur_('Identifiant YouTube invalide.');
    }
    return {type: value.type, id: value.id, autoplay: value.autoplay === true, loop: value.loop === true};
}

function configuration_(data, espace, ancienne) {

    if (!data || typeof data !== 'object') {

        erreur_(
            'Configuration invalide.'
        );

    }

    const image = String(data.image || '');
    const couleur = String(data.color || '');
    const html = String(data.html || '');
    const overlay = String(data.overlayHTML || '');

    if (
        image &&
        (
            !/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#][^\s]*)?$/i
                .test(image)
        )
    ) {

        erreur_('Image HTTPS invalide.');

    }

    if (
        couleur &&
        !/^#[a-f0-9]{6}$/i.test(couleur)
    ) {

        erreur_('Couleur invalide.');

    }

    return {

        image: image,

        color: couleur,

        darkMode: data.darkMode === true,

        html: html,

        useHTML:
            data.useHTML === true &&
            html.trim() !== '',

        overlayHTML: overlay,

        useOverlay:
            data.useOverlay === true &&
            overlay.trim() !== '',

        interfaceColors: espace && /^(sailor|club)-[1-9]\d{0,11}$/.test(espace)
            ? couleursInterface_(Object.prototype.hasOwnProperty.call(data, 'interfaceColors') ? data.interfaceColors : ancienne && ancienne.interfaceColors)
            : {},
        music: espace && /^(sailor|club)-[1-9]\d{0,11}$/.test(espace)
            ? musiqueProfil_(Object.prototype.hasOwnProperty.call(data, 'music') ? data.music : ancienne && ancienne.music)
            : null

    };

}

function encoderConfiguration_(configuration) {

    const base64 = Utilities.base64Encode(
        JSON.stringify(configuration), Utilities.Charset.UTF_8
    );
    // Les petits enregistrements restent lisibles par l’ancien serveur.
    if (base64.length <= SFPLUS_FRAGMENT_CELLULE) {
        return ['B64:' + base64];
    }
    const fragments = [];
    for (let debut = 0; debut < base64.length; debut += SFPLUS_FRAGMENT_CELLULE) {
        fragments.push(base64.slice(debut, debut + SFPLUS_FRAGMENT_CELLULE));
    }
    const premier = 'B64CHUNKS:' + fragments.length + ':' + fragments[0];
    return [premier].concat(fragments.slice(1).map(fragment => 'B64PART:' + fragment));

}

function decoderConfiguration_(valeurs) {

    const texte = String(valeurs[2] || '');
    let base64;
    if (texte.startsWith('B64:')) {
        base64 = texte.slice(4);
    } else {
        const match = /^B64CHUNKS:([1-9]\d*):([A-Za-z0-9+/=]+)$/.exec(texte);
        if (!match) erreur_('Configuration illisible.');
        const nombre = Number(match[1]);
        if (!Number.isSafeInteger(nombre) || nombre < 2 || nombre - 1 > valeurs.length - 4) {
            erreur_('Configuration incomplète.');
        }
        const fragments = [match[2]];
        for (let i = 1; i < nombre; i++) {
            const fragment = String(valeurs[i + 3] || '');
            if (!/^B64PART:[A-Za-z0-9+/=]+$/.test(fragment)) erreur_('Configuration incomplète.');
            fragments.push(fragment.slice(8));
        }
        base64 = fragments.join('');
    }
    return JSON.parse(Utilities.newBlob(Utilities.base64Decode(base64)).getDataAsString('UTF-8'));

}


/* ============================================================
   PUBLICATION
   ============================================================ */

function publier_(data) {

    const id = authentifier_(data);

    const espace = espace_(data.espace);

    autoriserPublication_(id, espace);

    const precedente = trouver_(
        'PERSONNALISATIONS',
        valeurs => String(valeurs[0]) === espace
    );

    // Un ancien client ne doit pas effacer les nouveaux réglages par omission.
    const ancienne = precedente ? decoderConfiguration_(precedente.valeurs) : null;
    const configuration = configuration_(data.configuration, espace, ancienne);
    const contenu = encoderConfiguration_(configuration);

    enregistrer_(
        'PERSONNALISATIONS',
        precedente ? precedente.numero : null,
        [
            espace,
            id,
            contenu[0],
            Date.now()
        ].concat(contenu.slice(1))
    );

    return {

        ok: true,
        espace: espace,
        publie: true

    };

}


/* ============================================================
   LECTURE PUBLIQUE
   ============================================================ */

function consulter_(espace) {

    espace = espace_(espace);

    const vide = {

        ok: true,
        espace: espace,
        personnalisation: null

    };

    if (moderation_(espace)) {

        return vide;

    }

    const creation = trouver_(
        'PERSONNALISATIONS',
        ligne => String(ligne[0]) === espace
    );

    if (!creation) return vide;

    const valeurs = creation.valeurs;

    const proprietaire = String(valeurs[1]);

    if (!compteActif_(proprietaire)) {

        return vide;

    }

    if (
        espace.startsWith('club-') &&
        !droitClub_(
            espace.slice(5),
            proprietaire
        )
    ) {

        return vide;

    }

    if (
        espace.startsWith('sailor-') &&
        espace !== 'sailor-' + proprietaire
    ) {

        return vide;

    }

    return {

        ok: true,

        espace: espace,

        personnalisation:
            decoderConfiguration_(valeurs),

        modification: valeurs[3]

    };

}


/* ============================================================
   RETRAIT D'UNE CRÉATION
   ============================================================ */

function retirer_(data) {

    const id = authentifier_(data);

    const espace = espace_(data.espace);

    const creation = trouver_(
        'PERSONNALISATIONS',
        valeurs => String(valeurs[0]) === espace
    );

    if (!creation) {

        return {

            ok: true,
            publie: false

        };

    }

    if (
        String(creation.valeurs[1]) !== id
    ) {

        erreur_(
            'Cette création ne t’appartient pas.'
        );

    }

    feuille_('PERSONNALISATIONS')
        .deleteRow(creation.numero);

    return {

        ok: true,
        espace: espace,
        publie: false

    };

}


/* ============================================================
   RÉPONSES JSON
   ============================================================ */

function json_(valeur) {

    return ContentService

        .createTextOutput(
            JSON.stringify(valeur)
        )

        .setMimeType(
            ContentService.MimeType.JSON
        );

}


/* ============================================================
   API PUBLIQUE
   ============================================================ */

function doGet(e) {

    try {

        const params = e && e.parameter
            ? e.parameter
            : {};

        const action = params.action || 'status';

        if (action === 'status') {

            return json_({

                ok: true,
                service: 'SF+ Communautaire',
                version: SFPLUS_VERSION

            });

        }

        if (action === 'consulter') {

            return json_(
                consulter_(params.espace)
            );

        }

        return json_({

            ok: false,
            erreur: 'Action inconnue.'

        });

    } catch (erreur) {

        return json_({

            ok: false,
            erreur: 'Lecture impossible.'

        });

    }

}


/* ============================================================
   API AUTHENTIFIÉE
   ============================================================ */

function doPost(e) {

    const lock = LockService.getScriptLock();

    try {

        const contenu =
            e && e.postData
                ? e.postData.contents
                : '';

        if (!contenu) {

            erreur_(
                'Requête invalide.'
            );

        }

        const data = JSON.parse(contenu);

        if (!data || typeof data !== 'object') {

            erreur_(
                'Requête invalide.'
            );

        }

        if (!lock.tryLock(10000)) {

            erreur_(
                'Serveur occupé.'
            );

        }

        let resultat;

        switch (data.action) {

            case 'demanderVerification':

                resultat =
                    demanderVerification_(data);

                break;

            case 'verifierCompte':

                resultat =
                    verifierCompte_(data);

                break;

            case 'publier':

                resultat =
                    publier_(data);

                break;

            case 'retirer':

                resultat =
                    retirer_(data);

                break;

            case 'session':

                resultat = {

                    ok: true,
                    sailorId: authentifier_(data)

                };

                break;

            default:

                resultat = {

                    ok: false,
                    erreur: 'Action inconnue.'

                };

        }

        SpreadsheetApp.flush();

        return json_(resultat);

    } catch (erreur) {

        return json_({

            ok: false,

            erreur: String(
                erreur.message ||
                'Requête refusée.'
            ).slice(0, 250)

        });

    } finally {

        if (lock.hasLock()) {

            lock.releaseLock();

        }

    }

}


/* ============================================================
   DIAGNOSTIC GÉNÉRAL
   ============================================================ */

function diagnosticSFPlus() {

    Logger.log(
        'SF+ — Version ' + SFPLUS_VERSION
    );

    try {

        const html = lireSailorFuku_(
            SFPLUS_ORIGIN +
            '/sailor-254634-Eowine'
        );

        Logger.log(
            'Profil public accessible.'
        );

        presentation_(html);

        Logger.log(
            'Structure de présentation reconnue.'
        );

    } catch (erreur) {

        Logger.log(
            'Profil : ' + erreur.message
        );

    }

    try {

        const html = lireSailorFuku_(
            SFPLUS_ORIGIN +
            '/club-139388-le-duel-des-crushs'
        );

        Logger.log(
            'Club public accessible.'
        );

        const president = extrairePresidenceClub_(
            html,
            '139388'
        );

        Logger.log(
            'Présidence identifiée : ' + president
        );

        Logger.log(
            'Correspondance attendue : ' +
            String(president === '254634')
        );

    } catch (erreur) {

        Logger.log(
            'Club : ' + erreur.message
        );

    }

}


/* ============================================================
   DIAGNOSTIC DÉTAILLÉ DE LA PRÉSIDENCE

   Lecture uniquement.
   Aucune modification du Google Sheets.
   ============================================================ */

function diagnosticPresidenceSFPlus() {

    const sailorId = '254634';
    const clubId = '139388';

    Logger.log(
        'SF+ — Version ' + SFPLUS_VERSION
    );

    try {

        const adresses = trouverAdressesClub_(
            clubId,
            sailorId
        );

        Logger.log(
            'Nombre d’adresses trouvées : ' +
            adresses.length
        );

        adresses.forEach(adresse => {

            Logger.log(
                'Adresse candidate : ' + adresse
            );

        });

        const club = lireClubDepuisProfil_(
            clubId,
            sailorId
        );

        Logger.log(
            'Adresse du club confirmée : ' +
            club.adresse
        );

        Logger.log(
            'Présidence SailorFuku : ' +
            club.president
        );

        if (club.president === sailorId) {

            Logger.log(
                'SUCCÈS : présidence automatiquement vérifiée.'
            );

        } else {

            Logger.log(
                'REFUS : les identifiants ne correspondent pas.'
            );

        }

    } catch (erreur) {

        Logger.log(
            'ÉCHEC : ' + erreur.message
        );

    }

}
