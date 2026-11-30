// CrowdConnect : code de index.html (sorti de la page pour être mis en cache)
        // ?apercu : page chargée dans la galerie d'effets de l'admin. Pas de connexion au serveur.
        const APERCU = new URLSearchParams(location.search).has('apercu');
        const socket = io({ autoConnect: !APERCU });
        let serverOffset = 0;
        let config = {};
        let hasStarted = false;
        const logBox = null; // Désactivé

        // === WEB AUDIO API SYNTHESIZER (Machine à écrire sonore) ===
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        function playTickSound() {
            if (audioCtx.state === 'suspended') return; // Mute if not unlocked yet
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.connect(gain);
            gain.connect(audioCtx.destination);

            osc.type = 'sine';
            osc.frequency.setValueAtTime(800, audioCtx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(100, audioCtx.currentTime + 0.05);

            // Subliminal volume (5%)
            gain.gain.setValueAtTime(0.05, audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.05);

            osc.start(audioCtx.currentTime);
            osc.stop(audioCtx.currentTime + 0.05);
        }

        function log(msg) {
            const time = new Date().toLocaleTimeString();
            console.log(`[PUBLIC ${time}] ${msg}`);
            // Nettoyage complet : plus d'écriture dans le DOM
        }

        // === ANTI-VEILLE (silence.mp4 + WakeLock API) ===
        let noSleepVideo = null;
        let wakeLockSentinel = null;
        let noSleepActive = false;

        function createNoSleepVideo() {
            const v = document.createElement('video');
            v.setAttribute('playsinline', '');
            v.setAttribute('muted', '');
            v.setAttribute('loop', '');
            v.muted = true;
            v.style.cssText = 'position:fixed;top:-1px;left:-1px;width:1px;height:1px;opacity:0.01;pointer-events:none;z-index:-1;';
            v.src = 'silence.mp4';
            document.body.appendChild(v);
            return v;
        }

        function enableNoSleep() {
            // Toujours relancer : iOS met la vidéo en pause et relâche le WakeLock quand l'écran est quitté.
            // Vidéo silence.mp4 (fonctionne sur iOS Safari)
            if (!noSleepVideo) noSleepVideo = createNoSleepVideo();
            const p = noSleepVideo.play();
            if (p) p.then(() => {
                noSleepActive = true;
                // log("NoSleep vidéo activé ✓"); // Silencieux
            }).catch(e => {
                // Silencieux pour le public
                console.log("NoSleep vidéo non supporté (normal sur desktop)");
            });
            // Bonus: WakeLock API (Chrome, Safari 16.4+)
            if ('wakeLock' in navigator && (!wakeLockSentinel || wakeLockSentinel.released)) {
                navigator.wakeLock.request('screen').then(s => {
                    wakeLockSentinel = s;
                    log("WakeLock API activé ✓");
                    s.addEventListener('release', () => { log("WakeLock relâché"); });
                }).catch(() => { });
            }
        }

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && hasStarted) {
                enableNoSleep();
            }
        });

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
                window.scrollTo(0, 100);
            }, 100);
        }

        // === BOUTON PARTICIPER ===
        const connectScreen = document.getElementById('connect-screen');

        function startExperience(e) {
            if (e) e.preventDefault();

            if (navigator.vibrate) navigator.vibrate([10, 30, 10]);

            // Priority 1: Request Fullscreen on user gesture immediately
            requestFullscreenAndScroll();
            initGyroParallax();

            // Priority 2: Unlock Audio
            try { if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume(); } catch (e) { }
            const audioEl = document.getElementById('audio-player');
            if (audioEl) {
                audioEl.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
                audioEl.play().catch(e => console.log("Audio unlock failed/blocked", e));
            }

            // Priority 3: State updates and UI transition
            hasStarted = true;
            document.getElementById('connect-screen').classList.remove('active');
            document.getElementById(needSeat() ? 'seat-screen' : 'logo-screen').classList.add('active');
            log("Expérience démarrée ✓ (Audio Unlocked & FS Requested)");

            // Priority 4: NoSleep and Logo UI
            enableNoSleep();
            socket.emit('ready');
            updateLogoDisplay();

            // Priority 5: charger les médias pendant que le public attend
            preloadAllCards();
            preloadManifest();

            if (!config.bgAnimPersist) {
                const bgContainer = document.getElementById('bg-anim-container');
                if (bgContainer) {
                    bgContainer.className = 'bg-anim-container';
                    bgContainer.style.display = 'none';
                }
                const blurContainer = document.getElementById('blur-bg-container');
                if (blurContainer) {
                    blurContainer.style.display = 'none';
                }
            }
        }

        connectScreen.addEventListener('click', startExperience);
        connectScreen.addEventListener('touchstart', startExperience, { passive: false });

        // Add fullscreen capability to logo click just in case
        document.getElementById('logo-screen').addEventListener('click', () => {
            requestFullscreenAndScroll();
        });

        // === GESTE SECRET 3 DOIGTS ===
        let fingersCount = 0;
        document.addEventListener('touchstart', (e) => {
            fingersCount = e.touches.length;
            if (fingersCount === 3) {
                const timer = setTimeout(() => {
                    if (fingersCount === 3) { log("Demande Admin..."); socket.emit('promote-to-admin'); }
                }, 2000);
                document.addEventListener('touchend', () => { clearTimeout(timer); fingersCount = 0; }, { once: true });
            }
        });

        socket.on('admin-granted', () => {
            log("Admin accordé! Redirection...");
            window.location.href = '/admin.html';
        });

        // === CONNEXION SOCKET ===
        socket.on('connect', () => {
            log("Connecté: " + socket.id);
            syncClock();
        });

        // === SYNCHRO D'HORLOGE ===
        // 8 mesures, on garde celle dont l'aller-retour est le plus court (la plus fiable).
        // Refaite toutes les 30 s, sauf pendant une séquence pour éviter tout saut à l'écran.
        let clockSyncBusy = false;
        function syncClock() {
            if (clockSyncBusy || !socket.connected) return;
            clockSyncBusy = true;
            const SAMPLES = 8;
            let best = null, received = 0;
            const finish = () => {
                clockSyncBusy = false;
                if (best && !sequenceRunning) {
                    serverOffset = best.offset;
                    log("Offset serveur: " + Math.round(serverOffset) + "ms (aller-retour " + Math.round(best.rtt) + "ms)");
                }
            };
            const guard = setTimeout(finish, 5000);
            for (let i = 0; i < SAMPLES; i++) {
                setTimeout(() => {
                    const sent = performance.now();
                    const sentWall = Date.now();
                    socket.emit('sync-time', sentWall, (serverTime) => {
                        const rtt = performance.now() - sent;
                        if (!best || rtt < best.rtt) best = { rtt, offset: serverTime - (sentWall + rtt / 2) };
                        if (++received === SAMPLES) { clearTimeout(guard); finish(); }
                    });
                }, i * 150);
            }
        }
        setInterval(syncClock, 30000);

        // === PRÉCHARGEMENT DES MÉDIAS ===
        const preloadedImages = new Map();
        const preloadedMedia = new Map();
        const IMAGE_URL = /^data:image\/|\.(jpe?g|png|gif|webp)(\?.*)?$/i;

        function preloadImage(url) {
            if (!url || preloadedImages.has(url)) return;
            const img = new Image();
            img.decoding = 'async';
            img.src = url;
            preloadedImages.set(url, img);
        }

        // Tout le jeu est chargé (1 Mo) : impossible de deviner la carte du tour en regardant le réseau.
        function preloadAllCards() {
            const codes = ['1B', '1J', '2J'];
            for (const r of 'A23456789TJQK') for (const c of 'CDHS') codes.push(r + c);
            codes.forEach(code => preloadImage(`cards/${code}.webp`));
        }

        function preloadMediaUrl(url, kind) {
            if (!url || preloadedMedia.has(url)) return;
            const el = document.createElement(kind);
            el.preload = 'auto';
            el.muted = true;
            if (kind === 'video') el.setAttribute('playsinline', '');
            el.src = url;
            el.load();
            preloadedMedia.set(url, el);
        }

        function preloadManifest() {
            if (!hasStarted || !config.preload) return;
            (config.preload.audio || []).forEach(u => preloadMediaUrl(u, 'audio'));
            (config.preload.video || []).forEach(u => preloadMediaUrl(u, 'video'));
        }

        // Au déclenchement : profiter du délai avant le top pour charger tout ce que la routine utilise.
        function preloadRoutine(routine) {
            let firstVideo = null;
            for (const step of routine.steps) {
                if (!step || !step.active) continue;
                if (step.type === 'reveal' && step.value) preloadImage(`cards/${step.value}.webp`);
                [step.value, step.url, ...(Array.isArray(step.images) ? step.images : [])].forEach(v => {
                    if (typeof v === 'string' && IMAGE_URL.test(v.trim())) preloadImage(v.trim());
                });
                if (step.type === 'audio' && step.url) preloadMediaUrl(step.url, 'audio');
                if (step.type === 'video' && step.url) {
                    if (!firstVideo) firstVideo = step.url; else preloadMediaUrl(step.url, 'video');
                }
            }
            // La première vidéo est chargée directement dans le lecteur : elle démarre sans attente.
            const videoVid = document.getElementById('video-display');
            if (firstVideo && videoVid.getAttribute('data-primed-url') !== firstVideo && videoVid.getAttribute('data-current-url') !== firstVideo) {
                videoVid.preload = 'auto';
                videoVid.src = firstVideo;
                videoVid.setAttribute('data-primed-url', firstVideo);
                videoVid.load();
            }
        }

        socket.on('disconnect', () => log("Déconnecté du serveur!"));

        socket.on('spectator-count', (data) => log("Spectateurs: " + data.count));

        socket.on('state-update', (state) => {
            config = state;
            log("State reçu: " + (state.routines ? state.routines.length : 0) + " routines, logo=" + (state.logoVisible ? "visible" : "caché"));
            updateLogoDisplay();
            preloadManifest();
            document.getElementById('redirection-btn').href = state.redirectionUrl || '#';
            // Apply background color and animations
            if (state.bgColor) {
                document.body.style.backgroundColor = state.bgColor;
                document.documentElement.style.backgroundColor = state.bgColor;
                document.getElementById('logo-screen').style.background = 'transparent';
                document.getElementById('connect-screen').style.background = 'transparent';
            }

            const bgContainer = document.getElementById('bg-anim-container');
            if (bgContainer) {
                if (!hasStarted || state.bgAnimPersist) {
                    bgContainer.className = 'bg-anim-container ' + (state.bgAnim || '');
                    bgContainer.style.display = 'block';
                } else {
                    bgContainer.className = 'bg-anim-container';
                    bgContainer.style.display = 'none';
                }
            }

            const blurContainer = document.getElementById('blur-bg-container');
            if (blurContainer) {
                if ((!hasStarted || state.bgAnimPersist) && state.logoUrl && state.logoBlur > 0) {
                    blurContainer.style.display = 'block';
                    blurContainer.style.backgroundImage = `url(${state.logoUrl})`;
                    blurContainer.style.backgroundSize = 'cover';
                    blurContainer.style.backgroundPosition = 'center';
                    blurContainer.style.filter = `blur(${state.logoBlur}px)`;
                    blurContainer.style.opacity = '0.5';
                } else {
                    blurContainer.style.display = 'none';
                    blurContainer.style.backgroundImage = 'none';
                }
            }
        });

        function updateLogoDisplay() {
            if (!hasStarted) {
                const connectImg = document.getElementById('connect-logo-img');
                if (connectImg) {
                    if (config.connectLogoUrl) {
                        connectImg.src = config.connectLogoUrl;
                        connectImg.style.display = 'block';
                        connectImg.style.transform = `scale(${(config.logoZoom || 100) / 100})`;
                    } else if (config.logoUrl && config.logoVisible) {
                        // Fallback to main logo if connect logo is not set but main logo is visible
                        connectImg.src = config.logoUrl;
                        connectImg.style.display = 'block';
                        connectImg.style.transform = `scale(${(config.logoZoom || 100) / 100})`;
                    } else {
                        connectImg.style.display = 'none';
                    }
                }
                const connectTagline = document.getElementById('connect-tagline-text');
                if (connectTagline) {
                    if (config.connectTagline !== undefined) {
                        connectTagline.innerText = config.connectTagline;
                    } else {
                        connectTagline.innerText = 'EXPÉRIENCE INTERACTIVE';
                    }
                }
            }

            if (!hasStarted) return;
            const img = document.getElementById('logo-img');
            if (config.logoUrl && config.logoVisible) {
                img.src = config.logoUrl;
                img.style.display = 'block';
                img.style.transform = `scale(${(config.logoZoom || 100) / 100})`;
                log("Logo affiché (zoom " + (config.logoZoom || 100) + "%)");
            } else {
                img.style.display = 'none';
            }
            // Tagline personnalisable
            const tagline = document.getElementById('tagline-text');
            if (tagline) {
                if (config.tagline !== undefined) {
                    tagline.innerText = config.tagline;
                } else {
                    tagline.innerText = 'Réaliser une expérience.';
                }
            }
        }

        // === SÉQUENCE ===
        let sequenceRunning = false;
        let runningTargetTime = null;

        socket.on('start-sequence', (data) => {
            // Reconnexion en plein show : le serveur renvoie la séquence déjà en cours, on ne la relance pas.
            if (sequenceRunning && runningTargetTime === data.targetTime) return;
            log("Séquence reçue! " + data.routine.name + " (" + data.routine.steps.length + " étapes)");
            sequenceRunning = true;
            runningTargetTime = data.targetTime;
            preloadRoutine(data.routine);
            runRoutine(data.routine, data.targetTime);
        });

        // Reset sans recharger la page : le public garde le son débloqué, le plein écran et l'anti-veille.
        socket.on('reset-sequence', () => {
            log("Reset reçu");
            try { resetStage(); } catch (err) { console.error(err); window.location.reload(); }
        });

        const FLOATING_LAYERS = ['spotlight-overlay', 'scratch-canvas', 'typing-display', 'shatter-overlay', 'iris-overlay',
            'invert-flash-overlay', 'smoke-overlay', 'kinetic-text-overlay', 'word-shuffle-overlay'];

        function resetStage() {
            CCEngine.stop(); // arrête la boucle en cours
            sequenceRunning = false;
            runningTargetTime = null;

            document.querySelectorAll('audio').forEach(a => { a.pause(); });
            const videoVid = document.getElementById('video-display');
            videoVid.pause();
            videoVid.removeAttribute('data-current-url');
            videoVid.removeAttribute('data-primed-url');
            videoVid.removeAttribute('src');
            videoVid.load();

            if (window._blowInterval) { clearInterval(window._blowInterval); window._blowInterval = null; }
            window._audioContextInited = false;

            clearStepLayers();
            FLOATING_LAYERS.forEach(id => {
                const el = document.getElementById(id);
                if (!el) return;
                el.style.display = 'none';
                delete el.dataset.inited;
                delete el.dataset.value;
            });
            ['smoke-overlay', 'kinetic-text-overlay', 'shatter-overlay', 'typing-display'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.innerHTML = '';
            });
            const scratch = document.getElementById('scratch-canvas');
            if (scratch && scratch.getContext) scratch.getContext('2d').clearRect(0, 0, scratch.width, scratch.height);

            const engine = document.getElementById('engine-screen');
            engine.style.filter = '';
            const body = document.getElementById('main-body');
            body.className = '';
            body.style.transform = '';
            body.style.transition = '';
            body.style.animation = '';
            body.style.backgroundColor = config.bgColor || '';

            document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
            document.getElementById(hasStarted ? 'logo-screen' : 'connect-screen').classList.add('active');
            updateLogoDisplay();
        }

        // Le rendu des étapes vit dans engine.js (moteur partagé avec l'aperçu admin).
        CCEngine.configure({ log: log, playTick: playTickSound });
        const clearStepLayers = () => CCEngine.clearStepLayers();

        function runRoutine(routine, targetTime) {
            document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
            document.getElementById('engine-screen').classList.add('active');
            log("Moteur démarré, attente sync...");
            CCEngine.run(routine, targetTime, { now: () => Date.now() + serverOffset, onFinish: finishRoutine });
        }

        function finishRoutine() {
            log("Routine terminée! Redirection immédiate...");
            sequenceRunning = false;
            runningTargetTime = null;
            document.querySelectorAll('audio').forEach(a => a.pause()); // Stop audio
            CCEngine.clearStepLayers(); // aucun reste par-dessus l'écran final (calques, fond)
            document.getElementById('engine-screen').classList.remove('active');
            // document.getElementById('final-screen').classList.add('active'); // Skipped per user request
            // 47 : écran final réglable ; redirection après un délai (0 = immédiate)
            const fs = config.finalScreen || {};
            const delay = Number(fs.delay) || 0;
            if (config.redirectionUrl && delay === 0) { window.location.href = config.redirectionUrl; return; }
            document.getElementById('final-screen').classList.add('active');
            if (config.redirectionUrl) setTimeout(() => { if (!sequenceRunning) window.location.href = config.redirectionUrl; }, delay * 1000);
        }

        // === GLOBAL TOUCH TRAILS ===
        let lastTrail = 0, trailCount = 0;
        document.addEventListener('touchmove', (e) => {
            if (!hasStarted) return;
            const nowT = performance.now();
            if (nowT - lastTrail < 40 || trailCount > 25) return; // 25 traînées max, une toutes les 40 ms
            lastTrail = nowT; trailCount++;
            setTimeout(() => trailCount--, 1000);
            const t = e.touches[0];
            const trail = document.createElement('div');
            trail.className = 'touch-trail';
            trail.style.left = t.clientX + 'px';
            trail.style.top = t.clientY + 'px';
            document.body.appendChild(trail);
            setTimeout(() => trail.remove(), 1000);
        });

        // === GYRO PARALLAX (BLUR BACKGROUND) ===
        // Removed per user request to avoid DeviceOrientationEvent permission popups on iOS.
        function initGyroParallax() {
            // Feature disabled.
        }

        // === MODE APERÇU (galerie d'effets de l'admin) : joue en boucle l'étape reçue ===
        if (APERCU) {
            document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
            document.getElementById('engine-screen').classList.add('active');
            CCEngine.configure({ log: () => { }, preview: true });
            let apercuStep = null, apercuToken = 0;
            const play = () => {
                const token = ++apercuToken;
                CCEngine.stop();
                CCEngine.clearStepLayers();
                document.getElementById('main-body').className = '';
                document.getElementById('main-body').style.backgroundColor = '#000';
                if (!apercuStep) return;
                CCEngine.run({ steps: [Object.assign({}, apercuStep, { active: true })] }, Date.now() + 80, {
                    onFinish: () => {
                        CCEngine.clearStepLayers();
                        setTimeout(() => { if (token === apercuToken) play(); }, 500);
                    }
                });
            };
            window.addEventListener('message', (e) => {
                if (e.origin !== location.origin || !e.data || !('apercuStep' in e.data)) return;
                apercuStep = e.data.apercuStep;
                play();
            });
            parent.postMessage({ apercuReady: true }, location.origin);
        }
        // Bande noire en bas sur iPhone : la zone derrière la barre Safari affiche le fond de <html>.
        // On recopie en continu le fond de <body> sur <html>.
        (function syncHtmlBg() {
            const body = document.getElementById('main-body');
            const copy = () => { document.documentElement.style.backgroundColor = getComputedStyle(body).backgroundColor; };
            new MutationObserver(copy).observe(body, { attributes: true, attributeFilter: ['class', 'style'] });
            body.addEventListener('transitionend', copy);
            copy();
        })();
        // === MOSAÏQUE : place du spectateur (rang, siège) ===
        const SEAT_KEY = 'ccSeat';
        let mySeat = null, seatSkipped = false;
        try { mySeat = JSON.parse(localStorage.getItem(SEAT_KEY) || 'null'); seatSkipped = localStorage.getItem(SEAT_KEY + 'Skip') === '1'; } catch (e) { }
        const mosaicCfg = () => (config.mosaic && config.mosaic.enabled) ? config.mosaic : null;
        function needSeat() { return !!mosaicCfg() && !mySeat && !seatSkipped && !APERCU; }
        CCEngine.configure({ getSeat: () => mySeat, getMosaic: mosaicCfg });
        function rowToNumber(v) {
            v = String(v || '').trim().toUpperCase();
            if (/^\d+$/.test(v)) return parseInt(v, 10);
            if (!/^[A-Z]{1,2}$/.test(v)) return NaN;
            return v.split('').reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
        }
        function showSeatScreen() {
            document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
            document.getElementById('seat-screen').classList.add('active');
        }
        function leaveSeatScreen() {
            document.getElementById('seat-screen').classList.remove('active');
            if (!document.querySelector('.screen.active')) document.getElementById('logo-screen').classList.add('active');
        }
        function saveSeat() {
            const cfg = mosaicCfg() || { rows: 60, seats: 120 };
            const row = rowToNumber(document.getElementById('seat-row').value);
            const seat = parseInt(document.getElementById('seat-num').value, 10);
            const msg = document.getElementById('seat-msg');
            if (!row || row < 1 || row > cfg.rows) { msg.textContent = 'Rang introuvable : vérifiez votre billet.'; return; }
            if (!seat || seat < 1 || seat > cfg.seats) { msg.textContent = 'Numéro de siège introuvable.'; return; }
            mySeat = { row, seat };
            try { localStorage.setItem(SEAT_KEY, JSON.stringify(mySeat)); } catch (e) { }
            socket.emit('seat', mySeat);
            if (navigator.vibrate) navigator.vibrate(20);
            leaveSeatScreen();
        }
        function skipSeat() {
            seatSkipped = true;
            try { localStorage.setItem(SEAT_KEY + 'Skip', '1'); } catch (e) { }
            leaveSeatScreen();
        }
        socket.on('connect', () => { if (mySeat) socket.emit('seat', mySeat); });
        socket.on('state-update', () => {
            // Mosaïque activée pendant que le public attend : demander la place une fois
            if (hasStarted && needSeat() && document.getElementById('logo-screen').classList.contains('active')) showSeatScreen();
        });
        socket.on('start-sequence', (data) => {
            (data.routine.steps || []).forEach(st => { if (st && st.active && st.type === 'mosaic' && st.value) CCEngine.preloadMosaic(st.value); });
        });

        // Lecture du billet (OCR, chargé seulement si on s'en sert)
        let tesseractLoading = null;
        function loadTesseract() {
            if (window.Tesseract) return Promise.resolve();
            if (!tesseractLoading) tesseractLoading = new Promise((ok, ko) => {
                const sc = document.createElement('script');
                sc.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
                sc.onload = ok; sc.onerror = ko;
                document.head.appendChild(sc);
            });
            return tesseractLoading;
        }
        function parseTicket(text) {
            const t = text.replace(/\s+/g, ' ');
            const row = t.match(/\b(?:rang(?:[ée]e)?|rg|row|rangee)\s*[:.\-n°#]*\s*([A-Z]{1,2}|\d{1,3})\b/i);
            const seat = t.match(/\b(?:place|si[eè]ge|fauteuil|seat|pl|fauteuil n)\s*[:.\-n°#]*\s*(\d{1,3})\b/i);
            return { row: row ? row[1].toUpperCase() : '', seat: seat ? seat[1] : '' };
        }
        async function readTicket(input) {
            const file = input.files && input.files[0];
            input.value = '';
            if (!file) return;
            const msg = document.getElementById('seat-msg');
            msg.textContent = 'Lecture du billet… (quelques secondes)';
            try {
                await loadTesseract();
                const { data } = await Tesseract.recognize(file, 'fra');
                const found = parseTicket(data.text || '');
                if (found.row) document.getElementById('seat-row').value = found.row;
                if (found.seat) document.getElementById('seat-num').value = found.seat;
                msg.textContent = (found.row && found.seat) ? 'Vérifiez puis validez ✓' : (found.row || found.seat) ? 'Complétez ce qui manque.' : 'Billet illisible : tapez votre place.';
            } catch (e) {
                msg.textContent = 'Lecture impossible : tapez votre place.';
            }
        }
        // === 25 : téléphone prêt ; 26 : bandeau de reconnexion ; 27 : STOP d'urgence ===
        if (!APERCU) {
            let netTimer = null;
            const banner = document.getElementById('net-banner');
            socket.on('disconnect', () => { clearTimeout(netTimer); netTimer = setTimeout(() => banner.classList.add('show'), 1500); });
            socket.on('connect', () => {
                clearTimeout(netTimer); banner.classList.remove('show');
                if (hasStarted) socket.emit('ready');
            });
            socket.on('emergency-stop', () => {
                try { resetStage(); } catch (e) { }
                document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
                document.getElementById('engine-screen').classList.add('active');
                document.getElementById('main-body').className = 'blackout-bg';
            });
        }
        // 47 : textes et liens de l'écran final
        function applyFinalScreen() {
            const fs = config.finalScreen;
            if (!fs) return;
            document.getElementById('final-title').textContent = fs.title || 'MERCI !';
            const b1 = document.getElementById('final-btn1'), b2 = document.getElementById('redirection-btn');
            b1.textContent = fs.btn1Label || ''; b1.href = fs.btn1Url || '#'; b1.style.display = fs.btn1Label && fs.btn1Url ? '' : 'none';
            b2.textContent = fs.btn2Label || ''; b2.href = fs.btn2Url || config.redirectionUrl || '#'; b2.style.display = fs.btn2Label && (fs.btn2Url || config.redirectionUrl) ? '' : 'none';
        }
        socket.on('state-update', () => setTimeout(applyFinalScreen, 0));
        // 44 : pause / reprise / étape suivante
        const pausedMedia = new Set();
        socket.on('seq-pause', (d) => {
            CCEngine.pause(d.at);
            document.querySelectorAll('audio, video').forEach(m => { if (!m.paused) { pausedMedia.add(m); m.pause(); } });
        });
        socket.on('seq-resume', (d) => {
            CCEngine.resume(d.shift);
            pausedMedia.forEach(m => m.play().catch(() => { })); pausedMedia.clear();
        });
        socket.on('seq-shift', (d) => CCEngine.skip(d.delta));
