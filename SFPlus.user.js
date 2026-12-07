// ==UserScript==
// @name         SF+ — SailorFuku Communautaire
// @namespace    sfplus.community
// @version      0.5.32
// @description  Personnalisation locale et communautaire
// @homepageURL  https://github.com/Eowine/SFPlus
// @updateURL    https://raw.githubusercontent.com/Eowine/SFPlus/main/SFPlus.user.js
// @downloadURL  https://raw.githubusercontent.com/Eowine/SFPlus/main/SFPlus.user.js
// @match        https://www.sailorfuku.com/*
// @match        https://sailorfuku.com/*
// @exclude      https://www.sailorfuku.com/static/javascript/tiny_mce/*
// @exclude      https://sailorfuku.com/static/javascript/tiny_mce/*
// @run-at       document-end
// @inject-into  content
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @connect      script.google.com
// @connect      script.googleusercontent.com
// @noframes
// ==/UserScript==

(function () {
    'use strict';

    if (
        window.self !== window.top ||
        /^\/static\/javascript\/tiny_mce(?:\/|$)/i.test(location.pathname)
    ) {
        return;
    }

    const SERVER = 'https://script.google.com/macros/s/AKfycbxKyr2hAfD5TdfQkveyVdi9A6TmFo5VA_Ez5QuqO8af1aXyxuO3oG6nOKedvJjEwJQ/exec';

    const STORAGE_KEY = 'SFPLUS_SETTINGS';
    const SESSION_KEY = 'SFPLUS_COMMUNITY_SESSIONS';
    const PALETTES_KEY = 'SFPLUS_INTERFACE_PALETTES';

    const SF_BAR_HEIGHT = 35;
    const SFPLUS_BAR_HEIGHT = 10;

    const DEFAULTS = {
        enabled: true,
        darkMode: false,
        darkSpaces: [],
        backgroundImage: '',
        backgroundColor: '',
        targets: [],
        backgrounds: {},
        migrated030: false,
        migrated031: false,
        communityMode: 'full',
        interfaceColors: {},
        migratedInterface016: false
    };

    let settings = {
        ...DEFAULTS,
        ...GM_getValue(STORAGE_KEY, {})
    };

    let styleElement = null;
    let interfaceStyleElement = null;

    const INTERFACE_COLOR_FIELDS = {
        hub: {label: 'Fond du hub', fallback: '#e5e5e5'},
        hubText: {label: 'Texte et icônes du hub', fallback: '#333333'},
        sfplusBar: {label: 'Fond du bandeau SF+', fallback: '#c5a378', fallbackDark: '#202020'},
        sfplusBarText: {label: 'Texte du bandeau SF+', fallback: '#fff5e5', fallbackDark: '#aaaaaa'},
        buttons: {label: 'Fond des boutons', fallback: '#e5e5e5'},
        buttonText: {label: 'Texte des boutons', fallback: '#333333'},
        mainPanel: {label: 'Fond du cadre central', fallback: '#f5f0e5'},
        profileBlocks: {label: 'Fond des encadrés', fallback: '#ffffff'},
        profileHeadings: {label: 'Fond des titres', fallback: '#e5e5e5'},
        profileText: {label: 'Texte des encadrés et titres', fallback: '#333333'},
        statusBubble: {label: 'Fond de la bulle de statut', fallback: '#ffffff'},
        statusBubbleText: {label: 'Texte de la bulle de statut', fallback: '#333333'},
        profileFriendNames: {label: 'Noms des amies', fallback: '#333333'}
    };
    let htmlFrame = null;
    let overlayFrame = null;
    let overlayLinks = null;
    let backgroundLinks = null;
    let backgroundLinkItems = [];
    let backgroundLinkTimer = null;
    let backgroundLinkSignature = null;
    const creativeLayoutSent = new WeakMap();

    let currentHTMLPosition = 'background';

    let clubAccess = {
        key: '',
        account: '',
        status: 'idle'
    };

    let verificationSequence = 0;
    let publicationSequence = 0;
    let communityBusy = false;

    let publicCreation = null;
    let publicStatus = 'idle';

    let lastCommunityIdentity = '';

    // =====================================================
    // PARAMÈTRES
    // =====================================================

    function normalizeSettings() {
        if (!Array.isArray(settings.targets)) {
            settings.targets = [];
        }

        if (!Array.isArray(settings.darkSpaces)) {
            settings.darkSpaces = [];
        }

        if (
            !settings.backgrounds ||
            typeof settings.backgrounds !== 'object' ||
            Array.isArray(settings.backgrounds)
        ) {
            settings.backgrounds = {};
        }

        if (!['full','simple','off'].includes(settings.communityMode)) {
            settings.communityMode = 'full';
        }

        settings.interfaceColors = normalizeInterfacePalette(settings.interfaceColors);
    }

    function normalizeInterfacePalette(colors) {
        const result = {};
        if (colors && typeof colors === 'object' && !Array.isArray(colors)) {
            Object.keys(INTERFACE_COLOR_FIELDS).forEach(key => {
                if (typeof colors[key] === 'string' && validateColor(colors[key])) {
                    result[key] = colors[key];
                }
            });
        }
        return result;
    }

    // Les palettes sont locales et indépendantes des réinitialisations SF+.
    function readInterfacePalettes() {
        const raw = GM_getValue(PALETTES_KEY, {});
        const saved = [];
        if (raw && Array.isArray(raw.saved)) {
            raw.saved.forEach(entry => {
                if (!entry || typeof entry.name !== 'string') return;
                const name = entry.name.trim().slice(0, 60);
                if (!name || saved.some(item => item.name === name)) return;
                saved.push({name, colors: normalizeInterfacePalette(entry.colors)});
            });
        }
        const previous = raw && raw.previous && typeof raw.previous === 'object' &&
            !Array.isArray(raw.previous) ? normalizeInterfacePalette(raw.previous) : null;
        return {saved, previous};
    }

    function rememberInterfacePalette() {
        const library = readInterfacePalettes();
        library.previous = getLocalInterfaceColors();
        GM_setValue(PALETTES_KEY, library);
    }

    function switchInterfacePalette(colors) {
        const next = normalizeInterfacePalette(colors);
        const current = getLocalInterfaceColors();
        if (JSON.stringify(next) === JSON.stringify(current)) return false;
        rememberInterfacePalette();
        if (!setLocalInterfaceColors(next)) return false;
        saveSettings();
        applyInterfaceColors();
        refreshInterfaceColors();
        return true;
    }

    normalizeSettings();

    function saveSettings() {
        GM_setValue(STORAGE_KEY, settings);
    }

    function validateImageURL(value) {
        if (!value) return null;

        try {
            const url = new URL(value);

            if (
                url.protocol !== 'https:' ||
                url.username ||
                url.password
            ) {
                return null;
            }

            return url.href;
        } catch {
            return null;
        }
    }

    function validateColor(value) {
        return /^#[0-9a-f]{6}$/i.test(value);
    }

    function getSailorIdFromURL(value) {
        try {
            const url = new URL(value, location.origin);

            if (url.origin !== location.origin) return null;

            const match = url.pathname.match(
                /^\/sailor-(\d+)(?:-[^/]+)?(?:\/|$)/i
            );

            return match ? match[1] : null;
        } catch {
            return null;
        }
    }

    // =====================================================
    // IDENTIFICATION DU COMPTE
    // =====================================================

    function getConnectedProfile() {
        const viewer = document.querySelector(
            '#player_menu #viewer_id'
        );

        const viewerId =
            viewer && /^\d+$/.test(viewer.value)
                ? viewer.value
                : null;

        const link = document.querySelector(
            '#game_header #nav-dropdown a[href^="/sailor-"]'
        );

        if (link) {
            const id = getSailorIdFromURL(link.href);

            if (id && (!viewerId || viewerId === id)) {
                return {
                    id,
                    url: new URL(link.href, location.origin).href
                };
            }

            return null;
        }

        const profileTab = document.querySelector(
            '#player_menu #profile-tab[href]'
        );

        if (profileTab && viewerId) {
            const id = getSailorIdFromURL(profileTab.href);

            if (id === viewerId) {
                return {
                    id,
                    url: new URL(
                        profileTab.href,
                        location.origin
                    ).href
                };
            }
        }

        return null;
    }

    function getConnectedSailorId() {
        return getConnectedProfile()?.id || null;
    }

    // =====================================================
    // ESPACES VISITÉS ET ESPACES PERSONNELS
    // =====================================================

    function getViewedSpace() {
        const path = location.pathname;
        const account = getConnectedSailorId();
        // La liste complète des amies fait partie du profil personnel,
        // uniquement si son propriétaire est le compte connecté.
        const friendsIds = new URLSearchParams(location.search).getAll('amies_id');
        const ownFriends = path === '/jeu.0.lister.membres.html' &&
            !!account && friendsIds.length === 1 && friendsIds[0] === account;

        if (
            ownFriends ||
            path === '/' ||
            path === '/index.php' ||
            path === '/activity.html' ||
            path === '/jeu.0.profil.votes.html' ||
            path === '/jeu.0.messagerie.html'
        ) {
            if (!account) return null;

            return {
                type: 'sailor',
                id: account,
                account,
                key: 'sailor-' + account,
                home: path === '/' || path === '/index.php',
                activity: path === '/activity.html',
                votes: path === '/jeu.0.profil.votes.html',
                messaging: path === '/jeu.0.messagerie.html',
                friends: ownFriends
            };
        }

        const match = path.match(
            /^\/(sailor|club)-(\d+)(?:-[^/]+)?(?:\/|$)/i
        );

        if (!match) return null;

        const type = match[1].toLowerCase();
        const id = match[2];

        return {
            type,
            id,
            account,
            key: type + '-' + id,
            home: false,
            activity: false,
            votes: false,
            messaging: false,
            friends: false
        };
    }

    function getCurrentSpace() {
        const space = getViewedSpace();

        if (!space || !space.account) return null;

        if (
            space.type === 'sailor' &&
            space.id !== space.account
        ) {
            return null;
        }

        return space;
    }

    function sameSpace(a, b) {
        return !!a && !!b &&
            a.key === b.key &&
            a.account === b.account;
    }

    // =====================================================
    // VÉRIFICATION LOCALE DES DROITS
    // =====================================================

    function canCustomizeSpace(space = getCurrentSpace()) {
        if (!space) return false;

        if (space.type === 'sailor') {
            return space.id === getConnectedSailorId();
        }

        return (
            clubAccess.key === space.key &&
            clubAccess.account === space.account &&
            clubAccess.status === 'allowed'
        );
    }

    async function readPresidedClubs() {
        const profile = getConnectedProfile();

        if (!profile) {
            throw new Error('Compte non identifié.');
        }

        const response = await fetch(profile.url, {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store'
        });

        if (!response.ok) {
            throw new Error('Profil inaccessible.');
        }

        if (getSailorIdFromURL(response.url) !== profile.id) {
            throw new Error('Profil inattendu.');
        }

        const source = await response.text();

        const template = document.createElement('template');
        template.innerHTML = source;

        const doc = template.content;

        const profileId = doc.querySelector(
            '#player_menu #profile_id'
        );

        const viewerId = doc.querySelector(
            '#player_menu #viewer_id'
        );

        const myProfile = doc.querySelector(
            '#player_menu #myprofile'
        );

        if (
            !profileId ||
            !viewerId ||
            !myProfile ||
            profileId.value !== profile.id ||
            viewerId.value !== profile.id ||
            myProfile.value !== '1'
        ) {
            throw new Error('Profil personnel non confirmé.');
        }

        const list = doc.querySelector(
            '.profile-column-2 > .profile-clubs-list'
        );

        if (!list) {
            throw new Error('Liste des clubs introuvable.');
        }

        const ownedClubs = new Set();

        list.querySelectorAll(
            ':scope > a.club_presidente[href]'
        ).forEach(link => {
            try {
                const url = new URL(
                    link.getAttribute('href'),
                    response.url
                );

                if (url.origin !== location.origin) return;

                const match = url.pathname.match(
                    /^\/club-(\d+)(?:-[^/]+)?\/?$/i
                );

                if (match) {
                    ownedClubs.add('club-' + match[1]);
                }
            } catch {}
        });

        return ownedClubs;
    }

    async function verifyCurrentClub(reapply = true) {
        const space = getCurrentSpace();
        const sequence = ++verificationSequence;

        clubAccess = {
            key: space?.key || '',
            account: space?.account || '',
            status: 'idle'
        };

        if (!space || space.type !== 'club') {
            if (reapply) applyAppearance();

            refreshSpace();
            refreshDarkOption();
            refreshCommunity();

            return canCustomizeSpace(space);
        }

        clubAccess.status = 'pending';

        refreshSpace();
        refreshDarkOption();
        refreshCommunity();

        if (reapply) applyAppearance();

        let status = 'error';

        try {
            const ownedClubs = await readPresidedClubs();

            status = ownedClubs.has(space.key)
                ? 'allowed'
                : 'denied';
        } catch {}

        if (
            sequence !== verificationSequence ||
            !sameSpace(space, getCurrentSpace())
        ) {
            return false;
        }

        clubAccess.status = status;

        if (reapply || status !== 'allowed') {
            applyAppearance();
        }

        refreshSpace();
        refreshDarkOption();
        refreshCommunity();

        return status === 'allowed';
    }

    async function authorizeLocalSpace(space) {
        if (!space) return false;

        if (space.type === 'club') {
            if (clubAccess.status === 'pending') return false;

            if (!await verifyCurrentClub(false)) {
                message.textContent = 'Présidence non vérifiée.';
                return false;
            }
        }

        if (
            !sameSpace(space, getCurrentSpace()) ||
            !canCustomizeSpace(space)
        ) {
            return false;
        }

        if (!settings.targets.includes(space.key)) {
            settings.targets.push(space.key);
        }

        return true;
    }

    function isPersonalSpace() {
        const space = getCurrentSpace();

        return canCustomizeSpace(space) &&
            settings.targets.includes(space.key);
    }

    function isDarkSpace(space = getCurrentSpace()) {
        return canCustomizeSpace(space) &&
            settings.targets.includes(space.key) &&
            settings.darkSpaces.includes(space.key);
    }

    // =====================================================
    // CONFIGURATIONS LOCALES
    // =====================================================

    // Les couleurs et la musique appartiennent à l'espace affiché, pas au navigateur entier.
    function isProfilePage(space = getViewedSpace()) {
        return !!space && space.type === 'sailor' && /^\/sailor-\d+(?:-[^/]+)?\/?$/i.test(location.pathname);
    }

    function isClubPage(space = getViewedSpace()) {
        return !!space && space.type === 'club' && /^\/club-\d+(?:-[^/]+)?\/?$/i.test(location.pathname);
    }

    function isAppearancePage(space = getViewedSpace()) {
        return isProfilePage(space) || isClubPage(space);
    }

    function canEditProfileSettings() {
        return isAppearancePage() && canCustomizeSpace();
    }

    // Les pages personnelles reconnues partagent le hub et la musique du profil.
    // Aucun autre profil ni aucune page générale ne reçoit cette palette personnelle.
    function isLinkedProfilePage(space = getViewedSpace()) {
        return !!space && space.type === 'sailor' && !!space.account &&
            space.id === space.account && !!(
                space.home || space.activity || space.votes || space.messaging || space.friends
            );
    }

    // Les couleurs du hub suivent aussi le club dans ses topics.
    // Le réglage musical reste réservé à l’accueil ; la lecture suit les pages du même espace.
    function isInterfacePage(space = getViewedSpace()) {
        return isProfilePage(space) || isLinkedProfilePage(space) || space?.type === 'club';
    }

    function canEditInterfaceSettings() {
        return isInterfacePage() && canCustomizeSpace();
    }

    function getLocalInterfaceColors() {
        return normalizeInterfacePalette(getSpaceBackground().interfaceColors);
    }

    function setLocalInterfaceColors(colors) {
        const space = getCurrentSpace();
        if (!canEditInterfaceSettings() || !space) return false;
        settings.backgrounds[space.key] = {
            ...getSpaceBackground(space), interfaceColors: normalizeInterfacePalette(colors)
        };
        if (!settings.targets.includes(space.key)) settings.targets.push(space.key);
        settings.enabled = true;
        return true;
    }

    function migrateInterfaceColors() {
        if (settings.migratedInterface016) return;
        const account = getConnectedSailorId();
        if (!account) return;
        const key = 'sailor-' + account;
        const old = normalizeInterfacePalette(settings.interfaceColors);
        if (Object.keys(old).length) {
            const background = normalizeBackground(settings.backgrounds[key]);
            settings.backgrounds[key] = {...background, interfaceColors: {...old, ...background.interfaceColors}};
            if (!settings.targets.includes(key)) settings.targets.push(key);
            const library = readInterfacePalettes();
            if (!library.saved.some(item => item.name === 'Couleurs avant V0.5.16')) {
                library.saved.push({name: 'Couleurs avant V0.5.16', colors: old});
                GM_setValue(PALETTES_KEY, library);
            }
        }
        settings.interfaceColors = {};
        settings.migratedInterface016 = true;
        saveSettings();
    }

    function normalizeMusic(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
        const id = typeof value.id === 'string' ? value.id : '';
        if (!(value.type === 'video' && /^[A-Za-z0-9_-]{11}$/.test(id)) &&
            !(value.type === 'playlist' && /^[A-Za-z0-9_-]{1,100}$/.test(id))) return null;
        return {type: value.type, id, autoplay: value.autoplay === true, loop: value.loop === true};
    }

    function parseMusicLink(value, autoplay, loop) {
        if (value.length > 500) return null;
        try {
            const url = new URL(value);
            if (url.protocol !== 'https:' || url.username || url.password || url.port ||
                !['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(url.hostname)) return null;
            const list = url.searchParams.get('list');
            const video = url.hostname === 'youtu.be' ? url.pathname.split('/')[1] :
                (url.searchParams.get('v') || url.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})\/?$/)?.[1]);
            return normalizeMusic({type: list ? 'playlist' : 'video', id: list || video, autoplay, loop});
        } catch { return null; }
    }

    function musicLink(music) {
        if (!music) return '';
        return music.type === 'playlist' ? 'https://www.youtube.com/playlist?list=' + music.id : 'https://www.youtube.com/watch?v=' + music.id;
    }

    function normalizeBackground(saved = {}) {
        if (!saved || typeof saved !== 'object') {
            saved = {};
        }

        return {
            image: validateImageURL(saved.image) || '',
            color: validateColor(saved.color) ? saved.color : '',
            html: typeof saved.html === 'string' ? saved.html : '',
            useHTML: saved.useHTML === true,

            overlayHTML:
                typeof saved.overlayHTML === 'string'
                    ? saved.overlayHTML
                    : '',

            useOverlay: saved.useOverlay === true,
            darkMode: saved.darkMode === true,
            interfaceColors: normalizeInterfacePalette(saved.interfaceColors),
            music: normalizeMusic(saved.music)
        };
    }

    function getSpaceBackground(space = getCurrentSpace()) {
        if (!space || !canCustomizeSpace(space)) {
            return normalizeBackground();
        }

        return normalizeBackground(
            settings.backgrounds[space.key]
        );
    }

    if (!settings.migrated030) {
        settings.targets.forEach(key => {
            if (!/^(sailor|club)-\d+$/.test(key)) return;

            if (!settings.backgrounds[key]) {
                settings.backgrounds[key] = {
                    image: validateImageURL(
                        settings.backgroundImage
                    ) || '',

                    color: validateColor(
                        settings.backgroundColor
                    ) ? settings.backgroundColor : '',

                    html: '',
                    useHTML: false,
                    overlayHTML: '',
                    useOverlay: false
                };
            }
        });

        settings.migrated030 = true;
        saveSettings();
    }

    if (!settings.migrated031) {
        const space = getCurrentSpace();

        if (
            settings.darkMode &&
            space &&
            (
                space.type === 'sailor' ||
                settings.targets.includes(space.key)
            )
        ) {
            if (!settings.targets.includes(space.key)) {
                settings.targets.push(space.key);
            }

            if (!settings.darkSpaces.includes(space.key)) {
                settings.darkSpaces.push(space.key);
            }
        }

        settings.darkMode = false;
        settings.migrated031 = true;

        saveSettings();
    }

    // =====================================================
    // COMMUNICATION AVEC LE SERVEUR SF+
    // =====================================================

    function apiRequest(action, data = null) {
        return new Promise((resolve, reject) => {
            let url = SERVER;

            const options = {
                method: data ? 'POST' : 'GET',
                anonymous: true,
                timeout: 20000,

                onload(response) {
                    try {
                        if (
                            response.status < 200 ||
                            response.status >= 300
                        ) {
                            throw new Error(
                                'Erreur HTTP ' + response.status
                            );
                        }

                        const result = JSON.parse(
                            response.responseText
                        );

                        if (!result || typeof result !== 'object') {
                            throw new Error('Réponse serveur invalide.');
                        }

                        resolve(result);
                    } catch (error) {
                        reject(error);
                    }
                },

                onerror() {
                    reject(new Error('Serveur SF+ inaccessible.'));
                },

                ontimeout() {
                    reject(new Error('Le serveur ne répond pas.'));
                },

                onabort() {
                    reject(new Error('Requête interrompue.'));
                }
            };

            if (data) {
                options.headers = {
                    'Content-Type': 'application/json'
                };

                options.data = JSON.stringify({
                    ...data,
                    action
                });
            } else {
                url += '?' + new URLSearchParams({
                    action
                }).toString();
            }

            options.url = url;

            GM_xmlhttpRequest(options);
        });
    }

    function apiReadCreation(key) {
        return new Promise((resolve, reject) => {
            const url = SERVER + '?' + new URLSearchParams({
                action: 'consulter',
                espace: key
            }).toString();

            GM_xmlhttpRequest({
                method: 'GET',
                url,
                anonymous: true,
                timeout: 20000,

                onload(response) {
                    try {
                        if (
                            response.status < 200 ||
                            response.status >= 300
                        ) {
                            throw new Error('Lecture impossible.');
                        }

                        const result = JSON.parse(
                            response.responseText
                        );

                        if (!result.ok || result.espace !== key) {
                            throw new Error('Réponse inattendue.');
                        }

                        resolve(result);
                    } catch (error) {
                        reject(error);
                    }
                },

                onerror() {
                    reject(new Error('Serveur inaccessible.'));
                },

                ontimeout() {
                    reject(new Error('Délai dépassé.'));
                },

                onabort() {
                    reject(new Error('Lecture interrompue.'));
                }
            });
        });
    }

    async function refreshPublicCreation() {
        const space = getViewedSpace();
        const sequence = ++publicationSequence;

        publicCreation = null;
        publicStatus = 'idle';

        applyAppearance();

        if (!space || settings.communityMode === 'off') {
            refreshSpace();
            refreshCommunity();
            return;
        }

        publicStatus = 'pending';
        refreshCommunity();

        try {
            const result = await apiReadCreation(space.key);

            if (
                sequence !== publicationSequence ||
                !sameSpace(space, getViewedSpace())
            ) {
                return;
            }

            publicCreation = result.personnalisation
                ? {
                    key: space.key,
                    configuration: normalizeBackground(
                        result.personnalisation
                    )
                }
                : null;

            publicStatus = publicCreation
                ? 'published'
                : 'empty';

        } catch {
            if (sequence !== publicationSequence) return;

            publicCreation = null;
            publicStatus = 'error';
        }

        applyAppearance();
        refreshSpace();
        refreshCommunity();
    }

    // =====================================================
    // SESSIONS COMMUNAUTAIRES PRIVÉES
    // =====================================================

    function getSessions() {
        const sessions = GM_getValue(SESSION_KEY, {});

        return sessions && typeof sessions === 'object'
            ? sessions
            : {};
    }

    function getSession(id = getConnectedSailorId()) {
        if (!id) return null;

        return getSessions()[id] || null;
    }

    function storeSession(id, session) {
        const sessions = getSessions();

        if (session) {
            sessions[id] = session;
        } else {
            delete sessions[id];
        }

        GM_setValue(SESSION_KEY, sessions);
    }

    function generateSecret() {
        const bytes = new Uint8Array(32);

        crypto.getRandomValues(bytes);

        return Array.from(
            bytes,
            byte => byte.toString(16).padStart(2, '0')
        ).join('');
    }

    function hasVerifiedSession(id = getConnectedSailorId()) {
        const session = getSession(id);

        return !!session &&
            session.verified === true &&
            /^[a-f0-9]{64}$/.test(session.secret || '') &&
            Number(session.expiration) > Date.now();
    }

    function authData(id) {
        const session = getSession(id);

        if (!hasVerifiedSession(id)) {
            throw new Error(
                'Vérifie ton compte SF+ au préalable.'
            );
        }

        return {
            sailorId: id,
            secret: session.secret
        };
    }

    function canonicalProfileURL(profile) {
        const url = new URL(profile.url);

        return 'https://www.sailorfuku.com' + url.pathname;
    }

    // =====================================================
    // VÉRIFICATION COMMUNAUTAIRE
    // =====================================================

    async function communityAction(callback) {
        if (communityBusy) return;

        communityBusy = true;
        refreshCommunity();

        try {
            await callback();
        } catch (error) {
            communityMessage.textContent =
                error.message || 'Action impossible.';
        } finally {
            communityBusy = false;
            refreshCommunity();
        }
    }

    async function requestVerification() {
        return communityAction(async () => {
            const profile = getConnectedProfile();

            if (!profile) {
                throw new Error('Connecte-toi à SailorFuku.');
            }

            if (hasVerifiedSession(profile.id)) {
                throw new Error('Ton compte est déjà vérifié.');
            }

            const existing = getSession(profile.id);

            if (
                existing?.code &&
                !existing.verified &&
                existing.challengeExpiration > Date.now()
            ) {
                communityMessage.textContent =
                    'Utilise le code de vérification déjà généré.';
                return;
            }

            const secret = generateSecret();

            const result = await apiRequest(
                'demanderVerification',
                {
                    sailorId: profile.id,
                    profil: canonicalProfileURL(profile),
                    secret
                }
            );

            if (!result.ok) {
                throw new Error(
                    result.erreur || 'Demande refusée.'
                );
            }

            if (!/^SFPLUS-[a-f0-9]{32}$/.test(result.code || '')) {
                throw new Error('Code serveur invalide.');
            }

            storeSession(profile.id, {
                secret,
                code: result.code,
                challengeExpiration: Number(result.expiration),
                verified: false
            });

            communityMessage.textContent =
                'Ton code est prêt à être copié.';
        });
    }

    // =====================================================
    // COPIE DU CODE EN BLANC
    // =====================================================

    function copyVerificationCode(formatted = true) {
        const session = getSession();

        if (
            !session ||
            session.verified ||
            session.challengeExpiration <= Date.now() ||
            !/^SFPLUS-[a-f0-9]{32}$/.test(session.code || '')
        ) {
            communityMessage.textContent =
                'Ce code a expiré. Génère un nouveau code.';

            refreshCommunity();
            return;
        }

        try {
            if (formatted) {
                const html =
                    '<span style="color: #ffffff;">' +
                    session.code +
                    '</span>';

                GM_setClipboard(html, 'html');

                communityMessage.textContent =
                    'Colle maintenant le code dans ta présentation, en mode édition normal. Il est mis en forme en blanc.';

            } else {
                GM_setClipboard(session.code, 'text');

                communityMessage.textContent =
                    'Colle le code dans ta présentation puis enregistre-la.';
            }

        } catch {
            challengeInput.focus();
            challengeInput.select();

            communityMessage.textContent =
                'La copie automatique est indisponible. Tu peux copier manuellement le code sélectionné.';
        }
    }

    async function verifyCommunityAccount() {
        return communityAction(async () => {
            const profile = getConnectedProfile();
            const session = getSession(profile?.id);

            if (
                !profile ||
                !session?.code ||
                session.challengeExpiration <= Date.now()
            ) {
                throw new Error(
                    'Génère un nouveau code de vérification.'
                );
            }

            const result = await apiRequest(
                'verifierCompte',
                {
                    code: session.code,
                    secret: session.secret
                }
            );

            if (!result.ok) {
                throw new Error(
                    result.erreur || 'Vérification refusée.'
                );
            }

            if (String(result.sailorId) !== profile.id) {
                throw new Error('Compte inattendu.');
            }

            storeSession(profile.id, {
                secret: session.secret,
                verified: true,
                expiration: Number(result.expiration)
            });

            communityDetails.open = false;

            communityMessage.textContent =
                'Compte vérifié ! Tu peux maintenant publier tes personnalisations. Le code de ta présentation peut être retiré.';
        });
    }

    async function testServer() {
        return communityAction(async () => {
            const result = await apiRequest('status');

            if (!result.ok) {
                throw new Error('Serveur indisponible.');
            }

            communityMessage.textContent =
                'Serveur connecté — V.' + result.version;
        });
    }

    async function checkSession() {
        return communityAction(async () => {
            const id = getConnectedSailorId();

            const result = await apiRequest(
                'session',
                authData(id)
            );

            if (!result.ok) {
                throw new Error(
                    result.erreur || 'Session refusée.'
                );
            }

            communityMessage.textContent =
                'Session communautaire reconnue.';
        });
    }

    function disconnectCommunity() {
        const id = getConnectedSailorId();

        if (!id) return;

        if (!confirm(
            'Effacer la session SF+ de ce navigateur ? Tes publications resteront en ligne.'
        )) return;

        storeSession(id, null);

        communityDetails.open = true;

        communityMessage.textContent =
            'Session locale effacée.';

        refreshCommunity();
    }

    // =====================================================
    // PUBLICATION ET RETRAIT
    // =====================================================

    async function publishCurrentSpace() {
        return communityAction(async () => {
            const space = getCurrentSpace();

            if (!space || !canCustomizeSpace(space)) {
                throw new Error(
                    'Cet espace ne peut pas être publié par ton compte.'
                );
            }

            const auth = authData(space.account);

            if (!confirm(
                'Publier les personnalisations de cet espace pour les utilisateurs de SF+ ? Les codes HTML, CSS et JS seront publics.'
            )) return;

            if (!await authorizeLocalSpace(space)) {
                throw new Error('Droits locaux non vérifiés.');
            }

            const configuration = {
                ...getSpaceBackground(space),
                darkMode: isDarkSpace(space)
            };

            const result = await apiRequest('publier', {
                ...auth,
                espace: space.key,
                configuration
            });

            if (!result.ok) {
                throw new Error(
                    result.erreur || 'Publication refusée.'
                );
            }

            communityMessage.textContent =
                'Création publiée pour la communauté.';

            if (sameSpace(space, getViewedSpace())) {
                await refreshPublicCreation();
            }
        });
    }

    async function unpublishCurrentSpace() {
        return communityAction(async () => {
            const space = getCurrentSpace();

            if (!space || !canCustomizeSpace(space)) {
                throw new Error('Espace non autorisé.');
            }

            const auth = authData(space.account);

            if (!confirm(
                'Retirer cet espace de la communauté ? Tes créations locales seront conservées.'
            )) return;

            const result = await apiRequest('retirer', {
                ...auth,
                espace: space.key
            });

            if (!result.ok) {
                throw new Error(
                    result.erreur || 'Retrait refusé.'
                );
            }

            communityMessage.textContent =
                'Publication retirée. Décors locaux conservés.';

            if (sameSpace(space, getViewedSpace())) {
                await refreshPublicCreation();
            }
        });
    }

    // =====================================================
    // CALQUES HTML / CSS / JS
    // =====================================================

    function removeHTMLBackground() {
        if (backgroundLinkTimer !== null) {
            window.clearInterval(backgroundLinkTimer);
            backgroundLinkTimer = null;
        }
        if (backgroundLinks) {
            backgroundLinks.remove();
            backgroundLinks = null;
        }
        backgroundLinkItems = [];
        backgroundLinkSignature = null;
        if (overlayLinks) {
            overlayLinks.remove();
            overlayLinks = null;
        }
        if (htmlFrame) {
            htmlFrame.remove();
            htmlFrame = null;
        }

        if (overlayFrame) {
            overlayFrame.remove();
            overlayFrame = null;
        }
    }

    function prepareHTML(value, allowJS) {
        const template = document.createElement('template');

        template.innerHTML = value;

        template.content.querySelectorAll(
            'script[src], iframe, frame, frameset, object, embed,' +
            'base, meta, link, portal, form'
        ).forEach(element => element.remove());

        if (!allowJS) {
            template.content.querySelectorAll('script')
                .forEach(element => element.remove());
        }

        return template.innerHTML;
    }

    // Le document créatif reste isolé. Seuls les liens HTTPS visibles et les
    // résumés des volets et boutons de copie explicites reçoivent des clics relayés.
    function reportOverlayLinks(foreground) {
        const type = 'sfplus:overlay-links:v1';
        let previous = '';
        const toggleIds = new WeakMap();
        let visibleToggles = new Map();
        let nextToggleId = 0;
        const copyButtons = new WeakMap();
        const copyTargets = new WeakMap();
        function prepareCopyButtons() {
            for (const pre of document.querySelectorAll('details[data-sfplus-toggle] pre')) {
                const text = pre.textContent;
                if (!text.trim() || text.length > 24000) continue;
                const previousButton = copyButtons.get(pre);
                if (previousButton?.isConnected && previousButton.nextElementSibling === pre) continue;
                if (previousButton) previousButton.remove();
                const button = document.createElement('button');
                button.type = 'button';
                button.setAttribute('data-sfplus-copy', '');
                button.textContent = 'Copier le code';
                button.style.cssText = 'display:block!important;box-sizing:border-box!important;width:100%!important;margin:8px 0 4px!important;padding:6px 10px!important;border:1px solid #cfd4da!important;border-radius:4px!important;background:#ededed!important;color:#414141!important;font:600 12px/1.4 Arial,sans-serif!important;cursor:pointer!important;pointer-events:auto!important;text-align:center!important;';
                pre.before(button);
                copyButtons.set(pre, button);
                copyTargets.set(button, pre);
            }
        }
        // Seule la géométrie disponible est communiquée au document isolé.
        addEventListener('message', event => {
            if (event.source !== parent || !event.data) return;
            if (event.data.type === 'sfplus:toggle-details:v1') {
                const details = visibleToggles.get(event.data.id);
                if (details?.isConnected && details.matches('details[data-sfplus-toggle]')) {
                    details.open = !details.open;
                    report();
                }
                return;
            }
            if (event.data.type !== 'sfplus:layout:v1') return;
            const left = event.data.left;
            if (!Number.isFinite(left) || left < 0 || left > innerWidth) return;
            document.documentElement.style.setProperty('--sfplus-left-space', left + 'px');
            document.documentElement.style.setProperty('--sfplus-left-panel-display', left >= 230 ? 'block' : 'none');
            // Position du casque, sans accès au DOM natif ni aux données du lecteur.
            const anchor = event.data.musicAnchor;
            const visible = anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.bottom) &&
                anchor.x >= 0 && anchor.x <= innerWidth && anchor.bottom > 0 && anchor.bottom < innerHeight;
            const root = document.documentElement.style;
            root.setProperty('--sfplus-music-anchor-display', visible ? 'block' : 'none');
            if (visible) {
                root.setProperty('--sfplus-music-anchor-x', anchor.x + 'px');
                root.setProperty('--sfplus-music-anchor-bottom', anchor.bottom + 'px');
            }
            report();
        });
        // Le texte sélectionnable est reconstruit côté SF+ sans HTML ni CSS du créateur.
        function readableTree(root) {
            let nodes = 0, chars = 0;
            const allowed = new Set(['DIV','P','OL','UL','LI','PRE','CODE','STRONG','B','EM','I','SPAN','BR','A']);
            function visit(node, depth) {
                if (++nodes > 500 || depth > 16) throw new Error('zone trop complexe');
                if (node.nodeType === 3) {
                    const text = node.nodeValue || '';
                    chars += text.length;
                    if (chars > 24000) throw new Error('zone trop longue');
                    return text;
                }
                if (node.nodeType !== 1) return null;
                if (node.tagName === 'BUTTON' && copyTargets.has(node)) {
                    return {tag:'copy', text:copyTargets.get(node).textContent};
                }
                if (!allowed.has(node.tagName)) return null;
                const children = Array.from(node.childNodes, child => visit(child, depth + 1)).filter(child => child !== null);
                const result = {tag:node.tagName.toLowerCase(), children};
                if (node.tagName === 'A') {
                    try {
                        const url = new URL(node.getAttribute('href'), document.baseURI);
                        if (url.protocol === 'https:' && !url.username && !url.password) result.href = url.href;
                    } catch (_) {}
                }
                return result;
            }
            try { return visit(root, 0); } catch (_) { return null; }
        }
        function report() {
            prepareCopyButtons();
            const links = [];
            let copyBudget = 48000;
            visibleToggles = new Map();
            const readable = [];
            // Les panneaux explicites et les blocs pre sont sélectionnables au premier plan.
            // Les liens ordinaires restent disponibles si le transfert d'un panneau échoue.
            for (const node of foreground ? document.querySelectorAll('details[data-sfplus-toggle][open] [data-sfplus-readable], details[data-sfplus-toggle][open] pre') : []) {
                if (readable.length >= 12 || readable.some(parent => parent.contains(node))) continue;
                const css = getComputedStyle(node), r = node.getBoundingClientRect();
                if (css.visibility !== 'visible' || css.display === 'none' || css.pointerEvents === 'none' || Number(css.opacity) === 0) continue;
                if (r.width < 1 || r.height < 1 || r.left < 0 || r.top < 0 || r.right > innerWidth || r.top >= innerHeight) continue;
                const h = Math.min(r.height, innerHeight - r.top - 8);
                if (h < 20) continue;
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(h / 2, 20));
                if (!hit || !node.contains(hit)) continue;
                const tree = readableTree(node);
                if (!tree) continue;
                const size = JSON.stringify(tree).length;
                if (size > copyBudget) continue;
                copyBudget -= size;
                readable.push(node);
                links.push({kind:'readable', tree, code:node.tagName === 'PRE', x:r.left, y:r.top, w:r.width, h});
            }
            for (const link of document.querySelectorAll('a[href], details[data-sfplus-toggle] > summary:first-of-type, button[data-sfplus-copy]')) {
                if (links.length >= 300) break;
                if (readable.some(node => node.contains(link))) continue;
                const isToggle = link.tagName === 'SUMMARY';
                const isCopy = link.tagName === 'BUTTON';
                const details = isToggle ? link.parentElement : null;
                let url, copyText;
                if (isCopy) {
                    const pre = copyTargets.get(link);
                    if (!pre?.isConnected || link.nextElementSibling !== pre || !pre.closest('details[data-sfplus-toggle][open]')) continue;
                    copyText = pre.textContent;
                    if (!copyText.trim() || copyText.length > 24000 || copyText.length > copyBudget) continue;
                } else if (!isToggle) {
                    try { url = new URL(link.getAttribute('href'), document.baseURI); }
                    catch (_) { continue; }
                    if (url.protocol !== 'https:' || url.username || url.password) continue;
                }
                const style = getComputedStyle(link);
                if (style.visibility !== 'visible' || style.pointerEvents === 'none') continue;
                let left = 0, top = 0, right = innerWidth, bottom = innerHeight;
                let visible = true;
                for (let node = link; node; node = node.parentElement) {
                    const css = getComputedStyle(node);
                    if (css.display === 'none' || Number(css.opacity) === 0 || css.contentVisibility === 'hidden') {
                        visible = false;
                        break;
                    }
                    if (node !== link && node !== document.body && node !== document.documentElement) {
                        const r = node.getBoundingClientRect();
                        if (css.overflowX !== 'visible') { left = Math.max(left, r.left); right = Math.min(right, r.right); }
                        if (css.overflowY !== 'visible') { top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); }
                    }
                }
                if (!visible) continue;
                for (const r of link.getClientRects()) {
                    if (links.length >= 300) break;
                    const x = Math.max(left, r.left), y = Math.max(top, r.top);
                    const w = Math.min(right, r.right) - x, h = Math.min(bottom, r.bottom) - y;
                    if (w < 1 || h < 1) continue;
                    const hit = document.elementFromPoint(x + w / 2, y + h / 2);
                    if (!hit || !link.contains(hit)) continue;
                    const label = (link.getAttribute('aria-label') || link.textContent.trim() || link.title || (isCopy ? 'Copier le code' : isToggle ? 'Ouvrir ou fermer' : url.hostname)).slice(0, 180);
                    if (isToggle) {
                        if (!toggleIds.has(details)) toggleIds.set(details, String(++nextToggleId));
                        const id = toggleIds.get(details);
                        visibleToggles.set(id, details);
                        links.push({kind:'details', id, open:details.open, label, x, y, w, h});
                    } else if (isCopy) {
                        if (copyText.length > copyBudget) break;
                        copyBudget -= copyText.length;
                        links.push({kind:'copy', text:copyText, label:'Copier le code', x, y, w, h});
                    } else {
                        links.push({href:url.href, label, x, y, w, h});
                    }
                }
            }
            const signature = JSON.stringify(links);
            if (signature !== previous) {
                previous = signature;
                parent.postMessage({type, links}, '*');
            }
        }
        report();
        addEventListener('resize', report);
        addEventListener('scroll', report, true);
        addEventListener('toggle', report, true);
        setInterval(report, 100);
    }

    function validateReadableTree(value, limit) {
        let count = 0, size = 0;
        const allowed = new Set(['div','p','ol','ul','li','pre','code','strong','b','em','i','span','br','a','copy']);
        function visit(node, depth) {
            if (++count > 500 || depth > 16) throw new Error('zone invalide');
            if (typeof node === 'string') {
                size += node.length;
                if (size > limit) throw new Error('texte trop long');
                return node;
            }
            if (!node || typeof node !== 'object' || !allowed.has(node.tag)) throw new Error('balise interdite');
            if (node.tag === 'copy') {
                if (typeof node.text !== 'string' || !node.text.trim() || node.text.length > 24000) throw new Error('code invalide');
                size += node.text.length;
                if (size > limit) throw new Error('texte trop long');
                return {tag:'copy', text:node.text};
            }
            if (!Array.isArray(node.children) || node.children.length > 500) throw new Error('enfants invalides');
            const result = {tag:node.tag, children:node.children.map(child => visit(child, depth + 1))};
            if (node.tag === 'a' && typeof node.href === 'string' && node.href.length <= 8192) {
                try {
                    const url = new URL(node.href);
                    if (url.protocol === 'https:' && !url.username && !url.password) result.href = url.href;
                } catch (_) {}
            }
            return result;
        }
        try {
            const tree = visit(value, 0);
            if (!tree || typeof tree !== 'object' || !['div','pre','p'].includes(tree.tag)) return null;
            const cost = JSON.stringify(tree).length;
            return cost <= limit ? {tree, cost} : null;
        } catch (_) { return null; }
    }

    function updateOverlayLinks(event) {
        if (event.origin !== 'null') return;
        const foreground = overlayFrame && overlayLinks && event.source === overlayFrame.contentWindow;
        const background = htmlFrame && backgroundLinks && event.source === htmlFrame.contentWindow;
        if (!foreground && !background) return;
        const data = event.data;
        if (!data || data.type !== 'sfplus:overlay-links:v1' || !Array.isArray(data.links)) return;
        const valid = [];
        let copyBudget = 48000;
        for (const item of data.links.slice(0, 300)) {
            if (!item || typeof item !== 'object') continue;
            const isToggle = item.kind === 'details';
            const isCopy = item.kind === 'copy';
            const isReadable = item.kind === 'readable';
            let url, readable;
            if (isReadable) {
                if (!foreground || typeof item.code !== 'boolean') continue;
                readable = validateReadableTree(item.tree, copyBudget);
                if (!readable || item.code !== (readable.tree.tag === 'pre')) continue;
            } else if (isCopy) {
                if (typeof item.text !== 'string' || !item.text.trim() || item.text.length > 24000 || item.text.length > copyBudget) continue;
            } else if (isToggle) {
                if (typeof item.id !== 'string' || !/^\d{1,12}$/.test(item.id) || typeof item.open !== 'boolean') continue;
            } else {
                if (typeof item.href !== 'string' || item.href.length > 8192) continue;
                try { url = new URL(item.href); } catch (_) { continue; }
                if (url.protocol !== 'https:' || url.username || url.password) continue;
            }
            if (![item.x, item.y, item.w, item.h].every(Number.isFinite) || item.w <= 0 || item.h <= 0) continue;
            const x = Math.max(0, item.x), y = Math.max(0, item.y);
            const w = Math.min(window.innerWidth, item.x + item.w) - x;
            const h = Math.min(window.innerHeight, item.y + item.h) - y;
            if (w < 1 || h < 1) continue;
            if (isReadable) {
                copyBudget -= readable.cost;
                valid.push({kind:'readable', tree:readable.tree, code:item.code, x, y, w, h});
                continue;
            }
            const label = typeof item.label === 'string' ? item.label.slice(0,180) : (isCopy ? 'Copier le code' : isToggle ? 'Ouvrir ou fermer' : url.hostname);
            if (isCopy) {
                copyBudget -= item.text.length;
                valid.push({kind:'copy', text:item.text, label:'Copier le code', x, y, w, h});
            } else {
                valid.push(isToggle ? {kind:'details', id:item.id, open:item.open, label, x, y, w, h} : {href:url.href, label, x, y, w, h});
            }
        }
        if (foreground) {
            renderCreativeLinks(overlayLinks, valid);
        } else {
            backgroundLinkItems = valid;
            refreshBackgroundLinks();
        }
    }

    // Les liens arrière-plan ne doivent jamais passer par-dessus le jeu.
    // On retire les rectangles des éléments natifs, même si leur fond est transparent.
    function protectedBackgroundRects() {
        const elements = new Set(document.querySelectorAll('#container,#contentContainer,#content,#game_header,#player_menu,#footer,#sfplus-interface'));
        if (document.body) {
            for (const element of document.body.children) {
                if (element === htmlFrame || element === overlayFrame || element === backgroundLinks || element === overlayLinks) continue;
                if (['SCRIPT','STYLE','LINK','TEMPLATE','NOSCRIPT'].includes(element.tagName)) continue;
                if (element.id === 'animations' && !element.childElementCount) continue;
                elements.add(element);
            }
        }
        const rects = [];
        for (const element of elements) {
            const css = getComputedStyle(element);
            if (css.display === 'none' || css.visibility !== 'visible' || Number(css.opacity) === 0 || css.pointerEvents === 'none') continue;
            const r = element.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) rects.push(r);
        }
        return rects;
    }

    function subtractBackgroundRect(item, obstacle) {
        const right = item.x + item.w, bottom = item.y + item.h;
        const x1 = Math.max(item.x, obstacle.left), y1 = Math.max(item.y, obstacle.top);
        const x2 = Math.min(right, obstacle.right), y2 = Math.min(bottom, obstacle.bottom);
        if (x2 <= x1 || y2 <= y1) return [item];
        return [
            {...item, h: y1 - item.y},
            {...item, y: y2, h: bottom - y2},
            {...item, y: y1, w: x1 - item.x, h: y2 - y1},
            {...item, x: x2, y: y1, w: right - x2, h: y2 - y1}
        ].filter(r => r.w >= 1 && r.h >= 1);
    }

    function refreshBackgroundLinks() {
        if (!backgroundLinks) return;
        const obstacles = protectedBackgroundRects();
        const visible = [];
        for (const item of backgroundLinkItems) {
            let parts = [item];
            for (const obstacle of obstacles) {
                parts = parts.flatMap(part => subtractBackgroundRect(part, obstacle)).slice(0, 300);
                if (!parts.length) break;
            }
            for (const part of parts) {
                if (visible.length >= 300) break;
                visible.push(part);
            }
            if (visible.length >= 300) break;
        }
        const signature = JSON.stringify(visible);
        if (signature === backgroundLinkSignature) return;
        backgroundLinkSignature = signature;
        renderCreativeLinks(backgroundLinks, visible);
    }

    const creativeCopyPayloads = new WeakMap();
    const creativeCopyFeedback = new WeakMap();

    const creativeReadableState = new WeakMap();

    function renderReadableContent(host, item) {
        const signature = JSON.stringify(item.tree);
        if (creativeReadableState.get(host) === signature) return;
        creativeReadableState.set(host, signature);
        const shadow = host.shadowRoot || host.attachShadow({mode:'open'});
        const style = document.createElement('style');
        style.textContent = `
            :host { color:#5e636b; font:500 13px/1.4 'Rajdhani','Bahnschrift',sans-serif; }
            * { box-sizing:border-box; user-select:text; -webkit-user-select:text; }
            .body { width:100%; min-height:100%; padding:0; background:#f7f7f7; color:#5e636b; overflow-wrap:anywhere; text-align:left; }
            p { margin:0 0 8px; } ol,ul { margin:0 0 8px; padding-left:19px; }
            pre { margin:8px 0; padding:9px; background:#292929; color:#ededed; border-radius:4px; font:11px/1.35 Consolas,monospace; white-space:pre-wrap; overflow-wrap:anywhere; }
            .only-code pre { margin:0; min-height:100%; }
            a { color:#4b4e56; text-decoration:underline; font-weight:700; cursor:pointer; }
            button { display:block; width:100%; margin:8px 0 4px; padding:6px 10px; border:1px solid #cfd4da; border-radius:4px; background:#ededed; color:#414141; font:600 12px/1.4 Arial,sans-serif; cursor:pointer; user-select:none; }
        `;
        function build(node) {
            if (typeof node === 'string') return document.createTextNode(node);
            if (node.tag === 'copy') {
                const button = document.createElement('button');
                button.type = 'button'; button.textContent = 'Copier le code';
                button.setAttribute('aria-live','polite');
                button.addEventListener('click', event => {
                    if (!event.isTrusted || !host.isConnected || !button.isConnected) return;
                    const feedback = message => {
                        if (!button.isConnected) return;
                        button.textContent = message;
                        clearTimeout(creativeCopyFeedback.get(button));
                        creativeCopyFeedback.set(button,setTimeout(() => {button.textContent='Copier le code';},1800));
                    };
                    try { Promise.resolve(GM_setClipboard(node.text,'text')).then(() => feedback('Code copié !'), () => feedback('Copie impossible')); }
                    catch (_) { feedback('Copie impossible'); }
                });
                return button;
            }
            const element = document.createElement(node.tag === 'a' && !node.href ? 'span' : node.tag);
            if (node.tag === 'a' && node.href) {
                element.href = node.href; element.target = '_blank'; element.rel = 'noopener noreferrer'; element.referrerPolicy = 'no-referrer';
            }
            for (const child of node.children) element.appendChild(build(child));
            return element;
        }
        const body = document.createElement('div');
        body.className = 'body' + (item.code ? ' only-code' : '');
        body.appendChild(build(item.tree));
        shadow.replaceChildren(style, body);
    }

    function renderCreativeLinks(layer, valid) {
        // Réutiliser les zones : ne pas perdre le focus clavier lors d'une animation.
        valid.forEach((item, index) => {
            const isToggle = item.kind === 'details';
            const isCopy = item.kind === 'copy';
            const isReadable = item.kind === 'readable';
            const kind = isReadable ? 'readable' : isCopy ? 'copy' : isToggle ? 'details' : 'link';
            const tag = isReadable ? 'DIV' : isToggle || isCopy ? 'BUTTON' : 'A';
            let link = layer.children[index];
            if (!link || link.tagName !== tag || link.dataset.sfplusCreativeKind !== kind) {
                const old = link;
                link = document.createElement(tag.toLowerCase());
                link.dataset.sfplusCreativeKind = kind;
                if (isReadable) {
                    link.setAttribute('role','region');
                    link.setAttribute('aria-label','Texte sélectionnable SF+');
                } else if (isCopy) {
                    link.type = 'button';
                    link.addEventListener('click', event => {
                        // Jamais de copie sur un message du calque ou un clic synthétique.
                        if (!event.isTrusted || !link.isConnected || (layer !== overlayLinks && layer !== backgroundLinks)) return;
                        const text = creativeCopyPayloads.get(link);
                        if (typeof text !== 'string' || !text.trim() || text.length > 24000) return;
                        const feedback = message => {
                            if (!link.isConnected || creativeCopyPayloads.get(link) !== text) return;
                            const oldTimer = creativeCopyFeedback.get(link);
                            if (oldTimer !== undefined) clearTimeout(oldTimer);
                            link.textContent = message;
                            link.title = message;
                            creativeCopyFeedback.set(link, setTimeout(() => {
                                creativeCopyFeedback.delete(link);
                                link.textContent = 'Copier le code';
                                link.title = 'Copier le code';
                            }, 1800));
                        };
                        try {
                            const result = GM_setClipboard(text, 'text');
                            Promise.resolve(result).then(() => feedback('Code copié !'), () => feedback('Copie impossible'));
                        } catch (_) {
                            feedback('Copie impossible');
                        }
                    });
                } else if (isToggle) {
                    link.type = 'button';
                    link.addEventListener('click', () => {
                        const frame = layer === overlayLinks ? overlayFrame : layer === backgroundLinks ? htmlFrame : null;
                        const id = link.dataset.sfplusToggleId;
                        if (frame?.contentWindow && id && /^\d{1,12}$/.test(id)) {
                            frame.contentWindow.postMessage({type:'sfplus:toggle-details:v1', id}, '*');
                        }
                    });
                } else {
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                    link.referrerPolicy = 'no-referrer';
                }
                link.style.cssText = 'all:initial!important;position:absolute!important;display:block!important;box-sizing:border-box!important;pointer-events:auto!important;cursor:pointer!important;background:transparent!important;outline-offset:2px!important;';
                link.addEventListener('focus', () => link.style.setProperty('outline', '2px solid #b69b79', 'important'));
                link.addEventListener('blur', () => link.style.removeProperty('outline'));
                if (isReadable) {
                    link.style.setProperty('overflow','auto','important');
                    link.style.setProperty('user-select','text','important');
                    link.style.setProperty('-webkit-user-select','text','important');
                    link.style.setProperty('cursor','auto','important');
                    link.style.setProperty('overscroll-behavior','contain','important');
                    link.style.setProperty('background',item.code ? '#292929' : '#f7f7f7','important');
                }
                if (old) old.replaceWith(link);
                else layer.appendChild(link);
            }
            if (isReadable) {
                renderReadableContent(link,item);
            } else if (isCopy) {
                const changed = creativeCopyPayloads.get(link) !== item.text;
                creativeCopyPayloads.set(link, item.text);
                if (changed) {
                    const timer = creativeCopyFeedback.get(link);
                    if (timer !== undefined) clearTimeout(timer);
                    creativeCopyFeedback.delete(link);
                    link.textContent = 'Copier le code';
                    link.title = 'Copier le code';
                }
                link.setAttribute('aria-label', 'Copier le code');
                link.setAttribute('aria-live', 'polite');
                // Le bouton natif visible recouvre uniquement son équivalent dans le calque.
                for (const [key, val] of [['background','#ededed'],['color','#414141'],['border','1px solid #cfd4da'],['border-radius','4px'],['font','600 12px/1.4 Arial,sans-serif'],['text-align','center'],['overflow','hidden']]) {
                    link.style.setProperty(key, val, 'important');
                }
            } else if (isToggle) {
                link.dataset.sfplusToggleId = item.id;
                link.title = item.label;
                link.setAttribute('aria-label', item.label);
                link.setAttribute('aria-expanded', String(item.open));
            } else {
                link.href = item.href;
                link.title = item.href;
                link.setAttribute('aria-label', item.label + ' — ' + item.href);
            }
            for (const [key, val] of [['left',item.x],['top',item.y],['width',item.w],['height',item.h]]) {
                link.style.setProperty(key, val + 'px', 'important');
            }
        });
        while (layer.children.length > valid.length) layer.lastElementChild.remove();
    }

    // Mesurer le bord réel du cadre central sans exposer son DOM au calque.
    function measureCreativeLeftSpace() {
        const rects = [];
        for (const selector of ['#contentContainer', '#content']) {
            const element = document.querySelector(selector);
            if (!element) continue;
            const css = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            if (css.display !== 'none' && css.visibility !== 'hidden' && rect.width > 0 && rect.height > 0) rects.push(rect);
        }
        if (!rects.length) return 0;
        return Math.max(0, Math.floor(Math.min(window.innerWidth, ...rects.map(rect => rect.left))));
    }

    function measureCreativeMusicAnchor() {
        const dock = document.getElementById('sfplus-music-dock');
        if (!dock || dock.hidden) return null;
        const button = dock.querySelector('.sfplus-music-headset');
        if (!button) return null;
        const rect = button.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0 || rect.right <= 0 ||
            rect.left >= window.innerWidth || rect.top < 0 || rect.bottom >= window.innerHeight) return null;
        return {
            x: Math.round(rect.left + rect.width / 2),
            bottom: Math.round(rect.bottom)
        };
    }

    function sendCreativeLayout(frame, left, force = false) {
        if (!frame || !frame.contentWindow) return;
        const musicAnchor = measureCreativeMusicAnchor();
        const signature = JSON.stringify([left, musicAnchor]);
        if (!force && creativeLayoutSent.get(frame) === signature) return;
        frame.contentWindow.postMessage({type: 'sfplus:layout:v1', left, musicAnchor}, '*');
        creativeLayoutSent.set(frame, signature);
    }

    function refreshCreativeLayout() {
        if (!htmlFrame && !overlayFrame) return;
        const left = measureCreativeLeftSpace();
        sendCreativeLayout(htmlFrame, left);
        sendCreativeLayout(overlayFrame, left);
    }

    window.addEventListener('resize', refreshCreativeLayout);
    window.addEventListener('scroll', refreshCreativeLayout, true);
    window.addEventListener('message', updateOverlayLinks);
    window.addEventListener('resize', refreshBackgroundLinks);
    window.addEventListener('scroll', refreshBackgroundLinks, true);

    function createHTMLDocument(value, allowJS, foreground = false) {
        const content = prepareHTML(value, allowJS);
        // En mode simple, le nonce autorise seulement le relais SF+, pas le JS créatif.
        const nonce = !allowJS
            ? Array.from(crypto.getRandomValues(new Uint8Array(18)), n => n.toString(16).padStart(2, '0')).join('')
            : '';
        const scriptPolicy = allowJS ? "'unsafe-inline'" : nonce ? "'nonce-" + nonce + "'" : "'none'";
        const linkBridge = '<script' + (nonce ? ' nonce="' + nonce + '"' : '') + '>(' + reportOverlayLinks.toString() + ')(' + JSON.stringify(foreground) + ');</script>';

        return `
            <!DOCTYPE html>
            <html lang="fr" style="color-scheme:light!important">
            <head>
                <meta charset="UTF-8">
                <meta name="color-scheme" content="light">
                <meta name="viewport"
                    content="width=device-width, initial-scale=1">
                <meta name="referrer" content="no-referrer">

                <meta http-equiv="Content-Security-Policy"
                    content="
                        default-src 'none';
                        script-src ${scriptPolicy};
                        style-src 'unsafe-inline';
                        img-src https: data:;
                        font-src https: data:;
                        media-src https: data:;
                        connect-src 'none';
                        frame-src 'none';
                        object-src 'none';
                        worker-src 'none';
                        base-uri 'none';
                        form-action 'none';
                    ">

                <style>
                    :root {
                        color-scheme:light!important;
                        --sfplus-left-space:0px;
                        --sfplus-left-panel-display:none;
                        --sfplus-music-anchor-display:none;
                        --sfplus-music-anchor-x:0px;
                        --sfplus-music-anchor-bottom:0px;
                    }

                    html,body {
                        width:100%;
                        height:100%;
                        margin:0;
                        padding:0;
                        overflow:hidden;
                        background:transparent;
                    }

                    * {
                        box-sizing:border-box;
                    }
                </style>
            </head>

            <body>${content}${linkBridge}</body>
            </html>
        `;
    }

    function applyHTMLBackground(
        value,
        foreground = false,
        allowJS = true
    ) {
        if (!value || !value.trim()) return;

        const frame = document.createElement('iframe');

        frame.id = foreground
            ? 'sfplus-html-overlay'
            : 'sfplus-html-background';

        frame.setAttribute(
            'sandbox',
            'allow-scripts'
        );

        frame.setAttribute('aria-hidden', 'true');
        frame.setAttribute('referrerpolicy', 'no-referrer');

        frame.setAttribute(
            'title',
            foreground ? 'Animation SF+' : 'Décor SF+'
        );

        frame.tabIndex = -1;
        frame.inert = true;

        frame.style.cssText = `
            position:fixed!important;
            inset:0!important;
            width:100%!important;
            height:100%!important;
            margin:0!important;
            padding:0!important;
            border:none!important;
            background:transparent!important;
            color-scheme:light!important;
            pointer-events:none!important;
            z-index:${foreground ? '2147483646' : '-1'}!important;
            display:block!important;
        `;

        frame.addEventListener('load', () => sendCreativeLayout(frame, measureCreativeLeftSpace(), true));
        frame.srcdoc = createHTMLDocument(value, allowJS, foreground);

        if (foreground) {
            overlayFrame = frame;
            overlayLinks = document.createElement('div');
            overlayLinks.id = 'sfplus-overlay-links';
            overlayLinks.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;display:block!important;pointer-events:none!important;z-index:2147483646!important;overflow:hidden!important;';
            document.documentElement.appendChild(frame);
            document.documentElement.appendChild(overlayLinks);
        } else {
            htmlFrame = frame;
            backgroundLinks = document.createElement('div');
            backgroundLinks.id = 'sfplus-background-links';
            backgroundLinks.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;display:block!important;pointer-events:none!important;z-index:0!important;overflow:hidden!important;';
            document.documentElement.appendChild(frame);
            document.documentElement.appendChild(backgroundLinks);
        }
        // Une seule minuterie pour les deux calques, y compris si seul le premier plan existe.
        if (backgroundLinkTimer === null) {
            backgroundLinkTimer = window.setInterval(() => {
                refreshCreativeLayout();
                refreshBackgroundLinks();
            }, 150);
        }
        refreshCreativeLayout();
    }

    // =====================================================
    // MODE SOMBRE
    // =====================================================

    function getDarkRules() {
        return `
            html:root {
                color-scheme:dark!important;
                background:#030303!important;
                color:#999999!important;
            }

            body,body.main-body {
                background:transparent!important;
                color:#999999!important;
            }

            #container,#contentContainer,#content {
                background-color:transparent!important;
                background-image:none!important;
                color:#999999!important;
            }

            #game_header,#player_menu,
            #game_header .game,#player_menu .game,
            #player_menu .menu-links,
            #game_header #navigation,
            #game_header #navigation-extra,
            #game_header .menu-ressources {
                background:#070707!important;
                color:#999999!important;
                border-color:#303030!important;
                box-shadow:none!important;
            }

            #player_menu .menu-links > a,
            #game_header .nav-button,
            #game_header .nav-button > a,
            #game_header .ressource {
                background:#080808!important;
                background-image:none!important;
                color:#929292!important;
                border-color:#353535!important;
                box-shadow:none!important;
                text-shadow:none!important;
            }

            #player_menu .menu-links > a {
                box-shadow:inset 0 0 0 1px #353535!important;
            }

            #player_menu .menu-links > a:hover,
            #game_header .nav-button > a:hover {
                background:#181818!important;
                color:#c0c0c0!important;
                border-color:#505050!important;
            }

            #player_menu .menu-links > a.active {
                background:#141414!important;
                color:#b5b5b5!important;
                border-color:#505050!important;
            }

            #game_header .fa,#player_menu .fa {
                color:inherit!important;
                text-shadow:none!important;
            }

            .jq-dropdown-menu,.jq-dropdown-panel,
            .ui-menu,.ui-dialog,.ui-dialog-content,
            .ui-widget-content {
                background:#0b0b0b!important;
                color:#999999!important;
                border-color:#383838!important;
                box-shadow:none!important;
            }

            .jq-dropdown-menu a {
                color:#999999!important;
                background:transparent!important;
            }

            .jq-dropdown-menu a:hover {
                color:#cccccc!important;
                background:#1b1b1b!important;
            }

            .jq-dropdown-divider {
                border-color:#333333!important;
            }

            .profile-summary,.profile-summary-grid,
            .profile-identity,.profile-facts,
            .profile-scores,.profile-score,
            .profile-streak,.profile-book,
            .profile-book-shelf,.profile-column-1,
            .profile-column-2,.profile-clubs-list,
            .profile-wishlist,.profile-edit,
            .profilRessources,.articleCadre,
            .amiesListe,#amies2,#commentaires,
            #commentaires .bubble,.presentation-content,
            .room-menu,.menuDecoration,#listeDecoration {
                background-color:#0b0b0b!important;
                color:#999999!important;
                border-color:#303030!important;
                box-shadow:none!important;
            }

            .profile-book-shelfline,
            .profile-book-shelfline::before,
            .profile-book-shelfline::after {
                background:#303030!important;
                background-image:none!important;
                border-color:#383838!important;
                box-shadow:none!important;
            }

            #content .profilRessources.articleCadre {
                background-color:#0b0b0b!important;
                background-image:none!important;
                border-color:#383838!important;
                color:#999999!important;
                box-shadow:none!important;
            }

            #content .profilRessources.articleCadre a.article {
                background-color:#0b0b0b!important;
                background-image:none!important;
                border-color:#383838!important;
                color:#999999!important;
                outline:1px solid #383838!important;
                outline-offset:-1px!important;
                box-shadow:none!important;
                text-shadow:none!important;
            }

            #content .profilRessources.articleCadre a.article:hover {
                background-color:#151515!important;
                outline-color:#555555!important;
            }

            #content .profilRessources.articleCadre .carre.photo {
                background-color:#101010!important;
                background-image:none!important;
                border-color:#383838!important;
                box-shadow:none!important;
            }

            #content .profilRessources.articleCadre .article_info {
                background-color:#080808!important;
                background-image:none!important;
                border-color:#383838!important;
                color:#999999!important;
                box-shadow:none!important;
                text-shadow:none!important;
            }

            #content .profilRessources.articleCadre .article_info .valeur {
                background:transparent!important;
                color:#aaaaaa!important;
                border-color:#383838!important;
                text-shadow:none!important;
            }

            #content .profilRessources.articleCadre .data,
            #content .amiesListe .data,
            #content #amies2 .data,
            #content .profile-column-1 .data:has(>a[href*="amies_id="]) {
                background-color:#0b0b0b!important;
                background-image:none!important;
                border-color:#383838!important;
                color:#999999!important;
                box-shadow:none!important;
                text-shadow:none!important;
            }

            #content .profilRessources.articleCadre .data a,
            #content .profilRessources.articleCadre .data span,
            #content .profilRessources.articleCadre .data strong,
            #content .data > a[href*="amies_id="] {
                color:#aaaaaa!important;
                text-shadow:none!important;
            }

            #content .data > a[href*="amies_id="] {
                background:transparent!important;
                border-color:#383838!important;
            }

            #content .data > a[href*="amies_id="]:hover {
                color:#cccccc!important;
            }

            #commentaires .bubble,
            #commentaires .bubble .bloc,
            #content .bubble {
                background-color:#0b0b0b!important;
                background-image:none!important;
                color:#999999!important;
                border-color:#303030!important;
                box-shadow:none!important;
            }

            #commentaires .bubble .text,
            #content .bubble .text {
                background-color:#151515!important;
                background-image:none!important;
                color:#aaaaaa!important;
                border-color:#383838!important;
                box-shadow:inset 0 0 0 1px #383838!important;
                text-shadow:none!important;
            }

            #commentaires .bubble .text a,
            #content .bubble .text a {
                color:#b0b0b0!important;
            }

            #commentaires .bubble .text .control,
            #content .bubble .text .control {
                background:transparent!important;
                color:#777777!important;
                border-color:#383838!important;
            }

            #commentaires .bubble .text .control a,
            #content .bubble .text .control a {
                background:transparent!important;
                color:#777777!important;
                text-shadow:none!important;
            }

            #commentaires .bubble .text .control a:hover,
            #content .bubble .text .control a:hover {
                color:#cccccc!important;
            }

            .shop.wishlist,.profile-wishlist {
                background-color:#0b0b0b!important;
                background-image:none!important;
                color:#999999!important;
                border-color:#383838!important;
            }

            .wishlist .article,.profile-wishlist .article {
                background-color:#0b0b0b!important;
                border-color:#383838!important;
                outline:1px solid #383838!important;
                outline-offset:-1px!important;
                box-shadow:none!important;
            }

            .wishlist .article .photo,
            .profile-wishlist .article .photo {
                background-color:#101010!important;
                border-color:#383838!important;
                box-shadow:none!important;
            }

            .wishlist .article .creator,
            .profile-wishlist .article .creator {
                color:#999999!important;
                border-color:#383838!important;
            }

            .wishlist .article .price,
            .profile-wishlist .article .price {
                background-color:#080808!important;
                color:#aaaaaa!important;
                border-color:#383838!important;
            }

            .wishlist .wishlist-more,
            .profile-wishlist .wishlist-more,
            a.wishlist-more {
                background:#080808!important;
                color:#999999!important;
                border:1px solid #383838!important;
                box-sizing:border-box!important;
                box-shadow:none!important;
                text-shadow:none!important;
            }

            a.wishlist-more:hover {
                background:#181818!important;
                color:#cccccc!important;
                border-color:#555555!important;
            }

            #content h1,#content h2,
            #content h3,#content h4,
            .ui-dialog-titlebar {
                background-color:#101010!important;
                background-image:none!important;
                color:#a0a0a0!important;
                border-color:#333333!important;
                text-shadow:none!important;
            }

            #content a,#contentContainer a {
                color:#a0a0a0;
            }

            #content a:hover {
                color:#d0d0d0;
            }

            button,input[type="button"],
            input[type="submit"],input[type="reset"],
            a.button,.button,.ui-button,
            .button-profile-decoration-edit,
            .button-profile-extra,
            .button-profile-bubble,
            .button-profile-outfit-edit,
            .pbook-archives-toggle {
                background-color:#080808!important;
                background-image:none!important;
                color:#999999!important;
                border:1px solid #383838!important;
                box-shadow:none!important;
                text-shadow:none!important;
            }

            button:hover,a.button:hover,
            input[type="submit"]:hover,
            input[type="button"]:hover {
                background-color:#1b1b1b!important;
                color:#cccccc!important;
                border-color:#505050!important;
            }

            input[type="text"],input[type="email"],
            input[type="password"],input[type="search"],
            input[type="number"],input[type="url"],
            textarea,select {
                background:#080808!important;
                color:#b0b0b0!important;
                border-color:#383838!important;
                box-shadow:none!important;
            }

            input::placeholder,textarea::placeholder {
                color:#777777!important;
            }

            input:focus,textarea:focus,select:focus {
                border-color:#777777!important;
            }

            /* Formulaire natif de publication sur le mur du club. */
            html:root body form.club-say.js-club-say {
                background:#0b0b0b!important;
                color:#999999!important;
                border-color:#383838!important;
                box-shadow:none!important;
            }

            html:root body form.club-say.js-club-say > input.club-field[type="text"] {
                background:#080808!important;
                color:#b0b0b0!important;
                border-color:#383838!important;
                box-shadow:none!important;
            }

            html:root body form.club-say.js-club-say > input.club-field::placeholder {
                color:#777777!important;
            }

            html:root body form.club-say.js-club-say > input.club-field:focus {
                border-color:#777777!important;
            }

            html:root body form.club-say.js-club-say > input.button[type="submit"] {
                background:#080808!important;
                color:#999999!important;
                border-color:#383838!important;
                box-shadow:none!important;
                text-shadow:none!important;
            }

            html:root body form.club-say.js-club-say > input.button[type="submit"]:hover:not(:disabled) {
                background:#1b1b1b!important;
                color:#cccccc!important;
                border-color:#505050!important;
            }

            html:root body form.club-say.js-club-say > .club-say-error {
                background:transparent!important;
                color:#d69a9a!important;
            }

            /* Topics et réponses natifs des clubs — mode sombre. */
            html:root body #content article.club-topic-head,
            html:root body #content .club-msg-bubble {
                background-color:#0b0b0b!important;
                background-image:none!important;
                color:#aaaaaa!important;
                border-color:#383838!important;
                box-shadow:none!important;
            }

            html:root body #content article.club-topic-head > .club-topic-text,
            html:root body #content article.club-topic-head .club-body,
            html:root body #content .club-msg-bubble .club-reply-foot {
                background:transparent!important;
                color:#aaaaaa!important;
                border-color:#383838!important;
                box-shadow:none!important;
                text-shadow:none!important;
            }

            html:root body #content article.club-topic-head .club-topic-text > h1 {
                background-color:#101010!important;
                background-image:none!important;
                color:#b5b5b5!important;
                border-color:#383838!important;
                text-shadow:none!important;
            }

            html:root body #content article.club-topic-head .club-meta,
            html:root body #content article.club-topic-head .club-own {
                background:transparent!important;
                color:#909090!important;
                text-shadow:none!important;
            }

            html:root body #content article.club-topic-head .club-meta a,
            html:root body #content article.club-topic-head .club-own a,
            html:root body #content article.club-topic-head .club-body a {
                color:#b0b0b0!important;
                text-shadow:none!important;
            }

            html:root body #content article.club-topic-head .club-meta a:hover,
            html:root body #content article.club-topic-head .club-own a:hover,
            html:root body #content article.club-topic-head .club-body a:hover {
                color:#dedede!important;
            }

            html:root body #content article.club-topic-head .club-tag {
                background-color:#181818!important;
                background-image:none!important;
                color:#b5b5b5!important;
                border-color:#444444!important;
                box-shadow:none!important;
                text-shadow:none!important;
            }

            html:root body #content article.club-topic-head .club-like-form {
                background:transparent!important;
                box-shadow:none!important;
            }

            html:root body #content article.club-topic-head button.club-like,
            html:root body #content .club-msg-bubble .club-reply-foot > input.button[type="submit"] {
                background:#080808!important;
                color:#aaaaaa!important;
                border-color:#383838!important;
                box-shadow:none!important;
                text-shadow:none!important;
            }

            html:root body #content article.club-topic-head button.club-like.is-liked {
                color:#d69a9a!important;
                border-color:#705454!important;
            }

            html:root body #content article.club-topic-head button.club-like:hover:not(:disabled),
            html:root body #content .club-msg-bubble .club-reply-foot > input.button[type="submit"]:hover:not(:disabled) {
                background:#1b1b1b!important;
                color:#cccccc!important;
                border-color:#505050!important;
            }

            html:root body #content .club-msg-bubble > textarea.club-field {
                background:#080808!important;
                color:#b0b0b0!important;
                border-color:#383838!important;
                box-shadow:none!important;
                text-shadow:none!important;
            }

            html:root body #content .club-msg-bubble > textarea.club-field::placeholder {
                color:#777777!important;
            }

            html:root body #content .club-msg-bubble > textarea.club-field:focus {
                border-color:#777777!important;
            }

            input[type="checkbox"],input[type="radio"] {
                accent-color:#707070!important;
            }

            table {
                color:#999999;
                border-color:#303030;
            }

            th {
                background-color:#111111!important;
                color:#aaaaaa!important;
                border-color:#333333!important;
            }

            td {
                border-color:#303030;
            }

            hr {
                border-color:#333333!important;
            }

            #jeuContenu.activity,
            #jeuContenu.activity .activity-feed {
                background-color:#030303!important;
                background-image:none!important;
                color:#999999!important;
                border-color:#303030!important;
                box-shadow:none!important;
            }

            #jeuContenu.activity > h2,
            #jeuContenu.activity .activity-title {
                background-color:#101010!important;
                background-image:none!important;
                color:#aaaaaa!important;
                border-color:#383838!important;
                text-shadow:none!important;
                box-shadow:none!important;
            }

            #jeuContenu.activity .activity-lede {
                background:transparent!important;
                color:#888888!important;
                border-color:#303030!important;
            }

            #jeuContenu.activity .activity-section {
                background-color:#0b0b0b!important;
                background-image:none!important;
                color:#999999!important;
                border-color:#383838!important;
                box-shadow:none!important;
            }

            #jeuContenu.activity .activity-list,
            #jeuContenu.activity .activity-list > li {
                background-color:#080808!important;
                background-image:none!important;
                color:#999999!important;
                border-color:#303030!important;
                box-shadow:none!important;
            }

            #jeuContenu.activity .activity-list > li > a {
                background:transparent!important;
                color:#aaaaaa!important;
                text-shadow:none!important;
                border-color:#303030!important;
            }

            #jeuContenu.activity .activity-list > li:hover {
                background-color:#141414!important;
            }

            #jeuContenu.activity .activity-list > li > a:hover {
                color:#cccccc!important;
            }

            #jeuContenu.activity .activity-list > li.is-unread {
                background-color:#191919!important;
                background-image:none!important;
                color:#b5b5b5!important;
                border-color:#454545!important;
                box-shadow:inset 2px 0 0 #707070!important;
            }

            #jeuContenu.activity .activity-list > li.is-unread > a {
                color:#b5b5b5!important;
            }

            #jeuContenu.activity .activity-list > li.is-unread:hover {
                background-color:#222222!important;
            }

            #jeuContenu.activity .activity-unread {
                background-color:#202020!important;
                background-image:none!important;
                color:#aaaaaa!important;
                border-color:#454545!important;
                text-shadow:none!important;
                box-shadow:none!important;
            }

            #jeuContenu.activity .activity-when {
                background:transparent!important;
                color:#777777!important;
                text-shadow:none!important;
            }

            #jeuContenu.activity a.activity-read-all {
                background-color:#080808!important;
                background-image:none!important;
                color:#aaaaaa!important;
                border:1px solid #383838!important;
                border-radius:4px!important;
                padding:3px 7px!important;
                text-shadow:none!important;
                box-shadow:none!important;
            }

            #jeuContenu.activity a.activity-read-all:hover {
                background-color:#181818!important;
                color:#cccccc!important;
                border-color:#555555!important;
            }

            #jeuContenu.activity .activity-list .money,
            #jeuContenu.activity .activity-list .ruby {
                color:#aaaaaa!important;
                text-shadow:none!important;
            }

            #sfplus-html-background,#sfplus-html-overlay {
                color-scheme:light!important;
                background:transparent!important;
                pointer-events:none!important;
            }

            html,body,textarea {
                scrollbar-color:#383838 #080808;
            }

            ::selection {
                background:#414141;
                color:#eeeeee;
            }
        `;
    }

    // =====================================================
    // APPARENCE À AFFICHER
    // =====================================================

    function getDisplayConfiguration() {
        const space = getViewedSpace();

        if (isPersonalSpace()) {
            return {
                ...getSpaceBackground(),
                darkMode: isDarkSpace(),
                enabled: settings.enabled,
                allowJS: true,
                source: 'local'
            };
        }

        if (
            settings.communityMode !== 'off' &&
            space &&
            publicCreation?.key === space.key
        ) {
            return {
                ...publicCreation.configuration,
                enabled: true,
                allowJS: settings.communityMode === 'full',
                source: 'public'
            };
        }

        return {
            ...normalizeBackground(),
            enabled: false,
            allowJS: false,
            source: 'original'
        };
    }

    // =====================================================
    // APPLICATION DES CALQUES
    // =====================================================

    function applyInterfaceColors() {
        if (interfaceStyleElement) {
            interfaceStyleElement.remove();
            interfaceStyleElement = null;
        }

        const display = getDisplayConfiguration();
        const colors = isInterfacePage() && display.enabled ? normalizeInterfacePalette(display.interfaceColors) : {};
        const {hub, hubText, sfplusBar, sfplusBarText, buttons, buttonText, mainPanel, profileBlocks, profileHeadings, profileText, profileFriendNames, statusBubble, statusBubbleText} = colors;

        // Le bandeau SF+ appartient au Shadow DOM, pas au hub natif.
        const barColors = {
            '--bar': sfplusBar,
            '--bar-text': sfplusBarText,
            '--bar-hover': sfplusBar
                ? 'color-mix(in srgb, ' + sfplusBar + ' 84%, ' + (sfplusBarText || '#ffffff') + ')'
                : ''
        };
        Object.entries(barColors).forEach(([property, value]) => {
            if (value) host.style.setProperty(property, value);
            else host.style.removeProperty(property);
        });
        // Sur un espace public, les couleurs sont celles de cet espace.
        if (!isInterfacePage() || !display.enabled || !Object.keys(colors).length) return;

        const rules = [];
        const hubSurfaces = [
            '#game_header', '#game_header .game', '#game_header #navigation',
            '#game_header #navigation-extra', '#game_header .menu-ressources',
            '#game_header .nav-button', '#player_menu', '#player_menu .game',
            '#player_menu .menu-links', '#game_header .jq-dropdown-menu',
            '#player_menu .jq-dropdown-menu'
        ];
        const hubLinks = [
            '#game_header .nav-button > a', '#player_menu .menu-links > a',
            '#game_header .jq-dropdown-menu a', '#player_menu .jq-dropdown-menu a'
        ];
        const hubIcons = [
            '#game_header .nav-button > a > i.fa', '#player_menu .menu-links > a > i.fa'
        ];
        const nativeButtons = [
            'button', 'input[type="button"]', 'input[type="submit"]',
            'input[type="reset"]', 'a.button', '.ui-button',
            '.button-profile-decoration-edit', '.button-profile-extra',
            '.button-profile-bubble', '.button-profile-outfit-edit',
            '.pbook-archives-toggle', 'a.activity-read-all'
        ].map(selector => '#container ' + selector +
            ':not(.presentation-content, .presentation-content *, #presentation, #presentation *, #commentaires *)');

        // Encadrés et titres natifs du profil : le contenu de la présentation,
        // les avatars, les images des articles et les indicateurs restent intacts.
        const profileBook = '#content .profile-book';
        const profileOutfit = '#content .profile-column-1 .profilRessources.articleCadre';
        const profileFriends = '#content .profile-column-1 #amies2';
        const profileClubs = '#content .profile-column-2 .profile-clubs-list';
        const profileWishlist = '#content .profile-column-2 .profile-wishlist';
        const profileComments = '#content .profile-column-2 #commentaires';
        const profileSectionSurfaces = [
            profileBook, profileBook + ' .profile-book-shelf',
            profileOutfit, profileOutfit + ' a.article',
            profileOutfit + ' .carre.photo', profileOutfit + ' .article_info',
            profileOutfit + ' .data',
            profileFriends, profileFriends + ' .amiesListe',
            profileFriends + ' .data', profileFriends + ' .amie > a.infos',
            profileClubs,
            profileWishlist, profileWishlist + ' .article',
            profileWishlist + ' .article .photo',
            profileWishlist + ' .article .price', profileWishlist + ' .wishlist-more',
            profileComments, profileComments + ' .bubble',
            profileComments + ' .bubble .bloc', profileComments + ' .bubble .text'
        ];
        const profileSectionHeadings = [
            profileBook + ' > h2',
            '#content .profile-column-2 > h2:has(+ .presentation-content)',
            '#content .profile-column-2 > h2:has(+ .profile-clubs-list)',
            '#content .profile-column-2 > h2:has(+ #buying-dialog)',
            '#content .profile-column-2 > h2:has(+ .profile-wishlist)',
            '#content .profile-column-2 > h2:has(+ #commentaires)'
        ];
        // Ces deux titres natifs ne possèdent pas de bandeau de fond.
        const transparentProfileHeadings = [
            profileOutfit + ' > h4', profileFriends + ' > h4'
        ];
        const profileSectionText = [
            ...transparentProfileHeadings,
            profileBook, profileBook + ' .pbook-discover-notice',
            profileOutfit, profileOutfit + ' .article_info',
            profileOutfit + ' .data', profileOutfit + ' .data > a',
            profileFriends, profileFriends + ' .amie > a.infos',
            profileFriends + ' .data', profileFriends + ' .data > a',
            profileClubs, profileClubs + ' > a', profileClubs + ' > .separator',
            profileWishlist, profileWishlist + ' .article .creator',
            profileWishlist + ' .wishlist-more',
            profileComments, profileComments + ' .bubble .text',
            ...profileSectionHeadings,
            ...profileSectionHeadings.map(selector => selector + ' > .title-menu'),
            ...profileSectionHeadings.map(selector => selector + ' > .title-menu > a'),
            ...profileSectionHeadings.map(selector => selector + ' > .title-menu > .link')
        ];

        const scoped = selectors => selectors.map(selector => 'html:root body ' + selector).join(',\n');
        const add = (selectors, declarations) => {
            if (declarations) rules.push(scoped(selectors) + '{' + declarations + '}');
        };
        const background = color => color
            ? 'background-color:' + color + '!important;background-image:none!important;'
            : '';
        const foreground = color => color
            ? 'color:' + color + '!important;text-shadow:none!important;'
            : '';

        add(hubSurfaces, background(hub));
        add(hubLinks, background(hub) + foreground(hubText));
        add(hubIcons, foreground(hubText));
        if (hub) {
            add(hubLinks.map(selector => selector + ':hover'),
                'background-color:color-mix(in srgb,' + hub + ' 84%, ' + (hubText || '#777777') + ')!important;');
            add(['#player_menu .menu-links > a.active'],
                'background-color:color-mix(in srgb,' + hub + ' 75%, ' + (hubText || '#777777') + ')!important;' +
                'box-shadow:inset 0 -3px 0 ' + (hubText || '#777777') + '!important;');
        }
        // Sur les pages associées au profil, seuls le hub et le bandeau SF+
        // héritent des couleurs : ne pas recolorer le contenu de la messagerie,
        // de l'accueil, des votes, de l'activité ou de la liste des amies.
        if (isLinkedProfilePage()) {
            if (rules.length) interfaceStyleElement = GM_addStyle(rules.join('\n'));
            return;
        }
        add(['#contentContainer', '#content'], background(mainPanel));
        add(profileSectionSurfaces, background(profileBlocks));
        add(profileSectionHeadings, background(profileHeadings));
        add(transparentProfileHeadings, 'background-color:transparent!important;background-image:none!important;');
        add(profileSectionText, foreground(profileText));
        // Seuls les pseudos sous les avatars des amies sont concernés.
        add([profileFriends + ' .amie > a.infos > .nom'], foreground(profileFriendNames));
        // Ne pas confondre la bulle de statut et les commentaires.
        add(['.bubble_special:not(.presentation-content *, #presentation *, #commentaires *) > .texte'], background(statusBubble));
        add(['.bubble_special:not(.presentation-content *, #presentation *, #commentaires *) > .texte'], foreground(statusBubbleText));
        // Encadrés natifs du club, sans recolorer le contenu de la présentation.
        if (isClubPage()) {
            const club = '#content .club-page > .club-layout';
            const surfaces = [club + ' > .club-side > .club-about',
                club + ' > .club-side > .club-members',
                club + ' > .club-main > .club-feed > li'];
            const headings = [club + ' > .club-side > h2',
                club + ' > .club-main > h2',
                club + ' > .club-main > .club-presentation > h2'];
            add(surfaces, background(profileBlocks));
            add(headings, background(profileHeadings));
            add([...surfaces, ...headings,
                club + ' > .club-side .club-facts dt',
                club + ' > .club-side .club-facts dd',
                club + ' > .club-side .club-facts a',
                club + ' > .club-main .club-feed-text',
                club + ' > .club-main .club-feed-text > .club-topic-title',
                club + ' > .club-main .club-feed-text > .club-meta',
                club + ' > .club-main .club-feed-text > .club-last'], foreground(profileText));
        }
        // Le réglage des boutons reste prioritaire sur les encadrés.
        add(nativeButtons, background(buttons) + foreground(buttonText));
        if (buttons) {
            add(nativeButtons.map(selector => selector + ':hover:not(:disabled)'),
                'background-color:color-mix(in srgb,' + buttons + ' 84%, ' + (buttonText || '#777777') + ')!important;');
        }
        if (rules.length) {
            interfaceStyleElement = GM_addStyle(rules.join('\n'));
        }
    }

    // Lecteur contrôlé par SF+ : aucune iframe ni script supplémentaire dans les décors publiés.
    const MUSIC_PREFS_KEY = 'SFPLUS_MUSIC_PREFERENCES';
    const MUSIC_PANEL_ID = 'sfplus-music-panel';
    const MUSIC_DOCK_ID = 'sfplus-music-dock';
    let musicRuntime = null;

    function musicPreferences() {
        const raw = GM_getValue(MUSIC_PREFS_KEY, {}) || {};
        return {
            enabled: raw.enabled !== false,
            volume: Number.isFinite(raw.volume) ? Math.max(0, Math.min(100, Math.round(raw.volume))) : 35
        };
    }

    function saveMusicPreferences(changes) {
        GM_setValue(MUSIC_PREFS_KEY, {...musicPreferences(), ...changes});
    }

    function removeMusic() {
        if (!musicRuntime) return;
        const current = musicRuntime;
        musicRuntime = null;
        current.observer.disconnect();
        current.roomObserver?.disconnect();
        window.removeEventListener('resize', current.layout);
        window.removeEventListener('scroll', current.layout, true);
        current.dock.remove();
        current.panel.dispatchEvent(new Event('sfplus-music-dispose'));
        current.panel.remove();
        current.style.remove();
    }

    // Cette fonction est exécutée dans le contexte normal de la page, uniquement
    // pour utiliser l'API officielle YT.Player. Aucun texte de personnalisation
    // ni secret communautaire ne lui est transmis.
    function youtubePlayerBridge(panelId, frameId, signature, music) {
        const panel = document.getElementById(panelId);
        const frame = document.getElementById(frameId);
        const headset = document.querySelector('#sfplus-music-dock .sfplus-music-headset');
        if (!panel || !frame || !headset) return;
        let player = null, disposed = false, timer = null, attempts = 0, ready = false;
        const status = text => { if (!disposed) panel.dataset.playerStatus = text; };
        // Un seul point de reprise par onglet, jamais transmis au serveur.
        const resumeKey = 'SFPLUS_MUSIC_RESUME_V1';
        const resumeMaxAge = 2 * 60 * 60 * 1000;
        let hasPlayed = false;
        let ended = false;
        let manualStart = false;
        function readResume() {
            try {
                const record = JSON.parse(sessionStorage.getItem(resumeKey) || 'null');
                if (!record || record.signature !== signature ||
                    !Number.isFinite(record.savedAt) || Date.now() - record.savedAt > resumeMaxAge ||
                    record.savedAt > Date.now() ||
                    !Number.isFinite(record.seconds) || record.seconds < 0 ||
                    !Number.isSafeInteger(record.index) || record.index < 0 ||
                    typeof record.playing !== 'boolean') return null;
                return record;
            } catch { return null; }
        }
        function forgetResume() {
            try {
                if (readResume()) sessionStorage.removeItem(resumeKey);
            } catch {}
        }
        function saveResume() {
            if (!ready || disposed || !hasPlayed || ended) return;
            try {
                const state = player.getPlayerState();
                if (state !== 1 && state !== 2) return;
                const seconds = player.getCurrentTime();
                const index = music.type === 'playlist' ? player.getPlaylistIndex() : 0;
                if (!Number.isFinite(seconds) || seconds < 0 ||
                    !Number.isSafeInteger(index) || index < 0) return;
                sessionStorage.setItem(resumeKey, JSON.stringify({
                    signature, seconds, index, playing: state === 1, savedAt: Date.now()
                }));
            } catch {}
        }
        function saveWhenHidden() {
            if (document.visibilityState === 'hidden') saveResume();
        }
        function restorePlayback(canAutoplay) {
            const previous = readResume();
            if (!previous) {
                if (panel.dataset.autoplay === '1' && canAutoplay) player.playVideo();
                return;
            }
            // Les méthodes officielles restaurent l'index ET le temps, sans
            // détourner les commandes natives ni les permissions d'autoplay.
            const play = previous.playing && canAutoplay;
            try {
                if (music.type === 'playlist') {
                    const options = {listType:'playlist', list:music.id,
                        index:previous.index, startSeconds:previous.seconds};
                    if (play) player.loadPlaylist(options);
                    else player.cuePlaylist(options);
                } else {
                    const options = {videoId:music.id, startSeconds:previous.seconds};
                    if (play) player.loadVideoById(options);
                    else player.cueVideoById(options);
                }
                player.setLoop(music.loop);
            } catch {
                // Si l'API ne permet pas la reprise, le lecteur natif reste utilisable.
                status('Reprise indisponible. Utilise les commandes YouTube.');
            }
        }
        function dispose() {
            if (disposed) return;
            saveResume();
            disposed = true;
            window.removeEventListener('pagehide', saveResume);
            document.removeEventListener('visibilitychange', saveWhenHidden);
            clearInterval(timer);
            panel.removeEventListener('sfplus-music-volume', changeVolume);
            headset.removeEventListener('click', toggleFromHeadset);
            panel.removeEventListener('sfplus-music-dispose', dispose);
            if (player && typeof player.destroy === 'function') {
                try { player.destroy(); } catch {}
            }
        }
        function changeVolume() {
            if (!ready || disposed) return;
            const volume = Number(panel.dataset.requestVolume);
            if (Number.isFinite(volume)) {
                player.setVolume(Math.max(0, Math.min(100, Math.round(volume))));
                if (volume > 0) player.unMute();
                panel.dataset.actualVolume = String(volume);
            }
        }
        function toggleFromHeadset() {
            if (!ready || disposed) return;
            try {
                // Le clic natif est écouté dans le contexte de la page,
                // sans événement synthétique ni commande différée.
                const state = player.getPlayerState();
                if (state === 1 || state === 3) {
                    manualStart = false;
                    status('Mise en pause…');
                    player.pauseVideo();
                } else {
                    manualStart = true;
                    status('Démarrage de la musique…');
                    player.playVideo();
                }
            } catch {
                status('Utilise les commandes du lecteur YouTube.');
            }
        }
        function start() {
            if (disposed || !panel.isConnected) { dispose(); return; }
            if (!window.YT || typeof window.YT.Player !== 'function') {
                if (++attempts >= 80) {
                    clearInterval(timer);
                    status('Commandes YouTube natives disponibles.');
                }
                return;
            }
            clearInterval(timer);
            try {
                player = new window.YT.Player(frameId, {
                    events: {
                        onReady(event) {
                            if (disposed) return;
                            player = event.target;
                            ready = true;
                            panel.dataset.apiReady = '1';
                            panel.dataset.playerState = String(player.getPlayerState());
                            changeVolume();
                            status('Clique sur le casque pour écouter.');
                            const rect = frame.getBoundingClientRect();
                            const canAutoplay = document.visibilityState === 'visible' &&
                                rect.top >= 0 && rect.left >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth;
                            restorePlayback(canAutoplay);
                            timer = setInterval(() => {
                                if (disposed || !panel.isConnected) { dispose(); return; }
                                try {
                                    const v = player.isMuted() ? 0 : player.getVolume();
                                    if (Number.isFinite(v)) panel.dataset.actualVolume = String(Math.round(v));
                                } catch {}
                                saveResume();
                            }, 1000);
                        },
                        onStateChange(event) {
                            if (disposed) return;
                            panel.dataset.playerState = String(event.data);
                            panel.dataset.playing = event.data === 1 ? '1' : '0';
                            if (event.data === 1) {
                                hasPlayed = true;
                                ended = false;
                                manualStart = false;
                                status('Lecture en cours.');
                                saveResume();
                            } else if (event.data === 2) {
                                status('En pause.');
                                saveResume();
                            } else if (event.data === 0) {
                                status('Lecture terminée.');
                                // Une playlist peut passer par l'état terminé entre deux titres.
                                // Ne supprimer la reprise qu'à la vraie fin, hors boucle.
                                if (!music.loop) {
                                    try {
                                        const list = music.type === 'playlist' ? player.getPlaylist() : null;
                                        if (music.type === 'video' || (Array.isArray(list) && list.length > 0 &&
                                            player.getPlaylistIndex() === list.length - 1)) {
                                            ended = true;
                                            forgetResume();
                                        }
                                    } catch {}
                                }
                            }
                        },
                        onAutoplayBlocked() {
                            if (disposed) return;
                            status(manualStart
                                ? 'Lecture bloquée : utilise le bouton Lecture de YouTube.'
                                : 'Lecture automatique bloquée : clique sur le casque.');
                        },
                        onError() { panel.dataset.playing = '0'; status('Vidéo indisponible ou intégration refusée par YouTube.'); }
                    }
                });
            } catch { status('Commandes YouTube natives disponibles.'); }
        }
        panel.addEventListener('sfplus-music-volume', changeVolume);
        headset.addEventListener('click', toggleFromHeadset);
        panel.addEventListener('sfplus-music-dispose', dispose);
        window.addEventListener('pagehide', saveResume);
        document.addEventListener('visibilitychange', saveWhenHidden);
        if (!window.YT || typeof window.YT.Player !== 'function') {
            if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
                const api = document.createElement('script');
                api.src = 'https://www.youtube.com/iframe_api';
                (document.head || document.documentElement).appendChild(api);
            }
            timer = setInterval(start, 250);
        } else start();
    }

    function applyMusic(config) {
        const space = getViewedSpace();
        const music = normalizeMusic(config.music);
        const prefs = musicPreferences();
        // getViewedSpace reconnaît déjà les topics et les pages personnelles liées.
        if (!space || !config.enabled || !music || !prefs.enabled) {
            removeMusic();
            return;
        }
        const signature = JSON.stringify([space.key, music]);
        if (musicRuntime?.signature === signature && musicRuntime.panel.isConnected) return;
        removeMusic();

        const panel = document.createElement('section');
        panel.id = MUSIC_PANEL_ID;
        panel.setAttribute('aria-label', 'Ambiance musicale YouTube');
        panel.dataset.autoplay = music.autoplay ? '1' : '0';
        panel.dataset.playerState = '-1';
        panel.dataset.requestVolume = String(prefs.volume);
        const frame = document.createElement('iframe');
        frame.id = 'sfplus-music-youtube-player';
        frame.width = '240'; frame.height = '200';
        frame.title = 'Lecteur YouTube de cet espace';
        frame.allow = 'autoplay; encrypted-media; fullscreen';
        frame.allowFullscreen = true;
        frame.referrerPolicy = 'strict-origin-when-cross-origin';
        const params = new URLSearchParams({enablejsapi:'1', origin:location.origin,
            autoplay:'0', loop:music.loop ? '1' : '0', controls:'1', playsinline:'1'});
        if (music.type === 'playlist') params.set('list', music.id);
        else if (music.loop) params.set('playlist', music.id);
        frame.src = 'https://www.youtube.com/embed/' + (music.type === 'playlist' ? 'videoseries' : music.id) + '?' + params;

        const header = document.createElement('div'); header.className = 'sfplus-music-header';
        const headset = document.createElement('button'); headset.type = 'button';
        headset.className = 'sfplus-music-headset'; headset.title = 'Ambiance musicale — cliquer pour écouter';
        headset.setAttribute('aria-label', headset.title); headset.setAttribute('aria-expanded', 'false');
        const icon = document.createElement('img');
        icon.src = 'https://ik.imagekit.io/eowinesf/K.Icone%20casque.png?updatedAt=1795424659652';
        icon.alt = ''; icon.width = 56; icon.height = 56;
        headset.append(icon);
        const label = document.createElement('span'); label.textContent = 'Ambiance musicale';
        const disable = document.createElement('button'); disable.type = 'button';
        disable.className = 'sfplus-music-disable'; disable.textContent = '×';
        disable.title = 'Désactiver les musiques SF+ sur ce navigateur';
        disable.setAttribute('aria-label', disable.title);
        const volumeButton = document.createElement('button'); volumeButton.type = 'button';
        volumeButton.className = 'sfplus-music-volume-button'; volumeButton.textContent = 'Volume';
        volumeButton.title = 'Régler le volume sans interrompre la musique';
        volumeButton.setAttribute('aria-controls', 'sfplus-music-volume-controls');
        volumeButton.setAttribute('aria-expanded', 'false');
        header.append(label, volumeButton, disable);
        const dock = document.createElement('div'); dock.id = MUSIC_DOCK_ID;
        const controls = document.createElement('div'); controls.className = 'sfplus-music-controls'; controls.hidden = true;
        controls.id = 'sfplus-music-volume-controls';
        headset.setAttribute('aria-controls', controls.id);
        const volumeLabel = document.createElement('label'); volumeLabel.textContent = 'Volume personnel ';
        const volume = document.createElement('input'); volume.type = 'range'; volume.min = '0'; volume.max = '100'; volume.value = String(prefs.volume); volume.disabled = true;
        const percent = document.createElement('span'); percent.textContent = prefs.volume + ' %';
        const closeVolume = document.createElement('button'); closeVolume.type = 'button';
        closeVolume.className = 'sfplus-music-close-volume'; closeVolume.textContent = '×';
        closeVolume.title = 'Fermer le volume personnel';
        closeVolume.setAttribute('aria-label', closeVolume.title);
        volumeLabel.append(volume, percent); controls.append(closeVolume, volumeLabel);
        const status = document.createElement('div'); status.className = 'sfplus-music-status';
        status.textContent = 'YouTube · utilise les commandes du lecteur.';
        status.setAttribute('role','status');
        dock.append(headset, controls);
        panel.append(header, frame, status);
        const style = GM_addStyle(`
            #${MUSIC_PANEL_ID} { box-sizing:border-box!important;width:260px!important;padding:9px!important;border:1px solid #b5b5b5!important;border-radius:7px!important;background:#f4f4f4!important;color:#333!important;font:12px Arial,sans-serif!important;box-shadow:0 3px 12px #0002!important;pointer-events:auto!important;z-index:2147483647!important; }
            #${MUSIC_PANEL_ID} iframe { display:block!important;width:240px!important;height:200px!important;border:0!important;margin:0!important; }
            #${MUSIC_PANEL_ID} .sfplus-music-header { display:flex!important;align-items:center!important;gap:8px!important;margin-bottom:6px!important; }
            #${MUSIC_PANEL_ID} .sfplus-music-header > span { flex:1!important;font-weight:bold!important; }
            #${MUSIC_PANEL_ID} button { background:transparent!important;color:#333!important;border:0!important;cursor:pointer!important;padding:0!important;box-shadow:none!important; }
            #${MUSIC_PANEL_ID} .sfplus-music-disable { font-size:22px!important; }
            #${MUSIC_PANEL_ID} .sfplus-music-volume-button { font:11px Arial,sans-serif!important;text-decoration:underline!important; }
            #${MUSIC_DOCK_ID} { box-sizing:border-box!important;width:72px!important;height:72px!important;position:fixed;z-index:2147483647!important;overflow:visible!important;pointer-events:none!important;font:12px Arial,sans-serif!important;color:#333!important; }
            #${MUSIC_DOCK_ID}[hidden], #${MUSIC_DOCK_ID} .sfplus-music-controls[hidden] { display:none!important; }
            #${MUSIC_DOCK_ID}[data-fallback="1"] { position:relative!important;left:auto!important;top:auto!important;flex:0 0 72px!important; }
            #${MUSIC_DOCK_ID} .sfplus-music-headset { box-sizing:border-box!important;position:relative!important;display:grid!important;place-items:center!important;width:72px!important;height:72px!important;min-width:72px!important;min-height:72px!important;max-width:none!important;max-height:none!important;margin:0!important;padding:7px!important;border:0!important;border-radius:0!important;background:transparent!important;color:#333!important;line-height:1!important;box-shadow:none!important;text-shadow:none!important;cursor:pointer!important;pointer-events:auto!important;overflow:visible!important;appearance:none!important; }
            #${MUSIC_DOCK_ID} .sfplus-music-headset:hover { background:transparent!important;box-shadow:none!important;border:0!important; }
            #${MUSIC_DOCK_ID} .sfplus-music-headset:focus-visible { outline:2px solid #777!important;outline-offset:3px!important; }
            #${MUSIC_DOCK_ID} .sfplus-music-headset img { display:block!important;position:relative!important;width:56px!important;height:56px!important;max-width:none!important;max-height:none!important;object-fit:contain!important;object-position:center!important;margin:0!important;padding:0!important;border:0!important; }
            #${MUSIC_DOCK_ID}[data-playing="1"] .sfplus-music-headset::before, #${MUSIC_DOCK_ID}[data-playing="1"] .sfplus-music-headset::after { content:'';position:absolute;inset:5px;border:2px solid transparent;border-left-color:#fff;border-right-color:#fff;border-radius:50%;pointer-events:none;filter:drop-shadow(0 0 1px #333);animation:sfplus-music-wave 1.8s ease-out infinite; }
            #${MUSIC_DOCK_ID}[data-playing="1"] .sfplus-music-headset::after { animation-delay:.9s; }
            @keyframes sfplus-music-wave { from{transform:scale(.85);opacity:.85} to{transform:scale(1.4);opacity:0} }
            @media (prefers-reduced-motion:reduce) { #${MUSIC_DOCK_ID} .sfplus-music-headset::before,#${MUSIC_DOCK_ID} .sfplus-music-headset::after { animation:none!important; } }
            #${MUSIC_DOCK_ID} .sfplus-music-controls:not([hidden]) { box-sizing:border-box!important;display:block!important;position:absolute!important;top:calc(100% + 10px)!important;right:0!important;width:210px!important;max-width:calc(100vw - 24px)!important;padding:12px!important;background:#f4f4f4!important;color:#333!important;border:1px solid #b5b5b5!important;border-radius:7px!important;box-shadow:0 3px 12px #0003!important;pointer-events:auto!important; }
            #${MUSIC_DOCK_ID} .sfplus-music-close-volume { box-sizing:border-box!important;position:absolute!important;top:3px!important;right:4px!important;display:grid!important;place-items:center!important;width:24px!important;height:24px!important;min-width:24px!important;min-height:24px!important;margin:0!important;padding:0!important;border:0!important;border-radius:4px!important;background:transparent!important;color:#555!important;font:20px/1 Arial,sans-serif!important;box-shadow:none!important;text-shadow:none!important;cursor:pointer!important;pointer-events:auto!important; }
            #${MUSIC_DOCK_ID} .sfplus-music-close-volume:hover { background:#dedede!important;color:#222!important; }
            #${MUSIC_DOCK_ID} .sfplus-music-close-volume:focus-visible { outline:2px solid #777!important;outline-offset:1px!important; }
            #${MUSIC_DOCK_ID} .sfplus-music-controls label { display:block!important;color:#333!important;font:12px Arial,sans-serif!important; }
            #${MUSIC_DOCK_ID} .sfplus-music-controls input { display:block!important;width:100%!important;margin:8px 0 4px!important; }
            #${MUSIC_DOCK_ID} .sfplus-music-controls span { color:#333!important; }
            #${MUSIC_PANEL_ID} .sfplus-music-status { margin-top:5px!important;font-size:10px!important;overflow-wrap:anywhere!important; }
        `);
        // Ancrage au bouton Quêtes du hub natif. La chambre reste un repli
        // pour les variantes de page ne présentant pas ce bouton.
        function findQuests() {
            return document.querySelector('#player_menu #quests-tab') ||
                document.querySelector('#player_menu a[href="/quests/quests.html"]');
        }
        function findRoom() {
            if (isClubPage(space)) return document.querySelector('#content .club-page > .club-cover');
            return document.querySelector('#content > .blocAvatar.blocAvatarPaysage .large_room') ||
                document.querySelector('#content > .blocAvatar.blocAvatarPaysage') ||
                document.querySelector('#content > .blocAvatar');
        }
        function layout() {
            const central = document.querySelector('#contentContainer') || document.querySelector('#content');
            const rect = central?.getBoundingClientRect();
            const margin = rect ? window.innerWidth - rect.right : 0;
            // En l'absence de marge suffisante, le lecteur est dans le flux et ne masque pas le jeu.
            if (margin >= 276 && window.innerHeight >= 330) {
                Object.assign(panel.style,{position:'fixed',right:'8px',bottom:'12px',margin:'0'});
            } else {
                Object.assign(panel.style,{position:'relative',right:'auto',bottom:'auto',margin:'12px auto'});
            }
            const quests = findQuests();
            const q = quests?.getBoundingClientRect();
            if (q && q.width > 0 && q.height > 0) {
                if (dock.parentNode !== document.documentElement) document.documentElement.appendChild(dock);
                dock.dataset.fallback = '0';
                // À droite de Quêtes si la marge le permet ; sinon juste en dessous,
                // sans masquer le lien natif ni réduire le casque.
                const side = q.right + 6 + 72 <= window.innerWidth - 4;
                const x = side ? q.right + 6 : Math.max(4, Math.min(q.right - 72, window.innerWidth - 76));
                const menu = document.querySelector('#player_menu')?.getBoundingClientRect();
                const y = side ? Math.max(4, q.top + (q.height - 72) / 2) : Math.max(q.bottom, menu?.bottom || q.bottom) + 6;
                dock.hidden = q.bottom <= 0 || q.top >= window.innerHeight || q.right <= 0 || q.left >= window.innerWidth || y + 72 > window.innerHeight;
                if (!dock.hidden) {
                    dock.style.left = x + 'px';
                    dock.style.top = y + 'px';
                } else {
                    controls.hidden = true;
                    headset.setAttribute('aria-expanded', 'false');
                    volumeButton.setAttribute('aria-expanded', 'false');
                }
                return;
            }
            const room = findRoom();
            const bounds = room?.getBoundingClientRect();
            if (bounds && bounds.width >= 96 && bounds.height >= 96) {
                // Le bouton suit le coin de la chambre au défilement sans modifier sa structure.
                if (dock.parentNode !== document.documentElement) document.documentElement.appendChild(dock);
                dock.dataset.fallback = '0';
                const right = Math.min(bounds.right, window.innerWidth);
                const left = Math.max(bounds.left, 0);
                const top = bounds.top + 12;
                const x = right - 12 - 72;
                dock.hidden = right - left < 96 || top < 0 || top + 72 > window.innerHeight || x < left;
                if (!dock.hidden) {
                    dock.style.left = x + 'px';
                    dock.style.top = top + 'px';
                } else {
                    controls.hidden = true;
                    headset.setAttribute('aria-expanded', 'false');
                    volumeButton.setAttribute('aria-expanded', 'false');
                }
            } else {
                // Repli si une variante du profil n'affiche pas de chambre mesurable.
                dock.dataset.fallback = '1';
                dock.hidden = false;
                if (dock.parentNode !== header) header.prepend(dock);
            }
        }
        document.body.appendChild(panel);
        layout();
        window.addEventListener('resize', layout);
        window.addEventListener('scroll', layout, {capture:true, passive:true});
        const roomObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null;
        const initialRoom = findRoom();
        const initialQuests = findQuests();
        const initialMenu = document.querySelector('#player_menu');
        if (initialRoom) roomObserver?.observe(initialRoom);
        if (initialQuests) roomObserver?.observe(initialQuests);
        if (initialMenu) roomObserver?.observe(initialMenu);
        const initialCentral = document.querySelector('#contentContainer') || document.querySelector('#content');
        if (initialCentral && initialCentral !== initialRoom) roomObserver?.observe(initialCentral);
        function showVolume(open) {
            controls.hidden = !open;
            headset.setAttribute('aria-expanded', String(open));
            volumeButton.setAttribute('aria-expanded', String(open));
        }
        headset.addEventListener('click', () => {
            // La lecture/pause est pilotée par le même clic natif dans youtubePlayerBridge.
            if (panel.dataset.apiReady !== '1') {
                frame.scrollIntoView({block:'nearest', inline:'nearest'});
                frame.focus();
                status.textContent = 'Lecteur en cours de chargement : réessaie le casque ou utilise les commandes YouTube.';
                return;
            }
            showVolume(true);
        });
        volumeButton.addEventListener('click', () => showVolume(controls.hidden));
        closeVolume.addEventListener('click', event => {
            event.stopPropagation();
            showVolume(false);
            if (!dock.hidden) headset.focus({preventScroll:true});
        });
        disable.addEventListener('click', () => {
            saveMusicPreferences({enabled:false});
            get('sfplus-music-allow').checked = false;
            removeMusic();
        });
        volume.addEventListener('input', () => {
            const value = Number(volume.value);
            saveMusicPreferences({volume:value});
            percent.textContent = value + ' %';
            panel.dataset.requestVolume = String(value);
            panel.dispatchEvent(new Event('sfplus-music-volume'));
        });
        const observer = new MutationObserver(() => {
            dock.dataset.playing = panel.dataset.playing === '1' ? '1' : '0';
            volume.disabled = panel.dataset.apiReady !== '1';
            headset.title = panel.dataset.playerState === '1' || panel.dataset.playerState === '3'
                ? 'Ambiance musicale — cliquer pour mettre en pause'
                : 'Ambiance musicale — cliquer pour écouter';
            headset.setAttribute('aria-label', headset.title);
            if (panel.dataset.playerStatus) status.textContent = panel.dataset.playerStatus;
            if (panel.dataset.actualVolume !== undefined) {
                const value = Number(panel.dataset.actualVolume);
                if (Number.isFinite(value) && value >= 0 && value <= 100) {
                    if (document.activeElement !== volume) volume.value = String(value);
                    percent.textContent = value + ' %';
                    if (musicPreferences().volume !== value) saveMusicPreferences({volume:value});
                }
            }
        });
        observer.observe(panel,{attributes:true,attributeFilter:['data-api-ready','data-player-status','data-actual-volume','data-playing','data-player-state']});
        musicRuntime = {signature,panel,dock,style,observer,roomObserver,layout};
        const bridge = document.createElement('script');
        bridge.textContent = '(' + youtubePlayerBridge.toString() + ')(' + JSON.stringify(panel.id) + ',' + JSON.stringify(frame.id) + ',' + JSON.stringify(signature) + ',' + JSON.stringify(music) + ');';
        (document.head || document.documentElement).appendChild(bridge);
        bridge.remove();
    }

    function applyAppearance() {
        if (styleElement) {
            styleElement.remove();
            styleElement = null;
        }

        removeHTMLBackground();

        const config = getDisplayConfiguration();
        const dark = config.darkMode;

        host.classList.toggle('sfplus-dark', dark);

        const rules = [];

        if (dark) {
            rules.push(getDarkRules());
        }

        if (!config.enabled) {
            if (rules.length) {
                styleElement = GM_addStyle(rules.join('\n'));
            }

            applyInterfaceColors();
            applyMusic(config);
            return;
        }

        const image = config.image;
        const color = config.color;

        const useHTML =
            config.useHTML &&
            config.html.trim() !== '';

        const useOverlay =
            config.useOverlay &&
            config.overlayHTML.trim() !== '';

        if (image || color) {
            rules.push(`
                html:root {
                    background-color:${color || (
                        dark ? '#030303' : 'transparent'
                    )}!important;

                    background-image:${image
                        ? `url(${JSON.stringify(image)})`
                        : 'none'}!important;

                    background-position:center center!important;
                    background-repeat:no-repeat!important;
                    background-size:cover!important;
                    background-attachment:fixed!important;
                }

                html body.main-body {
                    background:transparent!important;
                    background-image:none!important;
                }
            `);
        }

        if (useHTML && (image || color || dark)) {
            rules.push(`
                html body {
                    background:transparent!important;
                }
            `);
        }

        if (rules.length) {
            styleElement = GM_addStyle(rules.join('\n'));
        }

        if (useHTML) {
            applyHTMLBackground(
                config.html,
                false,
                config.allowJS
            );
        }

        if (useOverlay) {
            applyHTMLBackground(
                config.overlayHTML,
                true,
                config.allowJS
            );
        }

        applyInterfaceColors();
        applyMusic(config);
    }

    // =====================================================
    // INTERFACE SF+
    // =====================================================

    const host = document.createElement('div');

    host.id = 'sfplus-interface';

    host.style.cssText = `
        position:fixed!important;
        top:${SF_BAR_HEIGHT}px!important;
        left:0!important;
        right:0!important;
        width:100%!important;
        height:${SFPLUS_BAR_HEIGHT}px!important;
        z-index:2147483647!important;
        margin:0!important;
        padding:0!important;
        border:none!important;
    `;

    const shadow = host.attachShadow({ mode:'open' });
    const pipetteIcon = '<svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m14 5 5 5M12 7l5 5M16 3l1-1a2.8 2.8 0 0 1 4 4l-1 1-3 3-7 7-5 2-2 2 2-2 2-5 7-7z"/></svg>';

    shadow.innerHTML = `
        <style>

            :host {
                --panel:#faf9f6;
                --surface:#eee9e0;
                --button:#eee8df;
                --button-hover:#e1d6c7;
                --border:#c9baa7;
                --text:#49443e;
                --muted:#93887b;
                --accent:#b69b79;
                --input:#ffffff;
                --bar:#c5a378;
                --bar-hover:#e8cda7;
                --bar-text:#fff5e5;
                --publish:#b69b79;
                --publish-hover:#a98d69;
                --publish-text:#ffffff;

                font-family:Arial,sans-serif;
                font-size:12px;
                color:var(--text);
            }

            :host(.sfplus-dark) {
                --panel:#090909;
                --surface:#101010;
                --button:#050505;
                --button-hover:#181818;
                --border:#383838;
                --text:#a0a0a0;
                --muted:#777777;
                --accent:#555555;
                --input:#050505;
                --bar:#202020;
                --bar-hover:#303030;
                --bar-text:#aaaaaa;
                --publish:#262626;
                --publish-hover:#353535;
                --publish-text:#cccccc;

                color-scheme:dark;
            }

            * {
                box-sizing:border-box;
            }

            [hidden] {
                display:none!important;
            }

            button,input,textarea,select {
                font-family:inherit;
            }

            button {
                cursor:pointer;
            }

            button:disabled {
                opacity:.35;
                cursor:not-allowed;
            }

            #sfplus-bar {
                position:relative;
                display:flex;
                align-items:center;
                justify-content:center;
                width:100%;
                height:${SFPLUS_BAR_HEIGHT}px;
                margin:0;
                padding:0;
                border:none;
                background:var(--bar);
                color:var(--bar-text);
                font-size:8px;
                font-weight:normal;
                line-height:10px;
                letter-spacing:.5px;
                white-space:nowrap;
                overflow:hidden;
                transition:background .2s ease;
            }

            .sfplus-bar-credit {
                position:absolute;
                left:8px;
                top:0;
                height:${SFPLUS_BAR_HEIGHT}px;
                line-height:${SFPLUS_BAR_HEIGHT}px;
                font-size:8px;
                letter-spacing:.3px;
                pointer-events:none;
            }

            .sfplus-bar-title {
                position:absolute;
                left:50%;
                top:0;
                transform:translateX(-50%);
                height:${SFPLUS_BAR_HEIGHT}px;
                line-height:${SFPLUS_BAR_HEIGHT}px;
                pointer-events:none;
            }

            #sfplus-bar:hover,
            #sfplus-bar:focus-visible {
                background:var(--bar-hover);
            }

            #sfplus-bar:focus-visible {
                outline:2px solid var(--accent);
                outline-offset:1px;
            }

            #sfplus-panel {
                position:absolute;
                top:${SFPLUS_BAR_HEIGHT}px;
                right:15px;
                width:320px;
                max-width:calc(100vw - 30px);
                max-height:calc(100vh - 60px);
                overflow:auto;
                padding:18px;
                background:var(--panel);
                border:1px solid var(--border);
                border-top:none;
                border-radius:0 0 8px 8px;
                box-shadow:0 5px 20px rgba(0,0,0,.2);
                color:var(--text);
                font-size:12px;
                line-height:1.5;
                transition:width .18s ease;
            }

            #sfplus-panel.sfplus-html-open {
                width:620px;
            }

            .sfplus-header {
                display:flex;
                justify-content:space-between;
                align-items:center;
                margin-bottom:14px;
                padding-bottom:10px;
                border-bottom:1px solid var(--border);
            }

            .sfplus-title {
                font-size:15px;
                font-weight:bold;
            }

            .sfplus-close {
                background:transparent;
                border:none;
                color:var(--muted);
                font-size:20px;
                padding:0 4px;
            }

            .sfplus-space {
                padding:10px;
                margin-bottom:12px;
                background:var(--surface);
                border:1px solid var(--border);
                border-radius:5px;
            }

            .sfplus-space-title {
                font-weight:bold;
                margin-bottom:4px;
            }

            #sfplus-space-description,
            #sfplus-access-description {
                color:var(--muted);
                font-size:11px;
            }

            #sfplus-access-description {
                margin-top:5px;
                color:var(--text);
            }

            #sfplus-retry-access {
                background:transparent;
                color:var(--muted);
                border:none;
                text-decoration:underline;
                padding:4px 0 0;
                font-size:10px;
            }

            .sfplus-options,
            .sfplus-layer-options,
            .sfplus-community-buttons {
                display:grid;
                grid-template-columns:repeat(2,1fr);
                gap:7px;
                margin-bottom:12px;
            }

            .sfplus-option,
            .sfplus-layer-button,
            .sfplus-button {
                padding:8px 5px;
                background:var(--button);
                color:var(--text);
                border:1px solid var(--border);
                border-radius:5px;
                font-size:12px;
            }

            .sfplus-option {
                min-height:46px;
            }

            .sfplus-option:hover:not(:disabled),
            .sfplus-layer-button:hover:not(:disabled),
            .sfplus-button:hover:not(:disabled) {
                background:var(--button-hover);
            }

            .sfplus-option.active,
            .sfplus-layer-button.active {
                border-color:var(--accent);
                box-shadow:inset 0 0 0 1px var(--accent);
            }

            #sfplus-option-reset {
                grid-column:1/-1;
                min-height:30px;
            }

            #sfplus-option-interface,
            #sfplus-option-music {
                grid-column:1/-1;
            }

            #sfplus-option-music {
                min-height:46px;
                padding:10px 12px;
                line-height:1.35;
            }

            .sfplus-palette-library {
                display:grid;
                gap:7px;
                padding:10px;
                margin:12px 0;
                border:1px solid var(--border);
                border-radius:5px;
            }

            .sfplus-palette-library label { margin:0; }
            .sfplus-palette-actions { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; }
            .sfplus-palette-library .sfplus-button { margin:0; }
            .sfplus-palette-status { color:var(--muted); font-size:11px; overflow-wrap:anywhere; }
            .sfplus-palette-status:empty { display:none; }

            .sfplus-interface-color-row {
                display:grid;
                grid-template-columns:28px minmax(0,1fr) 30px 58px;
                align-items:center;
                gap:5px;
                margin:10px 0;
            }

            .sfplus-interface-color-row label {
                grid-column:1/-1;
                margin:0;
                font-weight:normal;
            }

            .sfplus-interface-color-row button {
                margin:0;
                padding:4px 3px;
                min-height:28px;
                font-size:10px;
            }

            .sfplus-interface-color-row .sfplus-hex[type="text"] {
                min-width:0;
                min-height:28px;
                padding:3px 4px;
                font-family:Consolas,Monaco,monospace;
                font-size:11px;
            }

            .sfplus-pipette {
                display:inline-flex;
                align-items:center;
                justify-content:center;
                min-width:28px;
                min-height:28px;
                border:1px solid var(--border);
                border-radius:4px;
                color:var(--text);
                background:var(--button);
                padding:4px;
            }

            .sfplus-pipette:hover {
                background:var(--button-hover);
            }

            #sfplus-pick-overlay {
                position:fixed;
                inset:0;
                z-index:2147483647;
                cursor:crosshair;
                outline:none;
                background:transparent;
            }

            #sfplus-pick-overlay > span {
                position:fixed;
                bottom:18px;
                left:50%;
                transform:translateX(-50%);
                width:max-content;
                max-width:calc(100vw - 30px);
                padding:10px 14px;
                background:var(--panel);
                color:var(--text);
                border:1px solid var(--border);
                border-radius:6px;
                box-shadow:0 3px 14px #0004;
                font-size:12px;
                text-align:center;
                pointer-events:none;
            }

            .sfplus-editor {
                margin-bottom:12px;
                padding:12px;
                background:var(--surface);
                border:1px solid var(--border);
                border-radius:5px;
            }

            label {
                display:block;
                margin-bottom:6px;
                font-weight:bold;
            }

            input[type="url"],
            input[type="text"],
            select {
                display:block;
                width:100%;
                min-height:32px;
                padding:6px 9px;
                background:var(--input);
                color:var(--text);
                border:1px solid var(--border);
                border-radius:4px;
                font-size:12px;
            }

            input:focus,
            textarea:focus,
            select:focus {
                outline:1px solid var(--accent);
            }

            .sfplus-colors {
                display:flex;
                align-items:center;
                gap:7px;
                flex-wrap:wrap;
                margin-bottom:10px;
            }

            .sfplus-swatch {
                width:26px;
                height:26px;
                padding:0;
                border:1px solid var(--border);
                border-radius:4px;
            }

            .sfplus-swatch:hover {
                outline:2px solid var(--accent);
                outline-offset:2px;
            }

            input[type="color"] {
                width:28px;
                height:28px;
                padding:0;
                border:none;
                background:transparent;
                cursor:pointer;
            }

            #sfplus-html {
                display:block;
                width:100%;
                height:340px;
                min-height:160px;
                max-height:60vh;
                resize:vertical;
                margin:0;
                padding:12px;
                background:var(--input);
                color:var(--text);
                border:1px solid var(--border);
                border-radius:4px;
                font-family:Consolas,Monaco,monospace;
                font-size:12px;
                line-height:1.6;
                white-space:pre;
                overflow:auto;
                tab-size:4;
            }

            #sfplus-layer-description {
                margin-bottom:10px;
                color:var(--muted);
                font-size:11px;
            }

            .sfplus-button {
                display:block;
                width:100%;
                margin-top:10px;
                padding:8px;
            }

            .sfplus-note {
                margin-top:7px;
                color:var(--muted);
                font-size:10px;
            }

            #sfplus-message,
            #sfplus-community-message {
                margin-top:8px;
                font-size:11px;
                color:var(--text);
                overflow-wrap:anywhere;
            }

            #sfplus-message:empty,
            #sfplus-community-message:empty {
                display:none;
            }

            .sfplus-community {
                margin-top:14px;
                padding-top:12px;
                border-top:1px solid var(--border);
            }

            #sfplus-publish {
                width:100%;
                min-height:36px;
                margin:0 0 9px;
                background:var(--publish);
                color:var(--publish-text);
                border:1px solid var(--accent);
                font-weight:bold;
            }

            #sfplus-publish:hover:not(:disabled) {
                background:var(--publish-hover);
            }

            #sfplus-community-details {
                margin-top:5px;
            }

            #sfplus-community-summary {
                padding:5px 0;
                color:var(--muted);
                font-size:11px;
                cursor:pointer;
                user-select:none;
            }

            #sfplus-community-summary:hover {
                color:var(--text);
            }

            #sfplus-community-details[open] >
            #sfplus-community-summary {
                margin-bottom:8px;
            }

            .sfplus-community-content {
                padding:10px;
                background:var(--surface);
                border:1px solid var(--border);
                border-radius:5px;
            }

            #sfplus-community-status,
            #sfplus-account-status {
                padding:9px;
                margin-bottom:8px;
                background:var(--panel);
                border:1px solid var(--border);
                border-radius:4px;
                font-size:11px;
            }

            #sfplus-challenge-box {
                margin:10px 0;
                padding:10px;
                border:1px solid var(--border);
                border-radius:4px;
                background:var(--panel);
            }

            #sfplus-challenge {
                font-family:Consolas,monospace;
                font-size:11px;
                margin:8px 0;
            }

            #sfplus-copy-code {
                background:var(--publish);
                color:var(--publish-text);
                border-color:var(--accent);
            }

            #sfplus-copy-code:hover:not(:disabled) {
                background:var(--publish-hover);
            }

            #sfplus-copy-plain {
                display:block;
                width:100%;
                background:transparent;
                border:none;
                color:var(--muted);
                text-decoration:underline;
                font-size:10px;
                margin-top:6px;
                padding:3px;
            }

            .sfplus-community-buttons {
                margin:7px 0;
            }

            .sfplus-community-buttons .sfplus-button {
                margin-top:0;
            }

            .sfplus-secondary {
                display:flex;
                justify-content:space-between;
                gap:8px;
                margin:10px 0 12px;
            }

            .sfplus-secondary button {
                padding:2px 0;
                background:transparent;
                border:none;
                color:var(--muted);
                font-size:10px;
            }

            .sfplus-secondary button:hover {
                color:var(--text);
                text-decoration:underline;
            }

            .sfplus-footer {
                padding-top:8px;
                border-top:1px solid var(--border);
                font-size:10px;
                color:var(--muted);
                text-align:center;
            }

        </style>

        <button id="sfplus-bar"
            type="button"
            aria-controls="sfplus-panel"
            aria-expanded="false">

            <span class="sfplus-bar-credit">
                mod par Eowine
            </span>

            <span class="sfplus-bar-title">
                SF+ : Personnalisation
            </span>
        </button>

        <section id="sfplus-panel" hidden>

            <div class="sfplus-header">
                <span class="sfplus-title">
                    SF+ — Personnalisation
                </span>

                <button type="button"
                    class="sfplus-close"
                    id="sfplus-close"
                    aria-label="Fermer">×</button>
            </div>

            <div class="sfplus-space">

                <div class="sfplus-space-title">
                    Espace actuel
                </div>

                <div id="sfplus-space-description"></div>
                <div id="sfplus-access-description"></div>

                <button id="sfplus-retry-access"
                    type="button" hidden>
                    Vérifier à nouveau mes droits
                </button>

            </div>

            <div class="sfplus-options">

                <button class="sfplus-option"
                    id="sfplus-option-image">
                    Charger une image
                </button>

                <button class="sfplus-option"
                    id="sfplus-option-color">
                    Changer la couleur
                </button>

                <button class="sfplus-option"
                    id="sfplus-option-html">
                    HTML / CSS / JS
                </button>

                <button class="sfplus-option"
                    id="sfplus-option-dark"
                    aria-pressed="false">
                    Mode Sombre
                </button>

                <button class="sfplus-option"
                    id="sfplus-option-interface"
                    aria-controls="sfplus-editor-interface"
                    aria-expanded="false">
                    Couleurs de l'interface
                </button>

                <button class="sfplus-option" id="sfplus-option-music">Ambiance musicale</button>
                <button class="sfplus-option"
                    id="sfplus-option-reset">
                    Fond original
                </button>

            </div>

            <div class="sfplus-editor"
                id="sfplus-editor-image" hidden>

                <label for="sfplus-image">
                    Image de fond de cet espace
                </label>

                <input type="url"
                    id="sfplus-image"
                    placeholder="https://..."
                    autocomplete="off">

                <div class="sfplus-note">
                    Adresse HTTPS d'une image hébergée.
                </div>

                <button class="sfplus-button"
                    id="sfplus-save-image">
                    Appliquer l'image
                </button>

            </div>

            <div class="sfplus-editor"
                id="sfplus-editor-color" hidden>

                <label for="sfplus-color">
                    Couleur de fond de cet espace
                </label>

                <div class="sfplus-colors">

                    ${[
                        ['#030303','Noir'],
                        ['#454545','Anthracite'],
                        ['#dedbd3','Lin'],
                        ['#d1ddcb','Sauge'],
                        ['#cbd8e5','Bleu'],
                        ['#e6d1b6','Sable'],
                        ['#ffffff','Blanc']
                    ].map(([color,name]) => `
                        <button class="sfplus-swatch"
                            data-color="${color}"
                            title="${name}"
                            aria-label="${name}"
                            style="background:${color}">
                        </button>
                    `).join('')}

                    <input type="color"
                        id="sfplus-picker"
                        title="Couleur personnalisée">
                    <button type="button" class="sfplus-pipette"
                        id="sfplus-pipette-background" title="Prélever une couleur"
                        aria-label="Pipette du fond">${pipetteIcon}</button>
                </div>

                <input type="text"
                    id="sfplus-color"
                    placeholder="#RRGGBB"
                    maxlength="7"
                    autocomplete="off">

                <button class="sfplus-button"
                    id="sfplus-save-color">
                    Appliquer la couleur
                </button>

            </div>

            <div class="sfplus-editor"
                id="sfplus-editor-html" hidden>

                <label>Position du décor</label>

                <div class="sfplus-layer-options">

                    <button class="sfplus-layer-button active"
                        id="sfplus-layer-background"
                        aria-pressed="true">
                        Arrière-plan
                    </button>

                    <button class="sfplus-layer-button"
                        id="sfplus-layer-overlay"
                        aria-pressed="false">
                        Premier plan
                    </button>

                </div>

                <div id="sfplus-layer-description"></div>

                <label for="sfplus-html">
                    Code HTML / CSS / JS
                </label>

                <textarea id="sfplus-html"
                    spellcheck="false"
                    autocomplete="off"
                    autocorrect="off"
                    autocapitalize="off"
                    wrap="off"></textarea>

                <div class="sfplus-note">
                    Les deux calques sont indépendants.
                    JavaScript intégré autorisé.
                    Scripts externes interdits.
                    Utilise uniquement du code de confiance.
                </div>

                <button class="sfplus-button"
                    id="sfplus-save-html">
                    Appliquer le code
                </button>

            </div>

            <div class="sfplus-editor" id="sfplus-editor-interface" hidden>
                <strong>Couleurs de l'interface</strong>
                <div class="sfplus-note">
                    Réglages propres à cet espace (profil ou club, topics inclus), visibles par les visiteurs SF+ après publication. Les autres pages conservent leurs couleurs originales (hors Mode Sombre).
                    Clique sur une couleur pour la modifier. Original rétablit la couleur du jeu ou du Mode Sombre.
                    La pipette prélève une couleur. Sur Firefox : clic sur un fond uni, Maj + clic pour le texte ; tu peux aussi coller un code hexadécimal.
                </div>
                <div class="sfplus-palette-library">
                    <strong>Mes palettes de couleurs</strong>
                    <div class="sfplus-note">Enregistre uniquement les couleurs de l’interface. Les fonds, les codes HTML et le Mode Sombre ne sont pas inclus.</div>
                    <label for="sfplus-palette-name">Nom de la palette</label>
                    <input type="text" id="sfplus-palette-name" maxlength="60" placeholder="Ex. Noël — sauge et crème" autocomplete="off">
                    <button type="button" class="sfplus-button" id="sfplus-palette-save">Enregistrer les couleurs actuelles</button>
                    <label for="sfplus-palette-select">Palettes enregistrées</label>
                    <select id="sfplus-palette-select"><option value="">Choisir une palette</option></select>
                    <div class="sfplus-palette-actions">
                        <button type="button" class="sfplus-button" id="sfplus-palette-apply" disabled>Appliquer</button>
                        <button type="button" class="sfplus-button" id="sfplus-palette-delete" disabled>Supprimer</button>
                    </div>
                    <button type="button" class="sfplus-button" id="sfplus-palette-undo" disabled>Récupérer les couleurs précédentes</button>
                    <div class="sfplus-palette-status" id="sfplus-palette-status" role="status"></div>
                </div>
                ${Object.entries(INTERFACE_COLOR_FIELDS).map(([key, field]) => `
                    <div class="sfplus-interface-color-row">
                        <label for="sfplus-interface-${key}">${field.label}</label>
                        <input type="color" id="sfplus-interface-${key}" value="${field.fallback}">
                        <input type="text" class="sfplus-hex" id="sfplus-interface-hex-${key}"
                            value="${field.fallback}" maxlength="7" autocomplete="off" spellcheck="false"
                            aria-label="Code hexadécimal : ${field.label}">
                        <button type="button" class="sfplus-pipette" id="sfplus-interface-pick-${key}"
                            title="Prélever une couleur" aria-label="Pipette : ${field.label}">${pipetteIcon}</button>
                        <button type="button" class="sfplus-button" id="sfplus-interface-reset-${key}">Original</button>
                    </div>
                `).join('')}
                <button type="button" class="sfplus-button" id="sfplus-interface-reset-all">
                    Restaurer toutes les couleurs
                </button>
            </div>

            <div class="sfplus-editor" id="sfplus-editor-music" hidden>
                <strong>Ambiance musicale de cet espace</strong>
                <label for="sfplus-music-link">Vidéo ou playlist YouTube (une seule)</label>
                <input type="url" id="sfplus-music-link" maxlength="500" placeholder="https://www.youtube.com/..." autocomplete="off">
                <label><input type="checkbox" id="sfplus-music-autoplay"> Lecture automatique si autorisée</label>
                <label><input type="checkbox" id="sfplus-music-loop" checked> Lecture en boucle</label>
                <button type="button" class="sfplus-button" id="sfplus-music-save">Enregistrer la musique</button>
                <button type="button" class="sfplus-button" id="sfplus-music-remove">Retirer la musique</button>
                <div class="sfplus-note">Publie ensuite cet espace. Le lecteur YouTube reste visible et les visiteurs peuvent refuser la musique.</div>
            </div>
            <label style="display:block;margin-top:8px"><input type="checkbox" id="sfplus-music-allow"> Autoriser les ambiances musicales YouTube (préférence locale)</label>
            <div class="sfplus-note">Le lecteur se connecte à YouTube si cette option est activée.</div>
            <div id="sfplus-message" role="status"></div>

            <section class="sfplus-community">

                <div id="sfplus-publication-buttons" hidden>

                    <button class="sfplus-button"
                        id="sfplus-publish">
                        Publier cet espace
                    </button>

                </div>

                <details id="sfplus-community-details">

                    <summary id="sfplus-community-summary">
                        Communauté SF+
                    </summary>

                    <div class="sfplus-community-content">

                        <div id="sfplus-account-status"></div>

                        <button class="sfplus-button"
                            id="sfplus-request-verification">
                            Vérifier mon compte
                        </button>

                        <div id="sfplus-challenge-box" hidden>

                            <strong>Vérification de ton compte</strong>

                            <div style="margin-top:7px">
                                Copie le code ci-dessous,
                                colle-le dans ta présentation
                                SailorFuku et enregistre-la.
                            </div>

                            <input type="text"
                                id="sfplus-challenge"
                                readonly>

                            <button class="sfplus-button"
                                id="sfplus-copy-code">
                                Copier mon code en blanc
                            </button>

                            <button id="sfplus-copy-plain">
                                Copier en texte simple
                            </button>

                            <div class="sfplus-note">
                                Aucun besoin de connaître le HTML.
                                Colle le code dans ton éditeur
                                habituel de présentation.

                                Le code est mis en forme en blanc
                                pour rester discret sur un fond clair.
                                Il est valable 15 minutes.
                            </div>

                            <button class="sfplus-button"
                                id="sfplus-confirm-verification">
                                J'ai enregistré mon code
                            </button>

                        </div>

                        <div style="
                            margin-top:12px;
                            padding-top:10px;
                            border-top:1px solid var(--border);
                        ">

                            <label for="sfplus-community-mode">
                                Affichage des créations
                            </label>

                            <select id="sfplus-community-mode">

                                <option value="full">
                                    Personnalisation complète
                                </option>

                                <option value="simple">
                                    Sans JavaScript communautaire
                                </option>

                                <option value="off">
                                    Désactiver la communauté
                                </option>

                            </select>

                            <div class="sfplus-note">
                                Le mode complet exécute les
                                animations JavaScript publiées
                                par les autres Sailors dans
                                des cadres isolés.
                            </div>

                        </div>

                        <div id="sfplus-community-status"
                            style="margin-top:10px"></div>

                        <button class="sfplus-button"
                            id="sfplus-unpublish" hidden>
                            Retirer ma publication
                        </button>

                        <div class="sfplus-community-buttons">

                            <button class="sfplus-button"
                                id="sfplus-test-server">
                                Tester le serveur
                            </button>

                            <button class="sfplus-button"
                                id="sfplus-refresh-public">
                                Actualiser le décor
                            </button>

                        </div>

                        <div class="sfplus-secondary">

                            <button id="sfplus-check-session"
                                hidden>
                                Vérifier ma session
                            </button>

                            <button id="sfplus-disconnect"
                                hidden>
                                Déconnecter SF+
                            </button>

                        </div>

                    </div>

                </details>

                <div id="sfplus-community-message"
                    role="status"></div>

            </section>

            <div class="sfplus-secondary">

                <button id="sfplus-toggle-backgrounds">
                    Suspendre les fonds
                </button>

                <button id="sfplus-reset-all">
                    Tout restaurer
                </button>

            </div>

            <div class="sfplus-footer">
                SF+ Communautaire — V.0.5.32
            </div>

        </section>
        <div id="sfplus-pick-overlay" tabindex="-1" hidden
            aria-label="Prélever une couleur sur la page">
            <span>Choisis un fond uni · Maj + clic pour le texte · Échap pour annuler</span>
        </div>
    `;

    document.documentElement.appendChild(host);

    const get = id => shadow.getElementById(id);

    const bar = get('sfplus-bar');
    const panel = get('sfplus-panel');

    const imageInput = get('sfplus-image');
    const colorInput = get('sfplus-color');
    const colorPicker = get('sfplus-picker');
    const htmlInput = get('sfplus-html');

    const imageOption = get('sfplus-option-image');
    const colorOption = get('sfplus-option-color');
    const htmlOption = get('sfplus-option-html');
    const darkOption = get('sfplus-option-dark');
    const resetOption = get('sfplus-option-reset');
    const interfaceOption = get('sfplus-option-interface');
    const interfaceEditor = get('sfplus-editor-interface');
    const musicOption = get('sfplus-option-music');
    const musicEditor = get('sfplus-editor-music');

    const imageEditor = get('sfplus-editor-image');
    const colorEditor = get('sfplus-editor-color');
    const htmlEditor = get('sfplus-editor-html');

    const backgroundLayerButton =
        get('sfplus-layer-background');

    const overlayLayerButton =
        get('sfplus-layer-overlay');

    const layerDescription =
        get('sfplus-layer-description');

    const message = get('sfplus-message');
    const pickOverlay = get('sfplus-pick-overlay');
    let activeColorPick = null;

    // Repli Firefox : sélection de couleurs CSS, sans capture ni permission supplémentaire.
    function cssColorToHex(color) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext('2d');
        if (!ctx || !color) return null;
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const rgba = ctx.getImageData(0, 0, 1, 1).data;
        if (rgba[3] !== 255) return null;
        return '#' + Array.from(rgba.slice(0, 3), n => n.toString(16).padStart(2, '0')).join('');
    }

    function getCssColorAt(x, y, textColor) {
        let element;
        pickOverlay.style.pointerEvents = 'none';
        try {
            element = document.elementFromPoint(x, y);
            if (element === host && typeof shadow.elementFromPoint === 'function') {
                element = shadow.elementFromPoint(x, y) || element;
            }
        } finally {
            pickOverlay.style.removeProperty('pointer-events');
        }
        if (!element) return null;
        if (textColor) return cssColorToHex(getComputedStyle(element).color);
        while (element instanceof Element) {
            const style = getComputedStyle(element);
            // Ne pas substituer un fond CSS aux pixels d'une image ou d'un dégradé.
            if (['IMG', 'IFRAME', 'CANVAS', 'VIDEO', 'SVG'].includes(element.tagName.toUpperCase()) ||
                style.backgroundImage !== 'none') return null;
            const color = cssColorToHex(style.backgroundColor);
            if (color) return color;
            if (style.backgroundColor !== 'transparent' &&
                style.backgroundColor !== 'rgba(0, 0, 0, 0)') return null;
            element = element.parentElement || element.getRootNode().host || null;
        }
        return null;
    }

    function stopColorPick(restoreFocus = false) {
        const pick = activeColorPick;
        activeColorPick = null;
        pickOverlay.hidden = true;
        if (pick && pick.controller) pick.controller.abort();
        if (restoreFocus && pick && pick.trigger.isConnected && !panel.hidden) pick.trigger.focus();
    }

    async function pickColor(trigger, onColor) {
        stopColorPick();
        message.textContent = '';
        const pick = {trigger, onColor, controller:null};
        activeColorPick = pick;
        if (typeof window.EyeDropper === 'function') {
            try {
                pick.controller = new AbortController();
                const result = await new window.EyeDropper().open({signal:pick.controller.signal});
                if (activeColorPick !== pick) return;
                stopColorPick(true);
                if (validateColor(result.sRGBHex)) onColor(result.sRGBHex);
                return;
            } catch (error) {
                if (activeColorPick !== pick) return;
                if (error && error.name === 'AbortError') {
                    stopColorPick(true);
                    return;
                }
                pick.controller = null;
            }
        }
        pickOverlay.hidden = false;
        pickOverlay.focus({preventScroll:true});
    }

    pickOverlay.addEventListener('pointerdown', event => event.stopPropagation());
    pickOverlay.addEventListener('pointerup', event => event.stopPropagation());
    pickOverlay.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        const pick = activeColorPick;
        if (!pick) return;
        let color = null;
        try {
            color = getCssColorAt(event.clientX, event.clientY, event.shiftKey);
        } catch (error) {
            // Certains réglages de confidentialité limitent la lecture du canvas.
        } finally {
            stopColorPick(true);
        }
        if (color) pick.onColor(color);
        else message.textContent = 'Ce pixel ne correspond pas à un fond CSS uni. Pour une image ou un dégradé, utilise la pipette intégrée de Firefox puis colle le code hexadécimal.';
    });
    pickOverlay.addEventListener('contextmenu', event => {
        event.preventDefault();
        event.stopPropagation();
        stopColorPick(true);
    });
    pickOverlay.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            stopColorPick(true);
        }
    });

    const spaceDescription =
        get('sfplus-space-description');

    const accessDescription =
        get('sfplus-access-description');

    const retryAccess =
        get('sfplus-retry-access');

    const toggleBackgroundsButton =
        get('sfplus-toggle-backgrounds');

    const communityMessage =
        get('sfplus-community-message');

    const communityMode =
        get('sfplus-community-mode');

    const challengeInput =
        get('sfplus-challenge');

    const communityDetails =
        get('sfplus-community-details');

    const communitySummary =
        get('sfplus-community-summary');

    // =====================================================
    // ACTUALISATION DE L'INTERFACE
    // =====================================================

    function refreshSpace() {
        const space = getCurrentSpace();
        const viewed = getViewedSpace();
        const authorized = canCustomizeSpace(space);

        [
            imageOption,
            colorOption,
            htmlOption,
            darkOption,
            resetOption,
            get('sfplus-save-image'),
            get('sfplus-save-color'),
            get('sfplus-save-html')
        ].forEach(button => {
            button.disabled = !authorized;
        });

        interfaceOption.disabled = !canEditInterfaceSettings();
        musicOption.disabled = !canEditProfileSettings();
        if (!canEditInterfaceSettings()) {
            interfaceEditor.hidden = true;
            interfaceOption.classList.remove('active');
            interfaceOption.setAttribute('aria-expanded', 'false');
        }
        if (!canEditProfileSettings()) {
            musicEditor.hidden = true;
            musicOption.classList.remove('active');
        }
        retryAccess.hidden = true;
        accessDescription.textContent = '';

        if (!viewed) {
            spaceDescription.textContent =
                'Apparence originale de SailorFuku.';

            accessDescription.textContent =
                'Cet espace ne peut pas être personnalisé.';

            return;
        }

        if (viewed.home) {
            spaceDescription.textContent =
                'Mon accueil — lié à mon profil';

        } else if (viewed.activity) {
            spaceDescription.textContent =
                'Mon activité — liée à mon profil';

        } else if (viewed.votes) {
            spaceDescription.textContent =
                'Mes votes — liés à mon profil';

        } else if (viewed.messaging) {
            spaceDescription.textContent =
                'Ma messagerie — liée à mon profil';

        } else if (viewed.friends) {
            spaceDescription.textContent =
                'Mes amies — liées à mon profil';

        } else if (viewed.type === 'sailor') {
            spaceDescription.textContent =
                space
                    ? 'Mon profil — accueil, activité, votes, messagerie et amies inclus'
                    : 'Profil communautaire n°' + viewed.id;

        } else {
            spaceDescription.textContent =
                'Club n°' + viewed.id;
        }

        if (!space) {
            accessDescription.textContent =
                'Consultation uniquement.';

        } else if (space.type === 'sailor') {
            accessDescription.textContent =
                'Profil personnel reconnu.';

        } else {
            switch (clubAccess.status) {

                case 'pending':
                    accessDescription.textContent =
                        'Vérification de la présidence…';
                    break;

                case 'allowed':
                    accessDescription.textContent =
                        'Présidence reconnue par SailorFuku.';
                    break;

                case 'denied':
                    accessDescription.textContent =
                        'Personnalisation réservée à la présidence.';
                    retryAccess.hidden = false;
                    break;

                case 'error':
                    accessDescription.textContent =
                        'Vérification impossible. Accès verrouillé.';
                    retryAccess.hidden = false;
                    break;

                default:
                    accessDescription.textContent =
                        'Droits non vérifiés.';
                    retryAccess.hidden = false;
            }
        }

        const config = getDisplayConfiguration();

        if (config.darkMode) {
            spaceDescription.textContent +=
                ' — Mode Sombre';
        }

        if (config.enabled && config.useHTML) {
            spaceDescription.textContent +=
                ' — Décor actif';
        }

        if (config.enabled && config.useOverlay) {
            spaceDescription.textContent +=
                ' — Animation active';
        }
    }

    function refreshDarkOption() {
        const dark = isDarkSpace();

        darkOption.classList.toggle('active', dark);

        darkOption.setAttribute(
            'aria-pressed',
            String(dark)
        );

        darkOption.title = dark
            ? 'Désactiver le Mode Sombre'
            : 'Activer le Mode Sombre';
    }

    // =====================================================
    // MENU COMMUNAUTAIRE RÉTRACTABLE
    // =====================================================

    function refreshCommunity() {
        const id = getConnectedSailorId();
        const session = getSession(id);

        const verified = hasVerifiedSession(id);

        const challengeActive =
            !!session?.code &&
            !session.verified &&
            session.challengeExpiration > Date.now();

        const identity =
            (id || '') + '|' + String(verified);

        if (identity !== lastCommunityIdentity) {

            lastCommunityIdentity = identity;

            communityDetails.open = !verified;
        }

        communitySummary.textContent = verified
            ? 'Compte vérifié · Options communautaires'
            : 'Communauté SF+ — Vérification';

        communityMode.value = settings.communityMode;

        get('sfplus-account-status').textContent =
            !id
                ? 'Compte SailorFuku non connecté.'
                : verified
                    ? 'Session SF+ locale enregistrée.'
                    : 'Compte SF+ non vérifié.';

        get('sfplus-request-verification').hidden =
            verified || challengeActive;

        get('sfplus-request-verification').disabled =
            !id || communityBusy;

        get('sfplus-challenge-box').hidden =
            !challengeActive;

        challengeInput.value =
            challengeActive ? session.code : '';

        const canPublish =
            verified && canCustomizeSpace();

        get('sfplus-publication-buttons').hidden =
            !canPublish;

        get('sfplus-unpublish').hidden =
            !canPublish;

        get('sfplus-check-session').hidden =
            !verified;

        get('sfplus-disconnect').hidden =
            !session;

        [
            'sfplus-confirm-verification',
            'sfplus-copy-code',
            'sfplus-copy-plain',
            'sfplus-publish',
            'sfplus-unpublish',
            'sfplus-test-server',
            'sfplus-refresh-public',
            'sfplus-check-session',
            'sfplus-disconnect'
        ].forEach(id => {
            get(id).disabled = communityBusy;
        });

        let text = '';

        if (settings.communityMode === 'off') {
            text = 'Décors communautaires désactivés.';

        } else if (!getViewedSpace()) {
            text = 'Aucun espace communautaire ici.';

        } else {

            switch (publicStatus) {

                case 'pending':
                    text =
                        'Recherche d’une création publiée…';
                    break;

                case 'published':
                    text =
                        'Une personnalisation publique est disponible.';
                    break;

                case 'empty':
                    text =
                        'Aucune personnalisation publiée.';
                    break;

                case 'error':
                    text =
                        'Serveur communautaire inaccessible.';
                    break;

                default:
                    text = 'Communauté SF+';
            }

        }

        if (
            publicStatus === 'published' &&
            isPersonalSpace()
        ) {
            text += ' Ton aperçu local reste prioritaire.';
        }

        get('sfplus-community-status').textContent = text;
    }

    // =====================================================
    // GESTION DES ÉDITEURS
    // =====================================================

    function getSavedLayerCode() {
        const background = getSpaceBackground();

        return currentHTMLPosition === 'overlay'
            ? background.overlayHTML
            : background.html;
    }

    function refreshHTMLPosition() {
        const overlay =
            currentHTMLPosition === 'overlay';

        backgroundLayerButton.classList.toggle(
            'active',
            !overlay
        );

        overlayLayerButton.classList.toggle(
            'active',
            overlay
        );

        backgroundLayerButton.setAttribute(
            'aria-pressed',
            String(!overlay)
        );

        overlayLayerButton.setAttribute(
            'aria-pressed',
            String(overlay)
        );

        htmlInput.value = getSavedLayerCode();

        layerDescription.textContent = overlay
            ? 'Devant toute la page, hub compris. Les liens HTTPS sont cliquables.'
            : 'Derrière les contenus de SailorFuku.';
    }

    function changeHTMLPosition(position) {
        if (position === currentHTMLPosition) return;

        if (htmlInput.value !== getSavedLayerCode()) {

            if (!confirm(
                'Changer de calque sans enregistrer le code actuel ?'
            )) return;
        }

        currentHTMLPosition = position;

        refreshHTMLPosition();
        htmlInput.focus();
    }

    function refreshPaletteLibrary(preferredName) {
        const library = readInterfacePalettes();
        const select = get('sfplus-palette-select');
        const selected = preferredName === undefined ? select.value : preferredName;
        select.replaceChildren(new Option('Choisir une palette', ''));
        library.saved.forEach(entry => select.add(new Option(entry.name, entry.name)));
        select.value = library.saved.some(entry => entry.name === selected) ? selected : '';
        get('sfplus-palette-apply').disabled = !select.value;
        get('sfplus-palette-delete').disabled = !select.value;
        get('sfplus-palette-undo').disabled = library.previous === null;
    }

    function refreshInterfaceColors() {
        refreshPaletteLibrary();
        const colors = getLocalInterfaceColors();
        Object.entries(INTERFACE_COLOR_FIELDS).forEach(([key, field]) => {
            const input = get('sfplus-interface-' + key);
            const reset = get('sfplus-interface-reset-' + key);
            input.value = colors[key] ||
                (host.classList.contains('sfplus-dark') && field.fallbackDark
                    ? field.fallbackDark : field.fallback);
            const hex = get('sfplus-interface-hex-' + key);
            hex.value = input.value;
            hex.removeAttribute('aria-invalid');
            reset.disabled = !colors[key];
            input.title = colors[key] || 'Couleur originale';
        });
    }

    function closeEditors() {
        stopColorPick();
        interfaceEditor.hidden = true;
        musicEditor.hidden = true;
        musicOption.classList.remove('active');
        interfaceOption.classList.remove('active');
        interfaceOption.setAttribute('aria-expanded', 'false');
        imageEditor.hidden = true;
        colorEditor.hidden = true;
        htmlEditor.hidden = true;

        imageOption.classList.remove('active');
        colorOption.classList.remove('active');
        htmlOption.classList.remove('active');

        panel.classList.remove('sfplus-html-open');
    }

    function refreshPanel() {
        const background = getSpaceBackground();

        imageInput.value = background.image;
        colorInput.value = background.color;
        colorPicker.value = background.color || '#dedbd3';

        refreshHTMLPosition();
        refreshInterfaceColors();
        refreshMusicEditor();

        toggleBackgroundsButton.textContent =
            settings.enabled
                ? 'Suspendre les fonds'
                : 'Réactiver les fonds';

        refreshSpace();
        refreshDarkOption();
        refreshCommunity();
    }

    function openPanel() {
        refreshPanel();
        closeEditors();

        if (hasVerifiedSession()) {
            communityDetails.open = false;
        }

        panel.hidden = false;

        bar.setAttribute(
            'aria-expanded',
            'true'
        );
    }

    function closePanel(restoreFocus = false) {
        panel.hidden = true;
        closeEditors();

        bar.setAttribute(
            'aria-expanded',
            'false'
        );

        if (restoreFocus) bar.focus();
    }

    bar.addEventListener('click', () => {
        if (panel.hidden) {
            openPanel();
        } else {
            closePanel();
        }
    });

    get('sfplus-close').addEventListener(
        'click',
        () => closePanel(true)
    );

    document.addEventListener('click', event => {
        if (!event.composedPath().includes(host)) {
            closePanel();
        }
    });

    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !panel.hidden) {
            closePanel(true);
        }
    });

    retryAccess.addEventListener('click', async () => {
        await verifyCurrentClub();
        refreshPanel();
    });

    backgroundLayerButton.addEventListener(
        'click',
        () => changeHTMLPosition('background')
    );

    overlayLayerButton.addEventListener(
        'click',
        () => changeHTMLPosition('overlay')
    );

    interfaceOption.addEventListener('click', () => {
        if (!canEditInterfaceSettings()) return;
        const wasOpen = !interfaceEditor.hidden;
        closeEditors();
        if (wasOpen) return;
        refreshInterfaceColors();
        interfaceEditor.hidden = false;
        interfaceOption.classList.add('active');
        interfaceOption.setAttribute('aria-expanded', 'true');
    });

    function refreshMusicEditor() {
        const music = getSpaceBackground().music;
        get('sfplus-music-link').value = musicLink(music);
        get('sfplus-music-autoplay').checked = music?.autoplay === true;
        get('sfplus-music-loop').checked = music ? music.loop : true;
        get('sfplus-music-allow').checked = musicPreferences().enabled;
    }

    musicOption.addEventListener('click', () => {
        if (!canEditProfileSettings()) return;
        const wasOpen = !musicEditor.hidden;
        closeEditors();
        if (wasOpen) return;
        refreshMusicEditor();
        musicEditor.hidden = false;
        musicOption.classList.add('active');
    });

    function saveLocalMusic(music) {
        const space = getCurrentSpace();
        if (!space || !canEditProfileSettings()) return;
        settings.backgrounds[space.key] = {...getSpaceBackground(space), music};
        if (!settings.targets.includes(space.key)) settings.targets.push(space.key);
        finishLocalSave(music ? 'Musique enregistrée. Publie cet espace pour la partager.' : 'Musique retirée. Publie cet espace pour appliquer le retrait.');
    }
    get('sfplus-music-save').addEventListener('click', () => {
        const value = get('sfplus-music-link').value.trim();
        const music = parseMusicLink(value, get('sfplus-music-autoplay').checked, get('sfplus-music-loop').checked);
        if (!music) { message.textContent = 'Lien vidéo ou playlist YouTube invalide.'; return; }
        saveLocalMusic(music);
    });
    get('sfplus-music-remove').addEventListener('click', () => saveLocalMusic(null));
    get('sfplus-music-allow').addEventListener('change', () => {
        saveMusicPreferences({enabled: get('sfplus-music-allow').checked});
        applyMusic(getDisplayConfiguration());
    });

    Object.keys(INTERFACE_COLOR_FIELDS).forEach(key => {
        const input = get('sfplus-interface-' + key);
        const reset = get('sfplus-interface-reset-' + key);
        const hex = get('sfplus-interface-hex-' + key);
        const pipette = get('sfplus-interface-pick-' + key);
        const update = () => {
            if (!canEditInterfaceSettings() || !validateColor(input.value)) return;
            if (!setLocalInterfaceColors({...getLocalInterfaceColors(), [key]: input.value})) return;
            hex.value = input.value;
            hex.removeAttribute('aria-invalid');
            reset.disabled = false;
            input.title = input.value;
            saveSettings();
            applyInterfaceColors();
        };
        input.addEventListener('change', update);
        hex.addEventListener('change', () => {
            const value = hex.value.trim();
            if (!validateColor(value)) {
                hex.setAttribute('aria-invalid', 'true');
                message.textContent = 'Couleur invalide : format #RRGGBB attendu.';
                return;
            }
            input.value = value.toLowerCase();
            message.textContent = '';
            update();
        });
        hex.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
                event.preventDefault();
                hex.blur();
            }
        });
        pipette.addEventListener('click', () => pickColor(pipette, color => {
            input.value = color;
            update();
        }));
        reset.addEventListener('click', () => {
            if (!canEditInterfaceSettings()) return;
            const colors = getLocalInterfaceColors();
            delete colors[key];
            if (!setLocalInterfaceColors(colors)) return;
            saveSettings();
            applyInterfaceColors();
            refreshInterfaceColors();
        });
    });

    const paletteSelect = get('sfplus-palette-select');
    const paletteName = get('sfplus-palette-name');
    const paletteStatus = get('sfplus-palette-status');

    paletteSelect.addEventListener('change', () => {
        refreshPaletteLibrary();
        paletteStatus.textContent = '';
    });

    get('sfplus-palette-save').addEventListener('click', () => {
        const name = paletteName.value.trim();
        if (!name) {
            paletteStatus.textContent = 'Donne un nom à ta palette.';
            paletteName.focus();
            return;
        }
        const library = readInterfacePalettes();
        const index = library.saved.findIndex(entry => entry.name === name);
        if (index >= 0 && !confirm('Remplacer la palette « ' + name + ' » ?')) return;
        const entry = {name, colors: getLocalInterfaceColors()};
        if (index >= 0) library.saved[index] = entry;
        else library.saved.push(entry);
        GM_setValue(PALETTES_KEY, library);
        paletteName.value = '';
        refreshPaletteLibrary(name);
        paletteStatus.textContent = 'Palette « ' + name + ' » enregistrée.';
    });

    paletteName.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
            event.preventDefault();
            get('sfplus-palette-save').click();
        }
    });

    get('sfplus-palette-apply').addEventListener('click', () => {
        const entry = readInterfacePalettes().saved.find(item => item.name === paletteSelect.value);
        if (!entry) { refreshPaletteLibrary(); return; }
        const changed = switchInterfacePalette(entry.colors);
        paletteStatus.textContent = changed ? 'Palette « ' + entry.name + ' » appliquée.' : 'Cette palette est déjà appliquée.';
    });

    get('sfplus-palette-delete').addEventListener('click', () => {
        const name = paletteSelect.value;
        if (!name || !confirm('Supprimer la palette « ' + name + ' » ? Les couleurs actuelles resteront intactes.')) return;
        const library = readInterfacePalettes();
        library.saved = library.saved.filter(entry => entry.name !== name);
        GM_setValue(PALETTES_KEY, library);
        refreshPaletteLibrary('');
        paletteStatus.textContent = 'Palette supprimée.';
    });

    get('sfplus-palette-undo').addEventListener('click', () => {
        const previous = readInterfacePalettes().previous;
        if (previous === null) { refreshPaletteLibrary(); return; }
        paletteStatus.textContent = switchInterfacePalette(previous)
            ? 'Couleurs précédentes récupérées.' : 'Ces couleurs sont déjà appliquées.';
    });

    get('sfplus-interface-reset-all').addEventListener('click', () => {
        if (!canEditInterfaceSettings() || !Object.keys(getLocalInterfaceColors()).length) return;
        if (!confirm('Restaurer les couleurs originales ? Tes palettes enregistrées seront conservées et tes couleurs actuelles pourront être récupérées.')) return;
        switchInterfacePalette({});
        paletteStatus.textContent = 'Couleurs originales restaurées. Tu peux récupérer les précédentes.';
    });

    imageOption.addEventListener('click', () => {
        if (!canCustomizeSpace()) return;

        const wasOpen = !imageEditor.hidden;

        closeEditors();

        if (wasOpen) return;

        imageInput.value = getSpaceBackground().image;

        imageEditor.hidden = false;
        imageOption.classList.add('active');

        imageInput.focus();
    });

    colorOption.addEventListener('click', () => {
        if (!canCustomizeSpace()) return;

        const wasOpen = !colorEditor.hidden;

        closeEditors();

        if (wasOpen) return;

        const background = getSpaceBackground();

        colorInput.value = background.color;
        colorPicker.value = background.color || '#dedbd3';

        colorEditor.hidden = false;
        colorOption.classList.add('active');
    });

    htmlOption.addEventListener('click', () => {
        if (!canCustomizeSpace()) return;

        const wasOpen = !htmlEditor.hidden;

        closeEditors();

        if (wasOpen) return;

        refreshHTMLPosition();

        htmlEditor.hidden = false;
        htmlOption.classList.add('active');
        panel.classList.add('sfplus-html-open');

        htmlInput.focus();
    });

    shadow.querySelectorAll('.sfplus-swatch')
        .forEach(button => {

            button.addEventListener('click', () => {
                const color = button.dataset.color;

                colorInput.value = color;
                colorPicker.value = color;
            });

        });

    const backgroundPipette = get('sfplus-pipette-background');
    backgroundPipette.addEventListener('click', () => {
        if (!canCustomizeSpace()) return;
        pickColor(backgroundPipette, color => {
            colorInput.value = color;
            colorPicker.value = color;
        });
    });

    colorPicker.addEventListener('input', () => {
        colorInput.value = colorPicker.value;
    });

    colorInput.addEventListener('input', () => {
        if (validateColor(colorInput.value)) {
            colorPicker.value = colorInput.value;
        }
    });

    // =====================================================
    // ENREGISTREMENT LOCAL
    // =====================================================

    function finishLocalSave(text) {
        settings.enabled = true;

        saveSettings();
        applyAppearance();
        refreshPanel();
        closeEditors();

        message.textContent = text;
    }

    async function saveImage(value) {
        const space = getCurrentSpace();

        if (!canCustomizeSpace(space)) return false;

        const image = value.trim();

        const validImage = image
            ? validateImageURL(image)
            : '';

        if (image && !validImage) {
            message.textContent = 'Adresse HTTPS invalide.';
            return false;
        }

        if (!await authorizeLocalSpace(space)) return false;

        settings.backgrounds[space.key] = {
            ...getSpaceBackground(space),
            image: validImage
        };

        finishLocalSave(
            'Image enregistrée. Décors conservés.'
        );

        return true;
    }

    async function saveColor(value) {
        const space = getCurrentSpace();

        if (!canCustomizeSpace(space)) return false;

        const color = value.trim();

        if (!validateColor(color)) {
            message.textContent =
                'Couleur invalide. Exemple : #454545.';
            return false;
        }

        if (!await authorizeLocalSpace(space)) return false;

        settings.backgrounds[space.key] = {
            ...getSpaceBackground(space),
            image: '',
            color
        };

        finishLocalSave(
            'Couleur enregistrée. Décors conservés.'
        );

        return true;
    }

    async function saveHTML(value) {
        const space = getCurrentSpace();

        if (!canCustomizeSpace(space)) return false;

        const html = String(value);

        const overlay =
            currentHTMLPosition === 'overlay';

        if (!await authorizeLocalSpace(space)) return false;

        const background = getSpaceBackground(space);

        if (overlay) {

            settings.backgrounds[space.key] = {
                ...background,
                overlayHTML: html,
                useOverlay: html.trim() !== ''
            };

        } else {

            settings.backgrounds[space.key] = {
                ...background,
                html,
                useHTML: html.trim() !== ''
            };

        }

        finishLocalSave(
            html.trim()
                ? overlay
                    ? 'Animation de premier plan enregistrée.'
                    : 'Décor d’arrière-plan enregistré.'
                : overlay
                    ? 'Animation supprimée. Fond conservé.'
                    : 'Décor supprimé. Fond conservé.'
        );

        return true;
    }

    get('sfplus-save-image').addEventListener(
        'click',
        () => saveImage(imageInput.value)
    );

    get('sfplus-save-color').addEventListener(
        'click',
        () => saveColor(colorInput.value)
    );

    get('sfplus-save-html').addEventListener(
        'click',
        () => saveHTML(htmlInput.value)
    );

    imageInput.addEventListener('keydown', event => {

        if (event.key === 'Enter') {
            event.preventDefault();
            saveImage(imageInput.value);
        }

    });

    colorInput.addEventListener('keydown', event => {

        if (event.key === 'Enter') {
            event.preventDefault();
            saveColor(colorInput.value);
        }

    });

    htmlInput.addEventListener('keydown', event => {

        if (event.key === 'Tab') {
            event.preventDefault();

            htmlInput.setRangeText(
                '    ',
                htmlInput.selectionStart,
                htmlInput.selectionEnd,
                'end'
            );
        }

        if (
            event.key === 'Enter' &&
            (event.ctrlKey || event.metaKey)
        ) {
            event.preventDefault();
            saveHTML(htmlInput.value);
        }

    });

    // =====================================================
    // MODE SOMBRE
    // =====================================================

    async function toggleDarkMode() {
        const space = getCurrentSpace();

        if (!canCustomizeSpace(space)) return;

        const wasDark = isDarkSpace(space);

        if (!await authorizeLocalSpace(space)) return;

        if (wasDark) {

            settings.darkSpaces =
                settings.darkSpaces.filter(
                    key => key !== space.key
                );

        } else {

            if (!settings.darkSpaces.includes(space.key)) {
                settings.darkSpaces.push(space.key);
            }

        }

        saveSettings();
        applyAppearance();
        refreshPanel();
        closeEditors();

        message.textContent = isDarkSpace(space)
            ? 'Mode Sombre activé. Décors conservés.'
            : 'Mode Sombre désactivé. Décors conservés.';
    }

    darkOption.addEventListener(
        'click',
        toggleDarkMode
    );

    // =====================================================
    // FOND ORIGINAL
    // IMAGE ET COULEUR UNIQUEMENT
    // =====================================================

    async function resetAppearance() {
        const space = getCurrentSpace();

        if (!canCustomizeSpace(space)) return;

        if (!await authorizeLocalSpace(space)) return;

        const background = getSpaceBackground(space);

        settings.backgrounds[space.key] = {
            ...background,

            image: '',
            color: ''
        };

        saveSettings();
        applyAppearance();
        refreshPanel();
        closeEditors();

        message.textContent =
            'Fond original restauré. Tes deux décors et le Mode Sombre sont conservés.';
    }

    resetOption.addEventListener(
        'click',
        resetAppearance
    );

    // =====================================================
    // TOUT RESTAURER
    // =====================================================

    function resetAllAppearances() {
        if (!confirm(
            'Effacer tous les fonds, tous les codes HTML/CSS/JS, les couleurs de l’interface et désactiver le Mode Sombre dans tous tes espaces locaux ? Les publications communautaires et les palettes enregistrées ne seront pas supprimées. Les couleurs actuelles pourront être récupérées.'
        )) return;

        verificationSequence++;

        if (Object.keys(getLocalInterfaceColors()).length) rememberInterfacePalette();
        settings = {
            ...DEFAULTS,
            targets: [],
            backgrounds: {},
            darkSpaces: [],
            migrated030: true,
            migrated031: true,
            migratedInterface016: true,
            communityMode: settings.communityMode
        };

        currentHTMLPosition = 'background';

        saveSettings();
        applyAppearance();
        refreshPanel();
        closeEditors();

        message.textContent =
            'Toutes les personnalisations locales ont été effacées.';

        if (getCurrentSpace()?.type === 'club') {
            verifyCurrentClub();
        }
    }

    get('sfplus-reset-all').addEventListener(
        'click',
        resetAllAppearances
    );

    function toggleAppearance() {
        settings.enabled = !settings.enabled;

        saveSettings();
        applyAppearance();
        refreshPanel();
        closeEditors();

        message.textContent = settings.enabled
            ? 'Fonds et décors locaux réactivés.'
            : 'Fonds et décors locaux suspendus.';
    }

    toggleBackgroundsButton.addEventListener(
        'click',
        toggleAppearance
    );

    // =====================================================
    // COMMANDES COMMUNAUTAIRES
    // =====================================================

    communityMode.addEventListener('change', () => {
        const mode = communityMode.value;

        if (!['full','simple','off'].includes(mode)) return;

        if (
            mode === 'full' &&
            settings.communityMode !== 'full' &&
            !confirm(
                'Autoriser les animations JavaScript des autres Sailors ? Elles seront exécutées dans des cadres isolés, mais peuvent consommer des ressources ou charger des images externes.'
            )
        ) {
            communityMode.value = settings.communityMode;
            return;
        }

        settings.communityMode = mode;

        saveSettings();
        refreshPublicCreation();
    });

    get('sfplus-request-verification').addEventListener(
        'click',
        requestVerification
    );

    get('sfplus-confirm-verification').addEventListener(
        'click',
        verifyCommunityAccount
    );

    get('sfplus-copy-code').addEventListener(
        'click',
        () => copyVerificationCode(true)
    );

    get('sfplus-copy-plain').addEventListener(
        'click',
        () => copyVerificationCode(false)
    );

    challengeInput.addEventListener('click', () => {
        challengeInput.select();
    });

    get('sfplus-publish').addEventListener(
        'click',
        publishCurrentSpace
    );

    get('sfplus-unpublish').addEventListener(
        'click',
        unpublishCurrentSpace
    );

    get('sfplus-test-server').addEventListener(
        'click',
        testServer
    );

    get('sfplus-check-session').addEventListener(
        'click',
        checkSession
    );

    get('sfplus-disconnect').addEventListener(
        'click',
        disconnectCommunity
    );

    get('sfplus-refresh-public').addEventListener(
        'click',
        refreshPublicCreation
    );

    // =====================================================
    // SURVEILLANCE DE LA NAVIGATION
    // =====================================================

    function getNavigationKey() {
        const path = location.pathname;
        const query = path === '/jeu.0.lister.membres.html' ? location.search : '';
        return path + query + '|' +
            (getConnectedSailorId() || '');
    }

    let previousPath = getNavigationKey();

    function checkNavigation() {
        const navigationKey = getNavigationKey();

        if (navigationKey === previousPath) return;

        previousPath = navigationKey;

        settings = {
            ...settings,
            ...GM_getValue(STORAGE_KEY, {})
        };

        normalizeSettings();
        migrateInterfaceColors();

        currentHTMLPosition = 'background';

        publicationSequence++;
        publicCreation = null;
        publicStatus = 'idle';

        communityMessage.textContent = '';
        message.textContent = '';

        closePanel();

        verifyCurrentClub();
        refreshPublicCreation();
        refreshPanel();
    }

    window.addEventListener(
        'popstate',
        checkNavigation
    );

    window.setInterval(
        checkNavigation,
        500
    );

    // =====================================================
    // INITIALISATION
    // =====================================================

    migrateInterfaceColors();
    verifyCurrentClub();
    refreshPublicCreation();
    refreshPanel();

})();
