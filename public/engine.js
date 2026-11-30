/* CrowdConnect : moteur de rendu des séquences, partagé par la page spectateur (index.html)
   et l'aperçu admin (admin.html). Une seule source : corriger ici corrige les deux. */
(function () {
    'use strict';
    const opts = { log: function () {}, playTick: function () {}, preview: false, getSeat: () => null, getMosaic: () => null };
    function log(msg) { opts.log(msg); }
    function playTickSound() { try { opts.playTick(); } catch (e) { } }
    // En aperçu admin : pas de vibration.
    const FLOATING_LAYERS = ['spotlight-overlay', 'scratch-canvas', 'typing-display', 'shatter-overlay', 'iris-overlay',
        'invert-flash-overlay', 'smoke-overlay', 'kinetic-text-overlay', 'word-shuffle-overlay'];
    const nav = { get vibrate() { return (!opts.preview && navigator.vibrate) ? navigator.vibrate.bind(navigator) : null; } };

    function clearStepLayers() {
        document.getElementById('emoji-display').innerText = '';
        document.getElementById('emoji-display').style.cssText = '';
        document.getElementById('media-display').style.display = 'none';
        document.getElementById('video-display').style.display = 'none';
        document.getElementById('arrow').style.display = 'none';
        document.getElementById('main-body').className = '';
        document.getElementById('main-body').style.animation = '';
        document.getElementById('main-body').style.removeProperty('--breathing-color');
        document.getElementById('main-body').style.removeProperty('--breathing-color');
        // Bulletproof cleanup: hide ALL children of engine-screen and reset common inline styles
        document.querySelectorAll('#engine-screen > *').forEach(el => {
            if (el && el.id !== 'debug-log') {
                el.style.display = 'none';
                el.style.animation = '';
                el.style.transform = '';
                el.classList.remove('active');
            }
        });
        resetBodyAndScreen();
        stopVideo();

        // Specific resets for nested or special elements
        const diceEl = document.getElementById('dice');
        if (diceEl) { diceEl.style.animation = ''; diceEl.style.transform = ''; }

        const heartSvg = document.getElementById('heart-svg');
        if (heartSvg) { heartSvg.style.display = 'none'; heartSvg.classList.remove('active'); }

        const puzzleContainer = document.getElementById('puzzle-container');
        if (puzzleContainer) puzzleContainer.innerHTML = ''; // Clear puzzle pieces

        const slotContainer = document.getElementById('slot-container');
        if (slotContainer) slotContainer.innerText = '';

        // Explicit cleanup for word-shuffle to avoid WebKit sticking bug
        const wsOverlay = document.getElementById('word-shuffle-overlay');
        const wsText = document.getElementById('word-shuffle-text');
        if (wsOverlay) wsOverlay.style.display = 'none';
        if (wsText) { wsText.textContent = ''; wsText.style.animation = 'none'; }

        // Explicit cleanup for kinetic-text to avoid WebKit sticking bug
        const kineticOverlay = document.getElementById('kinetic-text-overlay');
        if (kineticOverlay) {
            kineticOverlay.style.display = 'none';
            kineticOverlay.removeAttribute('data-value');
            kineticOverlay.innerHTML = '';
        }

        // Calques plein écran (hors #engine-screen) : sans ça, un spotlight ou un iris restait affiché sur les étapes suivantes.
        FLOATING_LAYERS.forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            el.style.display = 'none';
            delete el.dataset.inited;
            delete el.dataset.value;
        });
        ['smoke-overlay', 'shatter-overlay', 'typing-display'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = '';
        });
        const scratch = document.getElementById('scratch-canvas');
        if (scratch && scratch.getContext) scratch.getContext('2d').clearRect(0, 0, scratch.width, scratch.height);
        if (window._blowInterval) { clearInterval(window._blowInterval); window._blowInterval = null; }
    }

    function renderStep(step, now, elapsed) {
        const body = document.getElementById('main-body');
        const emojiDiv = document.getElementById('emoji-display');
        const mediaImg = document.getElementById('media-display');
        const videoVid = document.getElementById('video-display');

        switch (step.type) {
            case 'blackout':
                setBg(body, 'blackout-bg');
                break;
            case 'torch':
                setBg(body, 'torch-bg');
                break;
            case 'heartbeat':
                if (step.active === false) break;

                const startSpeed = step.startSpeed || 1000;
                const endSpeed = step.endSpeed || 200;
                const hpProgress = Math.min(1, Math.max(0, elapsed / step.duration));

                // Accelerate interval
                const currentInterval = startSpeed - ((startSpeed - endSpeed) * hpProgress);

                if (!step._lastBeatTime || (elapsed - step._lastBeatTime >= currentInterval)) {
                    step._lastBeatTime = elapsed;
                    if (nav.vibrate) nav.vibrate([50, 100, 50]);

                }
                body.style.transform = (elapsed - step._lastBeatTime < 100) ? 'scale(1.02)' : '';
                break;
            case 'flash':
                const flashDuration = step.duration;
                const flashCount = step.value || 1; // Default to 1 flash if not specified
                const singleFlashDur = flashDuration / flashCount;

                if (step.active === false) { // Clean up if inactive
                    body.classList.remove('flash-bg', 'flash-strobe');
                    break;
                }

                // Calculate current cycle in the sequence
                const currentCycle = Math.floor(elapsed / singleFlashDur);
                const cycleProgress = (elapsed % singleFlashDur) / singleFlashDur;

                // Flash is ON for first 50% of each cycle
                if (currentCycle < flashCount && cycleProgress < 0.5) {
                    if (step.color && !/^#f{3}(f{3})?$/i.test(step.color)) { body.style.transition = 'none'; body.style.backgroundColor = step.color; }
                    else body.classList.add('flash-bg');
                    if (step.vibrate && cycleProgress < 0.1 && nav.vibrate) nav.vibrate(50); // Vibrate at start of each flash
                } else {
                    body.classList.remove('flash-bg');
                    body.style.backgroundColor = '';
                }
                break;
            case 'emojis':
                emojiDiv.style.display = 'block';
                const speed = step.speed || 1200;
                const emojisList = ['♠️', '♥️', '♣️', '♦️'];
                const currentTick = Math.floor(now / speed);
                const emojiChar = emojisList[currentTick % 4];
                emojiDiv.innerText = emojiChar;
                emojiDiv.className = (emojiChar === '♥️' || emojiChar === '♦️') ? 'red' : 'black';

                const randX = (Math.sin(currentTick) * 10000) % 1;
                const randY = (Math.cos(currentTick) * 10000) % 1;
                const randSize = (Math.sin(currentTick * 2) * 10000) % 1;
                const scale = 1 + Math.abs(randSize) * 4; // 1x to 5x scaling

                emojiDiv.style.position = 'absolute';
                emojiDiv.style.fontSize = (15 * scale) + 'vh';
                emojiDiv.style.left = (10 + Math.abs(randX) * 80) + 'vw';
                emojiDiv.style.top = (10 + Math.abs(randY) * 80) + 'vh';
                emojiDiv.style.transform = 'translate(-50%, -50%)';
                break;
            case 'shuffle':
                setBg(body, 'white-bg');
                mediaImg.style.display = 'block';
                const cards = ['AS', 'KH', '2J', 'QC', '7H', '3C'];
                mediaImg.src = `cards/${cards[Math.floor(now / (step.speed || 150)) % cards.length]}.webp`;
                break;
            case 'reveal':
                setBg(body, 'white-bg');
                mediaImg.style.display = 'block';
                if (mediaImg.getAttribute('src') !== `cards/${step.value}.webp`) mediaImg.src = `cards/${step.value}.webp`;
                break;
            case 'video':
                videoVid.style.display = 'block';

                // Apply object-fit from step config (contain or cover)
                videoVid.style.objectFit = step.fitMode === 'cover' ? 'cover' : 'contain';

                // Initialisation sécurisée via attribut data
                if (videoVid.getAttribute('data-current-url') !== step.url) {
                    videoVid.setAttribute('data-current-url', step.url);
                    if (videoVid.getAttribute('data-primed-url') !== step.url) {
                        videoVid.src = step.url;
                        videoVid.load();
                    }
                    videoVid.removeAttribute('data-primed-url');

                    // Tentative de calage immédiat
                    const startOffset = elapsed / 1000;
                    if (startOffset > 0) videoVid.currentTime = startOffset;

                    videoVid.play().catch(e => console.log("Video autoplay blocked/error", e));
                } else {
                    // Sync Loop : si décalage > 0.5s, on recale (utile si buffering ou retard chargement)
                    const targetTime = elapsed / 1000;
                    if (!videoVid.paused && !videoVid.seeking && Math.abs(videoVid.currentTime - targetTime) > 0.5) {
                        console.log(`Resync video: ${videoVid.currentTime.toFixed(2)} -> ${targetTime.toFixed(2)}`);
                        videoVid.currentTime = targetTime;
                    }
                }
                break;
            case 'words':
                emojiDiv.style.cssText = '';
                emojiDiv.style.fontSize = '8vh';
                emojiDiv.className = '';
                const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
                const wordList = (step.words || []).length > 0 ? step.words : ['MAGIE', 'MYSTÈRE', 'ILLUSION'];
                const finalWord = step.value || wordList[wordList.length - 1];
                const lPctRaw = (step.letterPct || 60) / 100;
                const wPctRaw = (step.wordPct || 30) / 100;
                // Auto-clamp: toujours réserver au moins 10% pour le mot final
                const totalPct = lPctRaw + wPctRaw;
                const lPct = totalPct >= 0.95 ? lPctRaw * 0.85 / totalPct : lPctRaw;
                const wPct = totalPct >= 0.95 ? wPctRaw * 0.85 / totalPct : wPctRaw;
                const sSpeed = step.startSpeed || 800;
                const eSpeed = step.endSpeed || 120;
                const fSize = step.finalSize || 10;
                const pMs = step.pauseMs || 2000;
                const progress = Math.min(1, elapsed / step.duration);
                if (progress < lPct) {
                    const p = progress / lPct;
                    const speed = sSpeed * Math.pow(eSpeed / sSpeed, p);
                    emojiDiv.innerText = alphabet[Math.floor(now / speed) % 26];
                } else if (progress < lPct + wPct) {
                    const p = (progress - lPct) / wPct;
                    const speed = (sSpeed * 0.75) * Math.pow(eSpeed / (sSpeed * 0.75), p);
                    const idx = Math.floor(now / speed) % wordList.length;
                    emojiDiv.innerText = wordList[idx];
                } else {
                    emojiDiv.innerText = finalWord;
                    emojiDiv.style.fontSize = fSize + 'vh';
                }
                break;
            case 'heart':
                const heartSvg = document.getElementById('heart-svg');
                const heartOn = elapsed < 3000;
                heartSvg.style.display = heartOn ? 'block' : 'none';
                heartSvg.classList.toggle('active', heartOn);
                break;
            case 'dice':
                const diceContainer = document.getElementById('dice-container');
                const diceEl = document.getElementById('dice');
                diceContainer.style.display = 'block';
                if (elapsed < 2000) {
                    diceEl.style.animation = 'diceRoll 2s ease-out forwards';
                } else {
                    const finalFace = step.value || step.finalFace || 6;
                    const rotations = {
                        1: 'rotateY(0deg) rotateX(0deg)',
                        2: 'rotateY(180deg) rotateX(0deg)',
                        3: 'rotateY(90deg) rotateX(0deg)',
                        4: 'rotateY(-90deg) rotateX(0deg)',
                        5: 'rotateY(0deg) rotateX(90deg)',
                        6: 'rotateY(0deg) rotateX(-90deg)'
                    };
                    diceEl.style.transform = rotations[finalFace] || rotations[6];
                    diceEl.style.animation = 'none';
                }
                break;
            case 'rippleFromLogo':
                const ripple = document.getElementById('ripple-overlay');
                const logoImg = document.querySelector('#logo-screen img');
                if (logoImg && step._first) {
                    const rect = logoImg.getBoundingClientRect();
                    ripple.style.left = (rect.left + rect.width / 2) + 'px';
                    ripple.style.top = (rect.top + rect.height / 2) + 'px';
                }
                ripple.style.display = 'block';
                ripple.classList.add('active');
                break;
            case 'audio':
                const audioEl = document.getElementById('audio-player');

                const parseVol = (val, defaultVal) => {
                    if (val === undefined || val === "") return defaultVal;
                    const num = parseFloat(val);
                    return num > 1 ? num / 100 : num; // Backwards compatible with legacy 0-100 scale
                };

                const startVol = parseVol(step.startVol, 0.5);
                const endVol = parseVol(step.endVol, 1.0);

                if (!step._audioStarted) {
                    step._audioStarted = true; // Mark as started
                    let url = step.url || '';
                    // Fix for absolute paths in case they sneak in
                    if (url.includes('/public/audio/')) {
                        url = 'audio/' + url.split('/public/audio/')[1];
                    } else if (url.includes('\\public\\audio\\')) {
                        url = 'audio/' + url.split('\\public\\audio\\')[1];
                    }
                    console.log(`[AUDIO DEBUG] Playing URL: ${url}`);
                    log(`Audio URL: ${url}`);
                    audioEl.src = url;
                    audioEl.volume = startVol;
                    audioEl.play()
                        .then(() => log("Audio démarré !"))
                        .catch(e => {
                            console.error("Audio error:", e);
                            log(`Audio blocked/error: ${e.message}`, "#f00");
                        });
                }

                const fadeMs = step.fadeMs !== undefined ? step.fadeMs : step.duration;
                const volProgress = fadeMs > 0 ? Math.min(elapsed / fadeMs, 1) : 1;
                audioEl.volume = startVol + (endVol - startVol) * volProgress;
                break;
            case 'text':
                const textDiv = document.getElementById('text-display');
                textDiv.style.display = 'block';
                textDiv.innerText = step.value || 'TEXTE';
                textDiv.style.color = step.color || '#ffffff';
                textDiv.style.fontSize = (step.size || 12) + 'vh';
                // New Params
                textDiv.style.textAlign = step.align || 'center';
                textDiv.style.fontFamily = step.font || 'sans-serif';
                textDiv.style.fontWeight = step.bold ? 'bold' : 'normal';
                break;
            case 'pulse':
                body.classList.add('pulse-bg');
                // Note: pulse-bg uses CSS animation, color/speed would need extra inline styles or CSS var
                if (step.color) body.style.setProperty('--pulse-color', step.color);
                if (step.speed) body.style.animationDuration = step.speed + 'ms';
                break;
            case 'spiral':
                const spiralDiv = document.getElementById('spiral-overlay');
                spiralDiv.style.display = 'block';
                spiralDiv.classList.add('active');
                if (step.speed) spiralDiv.style.animationDuration = step.speed + 'ms';
                break;
            case 'color':
                const colorDiv = document.getElementById('color-overlay');
                colorDiv.style.display = 'block';
                colorDiv.style.backgroundColor = step.value || '#ff0000';
                break;
            case 'number':
                const numberDiv = document.getElementById('number-display');
                numberDiv.style.display = 'block';
                if (elapsed < step.duration - 1000) {
                    numberDiv.innerText = Math.floor(Math.random() * 1000);
                } else {
                    numberDiv.innerText = step.value || '42';
                }
                break;
            case 'breathing':
                body.classList.add('breathing-bg');
                body.style.setProperty('--breathing-color', step.value || '#333');
                body.style.animationDuration = (step.speed || 4000) + 'ms';
                break;
            case 'glitch':
                body.classList.add('glitch-bg');
                body.style.animationDuration = (step.speed || 300) + 'ms';
                if (step.value) {
                    const gText = document.getElementById('glitch-text-overlay');
                    if (gText) {
                        gText.innerText = step.value;
                        gText.style.display = 'block';
                    }
                }
                break;
            case 'ripple':
                const rippleCenter = document.getElementById('ripple-center');
                rippleCenter.style.display = 'block';
                rippleCenter.classList.add('active');
                if (step.speed) rippleCenter.style.animationDuration = step.speed + 'ms';
                break;
            case 'zoom':
                body.classList.add('zoom-bg');
                if (step.value) document.documentElement.style.setProperty('--zoom-intensity', step.value);
                break;
            case 'shake':
                body.classList.add('shake-bg');
                if (step.value) document.documentElement.style.setProperty('--shake-intensity', step.value + 'px');
                break;
            case 'fade':
                const fadeDiv = document.getElementById('fade-overlay');
                fadeDiv.style.display = 'block';
                fadeDiv.style.backgroundColor = step.value || '#000';
                fadeDiv.classList.add('active');
                fadeDiv.style.opacity = Math.min(elapsed / (step.duration / 2), 1);
                break;
            case 'cardFlip':
                const cardFlipContainer = document.getElementById('card-flip-container');
                cardFlipContainer.style.display = 'block';
                const cardFlip = document.getElementById('card-flip');
                cardFlip.innerHTML = `<img src="${step.value || 'cards/AC.webp'}" style="width:100%;height:100%;object-fit:contain;">`;
                cardFlip.style.animationDuration = (step.speed || 2000) + 'ms';
                break;
            case 'slot':
                const slotDiv = document.getElementById('slot-container');
                slotDiv.style.display = 'block';
                if (elapsed < step.duration - 1000) {
                    const symbols = step.symbols || ['🍒', '🍋', '⭐'];
                    slotDiv.innerText = symbols[Math.floor(Math.random() * symbols.length)].repeat(3);
                } else {
                    const final = step.value || '⭐⭐⭐';
                    slotDiv.innerText = final;
                }
                break;
            case 'pinpoint':
                const pinpoint = document.getElementById('pinpoint-target');
                pinpoint.style.display = 'block';
                pinpoint.style.left = (step.x || 50) + '%';
                pinpoint.style.top = (step.y || 50) + '%';
                if (step.color) {
                    pinpoint.style.borderColor = step.color;
                    pinpoint.style.boxShadow = `0 0 15px ${step.color}, inset 0 0 15px ${step.color}`;
                }
                break;
            case 'unlock':
                const unlockIcon = document.getElementById('unlock-icon');
                unlockIcon.style.display = 'block';
                if (elapsed > step.duration / 2) {
                    unlockIcon.innerText = step.value || '🔓';
                } else {
                    unlockIcon.innerText = '🔒';
                }
                break;
            case 'mirror':
                body.classList.add(step.value === 'v' ? 'mirror-v' : 'mirror-h');
                break;
            case 'wave':
                const wave = document.getElementById('wave-overlay');
                wave.style.display = 'block';
                if (step.speed) wave.style.animationDuration = step.speed + 'ms';
                break;
            case 'sparkle':
                const density = step.value || 50; // Higher value = less frequent
                if (elapsed % (20000 / density) < 20) {
                    const sparkle = document.createElement('div');
                    sparkle.className = 'sparkle-particle';
                    sparkle.style.left = Math.random() * 100 + '%';
                    sparkle.style.top = '0px';
                    if (step.color) sparkle.style.background = step.color;
                    document.getElementById('engine-screen').appendChild(sparkle);
                    setTimeout(() => sparkle.remove(), 2000);
                }
                break;
            case 'fire':
                const fire = document.getElementById('fire-container');
                fire.style.display = 'block';
                if (step.value) fire.style.opacity = step.value / 100;
                if (step.color) {
                    // Very basic tinting for fire - ideally would need more complex CSS filter
                    fire.style.filter = `drop-shadow(0 0 10px ${step.color})`;
                }
                break;
            case 'beat':
                const bpm = step.speed || 120;
                const beatInterval = 60000 / bpm;
                const beatOn = elapsed % beatInterval < 300;
                body.classList.toggle('beat-flash', beatOn);
                if (beatOn && step.color) document.documentElement.style.setProperty('--beat-color', step.color);
                break;
            case 'silence':
                const allAudio = document.querySelectorAll('audio');
                allAudio.forEach(a => a.pause());
                break;
            case 'staticNoise':
                const staticOv = document.getElementById('static-overlay');
                staticOv.style.display = 'block';
                if (step.value) staticOv.style.opacity = step.value / 100;
                if (step.color) staticOv.style.backgroundColor = step.color; // Tinting
                break;
            case 'eye':
                const eye = document.getElementById('eye-container');
                eye.style.display = 'block';
                if (step.speed) eye.style.animationDuration = step.speed + 'ms';
                break;
            case 'puzzle':
                const puzzleContainer = document.getElementById('puzzle-container');
                puzzleContainer.style.display = 'block';
                if (step._first) {
                    const gridSize = 2; // Fixed for now, could be parameterized
                    for (let i = 0; i < 4; i++) {
                        const piece = document.createElement('div');
                        piece.className = 'puzzle-piece';
                        piece.style.left = (i % 2) * 50 + '%';
                        piece.style.top = Math.floor(i / 2) * 50 + '%';
                        piece.style.animationDuration = (step.speed || 1000) + 'ms';
                        puzzleContainer.appendChild(piece);
                    }
                }
                break;
            case 'mask':
                const maskDiv = document.getElementById('mask-overlay');
                maskDiv.style.display = 'block';
                maskDiv.innerText = step.value || '🎭'; // Using value for maskType
                break;
            case 'crystal':
                const crystal = document.getElementById('crystal-ball');
                crystal.style.display = 'block';
                if (step.speed) crystal.style.animationDuration = step.speed + 'ms';
                break;
            case 'snapshot':
                const snapFlash = document.getElementById('snapshot-flash');
                const snapOn = elapsed < (step.speed || 500);
                snapFlash.style.display = snapOn ? 'block' : 'none';
                snapFlash.classList.toggle('active', snapOn);
                break;
            case 'starfield':
                const starDensity = step.value || 50;
                if (elapsed % (5000 / starDensity) < 20) {
                    const star = document.createElement('div');
                    star.className = 'star';
                    star.style.left = Math.random() * 100 + '%';
                    star.style.top = Math.random() * 100 + '%';
                    if (step.color) star.style.background = step.color;
                    document.getElementById('engine-screen').appendChild(star);
                    setTimeout(() => star.remove(), 3000);
                }
                break;
            case 'countdown':
                const countdownDiv = document.getElementById('countdown-display');
                countdownDiv.style.display = 'block';
                if (step.color) countdownDiv.style.color = step.color;
                const startFrom = step.value || 3;
                const countInterval = step.duration / (startFrom + 1);
                const current = startFrom - Math.floor(elapsed / countInterval);
                countdownDiv.innerText = current > 0 ? current : 'GO';
                break;
            case 'arrow':
                const arrow = document.getElementById('arrow');
                arrow.style.display = 'block';
                if (step.value !== 'static') {
                    arrow.style.animation = 'arrowBounce 1s infinite';
                } else {
                    arrow.style.animation = 'none';
                }
                break;
            case 'pause':
                // Pause: just wait, display nothing special
                break;
            case 'revealImage':
                const revealImgDiv = document.getElementById('reveal-image-display') || (() => {
                    const d = document.createElement('div');
                    d.id = 'reveal-image-display';
                    d.style.cssText = 'position:absolute;width:100%;height:100%;display:flex;align-items:center;justify-content:center;';
                    document.getElementById('engine-screen').appendChild(d);
                    return d;
                })();
                revealImgDiv.style.display = 'flex';
                const images = step.images || [];
                const finalImg = step.value || images[images.length - 1] || '';
                if (elapsed < step.duration * 0.8 && images.length > 1) {
                    const randomImg = images[Math.floor(Math.random() * images.length)];
                    revealImgDiv.innerHTML = `<img src="${randomImg}" style="max-width:90%;max-height:90%;object-fit:contain;border-radius:12px;">`;
                } else {
                    revealImgDiv.innerHTML = `<img src="${finalImg}" style="max-width:90%;max-height:90%;object-fit:contain;border-radius:12px;box-shadow:0 0 40px rgba(255,255,255,0.5);">`;
                }
                break;
            case 'mosaic': {
                // Chaque téléphone affiche la couleur de SA case de l'image (rang, siège).
                const url = step.value || '';
                const seat = opts.getSeat();
                const grid = opts.getMosaic();
                if (opts.preview || !seat || !grid || !url) {
                    // Aperçu (ou spectateur sans place) : l'image entière
                    if (url && mediaImg.getAttribute('src') !== url) mediaImg.src = url;
                    mediaImg.style.display = url ? 'block' : 'none';
                    if (!url) { emojiDiv.innerText = '🧩'; emojiDiv.style.display = 'block'; }
                    break;
                }
                const ov = document.getElementById('color-overlay');
                if (!step._mosaic) {
                    step._mosaic = { color: '#000' };
                    mosaicColor(url, seat, grid).then(c => { step._mosaic.color = c; }).catch(() => { });
                }
                ov.style.display = 'block';
                ov.style.opacity = '1';
                ov.style.background = step._mosaic.color;
                break;
            }
            case 'spotlight':
                const spotOverlay = document.getElementById('spotlight-overlay');
                spotOverlay.style.display = 'block';
                if (!spotOverlay.hasListener) {
                    spotOverlay.hasListener = true;
                    spotOverlay.addEventListener('touchmove', (e) => {
                        e.preventDefault(); // Prevent scrolling
                        const t = e.touches[0];
                        const size = window.innerHeight * 0.15; // 15vh radius
                        spotOverlay.style.background = `radial-gradient(circle ${size}px at ${t.clientX}px ${t.clientY}px, transparent 0%, rgba(0,0,0,0.95) 100%)`;
                    });
                    spotOverlay.addEventListener('touchstart', (e) => {
                        const t = e.touches[0];
                        const size = window.innerHeight * 0.15;
                        spotOverlay.style.background = `radial-gradient(circle ${size}px at ${t.clientX}px ${t.clientY}px, transparent 0%, rgba(0,0,0,0.95) 100%)`;
                    });
                }
                if (step._first) spotOverlay.style.background = 'rgba(0,0,0,0.95)'; // Reset
                break;
            case 'scratch':
                const canvas = document.getElementById('scratch-canvas');
                canvas.style.display = 'block';
                if (step._first) {
                    const ctx = canvas.getContext('2d');
                    canvas.width = window.innerWidth;
                    canvas.height = window.innerHeight;
                    ctx.fillStyle = step.color || '#cccccc';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);

                    // Text instruction if no image
                    ctx.fillStyle = '#000000';
                    ctx.font = '24px sans-serif';
                    ctx.textAlign = 'center';
                    ctx.fillText('Grattez ici', canvas.width / 2, canvas.height / 2);

                    if (!canvas.hasListener) {
                        canvas.hasListener = true;
                        canvas.addEventListener('touchmove', (e) => {
                            e.preventDefault();
                            const rect = canvas.getBoundingClientRect();
                            const x = e.touches[0].clientX - rect.left;
                            const y = e.touches[0].clientY - rect.top;

                            ctx.globalCompositeOperation = 'destination-out';
                            ctx.beginPath();
                            ctx.arc(x, y, 40, 0, Math.PI * 2);
                            ctx.fill();
                        });
                    }
                }
                if (step.value) {
                    body.style.backgroundColor = step.value; // Background color underneath
                }
                break;
            case 'typing':
                const tDisplay = document.getElementById('typing-display');
                if (step._first) { tDisplay._lastCharsToShow = undefined; tDisplay.textContent = ''; }
                tDisplay.style.display = 'block';
                const fullText = String(step.value || '');
                const charCount = fullText.length;
                const msPerChar = step.duration / Math.max(charCount, 1);
                const charsToShow = Math.floor(elapsed / msPerChar);

                if (tDisplay._lastCharsToShow !== charsToShow && charsToShow <= charCount) {
                    tDisplay._lastCharsToShow = charsToShow;
                    tDisplay.innerText = fullText.substring(0, charsToShow);
                    if (charsToShow > 0) {
                        if (nav.vibrate) nav.vibrate(10); // Haptic feedback
                        playTickSound(); // Subliminal sonic feedback
                    }
                }
                break;
            case 'shatter':
                const shatterOv = document.getElementById('shatter-overlay');
                shatterOv.style.display = 'block';
                if (step._first) {
                    shatterOv.innerHTML = '';
                    // Create shards
                    for (let i = 0; i < 10; i++) {
                        const shard = document.createElement('div');
                        shard.style.position = 'absolute';
                        shard.style.width = '100px';
                        shard.style.height = '100px';
                        shard.style.background = 'url("images/glass-shard.png") no-repeat center/contain';
                        // OR fallback CSS polygon
                        shard.style.clipPath = `polygon(${Math.random() * 100}% 0, 100% ${Math.random() * 100}%, ${Math.random() * 100}% 100%, 0 ${Math.random() * 100}%)`;
                        shard.style.backgroundColor = 'rgba(255,255,255,0.8)';

                        shard.style.left = (Math.random() * 80) + '%';
                        shard.style.top = (Math.random() * 80) + '%';

                        const tx = (Math.random() - 0.5) * 500;
                        const ty = (Math.random() - 0.5) * 500 + 500;
                        const rot = (Math.random() - 0.5) * 720;

                        shard.style.transition = `transform ${step.duration}ms cubic-bezier(0.25, 0.46, 0.45, 0.94), opacity ${step.duration}ms ease`;

                        shatterOv.appendChild(shard);

                        // Trigger layout -> animate
                        requestAnimationFrame(() => {
                            shard.style.transform = `translate(${tx}px, ${ty}px) rotate(${rot}deg)`;
                            shard.style.opacity = '0';
                        });
                    }
                    if (nav.vibrate) nav.vibrate([50, 20, 150]); // Crack then shatter haptics
                }
                break;
            case 'blow':
                // We only init the microphone ONCE when elapsed === 0
                if (step._first && !window._audioContextInited) {
                    window._audioContextInited = true;
                    body.style.backgroundColor = '#1a1a1a'; // Dimmed waiting state

                    navigator.mediaDevices.getUserMedia({ audio: true, video: false })
                        .then(stream => {
                            const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                            const analyser = audioCtx.createAnalyser();
                            const microphone = audioCtx.createMediaStreamSource(stream);
                            microphone.connect(analyser);

                            analyser.fftSize = 256;
                            const bufferLength = analyser.frequencyBinCount;
                            const dataArray = new Uint8Array(bufferLength);

                            window._blowInterval = setInterval(() => {
                                analyser.getByteFrequencyData(dataArray);
                                // Calculate average volume
                                let sum = 0;
                                for (let i = 0; i < bufferLength; i++) { sum += dataArray[i]; }
                                let average = sum / bufferLength;

                                // VERY high volume threshold usually corresponds to blowing directly into the mic
                                if (average > 100) {
                                    // Blow Detected!
                                    body.style.transition = 'background-color 0.2s ease';
                                    body.style.backgroundColor = step.color || '#ffffff';
                                    if (nav.vibrate) nav.vibrate(20);
                                } else {
                                    body.style.backgroundColor = '#1a1a1a';
                                }
                            }, 50);
                        })
                        .catch(err => {
                            console.log("Mic access denied or error:", err);
                        });
                }
                // Cleanup when step ends
                if (elapsed >= step.duration - 100) {
                    if (window._blowInterval) {
                        clearInterval(window._blowInterval);
                        window._blowInterval = null;
                    }
                    window._audioContextInited = false;
                }
                break;
            case 'iris':
                const irisOv = document.getElementById('iris-overlay');
                irisOv.style.display = 'block';
                // We interpret 'value' as 'out' or 'in', defaulting to 'in'
                const mode = step.value === 'out' ? 'out' : 'in';
                irisOv.style.transitionDuration = `${step.duration}ms`;

                if (step._first) {
                    if (mode === 'in') {
                        // Iris closes in on the screen (circle shrinks to 0)
                        irisOv.style.clipPath = 'circle(150% at 50% 50%)';
                        requestAnimationFrame(() => {
                            irisOv.style.clipPath = 'circle(0% at 50% 50%)';
                        });
                    } else {
                        // Iris opens up to reveal the screen (circle grows from 0)
                        irisOv.style.clipPath = 'circle(0% at 50% 50%)';
                        requestAnimationFrame(() => {
                            irisOv.style.clipPath = 'circle(150% at 50% 50%)';
                        });
                    }
                }
                break;

            case 'invert-flash': {
                const flashOv = document.getElementById('invert-flash-overlay');
                flashOv.style.display = 'block';
                // Toggle filter invert at a steady rhythm (every 150ms)
                const flashPeriod = step.speed || 180;
                const flashTick = Math.floor(elapsed / flashPeriod);
                if (flashTick % 2 === 0) {
                    flashOv.style.background = 'rgba(255,255,255,0.92)';
                    document.getElementById('engine-screen').style.filter = 'invert(1) hue-rotate(180deg)';
                } else {
                    flashOv.style.background = 'transparent';
                    document.getElementById('engine-screen').style.filter = '';
                }
                break;
            }

            case 'smoke': {
                const smokeEl = document.getElementById('smoke-overlay');
                smokeEl.style.display = 'flex';
                // Generate smoke particles lazily (only once)
                if (!smokeEl.dataset.inited) {
                    smokeEl.dataset.inited = 'true';
                    smokeEl.innerHTML = '';
                    for (let i = 0; i < 18; i++) {
                        const p = document.createElement('div');
                        const size = 60 + Math.random() * 180;
                        const x = Math.random() * 100;
                        const delay = Math.random() * 5;
                        const dur = 6 + Math.random() * 8;
                        p.style.cssText = `
                            position:absolute;
                            left:${x}%;
                            bottom:-${size * 0.5}px;
                            width:${size}px;
                            height:${size}px;
                            border-radius:50%;
                            background:radial-gradient(circle, rgba(200,220,255,0.25) 0%, transparent 70%);
                            filter:blur(${20 + Math.random() * 30}px);
                            animation:smokeRise ${dur}s ${delay}s infinite ease-in;
                            transform-origin:center bottom;
                        `;
                        smokeEl.appendChild(p);
                    }
                }
                break;
            }

            case 'kinetic-text': {
                const kineticEl = document.getElementById('kinetic-text-overlay');
                kineticEl.style.display = 'flex';
                const letters = (step.value || '?').split('');
                if (!kineticEl.dataset.value || kineticEl.dataset.value !== step.value) {
                    kineticEl.dataset.value = step.value;
                    kineticEl.innerHTML = '';
                    letters.forEach((ch, i) => {
                        const span = document.createElement('span');
                        span.textContent = ch === ' ' ? '\u00a0' : ch;
                        span.style.cssText = `
                            display:inline-block;
                            font-size:${Math.min(22, 90 / letters.length)}vw;
                            font-weight:900;
                            color:#fff;
                            text-transform:uppercase;
                            text-shadow:0 0 20px rgba(255,255,255,0.8);
                            animation:kineticBounce 0.6s ${i * 0.07}s cubic-bezier(0.36,0.07,0.19,0.97) both;
                            opacity:0;
                        `;
                        kineticEl.appendChild(span);
                    });
                }
                break;
            }

            case 'word-shuffle': {
                const wsOverlay = document.getElementById('word-shuffle-overlay');
                wsOverlay.style.display = 'block';
                const wsText = document.getElementById('word-shuffle-text');
                const wordList = (step.value || 'Synergie,Croissance,Innovation,Leadership,ROI,Performance,Stratégie,Agilité,Objectifs,Succès').split(',').map(w => w.trim());
                const wsPeriod = step.speed || 120;
                const wsTick = Math.floor(elapsed / wsPeriod);
                const wsWord = wordList[wsTick % wordList.length];
                if (wsText.textContent !== wsWord) {
                    // Generate pseudo-random positions based on tick so it syncs across devices
                    const randX = (Math.sin(wsTick * 123.45) * 10000) % 1;
                    const randY = (Math.cos(wsTick * 678.9) * 10000) % 1;
                    const randSize = (Math.sin(wsTick * 321.0) * 10000) % 1;

                    const scale = 0.5 + Math.abs(randSize) * 2; // scale from 0.5 to 2.5
                    wsText.style.fontSize = (10 * scale) + 'vw';
                    wsText.style.left = (15 + Math.abs(randX) * 70) + 'vw';
                    wsText.style.top = (20 + Math.abs(randY) * 60) + 'vh';

                    wsText.textContent = wsWord;
                    wsText.style.animation = 'none';
                    wsText.offsetHeight; // force reflow
                    wsText.style.animation = 'wordShuffleFlash 0.1s ease';
                }
                break;
            }

            case 'stop':
                body.className = '';
                mediaImg.style.display = 'none';
                videoVid.style.display = 'none';
                document.getElementById('arrow').style.display = 'none';
                document.getElementById('invert-flash-overlay').style.display = 'none';
                document.getElementById('engine-screen').style.filter = '';
                document.getElementById('smoke-overlay').style.display = 'none';
                document.getElementById('smoke-overlay').removeAttribute('data-inited');
                document.getElementById('kinetic-text-overlay').style.display = 'none';
                document.getElementById('kinetic-text-overlay').removeAttribute('data-value');
                document.getElementById('word-shuffle-overlay').style.display = 'none';
                return; // Stop halts the sequence
        }
    }


    // ---- Ménage ciblé : chaque étape n'efface que ce qu'elle utilise (carte calculée depuis le code des effets) ----
    const STEP_ELEMENTS = {"blackout": [], "torch": [], "heartbeat": [], "flash": [], "emojis": ["emoji-display"], "shuffle": ["media-display"], "reveal": ["media-display"], "video": ["video-display"], "words": ["emoji-display"], "heart": ["heart-svg"], "dice": ["dice", "dice-container"], "rippleFromLogo": ["ripple-overlay"], "audio": [], "text": ["text-display"], "pulse": [], "spiral": ["spiral-overlay"], "color": ["color-overlay"], "number": ["number-display"], "breathing": [], "glitch": ["glitch-text-overlay"], "ripple": ["ripple-center"], "zoom": [], "shake": [], "fade": ["fade-overlay"], "cardFlip": ["card-flip", "card-flip-container"], "slot": ["slot-container"], "pinpoint": ["pinpoint-target"], "unlock": ["unlock-icon"], "mirror": [], "wave": ["wave-overlay"], "sparkle": [], "fire": ["fire-container"], "beat": [], "silence": [], "staticNoise": ["static-overlay"], "eye": ["eye-container"], "puzzle": ["puzzle-container"], "mask": ["mask-overlay"], "crystal": ["crystal-ball"], "snapshot": ["snapshot-flash"], "starfield": [], "countdown": ["countdown-display"], "arrow": ["arrow"], "pause": [], "revealImage": ["reveal-image-display"], "mosaic": ["color-overlay", "emoji-display", "media-display"], "spotlight": ["spotlight-overlay"], "scratch": ["scratch-canvas"], "typing": ["typing-display"], "shatter": ["shatter-overlay"], "blow": [], "iris": ["iris-overlay"], "invert-flash": ["invert-flash-overlay"], "smoke": ["smoke-overlay"], "kinetic-text": ["kinetic-text-overlay"], "word-shuffle": ["word-shuffle-overlay", "word-shuffle-text"], "stop": ["arrow", "invert-flash-overlay", "kinetic-text-overlay", "media-display", "smoke-overlay", "video-display", "word-shuffle-overlay"]};
    const STEP_BODY = {"blackout": ["blackout-bg"], "torch": ["torch-bg"], "heartbeat": ["@style"], "flash": ["@style", "flash-bg"], "shuffle": ["white-bg"], "reveal": ["white-bg"], "pulse": ["@style", "pulse-bg"], "breathing": ["@style", "breathing-bg"], "glitch": ["@style", "glitch-bg"], "zoom": ["zoom-bg"], "shake": ["shake-bg"], "beat": ["beat-flash"], "scratch": ["@style"], "blow": ["@style"]};
    const BG_CLASSES = ['blackout-bg', 'torch-bg', 'white-bg'];
    function setBg(body, cls) { BG_CLASSES.forEach(c => { if (c !== cls) body.classList.remove(c); }); body.classList.add(cls); }
    function resetBodyAndScreen() {
        const body = document.getElementById('main-body');
        const screen = document.getElementById('engine-screen');
        if (screen) screen.style.filter = '';
        body.style.transform = ''; body.style.transition = ''; body.style.animationDuration = '';
        ['--zoom-intensity', '--shake-intensity', '--breathing-color', '--pulse-color'].forEach(v => body.style.removeProperty(v));
        document.documentElement.style.removeProperty('--beat-color');
        const td = document.getElementById('typing-display'); if (td) td._lastCharsToShow = undefined;
    }
    function stopVideo() {
        const v = document.getElementById('video-display');
        if (!v) return;
        try { v.pause(); } catch (e) { }
        v.removeAttribute('data-current-url');
    }
    const EMPTY_ON_CLEAR = { 'puzzle-container': 'html', 'slot-container': 'text', 'smoke-overlay': 'html', 'shatter-overlay': 'html', 'typing-display': 'html', 'kinetic-text-overlay': 'html', 'word-shuffle-text': 'text', 'emoji-display': 'text' };
    function clearStep(step) {
        const ids = STEP_ELEMENTS[step.type] || [];
        ids.forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            el.style.display = 'none';
            el.style.animation = '';
            el.style.transform = '';
            el.classList.remove('active');
            delete el.dataset.inited; delete el.dataset.value; el.removeAttribute('data-value');
            const mode = EMPTY_ON_CLEAR[id];
            if (mode === 'html') el.innerHTML = '';
            if (mode === 'text') el.textContent = '';
            if (id === 'emoji-display') el.style.cssText = '';
            if (id === 'scratch-canvas' && el.getContext) el.getContext('2d').clearRect(0, 0, el.width, el.height);
        });
        if (ids.includes('video-display')) stopVideo();
        const body = document.getElementById('main-body');
        (STEP_BODY[step.type] || []).forEach(c => {
            if (c === '@style') { body.style.backgroundColor = ''; body.style.animation = ''; body.style.transform = ''; body.style.animationDuration = ''; }
            else body.classList.remove(c);
        });
        if (step.type === 'invert-flash') { const s = document.getElementById('engine-screen'); if (s) s.style.filter = ''; }
        if (step.type === 'blow' && window._blowInterval) { clearInterval(window._blowInterval); window._blowInterval = null; }
    }

    // ---- Planification : « après la précédente » (après la fin de TOUT ce qui joue) ou « en même temps que la précédente », + retard ----
    function plan(steps) {
        let maxEnd = 0, prevStart = 0;
        return steps.map((s, i) => {
            const d = Math.max(0, Number(s.duration) || 0);
            const delay = Math.max(0, Number(s.delay) || 0);
            const start = (i > 0 && s.start === 'with') ? prevStart + delay : maxEnd + delay;
            prevStart = start;
            maxEnd = Math.max(maxEnd, start + d);
            return { step: s, start, end: start + d };
        });
    }
    function planTotal(items) { return items.reduce((m, it) => Math.max(m, it.end), 0); }

    // ---- Mosaïque : couleur moyenne de la case (rang, siège) de l'image ----
    // Vu depuis la scène : rang 1 = bas de l'image. Siège 1 à gauche ou à droite selon le réglage.
    const mosaicImages = new Map();
    function mosaicSrc(url) {
        return /^https?:\/\//i.test(url) && !url.startsWith(location.origin) ? '/mosaic-src?u=' + encodeURIComponent(url) : url;
    }
    function loadMosaicImage(url) {
        if (!mosaicImages.has(url)) {
            mosaicImages.set(url, new Promise((ok, ko) => {
                const im = new Image();
                im.onload = () => ok(im); im.onerror = ko;
                im.src = mosaicSrc(url);
            }));
        }
        return mosaicImages.get(url);
    }
    function mosaicColor(url, seat, grid) {
        return loadMosaicImage(url).then(im => {
            const c = document.createElement('canvas');
            c.width = grid.seats; c.height = grid.rows;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(im, 0, 0, grid.seats, grid.rows);
            const x = grid.seat1Left ? seat.seat - 1 : grid.seats - seat.seat;
            const y = grid.rows - seat.row;
            if (x < 0 || y < 0 || x >= grid.seats || y >= grid.rows) return '#000';
            const d = ctx.getImageData(x, y, 1, 1).data;
            return `rgb(${d[0]},${d[1]},${d[2]})`;
        });
    }

    // Identifiant de la séquence en cours : un nouveau lancement ou stop() arrête l'ancienne boucle.
    let activeRunId = 0;

    // run(routine, targetTime, { now, onFinish, shouldStop, onStop, onStep })
    // Planning absolu : chaque étape démarre à targetTime + somme des durées précédentes.
    // Un appareil en retard rattrape au lieu de décaler la suite.
    // Pause / reprise / saut : décalage de l'horloge de la séquence (même base de temps pour tous les téléphones)
    let timeShift = 0, pausedAt = null;
    function run(routine, targetTime, o) {
        o = o || {};
        const rawNow = o.now || (() => Date.now());
        timeShift = 0; pausedAt = null;
        const now = () => (pausedAt !== null ? pausedAt : rawNow()) - timeShift;
        const runId = ++activeRunId;
        // Copie des étapes : le moteur y range son état (_first, _audioStarted…), la routine source reste propre.
        const steps = (routine.steps || []).filter(s => s.active).map(s => Object.assign({}, s));
        const items = plan(steps).map((it, idx) => Object.assign(it, { idx, status: 0 }));
        let lastFailed = -1;

        const update = () => {
            if (runId !== activeRunId) return;
            if (o.shouldStop && o.shouldStop()) { activeRunId++; if (o.onStop) o.onStop(); return; }
            const t = now();
            if (t < targetTime) { requestAnimationFrame(update); return; }
            const el = t - targetTime;

            // Fin des étapes dont l'heure est passée : chacune n'efface que ses propres éléments
            for (const it of items) {
                if (it.status === 1 && el >= it.end && it.end > it.start) {
                    it.status = 2;
                    clearStep(it.step);
                    log("  ✓ " + it.step.type + " terminé");
                }
            }
            // Départ des étapes : une étape de durée 0 joue une image (ex. lancer un son) ;
            // un téléphone très en retard saute les étapes entièrement passées.
            for (const it of items) {
                if (it.status !== 0 || el < it.start) continue;
                const instant = it.end === it.start;
                if (!instant && el >= it.end) { it.status = 2; continue; }
                if (instant && el - it.start > 1500) { it.status = 2; continue; }
                it.status = 1; it.step._first = true;
                log("Step " + (it.idx + 1) + "/" + items.length + ": " + it.step.type + " (" + it.step.duration + "ms)");
                if (o.onStep) { try { o.onStep(it.idx, it.step); } catch (e) { } }
            }
            // Dessin de toutes les étapes en cours (jusqu'à 3 recommandées), dans l'ordre de la routine
            for (const it of items) {
                if (it.status !== 1) continue;
                try {
                    renderStep(it.step, t, el - it.start);
                } catch (err) {
                    if (lastFailed !== it.idx) { lastFailed = it.idx; console.error("[MOTEUR] Erreur dans l'étape " + it.step.type + ":", err); }
                }
                it.step._first = false;
                if (it.end === it.start) it.status = 2; // étape instantanée : une seule image
            }
            if (items.every(it => it.status === 2)) { activeRunId++; if (o.onFinish) o.onFinish(); return; }
            requestAnimationFrame(update);
        };
        requestAnimationFrame(update);
        return runId;
    }

    function stop() { activeRunId++; if (window._blowInterval) { clearInterval(window._blowInterval); window._blowInterval = null; } }
    function isRunning(id) { return id === activeRunId; }

    window.CCEngine = {
        configure: function (o) { Object.assign(opts, o || {}); },
        run: run, stop: stop, isRunning: isRunning,
        pause: (at) => { if (pausedAt === null) pausedAt = at; },
        resume: (shift) => { if (pausedAt !== null) { pausedAt = null; timeShift += shift; } },
        skip: (ms) => { timeShift -= ms; },
        plan: plan, planTotal: planTotal, clearStep: clearStep,
        renderStep: renderStep, clearStepLayers: clearStepLayers, preloadMosaic: (url) => loadMosaicImage(url).catch(() => { })
    };
})();
