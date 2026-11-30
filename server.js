const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');

const crypto = require('crypto');
const os = require('os');
const multer = require('multer');
const compression = require('compression');

const app = express();
const server = http.createServer(app);
// Pas de CORS : admin et spectateurs sont servis par ce même serveur.
const io = new Server(server);

// ---------------------------------------------------------------------------
// Configuration (variables d'environnement uniquement, aucun secret en dur)
// ---------------------------------------------------------------------------
const OVH_SYNC_URL = process.env.OVH_SYNC_URL || 'https://lepresti.fr/crowdconnect/ovh_sync.php';
const OVH_SYNC_KEY = process.env.OVH_SYNC_KEY || '';
const OVH_ENABLED = Boolean(OVH_SYNC_URL && OVH_SYNC_KEY);
if (!OVH_ENABLED) {
    console.warn('[SECURITY] OVH_SYNC_KEY absent : synchronisation OVH désactivée (sauvegarde locale uniquement).');
}

let ADMIN_PIN = process.env.ADMIN_PIN || '';
if (ADMIN_PIN.length < 4) {
    ADMIN_PIN = String(crypto.randomInt(10000000, 100000000));
    console.warn(`[SECURITY] ADMIN_PIN absent ou trop court. PIN temporaire pour cette exécution : ${ADMIN_PIN}`);
    console.warn('[SECURITY] Définissez la variable d\'environnement ADMIN_PIN pour un PIN permanent.');
}

// ---------------------------------------------------------------------------
// Sessions admin : jeton signé (HMAC), sans stockage serveur
// ---------------------------------------------------------------------------
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_SECRET = crypto.createHash('sha256')
    .update(`crowdconnect-session|${ADMIN_PIN}|${process.env.SESSION_SECRET || ''}`)
    .digest();

function safeEqual(a, b) {
    const ha = crypto.createHash('sha256').update(String(a)).digest();
    const hb = crypto.createHash('sha256').update(String(b)).digest();
    return crypto.timingSafeEqual(ha, hb);
}

function signExpiry(exp) {
    return crypto.createHmac('sha256', SESSION_SECRET).update(String(exp)).digest('hex');
}

function createAdminToken() {
    const exp = Date.now() + SESSION_TTL_MS;
    return `${exp}.${signExpiry(exp)}`;
}

function verifyAdminToken(token) {
    if (typeof token !== 'string' || token.length > 200) return false;
    const [expStr, sig] = token.split('.');
    const exp = Number(expStr);
    if (!sig || !Number.isFinite(exp) || exp < Date.now()) return false;
    return safeEqual(sig, signExpiry(exp));
}

// Anti force brute : 5 essais ratés par IP, puis blocage croissant
const pinFailures = new Map();
const MAX_PIN_FAILS = 5;

// Plafond global (toutes IP confondues) : 50 échecs par tranche de 10 minutes.
// Un admin déjà connecté (jeton) n'est jamais bloqué.
const GLOBAL_WINDOW_MS = 10 * 60 * 1000;
const GLOBAL_MAX_FAILS = 50;
let globalFails = { count: 0, windowStart: Date.now() };

function pinLockRemaining(ip) {
    const now = Date.now();
    if (now - globalFails.windowStart > GLOBAL_WINDOW_MS) globalFails = { count: 0, windowStart: now };
    const globalLock = globalFails.count >= GLOBAL_MAX_FAILS ? globalFails.windowStart + GLOBAL_WINDOW_MS - now : 0;
    const f = pinFailures.get(ip);
    return Math.max(globalLock, f && f.until > now ? f.until - now : 0);
}

function registerPinFailure(ip) {
    globalFails.count += 1;
    const f = pinFailures.get(ip) || { fails: 0, until: 0 };
    f.fails += 1;
    if (f.fails >= MAX_PIN_FAILS) {
        const extra = f.fails - MAX_PIN_FAILS;
        f.until = Date.now() + Math.min(60000 * Math.pow(2, extra), 60 * 60 * 1000);
    }
    pinFailures.set(ip, f);
}

setInterval(() => {
    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    for (const [ip, f] of pinFailures) if (f.until < cutoff) pinFailures.delete(ip);
}, 10 * 60 * 1000).unref();

function clientIp(headers, fallback) {
    // Dernière entrée : ajoutée par le proxy de l'hébergeur, non falsifiable par le client.
    const fwd = headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.length) return fwd.split(',').pop().trim();
    return fallback || 'unknown';
}

