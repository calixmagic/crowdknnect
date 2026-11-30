// Test automatique : 1 admin + 3 téléphones simulés.
// Lance un serveur de test (port 3999, état dans un fichier temporaire, sans OVH), puis vérifie :
// connexion, compteur « prêts », envoi de la séquence identique aux 3 téléphones, pause/reprise, STOP.
// Usage : npm test
const { spawn } = require('child_process');
const os = require('os'), path = require('path'), fs = require('fs');
const WebSocket = require('ws');

const PORT = 3999, PIN = 'test-pin-123';
const stateFile = path.join(os.tmpdir(), 'cc-test-state-' + Date.now() + '.json');
fs.copyFileSync(path.join(__dirname, '..', 'state.json'), stateFile);
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT, ADMIN_PIN: PIN, STATE_FILE: stateFile, OVH_SYNC_KEY: '', RENDER_EXTERNAL_URL: '' }, stdio: 'ignore'
});
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (ok, label) => { console.log((ok ? '  ✓ ' : '  ✗ ') + label); if (!ok) failures++; };

// Client socket.io minimal (protocole Engine.IO v4) au-dessus de WebSocket
function client(name) {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://localhost:${PORT}/socket.io/?EIO=4&transport=websocket`);
        const c = { name, events: [], acks: {}, ackId: 1 };
        c.emit = (ev, data, cb) => {
            if (cb) { const id = c.ackId++; c.acks[id] = cb; ws.send('42' + id + JSON.stringify([ev, data])); }
            else ws.send('42' + JSON.stringify(data === undefined ? [ev] : [ev, data]));
        };
        c.close = () => ws.close();
        c.last = (ev) => [...c.events].reverse().find(e => e.ev === ev);
        ws.on('message', (buf) => {
            const m = buf.toString();
            if (m === '2') return ws.send('3');
            if (m[0] === '0') return ws.send('40');
            if (m.startsWith('40')) return resolve(c);
            const ack = m.match(/^43(\d+)(.*)$/);
            if (ack) { const cb = c.acks[ack[1]]; if (cb) cb(...JSON.parse(ack[2])); return; }
            if (m.startsWith('42')) { const [ev, data] = JSON.parse(m.slice(2)); c.events.push({ ev, data, at: Date.now() }); }
        });
        ws.on('error', reject);
    });
}

(async () => {
    try {
        for (let i = 0; i < 40; i++) { try { await client('probe').then(c => c.close()); break; } catch (e) { await wait(250); } }
        console.log('Test CrowdConnect : 1 admin + 3 téléphones');
        const phones = await Promise.all([1, 2, 3].map(i => client('tel' + i)));
        const admin = await client('admin');
        const auth = await new Promise(r => admin.emit('admin-auth', { pin: PIN }, r));
        check(auth && auth.ok, 'Admin connecté avec le PIN');
        const bad = await client('intrus');
        const refused = await new Promise(r => bad.emit('admin-auth', { pin: 'mauvais' }, r));
        check(refused && !refused.ok, 'Mauvais PIN refusé');
        bad.close();

        phones.forEach(p => p.emit('ready'));
        await wait(400);
        const count = admin.last('spectator-count');
        check(count && count.data.count === 3 && count.data.ready === 3, `Compteur : ${count && count.data.count} connectés, ${count && count.data.ready} prêts (attendu 3 / 3)`);
        check(phones.every(p => p.last('state-update') && !('routines' in p.last('state-update').data)), 'Les téléphones ne reçoivent pas les routines avant le GO');

        admin.emit('admin-trigger', { delay: 1 });
        await wait(500);
        const seqs = phones.map(p => p.last('start-sequence'));
        check(seqs.every(Boolean), 'Les 3 téléphones ont reçu la séquence');
        const targets = new Set(seqs.map(s => s && s.data.targetTime));
        check(targets.size === 1, 'Même heure de départ pour les 3 téléphones');
        const spread = Math.max(...seqs.map(s => s.at)) - Math.min(...seqs.map(s => s.at));
        check(spread < 200, `Écart de réception entre téléphones : ${spread} ms`);

        admin.emit('seq-pause'); await wait(300);
        check(phones.every(p => p.last('seq-pause')), 'Pause reçue par les 3 téléphones');
        await wait(500);
        admin.emit('seq-resume'); await wait(300);
        const shifts = phones.map(p => p.last('seq-resume') && p.last('seq-resume').data.shift);
        check(shifts.every(x => x >= 700), `Reprise reçue avec le bon décalage (${shifts[0]} ms)`);

        const late = await client('retardataire'); await wait(400);
        check(!!late.last('start-sequence'), 'Un téléphone qui arrive en cours de show reçoit la séquence');
        late.close();

        admin.emit('admin-stop'); await wait(300);
        check(phones.every(p => p.last('emergency-stop')), 'STOP reçu par les 3 téléphones');
        admin.emit('admin-reset'); await wait(300);
        check(phones.every(p => p.last('reset-sequence')), 'Remise à zéro reçue');

        [...phones, admin].forEach(c => c.close());
    } catch (e) { console.error('Erreur du test :', e); failures++; }
    srv.kill();
    fs.rmSync(stateFile, { force: true });
    console.log(failures ? `\n${failures} échec(s)` : '\nTout est OK');
    process.exit(failures ? 1 : 0);
})();
