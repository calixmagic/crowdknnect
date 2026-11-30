// CrowdConnect : code de admin.html (sorti de la page pour être mis en cache)
        const socket = io();

        // =====================================================================
        // LOT 3 : sauvegarde automatique, onglets, télécommande, réglages faciles
        // =====================================================================

        // --- Messages discrets (remplacent alert / prompt) ---
        function notify(msg, kind) {
            let box = document.getElementById('toast-box');
            if (!box) { box = document.createElement('div'); box.id = 'toast-box'; document.body.appendChild(box); }
            const t = document.createElement('div');
            t.className = 'toast ' + (kind || '');
            t.textContent = msg;
            box.appendChild(t);
            setTimeout(() => t.remove(), kind === 'error' ? 6000 : 3500);
        }

        function askText(title, defaultValue) {
            return new Promise(resolve => {
                let modal = document.getElementById('ask-modal');
                if (!modal) {
                    modal = document.createElement('div');
                    modal.id = 'ask-modal';
                    modal.innerHTML = '<form><h3></h3><input type="text" autocomplete="off"><div class="ask-actions">' +
                        '<button type="button" class="btn btn-secondary" data-act="cancel">Annuler</button>' +
                        '<button type="submit" class="btn" style="background:#34c759;">OK</button></div></form>';
                    document.body.appendChild(modal);
                }
                const form = modal.querySelector('form');
                const input = modal.querySelector('input');
                modal.querySelector('h3').textContent = title;
                input.value = defaultValue || '';
                const close = (val) => { modal.classList.remove('open'); form.onsubmit = null; modal.onclick = null; resolve(val); };
                form.onsubmit = (e) => { e.preventDefault(); close(input.value.trim() || null); };
                modal.onclick = (e) => { if (e.target === modal || e.target.dataset.act === 'cancel') close(null); };
                modal.classList.add('open');
                setTimeout(() => { input.focus(); input.select(); }, 50);
            });
        }

        // --- Sauvegarde automatique ---
        let saveTimer = null;
        let saveSeq = 0;

        function setSaveStatus(kind, text) {
            const el = document.getElementById('save-status');
            if (!el) return;
            el.className = 'save-status ' + kind;
            el.textContent = text;
        }

        // Lit les réglages globaux affichés dans le panneau et les range dans state.
        function collectGlobalFields() {
            const val = (id) => { const el = document.getElementById(id); return el ? el.value : undefined; };
            state.sequenceDelay = parseFloat(val('delay-input')) || 2;
            state.logoZoom = parseInt(val('zoom-range')) || 100;
            state.logoBlur = parseInt(val('blur-range')) || 0;
            state.logoUrl = val('logo-url-input') || '';
            state.connectLogoUrl = val('connect-logo-url-input') || '';
            state.adminConnectLogoUrl = val('admin-connect-logo-url-input') || '';
            state.redirectionUrl = val('redir-url-input') || '';
            state.connectTagline = val('connect-tagline-input') || '';
            state.tagline = val('tagline-input') || '';
            state.bgColor = val('bg-color-input') || '#000';
            state.bgAnim = val('bg-anim-select') || '';
            const persist = document.getElementById('bg-anim-persist-toggle');
            if (persist) state.bgAnimPersist = persist.checked;
            if (document.getElementById('final-delay')) state.finalScreen = {
                delay: Math.min(60, Math.max(0, parseFloat(val('final-delay')) || 0)),
                title: (val('final-title-input') || '').slice(0, 120),
                btn1Label: (val('final-btn1-label') || '').slice(0, 120), btn1Url: (val('final-btn1-url') || '').trim(),
                btn2Label: (val('final-btn2-label') || '').slice(0, 120), btn2Url: (val('final-btn2-url') || '').trim()
            };
            const mEl = document.getElementById('mosaic-enabled');
            if (mEl) state.mosaic = {
                enabled: mEl.checked,
                rows: Math.min(60, Math.max(1, parseInt(val('mosaic-rows')) || 10)),
                seats: Math.min(120, Math.max(1, parseInt(val('mosaic-seats')) || 20)),
                rowLetters: document.getElementById('mosaic-letters').checked,
                seat1Left: document.getElementById('mosaic-left').checked
            };
        }

        function pushState() {
            clearTimeout(saveTimer);
            if (!state.routines || state.routines.length === 0) { setSaveStatus('error', '⚠ Aucune routine'); return; }
            if (!state.routines[state.activeRoutineIndex]) state.activeRoutineIndex = 0;
            collectGlobalFields();
            recordUndo();
            const seq = ++saveSeq;
            let answered = false;
            setSaveStatus('pending', 'Enregistrement…');
            const timer = setTimeout(() => {
                if (!answered && seq === saveSeq) setSaveStatus('error', '⚠ Non enregistré');
            }, 4000);
            socket.emit('update-state', state, (res) => {
                answered = true;
                clearTimeout(timer);
                if (seq !== saveSeq) return;
                if (res && res.ok) setSaveStatus('ok', '✓ Enregistré');
                else setSaveStatus('error', '⚠ Refusé : ' + ((res && res.error) || 'erreur'));
            });
        }

        function scheduleSave(delay) {
            setSaveStatus('pending', 'Enregistrement…');
            clearTimeout(saveTimer);
            saveTimer = setTimeout(pushState, delay === undefined ? 350 : delay);
        }

        // Appelées par d'anciens morceaux du code mais jamais définies (le glisser-déposer et les thèmes plantaient).
        function syncState() { scheduleSave(0); }
        function updateSettingsUI() { updateUI(); }

        // Tout champ des réglages globaux s'enregistre seul dès qu'on le quitte.
        const AUTOSAVE_FIELDS = ['final-delay', 'final-title-input', 'final-btn1-label', 'final-btn1-url', 'final-btn2-label', 'final-btn2-url', 'mosaic-enabled', 'mosaic-rows', 'mosaic-seats', 'mosaic-letters', 'mosaic-left', 'delay-input', 'zoom-range', 'blur-range', 'logo-url-input', 'connect-logo-url-input',
            'admin-connect-logo-url-input', 'redir-url-input', 'connect-tagline-input', 'tagline-input',
            'bg-color-input', 'bg-anim-select', 'bg-anim-persist-toggle'];
        document.addEventListener('DOMContentLoaded', () => {
            AUTOSAVE_FIELDS.forEach(id => {
                const el = document.getElementById(id);
                if (el) el.addEventListener('change', () => scheduleSave());
            });
            document.querySelectorAll('#panel-tabs .tab').forEach(btn => btn.addEventListener('click', () => showTab(btn.dataset.tab)));
            let saved = 'show';
            try { saved = localStorage.getItem('ccAdminTab') || 'show'; } catch (e) { }
            showTab(saved);
        });

        // --- Onglets ---
        function showTab(name) {
            const tabs = document.querySelectorAll('#panel-tabs .tab');
            if (![...tabs].some(t => t.dataset.tab === name)) name = 'show';
            tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === name));
            document.querySelectorAll('#settings-panel .tab-pane').forEach(p => p.classList.toggle('active', p.dataset.tab === name));
            try { localStorage.setItem('ccAdminTab', name); } catch (e) { }
        }

        // --- Durées en secondes (curseur + boutons ±0,5 s), stockées en ms ---
        function fmtSec(s) { return String(Math.round(s * 10) / 10).replace('.', ','); }

        function durationControl(id, ms) {
            const s = Math.max(0, (parseInt(ms) || 0) / 1000);
            return `<div class="dur-ctl">
                <button type="button" class="dur-btn" onclick="nudgeDur('${id}', -0.5)" aria-label="Moins 0,5 seconde">−</button>
                <input type="range" id="${id}-range" min="0" max="30" step="0.5" value="${Math.min(30, s)}" oninput="setDur('${id}', this.value, false)" aria-label="Durée">
                <button type="button" class="dur-btn" onclick="nudgeDur('${id}', 0.5)" aria-label="Plus 0,5 seconde">+</button>
                <input type="number" class="dur-num" id="${id}-sec" min="0" step="0.5" value="${s}" onchange="setDur('${id}', this.value, false)" aria-label="Durée en secondes">
                <span class="dur-unit">s</span>
                <input type="hidden" id="${id}" value="${Math.round(s * 1000)}">
            </div>`;
        }

        function setDur(id, seconds, fire) {
            let s = Math.max(0, Math.round((parseFloat(String(seconds).replace(',', '.')) || 0) * 2) / 2);
            const hidden = document.getElementById(id);
            if (!hidden) return;
            hidden.value = Math.round(s * 1000);
            const range = document.getElementById(id + '-range');
            const num = document.getElementById(id + '-sec');
            if (range) range.value = Math.min(30, s);
            if (num && document.activeElement !== num) num.value = s;
            if (fire) hidden.dispatchEvent(new Event('change', { bubbles: true }));
        }

        function nudgeDur(id, delta) {
            const hidden = document.getElementById(id);
            if (!hidden) return;
            setDur(id, (parseInt(hidden.value) || 0) / 1000 + delta, true);
            if (navigator.vibrate) navigator.vibrate(10);
        }

        // --- Sélecteur visuel de carte (les 10 s'appellent "T" sur le disque : TS.webp) ---
        const CARD_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
        const CARD_SUITS = [['S', '♠'], ['H', '♥'], ['D', '♦'], ['C', '♣']];

        function cardCodeOf(value) {
            return String(value || '').replace(/^cards\//, '').replace(/\.(jpg|webp)$/i, '').replace(/^10/, 'T').toUpperCase();
        }
        function cardLabel(code) {
            const suit = CARD_SUITS.find(s => s[0] === code.slice(-1));
            const rank = code.slice(0, -1);
            return (rank === 'T' ? '10' : rank) + (suit ? suit[1] : '');
        }

        // mode "code" → valeur "KH" (révélation) ; mode "path" → valeur "cards/KH.webp" (CardFlip)
        function cardPicker(id, value, mode, fallback) {
            let code = cardCodeOf(value);
            if (!/^[A2-9TJQK][SHDC]$/.test(code)) code = fallback;
            const stored = mode === 'path' ? `cards/${code}.webp` : code;
            const rows = CARD_SUITS.map(([suit, sym]) => `<div class="card-row">` + CARD_RANKS.map(rank => {
                const c = rank + suit;
                const red = (suit === 'H' || suit === 'D') ? ' red' : '';
                return `<button type="button" class="card-cell${red}${c === code ? ' sel' : ''}" data-code="${c}" onclick="pickCard('${id}', '${c}', '${mode}')">${rank === 'T' ? '10' : rank}${sym}</button>`;
            }).join('') + `</div>`).join('');
            return `<div class="card-picker" id="${id}-picker">
                <div class="card-picker-head"><img id="${id}-img" src="cards/${code}.webp" alt=""><b id="${id}-label">${cardLabel(code)}</b></div>
                ${rows}
                <input type="hidden" id="${id}" value="${stored}">
            </div>`;
        }

        function pickCard(id, code, mode) {
            const hidden = document.getElementById(id);
            if (!hidden) return;
            hidden.value = mode === 'path' ? `cards/${code}.webp` : code;
            document.querySelectorAll(`#${id}-picker .card-cell`).forEach(b => b.classList.toggle('sel', b.dataset.code === code));
            document.getElementById(id + '-img').src = `cards/${code}.webp`;
            document.getElementById(id + '-label').textContent = cardLabel(code);
            if (navigator.vibrate) navigator.vibrate(10);
            hidden.dispatchEvent(new Event('change', { bubbles: true }));
        }

        // --- Télécommande (onglet Show) ---

        // ===================== LOT 4 : frise visuelle (34) + galerie d'effets (37) =====================
        const STEP_ICONS = { emojis: '🃏', blackout: '⬛', flash: '⚡', torch: '🔦', spotlight: '🔦', scratch: '🪙', blow: '🌬️', typing: '⌨️', shatter: '🔨', iris: '👁️‍🗨️', shuffle: '🔀', reveal: '🎴', revealImage: '🖼️', video: '🎬', words: '🔤', lottie: '🎆', arrow: '⬇', heart: '❤️', countdown: '🔢', dice: '🎲', rippleFromLogo: '〰️', audio: '🔊', text: '📝', pulse: '💓', spiral: '🌀', color: '🎨', number: '🔢', breathing: '🫁', glitch: '⚡', ripple: '〰️', zoom: '🔍', shake: '📣', fade: '🌫️', pause: '⏸', cardFlip: '🎴', slot: '🎰', pinpoint: '🎯', unlock: '🔓', mirror: '🪞', wave: '🌊', sparkle: '✨', fire: '🔥', beat: '🎵', silence: '🔇', staticNoise: '📻', eye: '👁️', puzzle: '🧩', mask: '🎭', crystal: '🔮', snapshot: '📸', starfield: '🌟', 'kinetic-text': '🔠', 'invert-flash': '🦓', 'smoke': '💨', 'word-shuffle': '🌪️', stop: '⏹', mosaic: '🧩' };
        const TL_COLORS = { audio: '#34c759', video: '#ff453a', blackout: '#3a3a3c', torch: '#e5e5ea', flash: '#e5e5ea', heartbeat: '#ff2d55',
            shatter: '#af52de', typing: '#ff9f0a', words: '#ff9f0a', reveal: '#ff9f0a', cardFlip: '#ff9f0a', shuffle: '#ff9f0a', iris: '#5e5ce6',
            blow: '#32ade6', scratch: '#8e8e93', spotlight: '#8e8e93', color: '#ffcc00', text: '#64d2ff', 'kinetic-text': '#64d2ff', 'word-shuffle': '#64d2ff',
            pause: '#48484a', stop: '#48484a' };
        const TL_SNAP = 500, TL_MIN = 500, TL_MAX = 120000;

        // Frise : chaque étape à sa vraie place dans le temps, sur 3 lignes au plus (effets simultanés)
        function timelineLayout(routine) {
            const steps = routine.steps || [];
            const shown = steps.map((s, i) => ({ s, i })).filter(x => x.s.active);
            const items = CCEngine.plan(shown.map(x => x.s));
            const total = Math.max(1, CCEngine.planTotal(items));
            const lanes = [];
            const out = items.map((it, k) => {
                const vis = Math.max(it.end, it.start + total * 0.02);
                let lane = lanes.findIndex(endT => endT <= it.start + 1);
                if (lane === -1) { lane = lanes.length; lanes.push(0); }
                lanes[lane] = vis;
                return { idx: shown[k].i, step: it.step, start: it.start, end: it.end, lane };
            });
            const warnings = [];
            out.forEach(a => {
                const together = out.filter(b => b.start < Math.max(a.end, a.start + 1) && a.start < Math.max(b.end, b.start + 1));
                if (together.length > 3) warnings.push(`Plus de 3 effets en même temps vers ${fmtSec(a.start / 1000)} s : le téléphone peut ralentir.`);
                const same = together.find(b => b !== a && b.step.type === a.step.type && b.idx > a.idx);
                if (same) warnings.push(`« ${stepName(a.step.type)} » joué deux fois en même temps : le second remplace le premier.`);
            });
            return { out, total, lanes: Math.max(1, lanes.length), warnings: [...new Set(warnings)].slice(0, 3) };
        }
        function renderTimeline(routine) {
            const el = document.getElementById('routine-timeline');
            if (!el) return;
            const steps = routine.steps || [];
            if (!steps.length) { el.style.display = 'none'; return; }
            const L = timelineLayout(routine);
            el.style.display = 'block';
            const laneH = 50;
            el.innerHTML = `<div class="tl-head"><span>Frise · touche un bloc pour le régler, glisse-le pour le déplacer, tire son bord droit pour changer sa durée</span><b>${fmtSec(L.total / 1000)} s</b></div>
                ${L.warnings.map(w => `<div class="tl-warn">⚠ ${w}</div>`).join('')}
                <div class="tl-track" id="tl-track" style="height:${L.lanes * laneH + 6}px">${L.out.map(b => {
                    const d = b.end - b.start;
                    return `<div class="tl-block${d === 0 ? ' instant' : ''}" data-idx="${b.idx}" style="left:min(calc(${b.start / L.total * 100}% + 3px), calc(100% - 33px));width:${d === 0 ? '30px' : `calc(${d / L.total * 100}% - 2px)`};top:${3 + b.lane * laneH}px;height:${laneH - 4}px;background:${TL_COLORS[b.step.type] || '#0a84ff'}" title="${stepName(b.step.type)} · ${fmtSec(d / 1000)} s">
                        <span class="tl-ico">${STEP_ICONS[b.step.type] || '▶'}</span><span class="tl-dur">${d === 0 ? '0' : fmtSec(d / 1000)}</span>${d > 0 ? '<span class="tl-grip" aria-label="Changer la durée"></span>' : ''}</div>`;
                }).join('')}<div class="tl-playhead" id="tl-playhead"></div></div>`;
            bindTimeline(el.querySelector('.tl-track'));
        }

        function bindTimeline(track) {
            let drag = null;
            track.addEventListener('pointerdown', (e) => {
                const block = e.target.closest('.tl-block');
                if (!block) return;
                const idx = +block.dataset.idx;
                const step = state.routines[state.activeRoutineIndex].steps[idx];
                drag = { idx, block, step, x0: e.clientX, mode: e.target.classList.contains('tl-grip') ? 'resize' : 'pending',
                    dur0: Math.max(TL_MIN, parseInt(step.duration) || 0), pxPerMs: block.offsetWidth / Math.max(TL_MIN, parseInt(step.duration) || 0) };
                track.setPointerCapture(e.pointerId);
                if (drag.mode === 'resize') { block.classList.add('resizing'); e.preventDefault(); }
            });
            track.addEventListener('pointermove', (e) => {
                if (!drag) return;
                const dx = e.clientX - drag.x0;
                if (drag.mode === 'resize') {
                    let d = Math.round((drag.dur0 + dx / drag.pxPerMs) / TL_SNAP) * TL_SNAP;
                    d = Math.min(TL_MAX, Math.max(TL_MIN, d));
                    drag.newDur = d;
                    drag.block.style.width = Math.max(30, d * drag.pxPerMs) + 'px';
                    drag.block.querySelector('.tl-dur').textContent = fmtSec(d / 1000);
                    return;
                }
                if (drag.mode === 'pending' && Math.abs(dx) > 8) { drag.mode = 'move'; drag.block.classList.add('dragging'); }
                if (drag.mode === 'move') {
                    drag.block.style.transform = `translateX(${dx}px)`;
                    const blocks = [...track.querySelectorAll('.tl-block')];
                    // Nouvelle place = nombre d'autres blocs dont le milieu est à gauche du doigt
                    const others = blocks.filter((b, i) => i !== drag.idx);
                    const target = others.filter(b => { const r = b.getBoundingClientRect(); return e.clientX > r.left + r.width / 2; }).length;
                    drag.target = target;
                    others.forEach((b, i) => b.classList.toggle('drop-here', i === target));
                    if (target >= others.length && others.length) others[others.length - 1].classList.add('drop-after');
                    else others.forEach(b => b.classList.remove('drop-after'));
                }
            });
            const end = () => {
                if (!drag) return;
                const d = drag; drag = null;
                const steps = state.routines[state.activeRoutineIndex].steps;
                if (d.mode === 'resize') {
                    if (d.newDur && d.newDur !== (parseInt(d.step.duration) || 0)) {
                        d.step.duration = d.newDur;
                        scheduleSave(0);
                    }
                    renderSteps();
                } else if (d.mode === 'move') {
                    if (d.target !== undefined && d.target !== d.idx) {
                        const [moved] = steps.splice(d.idx, 1);
                        steps.splice(d.target, 0, moved);
                        scheduleSave(0);
                        notify('Étape déplacée');
                    }
                    renderSteps();
                } else {
                    editStep(d.idx);
                    const item = document.querySelector(`#steps-list .step-item[data-idx="${d.idx}"]`);
                    if (item) item.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
            };
            track.addEventListener('pointerup', end);
            track.addEventListener('pointercancel', () => { drag = null; renderSteps(); });
        }

        // Curseur de lecture sur la frise pendant une séquence de la routine affichée
        function updatePlayhead() {
            const ph = document.getElementById('tl-playhead');
            const track = document.getElementById('tl-track');
            if (!ph || !track) return;
            const routine = state.routines && state.routines[state.activeRoutineIndex];
            const elapsed = currentRun ? runNow() - currentRun.targetTime : -1;
            if (!routine || !currentRun || currentRun.routine.name !== routine.name || elapsed < 0) { ph.style.display = 'none'; return; }
            const total = CCEngine.planTotal(CCEngine.plan(routine.steps.filter(s => s.active)));
            if (elapsed > total) { ph.style.display = 'none'; return; }
            ph.style.left = (3 + (track.clientWidth - 6) * elapsed / total) + 'px';
            ph.style.display = 'block';
        }

        // ---- Galerie d'effets ----
        // [type, nom, famille, à renseigner]
        const EFFECTS = [
            ['shuffle', 'Mélange de cartes', 'Cartes', ''], ['reveal', 'Révélation de carte', 'Cartes', 'Carte (ex : KH, AS)'],
            ['cardFlip', 'Carte qui se retourne', 'Cartes', 'Carte'], ['revealImage', 'Révélation d\'image', 'Cartes', 'URL image'],
            ['emojis', 'Emojis', 'Cartes', ''], ['dice', 'Dé', 'Cartes', ''],
            ['text', 'Texte', 'Texte', 'Texte à afficher'], ['kinetic-text', 'Texte animé', 'Texte', 'Mot / texte rebondissant'],
            ['word-shuffle', 'Mots rapides', 'Texte', 'Mots séparés par des virgules'], ['words', 'Mots', 'Texte', 'Mot final'],
            ['typing', 'Machine à écrire (haptique)', 'Texte', ''], ['glitch', 'Glitch', 'Texte', 'Message glitch'],
            ['number', 'Nombre', 'Texte', 'Nombre final'], ['countdown', 'Compte à rebours', 'Texte', 'Départ (ex : 3)'],
            ['slot', 'Machine à sous', 'Texte', 'Résultat (⭐⭐⭐)'],
            ['blackout', 'Écran noir', 'Lumière', ''], ['torch', 'Lampe torche (écran blanc)', 'Lumière', ''],
            ['flash', 'Flash', 'Lumière', ''], ['invert-flash', 'Flash négatif', 'Lumière', ''], ['color', 'Couleur', 'Lumière', 'Code couleur (#ff0000)'],
            ['fade', 'Fondu', 'Lumière', ''], ['iris', 'Iris (transition)', 'Lumière', ''], ['pulse', 'Pulsation', 'Lumière', ''],
            ['breathing', 'Respiration', 'Lumière', ''], ['beat', 'Battement', 'Lumière', ''],
            ['spotlight', 'Spotlight (au doigt)', 'Interaction', ''], ['scratch', 'Carte à gratter', 'Interaction', ''],
            ['mosaic', 'Mosaïque géante (places)', 'Interaction', 'Image : envoyez-la dans le réglage de l\'étape'], ['blow', 'Souffle (micro)', 'Interaction', ''], ['pinpoint', 'Cible', 'Interaction', 'X,Y (ex : 50,50)'], ['unlock', 'Déverrouillage', 'Interaction', ''],
            ['spiral', 'Spirale', 'Ambiance', ''], ['ripple', 'Onde', 'Ambiance', ''], ['rippleFromLogo', 'Onde depuis le logo', 'Ambiance', ''],
            ['wave', 'Vague', 'Ambiance', ''], ['sparkle', 'Étincelles', 'Ambiance', ''], ['fire', 'Feu', 'Ambiance', ''],
            ['smoke', 'Fumée', 'Ambiance', ''], ['starfield', 'Étoiles', 'Ambiance', ''], ['staticNoise', 'Neige TV', 'Ambiance', ''],
            ['zoom', 'Zoom', 'Ambiance', ''], ['shake', 'Secousse', 'Ambiance', ''], ['mirror', 'Miroir', 'Ambiance', ''],
            ['shatter', 'Verre brisé', 'Ambiance', ''], ['crystal', 'Boule de cristal', 'Ambiance', ''], ['eye', 'Œil', 'Ambiance', ''],
            ['mask', 'Masque', 'Ambiance', ''], ['puzzle', 'Puzzle', 'Ambiance', ''], ['heart', 'Cœur', 'Ambiance', ''],
            ['snapshot', 'Photo', 'Ambiance', ''], ['arrow', 'Flèche', 'Ambiance', ''],
            ['audio', 'Son', 'Son et vidéo', 'URL audio (audio/fichier.mp3)'], ['video', 'Vidéo', 'Son et vidéo', 'URL vidéo (videos/fichier.mp4)'],
            ['heartbeat', 'Battement de cœur (haptique)', 'Son et vidéo', ''], ['silence', 'Silence', 'Son et vidéo', ''],
            ['pause', 'Pause', 'Contrôle', ''], ['stop', 'Stop (efface l\'écran)', 'Contrôle', '']
        ];
        const EFFECT_SAMPLE = { reveal: 'AS', cardFlip: 'cards/AS.webp', text: 'Bonjour', 'kinetic-text': 'MAGIE', words: 'MAGIE',
            'word-shuffle': 'Synergie,Croissance,Innovation,Leadership', glitch: 'MAGIE', number: '7', countdown: '3', slot: '⭐⭐⭐', color: '#a3195b' };
        let galleryPick = null, galleryFamily = 'Tous';
        const EFFECT_NAMES = Object.fromEntries(EFFECTS.map(e => [e[0], e[1]]));
        function stepName(type) { return EFFECT_NAMES[type] || type; }

        function openEffectGallery() {
            let m = document.getElementById('fx-gallery');
            if (!m) {
                m = document.createElement('div');
                m.id = 'fx-gallery';
                m.innerHTML = `<div class="fx-box" role="dialog" aria-label="Choisir un effet">
                    <div class="fx-top"><input id="fx-search" type="search" placeholder="Rechercher un effet…" autocomplete="off">
                        <button type="button" class="fx-close" onclick="closeEffectGallery()" aria-label="Fermer">×</button></div>
                    <div class="fx-fams" id="fx-fams"></div>
                    <div class="fx-body"><div class="fx-grid" id="fx-grid"></div>
                        <div class="fx-side"><div class="fx-phone"><iframe id="fx-frame" title="Aperçu" src="/?apercu"></iframe></div>
                            <div id="fx-info" class="fx-info">Touche un effet pour le voir.</div>
                            <button type="button" id="fx-use" class="fx-use" disabled onclick="useEffect()">Utiliser cet effet</button></div></div></div>`;
                document.body.appendChild(m);
                m.addEventListener('click', (e) => { if (e.target === m) closeEffectGallery(); });
                document.getElementById('fx-search').addEventListener('input', renderEffectGrid);
                window.addEventListener('message', (e) => { if (e.origin === location.origin && e.data && e.data.apercuReady && galleryPick) sendPreview(galleryPick); });
            }
            const cur = document.getElementById('new-step-type');
            galleryPick = cur ? cur.value : null;
            document.getElementById('fx-search').value = '';
            m.classList.add('open');
            renderEffectGrid();
            if (galleryPick) pickEffect(galleryPick);
        }
        function closeEffectGallery() {
            const m = document.getElementById('fx-gallery');
            if (!m) return;
            m.classList.remove('open');
            const f = document.getElementById('fx-frame');
            if (f && f.contentWindow) f.contentWindow.postMessage({ apercuStep: null }, location.origin);
        }
        function renderEffectGrid() {
            const q = (document.getElementById('fx-search').value || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
            const fams = ['Tous', ...new Set(EFFECTS.map(e => e[2]))];
            document.getElementById('fx-fams').innerHTML = fams.map(f => `<button type="button" class="fx-fam${f === galleryFamily ? ' on' : ''}" onclick="galleryFamily='${f}';renderEffectGrid()">${f}</button>`).join('');
            const list = EFFECTS.filter(e => (galleryFamily === 'Tous' || e[2] === galleryFamily) &&
                (!q || (e[0] + ' ' + e[1] + ' ' + e[2]).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q)));
            document.getElementById('fx-grid').innerHTML = list.length ? list.map(e => `<button type="button" class="fx-tile${e[0] === galleryPick ? ' sel' : ''}" data-type="${e[0]}" onclick="pickEffect('${e[0]}')">
                <span class="fx-ico">${STEP_ICONS[e[0]] || '▶'}</span><span class="fx-name">${e[1]}</span></button>`).join('') : '<p class="fx-empty">Aucun effet ne correspond.</p>';
        }
        function sendPreview(type) {
            const f = document.getElementById('fx-frame');
            if (!f || !f.contentWindow) return;
            const step = { type, duration: 3000 };
            if (EFFECT_SAMPLE[type]) step.value = EFFECT_SAMPLE[type];
            f.contentWindow.postMessage({ apercuStep: step }, location.origin);
        }
        function pickEffect(type) {
            galleryPick = type;
            const e = EFFECTS.find(x => x[0] === type);
            document.querySelectorAll('#fx-grid .fx-tile').forEach(t => t.classList.toggle('sel', t.dataset.type === type));
            document.getElementById('fx-info').innerHTML = e ? `<b>${STEP_ICONS[type] || ''} ${e[1]}</b>${e[3] ? '<br><small>À renseigner : ' + e[3] + '</small>' : ''}${['audio', 'video', 'revealImage'].includes(type) ? '<br><small>L\'aperçu a besoin d\'un fichier : il reste vide ici.</small>' : ''}` : type;
            document.getElementById('fx-use').disabled = false;
            sendPreview(type);
        }
        function useEffect() {
            if (!galleryPick) return;
            const sel = document.getElementById('new-step-type');
            if (sel) { sel.value = galleryPick; updateNewStepPlaceholder(); }
            const e = EFFECTS.find(x => x[0] === galleryPick);
            const btn = document.getElementById('new-step-pick');
            if (btn) btn.innerHTML = `${STEP_ICONS[galleryPick] || ''} ${e ? e[1] : galleryPick} <small>· changer</small>`;
            closeEffectGallery();
            const v = document.getElementById('new-step-value');
            if (v && e && e[3]) v.focus();
        }


        // Voir derrière le panneau pendant un réglage (zoom, flou, animation de fond…)
        let peekTimer = null;
        function peek(el, ms, done) {
            const panel = document.getElementById('settings-panel');
            const row = el.closest('.row') || el.parentElement;
            document.querySelectorAll('.peek-keep').forEach(r => r.classList.remove('peek-keep'));
            row.classList.add('peek-keep');
            panel.classList.add('peek');
            clearTimeout(peekTimer);
            if (ms) peekTimer = setTimeout(() => { unpeek(); if (done) done(); }, ms);
        }
        function unpeek() {
            clearTimeout(peekTimer);
            document.getElementById('settings-panel').classList.remove('peek');
            document.querySelectorAll('.peek-keep').forEach(r => r.classList.remove('peek-keep'));
        }
        document.addEventListener('DOMContentLoaded', () => {
            document.querySelectorAll('#settings-panel input[type=range]').forEach(r => {
                r.addEventListener('pointerdown', () => peek(r));
                r.addEventListener('touchstart', () => peek(r), { passive: true });
                const off = () => { clearTimeout(peekTimer); peekTimer = setTimeout(unpeek, 700); };
                r.addEventListener('pointerup', off);
                r.addEventListener('touchend', off);
                r.addEventListener('change', off);
            });
        });


        // ===================== Mosaïque : aperçu des places =====================
        let seatMap = [];
        socket.on('seat-map', (seats) => { seatMap = Array.isArray(seats) ? seats : []; drawMosaicPreview(); });
        socket.on('state-update', () => { if (adminToken) socket.emit('seat-map'); });
        let mosaicImgCache = { url: null, img: null };
        function mosaicImageUrl() {
            const r = state.routines && state.routines[state.activeRoutineIndex];
            const st = r && r.steps.find(s => s.type === 'mosaic' && s.value);
            return st ? st.value : '';
        }
        function drawMosaicPreview() {
            const c = document.getElementById('mosaic-canvas');
            if (!c) return;
            const m = state.mosaic || { rows: 10, seats: 20, seat1Left: false };
            const cell = Math.max(4, Math.floor(300 / Math.max(m.seats, m.rows)));
            c.width = m.seats * cell; c.height = m.rows * cell;
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#111'; ctx.fillRect(0, 0, c.width, c.height);
            const url = mosaicImageUrl();
            const paintSeats = () => {
                ctx.fillStyle = '#fff';
                seatMap.forEach(([row, seat]) => {
                    if (row > m.rows || seat > m.seats) return;
                    const x = (m.seat1Left ? seat - 1 : m.seats - seat) * cell, y = (m.rows - row) * cell;
                    ctx.beginPath(); ctx.arc(x + cell / 2, y + cell / 2, Math.max(1.5, cell / 4), 0, 7); ctx.fill();
                });
                document.getElementById('mosaic-count').textContent = seatMap.length + ' téléphone' + (seatMap.length > 1 ? 's' : '') + ' placé' + (seatMap.length > 1 ? 's' : '') + ' sur ' + (m.rows * m.seats) + ' places';
            };
            const paintImage = (img) => {
                // image réduite à la grille, comme sur les téléphones
                const t = document.createElement('canvas'); t.width = m.seats; t.height = m.rows;
                const tc = t.getContext('2d'); tc.imageSmoothingQuality = 'high'; tc.drawImage(img, 0, 0, m.seats, m.rows);
                ctx.imageSmoothingEnabled = false; ctx.globalAlpha = 0.85; ctx.drawImage(t, 0, 0, c.width, c.height); ctx.globalAlpha = 1;
            };
            if (url && mosaicImgCache.url === url && mosaicImgCache.img) paintImage(mosaicImgCache.img);
            else if (url && mosaicImgCache.url !== url) {
                mosaicImgCache = { url, img: null };
                const im = new Image();
                im.onload = () => { mosaicImgCache.img = im; drawMosaicPreview(); };
                im.src = /^https?:\/\//i.test(url) && !url.startsWith(location.origin) ? '/mosaic-src?u=' + encodeURIComponent(url) : url;
            }
            paintSeats();
        }


        // ===================== Lot 5 : fiabilité =====================
        let lastCounts = { count: 0, ready: 0 }, ovhState = null, serverState = null;
        socket.on('ovh-status', (st) => {
            ovhState = st;
            const el = document.getElementById('ovh-status');
            if (!el) return;
            const map = { ok: ['ok', '☁ ✓', 'Sauvegarde OVH à jour'], pending: ['pending', '☁ …', 'Envoi vers OVH en cours'], error: ['error', '☁ ⚠', 'Sauvegarde OVH échouée : ' + (st.error || '')], off: ['error', '☁ off', 'Sauvegarde OVH désactivée (OVH_SYNC_KEY absente)'] };
            const [cls, txt, title] = map[st.state] || map.off;
            el.className = 'ovh-badge ' + cls; el.textContent = txt; el.title = title;
        });
        socket.on('server-status', (st) => { serverState = st; });

        // 27 : STOP d'urgence
        function emergencyStop() {
            socket.emit('admin-stop');
            if (navigator.vibrate) navigator.vibrate([30, 40, 30]);
            notify('STOP : écran noir chez tout le monde. GO ou Remettre à zéro pour reprendre.', 'error');
        }
        socket.on('emergency-stop', () => {
            currentRun = null;
            if (currentSequenceFrame) window.cancelPreview = true;
            refreshRemote();
        });

        // 24 : vérification avant le show
        function pingOnce() {
            return new Promise((ok) => { const t = performance.now(); let done = false;
                socket.emit('ping-check', () => { done = true; ok(performance.now() - t); });
                setTimeout(() => { if (!done) ok(null); }, 3000); });
        }
        async function runPreShowCheck() {
            const ul = document.getElementById('check-list');
            const line = (ok, txt) => `<li class="${ok === true ? 'ok' : ok === false ? 'ko' : 'warn'}">${ok === true ? '✓' : ok === false ? '✗' : '⚠'} ${txt}</li>`;
            ul.innerHTML = '<li class="warn">… vérification en cours</li>';
            const out = [];
            out.push(line(socket.connected, socket.connected ? 'Serveur joignable' : 'Serveur injoignable'));
            const pings = [];
            for (let i = 0; i < 5; i++) { const p = await pingOnce(); if (p !== null) pings.push(p); }
            const avg = pings.length ? Math.round(pings.reduce((a, b) => a + b, 0) / pings.length) : null;
            out.push(line(avg === null ? false : avg < 300 ? true : null, avg === null ? 'Latence : pas de réponse' : 'Latence : ' + avg + ' ms' + (avg >= 300 ? ' (réseau lent)' : '')));
            socket.emit('server-status');
            await new Promise(r => setTimeout(r, 400));
            if (serverState) {
                const until = new Date(serverState.awakeUntil);
                out.push(line(serverState.awakeUntil > Date.now(), 'Serveur gardé éveillé jusqu\'à ' + until.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })));
            }
            const o = ovhState || { state: 'off' };
            out.push(line(o.state === 'ok' ? true : o.state === 'pending' ? null : false, o.state === 'ok' ? 'Routines sauvegardées sur OVH' : o.state === 'pending' ? 'Sauvegarde OVH en cours' : o.state === 'off' ? 'Sauvegarde OVH désactivée' : 'Sauvegarde OVH en échec'));
            out.push(line(lastCounts.count > 0 ? (lastCounts.ready === lastCounts.count ? true : null) : null, lastCounts.count + ' téléphone(s) connecté(s), ' + (lastCounts.ready || 0) + ' prêt(s)'));
            const r = state.routines && state.routines[state.activeRoutineIndex];
            if (r) {
                const urls = [];
                r.steps.filter(s => s.active).forEach(s => { [s.url, s.value].forEach(v => { if (typeof v === 'string' && /\.(mp3|m4a|wav|ogg|mp4|webm|mov|jpe?g|png|gif|webp)(\?.*)?$/i.test(v)) urls.push(v); }); });
                let bad = [];
                await Promise.all(urls.map(async u => { try { const res = await fetch(/^https?:/.test(u) && !u.startsWith(location.origin) ? '/mosaic-src?u=' + encodeURIComponent(u) : u, { method: 'HEAD' }); if (!res.ok) bad.push(u); } catch (e) { bad.push(u); } }));
                const ext = urls.filter(u => /^https?:/.test(u) && !u.startsWith(location.origin) && !u.includes('/uploads/'));
                bad = bad.filter(u => !ext.includes(u));
                out.push(line(bad.length === 0, urls.length ? (bad.length ? 'Médias introuvables : ' + bad.map(u => u.split('/').pop()).join(', ') : urls.length + ' média(s) de « ' + r.name + ' » trouvés') : 'Aucun média à charger dans « ' + r.name + ' »'));
                if (ext.length) out.push(line(null, ext.length + ' média(s) hébergés ailleurs, non vérifiés'));
            }
            ul.innerHTML = out.join('');
        }

        // 29 : historique
        function renderHistory() {
            const ul = document.getElementById('history-list');
            if (!ul) return;
            const h = state.historyMeta || [];
            ul.innerHTML = h.length ? h.map(x => `<li><span>${new Date(x.at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}<small>${x.names.length} routine(s), ${x.steps} étapes : ${x.names.slice(0, 3).join(', ')}${x.names.length > 3 ? '…' : ''}</small></span>
                <button type="button" class="btn btn-secondary" data-i="${x.i}" onclick="restoreHistory(this)">Restaurer</button></li>`).join('') : '<li class="empty">Aucune version gardée pour l\'instant.</li>';
        }
        function restoreHistory(btn) {
            if (!btn.classList.contains('armed')) {
                btn.classList.add('armed'); btn.textContent = 'Confirmer ?';
                setTimeout(() => { btn.classList.remove('armed'); btn.textContent = 'Restaurer'; }, 3000);
                return;
            }
            socket.emit('restore-history', Number(btn.dataset.i), (res) => {
                if (res && res.ok) notify('Version restaurée ✓ (la précédente est gardée dans l\'historique)', 'ok');
                else notify('Restauration impossible : ' + ((res && res.error) || ''), 'error');
            });
        }
        socket.on('state-update', () => setTimeout(renderHistory, 0));


        // ===================== Lot 6 : confort admin =====================
        // 32 : annuler / rétablir (50 pas, en mémoire de ce téléphone)
        const GLOBAL_KEYS = ['sequenceDelay', 'logoZoom', 'logoBlur', 'logoUrl', 'connectLogoUrl', 'adminConnectLogoUrl', 'redirectionUrl',
            'connectTagline', 'tagline', 'bgColor', 'bgAnim', 'bgAnimPersist', 'mosaic', 'finalScreen'];
        const undoStack = [], redoStack = [];
        let lastSnap = null, applyingUndo = false;
        function snapState() { return JSON.stringify({ routines: state.routines, activeRoutineIndex: state.activeRoutineIndex, g: GLOBAL_KEYS.map(k => state[k]) }); }
        function recordUndo() {
            const snap = snapState();
            if (!applyingUndo && lastSnap && snap !== lastSnap) {
                undoStack.push(lastSnap); if (undoStack.length > 50) undoStack.shift();
                redoStack.length = 0;
            }
            lastSnap = snap;
            updateUndoButtons();
        }
        function updateUndoButtons() {
            const u = document.getElementById('undo-btn'), r = document.getElementById('redo-btn');
            if (u) u.disabled = !undoStack.length;
            if (r) r.disabled = !redoStack.length;
        }
        function applySnap(json) {
            const d = JSON.parse(json);
            state.routines = d.routines; state.activeRoutineIndex = d.activeRoutineIndex;
            GLOBAL_KEYS.forEach((k, i) => { if (d.g[i] === undefined) delete state[k]; else state[k] = d.g[i]; });
            editingStepIdx = null;
            updateUI(); renderSteps();
            applyingUndo = true; pushState(); applyingUndo = false;
            lastSnap = snapState(); updateUndoButtons();
        }
        function undo() { if (!undoStack.length) return; redoStack.push(snapState()); applySnap(undoStack.pop()); notify('↶ Annulé'); }
        function redo() { if (!redoStack.length) return; undoStack.push(snapState()); applySnap(redoStack.pop()); notify('↷ Rétabli'); }
        document.addEventListener('keydown', (e) => {
            if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
            if (/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) return;
            e.preventDefault(); e.shiftKey ? redo() : undo();
        });
        socket.on('state-update', () => { if (!applyingUndo) setTimeout(() => { lastSnap = snapState(); updateUndoButtons(); }, 0); });

        // 39 : gérer les routines
        const curRoutine = () => state.routines[state.activeRoutineIndex];
        const freshIds = (steps) => steps.map((s, i) => Object.assign({}, s, { id: Date.now() + i }));
        async function renameRoutine() {
            const r = curRoutine(); if (!r) return;
            const name = await askText('Nouveau nom de la routine', r.name);
            if (!name || name === r.name) return;
            r.name = name; scheduleSave(0); updateUI(); notify('Routine renommée ✓', 'ok');
        }
        function duplicateRoutine() {
            const r = curRoutine(); if (!r) return;
            const copy = JSON.parse(JSON.stringify(r));
            copy.id = Date.now(); copy.name = r.name + ' (copie)'; copy.steps = freshIds(copy.steps);
            state.routines.splice(state.activeRoutineIndex + 1, 0, copy);
            state.activeRoutineIndex++;
            scheduleSave(0); updateUI(); renderSteps(); notify('Routine dupliquée ✓', 'ok');
        }
        function deleteRoutine(btn) {
            if (state.routines.length <= 1) { notify('Impossible : il faut garder au moins une routine.', 'error'); return; }
            if (!btn.classList.contains('armed')) {
                btn.classList.add('armed'); btn.textContent = '🗑 Confirmer ?';
                setTimeout(() => { btn.classList.remove('armed'); btn.textContent = '🗑 Supprimer'; }, 3000);
                return;
            }
            const name = curRoutine().name;
            state.routines.splice(state.activeRoutineIndex, 1);
            state.activeRoutineIndex = Math.max(0, state.activeRoutineIndex - 1);
            btn.classList.remove('armed'); btn.textContent = '🗑 Supprimer';
            scheduleSave(0); updateUI(); renderSteps();
            notify(`« ${name} » supprimée (↶ pour annuler)`, 'ok');
        }
        function exportRoutine() {
            const r = curRoutine(); if (!r) return;
            const blob = new Blob([JSON.stringify({ crowdconnect: 1, routine: r }, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'routine-' + r.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') + '.json';
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        }
        async function importRoutine(input) {
            const file = input.files && input.files[0]; input.value = '';
            if (!file) return;
            try {
                const data = JSON.parse(await file.text());
                const list = data.routine ? [data.routine] : Array.isArray(data.routines) ? data.routines : (data.steps ? [data] : []);
                const ok = list.filter(r => r && typeof r.name === 'string' && Array.isArray(r.steps) && r.steps.every(s => s && typeof s.type === 'string'));
                if (!ok.length) throw new Error('aucune routine dans ce fichier');
                ok.forEach(r => state.routines.push({ id: Date.now() + Math.random(), name: r.name, tags: r.tags, steps: freshIds(r.steps) }));
                state.activeRoutineIndex = state.routines.length - 1;
                scheduleSave(0); updateUI(); renderSteps();
                notify(ok.length + ' routine(s) importée(s) ✓', 'ok');
            } catch (e) { notify('Import impossible : ' + e.message, 'error'); }
        }

        // 40 : modèles de routines
        const ROUTINE_TEMPLATES = {
            carte: { name: 'Carte révélée', steps: [{ type: 'emojis', duration: 3000 }, { type: 'shuffle', duration: 4000 }, { type: 'reveal', duration: 8000, value: 'AS' }, { type: 'arrow', duration: 4000 }] },
            mot: { name: 'Mot révélé', steps: [{ type: 'word-shuffle', duration: 4000, value: 'Synergie,Croissance,Innovation,Leadership,Stratégie,Agilité' }, { type: 'blackout', duration: 1000 }, { type: 'kinetic-text', duration: 5000, value: 'MAGIE' }] },
            nombre: { name: 'Nombre révélé', steps: [{ type: 'countdown', duration: 3000, value: '3' }, { type: 'slot', duration: 4000, value: '⭐⭐⭐' }, { type: 'number', duration: 5000, value: '7' }] },
            lumiere: { name: 'Jeu de lumière', steps: [{ type: 'blackout', duration: 3000 }, { type: 'torch', duration: 5000 }, { type: 'flash', duration: 2000, value: 3 }, { type: 'blackout', duration: 2000 }] }
        };
        function addFromTemplate(sel) {
            const t = ROUTINE_TEMPLATES[sel.value]; sel.value = '';
            if (!t) return;
            state.routines.push({ id: Date.now(), name: t.name, steps: freshIds(t.steps.map(s => Object.assign({ active: true }, s))) });
            state.activeRoutineIndex = state.routines.length - 1;
            scheduleSave(0); updateUI(); renderSteps();
            notify(`Routine « ${t.name} » créée : règle la carte, le mot ou le nombre dans ses étapes.`, 'ok');
        }

        // 41 : bibliothèque de médias
        function allMedia() {
            const seen = new Map();
            (state.media || []).forEach(m => seen.set(m.url, m));
            const add = (u, kind) => { if (typeof u === 'string' && /\/uploads\/|\.(mp3|m4a|wav|ogg|mp4|webm|mov|jpe?g|png|gif|webp)(\?.*)?$/i.test(u) && !u.startsWith('data:') && !seen.has(u)) seen.set(u, { url: u, kind, name: u.split('/').pop() }); };
            ['logoUrl', 'connectLogoUrl', 'adminConnectLogoUrl'].forEach(k => add(state[k], 'image'));
            (state.routines || []).forEach(r => r.steps.forEach(s => { add(s.url, s.type === 'audio' ? 'audio' : s.type === 'video' ? 'video' : 'image'); add(s.value, 'image'); (s.images || []).forEach(u => add(u, 'image')); }));
            return [...seen.values()];
        }
        function mediaUsed(url) {
            if (['logoUrl', 'connectLogoUrl', 'adminConnectLogoUrl'].some(k => state[k] === url)) return 'logo';
            for (const r of state.routines || []) for (const s of r.steps) if (s.url === url || s.value === url || (s.images || []).includes(url)) return r.name;
            return '';
        }
        function renderMediaList() {
            const box = document.getElementById('media-list');
            if (!box) return;
            const list = allMedia();
            box.innerHTML = list.length ? list.map((m, i) => {
                const isImg = m.kind === 'image' || /\.(jpe?g|png|gif|webp)(\?.*)?$/i.test(m.url);
                const used = mediaUsed(m.url);
                const prev = isImg ? `<img src="${m.url}" alt="" loading="lazy">` : `<span class="media-ico">${/\.(mp4|webm|mov)/i.test(m.url) ? '🎬' : '🔊'}</span>`;
                return `<div class="media-item">${prev}<div class="media-meta"><b>${(m.name || '').replace(/</g, '&lt;')}</b><small>${used ? 'utilisé : ' + used.replace(/</g, '&lt;') : 'non utilisé'}${m.size ? ' · ' + Math.round(m.size / 1024) + ' Ko' : ''}</small></div>
                    <button type="button" onclick="copyMedia(${i})">Copier</button><button type="button" class="media-del" onclick="deleteMedia(this, ${i})">🗑</button></div>`;
            }).join('') : '<p class="mosaic-help">Aucun média pour l\'instant.</p>';
        }
        function copyMedia(i) {
            const m = allMedia()[i]; if (!m) return;
            (navigator.clipboard ? navigator.clipboard.writeText(m.url) : Promise.reject()).then(() => notify('Adresse copiée ✓', 'ok')).catch(() => askText('Adresse du média', m.url));
        }
        async function deleteMedia(btn, i) {
            const m = allMedia()[i]; if (!m) return;
            const used = mediaUsed(m.url);
            if (!btn.classList.contains('armed')) {
                btn.classList.add('armed'); btn.textContent = used ? 'Utilisé ! Sûr ?' : 'Sûr ?';
                setTimeout(() => { btn.classList.remove('armed'); btn.textContent = '🗑'; }, 3000);
                return;
            }
            await adminDeleteUpload(m.url);
            state.media = (state.media || []).filter(x => x.url !== m.url);
            scheduleSave(0); renderMediaList(); notify('Média supprimé', 'ok');
        }
        socket.on('state-update', () => setTimeout(renderMediaList, 0));

        // 46 : confirmation à chaque geste (vibration sur Android ; sur iPhone, Safari ne sait pas vibrer : flash visuel)
        document.addEventListener('click', (e) => {
            const b = e.target.closest('button, .tab, .remote-go, .tl-block, .fx-tile, .add-link');
            if (!b || b.disabled) return;
            if (navigator.vibrate) navigator.vibrate(8);
            b.classList.remove('tap-ok'); void b.offsetWidth; b.classList.add('tap-ok');
        }, true);


        // ===================== Lot 7 : scène =====================
        // 44 : pause / reprise / étape suivante
        function runNow() { return (currentRun && currentRun.pausedAt) ? currentRun.pausedAt : serverNow(); }
        function togglePause() { socket.emit(currentRun && currentRun.pausedAt ? 'seq-resume' : 'seq-pause'); }
        function setPauseBtn() { const b = document.getElementById('pause-btn'); if (b) b.textContent = currentRun && currentRun.pausedAt ? '▶ Reprendre' : '⏸ Pause'; }
        socket.on('seq-pause', (d) => { if (currentRun) currentRun.pausedAt = d.at; CCEngine.pause(d.at); setPauseBtn(); refreshRemote(); });
        socket.on('seq-resume', (d) => { if (currentRun) { currentRun.pausedAt = null; currentRun.targetTime += d.shift; } CCEngine.resume(d.shift); setPauseBtn(); refreshRemote(); });
        socket.on('seq-shift', (d) => { if (currentRun) currentRun.targetTime -= d.delta; CCEngine.skip(d.delta); refreshRemote(); });
        socket.on('start-sequence', () => setTimeout(setPauseBtn, 0));

        // 45 : changer la carte ou le mot de la routine active depuis l'onglet Show
        const QUICK_TYPES = { reveal: 'Carte', cardFlip: 'Carte', text: 'Texte', 'kinetic-text': 'Texte animé', words: 'Mot final', glitch: 'Message', number: 'Nombre', countdown: 'Départ', slot: 'Résultat' };
        function renderQuickValues() {
            const box = document.getElementById('quick-values');
            if (!box || (document.activeElement && box.contains(document.activeElement))) return;
            const r = state.routines && state.routines[state.activeRoutineIndex];
            const items = r ? r.steps.map((s, i) => ({ s, i })).filter(x => x.s.active && QUICK_TYPES[x.s.type]) : [];
            if (!items.length) { box.innerHTML = ''; return; }
            const cardOpts = (cur) => CARD_SUITS.map(su => CARD_RANKS.map(rk => { const c = rk + su[0]; return `<option value="${c}"${c === cur ? ' selected' : ''}>${cardLabel(c)}</option>`; }).join('')).join('');
            box.innerHTML = '<div class="remote-label">Valeurs du tour</div>' + items.map(({ s, i }) => {
                const lab = `${STEP_ICONS[s.type] || ''} ${QUICK_TYPES[s.type]}`;
                if (s.type === 'reveal' || s.type === 'cardFlip') return `<label>${lab}<select onchange="setQuickValue(${i}, this.value)">${cardOpts(cardCodeOf(s.value))}</select></label>`;
                return `<label>${lab}<input type="text" value="${String(s.value || '').replace(/"/g, '&quot;')}" onchange="setQuickValue(${i}, this.value)"></label>`;
            }).join('');
        }
        function setQuickValue(i, v) {
            const s = state.routines[state.activeRoutineIndex].steps[i];
            if (!s) return;
            s.value = s.type === 'cardFlip' ? 'cards/' + v + '.webp' : v;
            scheduleSave(0); renderSteps();
            notify('Valeur changée ✓', 'ok');
        }

        let currentRun = null;       // { routine, targetTime } de la séquence en cours
        let resetArmedUntil = 0;

        function serverNow() { return Date.now() + serverOffset; }

        function refreshRemote() {
            updatePlayhead();
            const routine = state.routines && state.routines[state.activeRoutineIndex];
            const nameEl = document.getElementById('remote-routine');
            if (!nameEl) return;
            nameEl.textContent = routine ? routine.name : 'Aucune routine';

            const go = document.getElementById('remote-go');
            const stepEl = document.getElementById('remote-step');
            const timeEl = document.getElementById('remote-time');
            const fill = document.getElementById('remote-bar-fill');

            let running = false;
            if (currentRun) {
                const steps = currentRun.routine.steps.filter(s => s && s.active);
                const planned = CCEngine.plan(steps);
                const total = CCEngine.planTotal(planned);
                const elapsed = runNow() - currentRun.targetTime;
                if (elapsed < 0) {
                    running = true;
                    stepEl.textContent = 'Départ dans ' + fmtSec(Math.ceil(-elapsed / 100) / 10) + ' s';
                    timeEl.textContent = 'Total : ' + fmtSec(total / 1000) + ' s';
                    fill.style.width = '0%';
                } else if (elapsed < total) {
                    running = true;
                    const now = planned.map((it, k) => ({ it, k })).filter(x => x.it.start <= elapsed && elapsed < x.it.end);
                    stepEl.textContent = now.length ? 'Étape ' + now.map(x => x.k + 1).join(' + ') + '/' + steps.length + ' : ' + now.map(x => stepName(x.it.step.type)).join(' + ') : 'Entre deux étapes';
                    timeEl.textContent = 'Reste ' + fmtSec(Math.ceil((total - elapsed) / 100) / 10) + ' s';
                    fill.style.width = (elapsed / total * 100).toFixed(1) + '%';
                } else {
                    stepEl.textContent = 'Terminée ✓';
                    timeEl.textContent = '';
                    fill.style.width = '100%';
                }
            } else {
                const steps = routine ? routine.steps.filter(s => s && s.active) : [];
                const total = CCEngine.planTotal(CCEngine.plan(steps));
                stepEl.textContent = state.logoVisible ? 'Logo affiché, prêt à lancer' : 'En attente';
                timeEl.textContent = routine ? `${steps.length} étapes · ${fmtSec(total / 1000)} s` : '';
                fill.style.width = '0%';
            }

            go.classList.toggle('is-logo', !state.logoVisible);
            go.classList.toggle('is-running', running);
            go.textContent = !state.logoVisible ? 'AFFICHER LE LOGO' : (running ? 'RELANCER' : 'GO');

            const reset = document.getElementById('remote-reset');
            if (reset && resetArmedUntil && Date.now() > resetArmedUntil) {
                resetArmedUntil = 0;
                reset.classList.remove('armed');
                reset.textContent = '↺ Remettre à zéro';
            }
        }
        setInterval(() => {
            if (document.getElementById('settings-panel').classList.contains('open')) refreshRemote();
        }, 250);

        function remoteGo() {
            if (navigator.vibrate) navigator.vibrate(40);
            if (!state.logoVisible) {
                log("Télécommande : afficher le logo");
                socket.emit('admin-show-logo');
            } else {
                log("Télécommande : GO (" + state.sequenceDelay + "s)");
                socket.emit('admin-trigger', { delay: state.sequenceDelay });
            }
        }

        function remoteRoutine(delta) {
            const n = state.routines ? state.routines.length : 0;
            if (!n) return;
            switchRoutine((state.activeRoutineIndex + delta + n) % n);
            document.getElementById('routine-select').value = state.activeRoutineIndex;
            if (navigator.vibrate) navigator.vibrate(15);
        }

        function remoteReset() {
            const btn = document.getElementById('remote-reset');
            if (Date.now() > resetArmedUntil) {
                resetArmedUntil = Date.now() + 3000;
                btn.classList.add('armed');
                btn.textContent = 'Toucher encore pour confirmer';
                return;
            }
            resetArmedUntil = 0;
            btn.classList.remove('armed');
            btn.textContent = '↺ Remettre à zéro';
            currentRun = null;
            log("Télécommande : remise à zéro");
            socket.emit('admin-reset');
            refreshRemote();
        }

        // === AUTHENTIFICATION ADMIN (PIN vérifié par le serveur) ===
        const ADMIN_TOKEN_KEY = 'ccAdminToken';
        let adminToken = '';
        try { adminToken = localStorage.getItem(ADMIN_TOKEN_KEY) || ''; } catch (e) { }

        function showPinGate(message) {
            const gate = document.getElementById('pin-gate');
            gate.style.display = 'flex';
            document.getElementById('pin-error').innerText = message || '';
            const input = document.getElementById('pin-input');
            input.value = '';
            setTimeout(() => input.focus(), 50);
        }

        function adminAuth(payload) {
            socket.emit('admin-auth', payload, (res) => {
                if (res && res.ok) {
                    adminToken = res.token;
                    try { localStorage.setItem(ADMIN_TOKEN_KEY, adminToken); } catch (e) { }
                    document.getElementById('pin-gate').style.display = 'none';
                    document.body.classList.add('authed');
                } else {
                    document.body.classList.remove('authed');
                    adminToken = '';
                    try { localStorage.removeItem(ADMIN_TOKEN_KEY); } catch (e) { }
                    showPinGate(payload.pin !== undefined ? ((res && res.error) || 'PIN incorrect.') : '');
                }
            });
        }

        function submitPin(e) {
            e.preventDefault();
            const pin = document.getElementById('pin-input').value;
            if (pin) adminAuth({ pin });
        }

        // Upload via le serveur (la clé OVH ne passe jamais par le navigateur)
        // Réduit les grosses images avant envoi (1600 px max). Garde la transparence (WebP) ; ignore les GIF.
        async function compressImage(file) {
            if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400 * 1024) return file;
            try {
                const bmp = await createImageBitmap(file);
                const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
                const c = document.createElement('canvas');
                c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
                c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
                const blob = await new Promise(r => c.toBlob(r, 'image/webp', 0.85));
                if (!blob || blob.type !== 'image/webp' || blob.size >= file.size) return file;
                return new File([blob], file.name.replace(/\.\w+$/, '') + '.webp', { type: 'image/webp' });
            } catch (e) { return file; }
        }
        function setUploadProgress(p) {
            const bar = document.getElementById('upload-bar');
            if (!bar) return;
            bar.style.display = p === null ? 'none' : 'block';
            bar.firstElementChild.style.width = (p || 0) + '%';
        }
        async function adminUpload(file, kind) {
            const original = file;
            if (kind === 'image') file = await compressImage(file);
            if (file !== original) notify(`Image réduite : ${Math.round(original.size / 1024)} Ko → ${Math.round(file.size / 1024)} Ko`, 'ok');
            const formData = new FormData();
            formData.append('file', file);
            const data = await new Promise((resolve, reject) => {
                const xhr = new XMLHttpRequest();
                xhr.open('POST', '/upload/' + kind);
                xhr.setRequestHeader('x-admin-token', adminToken);
                xhr.upload.onprogress = (e) => { if (e.lengthComputable) setUploadProgress(e.loaded / e.total * 100); };
                xhr.onload = () => {
                    setUploadProgress(null);
                    let d = {}; try { d = JSON.parse(xhr.responseText); } catch (e) { }
                    if (xhr.status === 401) showPinGate('Session expirée.');
                    if (xhr.status < 200 || xhr.status >= 300 || !d.url) reject(new Error(d.error || ('Erreur ' + xhr.status)));
                    else resolve(d);
                };
                xhr.onerror = () => { setUploadProgress(null); reject(new Error('réseau')); };
                setUploadProgress(1);
                xhr.send(formData);
            });
            if (!Array.isArray(state.media)) state.media = [];
            state.media.unshift({ url: data.url, kind, name: file.name, size: file.size, at: Date.now() });
            state.media = state.media.slice(0, 500);
            return data.url;
        }

        async function adminDeleteUpload(url) {
            if (!url || !url.includes('/uploads/')) return;
            try {
                await fetch('/upload-delete', {
                    method: 'POST',
                    headers: { 'x-admin-token': adminToken, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ url })
                });
            } catch (e) { }
        }

        let state = { routines: [], activeRoutineIndex: 0, sequenceDelay: 2, logoZoom: 100, logoBlur: 0, logoUrl: '', connectLogoUrl: '', adminConnectLogoUrl: '', redirectionUrl: '', logoVisible: false, tagline: '', connectTagline: '', bgAnim: '', bgAnimPersist: false };
        let lpTimer = null;
        let showStep = 0;
        let serverOffset = 0;
        let hasStarted = false;
        window.cancelPreview = false;
        const logBox = document.getElementById('debug-log');

        // Init logs toggle from localStorage
        const savedLogState = localStorage.getItem('adminLogsParams') === 'true';
        const logToggle = document.getElementById('logs-toggle');
        if (logToggle) {
            logToggle.checked = savedLogState;
            toggleLogs(savedLogState);
        }

        function toggleLogs(show) {
            localStorage.setItem('adminLogsParams', show);
            document.getElementById('debug-log').style.display = show ? 'block' : 'none';
        }

        function log(msg, color) {
            const time = new Date().toLocaleTimeString();
            console.log(`[ADMIN ${time}] ${msg}`);
            if (!logBox) return;
            const line = document.createElement('div');
            line.style.color = color || "rgba(255,255,255,0.5)";
            line.innerText = `[${time}] ${msg}`;
            logBox.appendChild(line);
            if (logBox.childNodes.length > 5) logBox.removeChild(logBox.firstChild);
            logBox.scrollTop = logBox.scrollHeight; // Scroll to bottom
        }

        function toggleLogs(checked) {
            if (logBox) logBox.style.display = checked ? 'block' : 'none';
            localStorage.setItem('adminLogsParams', checked);
        }

        socket.on('connect', () => {
            log("Socket connecté: " + socket.id, "#34c759");
            if (adminToken) adminAuth({ token: adminToken });
            else showPinGate();
            const now = Date.now();
            socket.emit('sync-time', now, (serverTime) => {
                const latency = (Date.now() - now) / 2;
                serverOffset = serverTime - (Date.now() - latency);
            });
        });
        socket.on('disconnect', () => log("Socket déconnecté!", "#f00"));

        socket.on('state-update', (serverState) => {
            log("Sync: " + (serverState.routines ? serverState.routines.length : 0) + " routines reçues");
            state = serverState;
            const focused = document.activeElement;
            const keep = focused && focused.closest && focused.closest('#settings-panel') && 'value' in focused && focused.type !== 'file'
                ? { el: focused, value: focused.value, checked: focused.checked } : null;
            updateUI();
            if (keep) { keep.el.value = keep.value; if (keep.el.type === 'checkbox') keep.el.checked = keep.checked; }
        });

        socket.on('spectator-count', (data) => {
            const el = document.getElementById('connection-count');
            if (el) el.innerText = "👤 " + data.count + (data.ready !== undefined ? " · ✓ " + data.ready : "");
            if (el) el.title = data.count + " téléphones connectés, " + (data.ready || 0) + " prêts (ont touché Participer)";
            lastCounts = data;
            log("Spectateurs: " + data.count);
        });

        socket.on('admin-granted', () => {
            log("Admin accordé!", "#34c759");
            if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
        });

        function updateUI() {
            if (!hasStarted) {
                const connectImg = document.getElementById('connect-logo-img');
                if (connectImg) {
                    // Admin uses adminConnectLogoUrl if it exists, otherwise connectLogoUrl, otherwise logoUrl
                    const targetLogo = state.adminConnectLogoUrl || state.connectLogoUrl || (state.logoVisible ? state.logoUrl : '');
                    if (targetLogo) {
                        connectImg.src = targetLogo;
                        connectImg.style.display = 'block';
                        if (targetLogo === state.adminConnectLogoUrl) {
                            connectImg.style.transform = 'none'; // Lock QR code to exactly its container size (80vw)
                            connectImg.style.width = '100%';     // Force to fill the 80vw container width
                        } else {
                            connectImg.style.width = 'auto';
                            connectImg.style.transform = `scale(${(state.logoZoom || 100) / 100})`;
                        }
                    } else {
                        connectImg.style.display = 'none';
                    }
                }
                const connectTagline = document.getElementById('connect-tagline-text');
                if (connectTagline) {
                    if (state.connectTagline !== undefined) {
                        connectTagline.innerText = state.connectTagline;
                    } else {
                        connectTagline.innerText = 'EXPÉRIENCE INTERACTIVE';
                    }
                }
            }

            if (hasStarted) {
                const img = document.getElementById('logo-img');
                if (state.logoUrl && state.logoVisible) {
                    img.src = state.logoUrl; img.style.display = 'block';
                    img.style.transform = `scale(${(state.logoZoom || 100) / 100})`;
                } else { img.style.display = 'none'; }
            }

            // showStep avance dès que logoVisible est true (même sans logo image)
            showStep = state.logoVisible ? 1 : 0;

            document.getElementById('delay-input').value = state.sequenceDelay || 2;
            document.getElementById('zoom-range').value = state.logoZoom || 100;
            if (document.getElementById('mosaic-enabled') && document.activeElement && !document.activeElement.id.startsWith('mosaic-')) {
                const m = state.mosaic || { enabled: false, rows: 10, seats: 20, rowLetters: true, seat1Left: false };
                document.getElementById('mosaic-enabled').checked = !!m.enabled;
                document.getElementById('mosaic-rows').value = m.rows;
                document.getElementById('mosaic-seats').value = m.seats;
                document.getElementById('mosaic-letters').checked = m.rowLetters !== false;
                document.getElementById('mosaic-left').checked = !!m.seat1Left;
            }
            drawMosaicPreview();
            if (state.finalScreen && document.getElementById('final-delay') && !(document.activeElement && document.activeElement.id.startsWith('final-'))) {
                const f = state.finalScreen;
                document.getElementById('final-delay').value = f.delay;
                document.getElementById('final-title-input').value = f.title;
                document.getElementById('final-btn1-label').value = f.btn1Label; document.getElementById('final-btn1-url').value = f.btn1Url;
                document.getElementById('final-btn2-label').value = f.btn2Label; document.getElementById('final-btn2-url').value = f.btn2Url;
            }
            renderQuickValues();
            document.getElementById('zoom-val').innerText = state.logoZoom || 100;
            if (document.getElementById('blur-range')) {
                document.getElementById('blur-range').value = state.logoBlur || 0;
                document.getElementById('blur-val').innerText = state.logoBlur || 0;
                updateBlur(state.logoBlur || 0);
            }
            document.getElementById('logo-url-input').value = state.logoUrl || '';
            document.getElementById('connect-logo-url-input').value = state.connectLogoUrl || '';
            document.getElementById('admin-connect-logo-url-input').value = state.adminConnectLogoUrl || '';
            document.getElementById('redir-url-input').value = state.redirectionUrl || '';
            document.getElementById('connect-tagline-input').value = state.connectTagline !== undefined ? state.connectTagline : '';
            document.getElementById('tagline-input').value = state.tagline !== undefined ? state.tagline : '';
            const adminTagline = document.getElementById('admin-tagline');
            if (adminTagline) {
                if (state.tagline !== undefined) {
                    adminTagline.innerText = state.tagline;
                } else {
                    adminTagline.innerText = 'Réaliser une expérience.';
                }
            }
            // Background color
            document.getElementById('bg-color-input').value = state.bgColor || '#000000';
            document.body.style.backgroundColor = state.bgColor || '#000';
            document.getElementById('logo-screen').style.background = 'transparent';
            document.getElementById('connect-screen').style.background = 'transparent';

            // Background anim
            const bgAnimSelect = document.getElementById('bg-anim-select');
            if (bgAnimSelect) bgAnimSelect.value = state.bgAnim || '';
            const bgContainer = document.getElementById('bg-anim-container');
            const logoImg = document.getElementById('logo-img');

            if (bgContainer) {
                if (!hasStarted || state.bgAnimPersist) {
                    bgContainer.className = 'bg-anim-container ' + (state.bgAnim || '');
                    bgContainer.style.display = 'block';
                } else {
                    bgContainer.className = 'bg-anim-container';
                    bgContainer.style.display = 'none';
                }
            }
            if (logoImg) {
                if (state.bgAnim === 'anim-zoom-dezoom') {
                    logoImg.style.animation = 'logoPulse 3s ease-in-out infinite alternate';
                } else {
                    logoImg.style.animation = 'none';
                }
            }

            // Sync debug toggle
            const debugToggle = document.getElementById('toggle-debug');
            if (debugToggle) debugToggle.checked = !!state.debug;

            const persistToggle = document.getElementById('bg-anim-persist-toggle');
            if (persistToggle) persistToggle.checked = !!state.bgAnimPersist;

            const sel = document.getElementById('routine-select');
            const tagsRow = document.getElementById('routine-tags-row');
            const tagsInput = document.getElementById('routine-tags-input');

            if (state.routines && state.routines.length > 0) {
                sel.innerHTML = state.routines.map((r, i) => {
                    const tagDisplay = (r.tags && r.tags.length > 0) ? ` [${r.tags.join(', ')}]` : '';
                    return `<option value="${i}" ${i == state.activeRoutineIndex ? 'selected' : ''}>${r.name}${tagDisplay}</option>`;
                }).join('');

                tagsRow.style.display = 'block';
                tagsInput.value = state.routines[state.activeRoutineIndex].tags ? state.routines[state.activeRoutineIndex].tags.join(', ') : '';

                renderSteps(true);
            } else {
                sel.innerHTML = '<option>Aucune routine</option>';
                tagsRow.style.display = 'none';
                document.getElementById('steps-list').innerHTML = '<p style="color:#444;font-size:12px;">Aucune routine. Cliquez "+ Nouvelle".</p>';
            }
            refreshRemote();
        }

        function setBgColor(color) {
            document.getElementById('bg-color-input').value = color;
            document.body.style.backgroundColor = color;
            document.getElementById('logo-screen').style.background = 'transparent';
            document.getElementById('connect-screen').style.background = 'transparent';
            state.bgColor = color;
            scheduleSave();
        }

        function setBgAnim(animClass) {
            state.bgAnim = animClass;
            scheduleSave();
        }

        function applyTheme(themeName) {
            const themes = {
                'sombre': { bgColor: '#000000', bgAnim: 'anim-vague' },
                'epure': { bgColor: '#ffffff', bgAnim: '' },
                'hacker': { bgColor: '#000000', bgAnim: 'anim-pluie-matrix' },
                'sang': { bgColor: '#1a0000', bgAnim: 'anim-battement-coeur' }
            };

            const t = themes[themeName];
            if (!t) return;

            setBgColor(t.bgColor);
            setBgAnim(t.bgAnim);

            // Sync UI inputs if they exist
            if (document.getElementById('bg-anim-select')) document.getElementById('bg-anim-select').value = t.bgAnim;
            if (document.getElementById('bg-color-input')) document.getElementById('bg-color-input').value = t.bgColor;

            saveAll();

            // Re-render UI to show changes
            updateSettingsUI();

            // Show brief non-intrusive notification instead of alert!
            const logEl = document.getElementById('debug-log');
            if (logEl) {
                const msg = document.createElement('div');
                msg.style.color = '#34c759';
                msg.textContent = `[ADMIN] Thème appliqué : ${themeName.toUpperCase()}`;
                logEl.appendChild(msg);
                logEl.scrollTop = logEl.scrollHeight;
            }
        }

        let lastRenderedSteps = '';

        function renderSteps(fromServer) {
            if (fromServer && editingStepIdx !== null) return; // éditeur ouvert : on ne l'écrase pas
            editingStepIdx = null;
            const list = document.getElementById('steps-list');
            const currentScroll = list.scrollTop; // Save scroll position
            const routine = state.routines[state.activeRoutineIndex];

            if (!routine) { list.innerHTML = '<p style="color:#444;font-size:12px;">Routine invalide.</p>'; return; }

            // Optimization: Skip render if steps haven't changed
            const newStepsJSON = JSON.stringify(routine.steps);
            if (fromServer && newStepsJSON === lastRenderedSteps) {
                // Determine if we should log verbose info (every 5s or something? No, let's just log "Skipped" if debug is on)
                if (state.debug) console.log("Render skipped: No changes");
                return;
            }
            lastRenderedSteps = newStepsJSON;

            if (state.debug) console.log(`[Render] Rendering ${routine.steps.length} steps. Scroll: ${currentScroll}`);

            renderTimeline(routine);

            const icons = STEP_ICONS;
            list.innerHTML = routine.steps.map((step, idx) => `
                <div class="step-item" draggable="true" data-idx="${idx}">
                    <div class="step-handle">☰</div>
                    <div class="step-info" onclick="editStep(${idx})">
                        <div class="step-name">${icons[step.type] || '▶'} ${stepName(step.type)}${idx > 0 && step.start === 'with' ? ' <span class="badge-with">⤵ en même temps' + (step.delay ? ' +' + fmtSec(step.delay / 1000) + ' s' : '') + '</span>' : (step.delay ? ' <span class="badge-with">⏱ +' + fmtSec(step.delay / 1000) + ' s</span>' : '')}</div>
                        <div class="step-meta">${fmtSec((parseInt(step.duration) || 0) / 1000)} s ${step.value ? '| ' + (['reveal', 'cardFlip'].includes(step.type) ? cardLabel(cardCodeOf(step.value)) : step.value) : ''} ${step.vibrate ? '| Vib' : ''}</div>
                    </div>
                    <button class="step-preview-btn" onclick="event.stopPropagation(); previewStep(${idx})" title="Prévisualiser cette étape">👁️</button>
                    <div class="step-toggle ${step.active ? 'active' : ''}" onclick="event.stopPropagation(); toggleStep(${idx})"></div>
                </div>
            `).join('');

            // Touch drag for mobile
            list.querySelectorAll('.step-item').forEach(item => {
                const handle = item.querySelector('.step-handle');
                let startY = 0, currentItem = null;

                handle.addEventListener('touchstart', (e) => {
                    e.preventDefault();
                    currentItem = item;
                    startY = e.touches[0].clientY;
                    item.classList.add('dragging');
                    item.style.zIndex = '100';
                }, { passive: false });

                handle.addEventListener('touchmove', (e) => {
                    e.preventDefault();
                    if (!currentItem) return;
                    const y = e.touches[0].clientY;
                    const after = getDragAfter(list, y);
                    if (!after) list.appendChild(currentItem);
                    else list.insertBefore(currentItem, after);
                }, { passive: false });

                handle.addEventListener('touchend', () => {
                    if (!currentItem) return;
                    currentItem.classList.remove('dragging');
                    currentItem.style.zIndex = '';
                    currentItem = null;
                    const newOrder = [...list.querySelectorAll('.step-item')].map(el => parseInt(el.dataset.idx));
                    const steps = state.routines[state.activeRoutineIndex].steps;
                    state.routines[state.activeRoutineIndex].steps = newOrder.map(i => steps[i]);
                    scheduleSave(0);
                    renderSteps();
                });

                // Desktop drag fallback
                item.addEventListener('dragstart', () => item.classList.add('dragging'));
                item.addEventListener('dragend', () => {
                    item.classList.remove('dragging');
                    // Persist new order to state
                    const newOrder = [...list.querySelectorAll('.step-item')].map(el => parseInt(el.dataset.idx));
                    const steps = state.routines[state.activeRoutineIndex].steps;
                    const reordered = newOrder.map(i => steps[i]);
                    state.routines[state.activeRoutineIndex].steps = reordered;
                    syncState();
                    renderSteps();
                });
            });
            list.addEventListener('dragover', e => {
                e.preventDefault();
                const dragging = list.querySelector('.dragging');
                const after = getDragAfter(list, e.clientX); // Was clientY, but flex might be tricky? No, list is column.
                // Wait, getDragAfter uses clientY.
                const afterY = getDragAfter(list, e.clientY);
                if (!afterY) list.appendChild(dragging); else list.insertBefore(dragging, afterY);
            });

            // Restore scroll position
            requestAnimationFrame(() => {
                list.scrollTop = currentScroll;
                if (state.debug) console.log(`[Render] Scroll restored to ${currentScroll}`);
            });
        }

        function getDragAfter(container, y) {
            const els = [...container.querySelectorAll('.step-item:not(.dragging)')];
            return els.reduce((closest, child) => {
                const box = child.getBoundingClientRect();
                const offset = y - box.top - box.height / 2;
                if (offset < 0 && offset > closest.offset) return { offset, element: child };
                return closest;
            }, { offset: Number.NEGATIVE_INFINITY }).element;
        }

        // --- LOGIQUE IA ---
        function openAIModal() {
            document.getElementById('ai-modal').style.display = 'block';
            document.getElementById('ai-modal-backdrop').style.display = 'block';
        }

        function closeAIModal() {
            document.getElementById('ai-modal').style.display = 'none';
            document.getElementById('ai-modal-backdrop').style.display = 'none';
            document.getElementById('ai-json-input').value = '';
        }

        function copyAIPrompt() {
            const prompt = `Je suis magicien digital humain utilisant un outil appelé CrowdConnect. Je veux que tu me génères une routine sous format JSON STRICT (sans markdown, juste le JSON brut valide).

Une routine est un objet avec un "name" et un tableau de "steps".
Voici les types de steps possibles expliqués:
- "blackout" : écran noir
- "torch" : écran full blanc
- "flash" : éclat blanc très court (besoin de duration: 100)
- "emojis" : affiche des emojis qui grossissent (besoin de "value" avec les emojis séparés par un espace)
- "shuffle" : fait défiler très vite des valeurs (besoin de "value" avec les textes séparés par virgule, ou "images" un tableau d'urls) et un "duration".
- "reveal" : affiche un texte gros au centre (besoin de "value" : le texte).
- "shatter" : brise l'écran avec un choc haptique
- "typing" : tape un texte comme une machine à écrire (besoin de "value": le texte, "duration": le temps de frappe haptique)
- "heartbeat" : fait vibrer le téléphone comme un coeur (besoin de "duration", "startSpeed" ex: 1000, "endSpeed" ex: 200).
- "audio" : joue un son mp3 (besoin "url", "duration" et fade in via "startVol" et fade out via "endVol")

Donne moi juste l'objet JSON valide encadré par des {}.

Améliore le pour augmenter la qualité en ajoutant des choses pertinentes si besoin.
Voici ce que je veux : `;
            navigator.clipboard.writeText(prompt).then(() => {
                notify("Le prompt maître a été copié. Collez-le dans ChatGPT, modifiez votre demande, puis copiez sa réponse ici !", 'ok');
            });
        }

        function importRoutineFromAI() {
            try {
                const raw = document.getElementById('ai-json-input').value.trim();
                const cleanJson = raw.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
                const routine = JSON.parse(cleanJson);

                if (!routine.name || !Array.isArray(routine.steps)) {
                    notify("Erreur : le JSON n'est pas au format attendu (il faut 'name' et le tableau 'steps').", 'error');
                    return;
                }

                routine.id = Date.now().toString(36);
                state.routines.push(routine);
                state.activeRoutineIndex = state.routines.length - 1;
                saveAll();
                closeAIModal();
                updateSettingsUI();
                log("Routine générée par IA importée avec succès.", "#0f0");
            } catch (e) {
                notify("Erreur de lecture du JSON : " + e.message, 'error');
                console.error(e);
            }
        }

        function saveRoutineTags() {
            if (state.routines.length === 0) return;
            const rawTags = document.getElementById('routine-tags-input').value;
            const tags = rawTags.split(',').map(t => t.trim()).filter(t => t.length > 0);
            state.routines[state.activeRoutineIndex].tags = tags;
            saveAll();
            updateSettingsUI(); // Refresh the select list to show the new tags
        }

        async function addRoutine() {
            const name = await askText("Nom de la nouvelle routine", "Nouveau Spectacle");
            if (!name) return;
            state.routines.push({ id: Date.now(), name, steps: [] });
            state.activeRoutineIndex = state.routines.length - 1;
            scheduleSave(0);
            log("Routine créée: " + name);
            updateUI();
        }

        function showAddStepForm() {
            if (!state.routines || !state.routines[state.activeRoutineIndex]) {
                log("Erreur: Créez une routine d'abord", "#f00"); return;
            }
            document.getElementById('step-add-area').innerHTML = `
                <div class="step-add-form" style="display:flex; flex-direction:column; gap:8px; padding:10px; background:rgba(0,122,255,0.1); border-radius:8px;">
                    <button type="button" id="new-step-pick" class="effect-pick" onclick="openEffectGallery()">Choisir un effet…</button>
                    <div style="display:none;">
                        <select id="new-step-type" style="flex:1;" onchange="updateNewStepPlaceholder()">
                            <option value="arrow">⬇ Arrow</option>
                            <option value="audio">🔊 Audio</option>
                            <option value="beat">🎵 Beat</option>
                            <option value="blackout">⬛ Blackout</option>
                            <option value="breathing">🫁 Breathing</option>
                            <option value="cardFlip">🎴 CardFlip</option>
                            <option value="color">🎨 Color</option>
                            <option value="countdown">🔢 Countdown</option>
                            <option value="crystal">🔮 Crystal</option>
                            <option value="dice">🎲 Dice</option>
                            <option value="emojis">🃏 Emojis</option>
                            <option value="eye">👁️ Eye</option>
                            <option value="fade">🌫️ Fade</option>
                            <option value="fire">🔥 Fire</option>
                            <option value="flash">⚡ Flash</option>
                            <option value="torch">🔦 Lampe Torche (Écran Blanc)</option>
                            <option value="spotlight">🔦 Spotlight (Doigt)</option>
                            <option value="blow">🌬️ Blow (Souffle Micro)</option>
                            <option value="scratch">🪙 Scratch (Carte à gratter)</option>
                            <option value="typing">⌨️ Typing (Haptique)</option>
                            <option value="shatter">🔨 Shatter (Verre Brisé)</option>
                            <option value="glitch">⚡ Glitch</option>
                            <option value="heart">❤️ Heart</option>
                            <option value="heartbeat">💓 Heartbeat (Haptique)</option>
                            <option value="iris">👁️‍🗨️ Iris (Transition)</option>
                            <option value="mask">🎭 Mask</option>
                            <option value="mirror">🪞 Mirror</option>
                            <option value="number">🔢 Number</option>
                            <option value="pause">⏸ Pause</option>
                            <option value="pinpoint">🎯 Pinpoint</option>
                            <option value="pulse">💓 Pulse</option>
                            <option value="puzzle">🧩 Puzzle</option>
                            <option value="reveal">🎴 Reveal</option>
                            <option value="revealImage">🖼️ RevealImage</option>
                            <option value="ripple">〰️ Ripple</option>
                            <option value="rippleFromLogo">〰️ RippleFromLogo</option>
                            <option value="smoke">💨 Smoke (Fumée)</option>
                            <option value="shake">📣 Shake</option>
                            <option value="shuffle">🔀 Shuffle</option>
                            <option value="word-shuffle">🌪️ Word-Shuffle (Mots rapides)</option>
                            <option value="silence">🔇 Silence</option>
                            <option value="slot">🎰 Slot</option>
                            <option value="snapshot">📸 Snapshot</option>
                            <option value="sparkle">✨ Sparkle</option>
                            <option value="spiral">🌀 Spiral</option>
                            <option value="starfield">🌟 Starfield</option>
                            <option value="staticNoise">📻 StaticNoise</option>
                            <option value="text">📝 Text</option>
                            <option value="kinetic-text">🔠 Kinetic-Text (Animé)</option>
                            <option value="invert-flash">🦓 Invert-Flash (Négatif)</option>
                            <option value="unlock">🔓 Unlock</option>
                            <option value="video">🎬 Video</option>
                            <option value="wave">🌊 Wave</option>
                            <option value="words">🔤 Words</option>
                            <option value="zoom">🔍 Zoom</option>
                            <option value="stop">⏹ Stop</option>
                            <option value="mosaic">🧩 Mosaïque</option>
                        </select>
                    </div>
                    <label>Durée</label>
                    ${durationControl('new-step-duration', 2000)}
                    <div style="display:flex; gap:5px;">
                        <input type="text" id="new-step-value" placeholder="Valeur / URL (Optionnel)" style="flex:2;">
                        <button onclick="confirmAddStep()" style="background:#007aff;color:white;border:none;border-radius:4px;width:40px;font-weight:bold;">OK</button>
                    </div>
                </div>
            `;
            updateNewStepPlaceholder();
            openEffectGallery();
        }

        function updateNewStepPlaceholder() {
            const type = document.getElementById('new-step-type').value;
            const valInput = document.getElementById('new-step-value');
            if (!valInput) return;

            const placeholders = {
                text: "Texte à afficher",
                "kinetic-text": "Mot/Texte rebondissant",
                audio: "URL audio (audio/file.mp3)",
                video: "URL vidéo (videos/file.mp4)",
                color: "Code couleur (#ff0000)",
                countdown: "Départ (ex: 3)",
                number: "Nombre final",
                reveal: "Carte (ex: KH, AS)",
                revealImage: "URL image",
                words: "Mot final",
                "word-shuffle": "Mots,séparés,par,virgules",
                pinpoint: "X,Y (ex: 50,50)",
                glitch: "Message glitch",
                slot: "Résultat (⭐⭐⭐)"
            };
            valInput.placeholder = placeholders[type] || "Valeur (Optionnel)";
        }

        function confirmAddStep() {
            const type = document.getElementById('new-step-type').value;
            const duration = parseInt(document.getElementById('new-step-duration').value) || 2000;
            const value = document.getElementById('new-step-value').value;

            const newStep = { id: Date.now(), type, duration, active: true };
            const effectiveValue = value || (type === 'word-shuffle' ? 'Synergie,Croissance,Innovation,Leadership,ROI,Performance,Stratégie,Agilité,Objectifs,Succès' : '');
            if (effectiveValue) {
                if (['audio', 'video', 'lottie'].includes(type)) {
                    newStep.url = effectiveValue;
                } else if (type === 'pinpoint') {
                    const parts = effectiveValue.split(',');
                    if (parts.length === 2) {
                        newStep.x = parseInt(parts[0].trim());
                        newStep.y = parseInt(parts[1].trim());
                    }
                } else {
                    newStep.value = effectiveValue;
                }
            }

            state.routines[state.activeRoutineIndex].steps.push(newStep);
            log("Ajout: " + type);
            // Don't clear form completely, just value maybe? Or close it? 
            // User might want to add multiple similar steps. Let's keep it but clear value.
            document.getElementById('new-step-value').value = '';

            scheduleSave(0);
            renderSteps();
        }

        function deleteStep(idx) {
            state.routines[state.activeRoutineIndex].steps.splice(idx, 1);
            log("Étape supprimée");
            scheduleSave(0);
            renderSteps();
        }

        function duplicateStep(idx) {
            const steps = state.routines[state.activeRoutineIndex].steps;
            const clone = JSON.parse(JSON.stringify(steps[idx]));
            steps.splice(idx + 1, 0, clone);
            log("Étape dupliquée");
            renderSteps();
            syncState(); /* Fixed: Ensure syncState is available or use socket emit directly if needed */
            scheduleSave(0);
        }

        let editingStepIdx = null;   // étape dont l'éditeur est ouvert
        let editSnapshot = null;     // réglages de l'étape à l'ouverture (pour Annuler)

        function editStep(idx) {
            if (editingStepIdx !== null && editingStepIdx !== idx) renderSteps(); // un seul éditeur à la fois
            const step = state.routines[state.activeRoutineIndex].steps[idx];
            editSnapshot = JSON.parse(JSON.stringify(step));
            const list = document.getElementById('steps-list');
            const items = list.querySelectorAll('.step-item');
            const item = items[idx];
            if (!item) return;

            let extraFields = '';
            if (step.type === 'reveal') {
                extraFields = `<label>Carte à révéler</label>${cardPicker('edit-val', step.value, 'code', 'AS')}`;
            } else if (step.type === 'video') {
                extraFields = `
                    <label>Fichier Vidéo (URL ou Upload)</label>
                    <div class="file-input-wrapper">
                        <button class="btn btn-secondary" onclick="document.getElementById('video-upload-${idx}').click()">UPLOAD FICHIER</button>
                        <input type="file" id="video-upload-${idx}" accept="video/*" style="display:none" onchange="uploadVideoFile(this, ${idx})">
                    </div>
                    <input id="edit-val" type="text" value="${step.url || ''}" placeholder="videos/mon-effet.mp4">
                    <p style="font-size:11px;color:#888;margin-top:5px;">Formats supportés: mp4, webm.</p>
                    <label style="margin-top:10px;">Remplissage de l'écran</label>
                    <select id="edit-video-fit">
                        <option value="contain" ${(!step.fitMode || step.fitMode === 'contain') ? 'selected' : ''}>Contenir (Bandes noires si ratio différent - Défaut)</option>
                        <option value="cover" ${step.fitMode === 'cover' ? 'selected' : ''}>Couvrir (Remplir tout l'écran, peut couper les bords)</option>
                    </select>
                `;
            } else if (step.type === 'audio') {
                extraFields = `
                    <label>Fichier Audio (URL ou Upload)</label>
                    <div class="file-input-wrapper">
                        <button class="btn btn-secondary" onclick="document.getElementById('audio-upload-${idx}').click()">UPLOAD FICHIER</button>
                        <input type="file" id="audio-upload-${idx}" accept="audio/*" style="display:none" onchange="uploadAudioFile(this, ${idx})">
                    </div>
                    <input id="edit-audio-url" type="text" value="${step.url || ''}" placeholder="audio/son.wav">
                    <div style="display:flex;gap:10px;">
                        <div style="flex:1"><label>Vol Début (0-1)</label><input id="edit-startVol" type="number" step="0.1" max="1" min="0" value="${step.startVol !== undefined ? step.startVol : 0.5}"></div>
                        <div style="flex:1"><label>Vol Fin (0-1)</label><input id="edit-endVol" type="number" step="0.1" max="1" min="0" value="${step.endVol !== undefined ? step.endVol : 1}"></div>
                    </div>
                    <label>Durée Fade (ms)</label>
                    <input id="edit-fadeMs" type="number" value="${step.fadeMs || step.duration || 2000}">
                    <p style="font-size:11px;color:#f39c12;margin-top:5px;">💡 Durée <b>0</b> : la musique se lance et la routine passe tout de suite à la suite (la musique continue). Ou mets « En même temps » sur l'étape suivante.</p>
                `;
            } else if (step.type === 'typing') {
                extraFields = `<label>Texte tapé</label><input id="edit-typing-text" type="text" value="${String(step.value || '').replace(/"/g, '&quot;')}" placeholder="Votre carte est…">`;
            } else if (step.type === 'mosaic') {
                extraFields = `
                    <label>Image de la mosaïque</label>
                    <div style="display:flex;gap:6px;">
                        <input id="edit-mosaic-img" type="text" value="${step.value || ''}" placeholder="Envoyer une image →" style="flex:1;">
                        <button type="button" class="btn btn-secondary" style="width:auto;padding:0 12px;" onclick="document.getElementById('edit-mosaic-file').click()">📤</button>
                        <input id="edit-mosaic-file" type="file" accept="image/*" style="display:none" onchange="handleFileUpload(this, 'edit-mosaic-img').then(() => commitStep(editingStepIdx))">
                    </div>
                    <p style="font-size:11px;color:#999;margin-top:5px;">Chaque téléphone affiche la couleur de sa place. Image simple et contrastée (logo, cœur, lettre). Réglage des rangs : onglet Show.</p>
                `;
            } else if (step.type === 'revealImage') {
                extraFields = `
                    <label>Image Finale (URL)</label>
                    <input id="edit-final-img" type="text" value="${step.value || ''}" placeholder="images/final.jpg">
                    <label>Images Shuffle (séparées par virgule)</label>
                    <textarea id="edit-shuffle-imgs" rows="3" placeholder="img1.jpg, img2.jpg...">${(step.images || []).join(', ')}</textarea>
                `;
            } else if (step.type === 'flash') {
                extraFields = `<div style="display:flex;gap:10px;align-items:center;">
                    <div style="flex:1"><label>Nombre de flashs</label><input id="edit-val" type="number" value="${step.value || 1}" min="1" max="20"></div>
                    <div style="flex:1"><label>Couleur</label><input id="edit-color" type="color" value="${step.color || '#ffffff'}"></div>
                    <div style="flex:1;padding-top:18px;"><label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input id="edit-vib" type="checkbox" ${step.vibrate ? 'checked' : ''}> Vibration</label></div>
                </div>`;
            } else if (step.type === 'words') {
                extraFields = `
                <label>Mots (séparés par virgules)</label>
                <input id="edit-words" type="text" value="${(step.words || []).join(', ')}" placeholder="MAGIE, MYSTÈRE, ILLUSION">
                <label>Mot final révélé</label>
                <input id="edit-val" type="text" value="${step.value || ''}" placeholder="LIBERTÉ">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:4px;">
                    <div><label style="font-size:11px;">Phase Lettres %</label><input id="edit-letterPct" type="number" value="${step.letterPct || 60}" min="10" max="90" style="max-width:70px;"></div>
                    <div><label style="font-size:11px;">Phase Mots %</label><input id="edit-wordPct" type="number" value="${step.wordPct || 30}" min="5" max="80" style="max-width:70px;"></div>
                    <div><label style="font-size:11px;">Vitesse initiale (ms)</label><input id="edit-startSpeed" type="number" value="${step.startSpeed || 800}" min="100" max="2000" style="max-width:70px;"></div>
                    <div><label style="font-size:11px;">Vitesse finale (ms)</label><input id="edit-endSpeed" type="number" value="${step.endSpeed || 120}" min="50" max="500" style="max-width:70px;"></div>
                    <div><label style="font-size:11px;">Pause finale (ms)</label><input id="edit-pauseMs" type="number" value="${step.pauseMs || 2000}" min="500" max="10000" style="max-width:70px;"></div>
                    <div><label style="font-size:11px;">Taille finale (vh)</label><input id="edit-finalSize" type="number" value="${step.finalSize || 10}" min="5" max="30" style="max-width:70px;"></div>
                </div>`;
            } else if (step.type === 'lottie') {
                extraFields = `<label>Fichier Lottie JSON</label><input id="edit-val" type="text" value="${step.url || ''}" placeholder="animations/explosion.json">`;
            } else if (step.type === 'dice') {
                const faces = [1, 2, 3, 4, 5, 6];
                const options = faces.map(f => `<option value="${f}" ${f === (step.value || 6) ? 'selected' : ''}>${f}</option>`).join('');
                extraFields = `<label>Face Finale</label><select id="edit-val">${options}</select>`;
            } else if (step.type === 'shuffle') {
                extraFields = `<label>Vitesse défilement (ms)</label><input id="edit-speed" type="number" value="${step.speed || 150}">`;
            } else if (step.type === 'emojis') {
                extraFields = `<label>Vitesse Initiale (ms)</label><input id="edit-speed" type="number" value="${step.speed || 1200}" placeholder="Plus petit = plus vite">`;
            } else if (step.type === 'cardFlip') {
                extraFields = `
                    <label>Carte Finale</label>${cardPicker('edit-val', step.value, 'path', 'AC')}
                    <label>Vitesse Animation (ms)</label><input id="edit-speed" type="number" value="${step.speed || 2000}">
                `;
            } else if (step.type === 'number') {
                extraFields = `<label>Nombre Final</label><input id="edit-val" type="text" value="${step.value || '42'}">`;
            } else if (step.type === 'glitch') {
                extraFields = `
                    <label>Message (Optionnel)</label><input id="edit-val" type="text" value="${step.value || ''}" placeholder="SYSTEM FAILURE">
                    <label>Vitesse Glitch (ms)</label><input id="edit-speed" type="number" value="${step.speed || 300}">
                `;
            } else if (step.type === 'heartbeat') {
                extraFields = `
                    <label>Intervalle Début (ms)</label><input id="edit-startSpeed" type="number" value="${step.startSpeed || 1000}">
                    <label>Intervalle Fin (ms)</label><input id="edit-endSpeed" type="number" value="${step.endSpeed || 200}">
                    <p style="font-size:11px;color:#888;margin-top:5px;">La vibration accélèrera progressivement de l'intervalle "Début" à "Fin" sur toute la durée de l'étape.</p>
                `;
            } else if (step.type === 'breathing') {
                extraFields = `
                    <label>Couleur (au plus fort)</label><input id="edit-val" type="color" value="${step.value || '#222222'}">
                    <label>Vitesse Cycle (ms)</label><input id="edit-speed" type="number" value="${step.speed || 4000}">
                `;
            } else if (step.type === 'countdown') {
                extraFields = `
                    <label>Commencer à</label><input id="edit-val" type="number" value="${step.value || 3}">
                    <label>Couleur</label><input id="edit-color" type="color" value="${step.color || '#ffffff'}">
                `;
            } else if (step.type === 'text') {
                extraFields = `
                    <label>Texte</label><input id="edit-val" type="text" value="${step.value || 'TEXTE'}">
                    <div style="display:flex;gap:10px;">
                        <div style="flex:1"><label>Couleur</label><input id="edit-color" type="color" value="${step.color || '#ffffff'}"></div>
                        <div style="flex:1"><label>Taille (vh)</label><input id="edit-size" type="number" value="${step.size || 12}"></div>
                    </div>
                    <div style="display:flex;gap:10px;margin-top:5px;">
                        <div style="flex:1">
                            <label>Alignement</label>
                            <select id="edit-align">
                                <option value="center" ${step.align === 'center' ? 'selected' : ''}>Centré</option>
                                <option value="left" ${step.align === 'left' ? 'selected' : ''}>Gauche</option>
                                <option value="right" ${step.align === 'right' ? 'selected' : ''}>Droite</option>
                            </select>
                        </div>
                        <div style="flex:1">
                            <label>Police</label>
                            <select id="edit-font">
                                <option value="sans-serif" ${step.font === 'sans-serif' ? 'selected' : ''}>Sans Serif</option>
                                <option value="serif" ${step.font === 'serif' ? 'selected' : ''}>Serif</option>
                                <option value="monospace" ${step.font === 'monospace' ? 'selected' : ''}>Monospace</option>
                            </select>
                        </div>
                    </div>
                    <div style="margin-top:5px;">
                        <label style="display:flex;align-items:center;gap:5px;">
                            <input id="edit-bold" type="checkbox" ${step.bold ? 'checked' : ''}> Gras (Bold)
                        </label>
                    </div>
                `;
            } else if (step.type === 'pulse' || step.type === 'beat') {
                extraFields = `
                    <label>Couleur</label><input id="edit-color" type="color" value="${step.color || '#ffffff'}">
                    <label>BPM / Vitesse</label><input id="edit-speed" type="number" value="${step.speed || 120}">
                `;
            } else if (step.type === 'spiral' || step.type === 'ripple' || step.type === 'wave') {
                extraFields = `<label>Vitesse Animation (ms)</label><input id="edit-speed" type="number" value="${step.speed || 3000}">`;
            } else if (step.type === 'color' || step.type === 'fade' || step.type === 'mask') {
                extraFields = `<label>Valeur / Couleur</label><input id="edit-val" type="text" value="${step.value || '#ff0000'}">`;
            } else if (step.type === 'zoom' || step.type === 'shake') {
                extraFields = `<label>Intensité</label><input id="edit-val" type="number" value="${step.value || 5}">`;
            } else if (step.type === 'slot') {
                extraFields = `
                    <label>Symboles (séparés par virgule)</label><input id="edit-symbols" type="text" value="${(step.symbols || []).join(', ')}" placeholder="🍒, 🍋, ⭐">
                    <label>Résultat Final (3 symboles)</label><input id="edit-val" type="text" value="${step.value || '⭐⭐⭐'}">
                `;
            } else if (step.type === 'pinpoint') {
                extraFields = `
                    <div style="display:flex;gap:10px;">
                        <div style="flex:1"><label>Position X (%)</label><input id="edit-x" type="number" value="${step.x || 50}"></div>
                        <div style="flex:1"><label>Position Y (%)</label><input id="edit-y" type="number" value="${step.y || 50}"></div>
                    </div>
                    <label>Couleur Cible</label><input id="edit-color" type="color" value="${step.color || '#ff0000'}">
                `;
            } else if (step.type === 'unlock') {
                extraFields = `<label>Emoji Cadenas</label><input id="edit-val" type="text" value="${step.value || '🔓'}">`;
            } else if (step.type === 'mirror') {
                extraFields = `
                    <label>Axe</label>
                    <select id="edit-val">
                        <option value="v" ${step.value === 'v' ? 'selected' : ''}>Vertical (Miroir V)</option>
                        <option value="h" ${step.value === 'h' ? 'selected' : ''}>Horizontal (Miroir H)</option>
                    </select>
                `;
            } else if (step.type === 'sparkle' || step.type === 'fire' || step.type === 'staticNoise' || step.type === 'starfield') {
                extraFields = `
                    <div style="display:flex;gap:10px;">
                        <div style="flex:1"><label>Intensité / Densité</label><input id="edit-val" type="number" value="${step.value || 50}"></div>
                        <div style="flex:1"><label>Couleur</label><input id="edit-color" type="color" value="${step.color || '#ffffff'}"></div>
                    </div>
                `;
            } else if (step.type === 'eye' || step.type === 'puzzle' || step.type === 'crystal' || step.type === 'snapshot') {
                extraFields = `<label>Durée / Vitesse (ms)</label><input id="edit-speed" type="number" value="${step.speed || 1000}">`;
            } else if (step.type === 'arrow') {
                extraFields = `<label>Animation</label><select id="edit-val">
                    <option value="static" ${step.value === 'static' ? 'selected' : ''}>Fixe</option>
                    <option value="bounce" ${step.value === 'bounce' ? 'selected' : ''}>Rebond</option>
                 </select>`;
            } else if (step.type === 'kinetic-text') {
                extraFields = `
                    <label>Texte à animer</label><input id="edit-val" type="text" value="${step.value || ''}" placeholder="MAGIE">
                `;
            } else if (step.type === 'word-shuffle') {
                extraFields = `
                    <label>Mots (séparés par virgules)</label><input id="edit-val" type="text" value="${step.value || ''}" placeholder="Mot1, Mot2, Mot3">
                    <label>Vitesse par mot (ms)</label><input id="edit-speed" type="number" value="${step.speed || 120}">
                `;
            } else if (step.type === 'invert-flash') {
                extraFields = `
                    <label>Vitesse Flash (ms)</label><input id="edit-speed" type="number" value="${step.speed || 180}">
                `;
            }

            item.innerHTML = `
                <div style="width:100%;display:flex;flex-direction:column;gap:10px;">
                    <div style="display:flex;gap:8px;align-items:center;">
                        <span style="font-weight:700;font-size:14px;">${STEP_ICONS[step.type] || ''} ${stepName(step.type)}</span>
                        <span style="font-size:11px;color:#34c759;margin-left:auto;">Enregistrement automatique</span>
                    </div>
                    <label>Durée</label>
                    ${durationControl('edit-dur', step.duration)}
                    <div class="start-row">
                        <label>Démarre
                            <select id="edit-start" ${idx === 0 ? 'disabled' : ''}>
                                <option value="after" ${step.start !== 'with' ? 'selected' : ''}>Après la précédente (quand tout est fini)</option>
                                <option value="with" ${step.start === 'with' ? 'selected' : ''}>En même temps que la précédente</option>
                            </select></label>
                        <label>Retard (s)<input id="edit-delay" type="number" min="0" step="0.5" value="${fmtSec((Number(step.delay) || 0) / 1000).replace(',', '.')}"></label>
                    </div>
                    <p class="start-help">« En même temps » : cet effet s'ajoute à celui du dessus (3 effets à la fois au maximum). Le retard décale son départ.</p>
                    ${extraFields}
                    <div style="display:flex;gap:8px;">
                        <button onclick="saveStep(${idx})" style="background:#34c759;color:#fff;border:none;padding:8px 15px;border-radius:8px;font-weight:600;cursor:pointer;flex:1;">✓ Fermer</button>
                        <button onclick="cancelStepEdit(${idx})" title="Revenir aux réglages d'avant l'ouverture" style="background:#333;color:#fff;border:none;padding:8px 15px;border-radius:8px;cursor:pointer;">↶ Annuler</button>
                        <button onclick="deleteStep(${idx})" style="background:#ff3b30;color:#fff;border:none;padding:8px 15px;border-radius:8px;cursor:pointer;">🗑</button>
                        <button onclick="duplicateStep(${idx})" style="background:#007aff;color:#fff;border:none;padding:8px 15px;border-radius:8px;cursor:pointer;">📋</button>
                    </div>
                </div>
            `;
            editingStepIdx = idx;
            if (!item.dataset.autosave) {
                item.dataset.autosave = '1';
                item.addEventListener('change', (e) => {
                    if (e.target.type === 'file' || editingStepIdx === null) return;
                    commitStep(editingStepIdx);
                });
            }
        }

        function saveStep(idx) {
            commitStep(idx);
            renderSteps();
        }

        function cancelStepEdit(idx) {
            const steps = state.routines[state.activeRoutineIndex].steps;
            if (editSnapshot && steps[idx]) steps[idx] = editSnapshot;
            editSnapshot = null;
            scheduleSave(0);
            renderSteps();
        }

        // Lit l'éditeur ouvert et enregistre (sans le fermer).
        function commitStep(idx) {
            const step = state.routines[state.activeRoutineIndex].steps[idx];
            const durInput = parseInt(document.getElementById('edit-dur').value);
            step.duration = isNaN(durInput) ? step.duration : durInput;
            const startSel = document.getElementById('edit-start');
            if (startSel) { if (startSel.value === 'with') step.start = 'with'; else delete step.start; }
            const delayIn = document.getElementById('edit-delay');
            if (delayIn) { const d = Math.round(Math.max(0, parseFloat(String(delayIn.value).replace(',', '.')) || 0) * 1000); if (d) step.delay = d; else delete step.delay; }
            delete step.persist;

            if (step.type === 'reveal') {
                const sel = document.getElementById('edit-val');
                if (sel) step.value = sel.value;
            } else if (step.type === 'video' || step.type === 'lottie') {
                const inp = document.getElementById('edit-val');
                if (inp) step.url = inp.value;
                if (step.type === 'video') {
                    const fitSelect = document.getElementById('edit-video-fit');
                    if (fitSelect) step.fitMode = fitSelect.value;
                }
            } else if (step.type === 'dice') {
                const sel = document.getElementById('edit-val');
                if (sel) step.value = parseInt(sel.value);
            } else if (step.type === 'audio') {
                let url = document.getElementById('edit-audio-url').value;
                // Fix: Strip local absolute path if present, keep only filename relative to public/audio/
                if (url.includes('/public/audio/')) {
                    url = 'audio/' + url.split('/public/audio/')[1];
                } else if (url.includes('\\public\\audio\\')) {
                    url = 'audio/' + url.split('\\public\\audio\\')[1];
                }
                step.url = url;
                step.startVol = parseFloat(document.getElementById('edit-startVol').value);
                step.endVol = parseFloat(document.getElementById('edit-endVol').value);
                step.fadeMs = parseInt(document.getElementById('edit-fadeMs').value);
            } else if (step.type === 'typing') {
                const tt = document.getElementById('edit-typing-text');
                if (tt) step.value = tt.value;
            } else if (step.type === 'mosaic') {
                const mi = document.getElementById('edit-mosaic-img');
                if (mi) step.value = mi.value.trim();
            } else if (step.type === 'revealImage') {
                step.value = document.getElementById('edit-final-img').value;
                const shuffleImgs = document.getElementById('edit-shuffle-imgs').value;
                step.images = shuffleImgs ? shuffleImgs.split(',').map(s => s.trim()).filter(s => s) : [];
            } else if (step.type === 'flash') {
                const chk = document.getElementById('edit-vib');
                const val = document.getElementById('edit-val');
                const col = document.getElementById('edit-color');
                if (chk) step.vibrate = chk.checked;
                if (val) step.value = parseInt(val.value) || 1;
                if (col) step.color = col.value;
            } else if (step.type === 'words') {
                const wordsInp = document.getElementById('edit-words');
                const valInp = document.getElementById('edit-val');
                if (wordsInp) step.words = wordsInp.value.split(',').map(w => w.trim()).filter(w => w);
                if (valInp) step.value = valInp.value;
                step.letterPct = parseInt(document.getElementById('edit-letterPct')?.value) || 60;
                step.wordPct = parseInt(document.getElementById('edit-wordPct')?.value) || 30;
                step.startSpeed = parseInt(document.getElementById('edit-startSpeed')?.value) || 800;
                step.endSpeed = parseInt(document.getElementById('edit-endSpeed')?.value) || 120;
                step.pauseMs = parseInt(document.getElementById('edit-pauseMs')?.value) || 2000;
                step.finalSize = parseInt(document.getElementById('edit-finalSize')?.value) || 10;
            } else if (step.type === 'heartbeat') {
                step.startSpeed = parseInt(document.getElementById('edit-startSpeed')?.value) || 1000;
                step.endSpeed = parseInt(document.getElementById('edit-endSpeed')?.value) || 200;
            } else if (step.type === 'cardFlip') {
                const cfVal = document.getElementById('edit-val');
                if (cfVal) step.value = cfVal.value;
            } else if (['number', 'glitch', 'breathing', 'countdown', 'color', 'fade', 'mask', 'unlock', 'mirror', 'sparkle', 'fire', 'staticNoise', 'starfield', 'arrow', 'zoom', 'shake', 'kinetic-text', 'word-shuffle'].includes(step.type)) {
                const gVal = document.getElementById('edit-val');
                const gColor = document.getElementById('edit-color');
                if (gVal) step.value = gVal.value;
                if (gColor) step.color = gColor.value;
            } else if (step.type === 'text') {
                step.value = document.getElementById('edit-val').value;
                step.color = document.getElementById('edit-color').value;
                step.size = parseInt(document.getElementById('edit-size').value);
                step.align = document.getElementById('edit-align').value;
                step.font = document.getElementById('edit-font').value;
                step.bold = document.getElementById('edit-bold').checked;
            } else if (step.type === 'pulse' || step.type === 'beat') {
                step.color = document.getElementById('edit-color').value;
                const spd = document.getElementById('edit-speed');
                if (spd) step.speed = parseInt(spd.value);
            } else if (step.type === 'slot') {
                step.value = document.getElementById('edit-val').value;
                step.symbols = document.getElementById('edit-symbols').value.split(',').map(s => s.trim());
            } else if (step.type === 'pinpoint') {
                step.x = parseInt(document.getElementById('edit-x').value);
                step.y = parseInt(document.getElementById('edit-y').value);
                step.color = document.getElementById('edit-color').value;
            }

            // Generic speed saver
            const speedInp = document.getElementById('edit-speed');
            if (speedInp) step.speed = parseInt(speedInp.value);

            log("Étape modifiée: " + step.type);
            scheduleSave();
        }

        function toggleStep(idx) {
            state.routines[state.activeRoutineIndex].steps[idx].active = !state.routines[state.activeRoutineIndex].steps[idx].active;
            renderSteps();
            scheduleSave(0);
        }

        function switchRoutine(idx) {
            state.activeRoutineIndex = parseInt(idx);
            log("Routine: " + state.routines[idx].name);
            renderSteps();
            const tagsInput = document.getElementById('routine-tags-input');
            if (tagsInput) tagsInput.value = (state.routines[idx].tags || []).join(', ');
            refreshRemote();
            scheduleSave(0);
        }

        function toggleGuide() {
            document.getElementById('step-guide').classList.toggle('visible');
        }

        // === FULLSCREEN & HIDE ADDRESS BAR TACTIC ===
        function requestFullscreenAndScroll() {
            if (!matchMedia('(pointer: coarse)').matches) return; // jamais de plein écran sur ordinateur
            try {
                if (document.documentElement.requestFullscreen) {
                    document.documentElement.requestFullscreen().catch(e => console.log(e));
                } else if (document.documentElement.webkitRequestFullscreen) { /* Safari */
                    document.documentElement.webkitRequestFullscreen().catch(e => console.log(e));
                }
            } catch (err) { }

            // Fake scroll to hide address bar on mobile browsers
            setTimeout(() => {
                window.scrollTo(0, 1);
            }, 100);
        }

        function toggleLogs(enabled) {
            state.logsEnabled = enabled;
            document.getElementById('debug-log').style.display = enabled ? 'block' : 'none';
            socket.emit('state-update', state);
        }

        function updateZoom(val) {
            document.getElementById('zoom-val').innerText = val;
            document.getElementById('logo-img').style.transform = `scale(${val / 100})`;
        }

        function updateBlur(val) {
            document.getElementById('blur-val').innerText = val;
            const blurContainer = document.getElementById('blur-bg-container');
            if (blurContainer) {
                if (state.logoUrl && val > 0) {
                    blurContainer.style.display = 'block';
                    blurContainer.style.backgroundImage = `url(${state.logoUrl})`;
                    blurContainer.style.backgroundSize = 'cover';
                    blurContainer.style.backgroundPosition = 'center';
                    blurContainer.style.filter = `blur(${val}px)`;
                    blurContainer.style.opacity = '0.5';
                } else {
                    blurContainer.style.display = 'none';
                    blurContainer.style.backgroundImage = 'none';
                }
            }
        }

        function previewLogo(url) {
            const img = document.getElementById('logo-img');
            if (url) { img.src = url; img.style.display = 'block'; } else img.style.display = 'none';
        }

        function generateAdminQR() {
            const qrContainer = document.createElement('div');

            // Generate QR Code dynamically pointing to the CURRENT host, not hardcoded
            const targetUrl = 'https://' + window.location.host;

            const rawSize = 500;
            const padding = 40;
            const finalSize = rawSize + (padding * 2);

            new QRCode(qrContainer, {
                text: targetUrl,
                width: rawSize,
                height: rawSize,
                colorDark: "#000000",
                colorLight: "#ffffff",
                correctLevel: QRCode.CorrectLevel.H
            });

            // Need to wait slightly longer for qrcode.js to append the canvas
            setTimeout(() => {
                const rawCanvas = qrContainer.querySelector('canvas');
                if (!rawCanvas) {
                    notify("Erreur lors de la génération du QR Code.", 'error');
                    return;
                }

                // Add quiet zone (padding) around QR code for maximum scannability
                const paddedCanvas = document.createElement('canvas');
                paddedCanvas.width = finalSize;
                paddedCanvas.height = finalSize;
                const ctx = paddedCanvas.getContext('2d');

                // Fill white background for the padded area
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, finalSize, finalSize);

                // Draw raw QR code in the middle
                ctx.drawImage(rawCanvas, padding, padding);

                const finalize = () => {
                    const dataUrl = paddedCanvas.toDataURL("image/png");
                    document.getElementById('admin-connect-logo-url-input').value = dataUrl;
                    state.adminConnectLogoUrl = dataUrl;
                    saveAll();
                    updateUI();
                    notify("QR Code généré pour : " + targetUrl, 'ok');
                };

                if (state.logoUrl) {
                    const img = new Image();
                    img.crossOrigin = "Anonymous";
                    let proxyAttempts = 0;

                    img.onload = () => {
                        const maxLogoSize = 120;
                        let drawWidth = maxLogoSize;
                        let drawHeight = maxLogoSize;

                        // Maintain aspect ratio to avoid distortion
                        if (img.width && img.height) {
                            const ratio = img.width / img.height;
                            if (ratio > 1) { // Landscape or square
                                drawHeight = maxLogoSize / ratio;
                            } else { // Portrait
                                drawWidth = maxLogoSize * ratio;
                            }
                        }

                        const posX = (finalSize - drawWidth) / 2;
                        const posY = (finalSize - drawHeight) / 2;

                        // Fill white background for logo (with inner padding)
                        ctx.fillStyle = '#ffffff';
                        ctx.beginPath();
                        ctx.roundRect(posX - 8, posY - 8, drawWidth + 16, drawHeight + 16, 10);
                        ctx.fill();

                        // Draw logo
                        ctx.drawImage(img, posX, posY, drawWidth, drawHeight);
                        finalize();
                    };

                    img.onerror = () => {
                        if (!state.logoUrl.startsWith('data:')) {
                            if (proxyAttempts === 0) {
                                proxyAttempts++;
                                log("CORS bloqué : Tentative via corsproxy.io...");
                                img.src = 'https://corsproxy.io/?' + encodeURIComponent(state.logoUrl);
                            } else if (proxyAttempts === 1) {
                                proxyAttempts++;
                                log("CORS toujours bloqué : Tentative 2 via codetabs...");
                                img.src = 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(state.logoUrl);
                            } else {
                                log("Échec total du chargement du logo pour le QR Code.");
                                finalize(); // Proceed without custom logo if all proxies fail
                            }
                        } else {
                            log("Erreur inévitable de chargement Base64.");
                            finalize();
                        }
                    }

                    img.src = state.logoUrl;
                } else {
                    finalize();
                }
            }, 500); // Increased timeout to ensure QRCode lib finishes rendering
        }

        async function handleFileUpload(input, targetId) {
            const file = input.files[0]; if (!file) return;

            // Delete old file if there's an existing one to avoid storage spam
            await adminDeleteUpload(document.getElementById(targetId).value);

            log(`Upload de "${file.name}" en cours...`);
            try {
                const url = await adminUpload(file, 'image');
                document.getElementById(targetId).value = url;
                if (targetId === 'logo-url-input') previewLogo(url);
                log("Image hébergée avec succès", "#34c759");
                notify("Image envoyée ✓", 'ok');
                scheduleSave(0);
            } catch (err) {
                log("Erreur upload image: " + err.message, "#ff3b30");
                notify("Envoi de l'image impossible : " + err.message, 'error');
                console.error("Upload error:", err);
            }
        }

        // Listeners for config changes
        document.getElementById('toggle-debug').addEventListener('change', (e) => {
            state.debug = e.target.checked;
            log("Debug mode (Public): " + (state.debug ? "ON" : "OFF"));
            scheduleSave(0);
        });

        // Gestes
        const logoScreen = document.getElementById('logo-screen');
        const connectScreen = document.getElementById('connect-screen');

        [logoScreen, connectScreen].forEach(el => {
            el.addEventListener('touchstart', (e) => {
                if (e.touches.length === 1) {
                    lpTimer = setTimeout(() => { openPanel(); if (navigator.vibrate) navigator.vibrate(50); }, 1000);
                }
            });
            // Desktop: double-click to open panel
            el.addEventListener('dblclick', () => { openPanel(); });
        });

        window.addEventListener('touchend', () => clearTimeout(lpTimer));

        document.addEventListener('touchstart', (e) => {
            if (e.touches.length === 3) {
                const t = setTimeout(() => { if (e.touches.length === 3) socket.emit('promote-to-admin'); }, 2000);
                document.addEventListener('touchend', () => clearTimeout(t), { once: true });
            }
        });

        connectScreen.addEventListener('click', () => {
            if (document.getElementById('settings-panel').classList.contains('open')) return;

            // Priority 1: Fullscreen
            requestFullscreenAndScroll();

            // Priority 2: UI switch
            hasStarted = true;
            document.getElementById('connect-screen').classList.remove('active');
            document.getElementById('connect-screen').style.display = 'none';
            document.getElementById('logo-screen').classList.add('active');
            document.getElementById('logo-screen').style.display = 'flex';
            log("Écran Participer cliqué, passage au Logo Screen");
            updateUI();

            // Priority 3: Auto-trigger logo for the show (saving 1 click)
            if (showStep === 0) {
                log("Auto-Trigger: Show Logo");
                socket.emit('admin-show-logo');
            }
        });

        // Add fullscreen and scroll on logo click
        logoScreen.addEventListener('click', () => {
            requestFullscreenAndScroll();
            if (document.getElementById('settings-panel').classList.contains('open')) return;
            if (showStep === 0) {
                log("Trigger: Show Logo");
                socket.emit('admin-show-logo');
            } else {
                log("Trigger: Lancement (" + state.sequenceDelay + "s)");
                socket.emit('admin-trigger', { delay: state.sequenceDelay });
            }
        });

        function openPanel() { document.getElementById('settings-panel').classList.add('open'); refreshRemote(); log("Panel ouvert"); }
        function closePanel() {
            if (editingStepIdx !== null) commitStep(editingStepIdx);
            if (saveTimer) pushState();
            document.getElementById('settings-panel').classList.remove('open');
            log("Panel fermé");
        }

        function saveAll() {
            log("Sauvegarde...");
            pushState();
        }

        // === PRÉVISUALISATION SÉQUENCE ===
        socket.on('start-sequence', (data) => {
            log("▶ Séquence: " + data.routine.name, "#007aff");
            currentRun = { routine: data.routine, targetTime: data.targetTime };
            document.getElementById('logo-screen').style.display = 'none';
            document.getElementById('engine-screen').style.display = 'flex';
            runPreview(data.routine, data.targetTime);
        });

        socket.on('reset-sequence', () => {
            log("Reset reçu");
            currentRun = null;
            // Arrête la séquence en cours sur l'admin (sinon elle continuait et redirigeait l'admin à la fin).
            if (currentSequenceFrame) window.cancelPreview = true;
            document.getElementById('engine-screen').style.display = 'none';
            document.getElementById('logo-screen').style.display = 'flex';
            document.body.className = '';
        });

        // Aperçu : même moteur que la page spectateur (engine.js), sans vibration.
        CCEngine.configure({ log: (m) => log(m), preview: true });
        let currentSequenceFrame = null; // non nul pendant une séquence (lu par reset-sequence)

        function previewEnd() {
            currentSequenceFrame = null;
            CCEngine.clearStepLayers();
            document.getElementById('engine-screen').style.filter = 'none';
        }

        function runPreview(routine, targetTime) {
            CCEngine.stop();
            CCEngine.clearStepLayers();
            window.cancelPreview = false; // un arrêt demandé avant ce lancement ne doit pas le tuer
            currentSequenceFrame = 1;
            CCEngine.run(routine, targetTime, {
                now: () => Date.now() + serverOffset,
                shouldStop: () => window.cancelPreview,
                onStop: () => {
                    log("Prévisualisation interrompue.");
                    previewEnd();
                    document.getElementById('settings-panel').classList.remove('preview-mode');
                    document.getElementById('close-preview-btn').style.display = 'none';
                    document.getElementById('engine-screen').style.display = 'none';
                    document.getElementById('logo-screen').style.display = 'flex';
                    window.cancelPreview = false;
                },
                onFinish: () => {
                    previewEnd();
                    if (routine.isPreview) {
                        log("Fin de l'étape de prévisualisation ✓", "#34c759");
                        stopPreview();
                        return;
                    }
                    if (state.redirectionUrl) {
                        log("Séquence terminée ✓ Redirection vers " + state.redirectionUrl, "#34c759");
                        window.location.href = state.redirectionUrl;
                        return;
                    }
                    document.getElementById('engine-screen').style.display = 'none';
                    document.getElementById('engine-screen').style.backgroundColor = 'transparent';
                    document.getElementById('logo-screen').style.display = 'flex';
                    log("Séquence terminée ✓", "#34c759");
                }
            });
        }

        function previewBgAnim() {
            const select = document.getElementById('bg-anim-select');
            const animClass = select.value;
            if (!animClass) { updateUI(); return; }
            log("Test de l'animation de fond : " + animClass);
            const bgContainer = document.getElementById('bg-anim-container');
            bgContainer.className = 'bg-anim-container ' + animClass;
            bgContainer.style.display = 'block';
            peek(select, 4000, () => updateUI());
        }

        function previewStep(idx) {
            const step = state.routines[state.activeRoutineIndex].steps[idx];
            if (!step) return;
            log("Test de l'étape isolée : " + step.type);

            closePanel();
            window.cancelPreview = false;
            document.getElementById('close-preview-btn').style.display = 'block';
            document.getElementById('logo-screen').style.display = 'none';
            document.getElementById('connect-screen').style.display = 'none';
            document.getElementById('engine-screen').style.display = 'flex';
            document.getElementById('engine-screen').style.zIndex = '9000'; // Make sure it's above everything except close btn

            // Create a temporary routine with just this one step and flag it
            const tempRoutine = {
                name: "Preview",
                isPreview: true,
                steps: [Object.assign({}, step, { active: true, start: 'after', delay: 0 })]
            };

            runPreview(tempRoutine, Date.now() + serverOffset + 50); // Start slightly in the future using synced time
        }

        function stopPreview() {
            window.cancelPreview = true;
            CCEngine.stop();
            previewEnd();
            window.cancelPreview = false;

            if (document.getElementById('close-preview-btn')) document.getElementById('close-preview-btn').style.display = 'none';
            if (document.getElementById('engine-screen')) document.getElementById('engine-screen').style.zIndex = '500';

            // Clean up visual messes from isolated step preview
            document.body.className = '';
            document.body.style.backgroundColor = state.bgColor || '#000';
            if (document.getElementById('engine-screen')) document.getElementById('engine-screen').style.backgroundColor = 'transparent';
            if (document.getElementById('emoji-display')) document.getElementById('emoji-display').innerText = '';
            if (document.getElementById('media-display')) document.getElementById('media-display').style.display = 'none';
            if (document.getElementById('video-display')) document.getElementById('video-display').style.display = 'none';
            if (document.getElementById('arrow')) document.getElementById('arrow').style.display = 'none';
            if (document.getElementById('engine-screen')) document.getElementById('engine-screen').style.display = 'none';

            // Revert to normal UI state
            updateUI();

            // Re-open settings panel if it was an individual step preview (indicated by hasStarted context loosely)
            if (hasStarted) {
                if (document.getElementById('logo-screen')) document.getElementById('logo-screen').style.display = 'flex';
            } else {
                if (document.getElementById('connect-screen')) document.getElementById('connect-screen').style.display = 'flex';
            }
            openPanel();
        }

        async function uploadAudioFile(input, stepIdx) {
            const file = input.files[0];
            if (!file) return;

            const btn = input.previousElementSibling;
            const originalText = btn.innerText;
            btn.innerText = "UPLOADING...";
            btn.disabled = true;

            const urlInput = document.getElementById('edit-audio-url');
            const currentUrl = urlInput ? urlInput.value : '';
            await adminDeleteUpload(currentUrl);

            try {
                const uploadPath = await adminUpload(file, 'audio');
                log("Audio hébergé(e) avec succès", "#34c759");

                if (urlInput) urlInput.value = uploadPath;

                btn.innerText = "✅ OK";
                setTimeout(() => { btn.innerText = originalText; btn.disabled = false; }, 2000);

            } catch (error) {
                console.error("Erreur upload:", error);
                log("Erreur upload audio: " + error.message, "#f00");
                btn.innerText = "ERREUR";
                setTimeout(() => { btn.innerText = "UPLOAD FICHIER"; btn.disabled = false; }, 2000);
            }
        }

        async function uploadVideoFile(input, stepIdx) {
            const file = input.files[0];
            if (!file) return;

            const btn = input.previousElementSibling;
            const originalText = btn.innerText;
            btn.innerText = "UPLOADING...";
            btn.disabled = true;

            const urlInput = input.parentElement.nextElementSibling;
            const currentUrl = urlInput ? urlInput.value : '';
            await adminDeleteUpload(currentUrl);

            try {
                const uploadPath = await adminUpload(file, 'video');
                log("Vidéo hébergé(e) avec succès", "#34c759");

                if (urlInput && urlInput.id === 'edit-val') {
                    urlInput.value = uploadPath;
                }

                btn.innerText = "✅ OK";
                setTimeout(() => { btn.innerText = originalText; btn.disabled = false; }, 2000);

            } catch (error) {
                console.error("Erreur upload:", error);
                log("Erreur upload vidéo: " + error.message, "#f00");
                btn.innerText = "ERREUR";
                setTimeout(() => { btn.innerText = "UPLOAD FICHIER"; btn.disabled = false; }, 2000);
            }
        }