function requireAdminHttp(req, res, next) {
    if (verifyAdminToken(req.get('x-admin-token'))) return next();
    res.status(401).json({ error: 'Authentification admin requise.' });
}

const LOCAL_UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');

// ---------------------------------------------------------------------------
// Fichiers statiques
// ---------------------------------------------------------------------------
app.use(compression());

const DAY = 24 * 60 * 60 * 1000;
// Les anciennes routines référencent cards/XX.jpg : on sert la version WebP, 6 fois plus légère.
// Les 10 sont nommés "T" sur le disque (TS.webp) ; les anciennes routines écrivaient "10S".
app.get(/^\/cards\/([A-Za-z0-9]+)\.(jpg|webp)$/, (req, res, next) => {
    const raw = req.params[0];
    const name = raw.replace(/^10/, 'T');
    if (req.params[1] === 'webp' && name === raw) return next();
    res.sendFile(path.join(__dirname, 'cards', name + '.webp'), { maxAge: 7 * DAY }, (err) => {
        if (err && !res.headersSent) next();
    });
});
app.use('/cards', express.static(path.join(__dirname, 'cards'), { maxAge: 7 * DAY }));
// Fichiers envoyés : nom unique, donc cache très long.
app.use('/uploads', express.static(LOCAL_UPLOAD_DIR, { maxAge: 365 * DAY, immutable: true }));
app.get('/healthz', (req, res) => res.set('Cache-Control', 'no-store').send('ok'));

// Mosaïque : les téléphones lisent les pixels de l'image. Une image hébergée sur OVH (autre domaine)
// serait illisible pour eux ; ce relais la sert depuis notre domaine. Limité au dossier d'envoi OVH.
const mosaicCache = new Map();
app.get('/mosaic-src', async (req, res) => {
    const u = String(req.query.u || '');
    const base = new URL('uploads/', OVH_SYNC_URL).href;
    if (!u.startsWith(base) || u.includes('..')) return res.status(400).end();
    try {
        let hit = mosaicCache.get(u);
        if (!hit) {
            const r = await fetch(u);
            if (!r.ok) return res.status(404).end();
            const type = r.headers.get('content-type') || '';
            if (!/^image\//.test(type)) return res.status(415).end();
            hit = { type, buf: Buffer.from(await r.arrayBuffer()) };
            if (hit.buf.length > 8 * 1024 * 1024) return res.status(413).end();
            if (mosaicCache.size > 20) mosaicCache.clear();
            mosaicCache.set(u, hit);
        }
        res.set('Content-Type', hit.type).set('Cache-Control', 'public, max-age=86400').send(hit.buf);
    } catch (e) { res.status(502).end(); }
});
// Pages HTML toujours revalidées (une mise à jour arrive tout de suite), médias en cache 1 jour.
app.use(express.static(path.join(__dirname, 'public'), {
    setHeaders: (res, filePath) => {
        res.setHeader('Cache-Control', /\.(html|js|css)$/.test(filePath) ? 'no-cache' : 'public, max-age=86400');
    }
}));
app.get('/fleche.png', (req, res) => res.sendFile(path.join(__dirname, 'fleche.png'), { maxAge: 7 * DAY }));

// ---------------------------------------------------------------------------
// Uploads (admin uniquement). La clé OVH ne quitte jamais le serveur.
// ---------------------------------------------------------------------------
const UPLOAD_KINDS = {
    image: { exts: ['jpg', 'jpeg', 'png', 'gif', 'webp'], maxBytes: 10 * 1024 * 1024 },
    audio: { exts: ['mp3', 'wav', 'm4a', 'ogg', 'aac'], maxBytes: 30 * 1024 * 1024 },
    video: { exts: ['mp4', 'webm', 'mov', 'm4v'], maxBytes: 200 * 1024 * 1024 }
};
const SAFE_FILENAME = /^[a-zA-Z0-9_-]+\.[a-z0-9]+$/;

function fileExt(name) {
    return path.extname(String(name || '')).slice(1).toLowerCase();
}

const uploaders = {};
for (const [kind, cfg] of Object.entries(UPLOAD_KINDS)) {
    uploaders[kind] = multer({
        dest: os.tmpdir(),
        limits: { fileSize: cfg.maxBytes, files: 1 },
        fileFilter: (req, file, cb) => {
            if (cfg.exts.includes(fileExt(file.originalname))) return cb(null, true);
            const err = new Error(`Extension refusée. Autorisées : ${cfg.exts.join(', ')}`);
            err.status = 415;
            cb(err);
        }
    }).single('file');
}

app.post('/upload/:kind', requireAdminHttp, (req, res) => {
    const kind = req.params.kind;
    if (!Object.hasOwn(UPLOAD_KINDS, kind)) return res.status(404).json({ error: 'Type inconnu.' });

    uploaders[kind](req, res, async (err) => {
        if (err) {
            const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : (err.status || 400);
            const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Fichier trop volumineux.' : err.message;
            return res.status(status).json({ error: msg });
        }
        if (!req.file) return res.status(400).json({ error: 'Aucun fichier.' });

        const tmpPath = req.file.path;
        // Nom généré côté serveur : le nom d'origine n'est jamais utilisé sur le disque.
        const safeName = `${kind}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${fileExt(req.file.originalname)}`;
        try {
            let url;
            if (OVH_ENABLED) {
                const form = new FormData();
                form.append('image', await fs.openAsBlob(tmpPath), safeName);
                const response = await fetch(`${OVH_SYNC_URL}?action=upload`, {
                    method: 'POST',
                    headers: { 'X-Sync-Key': OVH_SYNC_KEY },
                    body: form
                });
                const data = await response.json().catch(() => ({}));
                if (!response.ok || data.status !== 'success') throw new Error(data.error || `OVH HTTP ${response.status}`);
                url = data.url;
            } else {
                await fs.promises.mkdir(LOCAL_UPLOAD_DIR, { recursive: true });
                await fs.promises.copyFile(tmpPath, path.join(LOCAL_UPLOAD_DIR, safeName));
                url = `/uploads/${safeName}`;
            }
            console.log(`[SERVER] Upload ${kind} OK: ${url}`);
            res.json({ status: 'success', url });
        } catch (e) {
            console.error('[SERVER] Erreur upload:', e.message);
            res.status(502).json({ error: 'Échec de l\'upload : ' + e.message });
        } finally {
            fs.promises.unlink(tmpPath).catch(() => { });
        }
    });
});

app.post('/upload-delete', requireAdminHttp, express.json({ limit: '4kb' }), async (req, res) => {
    const url = String((req.body && req.body.url) || '');
    const filename = url.split('/uploads/')[1] || '';
    if (!SAFE_FILENAME.test(filename)) return res.status(400).json({ error: 'Fichier invalide.' });
    try {
        if (url.startsWith('/uploads/')) {
            await fs.promises.unlink(path.join(LOCAL_UPLOAD_DIR, filename));
        } else if (OVH_ENABLED && url.startsWith(new URL('.', OVH_SYNC_URL).href)) {
            await fetch(`${OVH_SYNC_URL}?action=delete&file=${encodeURIComponent(filename)}`, {
                method: 'POST',
                headers: { 'X-Sync-Key': OVH_SYNC_KEY }
            });
        }
        res.json({ status: 'success' });
    } catch (e) {
        res.status(404).json({ error: 'Fichier introuvable.' });
    }
});

// Fichier de sauvegarde locale (fallback)
const STATE_FILE = process.env.STATE_FILE || path.join(__dirname, 'state.json');

// État initial du Laboratoire (Valeurs par défaut)
let state = {
    logoUrl: '',
    logoBlur: 0,
    connectLogoUrl: '',
    logoVisible: false,
    logoZoom: 100,
    sequenceDelay: 2,
    redirectionUrl: 'https://g.page/r/CddOBKIvn5onEBM/review',
    tagline: 'Réaliser une expérience.',
    bgColor: '#000000',
    bgAnim: '',
    activeRoutineIndex: 0,
    routines: [
        {
            id: 'routine-cards',
            name: 'Tour de Cartes Classic',
            steps: [
                { id: 1, type: 'emojis', duration: 8000, active: true },
                { id: 2, type: 'shuffle', duration: 4000, active: true },
                { id: 3, type: 'reveal', duration: 24000, active: true, value: '9D' }
            ]
        },
        {
            id: 'routine-light',
            name: 'Lumière Jetée',
            steps: [
                { id: 1, type: 'blackout', duration: 5000, active: true },
                { id: 2, type: 'flash', duration: 2000, active: true, vibrate: true },
                { id: 3, type: 'video', duration: 20000, active: true, url: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4' }
            ]
        }
    ]
};

// Initialisation asynchrone pour charger l'état (OVH d'abord, sinon local)
async function loadInitialState() {
    if (OVH_ENABLED) {
        try {
            console.log(`[SERVER] Tentative de restauration depuis OVH...`);
            const response = await fetch(`${OVH_SYNC_URL}?action=getstate`, { headers: { 'X-Sync-Key': OVH_SYNC_KEY } });
            if (response.ok) {
                const data = await response.json();
                if (data && data.routines) {
                    state = { ...state, ...data };
                    console.log(`[SERVER] État restauré depuis OVH avec succès (Routines: ${state.routines.length})`);
                    return; // Si OVH a marché, on s'arrête là
                }
            } else {
                console.log(`[SERVER] Réponse OVH non-OK (vide ou erreur).`);
            }
        } catch (err) {
            console.error(`[SERVER] Erreur lors de la lecture sur OVH:`, err.message);
        }
    }

    // Fallback: Chargement local de la sauvegarde s'il y en a une
    console.log(`[SERVER] Chargement depuis sauvegarde locale state.json...`);
    if (fs.existsSync(STATE_FILE)) {
        try {
            const data = fs.readFileSync(STATE_FILE, 'utf8');
            const savedState = JSON.parse(data);
            state = { ...state, ...savedState };
            console.log(`[SERVER] État restauré depuis state.json (Routines: ${state.routines.length})`);
        } catch (err) {
            console.error(`[SERVER] Erreur lors de la lecture de state.json local:`, err);
        }
    }
}
// Démarrer le chargement
loadInitialState();

// Témoin de la sauvegarde OVH, envoyé aux admins : off | pending | ok | error
let ovhStatus = { state: OVH_ENABLED ? 'ok' : 'off', at: null, error: null };
let ovhTimer = null;
function setOvhStatus(st, error) {
    ovhStatus = { state: st, at: Date.now(), error: error || null };
    if (typeof io !== 'undefined') io.to('admins').emit('ovh-status', ovhStatus);
}
async function pushToOvh(attempt) {
    try {
        const res = await fetch(`${OVH_SYNC_URL}?action=savestate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Sync-Key': OVH_SYNC_KEY },
            body: JSON.stringify(state)
        });
        const data = await res.json();
        if (data.status !== 'success') throw new Error('réponse OVH inattendue');
        console.log(`[SERVER] Sauvegarde OVH OK.`);
        setOvhStatus('ok');
    } catch (err) {
        console.error(`[SERVER] Sauvegarde OVH échouée (essai ${attempt}) :`, err.message);
        if (attempt < 4) setTimeout(() => pushToOvh(attempt + 1), [0, 2000, 5000, 15000][attempt]);
        else setOvhStatus('error', err.message);
    }
}

function saveState() {
    // 1. Sauvegarde locale (sur Render, elle s'efface à la mise en veille)
    fs.writeFile(STATE_FILE, JSON.stringify(state, null, 2), (err) => {
        if (err) console.error(`[SERVER] Erreur d'écriture state.json local:`, err);
    });
    // 2. Sauvegarde OVH (la vraie persistance) : regroupée sur 800 ms, puis jusqu'à 4 essais
    if (OVH_ENABLED) {
        setOvhStatus('pending');
        clearTimeout(ovhTimer);
        ovhTimer = setTimeout(() => pushToOvh(1), 800);
    }
}

// --- Modèle « façon PowerPoint » : chaque étape démarre après la précédente (fin de tout ce qui joue)
// ou en même temps qu'elle, avec un retard. Même calcul que plan() dans public/engine.js.
function planSteps(steps) {
    let maxEnd = 0, prevStart = 0;
    return steps.filter(s => s && s.active).map((s, i) => {
        const d = Math.max(0, Number(s.duration) || 0);
        const delay = Math.max(0, Number(s.delay) || 0);
        const start = (i > 0 && s.start === 'with') ? prevStart + delay : maxEnd + delay;
        prevStart = start; maxEnd = Math.max(maxEnd, start + d);
        return { start, end: start + d };
    });
}
// Conversion des anciennes routines : « Superposer » (persist) devient « en même temps + retard ».
// A gardé (dA) puis B (dB) => A dure dA+dB, B démarre en même temps que A avec un retard dA.
function migrateRoutine(r) {
    if (!r || !Array.isArray(r.steps) || !r.steps.some(s => s && s.persist)) return false;
    const st = r.steps;
    for (let i = st.length - 1; i >= 0; i--) {
        const s = st[i];
        if (!s || !s.persist) continue;
        let extra = 0;
        for (let j = i + 1; j < st.length; j++) {
            if (!st[j] || !st[j].active) continue;
            extra += Math.max(0, Number(st[j].duration) || 0);
            if (!st[j].persist) break;
        }
        const next = st.slice(i + 1).find(x => x && x.active);
        if (next && s.active) { next.start = 'with'; next.delay = Math.max(0, Number(s.duration) || 0); }
        s.duration = (Number(s.duration) || 0) + extra;
        delete s.persist;
    }
    return true;
}
function migrateAll() {
    let changed = false;
    (state.routines || []).forEach(r => { if (migrateRoutine(r)) changed = true; });
    return changed;
}

// --- 29 : historique des 10 derniers états des routines (au plus un toutes les 2 min)
const HISTORY_MAX = 10, HISTORY_GAP = 2 * 60 * 1000;
function snapshotRoutines(force) {
    if (!Array.isArray(state.history)) state.history = [];
    const last = state.history[0];
    const json = JSON.stringify(state.routines);
    if (last && JSON.stringify(last.routines) === json) return;
    if (!force && last && Date.now() - last.at < HISTORY_GAP) return;
    state.history.unshift({ at: Date.now(), activeRoutineIndex: state.activeRoutineIndex, routines: JSON.parse(json) });
    state.history.length = Math.min(state.history.length, HISTORY_MAX);
}
// Vue admin : l'historique complet reste sur le serveur, l'admin n'en reçoit que le résumé
function adminView() {
    const { history, ...rest } = state;
    rest.historyMeta = (history || []).map((h, i) => ({ i, at: h.at, names: h.routines.map(r => r.name), steps: h.routines.reduce((n, r) => n + r.steps.length, 0) }));
    return rest;
}

// ---------------------------------------------------------------------------
// État : vue publique (spectateurs) et vue complète (admins)
// ---------------------------------------------------------------------------
// Les spectateurs ne reçoivent jamais les routines avant le déclenchement :
// elles contiennent le secret du tour (carte révélée, mot final...).
const PUBLIC_KEYS = ['logoUrl', 'logoBlur', 'connectLogoUrl', 'logoVisible', 'logoZoom', 'redirectionUrl',
    'tagline', 'connectTagline', 'bgColor', 'bgAnim', 'bgAnimPersist', 'debug', 'mosaic', 'finalScreen'];

// Sons et vidéos de la routine active, pour que les téléphones les chargent à l'avance.
// Seules les adresses des fichiers lourds sont envoyées : ni l'ordre, ni les cartes, ni les textes.
function preloadManifest() {
    const routine = state.routines && state.routines[state.activeRoutineIndex];
    const out = { audio: [], video: [] };
    if (!routine || !Array.isArray(routine.steps)) return out;
    for (const step of routine.steps) {
        if (!step || step.active === false || typeof step.url !== 'string' || !step.url) continue;
        const list = step.type === 'audio' ? out.audio : step.type === 'video' ? out.video : null;
        if (list && !list.includes(step.url) && list.length < 10) list.push(step.url);
    }
    return out;
}

function publicState() {
    const out = {};
    for (const k of PUBLIC_KEYS) if (state[k] !== undefined) out[k] = state[k];
    out.preload = preloadManifest();
    return out;
}

// Séquence en cours : renvoyée aux téléphones qui arrivent ou se reconnectent en plein show.
let currentSequence = null;

function activeSequence() {
    if (currentSequence && !currentSequence.pausedAt && Date.now() > currentSequence.endTime) currentSequence = null;
    return currentSequence;
}

let lastPublicJson = '';
function broadcastState() {
    io.to('admins').emit('state-update', adminView());
    const pub = publicState();
    const json = JSON.stringify(pub);
    if (json === lastPublicJson) return; // rien de visible n'a changé pour le public
    lastPublicJson = json;
    io.to('spectators').emit('state-update', pub);
}

const isStr = (max) => (v) => typeof v === 'string' && v.length <= max;
const isNum = (min, max) => (v) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const isBool = (v) => typeof v === 'boolean';
const isSafeUrl = (max) => (v) => isStr(max)(v) && !/^\s*(javascript|vbscript):/i.test(v);
// Une image en base64 alourdit chaque diffusion : tolérée jusqu'à 150 Ko, sinon passer par l'envoi de fichier.
const isMediaUrl = (v) => typeof v === 'string' && (v.startsWith('data:') ? v.length <= 150 * 1024 : isSafeUrl(2000)(v));
const MEDIA_MAX = 3 * 1024 * 1024; // tolère un logo en base64

const STATE_VALIDATORS = {
    logoUrl: isMediaUrl,
    connectLogoUrl: isMediaUrl,
    adminConnectLogoUrl: isMediaUrl,
    redirectionUrl: isSafeUrl(2000),
    logoBlur: isNum(0, 200),
    logoZoom: isNum(1, 1000),
    sequenceDelay: isNum(0, 600),
    logoVisible: isBool,
    bgAnimPersist: isBool,
    debug: isBool,
    logsEnabled: isBool,
    tagline: isStr(500),
    connectTagline: isStr(500),
    bgColor: isStr(64),
    bgAnim: (v) => isStr(64)(v) && /^[a-zA-Z0-9_-]*$/.test(v),
    finalScreen: (v) => v && typeof v === 'object' && isNum(0, 60)(v.delay) && ['title', 'btn1Label', 'btn2Label'].every(k => isStr(120)(v[k])) &&
        ['btn1Url', 'btn2Url'].every(k => isSafeUrl(2000)(v[k])),
    media: (v) => Array.isArray(v) && v.length <= 500 && v.every(m => m && typeof m === 'object' && isSafeUrl(2000)(m.url) && (m.name === undefined || isStr(300)(m.name))),
    mosaic: (v) => v && typeof v === 'object' && isBool(v.enabled) && Number.isInteger(v.rows) && v.rows >= 1 && v.rows <= 60 &&
        Number.isInteger(v.seats) && v.seats >= 1 && v.seats <= 120 && isBool(v.rowLetters) && isBool(v.seat1Left),
    activeRoutineIndex: (v) => Number.isInteger(Number(v)) && Number(v) >= 0,
    routines: (v) => Array.isArray(v) && v.length > 0 && v.length <= 200 &&
        v.every(r => r && typeof r === 'object' && Array.isArray(r.steps) && r.steps.length <= 500 &&
            r.steps.every(s => s && typeof s === 'object'))
};

// Ne garde que les clés connues et bien typées ; le reste est ignoré.
function sanitizeState(input) {
    const out = {};
    if (!input || typeof input !== 'object') return out;
    for (const [key, valid] of Object.entries(STATE_VALIDATORS)) {
        if (input[key] !== undefined && valid(input[key])) out[key] = input[key];
    }
    return out;
}

io.on('connection', (socket) => {
    console.log('Client connected:', socket.id);
    const ip = clientIp(socket.handshake.headers, socket.handshake.address);
    socket.data.isAdmin = false;
    socket.join('spectators');

    // Sync initial : vue publique uniquement
    socket.emit('state-update', publicState());

    const running = activeSequence();
    if (running) {
        socket.emit('start-sequence', running.payload);
        if (running.pausedAt) socket.emit('seq-pause', { at: running.pausedAt });
    }

    // Broadcast total connections
    updateConnectionCount();

    socket.on('sync-time', (clientTimestamp, callback) => {
        if (typeof callback === 'function') callback(Date.now());
    });

    // Authentification admin : PIN (première fois) ou jeton de session
    socket.on('admin-auth', (payload, callback) => {
        const reply = typeof callback === 'function' ? callback : () => { };
        const grant = (token) => {
            socket.data.isAdmin = true;
            socket.leave('spectators');
            socket.join('admins');
            updateConnectionCount();
            reply({ ok: true, token });
            socket.emit('state-update', adminView());
            socket.emit('ovh-status', ovhStatus);
            socket.emit('server-status', serverStatus());
            touchAwake();
        };

        if (payload && verifyAdminToken(payload.token)) return grant(payload.token);
        if (!payload || typeof payload.pin !== 'string') return reply({ ok: false, error: 'PIN requis.' });

        const locked = pinLockRemaining(ip);
        if (locked > 0) {
            return reply({ ok: false, error: `Trop d'essais. Réessayez dans ${Math.ceil(locked / 1000)} s.` });
        }
        if (payload.pin.length > 100 || !safeEqual(payload.pin, ADMIN_PIN)) {
            registerPinFailure(ip);
            console.warn(`[SECURITY] PIN admin incorrect depuis ${ip}`);
            return reply({ ok: false, error: 'PIN incorrect.' });
        }
        pinFailures.delete(ip);
        console.log(`[SERVER] Admin authentifié: ${socket.id}`);
        grant(createAdminToken());
    });

    // Tous les événements ci-dessous sont réservés aux admins authentifiés.
    const adminOn = (event, handler) => {
        socket.on(event, (...args) => {
            if (!socket.data.isAdmin) {
                console.warn(`[SECURITY] "${event}" refusé pour ${socket.id} (non authentifié)`);
                return;
            }
            touchAwake();
            handler(...args);
        });
    };

    // Mise à jour complète (Admin)
    adminOn('update-state', (newState, ack) => {
        const reply = typeof ack === 'function' ? ack : () => { };
        const clean = sanitizeState(newState);
        if (!clean.routines) {
            console.log("[SERVER] Tentative d'écrasement par un état vide ou invalide bloquée.");
            return reply({ ok: false, error: 'État invalide' });
        }
        if (JSON.stringify(clean.routines) !== JSON.stringify(state.routines)) snapshotRoutines(false);
        state = { ...state, ...clean };
        migrateAll();
        state.activeRoutineIndex = Number(state.activeRoutineIndex) || 0;
        if (state.activeRoutineIndex >= state.routines.length) state.activeRoutineIndex = 0;
        console.log(`[SERVER] État mis à jour par l'Admin. ActiveRoutine: ${state.activeRoutineIndex}`);
        saveState();
        broadcastState();
        reply({ ok: true });
    });

    // Geste 3 doigts : ouvre seulement la page admin, qui exige ensuite le PIN.
    socket.on('promote-to-admin', () => {
        socket.emit('admin-granted');
    });

    adminOn('admin-show-logo', () => {
        state.logoVisible = true;
        console.log("[SERVER] Show Logo triggered");
        broadcastState();
    });

    adminOn('admin-trigger', (data) => {
        const requested = data && Number(data.delay);
        const delaySec = Number.isFinite(requested) && requested >= 0 && requested <= 600 ? requested : state.sequenceDelay;
        const delayMs = delaySec * 1000;
        const targetTime = Date.now() + delayMs;
        const routine = state.routines[state.activeRoutineIndex];

        if (!routine) {
            console.error("[SERVER] Erreur: Routine active invalide au trigger.");
            return;
        }

        console.log(`[SERVER] Trigger routine: ${routine.name} dans ${delayMs}ms`);
        const payload = { targetTime: targetTime, routine: routine };
        const totalMs = planSteps(routine.steps).reduce((m, it) => Math.max(m, it.end), 0);
        currentSequence = { payload, endTime: targetTime + totalMs };
        io.emit('start-sequence', payload);
    });

    adminOn('admin-reset', () => {
        state.logoVisible = false;
        currentSequence = null;
        console.log("[SERVER] Reset triggered");
        saveState();
        io.emit('reset-sequence');
        broadcastState();
    });

    // 44 : pause, reprise et saut d'étape en direct
    adminOn('seq-pause', () => {
        const seq = activeSequence();
        if (!seq || seq.pausedAt) return;
        seq.pausedAt = Date.now();
        io.emit('seq-pause', { at: seq.pausedAt });
    });
    adminOn('seq-resume', () => {
        const seq = activeSequence();
        if (!seq || !seq.pausedAt) return;
        const shift = Date.now() - seq.pausedAt;
        seq.pausedAt = null;
        seq.payload.targetTime += shift;
        seq.endTime += shift;
        io.emit('seq-resume', { shift });
    });
    adminOn('seq-skip', () => {
        const seq = activeSequence();
        if (!seq) return;
        const elapsed = (seq.pausedAt || Date.now()) - seq.payload.targetTime;
        if (elapsed < 0) return;
        const items = planSteps(seq.payload.routine.steps);
        const nextStart = items.map(it => it.start).filter(x => x > elapsed + 50).sort((a, b) => a - b)[0];
        const target = nextStart !== undefined ? nextStart : items.reduce((m, it) => Math.max(m, it.end), 0);
        const remaining = target - elapsed;
        if (remaining <= 0) return;
        seq.payload.targetTime -= remaining;
        seq.endTime -= remaining;
        io.emit('seq-shift', { delta: remaining });
    });

    // 27 : STOP d'urgence, écran noir pour tout le monde
    adminOn('admin-stop', () => {
        currentSequence = null;
        console.log('[SERVER] STOP d\'urgence');
        io.emit('emergency-stop');
    });
    // 29 : restaurer une version de l'historique (l'état actuel est gardé avant)
    adminOn('restore-history', (idx, ack) => {
        const reply = typeof ack === 'function' ? ack : () => { };
        const h = Array.isArray(state.history) && state.history[Number(idx)];
        if (!h) return reply({ ok: false, error: 'Version introuvable' });
        const chosen = JSON.parse(JSON.stringify(h));
        snapshotRoutines(true);
        state.routines = chosen.routines;
        state.activeRoutineIndex = Math.min(chosen.activeRoutineIndex || 0, state.routines.length - 1);
        saveState();
        broadcastState();
        reply({ ok: true });
    });
    // 24 : mesure de latence pour l'écran de vérification
    socket.on('ping-check', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
    adminOn('server-status', () => socket.emit('server-status', serverStatus()));
    // 25 : téléphone prêt (a touché « Participer » : son débloqué, anti-veille actif)
    socket.on('ready', () => { if (!socket.data.isAdmin) { socket.data.ready = true; updateConnectionCount(); } });

    // Mosaïque : chaque téléphone indique sa place (rang, siège)
    socket.on('seat', (p) => {
        if (p === null) { socket.data.seat = null; return sendSeatMap(); }
        if (!p || !Number.isInteger(p.row) || !Number.isInteger(p.seat) || p.row < 1 || p.row > 60 || p.seat < 1 || p.seat > 120) return;
        socket.data.seat = { row: p.row, seat: p.seat };
        sendSeatMap();
    });
    adminOn('seat-map', () => sendSeatMap(true));

    socket.on('disconnect', () => {
        console.log('[SERVER] Client déconnecté:', socket.id);
        updateConnectionCount();
        if (socket.data.seat) sendSeatMap();
    });
});

// Places occupées, envoyées aux admins (regroupées toutes les 500 ms)
let seatMapTimer = null;
function sendSeatMap(now) {
    const emit = () => {
        seatMapTimer = null;
        const seats = [];
        for (const [, sock] of io.sockets.sockets) if (sock.data.seat && !sock.data.isAdmin) seats.push([sock.data.seat.row, sock.data.seat.seat]);
        io.to('admins').emit('seat-map', seats);
    };
    if (now) return emit();
    if (!seatMapTimer) seatMapTimer = setTimeout(emit, 500);
}

function updateConnectionCount() {
    let count = 0, ready = 0;
    for (const [, sock] of io.sockets.sockets) {
        if (sock.data.isAdmin) continue;
        count++;
        if (sock.data.ready) ready++;
    }
    console.log(`[SERVER] Spectateurs connectés: ${count} (prêts : ${ready})`);
    io.emit('spectator-count', { count, ready });
}

// --- 23 : empêcher Render de s'endormir pendant 6 h après le dernier geste admin
const AWAKE_HOURS = 6;
let awakeUntil = 0;
function touchAwake() { awakeUntil = Date.now() + AWAKE_HOURS * 3600 * 1000; }
function serverStatus() { return { awakeUntil, uptime: Math.round(process.uptime()), ovh: ovhStatus }; }
const SELF_URL = process.env.RENDER_EXTERNAL_URL || '';
setInterval(() => {
    if (!SELF_URL || Date.now() > awakeUntil) return;
    fetch(SELF_URL.replace(/\/$/, '') + '/healthz').catch(() => { });
}, 10 * 60 * 1000);

// Conversion des anciennes routines, une fois l'état chargé (la version d'avant reste dans l'historique)
setTimeout(() => {
    if ((state.routines || []).some(r => r && Array.isArray(r.steps) && r.steps.some(s => s && s.persist))) {
        snapshotRoutines(true);
        migrateAll();
        console.log('[SERVER] Routines converties au nouveau modèle (en même temps / retard).');
        saveState();
        broadcastState();
    }
}, 4000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Magic Server running on port ${PORT}`);
});
