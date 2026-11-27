/*
 * LANTERN DEEP - "The dark remembers what you take."
 * A top-down exploration roguelite in plain HTML5 Canvas. No libraries, no assets.
 *
 * File map (search for the === banners):
 *   1 Configuration        7 World generation     13 Particle effects
 *   2 Game data            8 Relics & inventory   14 Rendering
 *   3 Utilities            9 Lantern              15 Village
 *   4 Save data           10 Player               16 Story & discovery
 *   5 Input manager       11 Creatures & AI       17 UI
 *   6 Audio manager       12 Collision & grid     18 Run state, debug, main loop
 */
(function () {
  'use strict';

  // === 1. CONFIGURATION =====================================================
  // Every tunable number lives here so balancing never means hunting through code.
  const CONFIG = {
    tile: 32,
    grid: { cols: 5, rows: 5, cellW: 17, cellH: 13 }, // one room per grid cell
    maxDelta: 0.05,

    player: { radius: 10, speed: 122, accel: 950, friction: 1150, maxHp: 100, invuln: 1.1 },
    terrain: { shallowSlow: 0.74, deepSlow: 0.52, thornSlow: 0.62, deepFuelDrain: 0.9, thornDamage: 8 },

    lantern: {
      maxFuel: 100,
      modes: [
        { id: 'dim', label: 'DIM', radius: 100, drain: 0.2, attract: 0.45 },
        { id: 'normal', label: 'NORMAL', radius: 172, drain: 0.5, attract: 1 },
        { id: 'bright', label: 'BRIGHT', radius: 272, drain: 1.15, attract: 1.7 }
      ],
      darkRadius: 54,
      warnings: [25, 10, 5],
      flareCost: 9,
      flareRadius: 128,
      flareStun: 2.6,
      flareCooldown: 2.5,
      darkGrace: 20,       // seconds of total darkness before dread starts to hurt
      dreadDps: 1.25,
      emergencyDrops: 2,   // fuel flasks that appear nearby when the flame first dies
      maxDarkRescues: 2
    },

    creatures: {
      moth: { name: 'Cave Moth', radius: 8, speed: 74, hp: 1, fuelDrain: 7, cooldown: 3.2 },
      burrower: { name: 'Burrower', radius: 13, speed: 90, hp: 2, damage: 26, warn: 0.95, strike: 30, lead: 0.76, trigger: 108, up: 1.8, cooldown: 2.6, sense: 250 },
      watcher: { name: 'Watcher', radius: 12, speed: 94, hp: 3, damage: 24, windup: 0.55, closeRange: 74 },
      leech: { name: 'Lantern Leech', radius: 10, speed: 54, hp: 2, fuelDrain: 2.6, hpDrain: 3, shake: 4, sense: 220 },
      eliteSpeed: 1.18,
      eliteHpBonus: 2,
      activeRadius: 720
    },

    layers: [
      null,
      { name: 'Rootbound Caves', rooms: 11, valueMult: 1, creatureMult: 1, liftTime: 2.6 },
      { name: 'Flooded Ruins', rooms: 14, valueMult: 1.8, creatureMult: 1.35, liftTime: 3.6 }
    ],

    treasure: { shardMin: 3, shardMax: 8, fuelFlask: 28, springHeal: 45, baseKeep: 0.1, threadKeep: 0.2, knotKeep: 0.4, maxKeep: 0.7, echoShare: 0.75 },
    echo: { expireRuns: 3, growth: 1.25, maxDanger: 3 },
    inventory: { base: 5 },
    liftRange: 78,
    interactRange: 36,
    spawnSafeTiles: 7,

    fx: { shakeMax: 7, particlesDesktop: 260, particlesMobile: 110, texts: 24, rings: 12, warnings: 12 },

    upgrades: {
      reservoir: { station: 'workshop', name: 'Reservoir', desc: '+20 maximum fuel', costs: [60, 140, 260] },
      lens: { station: 'workshop', name: 'Ground Lens', desc: '+9% light radius', costs: [80, 170, 300] },
      wick: { station: 'workshop', name: 'Braided Wick', desc: 'Bright mode burns 14% less fuel', costs: [70, 150, 280] },
      satchel: { station: 'bench', name: 'Deep Satchel', desc: '+1 relic slot', costs: [90, 180, 320] },
      boots: { station: 'bench', name: 'Hobnail Boots', desc: '+5% movement speed', costs: [70, 150, 260] },
      kit: { station: 'bench', name: 'Starter Kit', desc: 'Level 1: begin with a Moth Jar. Level 2: also an Echo Bell. Starter relics are worth nothing.', costs: [120, 240] }
    }
  };

  // Tile identifiers used by the world grid.
  const T = { WALL: 0, FLOOR: 1, SHALLOW: 2, DEEP: 3, THORN: 4, HIDDEN: 5, STONE: 6, DOOR: 7, SECRET: 8 };

  // === 2. GAME DATA =========================================================
  const RELICS = {
    amber: { name: 'Amber Seed', rarity: 'Common', value: 20, color: '#ffb02e', desc: 'Warm to the touch. Something small sleeps inside.', effect: 'Use: crush it for 25 fuel.', usable: true, weight: [42, 26] },
    bell: { name: 'Echo Bell', rarity: 'Uncommon', value: 32, color: '#d9a066', desc: 'It rings a moment before you move it.', effect: 'Use: set it down. Creatures rush to the sound.', usable: true, weight: [18, 14] },
    jar: { name: 'Moth Jar', rarity: 'Uncommon', value: 28, color: '#c8f28a', desc: 'The moth inside has been alive for forty years.', effect: 'Use: release a friendly light that follows you.', usable: true, weight: [18, 12] },
    floodglass: { name: 'Floodglass', rarity: 'Rare', value: 64, color: '#8fe3ff', desc: 'Looking through it, the water has a floor.', effect: 'Carried: reveals hidden stones and cracked walls.', usable: false, weight: [0, 24] },
    compass: { name: 'Bone Compass', rarity: 'Rare', value: 44, color: '#ece3cb', desc: 'The needle is a finger bone. It still points.', effect: 'Carried: points to the nearest mine lift.', usable: false, weight: [11, 12] },
    thread: { name: 'Black Thread', rarity: 'Rare', value: 40, color: '#b58cff', desc: 'Tied to your wrist, it remembers the way up.', effect: 'Carried: more treasure survives if you fall.', usable: false, weight: [11, 12] }
  };
  const RELIC_IDS = Object.keys(RELICS);

  const COMBOS = [
    { id: 'lure', name: 'Lure Lantern', needs: ['bell', 'jar'], consumes: ['bell', 'jar'], desc: 'Throw a bright, ringing decoy. Creatures chase it for 15 seconds.' },
    { id: 'wayfinder', name: 'Wayfinder', needs: ['compass', 'floodglass'], consumes: ['floodglass'], desc: 'Burn the glass in the compass: the safe route to a lift appears for 30 seconds.' },
    { id: 'knot', name: 'Mooring Knot', needs: ['thread', 'amber'], consumes: ['thread', 'amber'], desc: 'If you fall this run, a large share of your treasure still reaches home.' },
    { id: 'honey', name: 'Honey Light', needs: ['amber', 'jar'], consumes: ['amber', 'jar'], desc: '+40 fuel. Moths and leeches ignore you for 22 seconds.' }
  ];

  const CREATURE_NOTES = {
    moth: { note: 'Harmless in gentle light. A bright flame draws it in to drink your fuel.', tip: 'Switch to Dim or Normal and it loses interest.' },
    burrower: { note: 'Hunts by footfall beneath the stone. The soil marks where it will rise.', tip: 'Keep out of the marked circle: stop short or turn. While it is above ground, flare it.' },
    watcher: { note: 'A statue in the dark. Bright light wakes it, or a normal flame held close, and it walks.', tip: 'Dim your lantern and it stops. More light is not always safer.' },
    leech: { note: 'Slow, patient, and fond of lamp glass. It drinks until shaken loose.', tip: 'Wiggle back and forth, tap Use repeatedly, or flare.' }
  };

  const LORE = {
    glow: { title: 'Notice, nailed to the well', text: 'The old mine is glowing again. Something huge is waking up down there. The Big Lamp that kept it asleep broke into three pieces.', question: 'Who lit a lamp down there?', kind: 'story' },
    expedition: { title: "Expedition log, day 3", text: 'Six of us went down. The roots close behind us at night. Marrit says we should leave marks, so someone can follow.', question: 'Did anyone ever follow them?', kind: 'story' },
    notalone: { title: 'Scratched into the wall', text: 'Count the bootprints. We were six. There are seven sets, and the seventh walks backwards.', question: 'What was walking with them?', kind: 'story' },
    recognise: { title: 'A thought, not your own', text: 'They lean toward your flame, as if they know it. As if they have waited a long time to see it again.', question: 'Where have they seen this lantern before?', kind: 'story' },
    deepdoor: { title: 'The deepest door', text: 'The great door stands open the width of a finger. The scratches around the latch are all on the far side. Your flame bends toward the gap, and something behind it breathes out.', question: 'Was the lantern made to light this place, or to keep it asleep?', kind: 'story' },
    n1: { title: 'Torn page', text: 'Oil is short. We burn it low and bright only to search. The watching stones moved when Aldo turned his lamp up.', question: 'How many stones were there when you came in?', kind: 'note' },
    n2: { title: "Cook's list", text: 'Bread, two days. Salt, plenty. Lamp wicks: the lantern bearer will not share. She says hers must never go out.', question: 'Why must it never go out?', kind: 'note' },
    n3: { title: 'Wet journal', text: 'The ruins are older than the village. Every door has a lamp carved on it, shuttered, as if closed on purpose.', question: 'Who closed them?', kind: 'note' },
    n4: { title: 'Letter, never sent', text: 'Mother, we came back up yesterday. Everyone says we have been gone a year. I do not remember coming home, only being sent.', question: 'Who sent them back?', kind: 'note' },
    n5: { title: "Surveyor's sketch", text: 'The well sits exactly above a round chamber. The founders did not build the village near the mine. They built it on top, like a lid.', question: 'What is the lid holding down?', kind: 'note' },
    m1: { title: 'Wall marking', text: 'A drawing of a lamp, a closed eye beneath it. Under the eye: HUSH.', question: 'Hush, or what?', kind: 'mark' },
    m2: { title: 'Wall marking', text: 'Arrows point down. A newer hand has crossed out every one and drawn them pointing up.', question: 'Which hand should you trust?', kind: 'mark' },
    m3: { title: 'Wall marking', text: 'Seven handprints. One has too many fingers.', question: 'Is it still down here?', kind: 'mark' },
    m4: { title: 'Wall marking', text: 'THE DARK KEEPS A COUNT OF WHAT YOU TAKE.', question: 'What happens when the count is full?', kind: 'mark' }
  };
  const LORE_IDS = Object.keys(LORE);

  const REWARDS = [
    { id: 'relics', name: 'Full Cabinet', desc: 'Discover all six relics', marks: 150, goal: 6, progress: s => Object.keys(s.relics).length },
    { id: 'bestiary', name: 'Field Naturalist', desc: 'Study all four creatures', marks: 120, goal: 4, progress: s => Object.keys(s.creatures).length },
    { id: 'reader', name: 'Quiet Reader', desc: 'Collect eight pieces of lore', marks: 90, goal: 8, progress: s => Object.keys(s.lore).length },
    { id: 'echo', name: 'What Was Lost', desc: 'Recover a death echo', marks: 60, goal: 1, progress: s => s.stats.echoesRecovered }
  ];

  // Short silly-spooky lines. Flavour only: causes of death are still stated plainly.
  const QUIPS = {
    stun: ['Oof!', 'Rude!', 'My eyes!', 'Bonk!'],
    dispel: ['Poof!', 'Byeee', 'Tell my mum...', 'Worth it?'],
    hurt: ['Eep!', 'Yowch!', 'Not the face!'],
    pickup: ['Ooh, shiny!', 'Yoink!', 'Mine now!'],
    escape: ['The well burps you back out.', 'You smell strongly of cave. Worth it.', 'Pip asks if you saw any ghosts. You lie.'],
    watcher: 'It only wanted a hug. With its whole body.',
    burrower: 'Lesson learned: the floor is hungry.',
    leech: 'You have been thoroughly slurped.',
    thorn: 'Defeated by a shrubbery.',
    vent: 'Taken out by a mushroom sneeze.',
    geyser: 'You were washed. Aggressively.',
    dark: 'Something in the dark whispered "mine".'
  };
  const quip = key => {
    const q = QUIPS[key];
    return Array.isArray(q) ? q[Math.floor(Math.random() * q.length)] : q || '';
  };

  // The goal of the game: find these, carry them home, then shut the Big Door.
  const PIECES = [
    { id: 'mossy', name: 'Mossy Piece', layer: 1, where: 'the Rootbound Caves' },
    { id: 'rusty', name: 'Rusty Piece', layer: 1, where: 'the locked vault in the caves (get the rusty key first)' },
    { id: 'soggy', name: 'Soggy Piece', layer: 2, where: 'the Flooded Ruins, down the stairs' }
  ];
  const WIN_BONUS = 500;

  // === 3. UTILITIES =========================================================
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
  const $ = id => document.getElementById(id);

  /** Small, fast, deterministic random generator (mulberry32). */
  function makeRng(seed) {
    let a = seed >>> 0;
    const next = function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
    next.range = (lo, hi) => lo + next() * (hi - lo);
    next.chance = p => next() < p;
    next.pick = arr => arr[Math.floor(next() * arr.length)];
    next.shuffle = arr => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
      }
      return arr;
    };
    return next;
  }

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    return h >>> 0;
  }
  const randomSeed = () => (Math.random() * 4294967295) >>> 0;
  /** Seed shared by everyone on the same calendar day (daily challenge hook). */
  const dailySeed = (date = new Date()) => hashString('lantern-' + date.toISOString().slice(0, 10));
  const hashCell = (x, y) => (Math.imul(x, 374761393) ^ Math.imul(y, 668265263)) >>> 0;

  // === 4. SAVE DATA =========================================================
  const Save = (function () {
    const KEY = 'lanternDeep.save.v1';
    const prefersReduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const DEFAULT_KEYS = { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', interact: 'KeyE', lantern: 'KeyF', flare: 'KeyQ', combine: 'KeyC' };

    function defaults() {
      return {
        version: 1,
        currency: 0,
        upgrades: { reservoir: 0, lens: 0, wick: 0, satchel: 0, boots: 0, kit: 0 },
        relics: {},     // relic id -> times found
        creatures: {},  // creature id -> true once studied
        lore: {},       // lore id -> true
        rewards: {},    // reward id -> claimed
        bestDepth: 0,
        echoes: {},     // layer number -> death echo
        tutorialDone: false,
        introSeen: false,
        pieces: {},     // Lamp Pieces brought safely home
        won: false,
        stats: { runs: 0, escapes: 0, deaths: 0, echoesRecovered: 0, banked: 0, layer1: 0, layer2: 0, wins: 0 },
        settings: { guide: true, muted: false, reducedMotion: prefersReduced, highContrast: false, textSize: 1, keys: Object.assign({}, DEFAULT_KEYS) }
      };
    }

    // Copy only values whose type matches the default, so a damaged save cannot break the game.
    function merge(base, saved) {
      if (!saved || typeof saved !== 'object') return base;
      for (const k of Object.keys(base)) {
        const b = base[k], s = saved[k];
        if (s === undefined || s === null) continue;
        if (b && typeof b === 'object') {
          if (Object.keys(b).length === 0) { if (typeof s === 'object') base[k] = s; }
          else merge(b, s);
        } else if (typeof s === typeof b && (typeof s !== 'number' || Number.isFinite(s))) base[k] = s;
      }
      return base;
    }

    const api = {
      data: defaults(),
      available: true,
      DEFAULT_KEYS,
      load() {
        try {
          const raw = window.localStorage.getItem(KEY);
          if (raw) api.data = merge(defaults(), JSON.parse(raw));
        } catch (err) {
          console.warn('Lantern Deep: could not read the save, starting fresh.', err);
          api.data = defaults();
        }
        for (const id of Object.keys(CONFIG.upgrades)) {
          api.data.upgrades[id] = clamp(Math.floor(api.data.upgrades[id]), 0, CONFIG.upgrades[id].costs.length);
        }
      },
      persist() {
        try { window.localStorage.setItem(KEY, JSON.stringify(api.data)); api.available = true; }
        catch (err) { api.available = false; }
      },
      /** New Game keeps the player's settings; Reset Save wipes everything. */
      reset(keepSettings) {
        const settings = api.data.settings;
        api.data = defaults();
        if (keepSettings) api.data.settings = settings;
        api.persist();
      }
    };
    return api;
  })();

  // === 5. INPUT MANAGER =====================================================
  // Keyboard, mouse and touch all become the same two things: a movement axis
  // and a short queue of named actions.
  const Input = (function () {
    const held = new Set();
    const queue = [];
    const axisOut = { x: 0, y: 0 };
    const joy = { id: null, x: 0, y: 0, cx: 0, cy: 0 };
    const ARROWS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
    let isTouch = false;
    let capture = null; // set while the player is remapping a key

    function push(action) { if (queue.length < 12) queue.push(action); }

    function setTouch(on) {
      if (isTouch === on) return;
      isTouch = on;
      document.body.classList.toggle('touch', on);
    }

    function keyAction(code) {
      const keys = Save.data.settings.keys;
      if (code === 'Escape') return 'pause';
      if (code === keys.interact || code === 'Space' || code === 'Enter') return 'interact';
      if (code === keys.lantern) return 'lantern';
      if (code === keys.flare) return 'flare';
      if (code === keys.combine) return 'combine';
      if (/^Digit[1-9]$/.test(code)) return 'slot' + (Number(code.slice(5)) - 1);
      return null;
    }

    function onKeyDown(e) {
      if (capture) {
        e.preventDefault();
        const done = capture; capture = null;
        done(e.code === 'Escape' ? null : e.code);
        return;
      }
      if (e.code === 'Backquote') { e.preventDefault(); if (!e.repeat) push('debug'); return; }
      if (/^F[1-6]$/.test(e.code) && api.debugActive) { e.preventDefault(); if (!e.repeat) push(e.code); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Let Enter and Space press focused menu buttons as usual.
      const onButton = e.target && e.target.tagName === 'BUTTON';
      if (onButton && (e.code === 'Space' || e.code === 'Enter') && !api.inRun()) return;
      if (e.code === 'Space' || e.code.startsWith('Arrow')) { if (api.inRun()) e.preventDefault(); }
      held.add(e.code);
      if (!e.repeat) {
        const a = keyAction(e.code);
        if (a) { if (onButton && api.inRun()) e.preventDefault(); push(a); }
      }
    }

    function bindTouchButton(el, action) {
      el.addEventListener('pointerdown', e => { e.preventDefault(); el.classList.add('pressed'); push(action); });
      const up = () => el.classList.remove('pressed');
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', up);
    }

    function bindJoystick() {
      const zone = $('joyZone'), base = $('joyBase'), knob = $('joyKnob');
      const RANGE = 44;
      function move(e) {
        let dx = e.clientX - joy.cx, dy = e.clientY - joy.cy;
        const len = Math.hypot(dx, dy);
        if (len > RANGE) { dx *= RANGE / len; dy *= RANGE / len; }
        joy.x = dx / RANGE; joy.y = dy / RANGE;
        knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      }
      function end(e) {
        if (e && e.pointerId !== joy.id) return;
        joy.id = null; joy.x = 0; joy.y = 0;
        knob.style.transform = ''; base.style.transform = '';
      }
      zone.addEventListener('pointerdown', e => {
        e.preventDefault();
        if (joy.id !== null) return;
        joy.id = e.pointerId;
        // The stick floats to wherever the thumb lands, so it never needs looking at.
        base.style.transform = '';
        const r = base.getBoundingClientRect();
        const bx = r.left + r.width / 2, by = r.top + r.height / 2;
        base.style.transform = 'translate(' + (e.clientX - bx) + 'px,' + (e.clientY - by) + 'px)';
        joy.cx = e.clientX; joy.cy = e.clientY;
        try { zone.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
        move(e);
      });
      zone.addEventListener('pointermove', e => { if (e.pointerId === joy.id) move(e); });
      zone.addEventListener('pointerup', end);
      zone.addEventListener('pointercancel', end);
      zone.addEventListener('lostpointercapture', end);
      api.releaseStick = () => end(null);
    }

    const api = {
      debugActive: false,
      inRun: () => false,
      releaseStick: () => {},
      get isTouch() { return isTouch; },
      push,
      init() {
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', e => held.delete(e.code));
        window.addEventListener('blur', () => api.clear());
        window.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') setTouch(true); else if (e.pointerType === 'mouse') setTouch(false); }, true);
        window.addEventListener('contextmenu', e => e.preventDefault());
        if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) setTouch(true);
        bindJoystick();
        bindTouchButton($('tUse'), 'interact');
        bindTouchButton($('tLantern'), 'lantern');
        bindTouchButton($('tFlare'), 'flare');
      },
      clear() { held.clear(); queue.length = 0; api.releaseStick(); },
      captureKey(callback) { capture = callback; },
      next() { return queue.shift(); },
      /** Returns a reused {x,y} vector with length <= 1. */
      axis() {
        const keys = Save.data.settings.keys;
        const down = dir => held.has(keys[dir]) || held.has(ARROWS[dir]);
        let x = (down('right') ? 1 : 0) - (down('left') ? 1 : 0);
        let y = (down('down') ? 1 : 0) - (down('up') ? 1 : 0);
        if (joy.id !== null && Math.hypot(joy.x, joy.y) > 0.16) { x = joy.x; y = joy.y; }
        const len = Math.hypot(x, y);
        if (len > 1) { x /= len; y /= len; }
        axisOut.x = x; axisOut.y = y;
        return axisOut;
      }
    };
    return api;
  })();

  // === 6. AUDIO MANAGER =====================================================
  // All sound is synthesised with the Web Audio API; nothing is loaded.
  const Sound = (function () {
    let ctx = null, master = null, ambientGain = null, noiseBuffer = null;
    const timers = { drip: 2, call: 9, crackle: 0.3, heart: 0 };
    let ambienceOn = false;

    function init() {
      if (ctx) { if (ctx.state === 'suspended' && !document.hidden) ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = Save.data.settings.muted ? 0 : 0.55;
      master.connect(ctx.destination);
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuffer.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

      // Low cave hum: two detuned oscillators and a breath of filtered noise.
      ambientGain = ctx.createGain();
      ambientGain.gain.value = 0;
      ambientGain.connect(master);
      [[48, 'sine', 0.5], [72.4, 'triangle', 0.18]].forEach(([f, type, v]) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type; o.frequency.value = f; g.gain.value = v;
        o.connect(g); g.connect(ambientGain); o.start();
      });
      const wind = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), wg = ctx.createGain();
      wind.buffer = noiseBuffer; wind.loop = true; lp.type = 'lowpass'; lp.frequency.value = 180; wg.gain.value = 0.35;
      wind.connect(lp); lp.connect(wg); wg.connect(ambientGain); wind.start();
      setAmbience(ambienceOn);
    }

    function tone(f, dur, vol, type, endF, delay) {
      if (!ctx || Save.data.settings.muted) return;
      const t = ctx.currentTime + (delay || 0);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f, t);
      if (endF) o.frequency.exponentialRampToValueAtTime(Math.max(20, endF), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, dur / 3));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + dur + 0.05);
    }

    function noise(dur, vol, filterType, freq, delay) {
      if (!ctx || Save.data.settings.muted) return;
      const t = ctx.currentTime + (delay || 0);
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noiseBuffer; f.type = filterType; f.frequency.value = freq;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(master);
      s.start(t, Math.random() * 0.5, dur + 0.05);
    }

    const arpeggio = (notes, step, dur, vol, type) => notes.forEach((n, i) => tone(n, dur, vol, type, null, i * step));

    const SFX = {
      pickup: () => arpeggio([660, 880, 1320], 0.06, 0.22, 0.16, 'triangle'),
      shard: () => tone(1250 + Math.random() * 250, 0.12, 0.09, 'triangle'),
      fuel: () => { noise(0.25, 0.18, 'bandpass', 900); tone(300, 0.3, 0.14, 'sine', 620); },
      secret: () => arpeggio([392, 523, 659, 784, 1047], 0.11, 0.6, 0.12, 'sine'),
      layer: () => { arpeggio([147, 220, 294, 349], 0.22, 1.4, 0.18, 'triangle'); noise(1.4, 0.1, 'lowpass', 300); },
      warn: () => arpeggio([440, 330], 0.16, 0.2, 0.18, 'square'),
      escape: () => arpeggio([392, 494, 587, 784, 988], 0.12, 0.7, 0.16, 'triangle'),
      loss: () => arpeggio([330, 262, 196, 131], 0.2, 0.8, 0.18, 'sawtooth'),
      echo: () => { arpeggio([523, 784, 659, 1047], 0.14, 0.9, 0.12, 'sine'); tone(110, 1.2, 0.14, 'sine'); },
      activate: () => { tone(520, 0.4, 0.14, 'sine', 1040); tone(780, 0.5, 0.08, 'triangle', null, 0.08); },
      bell: () => { tone(740, 1.5, 0.18, 'sine'); tone(1108, 1.1, 0.08, 'sine'); },
      flare: () => { noise(0.4, 0.3, 'highpass', 700); tone(180, 0.35, 0.18, 'sine', 520); },
      hurt: () => { noise(0.2, 0.35, 'lowpass', 500); tone(160, 0.25, 0.2, 'sawtooth', 60); },
      defeat: () => { tone(500, 0.45, 0.14, 'sawtooth', 70); noise(0.3, 0.14, 'bandpass', 1200); },
      avoid: () => tone(480, 0.25, 0.07, 'sine', 720),
      attach: () => { tone(120, 0.3, 0.22, 'square', 80); noise(0.2, 0.2, 'lowpass', 400); },
      rumble: () => { noise(0.9, 0.35, 'lowpass', 140); tone(60, 0.9, 0.2, 'sine', 40); },
      emerge: () => noise(0.35, 0.35, 'lowpass', 800),
      moth: () => noise(0.18, 0.12, 'bandpass', 2400),
      wake: () => tone(90, 0.7, 0.2, 'sawtooth', 130),
      toggle: () => { tone(300, 0.08, 0.1, 'square'); noise(0.06, 0.1, 'highpass', 2000); },
      door: () => { noise(0.5, 0.25, 'lowpass', 350); tone(90, 0.5, 0.15, 'square', 55); },
      lever: () => { tone(200, 0.1, 0.18, 'square'); noise(0.8, 0.2, 'lowpass', 250, 0.15); },
      winch: () => { for (let i = 0; i < 6; i++) tone(140 + i * 18, 0.12, 0.1, 'square', null, i * 0.32); },
      buy: () => arpeggio([523, 659, 784], 0.07, 0.3, 0.16, 'triangle'),
      click: () => tone(420, 0.06, 0.07, 'triangle'),
      splash: () => noise(0.22, 0.14, 'bandpass', 1100),
      boing: () => { tone(170, 0.22, 0.15, 'sine', 640); tone(640, 0.2, 0.07, 'sine', 330, 0.16); },
      giggle: () => arpeggio([620, 760, 560, 700, 480], 0.085, 0.1, 0.07, 'triangle'),
      slurp: () => { noise(0.45, 0.2, 'bandpass', 650); tone(520, 0.4, 0.1, 'sawtooth', 110); },
      pop: () => tone(260, 0.12, 0.2, 'sine', 1100),
      snore: () => { tone(95, 1.1, 0.22, 'sawtooth', 60); noise(1.1, 0.12, 'lowpass', 260); tone(300, 0.6, 0.07, 'sine', 520, 1.15); },
      win: () => arpeggio([523, 659, 784, 1047, 784, 1047, 1319], 0.14, 0.6, 0.17, 'triangle'),
      geyser: () => noise(0.7, 0.2, 'highpass', 1200)
    };

    function setAmbience(on) {
      ambienceOn = on;
      if (!ctx) return;
      ambientGain.gain.setTargetAtTime(on ? 0.11 : 0.04, ctx.currentTime, 0.8);
    }

    return {
      init,
      setAmbience,
      play(name) { if (ctx && SFX[name]) SFX[name](); },
      setMuted(m) {
        if (ctx) master.gain.setTargetAtTime(m ? 0 : 0.55, ctx.currentTime, 0.05);
      },
      suspend() { if (ctx && ctx.state === 'running') ctx.suspend(); },
      resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); },
      /** Occasional drips, distant calls, flame crackle and the low-fuel heartbeat. */
      update(dt, info) {
        if (!ctx || Save.data.settings.muted) return;
        timers.drip -= dt; timers.call -= dt; timers.crackle -= dt; timers.heart -= dt;
        if (timers.drip <= 0) {
          timers.drip = (info.layer === 2 ? 0.7 : 2.2) + Math.random() * 3;
          tone(900 + Math.random() * 700, 0.14, 0.05, 'sine', 420);
        }
        if (timers.call <= 0) {
          timers.call = 8 + Math.random() * 12;
          tone(130 + Math.random() * 90, 1.3, 0.05, 'sawtooth', 70);
        }
        if (timers.crackle <= 0) {
          timers.crackle = 0.12 + Math.random() * (info.mode === 2 ? 0.22 : 0.8);
          if (info.fuel > 0) noise(0.03, info.mode === 2 ? 0.07 : 0.035, 'highpass', 2600);
        }
        if (info.fuel <= 10 && timers.heart <= 0) {
          timers.heart = info.fuel <= 0 ? 1.35 : 1.05;
          tone(62, 0.18, 0.35, 'sine', 40); tone(56, 0.2, 0.26, 'sine', 36, 0.22);
        }
      }
    };
  })();

  // === 7. WORLD GENERATION ==================================================
  // One room per cell of a coarse grid, joined by straight 3-wide corridors.
  // `layoutSeed` shapes the cave (reused so a death echo sits where you fell);
  // `contentSeed` scatters creatures and loot, so repeat visits still differ.
  const World = (function () {
    const TS = CONFIG.tile;
    const { cols: GC, rows: GR, cellW: CW, cellH: CH } = CONFIG.grid;
    const W = GC * CW, H = GR * CH;
    const HALF_W = (CW - 1) / 2, HALF_H = (CH - 1) / 2;

    const isSolidTile = t => t === T.WALL || t === T.DOOR || t === T.SECRET;
    const roomAtCell = (w, cx, cy) => w.cellRoom.get(cy * GC + cx);
    /** Number of corridors between two rooms. */
    function walkDistance(w, from, to) {
      const seen = new Map([[from.id, 0]]), queue = [from];
      for (let i = 0; i < queue.length; i++) {
        for (const l of queue[i].links) {
          const next = l.a === queue[i].id ? l.b : l.a;
          if (!seen.has(next)) { seen.set(next, seen.get(queue[i].id) + 1); queue.push(w.rooms[next]); }
        }
      }
      return seen.has(to.id) ? seen.get(to.id) : Infinity;
    }

    function addRoom(w, cx, cy, depth) {
      const room = { id: w.rooms.length, cx, cy, depth, role: 'normal', links: [], discovered: false, items: 0,
        centerX: cx * CW + HALF_W, centerY: cy * CH + HALF_H, x0: 0, y0: 0, x1: 0, y1: 0 };
      w.rooms.push(room);
      w.cellRoom.set(cy * GC + cx, room);
      return room;
    }

    function connect(w, a, b, type) {
      const link = { a: a.id, b: b.id, type: type || 'open' };
      w.links.push(link);
      a.links.push(link); b.links.push(link);
      return link;
    }

    function freeNeighbours(w, room) {
      const out = [];
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
        const x = room.cx + dx, y = room.cy + dy;
        if (x >= 0 && y >= 0 && x < GC && y < GR && !roomAtCell(w, x, y)) out.push([x, y]);
      });
      return out;
    }

    // Grow a random tree of rooms, favouring recent rooms so routes get long.
    function growTree(w, rng, count) {
      const sx = rng.chance(0.5) ? 0 : GC - 1, sy = rng.int(0, GR - 1);
      const start = addRoom(w, sx, sy, 0);
      start.role = 'start';
      let guard = 0;
      while (w.rooms.length < count && guard++ < 500) {
        const open = w.rooms.filter(r => freeNeighbours(w, r).length);
        if (!open.length) break;
        const parent = rng.chance(0.62) ? open[open.length - 1 - rng.int(0, Math.min(2, open.length - 1))] : rng.pick(open);
        // The start room keeps few exits so the first choice is readable.
        if (parent === start && start.links.length >= 2) continue;
        const [x, y] = rng.pick(freeNeighbours(w, parent));
        connect(w, parent, addRoom(w, x, y, parent.depth + 1));
      }
      return start;
    }

    /** Attach a brand-new leaf room to an existing one (secret rooms, vaults). */
    function addLeaf(w, rng, role, linkType, filter) {
      const parents = rng.shuffle(w.rooms.filter(r => freeNeighbours(w, r).length && filter(r)));
      if (!parents.length) return null;
      const p = parents[0];
      const [x, y] = rng.pick(freeNeighbours(w, p));
      const room = addRoom(w, x, y, p.depth + 1);
      room.role = role;
      connect(w, p, room, linkType);
      return room;
    }

    const idx = (x, y) => y * W + x;
    function setTile(w, x, y, t) { if (x > 0 && y > 0 && x < W - 1 && y < H - 1) w.tiles[idx(x, y)] = t; }
    function getTile(w, x, y) { return x < 0 || y < 0 || x >= W || y >= H ? T.WALL : w.tiles[idx(x, y)]; }
    // Tiles on the cross through a room's centre stay clear, which guarantees every route.
    const onSpine = (room, x, y, pad) => Math.abs(x - room.centerX) <= pad || Math.abs(y - room.centerY) <= pad;

    function carveRoom(w, rng, room, layer) {
      const ox = room.cx * CW, oy = room.cy * CH;
      const small = room.role === 'secret' || room.role === 'vault';
      const x0 = ox + (small ? rng.int(3, 4) : rng.int(1, 3));
      const x1 = ox + CW - 1 - (small ? rng.int(3, 4) : rng.int(1, 3));
      const y0 = oy + (small ? 3 : rng.int(1, 2));
      const y1 = oy + CH - 1 - (small ? 3 : rng.int(1, 2));
      Object.assign(room, { x0, y0, x1, y1 });
      const cut = [rng.int(1, 4), rng.int(1, 4), rng.int(1, 4), rng.int(1, 4)];
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const corner = Math.min(x - x0 + (y - y0) - cut[0], x1 - x + (y - y0) - cut[1], x - x0 + (y1 - y) - cut[2], x1 - x + (y1 - y) - cut[3]);
          if (corner < 0) continue;
          const edge = x === x0 || x === x1 || y === y0 || y === y1;
          if (edge && !onSpine(room, x, y, 2) && rng.chance(layer === 1 ? 0.32 : 0.14)) continue;
          setTile(w, x, y, T.FLOOR);
        }
      }
      if (small) return;
      const pillars = rng.int(0, layer === 1 ? 4 : 3);
      for (let i = 0; i < pillars; i++) {
        const px = rng.int(x0 + 2, x1 - 3), py = rng.int(y0 + 2, y1 - 3);
        const s = layer === 2 ? 2 : rng.int(1, 2);
        for (let y = py; y < py + s; y++) for (let x = px; x < px + s; x++) if (!onSpine(room, x, y, 2)) setTile(w, x, y, T.WALL);
      }
    }

    function carveLink(w, link) {
      const a = w.rooms[link.a], b = w.rooms[link.b];
      const horizontal = a.cy === b.cy;
      const from = horizontal ? Math.min(a.centerX, b.centerX) : Math.min(a.centerY, b.centerY);
      const to = horizontal ? Math.max(a.centerX, b.centerX) : Math.max(a.centerY, b.centerY);
      for (let p = from; p <= to; p++) {
        for (let o = -1; o <= 1; o++) {
          const x = horizontal ? p : a.centerX + o, y = horizontal ? a.centerY + o : p;
          if (getTile(w, x, y) === T.WALL) setTile(w, x, y, T.FLOOR);
        }
      }
      // Remember the three boundary tiles so doors and secret walls can seal them.
      const boundary = horizontal ? Math.max(a.cx, b.cx) * CW : Math.max(a.cy, b.cy) * CH;
      link.tiles = [-1, 0, 1].map(o => horizontal ? idx(boundary, a.centerY + o) : idx(a.centerX + o, boundary));
      link.x = horizontal ? (boundary + 0.5) * TS : (a.centerX + 0.5) * TS;
      link.y = horizontal ? (a.centerY + 0.5) * TS : (boundary + 0.5) * TS;
      link.horizontal = horizontal;
    }

    function blob(w, rng, room, tile, bw, bh, spinePad) {
      const x = rng.int(room.x0 + 1, Math.max(room.x0 + 1, room.x1 - bw));
      const y = rng.int(room.y0 + 1, Math.max(room.y0 + 1, room.y1 - bh));
      for (let j = y; j < y + bh; j++) {
        for (let i = x; i < x + bw; i++) {
          if (spinePad >= 0 && onSpine(room, i, j, spinePad)) continue;
          const corner = (i === x || i === x + bw - 1) && (j === y || j === y + bh - 1);
          if (!corner && getTile(w, i, j) === T.FLOOR) setTile(w, i, j, tile);
        }
      }
    }

    // A flooded pit in one quadrant, crossed by stepping stones that must be revealed.
    function deepPool(w, rng, room) {
      const left = rng.chance(0.5), top = rng.chance(0.5);
      const x0 = left ? room.x0 + 1 : room.centerX + 2, x1 = left ? room.centerX - 2 : room.x1 - 1;
      const y0 = top ? room.y0 + 1 : room.centerY + 2, y1 = top ? room.centerY - 2 : room.y1 - 1;
      if (x1 - x0 < 3 || y1 - y0 < 2) return null;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setTile(w, x, y, T.DEEP);
      const islandX = left ? x0 + 1 : x1 - 1, islandY = top ? y0 : y1;
      setTile(w, islandX, islandY, T.FLOOR);
      let x = islandX, y = islandY;
      const endY = top ? y1 : y0;
      const stepY = endY > y ? 1 : -1;
      while (y !== endY) { y += stepY; setTile(w, x, y, T.HIDDEN); }
      const stepX = left ? 1 : -1;
      while (x !== (left ? x1 : x0)) { x += stepX; setTile(w, x, y, T.HIDDEN); }
      return { x: (islandX + 0.5) * TS, y: (islandY + 0.5) * TS };
    }

    function walkableForPlacement(w, x, y) {
      const t = getTile(w, x, y);
      return t === T.FLOOR || t === T.SHALLOW;
    }

    /** Pick a free floor spot in a room, away from other items and the player's spawn. */
    function spot(w, rng, room, opts) {
      const o = opts || {};
      for (let i = 0; i < 80; i++) {
        const x = rng.int(room.x0 + 1, room.x1 - 1), y = rng.int(room.y0 + 1, room.y1 - 1);
        if (!walkableForPlacement(w, x, y)) continue;
        if (o.open && !(walkableForPlacement(w, x - 1, y) && walkableForPlacement(w, x + 1, y) && walkableForPlacement(w, x, y - 1) && walkableForPlacement(w, x, y + 1))) continue;
        const px = (x + 0.5) * TS, py = (y + 0.5) * TS;
        if (dist(px, py, w.start.x, w.start.y) < (o.fromStart === undefined ? 4.5 : o.fromStart) * TS) continue;
        const gap = (o.gap || 1.5) * TS * (i > 50 ? 0.5 : 1);
        if (w.items.some(it => Math.abs(it.x - px) < gap && Math.abs(it.y - py) < gap)) continue;
        return { x: px, y: py };
      }
      return { x: (room.centerX + 0.5) * TS, y: (room.centerY + 0.5) * TS };
    }

    function addItem(w, type, pos, extra) {
      const item = Object.assign({ type, x: pos.x, y: pos.y, gone: false, hidden: false, revealed: false }, extra);
      w.items.push(item);
      return item;
    }

    function pickRelic(rng, layer, rareBoost) {
      const weights = RELIC_IDS.map(id => RELICS[id].weight[layer - 1] * (rareBoost && RELICS[id].rarity === 'Rare' ? 2.5 : 1));
      let r = rng() * weights.reduce((a, b) => a + b, 0);
      for (let i = 0; i < RELIC_IDS.length; i++) { r -= weights[i]; if (r <= 0) return RELIC_IDS[i]; }
      return 'amber';
    }

    function addRelic(w, rng, pos, opts) {
      const o = opts || {};
      return addItem(w, 'relic', pos, { id: o.id || pickRelic(rng, w.layer, o.rare), hidden: !!o.hidden });
    }

    /** Breadth-first search over tiles; used for reachability and the Wayfinder trail. */
    function findPath(w, sx, sy, isGoal) {
      const startI = idx(clamp(Math.floor(sx / TS), 0, W - 1), clamp(Math.floor(sy / TS), 0, H - 1));
      const prev = new Int32Array(W * H).fill(-1);
      const queue = new Int32Array(W * H);
      let head = 0, tail = 0;
      queue[tail++] = startI; prev[startI] = startI;
      while (head < tail) {
        const cur = queue[head++];
        const x = cur % W, y = (cur / W) | 0;
        if (isGoal(x, y)) {
          const path = [];
          for (let p = cur; p !== startI; p = prev[p]) path.push(p);
          path.reverse();
          return path.map(p => ({ x: (p % W + 0.5) * TS, y: (((p / W) | 0) + 0.5) * TS }));
        }
        if (x > 0) visit(cur - 1, cur);
        if (x < W - 1) visit(cur + 1, cur);
        if (y > 0) visit(cur - W, cur);
        if (y < H - 1) visit(cur + W, cur);
      }
      return null;
      function visit(n, from) {
        if (prev[n] === -1 && !isSolidTile(w.tiles[n])) { prev[n] = from; queue[tail++] = n; }
      }
    }

    function reachable(w, item) {
      const gx = Math.floor(item.x / TS), gy = Math.floor(item.y / TS);
      return findPath(w, w.start.x, w.start.y, (x, y) => x === gx && y === gy) !== null;
    }

    function chooseCreatureTypes(layer, depth) {
      const types = ['moth'];
      if (depth >= 2) types.push('watcher', 'burrower');
      if (depth >= 3 || layer === 2) types.push('leech');
      if (layer === 2) types.push('watcher', 'burrower', 'leech');
      return types;
    }

    function populate(w, rng, opts) {
      const layer = w.layer;
      const tutorial = opts.tutorial;
      const unseenLore = list => rng.shuffle(list.slice()).sort((a, b) => (opts.lore[a] ? 1 : 0) - (opts.lore[b] ? 1 : 0));
      const notes = unseenLore(layer === 1 ? ['n1', 'n2', 'n5'] : ['n3', 'n4']);
      const marks = unseenLore(layer === 1 ? ['m1', 'm2'] : ['m3', 'm4']);
      const by = role => w.rooms.filter(r => r.role === role);
      const plain = () => w.rooms.filter(r => r.role === 'normal' || r.role === 'treasure');
      const start = w.rooms[0];

      // Landmarks: lifts, the way down, and the deepest door.
      by('lift').forEach(r => addItem(w, 'lift', { x: (r.centerX + 0.5) * TS, y: (r.centerY + 0.5) * TS }, { room: r.id, known: false }));
      const exit = by('exit')[0];
      addItem(w, layer === 1 ? 'stairs' : 'deepdoor', { x: (exit.centerX + 0.5) * TS, y: (exit.centerY + 0.5) * TS }, { room: exit.id, known: false });

      // Lamp Pieces not yet brought home. The second one is always locked in the vault.
      PIECES.filter(p => p.layer === layer && !(opts.pieces && opts.pieces[p.id])).forEach(p => {
        const open = w.rooms.filter(r => ['normal', 'treasure', 'spring', 'key', 'lever'].includes(r.role)).sort((a, b) => b.depth - a.depth);
        let room;
        if (p.id === 'rusty') room = by('vault')[0];
        else if (p.id === 'mossy') room = rng.pick(open.filter(r => r.depth >= 2 && r.depth <= 3));
        else room = by('treasure')[0];
        room = room || open[0] || exit;
        addItem(w, 'piece', spot(w, rng, room, { open: true }), { piece: p.id, room: room.id });
      });

      if (tutorial && layer === 1) {
        // A relic in plain sight, a few steps along the way to the first lift.
        const next = w.rooms[start.links[0].a === 0 ? start.links[0].b : start.links[0].a];
        const dx = Math.sign(next.cx - start.cx), dy = Math.sign(next.cy - start.cy);
        const reach = dx ? 5 : 4;
        addRelic(w, rng, { x: w.start.x + dx * reach * TS, y: w.start.y + dy * reach * TS }, { id: 'amber' });
      }

      // Special rooms.
      by('spring').forEach(r => {
        addItem(w, 'spring', spot(w, rng, r, { open: true }), { used: false });
        addItem(w, 'fuel', spot(w, rng, r));
      });
      by('secret').forEach(r => {
        addRelic(w, rng, spot(w, rng, r), { rare: true });
        addRelic(w, rng, spot(w, rng, r), { rare: true });
        addItem(w, 'mark', spot(w, rng, r), { lore: layer === 1 ? 'notalone' : marks.pop() });
      });
      by('vault').forEach(r => {
        for (let i = 0; i < 3; i++) addRelic(w, rng, spot(w, rng, r), { rare: true });
        addItem(w, 'shard', spot(w, rng, r, { gap: 1 }), { value: 18 });
      });
      by('key').forEach(r => addItem(w, 'key', spot(w, rng, r, { open: true })));
      by('lever').forEach(r => {
        const link = w.links.find(l => l.type === 'gate');
        addItem(w, 'lever', spot(w, rng, r, { open: true }), { link: w.links.indexOf(link), pulled: false });
      });
      by('treasure').forEach(r => {
        addRelic(w, rng, spot(w, rng, r), { rare: true });
        addRelic(w, rng, spot(w, rng, r));
        for (let i = 0; i < 3; i++) addItem(w, 'shard', spot(w, rng, r, { gap: 1 }), { value: rng.int(6, 12) });
      });

      // Ordinary loot spread through the cave, never beside the entrance.
      const rooms = rng.shuffle(plain().concat(by('key'), by('lever'), by('exit')));
      const relicCount = layer === 1 ? 6 : 8;
      for (let i = 0; i < relicCount; i++) {
        const r = rooms[i % rooms.length];
        addRelic(w, rng, spot(w, rng, r), { hidden: i % 4 === 3 });
      }
      w.rooms.forEach(r => {
        if (r.role === 'start' || r.role === 'secret') return;
        const n = rng.int(0, 2);
        for (let i = 0; i < n; i++) addItem(w, 'shard', spot(w, rng, r, { gap: 1 }), { value: rng.int(CONFIG.treasure.shardMin, CONFIG.treasure.shardMax) });
      });
      rng.shuffle(rooms.slice()).slice(0, layer === 1 ? 3 : 4).forEach(r => addItem(w, 'fuel', spot(w, rng, r)));
      if (layer === 2) addItem(w, 'fuel', spot(w, rng, start, { fromStart: 3 }));
      w.pools.forEach(p => addRelic(w, rng, p, { rare: true }));

      // Story: the first note of layer one lies close to home so the mystery starts early.
      if (layer === 1) {
        const near = plain().sort((a, b) => a.depth - b.depth)[0] || by('lift')[0];
        addItem(w, 'note', spot(w, rng, near), { lore: 'expedition' });
        if (!by('secret').length) addItem(w, 'mark', spot(w, rng, exit), { lore: 'notalone' });
      }
      rooms.slice(0, 2).forEach((r, i) => { if (notes[i]) addItem(w, 'note', spot(w, rng, r), { lore: notes[i] }); });
      const markRoom = rooms[rooms.length - 1];
      if (marks.length) addItem(w, 'mark', spot(w, rng, markRoom), { lore: marks[0] });

      // Light landmarks and environmental hazards.
      w.rooms.forEach(r => {
        if (r.role === 'secret') return;
        if (r.role === 'start' || r.role === 'lift' || r.role === 'spring' || rng.chance(0.35)) {
          addItem(w, 'torch', spot(w, rng, r, { fromStart: 1.5 }), { phase: rng.range(0, 6) });
        }
        const safe = r.role === 'start' || r.role === 'lift' || r.role === 'spring';
        if (!safe && r.depth >= 2 && rng.chance(layer === 1 ? 0.34 : 0.45)) {
          addItem(w, layer === 1 ? 'vent' : 'geyser', spot(w, rng, r, { open: true }), { timer: rng.range(0, 4), state: 0 });
        }
        for (let i = rng.int(1, 3); i > 0; i--) w.decor.push(Object.assign({ kind: layer === 1 ? 'mushroom' : 'lampstone', r: rng.range(0.7, 1.2) }, spot(w, rng, r, { fromStart: 1, gap: 1 })));
      });

      // Creatures: none in safe rooms, more variety the further from home.
      w.rooms.forEach(r => {
        if (r.role === 'start' || r.role === 'lift' || r.role === 'spring' || r.role === 'secret') return;
        let n;
        if (r.role === 'vault') n = 1;
        else {
          const base = layer === 1 ? (r.depth <= 1 ? 0.6 : r.depth <= 3 ? 1.1 : 1.5) : (r.depth <= 1 ? 1 : r.depth <= 3 ? 1.6 : 2.1);
          n = Math.floor(base) + (rng.chance(base % 1) ? 1 : 0);
          if (r.role === 'treasure') n += 1;
          if (opts.firstRuns && layer === 1) n = Math.min(n, r.depth <= 2 ? 1 : 2);
        }
        const types = r.role === 'vault' ? ['watcher'] : chooseCreatureTypes(layer, r.depth);
        for (let i = 0; i < n; i++) {
          const type = tutorial && layer === 1 && r.depth <= 2 ? 'moth' : rng.pick(types);
          const p = spot(w, rng, r, { fromStart: CONFIG.spawnSafeTiles, gap: 2 });
          if (dist(p.x, p.y, w.start.x, w.start.y) >= CONFIG.spawnSafeTiles * TS) w.spawns.push({ type, x: p.x, y: p.y, elite: false });
        }
      });
    }

    function build(layer, layoutSeed, contentSeed, opts) {
      const rng = makeRng(layoutSeed);
      const conf = CONFIG.layers[layer];
      const w = { layer, W, H, layoutSeed, contentSeed, tiles: new Uint8Array(W * H), rooms: [], links: [], cellRoom: new Map(), items: [], decor: [], spawns: [], pools: [], start: { x: 0, y: 0 } };
      const start = growTree(w, rng, conf.rooms);
      w.start = { x: (start.centerX + 0.5) * TS, y: (start.centerY + 0.5) * TS };
      const tree = w.rooms.slice(1);
      const free = () => tree.filter(r => r.role === 'normal');

      // The way down sits in the farthest room; the lift at a learnable distance.
      const far = free().sort((a, b) => b.depth - a.depth || a.id - b.id)[0];
      far.role = 'exit';
      const wanted = opts.tutorial && layer === 1 ? 1 : opts.firstRuns ? 2 : rng.int(2, 4);
      const liftChoices = free().sort((a, b) => Math.abs(a.depth - wanted) - Math.abs(b.depth - wanted) || a.id - b.id);
      if (opts.tutorial && layer === 1) {
        const first = start.links[0].a === 0 ? start.links[0].b : start.links[0].a;
        if (w.rooms[first].role === 'normal') w.rooms[first].role = 'lift'; else liftChoices[0].role = 'lift';
      } else liftChoices[0].role = 'lift';
      if (layer === 2 || rng.chance(0.5)) {
        const second = free().filter(r => r.depth >= 4).sort((a, b) => b.depth - a.depth)[0];
        if (second) second.role = 'lift';
      }

      const assign = (role, filter) => { const r = rng.shuffle(free().filter(filter))[0]; if (r) r.role = role; return r; };
      assign('spring', r => r.depth >= 2 && r.depth <= 4);
      assign('treasure', r => r.depth >= 3) || assign('treasure', r => r.depth >= 2);

      addLeaf(w, rng, 'secret', 'secret', r => r.id !== 0 && r.role !== 'secret' && r.role !== 'vault');
      const keyRoom = assign('key', r => r.depth >= 2);
      if (keyRoom && !addLeaf(w, rng, 'vault', 'locked', r => r.id !== 0 && r.id !== keyRoom.id && r.role !== 'secret')) keyRoom.role = 'normal';

      // A shortcut: two neighbouring rooms that are far apart by foot, barred until a lever is pulled.
      const pairs = [];
      for (const a of w.rooms) {
        for (const b of w.rooms) {
          if (a.id >= b.id || a.role === 'secret' || b.role === 'secret' || a.role === 'vault' || b.role === 'vault') continue;
          if (Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy) !== 1 || walkDistance(w, a, b) < 3) continue;
          const pair = a.depth >= b.depth ? [a, b] : [b, a];
          if (pair[0].role === 'normal') pairs.push(pair); // the far room holds the lever
        }
      }
      if (pairs.length) {
        const [deep, shallow] = rng.pick(pairs);
        deep.role = 'lever';
        connect(w, shallow, deep, 'gate');
      }

      w.rooms.forEach(r => carveRoom(w, rng, r, layer));
      w.links.forEach(l => carveLink(w, l));

      // Terrain hazards.
      w.rooms.forEach(r => {
        if (r.role === 'start' || r.role === 'secret' || r.role === 'vault') return;
        const safe = r.role === 'lift' || r.role === 'spring';
        if (layer === 1) {
          if (!safe && r.depth >= 2 && rng.chance(0.55)) blob(w, rng, r, T.THORN, rng.int(2, 4), rng.int(2, 3), 1);
          if (rng.chance(0.25)) blob(w, rng, r, T.SHALLOW, rng.int(3, 5), rng.int(3, 4), -1);
        } else {
          for (let i = rng.int(1, 3); i > 0; i--) blob(w, rng, r, T.SHALLOW, rng.int(4, 8), rng.int(3, 5), -1);
          if (!safe && r.role !== 'exit' && r.depth >= 1 && rng.chance(0.42)) {
            const p = deepPool(w, rng, r);
            if (p) w.pools.push(p);
          }
        }
      });

      w.links.forEach(l => {
        if (l.type === 'open') return;
        const tile = l.type === 'secret' ? T.SECRET : T.DOOR;
        l.tiles.forEach(i => { w.tiles[i] = tile; });
      });

      populate(w, makeRng(contentSeed), opts);

      // Safety net: every lift and the way down must be reachable without opening anything.
      w.valid = w.items.filter(it => it.type === 'lift' || it.type === 'stairs' || it.type === 'deepdoor' || it.type === 'key' || it.type === 'lever' || (it.type === 'piece' && w.rooms[it.room].role !== 'vault')).every(it => reachable(w, it));
      return w;
    }

    return {
      W, H, TS,
      isSolidTile, getTile, setTile, findPath, build,
      tileAt(w, px, py) { return getTile(w, Math.floor(px / TS), Math.floor(py / TS)); },
      solidAt(w, px, py) { return isSolidTile(getTile(w, Math.floor(px / TS), Math.floor(py / TS))); },
      roomAt(w, px, py) { return w.cellRoom.get(Math.floor(py / TS / CH) * GC + Math.floor(px / TS / CW)) || null; },
      /** Nearest standable tile centre to a point (used for echoes, drops and burrowers). */
      nearestFloor(w, px, py) {
        const tx = Math.floor(px / TS), ty = Math.floor(py / TS);
        for (let r = 0; r < 12; r++) {
          for (let y = ty - r; y <= ty + r; y++) {
            for (let x = tx - r; x <= tx + r; x++) {
              if (Math.max(Math.abs(x - tx), Math.abs(y - ty)) === r && walkableForPlacement(w, x, y)) return { x: (x + 0.5) * TS, y: (y + 0.5) * TS };
            }
          }
        }
        return { x: w.start.x, y: w.start.y };
      },
      generate(layer, layoutSeed, contentSeed, opts) {
        let w = null;
        for (let attempt = 0; attempt < 25; attempt++) {
          w = build(layer, (layoutSeed + attempt * 7919) >>> 0, contentSeed, opts);
          const roles = w.rooms.map(r => r.role);
          if (w.valid && roles.includes('lift') && roles.includes('exit')) return w;
        }
        console.warn('Lantern Deep: world validation failed for seed', layoutSeed);
        return w;
      }
    };
  })();

  // Shared game state. `run` only exists while the player is underground.
  const G = { state: 'title', time: 0, run: null, shake: 0, slowmo: 0, fps: 60, debug: false, god: false };
  const settings = () => Save.data.settings;

  // === 12. COLLISION AND SPATIAL GRID =======================================
  const Collide = {
    blocked(w, x, y, r) {
      const TS = World.TS;
      const x0 = Math.floor((x - r) / TS), x1 = Math.floor((x + r) / TS);
      const y0 = Math.floor((y - r) / TS), y1 = Math.floor((y + r) / TS);
      for (let ty = y0; ty <= y1; ty++) {
        for (let tx = x0; tx <= x1; tx++) {
          if (!World.isSolidTile(World.getTile(w, tx, ty))) continue;
          const dx = x - clamp(x, tx * TS, (tx + 1) * TS), dy = y - clamp(y, ty * TS, (ty + 1) * TS);
          if (dx * dx + dy * dy < r * r) return true;
        }
      }
      return false;
    },
    /** Axis-separated circle movement with a gentle nudge around corners. */
    move(w, e, dx, dy, r) {
      if (dx) {
        if (!this.blocked(w, e.x + dx, e.y, r)) e.x += dx;
        else {
          e.vx = 0;
          if (Math.abs(dy) < 0.2) {
            for (const n of [-7, 7]) if (!this.blocked(w, e.x + dx, e.y + n, r)) { e.y += Math.sign(n) * Math.min(Math.abs(dx), 2); break; }
          }
        }
      }
      if (dy) {
        if (!this.blocked(w, e.x, e.y + dy, r)) e.y += dy;
        else {
          e.vy = 0;
          if (Math.abs(dx) < 0.2) {
            for (const n of [-7, 7]) if (!this.blocked(w, e.x + n, e.y + dy, r)) { e.x += Math.sign(n) * Math.min(Math.abs(dy), 2); break; }
          }
        }
      }
    }
  };

  /** Uniform hash grid for creature proximity queries. Buckets are reused. */
  const Grid = (function () {
    const SIZE = 96, buckets = new Map(), used = [], result = [];
    const key = (cx, cy) => cy * 1024 + cx;
    return {
      rebuild(list) {
        for (let i = 0; i < used.length; i++) used[i].length = 0;
        used.length = 0;
        for (let i = 0; i < list.length; i++) {
          const e = list[i], k = key(Math.floor(e.x / SIZE), Math.floor(e.y / SIZE));
          let b = buckets.get(k);
          if (!b) { b = []; buckets.set(k, b); }
          if (!b.length) used.push(b);
          b.push(e);
        }
      },
      /** Entities within `r` of a point. The returned array is reused by the next call. */
      query(x, y, r) {
        result.length = 0;
        for (let cy = Math.floor((y - r) / SIZE); cy <= Math.floor((y + r) / SIZE); cy++) {
          for (let cx = Math.floor((x - r) / SIZE); cx <= Math.floor((x + r) / SIZE); cx++) {
            const b = buckets.get(key(cx, cy));
            if (!b) continue;
            for (let i = 0; i < b.length; i++) {
              const e = b[i];
              if ((e.x - x) * (e.x - x) + (e.y - y) * (e.y - y) <= r * r) result.push(e);
            }
          }
        }
        return result;
      }
    };
  })();

  // === 13. PARTICLE EFFECTS =================================================
  // Fixed-size pools: nothing is allocated while the game is running.
  const FX = (function () {
    function pool(size, factory) {
      const items = Array.from({ length: size }, factory);
      let cursor = 0;
      return {
        items, limit: size,
        spawn() {
          for (let i = 0; i < this.limit; i++) {
            cursor = (cursor + 1) % this.limit;
            if (!items[cursor].on) break;
          }
          const it = items[cursor]; it.on = true; return it;
        },
        clear() { items.forEach(it => { it.on = false; }); }
      };
    }
    const particles = pool(CONFIG.fx.particlesDesktop, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, t: 0, life: 1, size: 2, color: '#fff', gravity: 0 }));
    const texts = pool(CONFIG.fx.texts, () => ({ on: false, x: 0, y: 0, t: 0, life: 1.4, text: '', color: '#fff' }));
    const rings = pool(CONFIG.fx.rings, () => ({ on: false, x: 0, y: 0, t: 0, life: 0.6, radius: 80, color: '#fff' }));
    const warnings = pool(CONFIG.fx.warnings, () => ({ on: false, x: 0, y: 0, t: 0, life: 1, radius: 30 }));
    const ghosts = pool(6, () => ({ on: false, x: 0, y: 0, t: 0, life: 1.8 }));
    const all = [particles, texts, rings, warnings, ghosts];

    return {
      particles, texts, rings, warnings, ghosts,
      ghost(x, y) { const g = ghosts.spawn(); g.x = x; g.y = y; g.t = 0; g.life = 1.8; },
      clear() { all.forEach(p => p.clear()); G.shake = 0; G.slowmo = 0; },
      setBudget(mobile) { particles.clear(); particles.limit = mobile ? CONFIG.fx.particlesMobile : CONFIG.fx.particlesDesktop; },
      burst(x, y, color, count, speed, life, gravity) {
        if (settings().reducedMotion) count = Math.ceil(count / 4);
        else if (Input.isTouch) count = Math.ceil(count * 0.6);
        for (let i = 0; i < count; i++) {
          const p = particles.spawn(), a = Math.random() * 6.283, s = speed * (0.35 + Math.random() * 0.75);
          p.x = x; p.y = y; p.vx = Math.cos(a) * s; p.vy = Math.sin(a) * s;
          p.t = 0; p.life = (life || 0.6) * (0.6 + Math.random() * 0.6);
          p.size = 1.5 + Math.random() * 2; p.color = color; p.gravity = gravity || 0;
        }
      },
      text(x, y, text, color) {
        // Stack messages that appear in the same place so they stay readable.
        let lift = 0;
        for (const t of texts.items) if (t.on && t.t < 0.5 && Math.abs(t.x - x) < 50 && Math.abs(t.y - y) < 40) lift += 14;
        const f = texts.spawn();
        f.x = x; f.y = y - lift; f.t = 0; f.life = 1.5; f.text = text; f.color = color || '#fff';
      },
      ring(x, y, radius, color, life) {
        const r = rings.spawn();
        r.x = x; r.y = y; r.t = 0; r.radius = radius; r.color = color; r.life = life || 0.6;
      },
      warn(x, y, radius, life) {
        const w = warnings.spawn();
        w.x = x; w.y = y; w.t = 0; w.radius = radius; w.life = life;
      },
      shake(amount) {
        if (settings().reducedMotion) return;
        G.shake = Math.min(CONFIG.fx.shakeMax, G.shake + amount * (Input.isTouch ? 0.6 : 1));
      },
      slow(duration) { if (!settings().reducedMotion) G.slowmo = duration; },
      update(dt) {
        for (const pl of all) {
          const items = pl.items;
          for (let i = 0; i < items.length; i++) {
            const p = items[i];
            if (!p.on) continue;
            p.t += dt;
            if (p.t >= p.life) { p.on = false; continue; }
            if (pl === particles) {
              p.x += p.vx * dt; p.y += p.vy * dt;
              p.vy += p.gravity * dt; p.vx *= 1 - 2.4 * dt; p.vy *= 1 - 2.4 * dt;
            } else if (pl === texts) p.y -= 22 * dt;
            else if (pl === ghosts) p.y -= 34 * dt;
          }
        }
        G.shake = Math.max(0, G.shake - 22 * dt);
      }
    };
  })();

  // === 8. RELICS AND INVENTORY ==============================================
  const Inventory = {
    capacity: () => CONFIG.inventory.base + Save.data.upgrades.satchel,
    carried(run) { return run.inv.reduce((sum, e) => sum + e.value, run.cache); },
    count(run, id) { return run.inv.reduce((n, e) => n + (e.id === id ? 1 : 0), 0); },
    has(run, id) { return run.inv.some(e => e.id === id); },
    valueOf(run, id) { return Math.round(RELICS[id].value * CONFIG.layers[run.layer].valueMult); },
    cheapest(run) {
      let best = 0;
      run.inv.forEach((e, i) => { if (e.value < run.inv[best].value) best = i; });
      return best;
    },
    removeOne(run, id) {
      // Spend the least valuable copy first (starter relics are worth nothing).
      let found = -1;
      run.inv.forEach((e, i) => { if (e.id === id && (found < 0 || e.value < run.inv[found].value)) found = i; });
      return found >= 0 ? run.inv.splice(found, 1)[0] : null;
    },
    combosReady(run) {
      if (Save.data.stats.runs < 2) return [];
      return COMBOS.filter(c => c.needs.every(id => this.has(run, id)));
    },
    pickUp(run, item) {
      const p = run.player;
      if (run.inv.length >= this.capacity()) {
        // Swap with the least valuable relic; the old one stays on the ground.
        const out = run.inv.splice(this.cheapest(run), 1)[0];
        const at = World.nearestFloor(run.world, p.x + 26, p.y);
        run.world.items.push({ type: 'relic', id: out.id, x: at.x, y: at.y, gone: false, hidden: false, revealed: true, value: out.value });
        UI.toast('Left behind: ' + RELICS[out.id].name);
      }
      const value = item.value === undefined ? this.valueOf(run, item.id) : item.value;
      run.inv.push({ id: item.id, value });
      item.gone = true;
      const def = RELICS[item.id];
      const isNew = !Save.data.relics[item.id];
      Save.data.relics[item.id] = (Save.data.relics[item.id] || 0) + 1;
      run.found.push(item.id);
      FX.burst(item.x, item.y, def.color, 22, 90, 0.8);
      FX.ring(item.x, item.y, 60, def.color, 0.55);
      FX.text(item.x, item.y - 14, def.name + '  +' + value, '#f3d98b');
      Sound.play('pickup');
      if (Math.random() < 0.35) FX.text(p.x, p.y - 30, quip('pickup'), '#ffffff');
      UI.bumpCarried();
      if (isNew) {
        run.discoveries.push('Relic: ' + def.name);
        UI.toast('New relic: ' + def.name + '. ' + def.effect, 'good');
        if (def.rarity === 'Rare') FX.slow(0.55);
        Save.persist();
      }
      UI.refreshInventory();
    },
    use(run, slot) {
      const entry = run.inv[slot];
      if (!entry) return;
      const def = RELICS[entry.id], p = run.player;
      if (!def.usable) { UI.toast(def.name + ' - ' + def.effect); return; }
      if (entry.id === 'amber') {
        if (run.fuel >= run.maxFuel - 1) { UI.toast('The lantern is already full.'); return; }
        Lantern.addFuel(run, 25);
        FX.text(p.x, p.y - 20, '+25 fuel', '#ffb547');
      } else if (entry.id === 'bell') {
        run.lure = { x: p.x, y: p.y, t: 9, kind: 'bell', light: 46 };
        FX.ring(p.x, p.y, 200, '#d9a066', 1.1);
        FX.text(p.x, p.y - 20, 'The bell rings on its own', '#d9a066');
        Sound.play('bell');
      } else if (entry.id === 'jar') {
        run.jar = { x: p.x + 30, y: p.y, t: 26 };
        FX.text(p.x, p.y - 20, 'A friendly light', '#c8f28a');
      }
      run.inv.splice(slot, 1);
      FX.burst(p.x, p.y, def.color, 18, 80, 0.7);
      Sound.play('activate');
      UI.refreshInventory();
    },
    combine(run, comboId) {
      const combo = this.combosReady(run).find(c => !comboId || c.id === comboId);
      if (!combo) return;
      const p = run.player;
      if (combo.id === 'wayfinder' && !Run.startTrail(run)) { UI.toast('The needle spins. No route found.'); return; }
      combo.consumes.forEach(id => this.removeOne(run, id));
      if (combo.id === 'lure') {
        let at = { x: p.x + p.faceX * 90, y: p.y + p.faceY * 90 };
        if (World.solidAt(run.world, at.x, at.y)) at = { x: p.x, y: p.y };
        run.lure = { x: at.x, y: at.y, t: 15, kind: 'lure', light: 150 };
        FX.ring(at.x, at.y, 240, '#ffe08a', 1.2);
        Sound.play('bell');
      } else if (combo.id === 'knot') run.knot = true;
      else if (combo.id === 'honey') {
        Lantern.addFuel(run, 40); run.honey = 22;
        run.creatures.forEach(c => { if (c.state === 'attached') Creatures.detach(run, c); });
      }
      FX.text(p.x, p.y - 28, combo.name + '!', '#c8f28a');
      FX.burst(p.x, p.y, '#c8f28a', 30, 110, 0.9);
      Sound.play('activate');
      FX.slow(0.35);
      UI.toast(combo.name + ': ' + combo.desc, 'good');
      UI.refreshInventory();
    }
  };

  // === 9. LANTERN ===========================================================
  const Lantern = {
    maxFuel: () => CONFIG.lantern.maxFuel + Save.data.upgrades.reservoir * 20,
    mode: run => CONFIG.lantern.modes[run.mode],
    isDark: run => run.fuel <= 0,
    targetRadius(run) {
      if (run.fuel <= 0) return CONFIG.lantern.darkRadius;
      let r = this.mode(run).radius * (1 + Save.data.upgrades.lens * 0.09);
      if (run.attached) r *= Math.max(0.5, 1 - 0.28 * run.attached);
      if (run.fuel / run.maxFuel < 0.1) r *= 0.84;
      return r;
    },
    setMode(run, m) {
      run.mode = m;
      const p = run.player;
      FX.text(p.x, p.y - 24, CONFIG.lantern.modes[m].label, '#ffd48a');
      FX.ring(p.x, p.y, 40 + m * 45, '#ffb547', 0.4);
      Sound.play('toggle');
      Run.tutorialEvent(run, 'mode');
    },
    cycle(run) { this.setMode(run, (run.mode + 1) % 3); },
    addFuel(run, amount) {
      run.fuel = clamp(run.fuel + amount, 0, run.maxFuel);
      const pct = run.fuel / run.maxFuel * 100;
      run.warned = CONFIG.lantern.warnings.filter(w => pct <= w).length;
      if (run.fuel > 0) run.darkTime = 0;
    },
    drain(run, amount) {
      if (G.god || run.fuel <= 0) return;
      run.fuel = Math.max(0, run.fuel - amount);
      const pct = run.fuel / run.maxFuel * 100;
      const limits = CONFIG.lantern.warnings;
      if (run.warned < limits.length && pct <= limits[run.warned] && run.fuel > 0) {
        const level = limits[run.warned++];
        Sound.play('warn');
        UI.toast('⚠ Fuel below ' + level + '%. ' + (level === 25 ? 'Think about the way home.' : 'Find a flask or a lift now.'), 'bad');
      }
      if (run.fuel <= 0) this.goDark(run);
    },
    goDark(run) {
      Sound.play('loss');
      UI.banner('The flame dies');
      UI.hint('You can still escape. Look for glowing flasks or a mine lift.', 7);
      FX.shake(4);
      if (run.darkRescues >= CONFIG.lantern.maxDarkRescues) return;
      run.darkRescues++;
      const p = run.player;
      for (let i = 0; i < CONFIG.lantern.emergencyDrops; i++) {
        // A few steps away on reachable floor: a chance, not a gift.
        for (let tries = 0; tries < 40; tries++) {
          const a = Math.random() * 6.283, d = 100 + Math.random() * 150;
          const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
          const t = World.tileAt(run.world, x, y);
          if (t !== T.FLOOR && t !== T.SHALLOW) continue;
          const path = World.findPath(run.world, p.x, p.y, (tx, ty) => tx === Math.floor(x / World.TS) && ty === Math.floor(y / World.TS));
          if (!path || path.length > 14) continue;
          run.world.items.push({ type: 'fuel', x, y, gone: false, hidden: false, revealed: true, amount: 18, emergency: true });
          break;
        }
      }
    },
    flare(run) {
      const L = CONFIG.lantern, p = run.player;
      if (run.flareCooldown > 0) return;
      if (run.fuel <= 0) { FX.text(p.x, p.y - 22, 'No flame to flare', '#ff9c78'); return; }
      run.flareCooldown = L.flareCooldown;
      this.drain(run, L.flareCost);
      FX.ring(p.x, p.y, L.flareRadius, '#ffd27a', 0.55);
      FX.burst(p.x, p.y, '#ffd27a', 26, 190, 0.5);
      FX.shake(2.5);
      Sound.play('flare');
      run.flareReveal = 0.3;
      const near = Grid.query(p.x, p.y, L.flareRadius);
      // Copy first: defeating a creature edits the list the grid was built from.
      near.slice().forEach(c => Creatures.flare(run, c));
      Run.tutorialEvent(run, 'flare');
    },
    update(run, dt) {
      const L = CONFIG.lantern;
      run.flareCooldown = Math.max(0, run.flareCooldown - dt);
      run.flareReveal = Math.max(0, run.flareReveal - dt);
      if (run.fuel > 0) {
        let rate = this.mode(run).drain;
        if (run.mode === 2) rate *= 1 - Save.data.upgrades.wick * 0.14;
        // The very first lesson should never end in darkness.
        if (run.tutorial && run.step < 3) rate *= 0.6;
        this.drain(run, rate * dt);
      } else {
        run.darkTime += dt;
        if (run.darkTime > L.darkGrace) {
          if (!run.dreadWarned) { run.dreadWarned = true; UI.toast('⚠ The dark is wearing you down. Get out.', 'bad'); }
          Run.drainHealth(run, L.dreadDps * dt, 'The dark took you after your flame ran out.', 'dark');
        }
      }
      run.radius = lerp(run.radius, this.targetRadius(run), 1 - Math.exp(-7 * dt));
    }
  };

  // === 10. PLAYER ===========================================================
  const Player = {
    create(x, y) {
      return { x, y, vx: 0, vy: 0, r: CONFIG.player.radius, hp: CONFIG.player.maxHp, maxHp: CONFIG.player.maxHp, invuln: 0, faceX: 0, faceY: 1, step: 0, moving: false, tile: T.FLOOR, splash: 0 };
    },
    update(run, dt) {
      const P = CONFIG.player, G_ = CONFIG.terrain, p = run.player;
      const axis = Input.axis();
      p.tile = World.tileAt(run.world, p.x, p.y);
      let slow = 1;
      if (p.tile === T.SHALLOW) slow = G_.shallowSlow;
      else if (p.tile === T.DEEP || p.tile === T.HIDDEN) slow = G_.deepSlow;
      else if (p.tile === T.THORN) slow = G_.thornSlow;
      const max = P.speed * (1 + Save.data.upgrades.boots * 0.05) * slow * (run.attached ? 0.85 : 1);
      const tx = axis.x * max, ty = axis.y * max;
      // Accelerate toward the target velocity: responsive, with a little weight.
      const rate = (axis.x || axis.y ? P.accel : P.friction) * dt;
      const dvx = tx - p.vx, dvy = ty - p.vy, dv = Math.hypot(dvx, dvy);
      if (dv <= rate) { p.vx = tx; p.vy = ty; } else { p.vx += dvx / dv * rate; p.vy += dvy / dv * rate; }
      const bx = p.x, by = p.y;
      Collide.move(run.world, p, p.vx * dt, p.vy * dt, p.r);
      const moved = dist(bx, by, p.x, p.y);
      p.moving = moved > 20 * dt;
      p.step += moved;
      run.walked += moved;
      if (axis.x || axis.y) {
        const len = Math.hypot(axis.x, axis.y);
        const nx = axis.x / len, ny = axis.y / len;
        // A sharp reversal helps shake off anything clinging to the lantern.
        if (run.attached && nx * p.faceX + ny * p.faceY < -0.2) Creatures.shake(run, 0.9);
        p.faceX = nx; p.faceY = ny;
      }
      p.invuln = Math.max(0, p.invuln - dt);

      if (p.moving && (p.tile === T.SHALLOW || p.tile === T.DEEP || p.tile === T.HIDDEN)) {
        p.splash -= dt;
        if (p.splash <= 0) { p.splash = 0.28; FX.burst(p.x, p.y + 6, '#8fd0f0', 5, 40, 0.4); Sound.play('splash'); }
        if (p.tile !== T.SHALLOW) Lantern.drain(run, G_.deepFuelDrain * dt);
      }
      if (p.tile === T.THORN && p.moving && p.invuln <= 0) Run.damage(run, G_.thornDamage, 'Thorn roots tore at you until you fell.', 'thorn');
    }
  };

  // === 11. CREATURES AND AI =================================================
  const Creatures = {
    create(type, x, y, elite) {
      const def = CONFIG.creatures[type];
      return { type, x, y, vx: 0, vy: 0, homeX: x, homeY: y, r: def.radius * (elite ? 1.3 : 1), elite: !!elite,
        hp: def.hp + (elite ? CONFIG.creatures.eliteHpBonus : 0), state: type === 'burrower' ? 'under' : 'idle',
        timer: 0, cool: 0, stun: 0, wake: 0, flee: 0, shake: 0, detour: 0, side: 1, phase: Math.random() * 6.28,
        chasing: false, targetX: x, targetY: y };
    },
    speed(run, c) { return CONFIG.creatures[c.type].speed * (c.elite ? CONFIG.creatures.eliteSpeed : 1) * (run.layer === 2 ? 1.07 : 1); },
    /** Steer toward a point, sliding around obstacles with a short detour. */
    seek(run, c, tx, ty, speed, dt) {
      let dx = tx - c.x, dy = ty - c.y;
      const len = Math.hypot(dx, dy);
      if (len < 2) return;
      dx /= len; dy /= len;
      if (c.detour > 0) {
        c.detour -= dt;
        const rx = -dy * c.side, ry = dx * c.side;
        dx = rx * 0.9 + dx * 0.25; dy = ry * 0.9 + dy * 0.25;
      }
      const step = Math.min(speed * dt, len), bx = c.x, by = c.y;
      Collide.move(run.world, c, dx * step, dy * step, c.r * 0.75);
      if (c.detour <= 0 && dist(bx, by, c.x, c.y) < step * 0.35) { c.detour = 0.45; c.side = Math.random() < 0.5 ? -1 : 1; }
    },
    wander(run, c, radius, speed, dt) {
      c.phase += dt * 0.7;
      this.seek(run, c, c.homeX + Math.cos(c.phase) * radius, c.homeY + Math.sin(c.phase * 1.3) * radius, speed, dt);
    },
    contact: (c, p) => dist(c.x, c.y, p.x, p.y) < c.r + p.r + 1,

    moth(run, c, d, dt) {
      const def = CONFIG.creatures.moth, p = run.player;
      if (c.flee > 0) {
        c.flee -= dt;
        this.seek(run, c, c.x * 2 - p.x, c.y * 2 - p.y, this.speed(run, c), dt);
        return false;
      }
      let target = null;
      if (run.lure && dist(c.x, c.y, run.lure.x, run.lure.y) < 420) target = run.lure;
      else if (run.honey <= 0) {
        if (run.jar && dist(c.x, c.y, run.jar.x, run.jar.y) < 270) target = run.jar;
        else if (run.mode === 2 && run.fuel > 0 && d < run.radius + 40) target = p;
      }
      if (!target) { this.wander(run, c, 30, 26, dt); return false; }
      const wob = Math.sin(G.time * 9 + c.phase) * 22;
      this.seek(run, c, target.x + wob, target.y + wob * 0.6, this.speed(run, c), dt);
      if (target === p && c.cool <= 0 && this.contact(c, p)) {
        Lantern.drain(run, def.fuelDrain);
        FX.text(p.x, p.y - 20, '-' + def.fuelDrain + ' fuel', '#ff9c78');
        FX.burst(c.x, c.y, '#d9d2b0', 10, 60, 0.5);
        Sound.play('moth');
        FX.text(c.x, c.y - 14, 'nom!', '#e8e0b8');
        c.cool = def.cooldown; c.flee = 1.1;
      }
      return target === p;
    },

    watcher(run, c, d, dt) {
      const def = CONFIG.creatures.watcher, p = run.player;
      const lure = run.lure && dist(c.x, c.y, run.lure.x, run.lure.y) < (run.lure.kind === 'lure' ? 420 : 260) ? run.lure : null;
      const dark = run.fuel <= 0;
      const exposed = !!lure || (!dark && run.mode === 2 && d < run.radius * 0.95) || (!dark && run.mode === 1 && d < def.closeRange) || (dark && d < 220) || (c.elite && run.mode === 1 && d < run.radius * 0.9);
      const before = c.wake;
      c.wake = clamp(c.wake + (exposed ? dt / def.windup : -dt * 3), 0, 1);
      if (before < 1 && c.wake >= 1) { Sound.play('wake'); Sound.play('giggle'); FX.text(c.x, c.y - 24, '...boo.', '#ff9c78'); Story.recognise(); }
      if (c.wake < 1 || !exposed) { c.state = 'idle'; return false; }
      c.state = 'walk';
      const target = lure || p;
      this.seek(run, c, target.x, target.y, this.speed(run, c) * (dark ? 0.85 : 1), dt);
      if (c.cool <= 0 && this.contact(c, p)) {
        Run.damage(run, def.damage * (c.elite ? 1.25 : 1), 'A Watcher reached you while your light held it awake.', 'watcher', c.x, c.y);
        c.cool = 1.4; c.wake = 0;
      }
      return target === p;
    },

    burrower(run, c, d, dt) {
      const def = CONFIG.creatures.burrower, p = run.player;
      if (c.state === 'warn') {
        c.timer -= dt;
        if (c.timer <= 0) {
          c.x = c.targetX; c.y = c.targetY; c.state = 'up'; c.timer = def.up;
          Sound.play('emerge'); FX.shake(3);
          FX.burst(c.x, c.y, '#9a6a45', 24, 140, 0.7, 120);
          if (dist(c.x, c.y, p.x, p.y) < def.strike + p.r) FX.text(c.x, c.y - 30, 'CHOMP!', '#ffd23a');
          if (dist(c.x, c.y, p.x, p.y) < def.strike + p.r) Run.damage(run, def.damage * (c.elite ? 1.25 : 1), 'A Burrower surfaced right beneath you.', 'burrower', c.x, c.y);
          else if (!run.lure) Run.evaded(run, c);
        }
        return true;
      }
      if (c.state === 'up') {
        c.timer -= dt;
        if (c.timer <= 0) { c.state = 'under'; c.cool = def.cooldown; }
        return true;
      }
      const lure = run.lure && dist(c.x, c.y, run.lure.x, run.lure.y) < 420 ? run.lure : null;
      const sense = def.sense * (p.moving ? 1 : 0.45) * (run.fuel <= 0 ? 1.3 : CONFIG.lantern.modes[run.mode].attract * 0.35 + 0.65);
      const target = lure || (d < sense || (c.chasing && d < sense * 1.2) ? p : null);
      if (!target) {
        // Drift home beneath the stone.
        const len = dist(c.x, c.y, c.homeX, c.homeY);
        if (len > 4) { c.x += (c.homeX - c.x) / len * 30 * dt; c.y += (c.homeY - c.y) / len * 30 * dt; }
        return false;
      }
      const len = dist(c.x, c.y, target.x, target.y);
      if (len > 4) {
        const s = Math.min(len, this.speed(run, c) * (run.fuel <= 0 ? 1.2 : 1) * dt);
        c.x += (target.x - c.x) / len * s; c.y += (target.y - c.y) / len * s;
      }
      if (c.cool <= 0 && len < (lure ? 56 : def.trigger)) {
        // Aim ahead of the player, then give clear warning: keep walking straight and it hits.
        const at = World.nearestFloor(run.world, target.x + (lure ? 0 : p.vx * def.lead), target.y + (lure ? 0 : p.vy * def.lead));
        c.targetX = at.x; c.targetY = at.y; c.state = 'warn'; c.timer = def.warn;
        FX.warn(at.x, at.y, def.strike + 6, def.warn);
        Sound.play('rumble');
        Run.tutorialEvent(run, 'burrow');
      }
      return target === p;
    },

    leech(run, c, d, dt) {
      const def = CONFIG.creatures.leech, p = run.player;
      if (c.state === 'attached') {
        const a = G.time * 3 + c.phase;
        c.x = p.x + Math.cos(a) * 9; c.y = p.y + Math.sin(a) * 6;
        c.shake = Math.max(0, c.shake - 0.35 * dt);
        if (run.fuel > 0) Lantern.drain(run, def.fuelDrain * dt);
        else Run.drainHealth(run, def.hpDrain * dt, 'A Lantern Leech drank the last of you.', 'leech');
        return true;
      }
      const lure = run.lure && dist(c.x, c.y, run.lure.x, run.lure.y) < 420 ? run.lure : null;
      const dark = run.fuel <= 0;
      const sense = dark ? 250 : def.sense * CONFIG.lantern.modes[run.mode].attract;
      const target = lure || (run.honey <= 0 && (d < sense || (c.chasing && d < sense * 1.25)) ? p : null);
      if (!target) { this.wander(run, c, 22, 18, dt); return false; }
      this.seek(run, c, target.x, target.y, this.speed(run, c) * (dark ? 1.35 : 1), dt);
      if (target === p && c.cool <= 0 && this.contact(c, p)) {
        c.state = 'attached'; c.shake = 0;
        Sound.play('attach'); Sound.play('slurp'); FX.shake(2);
        FX.text(p.x, p.y - 30, 'SLUUURP', '#ff8ab0');
        UI.hint('⚠ Leech! Wiggle, tap Use, or flare.', 4);
      }
      return target === p;
    },

    detach(run, c) {
      const p = run.player;
      c.state = 'idle'; c.stun = CONFIG.lantern.flareStun; c.cool = 1.5; c.shake = 0;
      const a = Math.random() * 6.283;
      const at = World.nearestFloor(run.world, p.x + Math.cos(a) * 48, p.y + Math.sin(a) * 48);
      c.x = at.x; c.y = at.y;
      FX.text(c.x, c.y - 14, 'Shaken off', '#c8f28a');
      Sound.play('avoid');
    },
    shake(run, amount) {
      for (const c of run.creatures) {
        if (c.state !== 'attached') continue;
        c.shake += amount;
        FX.burst(run.player.x, run.player.y, '#b45f78', 4, 60, 0.35);
        if (c.shake >= CONFIG.creatures.leech.shake) this.detach(run, c);
      }
    },
    flare(run, c) {
      if (c.type === 'burrower' && c.state !== 'up') return; // safe beneath the stone
      if (c.state === 'attached') this.detach(run, c);
      c.stun = CONFIG.lantern.flareStun; c.wake = 0; c.hp -= 1;
      if (c.hp > 0) { FX.text(c.x, c.y - 20, quip('stun'), '#ffe0a0'); Sound.play('boing'); return; }
      const i = run.creatures.indexOf(c);
      if (i < 0) return;
      run.creatures.splice(i, 1);
      run.defeated++;
      FX.burst(c.x, c.y, '#cfa0ff', 30, 130, 0.8);
      FX.text(c.x, c.y - 16, CONFIG.creatures[c.type].name + ' dispelled', '#e3c8ff');
      FX.text(c.x, c.y - 30, quip('dispel'), '#ffffff');
      FX.ghost(c.x, c.y);
      Sound.play('defeat'); Sound.play('pop');
      run.world.items.push({ type: 'shard', x: c.x, y: c.y, gone: false, hidden: false, revealed: true, value: c.elite ? 18 : 6 });
    },

    update(run, dt) {
      const p = run.player, list = run.creatures, range = CONFIG.creatures.activeRadius;
      let attached = 0;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const d = dist(c.x, c.y, p.x, p.y);
        if (d > range && c.state !== 'attached') continue; // far creatures sleep
        if (d < run.radius * 0.9) Story.study(c.type);
        if (run.asleep && !c.elite) continue;
        c.cool = Math.max(0, c.cool - dt);
        if (c.stun > 0) { c.stun -= dt; c.chasing = false; continue; }
        const chasing = this[c.type](run, c, d, dt);
        if (c.chasing && !chasing && d > 90 && c.state !== 'attached') Run.evaded(run, c);
        c.chasing = chasing;
        if (c.state === 'attached') attached++;
      }
      run.attached = attached;
      Grid.rebuild(list);
      // Gentle separation so creatures do not stack on one spot.
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (c.state !== 'idle' || c.type === 'watcher' || dist(c.x, c.y, p.x, p.y) > range) continue;
        const near = Grid.query(c.x, c.y, c.r * 1.6);
        for (let j = 0; j < near.length; j++) {
          const o = near[j];
          if (o === c) continue;
          const d = dist(c.x, c.y, o.x, o.y) || 1;
          Collide.move(run.world, c, (c.x - o.x) / d * 20 * dt, (c.y - o.y) / d * 20 * dt, c.r * 0.75);
        }
      }
    }
  };

  // === 16. STORY AND DISCOVERY ==============================================
  const Story = {
    /** Record a piece of lore. Shows its card without pausing the game. */
    found(id, quiet) {
      const lore = LORE[id];
      if (!lore) return false;
      const fresh = !Save.data.lore[id];
      if (fresh) {
        Save.data.lore[id] = true;
        if (G.run) G.run.discoveries.push('Lore: ' + lore.title);
        Save.persist();
        if (!quiet) Sound.play('secret');
      }
      if (!quiet) UI.loreCard(lore);
      return fresh;
    },
    study(type) {
      if (Save.data.creatures[type]) return;
      Save.data.creatures[type] = true;
      const name = CONFIG.creatures[type].name;
      if (G.run) G.run.discoveries.push('Creature: ' + name);
      UI.toast('Archive: ' + name + '. ' + CREATURE_NOTES[type].tip);
      Save.persist();
    },
    recognise() { if (!Save.data.lore.recognise) this.found('recognise'); },
    npcLine(npc) {
      const s = Save.data, lore = s.lore;
      if (npc === 'marra') {
        if (lore.deepdoor) return 'Marra: "Open? From the inside? Then someone forgot to keep the flame turned down."';
        if (lore.recognise) return 'Marra: "That lantern is older than the village. I only ever repaired it. I never asked what it was for."';
        return 'Marra: "Bright is for looking. Dim is for living. Learn which you need."';
      }
      if (npc === 'fen') {
        if (lore.n5) return 'Fen: "A lid. The founders built on a lid. I wish you had not shown me that sketch."';
        if (lore.notalone) return 'Fen: "Six went down, you say seven came walking? The register only ever listed six."';
        return 'Fen: "Bring me anything with writing on it. The first expedition left more than silence."';
      }
      if (s.stats.echoesRecovered) return 'Pip: "You went back for it! I thought the dark kept things."';
      return 'Pip: "The well was glowing again last night. It blinked. Wells do not blink."';
    }
  };

  // === 18a. RUN STATE =======================================================
  const Run = (function () {
    const TS = World.TS;

    function start(options) {
      const o = options || {};
      const save = Save.data;
      const seed = o.seed !== undefined ? o.seed >>> 0 : (o.daily ? dailySeed() : randomSeed());
      const kit = save.upgrades.kit;
      const run = {
        seed, daily: !!o.daily, layer: 1, world: null, player: null,
        tutorial: !save.tutorialDone, firstRuns: save.stats.runs < 2, step: save.tutorialDone ? 4 : 0, stepTime: 0, asleep: !save.tutorialDone,
        mode: 1, fuel: 0, maxFuel: Lantern.maxFuel(), radius: 0, darkTime: 0, warned: 0, dreadWarned: false, darkRescues: 0,
        flareCooldown: 0, flareReveal: 0, attached: 0,
        inv: [], cache: 0, found: [], discoveries: [], hasKey: false, knot: false, honey: 0, jar: null, lure: null, trail: null,
        creatures: [], defeated: 0, secrets: 0, walked: 0, elapsed: 0, evadeCooldown: 0,
        target: null, liftTimer: 0, lift: null, timer: 0, revealTimer: 0, hints: {},
        oldEchoes: Object.keys(save.echoes), recovered: false, death: null, deepest: 1,
        pieces: [], goal: null, goalTimer: 0
      };
      run.fuel = run.maxFuel;
      if (kit >= 1) run.inv.push({ id: 'jar', value: 0 });
      if (kit >= 2) run.inv.push({ id: 'bell', value: 0 });
      G.run = run;
      Input.clear();
      FX.clear();
      UI.closeAll();
      loadLayer(run, 1);
      G.state = 'run';
      UI.showRun();
      Sound.setAmbience(true);
      if (!save.lore.glow) {
        Story.found('glow', true);
        UI.toast('Something huge is waking up down there...');
      }
      if (run.tutorial) UI.hint(Input.isTouch ? 'Drag the left side of the screen to move' : 'Move with WASD or the arrow keys', 0);
    }

    function loadLayer(run, layer) {
      const save = Save.data;
      const echo = save.echoes[layer];
      run.layer = layer;
      run.deepest = Math.max(run.deepest, layer);
      // Reuse the cave shape where an echo lies, so it rests exactly where you fell.
      run.layoutSeed = echo ? echo.layoutSeed >>> 0 : hashString(run.seed + ':layout:' + layer);
      run.layoutTutorial = echo ? !!echo.tut : run.tutorial && layer === 1;
      const owned = Object.assign({}, save.pieces);
      run.pieces.forEach(id => { owned[id] = true; });
      const world = World.generate(layer, run.layoutSeed, hashString(run.seed + ':content:' + layer), {
        tutorial: run.layoutTutorial, firstRuns: run.firstRuns, lore: save.lore, pieces: owned
      });
      run.world = world;
      run.creatures = world.spawns.map(s => Creatures.create(s.type, s.x, s.y, s.elite));
      run.jar = run.jar ? { x: world.start.x + 30, y: world.start.y, t: run.jar.t } : null;
      run.lure = null; run.trail = null; run.attached = 0; run.target = null; run.liftTimer = 0; run.lift = null;
      if (run.player) { run.player.x = world.start.x; run.player.y = world.start.y; run.player.vx = run.player.vy = 0; run.player.invuln = 1.5; }
      else run.player = Player.create(world.start.x, world.start.y);
      if (echo) placeEcho(run, echo);
      run.radius = Lantern.targetRadius(run);
      FX.clear();
      Grid.rebuild(run.creatures);
      Render.setWorld(world);
      save.bestDepth = Math.max(save.bestDepth, layer);
      discoverRoom(run);
      updateGoal(run);
      UI.banner(CONFIG.layers[layer].name);
      Sound.play('layer');
      UI.refreshInventory();
    }

    function placeEcho(run, echo) {
      const at = World.nearestFloor(run.world, echo.x, echo.y);
      run.world.items.push({ type: 'echo', x: at.x, y: at.y, gone: false, hidden: false, revealed: true, value: echo.value, danger: echo.danger });
      // A stronger guardian waits nearby; repeated failures bring more of them.
      const guards = ['watcher', 'leech', 'burrower'].slice(0, clamp(echo.danger, 1, CONFIG.echo.maxDanger));
      const safe = CONFIG.spawnSafeTiles * TS, start = run.world.start;
      guards.forEach((type, i) => {
        // Spiral outward from the echo, but never onto the entrance (even if you fell there).
        for (let d = 100; d <= 420; d += 40) {
          for (let k = 0; k < 8; k++) {
            const a = 2.1 * i + 0.8 + k * 0.785;
            const g = World.nearestFloor(run.world, at.x + Math.cos(a) * d, at.y + Math.sin(a) * d);
            if (dist(g.x, g.y, start.x, start.y) < safe) continue;
            run.creatures.push(Creatures.create(type, g.x, g.y, true));
            return;
          }
        }
      });
      UI.toast('☠ Your echo waits in this layer, and something guards it.', 'bad');
    }

    // ---------- the goal: what to do right now ----------
    const hasPiece = (run, id) => !!Save.data.pieces[id] || run.pieces.includes(id);
    const pieceCount = run => PIECES.filter(p => hasPiece(run, p.id)).length;

    function chooseGoal(run) {
      const w = run.world, p = run.player, touch = Input.isTouch;
      const find = type => {
        let best = null;
        for (const it of w.items) if (it.type === type && !it.gone && (!best || dist(p.x, p.y, it.x, it.y) < dist(p.x, p.y, best.x, best.y))) best = it;
        return best;
      };
      const lift = text => ({ text, label: 'LIFT', target: find('lift') });
      if (run.step < 4) {
        if (run.step === 3) return lift('Go to the lift ◆. It takes you home.');
        if (run.step === 2) return { text: 'Change your light.' };
        return { text: 'Grab the shiny treasure.', label: 'TREASURE', target: find('relic') };
      }
      if (Save.data.won) return { text: 'The village is safe! Grab treasure for fun.' };
      const missing = PIECES.filter(piece => !hasPiece(run, piece.id));
      if (!missing.length) {
        if (run.layer === 1) return { text: 'All 3 pieces! Go down the stairs ▼', label: 'STAIRS', target: find('stairs') };
        return { text: 'Shut the BIG DOOR to win!', label: 'BIG DOOR', target: find('deepdoor') };
      }
      if (run.pieces.length) return lift('Ride a lift ◆ home to KEEP your piece.');
      const inVault = it => w.rooms[it.room].role === 'vault';
      const here = w.items.filter(it => it.type === 'piece' && !it.gone).sort((a, b) => inVault(a) - inVault(b))[0];
      if (here) {
        const locked = w.links.find(l => l.type === 'locked');
        if (inVault(here) && locked) {
          const key = find('key');
          if (!run.hasKey && key) return { text: 'A piece is locked up. Find the rusty key.', label: 'KEY', target: key };
          if (run.hasKey) return { text: 'Open the locked vault.', label: 'VAULT', target: locked };
        }
        return { text: 'Find the ' + PIECES.find(x => x.id === here.piece).name + ' ★', label: 'PIECE', target: here };
      }
      if (run.layer === 1) return { text: 'Go down the stairs ▼ for the last piece.', label: 'STAIRS', target: find('stairs') };
      return lift('Go home ◆. A piece is still up in the caves.');
    }

    /** Pick the current goal and a point a few steps along the walking route to it. */
    function updateGoal(run) {
      run.goalTimer = 0.35;
      const goal = chooseGoal(run), p = run.player;
      if (goal.target) {
        const lifts = goal.label === 'LIFT' ? run.world.items.filter(i => i.type === 'lift') : null;
        const onTile = (it, x, y) => Math.floor(it.x / TS) === x && Math.floor(it.y / TS) === y;
        const path = World.findPath(run.world, p.x, p.y, (x, y) =>
          lifts ? lifts.some(it => onTile(it, x, y)) :
            goal.target.tiles ? dist((x + 0.5) * TS, (y + 0.5) * TS, goal.target.x, goal.target.y) <= TS * 1.6 :
              onTile(goal.target, x, y));
        if (lifts && path && path.length) {
          const end = path[path.length - 1];
          goal.target = lifts.find(it => dist(it.x, it.y, end.x, end.y) < TS) || goal.target;
        }
        goal.way = path && path.length ? path[Math.min(4, path.length - 1)] : goal.target;
        if (goal.target.known === false) { goal.target.known = true; UI.dirtyMap(); }
      }
      run.goal = goal;
    }

    function takePiece(run, item) {
      const info = PIECES.find(x => x.id === item.piece);
      item.gone = true;
      run.pieces.push(item.piece);
      const n = pieceCount(run);
      run.discoveries.push(info.name);
      FX.burst(item.x, item.y, '#ffd84a', 60, 170, 1.4);
      FX.ring(item.x, item.y, 190, '#ffd84a', 1.1);
      FX.ring(item.x, item.y, 110, '#fff2b0', 0.8);
      FX.text(item.x, item.y - 26, info.name + '!', '#ffe27a');
      FX.slow(0.9); FX.shake(4);
      Sound.play('secret'); Sound.play('pickup');
      UI.banner('LAMP PIECE ' + n + ' of ' + PIECES.length + '!');
      UI.hint(n === PIECES.length ? 'You have all 3! Take them to the BIG DOOR!' : 'Got it! Now ride a lift ◆ home to KEEP it.', 6);
      UI.dirtyMap();
      updateGoal(run);
    }

    function beginWin(run) {
      G.state = 'winning';
      run.timer = settings().reducedMotion ? 3 : 7;
      run.winStage = 0;
      Input.clear();
      UI.cinematic();
      Sound.play('wake'); Sound.play('giggle');
    }

    // ---------- onboarding ----------
    function setStep(run, step) {
      if (run.step >= step) return;
      run.step = step; run.stepTime = 0;
      const touch = Input.isTouch;
      if (step === 1) UI.hint('A relic glints nearby. Walk to it and ' + (touch ? 'tap Use' : 'press E'), 0);
      if (step === 2) { UI.hint('Your lantern burns fuel. ' + (touch ? 'Tap Light' : 'Press F') + ' to change how bright', 0); UI.pulseButton('tLantern', true); }
      if (step === 3) {
        UI.pulseButton('tLantern', false);
        // Show the way home: the first lift appears on the map and gets an arrow.
        const lift = run.world.items.find(it => it.type === 'lift');
        if (lift) { lift.known = true; UI.dirtyMap(); }
        UI.hint('Follow the gold arrow to the lift ◆. It takes you home.', 0);
      }
      if (step === 4) {
        UI.pulseButton('tLantern', false);
        run.asleep = false;
        UI.hint('Your real job: find the 3 golden Lamp Pieces ★. Follow the gold arrow! ' + (touch ? 'Flare' : 'Q') + ' stuns creatures.', 9);
      }
    }

    function tutorialEvent(run, name) {
      if (name === 'relic' && run.step < 2) setStep(run, 2);
      else if (name === 'mode' && run.step === 2) setStep(run, 3);
      else if (name === 'lift' && run.step < 4) setStep(run, 4);
      else if (name === 'burrow' && !run.hints.burrow && Save.data.stats.runs < 3) { run.hints.burrow = true; UI.hint('⚠ The ground is breaking. Stop or turn away from the circle!', 3); }
    }

    function updateTutorial(run, dt) {
      if (run.step >= 4) return;
      run.stepTime += dt;
      if (run.step === 0 && run.walked > 50) setStep(run, 1);
      // Never trap the player in a lesson.
      if (run.step === 1 && run.stepTime > 25) setStep(run, 2);
      if (run.step === 2 && run.stepTime > 14) setStep(run, 3);
      const room = World.roomAt(run.world, run.player.x, run.player.y);
      if (room && room.depth >= 2) setStep(run, 4);
    }

    // ---------- discovery ----------
    function discoverRoom(run) {
      const room = World.roomAt(run.world, run.player.x, run.player.y);
      if (!room || room.discovered) return;
      room.discovered = true;
      for (const it of run.world.items) if (it.room === room.id) it.known = true;
      if (room.role === 'secret') {
        run.secrets++;
        run.discoveries.push('Secret chamber');
        UI.banner('Secret chamber');
        Sound.play('secret');
        FX.slow(0.6);
        FX.ring(run.player.x, run.player.y, 170, '#f3d98b', 1);
      }
      if (room.role === 'vault') UI.banner('The locked vault');
      if (room.role === 'treasure') UI.toast('Something glitters here, and you are not alone.');
      UI.dirtyMap();
    }

    function reveal(run) {
      const p = run.player, w = run.world;
      let r = 0;
      if (run.fuel > 0 && run.mode === 2) r = run.radius * 0.82;
      if (run.fuel > 0 && Inventory.has(run, 'floodglass')) r = Math.max(r, run.radius * 0.9);
      if (run.flareReveal > 0) r = Math.max(r, CONFIG.lantern.flareRadius);
      for (const it of w.items) {
        if (it.type === 'lift' || it.type === 'stairs' || it.type === 'deepdoor') {
          if (!it.known && dist(p.x, p.y, it.x, it.y) < run.radius) { it.known = true; UI.dirtyMap(); }
        }
        if (it.hidden && !it.revealed && r && dist(p.x, p.y, it.x, it.y) < r) {
          it.revealed = true;
          FX.burst(it.x, it.y, '#fff2b0', 16, 50, 1);
          FX.text(it.x, it.y - 14, 'Something hidden', '#fff2b0');
          Sound.play('avoid');
        }
      }
      if (!r) return;
      const tr = Math.ceil(r / TS), cx = Math.floor(p.x / TS), cy = Math.floor(p.y / TS);
      for (let y = cy - tr; y <= cy + tr; y++) {
        for (let x = cx - tr; x <= cx + tr; x++) {
          if (World.getTile(w, x, y) === T.HIDDEN && dist(p.x, p.y, (x + 0.5) * TS, (y + 0.5) * TS) < r) {
            World.setTile(w, x, y, T.STONE);
            Render.invalidate(x, y);
            if (!run.hints.stones) { run.hints.stones = true; UI.toast('Stepping stones appear beneath the water.', 'good'); }
          }
        }
      }
      for (const link of w.links) {
        if (link.type !== 'secret' || link.revealed || dist(p.x, p.y, link.x, link.y) > r * 0.85) continue;
        link.revealed = true;
        link.tiles.forEach(i => Render.invalidate(i % World.W, (i / World.W) | 0));
        FX.text(link.x, link.y - 18, 'A crack in the wall', '#fff2b0');
        FX.burst(link.x, link.y, '#fff2b0', 14, 50, 0.9);
        Sound.play('secret');
      }
    }

    function openLink(run, link) {
      link.type = 'open';
      link.tiles.forEach(i => { run.world.tiles[i] = T.FLOOR; Render.invalidate(i % World.W, (i / World.W) | 0); });
      FX.burst(link.x, link.y, '#b9a58a', 30, 90, 0.8);
      FX.shake(3);
      UI.dirtyMap();
    }

    // ---------- interaction ----------
    function findTarget(run) {
      const p = run.player;
      let best = null, bestScore = Infinity;
      const consider = (obj, d, range, label) => {
        if (d < range && d / range < bestScore) { bestScore = d / range; best = obj; obj.label = label; }
      };
      for (const it of run.world.items) {
        if (it.gone || (it.hidden && !it.revealed)) continue;
        const d = dist(p.x, p.y, it.x, it.y);
        if (d > CONFIG.liftRange) continue;
        const R = CONFIG.interactRange;
        switch (it.type) {
          case 'piece': consider(it, d, 42, 'Take the ' + PIECES.find(x => x.id === it.piece).name); break;
          case 'relic': {
            let label = 'Take ' + RELICS[it.id].name;
            if (run.inv.length >= Inventory.capacity()) label = 'Swap for ' + RELICS[it.id].name + ' (drop ' + RELICS[run.inv[Inventory.cheapest(run)].id].name + ')';
            consider(it, d, R, label); break;
          }
          case 'lift': consider(it, d, 48, 'Use the mine lift'); break;
          case 'stairs': consider(it, d, 48, 'Look down the deeper way'); break;
          case 'deepdoor': consider(it, d, 56, 'Touch the deepest door'); break;
          case 'note': consider(it, d, R, 'Read the note'); break;
          case 'mark': consider(it, d, R, 'Read the wall marking'); break;
          case 'spring': if (!it.used) consider(it, d, 44, 'Rest at the warm spring'); break;
          case 'key': consider(it, d, R, 'Take the rusted key'); break;
          case 'lever': if (!it.pulled) consider(it, d, R, 'Pull the lever'); break;
          case 'echo': consider(it, d, 44, 'Recover your echo (+' + it.value + ')'); break;
        }
      }
      for (const link of run.world.links) {
        if (link.type === 'open' || (link.type === 'secret' && !link.revealed)) continue;
        const d = dist(p.x, p.y, link.x, link.y);
        const label = link.type === 'locked' ? (run.hasKey ? 'Unlock the vault' : 'Locked. A rusted key might fit') :
          link.type === 'gate' ? 'Barred from this side. Find the lever' : 'Squeeze through the cracked wall';
        consider(link, d, 54, label);
      }
      return best;
    }

    function interact(run) {
      if (run.attached) { Creatures.shake(run, 1.1); return; }
      const t = run.target, p = run.player;
      if (!t || t.gone) return;
      run.target = null; // two presses in one frame must not use the same thing twice
      if (t.type === 'relic') { Inventory.pickUp(run, t); tutorialEvent(run, 'relic'); }
      else if (t.type === 'piece') takePiece(run, t);
      else if (t.type === 'lift') offerLift(run, t);
      else if (t.type === 'stairs') offerDescent(run);
      else if (t.type === 'note' || t.type === 'mark') {
        Story.found(t.lore);
        if (t.type === 'note') t.gone = true;
      } else if (t.type === 'spring') {
        t.used = true;
        p.hp = Math.min(p.maxHp, p.hp + CONFIG.treasure.springHeal);
        Lantern.addFuel(run, 15);
        FX.burst(t.x, t.y, '#8fe0c0', 28, 70, 1.1, -30);
        FX.text(p.x, p.y - 22, 'Rested: health and fuel', '#8fe0c0');
        Sound.play('fuel');
      } else if (t.type === 'key') {
        t.gone = true; run.hasKey = true;
        FX.text(t.x, t.y - 14, 'Rusted key', '#f3d98b');
        UI.toast('A rusted key. Somewhere there is a locked vault.', 'good');
        Sound.play('pickup');
      } else if (t.type === 'lever') {
        t.pulled = true;
        const link = run.world.links[t.link];
        if (link) openLink(run, link);
        Sound.play('lever');
        UI.banner('A distant gate grinds open');
      } else if (t.type === 'echo') recoverEcho(run, t);
      else if (t.type === 'deepdoor') touchDoor(run, t);
      else if (t.type === 'locked') {
        if (run.hasKey) { openLink(run, t); Sound.play('door'); }
        else { FX.text(t.x, t.y - 18, 'Locked', '#ff9c78'); Sound.play('click'); }
      } else if (t.type === 'gate') { FX.text(t.x, t.y - 18, 'It will not move', '#ff9c78'); Sound.play('click'); }
      else if (t.type === 'secret') { openLink(run, t); Sound.play('secret'); }
    }

    function recoverEcho(run, item) {
      item.gone = true;
      run.cache += item.value;
      run.recovered = true;
      delete Save.data.echoes[run.layer];
      Save.data.stats.echoesRecovered++;
      run.discoveries.push('Echo recovered (+' + item.value + ')');
      Save.persist();
      FX.burst(item.x, item.y, '#a9d8ff', 44, 140, 1.2);
      FX.ring(item.x, item.y, 150, '#a9d8ff', 1);
      FX.text(item.x, item.y - 18, 'Recovered +' + item.value, '#bfe4ff');
      FX.slow(0.7);
      Sound.play('echo');
      UI.bumpCarried();
    }

    function touchDoor(run, door) {
      if (Save.data.won) { FX.text(door.x, door.y - 40, 'Zzz... let it sleep', '#d9c8ff'); Sound.play('snore'); return; }
      const need = PIECES.length - pieceCount(run);
      if (!need) { beginWin(run); return; }
      const first = !door.touched;
      door.touched = true;
      Story.found('deepdoor');
      UI.hint('To shut this door you need ' + need + ' more Lamp Piece' + (need > 1 ? 's' : '') + ' ★', 6);
      if (!first) return;
      Save.data.stats.layer2++;
      Save.persist();
      run.cache += 60;
      UI.bumpCarried();
      FX.text(door.x, door.y - 30, 'Brass seal +60', '#f3d98b');
      FX.shake(7); FX.slow(0.8);
      FX.ring(door.x, door.y, 220, '#c9a0ff', 1.4);
      UI.banner('It is opening from the inside');
      Sound.play('layer');
    }

    function offerLift(run, lift) {
      if (run.liftTimer > 0) return;
      const value = Inventory.carried(run);
      pauseForChoice();
      UI.choice('The mine lift', '<p class="big-number"><span class="coin"></span>' + value + '</p>' +
        '<p><b>Return</b> to bank everything you carry.<br><b>Stay</b> to search for more. If you fall, most of it is lost.</p>' +
        '<p>The winch is loud. Stay close while it turns.</p>', [
        { label: 'Return to surface', primary: true, run: () => {
          resume();
          run.lift = lift; run.liftTimer = run.tutorial ? 1.2 : CONFIG.layers[run.layer].liftTime;
          Sound.play('winch');
          UI.hint('The lift is coming. Stay close!', run.liftTimer);
          tutorialEvent(run, 'lift');
        } },
        { label: 'Keep exploring', run: () => { resume(); tutorialEvent(run, 'lift'); } }
      ]);
    }

    function offerDescent(run) {
      pauseForChoice();
      const next = CONFIG.layers[2];
      UI.choice('The deeper way', '<p>Water echoes far below. <b>' + next.name + '</b>.</p>' +
        '<ul><li>Relics found there are worth <b>x' + next.valueMult + '</b></li><li>More creatures, deep water, geysers</li><li>No way back up these stairs</li></ul>' +
        '<p>You carry <b>' + Inventory.carried(run) + '</b>. Fall, and most of it stays down here.</p>', [
        { label: 'Push deeper', primary: true, run: () => {
          resume();
          G.state = 'transition';
          run.timer = 0.55;
          UI.fade(true);
        } },
        { label: 'Not yet', run: resume }
      ]);
    }

    function pauseForChoice() { G.state = 'choice'; Input.clear(); UI.hint(''); }
    function resume() { UI.closeModal(); Input.clear(); G.state = 'run'; }

    // ---------- harm ----------
    function damage(run, amount, cause, key, sx, sy) {
      const p = run.player;
      if (G.state !== 'run' || G.god || p.invuln > 0) return;
      p.hp -= amount;
      p.invuln = CONFIG.player.invuln;
      if (sx !== undefined) {
        const d = dist(sx, sy, p.x, p.y) || 1;
        p.vx = (p.x - sx) / d * 220; p.vy = (p.y - sy) / d * 220;
      }
      FX.shake(6);
      FX.burst(p.x, p.y, '#e0603f', 18, 120, 0.6);
      FX.text(p.x, p.y - 24, quip('hurt') + '  -' + Math.round(amount), '#ff8d6a');
      Sound.play('hurt');
      if (p.hp <= 0) die(run, cause, key);
    }
    function drainHealth(run, amount, cause, key) {
      if (G.state !== 'run' || G.god) return;
      run.player.hp -= amount;
      if (run.player.hp <= 0) die(run, cause, key);
    }
    function die(run, cause, key) {
      run.player.hp = 0;
      run.death = { cause, key, x: run.player.x, y: run.player.y };
      G.state = 'dying';
      run.timer = 2;
      run.liftTimer = 0;
      Input.clear();
      UI.hint('');
      FX.burst(run.player.x, run.player.y, '#ffb547', 50, 100, 1.4, 60);
      FX.shake(7);
      Sound.play('loss');
      UI.banner('Your lantern falls');
      FX.ghost(run.player.x, run.player.y - 6);
    }

    function evaded(run, c) {
      if (run.evadeCooldown > 0 || run.fuel <= 0) return;
      run.evadeCooldown = 5;
      FX.text(c.x, c.y - 18, 'Evaded', '#c8f28a');
      Sound.play('avoid');
    }

    function startTrail(run) {
      const w = run.world, p = run.player;
      let goals = w.items.filter(i => i.type === 'lift');
      if (!goals.length) goals = w.items.filter(i => i.type === 'stairs' || i.type === 'deepdoor');
      const path = World.findPath(w, p.x, p.y, (x, y) => goals.some(g => Math.floor(g.x / TS) === x && Math.floor(g.y / TS) === y));
      if (!path || !path.length) return false;
      const end = path[path.length - 1];
      goals.forEach(g => { if (dist(g.x, g.y, end.x, end.y) < TS) g.known = true; });
      run.trail = { points: path, t: 30 };
      UI.dirtyMap();
      return true;
    }

    // ---------- ending a run ----------
    function finish(run, escaped, abandoned, won) {
      const save = Save.data, T_ = CONFIG.treasure, E = CONFIG.echo;
      const total = Inventory.carried(run);
      let banked = total, lost = 0, echoValue = 0, faded = 0, echoMade = false;
      if (!escaped) {
        let keep = T_.baseKeep + Inventory.count(run, 'thread') * T_.threadKeep + (run.knot ? T_.knotKeep : 0);
        keep = abandoned ? 0 : Math.min(T_.maxKeep, keep);
        banked = Math.floor(total * keep);
        lost = total - banked;
        echoValue = Math.round(lost * T_.echoShare);
      }
      const willEcho = !escaped && !abandoned && echoValue >= 8;
      // Older echoes age with every run that leaves them lying there.
      for (const layer of run.oldEchoes) {
        const e = save.echoes[layer];
        if (!e || (willEcho && Number(layer) === run.layer)) continue;
        e.age++;
        if (e.age >= E.expireRuns) { delete save.echoes[layer]; faded++; }
      }
      if (willEcho) {
        const old = save.echoes[run.layer];
        const at = World.nearestFloor(run.world, run.death.x, run.death.y);
        save.echoes[run.layer] = {
          x: at.x, y: at.y, layoutSeed: run.layoutSeed, tut: run.layoutTutorial, age: 0,
          value: echoValue + (old ? Math.round(old.value * E.growth) : 0),
          danger: old ? Math.min(E.maxDanger, old.danger + 1) : 1
        };
        echoMade = true;
      }
      // Pieces count only once they are carried home; otherwise they go back where they were.
      const carried = run.pieces.filter(id => !save.pieces[id]);
      if (escaped) carried.forEach(id => { save.pieces[id] = true; });
      if (won) {
        PIECES.forEach(p => { save.pieces[p.id] = true; });
        save.won = true;
        save.stats.wins++;
        banked += WIN_BONUS;
      }
      save.currency += banked;
      save.stats.banked += banked;
      save.stats.runs++;
      if (escaped) save.stats.escapes++; else save.stats.deaths++;
      save.tutorialDone = true;
      Save.persist();
      G.state = 'end';
      G.god = false;
      Input.clear();
      Sound.setAmbience(false);
      UI.endScreen({
        escaped, abandoned: !!abandoned, banked, lost, total, echoMade, faded,
        echoValue: echoMade ? save.echoes[run.layer].value : 0,
        layer: run.deepest, found: run.found.slice(), kept: run.inv.map(e => e.id), discoveries: run.discoveries.slice(),
        cause: escaped ? 'You rode the lift back into the night air.' : abandoned ? 'You abandoned the descent.' : run.death.cause,
        deathKey: run.death ? run.death.key : null, seed: run.seed, time: run.elapsed, defeated: run.defeated,
        wasDark: run.fuel <= 0, won: !!won,
        gained: escaped ? carried : [], dropped: escaped ? [] : carried
      });
    }

    // ---------- per frame ----------
    function updateItems(run, dt) {
      const p = run.player, items = run.world.items;
      let removed = false;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.gone) { removed = true; continue; }
        const dx = it.x - p.x, dy = it.y - p.y;
        if (dx * dx + dy * dy > 250000) continue;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (it.type === 'shard') {
          if (d < 46 && d > 1) { it.x -= dx / d * 140 * dt; it.y -= dy / d * 140 * dt; }
          if (d < p.r + 8) {
            it.gone = true; removed = true;
            const v = Math.round(it.value * CONFIG.layers[run.layer].valueMult);
            run.cache += v;
            FX.text(it.x, it.y - 10, '+' + v, '#f3d98b');
            FX.burst(it.x, it.y, '#f3d98b', 7, 60, 0.4);
            Sound.play('shard');
            UI.bumpCarried();
          }
        } else if (it.type === 'fuel') {
          if (d < p.r + 12 && run.fuel < run.maxFuel - 4) {
            it.gone = true; removed = true;
            const amount = it.amount || CONFIG.treasure.fuelFlask;
            Lantern.addFuel(run, amount);
            FX.text(it.x, it.y - 12, '+' + amount + ' fuel', '#ffb547');
            FX.burst(it.x, it.y, '#ffb547', 20, 80, 0.7, -40);
            Sound.play('fuel');
          }
        } else if (it.type === 'vent' || it.type === 'geyser') {
          // Cycle: quiet, warning, burst.
          const geyser = it.type === 'geyser';
          it.timer += dt;
          if (it.state === 0 && it.timer > 3.4) { it.state = 1; it.timer = 0; if (d < 300) FX.warn(it.x, it.y, geyser ? 34 : 46, 1.1); }
          else if (it.state === 1 && it.timer > 1.1) { it.state = 2; it.timer = 0; it.hit = false; if (d < 280) Sound.play('geyser'); }
          else if (it.state === 2) {
            if (d < 400 && Math.random() < dt * (geyser ? 30 : 16)) FX.burst(it.x, it.y, geyser ? '#bfe8ff' : '#a9c95a', 2, geyser ? 110 : 60, 0.7, geyser ? 90 : -20);
            if (!it.hit && d < (geyser ? 34 : 46) + p.r * 0.5 && p.invuln <= 0 && G.state === 'run') {
              it.hit = true;
              if (!geyser) Lantern.drain(run, 6);
              damage(run, geyser ? 15 : 9, geyser ? 'A geyser threw you against the ruins.' : 'Choking spores overcame you.', it.type, it.x, it.y);
            }
            if (it.timer > 1.1) { it.state = 0; it.timer = 0; }
          }
        }
      }
      if (removed) {
        // Compact in place to keep the list bounded without allocating.
        let n = 0;
        for (let i = 0; i < items.length; i++) if (!items[i].gone) items[n++] = items[i];
        items.length = n;
      }
    }

    function update(dt) {
      const run = G.run;
      if (!run) return;
      if (G.state === 'transition') {
        run.timer -= dt;
        if (run.timer <= 0) {
          Save.data.stats.layer1++;
          loadLayer(run, 2);
          Save.persist();
          G.state = 'run';
          UI.fade(false);
          UI.hint('An old cask by the stairs still holds oil.', 4);
        }
        return;
      }
      if (G.state === 'dying') {
        run.timer -= dt;
        run.radius = Math.max(0, run.radius - run.radius * 1.5 * dt);
        if (run.timer <= 0) finish(run, false);
        return;
      }
      if (G.state === 'winning') {
        const total = settings().reducedMotion ? 3 : 7;
        run.timer -= dt;
        const k = 1 - run.timer / total;
        if (run.winStage === 0 && k > 0.3) { run.winStage = 1; Sound.play('door'); FX.shake(7); }
        if (run.winStage === 1 && k > 0.55) { run.winStage = 2; Sound.play('snore'); }
        if (run.winStage === 2 && k > 0.74) { run.winStage = 3; Sound.play('win'); }
        if (run.timer <= 0) finish(run, true, false, true);
        return;
      }
      if (G.state === 'ascending') {
        run.timer -= dt;
        if (run.timer <= 0) { UI.fade(false); finish(run, true); }
        return;
      }
      if (G.state !== 'run') return;

      run.elapsed += dt;
      run.evadeCooldown = Math.max(0, run.evadeCooldown - dt);
      run.honey = Math.max(0, run.honey - dt);
      Player.update(run, dt);
      if (G.state !== 'run') return;
      Lantern.update(run, dt);
      if (G.state !== 'run') return;
      if (run.lure && (run.lure.t -= dt) <= 0) run.lure = null;
      if (run.trail && (run.trail.t -= dt) <= 0) run.trail = null;
      if (run.jar) {
        const j = run.jar, p = run.player, a = G.time * 1.4;
        j.t -= dt;
        j.x = lerp(j.x, p.x + Math.cos(a) * 52, 1 - Math.exp(-2.4 * dt));
        j.y = lerp(j.y, p.y + Math.sin(a) * 40, 1 - Math.exp(-2.4 * dt));
        if (j.t <= 0) run.jar = null;
      }
      Creatures.update(run, dt);
      if (G.state !== 'run') return;
      updateItems(run, dt);
      if (G.state !== 'run') return;
      discoverRoom(run);
      run.revealTimer -= dt;
      if (run.revealTimer <= 0 || run.flareReveal > 0.25) { run.revealTimer = 0.15; reveal(run); }
      run.target = findTarget(run);
      updateTutorial(run, dt);
      if ((run.goalTimer -= dt) <= 0) updateGoal(run);

      if (run.liftTimer > 0) {
        const p = run.player;
        if (dist(p.x, p.y, run.lift.x, run.lift.y) > CONFIG.liftRange) {
          run.liftTimer = 0;
          UI.hint('You left the lift. It stopped.', 3);
        } else {
          run.liftTimer -= dt;
          if (Math.random() < dt * 20) FX.burst(run.lift.x, run.lift.y - 14, '#ffd27a', 2, 50, 0.6, -50);
          FX.shake(dt * 24);
          if (run.liftTimer <= 0) {
            G.state = 'ascending';
            run.timer = settings().reducedMotion ? 1.1 : 2.4;
            Sound.play('escape');
            UI.hint('');
          }
        }
      }
    }

    return {
      hasPiece, start, update, interact, damage, drainHealth, die, evaded, startTrail, tutorialEvent, loadLayer, resume,
      abandon() { if (G.run) finish(G.run, false, true); },
      skipAscent() { if (G.state === 'ascending' && G.run.timer < 1.8) G.run.timer = 0; }
    };
  })();

  // === 14. CAMERA AND RENDERING =============================================
  const Render = (function () {
    const TS = World.TS;
    const { cellW: CW, cellH: CH, cols: GC, rows: GR } = CONFIG.grid;
    const TAU = Math.PI * 2;
    let canvas, ctx, lightCanvas, lightCtx;
    const view = { w: 800, h: 600, dpr: 1, zoom: 1, quality: 1 };
    const cam = { x: 0, y: 0, ox: 0, oy: 0, snap: true };
    const chunks = new Map();
    let world = null, chunkScale = 1;
    const sprites = {}, icons = {};
    const PALETTES = [null,
      { void: '#07060b', rock: '#271f2c', lip: '#574248', floor: ['#332c25', '#37302a', '#2f2923'], detail: '#4e5d2e', speck: '#4a4036' },
      { void: '#05090f', rock: '#1a2836', lip: '#3a5a6c', floor: ['#26343c', '#2a3941', '#222f37'], detail: '#131d25', speck: '#3a4c55' }
    ];

    function radialSprite(stops) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d'), grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      stops.forEach(s => grad.addColorStop(s[0], s[1]));
      g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
      return c;
    }

    function init() {
      canvas = $('game');
      ctx = canvas.getContext('2d', { alpha: false });
      lightCanvas = document.createElement('canvas');
      lightCtx = lightCanvas.getContext('2d');
      sprites.hole = radialSprite([[0, 'rgba(0,0,0,1)'], [0.48, 'rgba(0,0,0,0.94)'], [0.76, 'rgba(0,0,0,0.55)'], [1, 'rgba(0,0,0,0)']]);
      sprites.amber = radialSprite([[0, 'rgba(255,170,60,0.20)'], [0.5, 'rgba(255,140,40,0.08)'], [1, 'rgba(255,120,30,0)']]);
      sprites.green = radialSprite([[0, 'rgba(190,255,120,0.22)'], [0.6, 'rgba(150,230,90,0.07)'], [1, 'rgba(120,200,80,0)']]);
      sprites.blue = radialSprite([[0, 'rgba(130,200,255,0.24)'], [0.6, 'rgba(90,160,255,0.08)'], [1, 'rgba(70,120,255,0)']]);
      sprites.red = radialSprite([[0, 'rgba(0,0,0,0)'], [0.55, 'rgba(0,0,0,0)'], [1, 'rgba(150,35,20,0.55)']]);
      resize();
    }

    function resize() {
      view.w = Math.max(240, window.innerWidth);
      view.h = Math.max(240, window.innerHeight);
      const cap = Input.isTouch ? 1.5 : 2;
      view.dpr = Math.max(0.75, Math.min(window.devicePixelRatio || 1, cap) * view.quality);
      canvas.width = Math.round(view.w * view.dpr);
      canvas.height = Math.round(view.h * view.dpr);
      view.zoom = clamp(Math.min(view.w, view.h) / 430, 0.85, 2.1);
      lightCanvas.width = Math.ceil(view.w / 4);
      lightCanvas.height = Math.ceil(view.h / 4);
      const scale = Input.isTouch ? 1 : Math.min(1.5, view.dpr * view.zoom);
      if (scale !== chunkScale) { chunkScale = scale; chunks.clear(); }
      Village.dirty = true;
    }

    /** Lower the resolution if a device cannot keep up. */
    function lowerQuality() {
      if (view.quality <= 0.6) return false;
      view.quality -= 0.2;
      resize();
      return true;
    }

    function setWorld(w) { world = w; peekers.forEach(e => { e.on = false; }); chunks.clear(); cam.snap = true; UI.dirtyMap(); }

    /** A tile changed: repaint its chunk (and neighbours that shade against it). */
    function invalidate(tx, ty) {
      for (let y = ty - 1; y <= ty + 1; y++) for (let x = tx - 1; x <= tx + 1; x++) chunks.delete(Math.floor(y / CH) * GC + Math.floor(x / CW));
    }

    // ---------- static cave painting ----------
    function paintChunk(cx, cy) {
      const c = document.createElement('canvas');
      c.width = Math.ceil(CW * TS * chunkScale); c.height = Math.ceil(CH * TS * chunkScale);
      const g = c.getContext('2d');
      g.scale(chunkScale, chunkScale);
      const pal = PALETTES[world.layer];
      g.fillStyle = pal.void; g.fillRect(0, 0, CW * TS, CH * TS);
      const open = (x, y) => { const t = World.getTile(world, x, y); return t !== T.WALL && t !== T.SECRET; };
      for (let j = 0; j < CH; j++) {
        for (let i = 0; i < CW; i++) {
          const tx = cx * CW + i, ty = cy * CH + j, t = World.getTile(world, tx, ty);
          const x = i * TS, y = j * TS, rnd = makeRng(hashCell(tx, ty));
          if (t === T.WALL || t === T.SECRET) paintWall(g, pal, tx, ty, x, y, rnd, open);
          else paintFloor(g, pal, t, x, y, rnd);
          if (t === T.DOOR || t === T.SECRET) paintDoor(g, tx, ty, x, y, t);
          if (t === T.FLOOR) paintSpooky(g, tx, ty, x, y, makeRng(hashCell(tx + 91, ty + 17)));
        }
      }
      paintLandmark(g, cx, cy);
      return c;
    }

    function paintWall(g, pal, tx, ty, x, y, rnd, open) {
      let edge = false;
      for (let dy = -1; dy <= 1 && !edge; dy++) for (let dx = -1; dx <= 1; dx++) if (open(tx + dx, ty + dy)) { edge = true; break; }
      if (!edge) {
        if (rnd() < 0.1) { g.fillStyle = pal.rock; g.globalAlpha = 0.35; g.beginPath(); g.arc(x + rnd() * TS, y + rnd() * TS, 3 + rnd() * 5, 0, TAU); g.fill(); g.globalAlpha = 1; }
        return;
      }
      g.fillStyle = pal.rock; g.fillRect(x, y, TS, TS);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.beginPath(); g.arc(x + 6 + rnd() * 20, y + 6 + rnd() * 20, 5 + rnd() * 7, 0, TAU); g.fill();
      g.fillStyle = pal.lip;
      if (open(tx, ty + 1)) { g.fillRect(x, y + TS - 9, TS, 9); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, y + TS - 4, TS, 4); g.fillStyle = pal.lip; }
      if (open(tx, ty - 1)) g.fillRect(x, y, TS, 3);
      if (open(tx - 1, ty)) g.fillRect(x, y, 3, TS);
      if (open(tx + 1, ty)) g.fillRect(x + TS - 3, y, 3, TS);
      if (world.layer === 1 && rnd() < 0.14) {
        g.strokeStyle = '#5a4430'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y + rnd() * TS);
        g.quadraticCurveTo(x + TS / 2, y + rnd() * TS, x + TS, y + rnd() * TS); g.stroke();
      } else if (world.layer === 2) { g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, TS - 1, TS / 2); }
    }

    function paintFloor(g, pal, t, x, y, rnd) {
      g.fillStyle = pal.floor[rnd.int(0, 2)]; g.fillRect(x, y, TS, TS);
      g.fillStyle = pal.speck;
      for (let i = rnd.int(0, 3); i > 0; i--) g.fillRect(x + rnd() * 28, y + rnd() * 28, 2 + rnd() * 3, 2);
      if (world.layer === 1 && rnd() < 0.08) {
        g.strokeStyle = pal.detail; g.lineWidth = 2; g.beginPath(); g.moveTo(x + rnd() * TS, y);
        g.bezierCurveTo(x + rnd() * TS, y + 10, x + rnd() * TS, y + 22, x + rnd() * TS, y + TS); g.stroke();
      } else if (world.layer === 2) { g.strokeStyle = pal.detail; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, TS - 1, TS - 1); }
      if (t === T.SHALLOW) {
        g.fillStyle = 'rgba(52,130,176,0.42)'; g.fillRect(x, y, TS, TS);
        g.strokeStyle = 'rgba(170,225,255,0.35)'; g.lineWidth = 1.2; g.beginPath(); g.arc(x + 8 + rnd() * 16, y + 8 + rnd() * 16, 4 + rnd() * 5, 0.2, 2.6); g.stroke();
      } else if (t === T.DEEP || t === T.HIDDEN || t === T.STONE) {
        g.fillStyle = '#0d3550'; g.fillRect(x, y, TS, TS);
        g.strokeStyle = 'rgba(90,170,220,0.4)'; g.lineWidth = 1.5;
        for (let i = 0; i < 2; i++) { g.beginPath(); g.arc(x + rnd() * TS, y + 6 + i * 16, 6, 0.3, 2.4); g.stroke(); }
        if (t === T.STONE) {
          g.fillStyle = '#9fb7b4'; g.beginPath(); g.ellipse(x + 16, y + 16, 12, 10, rnd() * 3, 0, TAU); g.fill();
          g.strokeStyle = '#dff6f0'; g.lineWidth = 1.5; g.stroke();
        }
      } else if (t === T.THORN) {
        g.strokeStyle = '#8a4a34'; g.lineWidth = 2.5;
        for (let i = 0; i < 4; i++) {
          const px = x + 5 + rnd() * 22, py = y + 8 + rnd() * 20;
          g.beginPath(); g.moveTo(px - 6, py + 3); g.lineTo(px, py - 7); g.lineTo(px + 5, py + 4); g.stroke();
        }
        g.fillStyle = '#d98a5a';
        g.fillRect(x + 8 + rnd() * 16, y + 6 + rnd() * 16, 2.5, 2.5);
      }
    }

    // Cobwebs in corners, and the odd surprised-looking skeleton.
    function paintSpooky(g, tx, ty, x, y, rnd) {
      const wall = (dx, dy) => World.getTile(world, tx + dx, ty + dy) === T.WALL;
      const side = wall(-1, 0) ? 1 : wall(1, 0) ? -1 : 0;
      if (side && wall(0, -1) && rnd() < 0.55) {
        const cx = side > 0 ? x : x + TS;
        g.strokeStyle = 'rgba(225,230,245,0.3)'; g.lineWidth = 1; g.beginPath();
        for (let i = 0; i <= 3; i++) { const a = i / 3 * Math.PI / 2; g.moveTo(cx, y); g.lineTo(cx + side * Math.cos(a) * 28, y + Math.sin(a) * 28); }
        for (let r = 9; r <= 25; r += 8) { g.moveTo(cx + side * r, y); g.quadraticCurveTo(cx + side * r * 0.5, y + r * 0.5, cx, y + r); }
        g.stroke();
        return;
      }
      const roll = rnd();
      if (roll < 0.006) {
        const px = x + 16, py = y + 14;
        g.fillStyle = '#9b957f'; g.beginPath(); g.arc(px, py, 6.5, 0, TAU); g.fill(); g.fillRect(px - 4, py + 4, 8, 6);
        g.fillStyle = '#14101a';
        g.beginPath(); g.arc(px - 3, py - 1, 2.7, 0, TAU); g.arc(px + 3.5, py, 1.8, 0, TAU); g.fill();
        for (let i = -2; i <= 2; i += 2) g.fillRect(px + i - 0.5, py + 6, 1, 4);
      } else if (roll < 0.022) {
        g.save(); g.translate(x + 16, y + 18); g.rotate(rnd() * 3);
        g.strokeStyle = '#a9a28c'; g.fillStyle = '#a9a28c'; g.lineWidth = 3; g.beginPath(); g.moveTo(-7, 0); g.lineTo(7, 0); g.stroke();
        for (const e of [-8, 8]) { g.beginPath(); g.arc(e, -2, 2.2, 0, TAU); g.arc(e, 2, 2.2, 0, TAU); g.fill(); }
        g.restore();
      }
    }

    function paintDoor(g, tx, ty, x, y, t) {
      const index = ty * World.W + tx;
      const link = world.links.find(l => l.tiles && l.tiles.indexOf(index) >= 0);
      if (!link) return;
      if (t === T.SECRET) {
        if (!link.revealed) return;
        g.strokeStyle = '#f0d890'; g.lineWidth = 2; g.beginPath();
        g.moveTo(x + 16, y); g.lineTo(x + 11, y + 10); g.lineTo(x + 20, y + 19); g.lineTo(x + 14, y + TS); g.stroke();
        return;
      }
      const locked = link.type === 'locked';
      g.fillStyle = locked ? '#5b3b1f' : '#3a3f4a';
      if (link.horizontal) {
        g.fillRect(x + 9, y, 14, TS);
        g.fillStyle = locked ? '#8a5c2e' : '#8d97a8';
        for (let i = 3; i < TS; i += 10) g.fillRect(x + 7, y + i, 18, 3);
      } else {
        g.fillRect(x, y + 9, TS, 14);
        g.fillStyle = locked ? '#8a5c2e' : '#8d97a8';
        for (let i = 3; i < TS; i += 10) g.fillRect(x + i, y + 7, 3, 18);
      }
      if (locked && link.tiles[1] === index) { g.fillStyle = '#ffd86b'; g.beginPath(); g.arc(x + 16, y + 14, 5, 0, TAU); g.fill(); g.fillRect(x + 14, y + 15, 4, 9); }
    }

    // Floor patterns make special rooms recognisable at a glance.
    function paintLandmark(g, cx, cy) {
      const room = world.cellRoom.get(cy * GC + cx);
      if (!room) return;
      const x = (room.centerX - cx * CW + 0.5) * TS, y = (room.centerY - cy * CH + 0.5) * TS;
      const ring = (r, color, dash) => { g.strokeStyle = color; g.lineWidth = 3; g.setLineDash(dash || []); g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke(); g.setLineDash([]); };
      if (room.role === 'start') { ring(46, 'rgba(255,190,90,0.35)', [10, 8]); }
      else if (room.role === 'lift') { ring(52, 'rgba(255,210,110,0.4)'); ring(66, 'rgba(255,210,110,0.22)', [6, 10]); }
      else if (room.role === 'exit') { ring(50, 'rgba(180,140,255,0.35)', [4, 6]); ring(70, 'rgba(180,140,255,0.2)', [4, 10]); }
      else if (room.role === 'spring') { ring(44, 'rgba(120,220,170,0.35)'); }
      else if (room.role === 'vault') { ring(30, 'rgba(255,215,100,0.4)'); ring(40, 'rgba(255,215,100,0.25)'); }
      else if (room.role === 'secret') { ring(34, 'rgba(240,230,190,0.35)', [2, 6]); }
    }

    // ---------- shared shapes ----------
    function relicShape(g, id, x, y, s) {
      const color = RELICS[id].color, k = s / 20;
      g.save(); g.translate(x, y); g.scale(k, k);
      g.fillStyle = color; g.strokeStyle = color; g.lineWidth = 2; g.lineJoin = 'round';
      g.beginPath();
      if (id === 'amber') { g.moveTo(0, -10); g.quadraticCurveTo(10, -1, 6, 6); g.quadraticCurveTo(0, 12, -6, 6); g.quadraticCurveTo(-10, -1, 0, -10); g.fill(); g.fillStyle = '#7a4308'; g.beginPath(); g.ellipse(0, 2, 2.2, 3.6, 0.4, 0, TAU); g.fill(); }
      else if (id === 'bell') { g.moveTo(-8, 6); g.quadraticCurveTo(-6, -9, 0, -9); g.quadraticCurveTo(6, -9, 8, 6); g.closePath(); g.fill(); g.beginPath(); g.arc(0, 8.5, 2.6, 0, TAU); g.fill(); }
      else if (id === 'jar') { g.strokeStyle = '#d8f4ff'; g.strokeRect(-6.5, -6, 13, 15); g.fillStyle = '#9a7a50'; g.fillRect(-5, -10, 10, 4); g.fillStyle = color; g.beginPath(); g.arc(0, 2, 4, 0, TAU); g.fill(); }
      else if (id === 'floodglass') { g.moveTo(0, -11); g.lineTo(8, -2); g.lineTo(0, 11); g.lineTo(-8, -2); g.closePath(); g.fill(); g.strokeStyle = '#ffffff'; g.lineWidth = 1; g.beginPath(); g.moveTo(-8, -2); g.lineTo(8, -2); g.moveTo(0, -11); g.lineTo(-2, -2); g.lineTo(0, 11); g.stroke(); }
      else if (id === 'compass') { g.arc(0, 0, 9, 0, TAU); g.stroke(); g.beginPath(); g.moveTo(5, -6); g.lineTo(1.5, 1.5); g.lineTo(-5, 6); g.lineTo(-1.5, -1.5); g.closePath(); g.fill(); }
      else { g.fillStyle = '#6a4a9a'; g.fillRect(-5, -6, 10, 12); g.fillStyle = color; g.fillRect(-8, -9, 16, 3); g.fillRect(-8, 6, 16, 3); g.beginPath(); g.moveTo(5, 0); g.bezierCurveTo(13, 1, 6, 10, 11, 11); g.stroke(); }
      g.restore();
    }

    /** Data URL of a relic icon, for menus and the satchel. */
    function icon(id) {
      if (!icons[id]) {
        const c = document.createElement('canvas'); c.width = c.height = 64;
        relicShape(c.getContext('2d'), id, 32, 32, 50);
        icons[id] = c.toDataURL();
      }
      return icons[id];
    }

    function circle(x, y, r, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
    function poly(color, pts) { ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]); ctx.closePath(); ctx.fill(); }
    function outline(x, y, r, color, width) { ctx.strokeStyle = color; ctx.lineWidth = width || 1.5; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke(); }

    // ---------- world entities ----------
    function drawItem(it, t) {
      const x = it.x, y = it.y, motion = !settings().reducedMotion;
      const bob = motion ? Math.sin(t * 2.6 + x) * 2 : 0;
      switch (it.type) {
        case 'relic':
          ctx.globalAlpha = 0.22; circle(x, y, 13, RELICS[it.id].color); ctx.globalAlpha = 1;
          relicShape(ctx, it.id, x, y - 2 + bob, 19);
          if (motion) sparkle(x + Math.cos(t * 1.8 + y) * 14, y - 3 + Math.sin(t * 1.8 + y) * 10, 2.5 + Math.sin(t * 6 + x) * 1.5);
          if (settings().highContrast) outline(x, y - 2, 15, '#fff');
          break;
        case 'piece': {
          // A big golden chunk of lamp, hard to miss.
          const lift = bob * 1.8;
          ctx.globalAlpha = 0.25; circle(x, y, 22 + (motion ? Math.sin(t * 3) * 4 : 0), '#ffd84a'); ctx.globalAlpha = 1;
          poly('#ffc531', [x - 11, y - 8 + lift, x - 2, y - 15 + lift, x + 10, y - 9 + lift, x + 6, y - 2 + lift, x + 12, y + 6 + lift, x - 2, y + 11 + lift, x - 9, y + 3 + lift]);
          poly('#fff3b8', [x - 6, y - 7 + lift, x - 1, y - 11 + lift, x + 1, y + 6 + lift, x - 5, y + 2 + lift]);
          sparkle(x + 14, y - 14 + lift, 5); sparkle(x - 15, y + 6 + lift, 3.5);
          outline(x, y, 24 + (motion ? (t * 14) % 16 : 4), 'rgba(255,216,74,0.55)', 2);
          break;
        }
        case 'shard': poly('#f3d98b', [x, y - 5, x + 4, y, x, y + 5, x - 4, y]); break;
        case 'fuel':
          circle(x, y + 2, 7, '#ff9d2e'); ctx.fillStyle = '#c9b08a'; ctx.fillRect(x - 3, y - 10, 6, 6); circle(x - 2, y, 2, '#ffe2ae');
          if (it.emergency) outline(x, y, 12 + (motion ? Math.sin(t * 3) * 2 : 0), '#ffb547');
          break;
        case 'lift':
          ctx.fillStyle = '#5a4028'; ctx.fillRect(x - 24, y - 20, 48, 42);
          ctx.strokeStyle = '#a0763f'; ctx.lineWidth = 2; for (let i = -16; i <= 16; i += 8) { ctx.beginPath(); ctx.moveTo(x + i, y - 20); ctx.lineTo(x + i, y + 22); ctx.stroke(); }
          ctx.strokeStyle = '#d6c29a'; ctx.beginPath(); ctx.moveTo(x - 24, y - 20); ctx.lineTo(x, y - 54); ctx.lineTo(x + 24, y - 20); ctx.stroke();
          circle(x, y - 34, 5, '#ffd36b'); poly('#ffe9a8', [x, y - 70, x + 7, y - 62, x, y - 54, x - 7, y - 62]);
          break;
        case 'stairs':
          circle(x, y, 30, '#05040a');
          for (let i = 0; i < 4; i++) { ctx.fillStyle = 'rgba(160,130,200,' + (0.7 - i * 0.16) + ')'; ctx.fillRect(x - 20 + i * 4, y - 16 + i * 9, 40 - i * 8, 5); }
          if (!blinking(t, 1)) { circle(x - 7, y + 20, 3, '#e9f59a'); circle(x + 6, y + 21, 2.3, '#e9f59a'); circle(x - 7, y + 19, 1.2, '#101408'); circle(x + 6, y + 20, 1, '#101408'); }
          outline(x, y, 31, '#b59cff', 2); poly('#d9c8ff', [x - 8, y - 52, x + 8, y - 52, x, y - 40]);
          break;
        case 'deepdoor':
          ctx.fillStyle = '#2a2140'; ctx.beginPath(); ctx.moveTo(x - 34, y + 26); ctx.lineTo(x - 34, y - 20); ctx.arc(x, y - 20, 34, Math.PI, 0); ctx.lineTo(x + 34, y + 26); ctx.closePath(); ctx.fill();
          ctx.strokeStyle = '#8f76c8'; ctx.lineWidth = 3; ctx.stroke();
          ctx.fillStyle = 'rgba(200,150,255,' + (0.6 + (motion ? Math.sin(t * 1.4) * 0.25 : 0)) + ')'; ctx.fillRect(x - 3, y - 48, 6, 74);
          circle(x - 14, y - 8, 5, '#c9a15a'); circle(x + 14, y - 8, 5, '#c9a15a');
          if (Save.data.won) { eye(x - 1, y - 28, 4.5, 0, 0, 'shut'); eye(x + 2, y - 15, 3, 0, 0, 'shut'); }
          else if (!blinking(t, 2.3)) { eye(x - 1, y - 30, 4.5, 0, 0.6, 'open', 0.35); eye(x + 2, y - 17, 3, 0, 0.6, 'open', 0.35); }
          break;
        case 'note': ctx.fillStyle = '#e8d9b0'; ctx.fillRect(x - 7, y - 9, 14, 17); ctx.fillStyle = '#6a5a3a'; for (let i = -5; i < 6; i += 4) ctx.fillRect(x - 4, y + i, 8, 1.5); break;
        case 'mark':
          outline(x, y, 11, '#cfc3a0', 2); ctx.beginPath(); ctx.moveTo(x - 7, y + 2); ctx.quadraticCurveTo(x, y + 8, x + 7, y + 2); ctx.moveTo(x, y - 16); ctx.lineTo(x, y - 5); ctx.stroke(); break;
        case 'spring':
          circle(x, y, 20, it.used ? '#3b4548' : '#2f8f78'); outline(x, y, 21, '#9fb8a8', 3);
          if (!it.used) { outline(x, y, 8 + (motion ? (t * 7) % 10 : 4), 'rgba(200,255,230,0.5)'); circle(x, y - 2, 3, '#d8fff0'); }
          break;
        case 'key': outline(x - 5, y + bob, 6, '#e8b85a', 3); ctx.fillStyle = '#e8b85a'; ctx.fillRect(x, y - 1.5 + bob, 14, 3); ctx.fillRect(x + 9, y + bob, 3, 6); break;
        case 'lever':
          ctx.fillStyle = '#4a4f5c'; ctx.fillRect(x - 10, y + 2, 20, 9);
          ctx.strokeStyle = '#b8c2d4'; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(x, y + 4); ctx.lineTo(x + (it.pulled ? 11 : -11), y - 13); ctx.stroke();
          circle(x + (it.pulled ? 11 : -11), y - 13, 4, it.pulled ? '#7fae5c' : '#d0603f'); break;
        case 'torch': {
          ctx.fillStyle = '#5a4028'; ctx.fillRect(x - 2, y - 4, 4, 18);
          const f = motion ? Math.sin(t * 11 + it.phase) * 1.5 : 0;
          circle(x, y - 8, 5.5 + f * 0.4, '#ff8a2a'); circle(x, y - 7 + f * 0.3, 2.8, '#ffe39a');
          if (!blinking(t, it.phase)) { circle(x - 2, y - 9, 1, '#3a1204'); circle(x + 2, y - 9, 1, '#3a1204'); }
          break;
        }
        case 'vent':
          circle(x, y, 13, '#3d4a28'); circle(x - 4, y - 2, 2.5, '#12160a'); circle(x + 5, y + 3, 3, '#12160a'); circle(x + 2, y - 6, 2, '#12160a');
          if (it.state === 2) { ctx.globalAlpha = 0.34; circle(x, y, 46, '#9fbe4a'); ctx.globalAlpha = 1; outline(x, y, 46, '#cfe880'); }
          break;
        case 'geyser':
          circle(x, y, 14, '#1d4a66'); outline(x, y, 14, '#8fd0f0', 2); circle(x, y, 4, '#06131c');
          if (it.state === 2) { ctx.globalAlpha = 0.6; circle(x, y, 32, '#d6f2ff'); ctx.globalAlpha = 1; outline(x, y, 34, '#fff', 2); }
          break;
        case 'echo': {
          const f = motion ? Math.sin(t * 2) * 3 : 0;
          ctx.globalAlpha = 0.75; ghostShape(x, y + f, 1.15, '#bfe0ff'); ctx.globalAlpha = 1;
          circle(x + 14, y + 3 + f, 4, '#fff2c0'); outline(x, y, 22 + f, 'rgba(160,205,255,0.8)'); break;
        }
      }
    }

    // ---------- faces ----------
    /** A googly eye. Pupils look toward (lx,ly). mood: 'open', 'shut' or 'dizzy'. */
    function eye(x, y, r, lx, ly, mood, pupil) {
      if (mood === 'shut') {
        ctx.strokeStyle = '#1c1620'; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(x, y - r * 0.4, r, 0.5, 2.64); ctx.stroke();
        return;
      }
      circle(x, y, r, '#fffbe8');
      if (mood === 'dizzy') {
        const k = r * 0.6; ctx.strokeStyle = '#1c1620'; ctx.lineWidth = 1.2; ctx.beginPath();
        ctx.moveTo(x - k, y - k); ctx.lineTo(x + k, y + k); ctx.moveTo(x + k, y - k); ctx.lineTo(x - k, y + k); ctx.stroke();
        return;
      }
      circle(x + lx * r * 0.42, y + ly * r * 0.42, r * (pupil || 0.5), '#150f18');
    }
    const blinking = (t, phase) => !settings().reducedMotion && (t + phase * 1.7) % 3.7 < 0.13;
    function sparkle(x, y, s) { poly('#fffbe0', [x, y - s, x + s * 0.3, y - s * 0.3, x + s, y, x + s * 0.3, y + s * 0.3, x, y + s, x - s * 0.3, y + s * 0.3, x - s, y, x - s * 0.3, y - s * 0.3]); }
    function ghostShape(x, y, s, color) {
      const wave = settings().reducedMotion ? 0 : Math.sin(G.time * 8) * 2;
      ctx.fillStyle = color; ctx.beginPath();
      ctx.arc(x, y - 4 * s, 9 * s, Math.PI, 0);
      ctx.lineTo(x + 9 * s, y + 10 * s); ctx.quadraticCurveTo(x + 6 * s, y + (5 + wave) * s, x + 3 * s, y + 10 * s);
      ctx.quadraticCurveTo(x, y + (5 - wave) * s, x - 3 * s, y + 10 * s); ctx.quadraticCurveTo(x - 6 * s, y + (5 + wave) * s, x - 9 * s, y + 10 * s);
      ctx.closePath(); ctx.fill();
      circle(x - 3.5 * s, y - 5 * s, 2.2 * s, '#182038'); circle(x + 3.5 * s, y - 4 * s, 1.6 * s, '#182038');
      ctx.fillStyle = '#182038'; ctx.beginPath(); ctx.ellipse(x, y + 1.5 * s, 2 * s, 3 * s, 0, 0, TAU); ctx.fill();
    }

    // Shy eyes that peek out of the walls beyond your light. Scenery only: they never bite.
    const peekers = Array.from({ length: 3 }, () => ({ on: false, x: 0, y: 0, t: 0, life: 3, size: 1 }));
    let peekTimer = 2;
    function drawPeekers(run, dt) {
      const p = run.player;
      if (G.state === 'run' && (peekTimer -= dt) <= 0) {
        peekTimer = 0.9 + Math.random() * 2.4;
        const free = peekers.find(e => !e.on);
        for (let i = 0; free && i < 12; i++) {
          const a = Math.random() * TAU, d = run.radius * 1.2 + 25 + Math.random() * 110;
          const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
          // Both eyes must sit in solid rock, so they are never mistaken for a creature in a room.
          if (!World.solidAt(world, x - 8, y) || !World.solidAt(world, x + 8, y)) continue;
          Object.assign(free, { on: true, x, y, t: 0, life: 2.2 + Math.random() * 2.5, size: 0.8 + Math.random() * 0.7 });
          break;
        }
      }
      for (const e of peekers) {
        if (!e.on) continue;
        if (G.state === 'run') e.t += dt;
        const d = dist(e.x, e.y, p.x, p.y);
        if (e.t >= e.life || d < run.radius * 1.02) { e.on = false; continue; }
        if (blinking(e.t, e.life)) continue;
        ctx.globalAlpha = Math.min(1, e.t * 2.5, (e.life - e.t) * 2.5) * 0.85;
        const lx = (p.x - e.x) / d, ly = (p.y - e.y) / d;
        for (const side of [-1, 1]) {
          const r = (side < 0 ? 3.2 : 2.5) * e.size;
          circle(e.x + side * 4.5 * e.size, e.y, r, '#e9f59a');
          circle(e.x + side * 4.5 * e.size + lx * r * 0.4, e.y + ly * r * 0.4, r * 0.42, '#101408');
        }
        ctx.globalAlpha = 1;
      }
    }

    function drawDecor(d) {
      const s = d.r, p = G.run && G.run.player;
      const near = p ? dist(d.x, d.y, p.x, p.y) : 999;
      const lx = p ? (p.x - d.x) / (near || 1) : 0, ly = p ? (p.y - d.y) / (near || 1) : 0;
      const open = near < 100 && !blinking(G.time, d.x % 5);
      if (d.kind === 'mushroom') {
        // Mushrooms wake up to watch you pass.
        ctx.fillStyle = '#cfc7b0'; ctx.fillRect(d.x - 2.5 * s, d.y, 5 * s, 9 * s);
        ctx.fillStyle = '#6fc7a0'; ctx.beginPath(); ctx.arc(d.x, d.y + s, 9 * s, Math.PI, 0); ctx.fill();
        circle(d.x - 4 * s, d.y - 5 * s, 1.4 * s, '#d8ffe8');
        circle(d.x + 9 * s, d.y + 6 * s, 3 * s, '#5aa583');
        eye(d.x - 2.8 * s, d.y - 1.5 * s, 2.6 * s, lx, ly, open ? 'open' : 'shut');
        eye(d.x + 3.4 * s, d.y - s, 2 * s, lx, ly, open ? 'open' : 'shut');
      } else {
        poly('#38505e', [d.x - 7 * s, d.y + 9 * s, d.x - 4 * s, d.y - 8 * s, d.x + 4 * s, d.y - 8 * s, d.x + 7 * s, d.y + 9 * s]);
        if (open) eye(d.x, d.y - 2 * s, 3.6 * s, lx, ly, 'open');
        else circle(d.x, d.y - 2 * s, 3 * s, '#7fdcff');
      }
    }

    function drawCreature(c, t) {
      const x = c.x, y = c.y, motion = !settings().reducedMotion;
      if (c.type === 'burrower' && c.state !== 'up') {
        // A ripple of disturbed soil, with two eyes riding along in it.
        ctx.fillStyle = 'rgba(150,110,75,0.75)';
        for (let i = 0; i < 4; i++) { const a = i * 1.7 + (motion ? t * 3 : 0); ctx.beginPath(); ctx.arc(x + Math.cos(a) * 8, y + Math.sin(a) * 5, 2.5, 0, TAU); ctx.fill(); }
        if (!blinking(t, c.phase)) { eye(x - 4, y - 2, 2.6, 0, 0, 'open'); eye(x + 4, y - 3, 2, 0, 0, 'open'); }
        return;
      }
      const run = G.run, p = run ? run.player : c;
      const away = dist(x, y, p.x, p.y) || 1, lx = (p.x - x) / away, ly = (p.y - y) / away;
      const dizzy = c.stun > 0;
      const mood = dizzy ? 'dizzy' : blinking(t, c.phase) ? 'shut' : 'open';
      const k = c.r / CONFIG.creatures[c.type].radius;
      ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
      if (c.type === 'moth') {
        const f = motion ? Math.sin(t * 22 + c.phase) * 4 : 1;
        poly('#d9d2b0', [0, 0, -15, -10 + f, -17, 0 + f, -10, 7]); poly('#d9d2b0', [0, 0, 15, -10 + f, 17, 0 + f, 10, 7]);
        circle(-10, -2 + f * 0.6, 2.8, '#7a3550'); circle(10, -2 + f * 0.6, 2.8, '#7a3550');
        circle(0, 1, 6.5, '#8a7258'); circle(0, 5, 4, '#6a5a48');
        ctx.strokeStyle = '#d9d2b0'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-2, -6); ctx.quadraticCurveTo(-4, -13, -8, -11); ctx.moveTo(2, -6); ctx.quadraticCurveTo(4, -13, 8, -11); ctx.stroke();
        eye(-3.2, -2, 3.8, lx, ly, mood); eye(3.6, -1.4, 2.9, lx, ly, mood);
        poly('#ffffff', [-2.6, 3, -1, 3, -1.8, 6.4]); poly('#ffffff', [1, 3, 2.6, 3, 1.8, 6.4]);
      } else if (c.type === 'burrower') {
        // Springs out of the floor with a rubbery overshoot.
        const age = CONFIG.creatures.burrower.up - c.timer;
        const pop = motion && age >= 0 && age < 0.35 ? 1 + Math.sin(age / 0.35 * Math.PI * 1.5) * 0.35 : 1;
        circle(0, 4, 17, 'rgba(70,45,30,0.9)');
        ctx.scale(2 - pop, pop);
        const wob = motion ? Math.sin(t * 7 + c.phase) * 2 : 0;
        ctx.strokeStyle = '#a8704a'; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(-5, -8); ctx.lineTo(-8 + wob, -18); ctx.moveTo(5, -8); ctx.lineTo(9 + wob, -15); ctx.stroke();
        ctx.fillStyle = '#a8704a'; ctx.beginPath();
        for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, r = i % 2 ? 11.5 : 15; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#2a0f0a'; ctx.beginPath(); ctx.ellipse(0, 2, 10, 7.5, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#e0607a'; ctx.beginPath(); ctx.ellipse(2 + wob * 0.6, 6.5, 4.5, 3, 0, 0, TAU); ctx.fill();
        poly('#f3e6cc', [-8, -2, -4.5, -3.5, -6, 3]); poly('#f3e6cc', [-3, -5, 1.5, -5, -0.5, 1.5]); poly('#f3e6cc', [4, -3.5, 8, -2, 5.5, 2]); poly('#f3e6cc', [-5, 8.5, -2, 9.5, -3.5, 4]);
        eye(-8 + wob, -19, 4.8, lx, ly, mood); eye(9 + wob, -16, 3.6, lx, ly, mood);
      } else if (c.type === 'watcher') {
        const awake = c.wake >= 1 && c.state === 'walk';
        const sway = awake && motion ? Math.sin(t * 9) * 1.5 : 0;
        const stone = awake ? '#8d8298' : '#6e6a76';
        if (awake) {
          const flap = motion ? Math.sin(t * 13) * 3 : 0;
          ctx.strokeStyle = stone; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath();
          ctx.moveTo(-7, 0); ctx.lineTo(-16, -8 + flap); ctx.moveTo(7, 0); ctx.lineTo(16, -8 - flap); ctx.stroke(); ctx.lineCap = 'butt';
        }
        poly(stone, [-11, 13, -7 + sway, -6, 7 + sway, -6, 11, 13]);
        circle(sway, -10, 9.5, awake ? '#a89ab4' : '#85808c');
        if (dizzy) { eye(sway - 3.8, -11, 4, 0, 0, 'dizzy'); eye(sway + 4.2, -10.5, 3, 0, 0, 'dizzy'); }
        else if (c.wake > 0.2) {
          // Wide awake: huge eyes, pinprick pupils, far too many teeth.
          eye(sway - 3.8, -11.5, 4.4, lx, ly, 'open', 0.26); eye(sway + 4.2, -11, 3.2, lx, ly, 'open', 0.26);
          poly('#240d14', [sway - 7, -6.5, sway + 7, -6.5, sway + 4, -1.5, sway - 4, -1.5]);
          for (let i = -5; i <= 3; i += 2.6) poly('#fff4dc', [sway + i, -6.5, sway + i + 2.2, -6.5, sway + i + 1.1, -3.6]);
        } else {
          eye(sway - 3.8, -10, 3, 0, 0, 'shut'); eye(sway + 4, -10, 2.4, 0, 0, 'shut');
          ctx.strokeStyle = '#2a2630'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(sway, -5.5, 2.2, 0.3, 2.84); ctx.stroke();
          if (motion) {
            const z = (t * 0.55 + c.phase) % 1;
            ctx.globalAlpha = 1 - z; ctx.fillStyle = '#d8d4ee'; ctx.font = 'bold ' + (7 + z * 6) + 'px Georgia'; ctx.textAlign = 'center'; ctx.fillText('z', 9 + z * 8, -17 - z * 14); ctx.globalAlpha = 1;
          }
        }
      } else {
        ctx.rotate(Math.atan2(ly, lx));
        for (let i = 3; i >= 0; i--) circle(-i * 6, motion ? Math.sin(t * 7 + i * 1.3 + c.phase) * 2 : 0, 8 - i * 1.1, i % 2 ? '#7a3550' : '#a14a68');
        circle(6, 0, 4.6, '#ffc0d0'); circle(6.5, 0, 3, '#32101c');
        for (let i = 0; i < 6; i++) { const a = i * 1.047; circle(6.5 + Math.cos(a) * 2.4, Math.sin(a) * 2.4, 0.7, '#ffffff'); }
        const clinging = c.state === 'attached' && !dizzy ? 'shut' : mood;
        eye(-1, -6.5, 3.8, 1, 0.2, clinging); eye(-0.5, 6, 2.9, 1, -0.2, clinging);
      }
      if (settings().highContrast) outline(0, 0, 17, '#fff');
      ctx.restore();
      if (c.elite) { outline(x, y, c.r + 9, '#ff5a3a', 2); poly('#ff5a3a', [x - 7, y - c.r - 14, x - 4, y - c.r - 22, x, y - c.r - 16, x + 4, y - c.r - 22, x + 7, y - c.r - 14]); }
      if (c.stun > 0) {
        for (let i = 0; i < 3; i++) { const a = (motion ? t * 4 : 0) + i * 2.09; sparkle(x + Math.cos(a) * 14, y - c.r - 10 + Math.sin(a) * 4, 3.5); }
      }
    }

    function drawPlayer(run, t) {
      const p = run.player, motion = !settings().reducedMotion;
      const walk = motion && p.moving ? Math.sin(p.step * 0.22) * 2 : 0;
      const hurt = p.invuln > 0.65;
      const scared = !hurt && (run.fuel / run.maxFuel < 0.25 || run.creatures.some(c => (c.type !== 'burrower' || c.state === 'up') && Math.abs(c.x - p.x) < 85 && Math.abs(c.y - p.y) < 85));
      const jitter = scared && motion ? Math.sin(t * 38) * 0.7 : 0;
      const px = p.x + jitter;
      ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 11, 11, 4.5, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = p.invuln > 0 && G.state === 'run' ? 0.7 : 1;
      // Little boots that actually step.
      circle(px - 4.5, p.y + 11 - Math.max(0, walk), 3, '#3a2418'); circle(px + 4.5, p.y + 11 - Math.max(0, -walk), 3, '#3a2418');
      poly('#b4553a', [px - 10, p.y + 10, px - 5, p.y - 6 + walk * 0.3, px + 5, p.y - 6 + walk * 0.3, px + 10, p.y + 10 + walk * 0.4]);
      const hy = p.y - 9 + walk * 0.5, back = p.faceX > 0.1 ? -1 : 1;
      // A floppy hood tip that trails behind.
      poly('#d0703f', [px - 5, hy - 6, px + back * 15, hy - 9 + walk * 1.6, px + 5, hy - 5]);
      circle(px + back * 15, hy - 9 + walk * 1.6, 2.2, '#f3d98b');
      circle(px, hy, 9, '#d0703f');
      const fx = px + p.faceX * 2.2, fy = hy + 1 + p.faceY * 1.4;
      circle(fx, fy, 6.4, '#f1d0a8');
      const mood = hurt ? 'dizzy' : blinking(t, 0.4) ? 'shut' : 'open';
      const big = scared ? 1.25 : 1;
      eye(fx - 2.7, fy - 1.2, 2.8 * big, p.faceX, p.faceY, mood, scared ? 0.34 : 0.55);
      eye(fx + 2.9, fy - 0.8, 2.3 * big, p.faceX, p.faceY, mood, scared ? 0.34 : 0.55);
      if (scared || hurt) { ctx.fillStyle = '#4a1f18'; ctx.beginPath(); ctx.ellipse(fx, fy + 3.6, 1.5, 1.9, 0, 0, TAU); ctx.fill(); }
      else { ctx.strokeStyle = '#4a1f18'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(fx, fy + 2.4, 1.9, 0.35, 2.8); ctx.stroke(); }
      if (scared) {
        const drip = motion ? (t * 1.4) % 1 : 0.3;
        circle(px - back * 10, hy - 4 + drip * 8, 1.8, '#9fdcff');
      }
      ctx.globalAlpha = 1;
      const side = p.faceX < -0.1 ? -1 : 1, lx = px + side * 13, ly = p.y + 3 + walk;
      ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(px + side * 5, p.y - 1); ctx.lineTo(lx, ly - 6); ctx.stroke();
      ctx.fillStyle = '#3a2a18'; ctx.fillRect(lx - 4, ly - 6, 8, 11);
      circle(lx, ly - 0.5, run.fuel > 0 ? 2.2 + run.mode * 0.9 : 1.2, run.fuel > 0 ? '#ffd76a' : '#8a4a30');
      if (settings().highContrast) outline(p.x, p.y, p.r + 8, '#fff', 2);
    }

    // ---------- lighting ----------
    function light(x, y, radius) {
      const s = view.zoom / 4;
      const sx = (x - cam.ox) * s + view.w / 8, sy = (y - cam.oy) * s + view.h / 8, r = radius * s;
      if (sx + r < 0 || sy + r < 0 || sx - r > lightCanvas.width || sy - r > lightCanvas.height || r < 0.5) return;
      lightCtx.drawImage(sprites.hole, sx - r, sy - r, r * 2, r * 2);
    }
    function glow(sprite, x, y, r) { ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2); }

    const STATIC_LIGHT = { piece: 88, torch: 76, lift: 78, stairs: 52, deepdoor: 86, spring: 62, echo: 58, fuel: 28, relic: 20, note: 16 };

    function drawDarkness(run, t, bounds) {
      const dark = run.fuel <= 0, hc = settings().highContrast;
      lightCtx.globalCompositeOperation = 'source-over';
      lightCtx.clearRect(0, 0, lightCanvas.width, lightCanvas.height);
      lightCtx.fillStyle = 'rgba(3,5,13,' + (hc ? 0.82 : dark ? 0.985 : 0.955) + ')';
      lightCtx.fillRect(0, 0, lightCanvas.width, lightCanvas.height);
      lightCtx.globalCompositeOperation = 'destination-out';
      const motion = !settings().reducedMotion;
      const flicker = motion ? 1 + Math.sin(t * 7.3) * 0.012 + Math.sin(t * 13.1) * 0.008 : 1;
      // The soft edge of the sprite means the drawn circle is a little larger than the true radius.
      light(run.player.x, run.player.y, run.radius * 1.16 * flicker);
      for (const it of run.world.items) {
        let r = STATIC_LIGHT[it.type];
        if (!r || it.gone || (it.hidden && !it.revealed) || !inBounds(it, bounds)) continue;
        if (it.emergency) r = 46;
        if (it.type === 'torch' && motion) r *= 1 + Math.sin(t * 9 + it.phase) * 0.04;
        light(it.x, it.y, r);
      }
      for (const d of run.world.decor) if (inBounds(d, bounds)) light(d.x, d.y, 26 * d.r);
      if (run.jar) light(run.jar.x, run.jar.y, 112 * Math.min(1, run.jar.t / 3));
      if (run.lure) light(run.lure.x, run.lure.y, run.lure.light);
      if (run.trail) for (let i = 0; i < run.trail.points.length; i += 3) light(run.trail.points[i].x, run.trail.points[i].y, 18);
      for (const r of FX.rings.items) if (r.on) light(r.x, r.y, r.radius * (r.t / r.life) * 0.9 * (1 - r.t / r.life) * 1.6);
      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      ctx.drawImage(lightCanvas, 0, 0, lightCanvas.width * 4, lightCanvas.height * 4);
    }

    const inBounds = (o, b) => o.x > b.x0 && o.x < b.x1 && o.y > b.y0 && o.y < b.y1;

    function worldTransform() {
      const k = view.dpr * view.zoom;
      ctx.setTransform(k, 0, 0, k, view.dpr * view.w / 2 - cam.ox * k, view.dpr * view.h / 2 - cam.oy * k);
    }

    function updateCamera(run, dt) {
      const p = run.player, motion = !settings().reducedMotion;
      const tx = p.x + (motion ? p.vx * 0.22 : 0), ty = p.y + (motion ? p.vy * 0.22 : 0);
      if (cam.snap) { cam.x = tx; cam.y = ty; cam.snap = false; }
      else { const k = 1 - Math.exp(-6 * dt); cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k; }
      const s = G.state === 'paused' || G.state === 'choice' ? 0 : G.shake;
      cam.ox = cam.x + (s ? (Math.random() - 0.5) * s : 0);
      cam.oy = cam.y + (s ? (Math.random() - 0.5) * s : 0);
    }

    function drawWorld(run, dt) {
      const t = G.time;
      updateCamera(run, dt);
      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      ctx.fillStyle = PALETTES[run.layer].void; ctx.fillRect(0, 0, view.w, view.h);
      const hw = view.w / 2 / view.zoom, hh = view.h / 2 / view.zoom;
      const bounds = { x0: cam.ox - hw - 120, y0: cam.oy - hh - 120, x1: cam.ox + hw + 120, y1: cam.oy + hh + 120 };
      worldTransform();
      const cwpx = CW * TS, chpx = CH * TS;
      let built = 0;
      for (let cy = Math.max(0, Math.floor((cam.oy - hh) / chpx)); cy <= Math.min(GR - 1, Math.floor((cam.oy + hh) / chpx)); cy++) {
        for (let cx = Math.max(0, Math.floor((cam.ox - hw) / cwpx)); cx <= Math.min(GC - 1, Math.floor((cam.ox + hw) / cwpx)); cx++) {
          const key = cy * GC + cx;
          let c = chunks.get(key);
          if (!c) { c = paintChunk(cx, cy); chunks.set(key, c); built++; }
          // A hair of overlap hides seams at fractional zoom.
          ctx.drawImage(c, cx * cwpx, cy * chpx, cwpx + 0.6, chpx + 0.6);
        }
      }

      for (const d of world.decor) if (inBounds(d, bounds)) drawDecor(d);
      if (run.trail) {
        ctx.fillStyle = '#a8ffcf';
        for (let i = 0; i < run.trail.points.length; i++) { const q = run.trail.points[i]; if (inBounds(q, bounds)) ctx.fillRect(q.x - 2.5, q.y - 2.5, 5, 5); }
      }
      for (const it of world.items) if (!it.gone && !(it.hidden && !it.revealed) && inBounds(it, bounds)) drawItem(it, t);
      if (run.lure) {
        circle(run.lure.x, run.lure.y, 7, '#ffd76a'); outline(run.lure.x, run.lure.y, 10 + (t * 30) % 26, 'rgba(255,220,130,0.55)');
        relicShape(ctx, 'bell', run.lure.x, run.lure.y - 12, 16);
      }
      for (const c of run.creatures) if (inBounds(c, bounds) && c.state !== 'attached') drawCreature(c, t);
      if (G.state !== 'dying' || run.timer > 1) drawPlayer(run, t);
      else { circle(run.player.x + 8, run.player.y + 10, 4 * run.timer, '#ffd76a'); }
      for (const c of run.creatures) if (c.state === 'attached') drawCreature(c, t);
      if (run.jar) { circle(run.jar.x, run.jar.y, 5, '#e2ffb0'); outline(run.jar.x, run.jar.y, 8, 'rgba(210,255,150,0.6)'); }

      for (const p of FX.particles.items) {
        if (!p.on) continue;
        ctx.globalAlpha = 1 - p.t / p.life; ctx.fillStyle = p.color; ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
      ctx.globalAlpha = 1;

      drawDarkness(run, t, bounds);

      // Warm additive glow.
      worldTransform();
      ctx.globalCompositeOperation = 'lighter';
      if (run.fuel > 0) glow(sprites.amber, run.player.x, run.player.y, run.radius * 0.95);
      for (const it of world.items) {
        if (it.gone || !inBounds(it, bounds)) continue;
        if (it.type === 'torch') glow(sprites.amber, it.x, it.y - 6, 70);
        else if (it.type === 'piece') glow(sprites.amber, it.x, it.y, 90);
        else if (it.type === 'echo' || it.type === 'spring') glow(sprites.blue, it.x, it.y, 55);
      }
      if (run.jar) glow(sprites.green, run.jar.x, run.jar.y, 85);
      ctx.globalCompositeOperation = 'source-over';

      drawPeekers(run, dt);
      drawOverlay(run, t, bounds);
      drawScreenEffects(run, t);
      return built;
    }

    function drawGhosts() {
      for (const g of FX.ghosts.items) {
        if (!g.on) continue;
        ctx.globalAlpha = (1 - g.t / g.life) * 0.85;
        ghostShape(g.x + (settings().reducedMotion ? 0 : Math.sin(g.t * 7) * 7), g.y, 1, '#eaf2ff');
      }
      ctx.globalAlpha = 1;
    }

    // Things that must stay readable even in darkness.
    function drawOverlay(run, t, bounds) {
      const p = run.player;
      for (const r of FX.rings.items) {
        if (!r.on) continue;
        const k = r.t / r.life;
        ctx.globalAlpha = (1 - k) * 0.65; outline(r.x, r.y, 8 + r.radius * (1 - (1 - k) * (1 - k)), r.color, 2.5);
      }
      ctx.globalAlpha = 1;
      for (const c of run.creatures) {
        if (!inBounds(c, bounds)) continue;
        const d = dist(c.x, c.y, p.x, p.y);
        if (d < run.radius * 0.85 || d > 330) continue;
        // Glinting eyes warn of what waits just outside the light.
        if (c.type === 'watcher') { const a = c.wake > 0.2 ? 1 : 0.45; ctx.globalAlpha = a; circle(c.x - 3.8, c.y - 11, c.wake > 0.2 ? 2.6 : 1.7, '#ff6a3a'); circle(c.x + 4.2, c.y - 10.5, c.wake > 0.2 ? 1.9 : 1.3, '#ff6a3a'); ctx.globalAlpha = 1; }
        else if (c.type === 'leech') { ctx.globalAlpha = 0.4; circle(c.x, c.y, 2, '#ff8ab0'); ctx.globalAlpha = 1; }
        else if (c.elite) { ctx.globalAlpha = 0.7; outline(c.x, c.y, c.r + 7, '#ff5a3a'); ctx.globalAlpha = 1; }
      }
      if (G.state !== 'dying') drawGhosts();
      for (const w of FX.warnings.items) {
        if (!w.on) continue;
        const k = w.t / w.life;
        ctx.globalAlpha = 0.25; circle(w.x, w.y, w.radius * k, '#ff5a2a'); ctx.globalAlpha = 1;
        ctx.setLineDash([7, 5]); outline(w.x, w.y, w.radius, '#ffb090', 2.5); ctx.setLineDash([]);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 22px Georgia'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', w.x, w.y);
      }
      // Faint glints for hidden things, only in gentle light that almost reaches them.
      if (run.mode === 1 && run.fuel > 0) {
        for (const it of world.items) {
          if (it.hidden && !it.revealed && !it.gone && dist(it.x, it.y, p.x, p.y) < run.radius * 1.1 && Math.sin(t * 2.2 + it.x) > 0.6) { ctx.globalAlpha = 0.5; circle(it.x, it.y, 1.6, '#fff6c8'); ctx.globalAlpha = 1; }
        }
      }
      // A far-off twinkle calls you toward a Lamp Piece.
      for (const it of world.items) {
        if (it.type !== 'piece' || it.gone || dist(it.x, it.y, p.x, p.y) < run.radius * 0.85 || !inBounds(it, bounds)) continue;
        sparkle(it.x, it.y, 4 + (settings().reducedMotion ? 1 : Math.sin(t * 4) * 2));
      }
      if (run.target && G.state === 'run') {
        const o = run.target;
        poly('#ffe9a8', [o.x - 6, o.y - 30, o.x + 6, o.y - 30, o.x, o.y - 22]);
      }
      if (run.liftTimer > 0) {
        const total = run.tutorial ? 1.2 : CONFIG.layers[run.layer].liftTime;
        ctx.strokeStyle = '#ffd36b'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(run.lift.x, run.lift.y, 40, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - run.liftTimer / total)); ctx.stroke();
        ctx.setLineDash([4, 10]); outline(run.lift.x, run.lift.y, CONFIG.liftRange, 'rgba(255,215,110,0.45)'); ctx.setLineDash([]);
      }
      const scale = settings().textSize;
      ctx.font = 'bold ' + Math.round(12 * scale) + 'px Georgia'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      for (const f of FX.texts.items) {
        if (!f.on) continue;
        ctx.globalAlpha = Math.min(1, (1 - f.t / f.life) * 2);
        ctx.strokeText(f.text, f.x, f.y); ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
      }
      ctx.globalAlpha = 1;
      if (G.debug) {
        ctx.lineWidth = 1;
        outline(p.x, p.y, p.r, '#0f0', 1);
        for (const c of run.creatures) {
          if (!inBounds(c, bounds)) continue;
          outline(c.x, c.y, c.r, '#f0f', 1);
          ctx.fillStyle = '#f9f'; ctx.font = '9px monospace'; ctx.fillText(c.type + ':' + (c.stun > 0 ? 'stun' : c.state) + ' hp' + c.hp, c.x, c.y + c.r + 9);
        }
        for (const it of world.items) if (inBounds(it, bounds)) { ctx.strokeStyle = '#0ff'; ctx.strokeRect(it.x - 8, it.y - 8, 16, 16); }
      }
    }

    function arrowToward(run, target, color, radius, label, nearest) {
      const p = run.player;
      if (dist(p.x, p.y, target.x, target.y) < (nearest === undefined ? 90 : nearest)) return;
      const a = Math.atan2(target.y - p.y, target.x - p.x);
      const sx = view.w / 2 + (p.x - cam.ox) * view.zoom + Math.cos(a) * radius, sy = view.h / 2 + (p.y - cam.oy) * view.zoom + Math.sin(a) * radius;
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(a);
      ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.fillStyle = color;
      ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-7, -8); ctx.lineTo(-3, 0); ctx.lineTo(-7, 8); ctx.closePath(); ctx.stroke(); ctx.fill();
      ctx.restore();
      if (label) {
        ctx.font = 'bold 11px Georgia'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.strokeText(label, sx, sy + 20);
        ctx.fillStyle = color; ctx.fillText(label, sx, sy + 20);
      }
    }

    function nearestOf(run, test) {
      let best = null, bd = Infinity;
      for (const it of world.items) {
        if (it.gone || !test(it)) continue;
        const d = dist(run.player.x, run.player.y, it.x, it.y);
        if (d < bd) { bd = d; best = it; }
      }
      return best;
    }

    function drawScreenEffects(run, t) {
      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      const p = run.player, motion = !settings().reducedMotion;
      if (G.state === 'run') {
        const goal = run.goal, reach = Math.max(1, view.zoom * 0.75);
        const guiding = settings().guide && goal && goal.target;
        if (guiding && dist(p.x, p.y, goal.target.x, goal.target.y) > 70) {
          const aim = dist(p.x, p.y, goal.way.x, goal.way.y) > 26 ? goal.way : goal.target;
          const pulse = motion ? Math.sin(t * 5) * 4 : 0;
          arrowToward(run, aim, '#ffd84a', 56 * reach + pulse, goal.label, 0);
        }
        // The compass and low fuel also point home, when the gold arrow is not already doing so.
        if (!(guiding && goal.label === 'LIFT') && (Inventory.has(run, 'compass') || run.fuel / run.maxFuel < 0.25)) {
          const lift = nearestOf(run, it => it.type === 'lift');
          if (lift) arrowToward(run, lift, '#ece3cb', 92 * reach, 'home');
        }
      }
      // Slow, gentle edge tint for low fuel or health. Never flashes.
      const hurt = 1 - clamp(p.hp / (p.maxHp * 0.5), 0, 1);
      const low = 1 - clamp(run.fuel / (run.maxFuel * 0.15), 0, 1);
      const amount = Math.max(hurt, low * (0.7 + (motion ? Math.sin(t * 3.4) * 0.2 : 0)), p.invuln > 0.7 ? 0.8 : 0);
      if (amount > 0.02) { ctx.globalAlpha = clamp(amount, 0, 1) * 0.8; ctx.drawImage(sprites.red, 0, 0, view.w, view.h); ctx.globalAlpha = 1; }
      if (G.state === 'dying') { ctx.fillStyle = 'rgba(0,0,0,' + clamp(1 - run.timer / 1.6, 0, 0.9) + ')'; ctx.fillRect(0, 0, view.w, view.h); worldTransform(); drawGhosts(); }
      if (G.state === 'ascending') drawAscent(run, t);
      if (G.state === 'winning' || (G.state === 'end' && Save.data.won && run.winStage === 3)) drawWin(run, t);
    }

    // The ending: the eyes look out, the door slams, the pieces lock it, and it snores.
    function drawWin(run, t) {
      const motion = !settings().reducedMotion, total = motion ? 7 : 3;
      const k = G.state === 'end' ? 1 : clamp(1 - run.timer / total, 0, 1);
      const phase = (a, b) => clamp((k - a) / (b - a), 0, 1);
      const w = view.w, h = view.h, cx = w / 2, cy = h * 0.47, s = Math.min(w * 0.36, h * 0.28);
      ctx.fillStyle = 'rgba(5,4,12,' + phase(0, 0.08) + ')'; ctx.fillRect(0, 0, w, h);
      if (k < 0.05) return;
      const arch = () => { ctx.beginPath(); ctx.moveTo(cx - s, cy + s); ctx.lineTo(cx - s, cy - s * 0.2); ctx.arc(cx, cy - s * 0.2, s, Math.PI, 0); ctx.lineTo(cx + s, cy + s); ctx.closePath(); };
      ctx.save(); arch(); ctx.clip();
      ctx.fillStyle = '#0b0616'; ctx.fillRect(cx - s, cy - s * 1.3, s * 2, s * 2.4);
      const look = motion ? Math.sin(t * 5) * 0.4 : 0;
      for (const [dx, r] of [[-0.38, 0.27], [0.4, 0.2]]) {
        circle(cx + dx * s, cy - s * 0.2, r * s, '#e9f59a');
        circle(cx + (dx + look * r) * s, cy - s * 0.2, r * s * 0.35, '#101408');
      }
      // Two heavy doors slide shut.
      const shut = phase(0.18, 0.31), gap = s * (1 - shut * shut);
      for (const side of [-1, 1]) {
        const x0 = side < 0 ? cx - s - gap : cx + gap;
        ctx.fillStyle = '#3a2d58'; ctx.fillRect(x0, cy - s * 1.3, s, s * 2.4);
        ctx.fillStyle = '#4c3b72'; for (let i = 0; i < 4; i++) ctx.fillRect(x0 + s * 0.1, cy - s * 0.9 + i * s * 0.5, s * 0.8, s * 0.1);
      }
      ctx.restore();
      arch(); ctx.strokeStyle = '#8f76c8'; ctx.lineWidth = 7; ctx.stroke();
      // The three pieces fly in and lock the door.
      for (let i = 0; i < 3; i++) {
        const f = phase(0.36 + i * 0.07, 0.46 + i * 0.07);
        if (!f) continue;
        const a = -Math.PI / 2 + i * 2.094, tx = cx + Math.cos(a) * s * 0.22, ty = cy + s * 0.1 + Math.sin(a) * s * 0.22;
        const x = lerp(cx + (i - 1) * w * 0.5, tx, f), y = lerp(h + 40, ty, f), r = s * 0.16;
        poly('#ffc531', [x, y - r, x + r, y, x, y + r, x - r, y]); sparkle(x + r * 0.4, y - r * 0.5, r * 0.45);
      }
      ctx.globalCompositeOperation = 'lighter';
      if (k > 0.6) glow(sprites.amber, cx, cy + s * 0.1, s * (1.2 + phase(0.6, 0.8)));
      ctx.globalCompositeOperation = 'source-over';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (k > 0.55) {
        for (let i = 0; i < 4; i++) {
          const z = motion ? (t * 0.4 + i * 0.25) % 1 : i * 0.25;
          ctx.globalAlpha = 1 - z; ctx.fillStyle = '#e6dcff'; ctx.font = 'bold ' + Math.round(s * (0.14 + z * 0.2)) + 'px Georgia';
          ctx.fillText('Z', cx + s * (0.7 + z * 0.7), cy - s * (0.4 + z));
        }
        ctx.globalAlpha = 1;
      }
      const size = Math.round(Math.min(34, w / 15));
      ctx.font = 'bold ' + size + 'px Georgia'; ctx.fillStyle = '#ffe27a';
      ctx.fillText(k < 0.31 ? 'Uh oh... it is awake!' : k < 0.74 ? 'SLAM!' : 'YOU SAVED THE VILLAGE!', cx, cy + s + size * 1.5);
      if (motion && k > 0.74) {
        for (let i = 0; i < 24; i++) sparkle((i * 137 + t * 20) % w, (i * 89 + t * (50 + i * 3)) % h, 3 + (i % 3) * 2);
      }
    }

    function drawAscent(run, t) {
      const total = settings().reducedMotion ? 1.1 : 2.4, k = 1 - clamp(run.timer / total, 0, 1);
      ctx.fillStyle = 'rgba(5,6,12,' + clamp(k * 4, 0, 1) + ')'; ctx.fillRect(0, 0, view.w, view.h);
      if (k < 0.2) return;
      const cx = view.w / 2, half = Math.min(150, view.w * 0.35);
      if (!settings().reducedMotion) {
        ctx.fillStyle = '#4a3828';
        for (let i = -1; i < view.h / 64 + 1; i++) {
          const y = i * 64 + (t * 420) % 64;
          ctx.fillRect(cx - half - 26, y, 22, 40); ctx.fillRect(cx + half + 4, y, 22, 40);
        }
      }
      ctx.globalCompositeOperation = 'lighter';
      glow(sprites.amber, cx, view.h * 0.55, half * 2.2);
      glow(sprites.blue, cx, -40 + k * 120, view.h * 0.7 * k);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#5a4028'; ctx.fillRect(cx - 50, view.h * 0.6, 100, 14);
      ctx.strokeStyle = '#d6c29a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx - 46, view.h * 0.6); ctx.lineTo(cx, 0); ctx.lineTo(cx + 46, view.h * 0.6); ctx.stroke();
      circle(cx, view.h * 0.55, 9, '#ffd76a'); poly('#b4553a', [cx - 22, view.h * 0.6, cx - 14, view.h * 0.54, cx - 6, view.h * 0.6]);
      ctx.fillStyle = '#f3d98b'; ctx.font = '22px Georgia'; ctx.textAlign = 'center';
      ctx.fillText('Rising to the surface', cx, view.h * 0.76);
    }

    // ---------- minimap ----------
    function minimap(canvasEl, run) {
      const g = canvasEl.getContext('2d');
      g.clearRect(0, 0, 150, 150);
      const w = run.world, sx = 146 / (World.W * TS), ox = 2, oy = (150 - World.H * TS * sx) / 2;
      const mx = v => ox + v * sx, my = v => oy + v * sx;
      const center = r => [mx((r.centerX + 0.5) * TS), my((r.centerY + 0.5) * TS)];
      for (const l of w.links) {
        const a = w.rooms[l.a], b = w.rooms[l.b];
        if (!a.discovered && !b.discovered) continue;
        if (l.type === 'secret') continue;
        const [ax, ay] = center(a), [bx, by] = center(b);
        // Unexplored neighbours show only as a short stub.
        const from = a.discovered ? [ax, ay] : [bx, by], to = a.discovered ? [bx, by] : [ax, ay];
        const k = a.discovered && b.discovered ? 1 : 0.6;
        g.strokeStyle = l.type === 'open' ? '#8a7a5a' : '#d0603f'; g.lineWidth = 3; g.setLineDash(l.type === 'open' ? [] : [2, 2]);
        g.beginPath(); g.moveTo(from[0], from[1]); g.lineTo(from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k); g.stroke(); g.setLineDash([]);
      }
      const here = World.roomAt(w, run.player.x, run.player.y);
      for (const r of w.rooms) {
        if (!r.discovered) continue;
        g.fillStyle = r === here ? '#6a5a3c' : '#3d3648';
        g.strokeStyle = r.role === 'secret' ? '#f3d98b' : '#a89268'; g.lineWidth = 1.2;
        g.fillRect(mx(r.x0 * TS), my(r.y0 * TS), (r.x1 - r.x0 + 1) * TS * sx, (r.y1 - r.y0 + 1) * TS * sx);
        g.strokeRect(mx(r.x0 * TS), my(r.y0 * TS), (r.x1 - r.x0 + 1) * TS * sx, (r.y1 - r.y0 + 1) * TS * sx);
      }
      const mark = (it, color, shape) => {
        const x = mx(it.x), y = my(it.y);
        g.fillStyle = color; g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath();
        if (shape === 'diamond') { g.moveTo(x, y - 7); g.lineTo(x + 6, y); g.lineTo(x, y + 7); g.lineTo(x - 6, y); }
        else if (shape === 'star') { for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? 3.5 : 9; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } }
        else if (shape === 'down') { g.moveTo(x - 6, y - 5); g.lineTo(x + 6, y - 5); g.lineTo(x, y + 7); }
        else { g.rect(x - 2, y - 7, 4, 14); g.rect(x - 6, y - 3, 12, 4); }
        g.closePath(); g.stroke(); g.fill();
      };
      for (const it of w.items) {
        if (it.type === 'lift' && it.known) mark(it, '#ffd36b', 'diamond');
        else if ((it.type === 'stairs' || it.type === 'deepdoor') && it.known) mark(it, '#c9a8ff', 'down');
        else if (it.type === 'echo' && !it.gone) mark(it, '#8fd0ff', 'cross');
      }
      for (const it of w.items) if (it.type === 'piece' && !it.gone) mark(it, '#ffe23a', 'star'); // drawn last, on top
      g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath(); g.arc(mx(run.player.x), my(run.player.y), 3.5, 0, TAU); g.stroke(); g.fill();
    }

    return {
      view, init, resize, setWorld, invalidate, icon, minimap, lowerQuality,
      get context() { return ctx; },
      glowSprite: name => sprites[name],
      chunkCount: () => chunks.size,
      draw(dt) {
        if (G.run && G.state !== 'title' && G.state !== 'village') drawWorld(G.run, dt);
        else Village.draw(ctx, view, G.time);
      }
    };
  })();

  // === 15. VILLAGE ==========================================================
  // The surface scene is drawn from save data, so every upgrade and discovery
  // visibly repairs and repopulates it.
  const Village = (function () {
    const TAU = Math.PI * 2;
    const LANDSCAPE = { well: [0.5, 0.6], workshop: [0.18, 0.47], archive: [0.5, 0.3], bench: [0.82, 0.47], campfire: [0.27, 0.76], board: [0.73, 0.76] };
    const PORTRAIT = { archive: [0.5, 0.24], workshop: [0.25, 0.4], bench: [0.75, 0.4], well: [0.5, 0.57], campfire: [0.25, 0.73], board: [0.75, 0.73] };
    const stars = (function () { const r = makeRng(77); return Array.from({ length: 70 }, () => [r(), r() * 0.34, r.range(0.5, 1.6), r.range(0, 6)]); })();

    function layout(w, h) {
      const portrait = h > w;
      const s = portrait ? clamp(Math.min(w / 400, h / 760), 0.65, 1.35) : clamp(Math.min(w / 900, h / 540), 0.6, 1.5);
      const src = portrait ? PORTRAIT : LANDSCAPE, spots = {};
      for (const k of Object.keys(src)) spots[k] = { x: src[k][0] * w, y: src[k][1] * h };
      return { s, spots, portrait };
    }

    function restoration() {
      const d = Save.data, u = d.upgrades;
      const points = Object.keys(u).reduce((n, k) => n + u[k], 0) + Math.min(4, Math.floor(Object.keys(d.lore).length / 2)) +
        Math.min(3, Math.floor(Object.keys(d.relics).length / 2)) + (d.stats.escapes ? 1 : 0) + (d.stats.echoesRecovered ? 1 : 0) +
        (d.stats.layer1 ? 1 : 0) + (d.stats.layer2 ? 1 : 0);
      return { points, max: 28 };
    }

    function npcs() {
      const d = Save.data, u = d.upgrades, list = [];
      if (u.reservoir + u.lens + u.wick > 0) list.push('marra');
      if (Object.keys(d.lore).length >= 3) list.push('fen');
      if (d.stats.escapes > 0) list.push('pip');
      return list;
    }

    function draw(ctx, view, t) {
      const w = view.w, h = view.h, { s, spots, portrait } = layout(w, h);
      const d = Save.data, u = d.upgrades, R = restoration().points, motion = !settings().reducedMotion;
      const circle = (x, y, r, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); };
      const poly = (c, pts) => { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]); ctx.closePath(); ctx.fill(); };
      const rect = (x, y, rw, rh, c) => { ctx.fillStyle = c; ctx.fillRect(x, y, rw, rh); };
      const glow = (name, x, y, r) => { ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(Render.glowSprite(name), x - r, y - r, r * 2, r * 2); ctx.globalCompositeOperation = 'source-over'; };

      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#050816'); sky.addColorStop(0.35, '#141a38'); sky.addColorStop(0.4, '#10152a'); sky.addColorStop(1, '#0b0d17');
      rect(0, 0, w, h, sky);
      for (const st of stars) { ctx.globalAlpha = 0.5 + (motion ? Math.sin(t * 0.8 + st[3]) * 0.25 : 0); circle(st[0] * w, st[1] * h, st[2], '#dfe8ff'); }
      ctx.globalAlpha = 1;
      // A grinning moon and a few bats.
      const mx = w * 0.84, my = h * 0.13;
      circle(mx, my, 22 * s, '#e8e2c8'); circle(mx - 8 * s, my + 8 * s, 4 * s, '#d3ccae'); circle(mx + 11 * s, my - 10 * s, 3 * s, '#d3ccae');
      const wink = motion && t % 5 < 0.5;
      circle(mx - 7 * s, my - 5 * s, 4 * s, '#232648');
      if (wink) rect(mx + 4 * s, my - 5 * s, 9 * s, 2 * s, '#232648'); else circle(mx + 8 * s, my - 5 * s, 2.8 * s, '#232648');
      ctx.strokeStyle = '#232648'; ctx.lineWidth = 2.2 * s; ctx.beginPath(); ctx.arc(mx + s, my + 2 * s, 10 * s, 0.25, 2.9); ctx.stroke();
      poly('#fffdf0', [mx - 3 * s, my + 11.5 * s, mx + 2 * s, my + 12 * s, mx - s, my + 17 * s]);
      for (let i = 0; i < 4; i++) {
        const k = ((motion ? t * (0.025 + i * 0.008) : 0) + i * 0.27) % 1;
        const bx = k * (w + 120) - 60, by = h * (0.06 + i * 0.035) + (motion ? Math.sin(t * 2 + i * 2) * 12 : 0), flap = motion ? Math.sin(t * 11 + i) * 6 : 3;
        const bs = s * (0.8 + (i % 2) * 0.35);
        poly('#05060e', [bx, by, bx - 15 * bs, by - flap * bs, bx - 9 * bs, by + 4 * bs, bx - 4 * bs, by + 2 * bs, bx, by + 6 * bs, bx + 4 * bs, by + 2 * bs, bx + 9 * bs, by + 4 * bs, bx + 15 * bs, by - flap * bs]);
        circle(bx - 2 * bs, by + bs, 1.2 * bs, '#ffd23a'); circle(bx + 2 * bs, by + bs, 1.2 * bs, '#ffd23a');
      }
      const horizon = h * (portrait ? 0.19 : 0.28);
      poly('#10172a', [0, horizon + 40, w * 0.2, horizon - 20 * s, w * 0.38, horizon + 24, w * 0.66, horizon - 34 * s, w, horizon + 20, w, h, 0, h]);
      poly('#171b24', [0, horizon + 66, w * 0.3, horizon + 30, w * 0.62, horizon + 58, w, horizon + 34, w, h, 0, h]);

      // Paths open outward from the well as the village recovers.
      ctx.lineCap = 'round';
      const order = ['workshop', 'bench', 'campfire', 'board', 'archive'];
      order.forEach((name, i) => {
        const a = spots.well, b = spots[name], open = R >= i * 2;
        ctx.strokeStyle = open ? '#4a3d30' : '#241f1e'; ctx.lineWidth = (open ? 16 : 9) * s; ctx.setLineDash(open ? [] : [3, 16]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y + 10 * s); ctx.quadraticCurveTo((a.x + b.x) / 2, Math.max(a.y, b.y) + 22 * s, b.x, b.y + 6 * s); ctx.stroke();
      });
      ctx.setLineDash([]);

      function house(p, level, roof, kind) {
        const x = p.x, y = p.y, hw = 48 * s, hh = 46 * s;
        rect(x - hw, y - hh, hw * 2, hh, level ? '#5a4a3a' : '#38302c');
        ctx.strokeStyle = '#241a14'; ctx.lineWidth = 2; ctx.strokeRect(x - hw, y - hh, hw * 2, hh);
        if (level > 0) poly(roof, [x - hw - 10 * s, y - hh, x, y - hh - 38 * s, x + hw + 10 * s, y - hh]);
        else {
          poly('#33262a', [x - hw - 10 * s, y - hh, x - 12 * s, y - hh - 30 * s, x - 4 * s, y - hh - 12 * s, x + 12 * s, y - hh - 24 * s, x + hw + 10 * s, y - hh]);
          ctx.strokeStyle = '#6a5440'; ctx.lineWidth = 3 * s; ctx.beginPath(); ctx.moveTo(x - 4 * s, y - hh - 30 * s); ctx.lineTo(x + 16 * s, y - hh - 4 * s); ctx.stroke();
        }
        rect(x - 9 * s, y - 26 * s, 18 * s, 26 * s, '#251a12');
        [-31, 31].forEach((off, i) => {
          const lit = level > i || kind === 'archive' && level > 0;
          rect(x + off * s - 9 * s, y - 32 * s, 18 * s, 15 * s, lit ? '#ffcf6a' : '#161320');
          if (lit) glow('amber', x + off * s, y - 25 * s, 34 * s);
          else if (!level) { ctx.strokeStyle = '#6a5440'; ctx.lineWidth = 2.5 * s; ctx.beginPath(); ctx.moveTo(x + off * s - 11 * s, y - 34 * s); ctx.lineTo(x + off * s + 11 * s, y - 16 * s); ctx.stroke(); }
        });
        if (level >= 3) { rect(x + hw - 2 * s, y - hh - 46 * s, 2.5 * s, 40 * s, '#8a6a3a'); poly('#d6a14a', [x + hw, y - hh - 46 * s, x + hw + 24 * s, y - hh - 40 * s, x + hw, y - hh - 32 * s]); }
        if (kind === 'workshop') { circle(x, y - hh - 8 * s, 7 * s, level ? '#ffd76a' : '#4a3c28'); }
        if (kind === 'bench') { rect(x - 8 * s, y - hh - 12 * s, 16 * s, 4 * s, '#c9a06a'); rect(x - 2 * s, y - hh - 16 * s, 4 * s, 12 * s, '#c9a06a'); }
        if (kind === 'archive') { for (let i = 0; i < 4; i++) rect(x - 11 * s + i * 6 * s, y - hh - 14 * s, 4 * s, 11 * s, i < level + 1 ? '#8fc4d8' : '#3a3444'); }
      }

      const archiveLevel = Math.min(3, Math.floor(Object.keys(d.lore).length / 3));
      house(spots.archive, archiveLevel, '#38566a', 'archive');
      house(spots.workshop, Math.ceil((u.reservoir + u.lens + u.wick) / 3), '#8a4a30', 'workshop');
      house(spots.bench, Math.ceil((u.satchel + u.boots + u.kit) / 3), '#4f6a3a', 'bench');

      // The mine well, glowing from below.
      const well = spots.well, pulse = motion ? Math.sin(t * 1.3) * 0.5 + 0.5 : 0.5;
      glow('amber', well.x, well.y - 8 * s, (88 + pulse * 22) * s);
      if (d.lore.recognise || d.stats.layer1) glow('blue', well.x, well.y - 16 * s, (60 + pulse * 30) * s);
      ctx.fillStyle = '#54505e'; ctx.beginPath(); ctx.ellipse(well.x, well.y, 44 * s, 20 * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffb85a'; ctx.beginPath(); ctx.ellipse(well.x, well.y - 3 * s, 31 * s, 12 * s, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2a1408'; ctx.beginPath(); ctx.ellipse(well.x, well.y - 1 * s, 24 * s, 8 * s, 0, 0, TAU); ctx.fill();
      rect(well.x - 38 * s, well.y - 58 * s, 6 * s, 58 * s, '#6a4a2a'); rect(well.x + 32 * s, well.y - 58 * s, 6 * s, 58 * s, '#6a4a2a');
      poly('#7a5530', [well.x - 50 * s, well.y - 54 * s, well.x, well.y - 80 * s, well.x + 50 * s, well.y - 54 * s]);
      rect(well.x - 1, well.y - 56 * s, 2, 40 * s, '#c9b08a');
      // Something peers up out of the well.
      const peek = (t % 7) / 7;
      if (!motion || (peek > 0.15 && peek < 0.75 && !(peek > 0.45 && peek < 0.48))) {
        const dx = motion && peek > 0.55 ? 6 * s : 0;
        circle(well.x - 7 * s + dx, well.y - s, 4.2 * s, '#e9f59a'); circle(well.x + 6 * s + dx, well.y, 3.2 * s, '#e9f59a');
        circle(well.x - 7 * s + dx * 1.3, well.y - 2 * s, 1.7 * s, '#101408'); circle(well.x + 6 * s + dx * 1.3, well.y - s, 1.4 * s, '#101408');
      }

      // Campfire.
      const f = spots.campfire, fl = motion ? Math.sin(t * 9) * 3 + Math.sin(t * 15) * 2 : 0;
      glow('amber', f.x, f.y - 10 * s, 80 * s);
      ctx.strokeStyle = '#5a3a22'; ctx.lineWidth = 7 * s; ctx.beginPath(); ctx.moveTo(f.x - 22 * s, f.y + 2 * s); ctx.lineTo(f.x + 18 * s, f.y - 8 * s); ctx.moveTo(f.x + 22 * s, f.y + 2 * s); ctx.lineTo(f.x - 18 * s, f.y - 8 * s); ctx.stroke();
      poly('#ff7a22', [f.x - 15 * s, f.y - 4 * s, f.x - 4 * s, f.y - (22 + fl) * s, f.x, f.y - 14 * s, f.x + 6 * s, f.y - (32 - fl) * s, f.x + 15 * s, f.y - 4 * s]);
      poly('#ffd76a', [f.x - 7 * s, f.y - 4 * s, f.x + 1 * s, f.y - (20 + fl * 0.6) * s, f.x + 8 * s, f.y - 4 * s]);
      circle(f.x - 3 * s, f.y - 10 * s, 1.8 * s, '#3a1204'); circle(f.x + 4 * s, f.y - 10 * s, 1.8 * s, '#3a1204');

      // Notice board with a page for each discovery.
      const b = spots.board;
      rect(b.x - 32 * s, b.y - 40 * s, 5 * s, 44 * s, '#5a3f26'); rect(b.x + 27 * s, b.y - 40 * s, 5 * s, 44 * s, '#5a3f26');
      rect(b.x - 38 * s, b.y - 48 * s, 76 * s, 36 * s, '#7a5a36');
      const pages = clamp(1 + Object.keys(d.lore).length, 1, 10);
      for (let i = 0; i < pages; i++) rect(b.x - 33 * s + (i % 5) * 14 * s, b.y - 44 * s + Math.floor(i / 5) * 15 * s, 10 * s, 12 * s, i ? '#d8c9a0' : '#ffe9a8');

      function person(x, y, color, tall) {
        const bob = motion ? Math.sin(t * 2 + x) * 1.2 * s : 0;
        poly(color, [x - 9 * s, y, x - 4 * s, y - 18 * s * tall + bob, x + 4 * s, y - 18 * s * tall + bob, x + 9 * s, y]);
        circle(x, y - 23 * s * tall + bob, 6.5 * s * (tall < 0.9 ? 0.9 : 1), '#e8c39a');
        const ey = y - 24 * s * tall + bob;
        circle(x - 2.6 * s, ey, 2.4 * s, '#ffffff'); circle(x + 2.8 * s, ey, 1.9 * s, '#ffffff');
        circle(x - 2.4 * s, ey, 1.1 * s, '#150f18'); circle(x + 2.8 * s, ey, 0.9 * s, '#150f18');
      }
      const present = npcs();
      if (present.includes('marra')) person(spots.workshop.x + 66 * s, spots.workshop.y + 10 * s, '#a0522d', 1);
      if (present.includes('fen')) person(spots.archive.x - 70 * s, spots.archive.y + 8 * s, '#4a6a8a', 1.1);
      if (present.includes('pip')) person(spots.campfire.x + 40 * s, spots.campfire.y + 6 * s, '#5a8a4a', 0.75);

      // Fireworks once the Big Door is shut.
      if (d.won && motion) {
        for (let i = 0; i < 4; i++) {
          const k = (t * 0.45 + i * 0.27) % 1, fx = w * (0.14 + i * 0.24), fy = h * (0.14 + (i % 2) * 0.07);
          ctx.globalAlpha = 1 - k;
          for (let j = 0; j < 14; j++) { const a = j * 0.449; circle(fx + Math.cos(a) * k * 70 * s, fy + Math.sin(a) * k * 70 * s + k * k * 26 * s, 3 * s, ['#ffd76a', '#ff9ab0', '#a8d8ff', '#c8f28a'][i]); }
          ctx.globalAlpha = 1;
        }
      }

      // Decorations grow with restoration.
      const r = makeRng(5);
      const posts = Math.min(8, Math.floor(R / 2));
      for (let i = 0; i < posts; i++) {
        const x = (i % 2 ? 0.06 + i * 0.045 : 0.94 - i * 0.045) * w, y = h * (0.62 + (i % 3) * 0.1);
        rect(x - 1.5 * s, y - 28 * s, 3 * s, 28 * s, '#5a4a36'); circle(x, y - 31 * s, 4.5 * s, '#ffd76a'); glow('amber', x, y - 31 * s, 30 * s);
      }
      if (R >= 5) for (let i = 0; i < Math.min(60, R * 3); i++) {
        const x = r() * w, y = h * (0.66 + r() * 0.3);
        circle(x, y, 2.2 * s, r.pick(['#ff9ab0', '#ffe27a', '#a8d8ff', '#c8f28a']));
        rect(x - 0.5, y + 2 * s, 1, 5 * s, '#4a6a3a');
      }
      if (R >= 3) {
        const a = spots.workshop, c = spots.bench, y0 = Math.min(a.y, c.y) - 100 * s;
        ctx.strokeStyle = '#4a3a2a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(a.x, a.y - 84 * s); ctx.quadraticCurveTo(w / 2, y0 + 44 * s, c.x, c.y - 84 * s); ctx.stroke();
        for (let i = 1; i < 10; i++) {
          const k = i / 10, x = (1 - k) * (1 - k) * a.x + 2 * (1 - k) * k * (w / 2) + k * k * c.x, y = (1 - k) * (1 - k) * (a.y - 84 * s) + 2 * (1 - k) * k * (y0 + 44 * s) + k * k * (c.y - 84 * s);
          circle(x, y + 4 * s, 3 * s, ['#ffd76a', '#ff9a6a', '#c8f28a'][i % 3]);
        }
      }
    }

    return { layout, draw, restoration, npcs };
  })();

  // === 17. UI ===============================================================
  const UI = (function () {
    const el = {};
    const IDS = ['hud', 'touch', 'hudDepth', 'hudLayer', 'hpFill', 'hpText', 'fuelRing', 'fuelPct', 'modeLabel', 'fuelWarn', 'carried', 'carriedBox',
      'btnPause', 'minimap', 'prompt', 'combos', 'inventory', 'hint', 'banner', 'toasts', 'loreCard', 'loreTitle', 'loreText', 'loreQuestion', 'loreClose',
      'title', 'village', 'hotspots', 'goalBar', 'goalStars', 'goalText', 'titleGoal', 'villageGoal', 'speech', 'purse', 'purseValue', 'modal', 'panel', 'panelTitle', 'panelBody', 'panelButtons', 'fade', 'debug', 'tFlare'];
    const RING = 2 * Math.PI * 27;
    const cache = {};
    let handlers = {}, escapeHandler = null;
    let hintTime = 0, bannerTime = 0, loreTime = 0, speechTime = 0, mapTime = 0, focusTimer = 0, speaker = 0;

    // Only touch the DOM when a value actually changes.
    function put(key, value, apply) { if (cache[key] !== value) { cache[key] = value; apply(value); } }
    const coin = n => '<span class="coin"></span>' + n;

    // ---------- dialogs ----------
    function modal(title, html, buttons, options) {
      const o = options || {};
      handlers = {};
      el.panelTitle.textContent = title;
      el.panelBody.innerHTML = html;
      el.panelBody.scrollTop = 0;
      el.panelButtons.innerHTML = '';
      buttons.forEach(b => {
        const btn = document.createElement('button');
        btn.textContent = b.label;
        if (b.primary) btn.className = 'primary';
        if (b.danger) btn.className = 'danger';
        btn.addEventListener('click', () => { Sound.play('click'); b.run(); });
        el.panelButtons.appendChild(btn);
      });
      el.modal.hidden = false;
      escapeHandler = o.escape || (buttons.length ? buttons[buttons.length - 1].run : closeModal);
      // A short delay stops the key that opened the dialog from also pressing a button.
      clearTimeout(focusTimer);
      focusTimer = setTimeout(() => { const first = el.panelButtons.querySelector('button'); if (first && !el.modal.hidden) first.focus({ preventScroll: true }); }, o.focusDelay || 380);
    }
    /** Re-render a panel in place without losing the scroll position. */
    function refresh(builder) { const top = el.panelBody.scrollTop; builder(); el.panelBody.scrollTop = top; }
    function closeModal() {
      clearTimeout(focusTimer);
      el.modal.hidden = true;
      handlers = {};
      escapeHandler = null;
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      if (G.state === 'village') updateVillage();
    }
    function confirm(title, text, yesLabel, onYes, onNo) {
      modal(title, '<p>' + text + '</p>', [{ label: yesLabel, danger: true, run: onYes }, { label: 'Cancel', run: onNo }], { focusDelay: 600 });
    }

    const stars = run => PIECES.map(p => {
      const home = Save.data.pieces[p.id], held = run && run.pieces.includes(p.id);
      return '<i class="' + (home ? 'got' : held ? 'held' : '') + '" title="' + p.name + '">' + (home || held ? '★' : '☆') + '</i>';
    }).join('');
    const piecesHome = () => PIECES.filter(p => Save.data.pieces[p.id]).length;

    /** The three steps to winning, used by the first-run card and How to Play. */
    function questHtml() {
      const step = (icon, title, text) => '<div class="row"><span class="stepIcon">' + icon + '</span><div class="grow"><b>' + title + '</b><small>' + text + '</small></div></div>';
      return '<p><b>Something HUGE is waking up under your village.</b> Shut its door before it gets out of bed!</p>' +
        step('★', '1. Go down and find 3 golden Lamp Pieces', 'Follow the gold arrow. It always points to your next job.') +
        step('◆', '2. Ride a lift home to KEEP them', 'If you fall, you drop the piece you were carrying. Pieces already home stay safe.') +
        step('▼', '3. Shut the BIG DOOR and WIN', 'It waits at the bottom, in the Flooded Ruins. Take all 3 pieces to it.') +
        '<p class="tip">Why grab other treasure? It buys upgrades in the village, so you can go further.</p>';
    }

    function showIntro() {
      modal('How to WIN', questHtml(), [
        { label: "Let's go!", primary: true, run: () => { Save.data.introSeen = true; Save.persist(); closeModalQuietly(); Run.start(Game.startOptions()); } },
        { label: 'Back', run: closeModal }
      ], { focusDelay: 500 });
    }
    function beginRun() { if (Save.data.introSeen) Run.start(Game.startOptions()); else showIntro(); }

    function cinematic() {
      el.hud.hidden = el.touch.hidden = el.loreCard.hidden = el.banner.hidden = el.hint.hidden = true;
      el.toasts.innerHTML = '';
    }

    // ---------- screens ----------
    function showTitle() {
      closeAll(); G.state = 'title'; G.run = null;
      el.title.hidden = false;
      el.titleGoal.innerHTML = Save.data.won ? '★★★ You saved the village!' : 'Goal: find 3 Lamp Pieces and shut the Big Door <span class="stars">' + stars() + '</span>';
      Sound.setAmbience(false);
    }
    function showVillage() {
      closeAll(); G.state = 'village'; G.run = null;
      el.village.hidden = false;
      Sound.setAmbience(false);
      updateVillage();
    }
    function showRun() {
      el.title.hidden = el.village.hidden = true;
      el.hud.hidden = false;
      el.touch.hidden = false;
      for (const k of Object.keys(cache)) delete cache[k];
      dirtyMap();
    }
    function closeAll() {
      closeModalQuietly();
      el.title.hidden = el.village.hidden = el.hud.hidden = el.touch.hidden = true;
      el.hint.hidden = el.banner.hidden = el.loreCard.hidden = el.speech.hidden = true;
      el.toasts.innerHTML = '';
      el.fade.classList.remove('on');
      hintTime = bannerTime = loreTime = speechTime = 0;
    }
    function closeModalQuietly() { clearTimeout(focusTimer); el.modal.hidden = true; handlers = {}; escapeHandler = null; }

    function updateVillage() {
      const view = Render.view, { s, spots } = Village.layout(view.w, view.h);
      el.hotspots.querySelectorAll('.hotspot').forEach(btn => {
        const p = spots[btn.dataset.spot];
        btn.style.left = p.x + 'px';
        btn.style.top = Math.round(p.y + (btn.dataset.spot === 'well' ? 24 : 12) * s) + 'px';
        const station = btn.dataset.spot === 'workshop' || btn.dataset.spot === 'bench' ? btn.dataset.spot : null;
        if (station) btn.classList.toggle('ready', Object.values(CONFIG.upgrades).some((u, i) => {
          const id = Object.keys(CONFIG.upgrades)[i], level = Save.data.upgrades[id];
          return u.station === station && level < u.costs.length && Save.data.currency >= u.costs[level];
        }));
      });
      el.purseValue.textContent = Save.data.currency;
      el.villageGoal.innerHTML = '<span class="stars">' + stars() + '</span> ' + objective();
    }

    // ---------- in-run messages ----------
    function toast(text, kind) {
      const t = document.createElement('div');
      t.className = 'toast' + (kind ? ' ' + kind : '');
      t.textContent = text;
      el.toasts.appendChild(t);
      while (el.toasts.children.length > 3) el.toasts.firstChild.remove();
      setTimeout(() => t.remove(), 5200);
    }
    /** A short instruction. seconds = 0 keeps it until replaced; empty text hides it. */
    function hint(text, seconds) {
      el.hint.hidden = !text;
      el.hint.textContent = text || '';
      hintTime = text && seconds ? seconds : 0;
    }
    function banner(text) {
      el.banner.hidden = true;
      el.banner.textContent = text;
      void el.banner.offsetWidth; // restart the animation
      el.banner.hidden = false;
      bannerTime = 2.8;
    }
    function loreCard(lore) {
      el.loreTitle.textContent = lore.title;
      el.loreText.textContent = lore.text;
      el.loreQuestion.textContent = lore.question;
      el.loreCard.hidden = false;
      el.loreCard.scrollTop = 0;
      loreTime = 14;
    }
    function bounce(node) {
      if (settings().reducedMotion) return;
      node.classList.remove('bounce'); void node.offsetWidth; node.classList.add('bounce');
    }

    // ---------- HUD ----------
    function refreshInventory() {
      const run = G.run;
      if (!run) return;
      const cap = Inventory.capacity();
      el.inventory.innerHTML = '';
      for (let i = 0; i < cap; i++) {
        const entry = run.inv[i];
        const b = document.createElement('button');
        b.className = 'slot' + (entry ? (RELICS[entry.id].usable ? ' usable' : '') : ' empty');
        if (entry) {
          const def = RELICS[entry.id];
          b.title = def.name + ' (' + entry.value + ') - ' + def.effect;
          b.setAttribute('aria-label', b.title);
          b.innerHTML = '<kbd>' + (i + 1) + '</kbd><img alt="" src="' + Render.icon(entry.id) + '">';
          b.addEventListener('click', () => Input.push('slot' + i));
        } else { b.setAttribute('aria-label', 'Empty slot'); b.disabled = true; }
        el.inventory.appendChild(b);
      }
      cache.combos = null;
    }

    function updateHUD(dt) {
      const run = G.run;
      if (!run || el.hud.hidden) return;
      const p = run.player, pct = Math.ceil(run.fuel / run.maxFuel * 100);
      put('depth', run.layer, v => { el.hudDepth.textContent = 'Depth ' + v; });
      const status = (run.hasKey ? ' · Key' : '') + (run.knot ? ' · Knot' : '') + (run.honey > 0 ? ' · Honey ' + Math.ceil(run.honey) + 's' : '');
      put('layer', CONFIG.layers[run.layer].name + status, v => { el.hudLayer.textContent = v; });
      put('hp', Math.max(0, Math.ceil(p.hp)), v => { el.hpText.textContent = v; el.hpFill.style.width = v / p.maxHp * 100 + '%'; });
      put('fuel', pct, v => {
        el.fuelPct.textContent = v + '%';
        el.fuelRing.style.strokeDasharray = RING;
        el.fuelRing.style.strokeDashoffset = RING * (1 - v / 100);
        el.fuelRing.style.opacity = v ? 1 : 0;
        el.hud.classList.toggle('lowFuel', v <= 25);
      });
      put('warn', run.fuel <= 0 ? '⚠ NO FLAME' : pct <= 5 ? '⚠⚠⚠ ALMOST OUT' : pct <= 10 ? '⚠⚠ CRITICAL' : pct <= 25 ? '⚠ LOW FUEL' : '', v => { el.fuelWarn.textContent = v; });
      const modeIcons = ['●○○ ', '●●○ ', '●●● '];
      put('mode', run.fuel <= 0 ? 'DARK' : modeIcons[run.mode] + CONFIG.lantern.modes[run.mode].label, v => { el.modeLabel.textContent = v; });
      put('carried', Inventory.carried(run), v => { el.carried.textContent = v; });
      const goalText = run.step >= 4 && run.goal ? run.goal.text : '';
      put('goalShown', !!goalText, v => { el.goalBar.hidden = !v; });
      put('goalText', goalText, v => { el.goalText.textContent = v; });
      put('goalStars', run.pieces.join() + piecesHome(), () => { el.goalStars.innerHTML = stars(run); });
      let prompt = '';
      if (G.state === 'run') {
        if (run.attached) prompt = '⚠ Leech! Wiggle or ' + (Input.isTouch ? 'tap Use' : 'press E');
        else if (run.target) prompt = (Input.isTouch ? '' : keyName(settings().keys.interact) + ' — ') + run.target.label;
      }
      put('prompt', prompt, v => { el.prompt.textContent = v; });
      const ready = Inventory.combosReady(run);
      put('combos', ready.map(c => c.id).join(',') + Input.isTouch, () => {
        el.combos.innerHTML = '';
        ready.forEach((c, i) => {
          const b = document.createElement('button');
          b.textContent = '✵ ' + c.name + (i === 0 && !Input.isTouch ? ' [' + keyName(settings().keys.combine) + ']' : '');
          b.title = c.desc;
          b.addEventListener('click', () => Input.push('combo:' + c.id));
          el.combos.appendChild(b);
        });
        if (ready.length && !run.hints.combo) { run.hints.combo = true; toast('Two relics resonate: ' + ready[0].name + '. ' + ready[0].desc, 'good'); }
      });
      put('flareReady', run.flareCooldown <= 0 && run.fuel > 0, v => { el.tFlare.style.opacity = v ? 1 : 0.45; });
      mapTime -= dt;
      if (mapTime <= 0) { mapTime = 0.2; Render.minimap(el.minimap, run); }
    }
    function dirtyMap() { mapTime = 0; }

    const keyName = code => (code || '').replace(/^Key/, '').replace(/^Digit/, '').replace('ArrowUp', '↑').replace('ArrowDown', '↓').replace('ArrowLeft', '←').replace('ArrowRight', '→').replace('ShiftLeft', 'L-Shift').replace('ShiftRight', 'R-Shift');

    // ---------- panels ----------
    function stationPanel(station, back) {
      const title = station === 'workshop' ? 'Lantern Workshop' : "Explorer's Bench";
      const draw = () => {
        const rows = Object.entries(CONFIG.upgrades).filter(([, u]) => u.station === station).map(([id, u]) => {
          const level = Save.data.upgrades[id], max = level >= u.costs.length, cost = u.costs[level];
          const pips = '◆'.repeat(level) + '◇'.repeat(u.costs.length - level);
          return '<div class="row"><div class="grow"><b>' + u.name + '</b> <span class="pips">' + pips + '</span><small>' + u.desc + '</small></div>' +
            '<button data-do="buy:' + id + '"' + (max || Save.data.currency < cost ? ' disabled' : '') + '>' + (max ? 'Max' : coin(cost)) + '</button></div>';
        }).join('');
        modal(title, '<p class="big-number">' + coin(Save.data.currency) + '</p>' + rows, [{ label: 'Close', run: back || closeModal }]);
        Object.keys(CONFIG.upgrades).forEach(id => {
          handlers['buy:' + id] = () => {
            const u = CONFIG.upgrades[id], level = Save.data.upgrades[id];
            if (level >= u.costs.length || Save.data.currency < u.costs[level]) return;
            Save.data.currency -= u.costs[level];
            Save.data.upgrades[id]++;
            Save.persist();
            Sound.play('buy');
            toast(u.name + ' improved. The village looks a little brighter.', 'good');
            refresh(draw); updateVillage(); bounce(el.purse);
          };
        });
      };
      draw();
    }

    function archivePanel(back, tab) {
      const s = Save.data, current = tab || 'relics';
      const tabs = '<div class="tabs">' + [['relics', 'Relics'], ['creatures', 'Creatures'], ['lore', 'Story'], ['rewards', 'Rewards']]
        .map(([id, name]) => '<button data-do="tab:' + id + '" class="' + (id === current ? 'active' : '') + '">' + name + '</button>').join('') + '</div>';
      let body = '';
      if (current === 'relics') {
        body = RELIC_IDS.map(id => {
          const r = RELICS[id];
          if (!s.relics[id]) return '<div class="row locked"><div class="grow"><b>??? </b><small>Not yet found.</small></div></div>';
          return '<div class="row"><img alt="" src="' + Render.icon(id) + '"><div class="grow"><b>' + r.name + '</b> <span class="pips">' + r.rarity + ' · ' + r.value + '</span><small>' + r.desc + '</small><small>' + r.effect + '</small></div></div>';
        }).join('');
        body += '<h3>Combinations</h3>' + (s.stats.runs < 2 ? '<p>Return from two descents to learn how relics resonate.</p>' :
          COMBOS.map(c => '<div class="row"><div class="grow"><b>' + c.name + '</b><small>' + c.needs.map(n => RELICS[n].name).join(' + ') + '</small><small>' + c.desc + '</small></div></div>').join(''));
      } else if (current === 'creatures') {
        body = Object.keys(CREATURE_NOTES).map(id => s.creatures[id]
          ? '<div class="row"><div class="grow"><b>' + CONFIG.creatures[id].name + '</b><small>' + CREATURE_NOTES[id].note + '</small><small>✔ ' + CREATURE_NOTES[id].tip + '</small></div></div>'
          : '<div class="row locked"><div class="grow"><b>???</b><small>Not yet studied. See it in your light.</small></div></div>').join('');
      } else if (current === 'lore') {
        const found = LORE_IDS.filter(id => s.lore[id]);
        body = '<p>' + found.length + ' of ' + LORE_IDS.length + ' fragments.</p>' + (found.map(id =>
          '<div class="row"><div class="grow"><b>' + LORE[id].title + '</b><small>' + LORE[id].text + '</small><small><i>' + LORE[id].question + '</i></small></div></div>').join('') || '<p>Nothing yet. Notes and wall markings wait below.</p>');
      } else {
        body = REWARDS.map(r => {
          const n = Math.min(r.goal, r.progress(s)), done = n >= r.goal, claimed = s.rewards[r.id];
          return '<div class="row"><div class="grow"><b>' + r.name + '</b><small>' + r.desc + ' (' + n + '/' + r.goal + ')</small></div>' +
            '<button data-do="claim:' + r.id + '"' + (!done || claimed ? ' disabled' : '') + '>' + (claimed ? 'Claimed' : coin(r.marks)) + '</button></div>';
        }).join('');
      }
      modal('Archive', tabs + body, [{ label: 'Close', run: back || closeModal }]);
      ['relics', 'creatures', 'lore', 'rewards'].forEach(id => { handlers['tab:' + id] = () => archivePanel(back, id); });
      REWARDS.forEach(r => {
        handlers['claim:' + r.id] = () => {
          if (s.rewards[r.id] || r.progress(s) < r.goal) return;
          s.rewards[r.id] = true; s.currency += r.marks; Save.persist(); Sound.play('buy');
          refresh(() => archivePanel(back, 'rewards')); updateVillage(); bounce(el.purse);
        };
      });
    }

    function objective() {
      const s = Save.data;
      if (s.won) return 'You saved the village! Play on for treasure.';
      const next = PIECES.find(p => !s.pieces[p.id]);
      if (!next) return 'Go down to the Flooded Ruins and shut the Big Door!';
      return 'Find the ' + next.name + ' in ' + next.where + ', then ride a lift home.';
    }

    function boardPanel() {
      const s = Save.data, r = Village.restoration();
      const stat = (a, b) => '<span>' + a + '</span><span>' + b + '</span>';
      const echo = Object.keys(s.echoes)[0];
      modal('Notice Board', '<div class="tip"><b>Goal:</b> ' + objective() + '</div>' +
        (echo ? '<p>☠ Bonus: your lost treasure waits in the ' + CONFIG.layers[echo].name + '.</p>' : '') +
        (s.lore.glow ? '<h3>' + LORE.glow.title + '</h3><p>' + LORE.glow.text + ' <i>' + LORE.glow.question + '</i></p>' : '<h3>No news</h3><p>The village is quiet.</p>') +
        '<h3>Milestones</h3><div class="stats">' +
        stat('Lamp Pieces home', piecesHome() + ' / ' + PIECES.length) + stat('Best depth', s.bestDepth || '-') + stat('Relics discovered', Object.keys(s.relics).length + ' / ' + RELIC_IDS.length) +
        stat('Creatures studied', Object.keys(s.creatures).length + ' / 4') + stat('Village restored', Math.round(r.points / r.max * 100) + '%') +
        stat('Rootbound Caves crossed', s.stats.layer1 ? '✔' : '—') + stat('Deepest door reached', s.stats.layer2 ? '✔' : '—') +
        stat('Successful escapes', s.stats.escapes) + stat('Echoes recovered', s.stats.echoesRecovered) + '</div>' +
        (Save.available ? '' : '<p class="bad-text">⚠ This browser is blocking saved data. Progress will be lost on reload.</p>'),
        [{ label: 'Close', run: closeModal }]);
    }

    function howToPanel(back) {
      const k = settings().keys, K = a => '<b>' + keyName(k[a]) + '</b>';
      const controls = Input.isTouch
        ? '<ul><li>Drag the lower left to move.</li><li><b>Use</b> interacts and shakes off leeches.</li><li><b>Light</b> changes brightness. <b>Flare</b> stuns creatures.</li><li>Tap a relic in your satchel to use it.</li></ul>'
        : '<ul><li>Move: ' + K('up') + ' ' + K('left') + ' ' + K('down') + ' ' + K('right') + ' or arrows</li><li>Interact: ' + K('interact') + ' or Space</li><li>Lantern brightness: ' + K('lantern') + '</li><li>Flare: ' + K('flare') + '</li><li>Use relic: 1-8 · Combine: ' + K('combine') + '</li><li>Pause: Esc</li></ul>';
      modal('How to Play', questHtml() + '<p>If you fall, most of your treasure stays below as an <b>echo</b> you can go back for.</p>' +
        '<h3>Your lantern</h3><ul><li><b>Dim:</b> burns slowly, draws little attention.</li><li><b>Normal:</b> balanced.</li><li><b>Bright:</b> reveals hidden things, but burns fast and wakes danger.</li><li>A <b>flare</b> costs fuel. It stuns, and repeated flares dispel creatures.</li><li>With no fuel you can still move and escape, for a while.</li></ul>' +
        '<h3>Controls</h3>' + controls, [{ label: 'Close', primary: true, run: back || closeModal }]);
    }

    function applySettings() {
      const s = settings();
      document.body.classList.toggle('reduced', s.reducedMotion);
      document.body.classList.toggle('contrast', s.highContrast);
      document.documentElement.style.setProperty('--ts', s.textSize);
      Sound.setMuted(s.muted);
    }

    function settingsPanel(back) {
      const s = settings(), inRun = !!G.run && G.state === 'paused';
      const toggle = (id, name, on) => '<div class="row"><div class="grow"><b>' + name + '</b></div><button data-do="toggle:' + id + '" aria-pressed="' + on + '">' + (on ? '✔ On' : 'Off') + '</button></div>';
      const sizes = [[0.9, 'Small'], [1, 'Medium'], [1.2, 'Large']];
      const actions = { up: 'Move up', down: 'Move down', left: 'Move left', right: 'Move right', interact: 'Interact', lantern: 'Lantern', flare: 'Flare', combine: 'Combine' };
      let body = toggle('guide', 'Gold guide arrow', s.guide) + toggle('muted', 'Mute sound', s.muted) + toggle('reducedMotion', 'Reduced motion', s.reducedMotion) + toggle('highContrast', 'High contrast', s.highContrast) +
        '<div class="row"><div class="grow"><b>Text size</b></div><div class="tabs" style="margin:0">' + sizes.map(([v, n]) => '<button data-do="size:' + v + '" class="' + (s.textSize === v ? 'active' : '') + '">' + n + '</button>').join('') + '</div></div>';
      if (!Input.isTouch) {
        body += '<h3>Keys</h3>' + Object.entries(actions).map(([id, name]) => '<div class="row"><div class="grow">' + name + '</div><button data-do="key:' + id + '">' + keyName(s.keys[id]) + '</button></div>').join('') +
          '<button data-do="defaultKeys">Restore default keys</button>';
      }
      if (!inRun) body += '<h3>Save data</h3><div class="row"><div class="grow"><b>New Game</b><small>Start over. Keeps these settings.</small></div><button data-do="newgame">New Game</button></div>' +
        '<div class="row"><div class="grow"><b>Reset Save</b><small>Erase everything, settings included.</small></div><button class="danger" data-do="reset">Reset Save</button></div>';
      modal('Settings', body, [{ label: 'Done', primary: true, run: back || closeModal }]);
      const again = () => refresh(() => settingsPanel(back));
      const changed = () => { Save.persist(); applySettings(); again(); };
      ['guide', 'muted', 'reducedMotion', 'highContrast'].forEach(id => { handlers['toggle:' + id] = () => { s[id] = !s[id]; changed(); }; });
      sizes.forEach(([v]) => { handlers['size:' + v] = () => { s.textSize = v; changed(); }; });
      Object.keys(actions).forEach(id => {
        handlers['key:' + id] = () => {
          const btn = el.panelBody.querySelector('[data-do="key:' + id + '"]');
          btn.textContent = 'Press a key…';
          Input.captureKey(code => {
            if (code && !/^(Backquote|Space|Enter|Tab|Digit\d|F\d+|Arrow.*)$/.test(code)) {
              // Swap, so two actions never share a key.
              const other = Object.keys(actions).find(a => a !== id && s.keys[a] === code);
              if (other) s.keys[other] = s.keys[id];
              s.keys[id] = code;
              Save.persist();
            } else if (code) toast('That key is reserved.');
            again();
          });
        };
      });
      handlers.defaultKeys = () => { s.keys = Object.assign({}, Save.DEFAULT_KEYS); changed(); };
      handlers.newgame = () => confirm('New Game?', 'Your Lamp Pieces, Marks, upgrades, discoveries and echoes will be erased.', 'Start over', () => { Save.reset(true); closeModalQuietly(); beginRun(); }, () => settingsPanel(back));
      handlers.reset = () => confirm('Reset all save data?', 'This permanently erases progress and settings. It cannot be undone.', 'Erase everything', () => { Save.reset(false); applySettings(); showTitle(); toast('Save data erased.'); }, () => settingsPanel(back));
    }

    function pauseMenu() {
      const run = G.run;
      if (!run) return;
      G.state = 'paused';
      Input.clear();
      Sound.suspend();
      const satchel = run.inv.length ? '<h3>Satchel</h3>' + run.inv.map(e => '<div class="row"><img alt="" src="' + Render.icon(e.id) + '"><div class="grow"><b>' + RELICS[e.id].name + '</b> <span class="pips">' + e.value + '</span><small>' + RELICS[e.id].effect + '</small></div></div>').join('') : '<p>Your satchel is empty.</p>';
      const resume = () => { Sound.resume(); Run.resume(); };
      modal('Paused', '<div class="tip"><span class="stars">' + stars(run) + '</span> <b>Now:</b> ' + (run.goal ? run.goal.text : '') + '</div>' + satchel, [
        { label: 'Resume', primary: true, run: resume },
        { label: 'How to Play', run: () => howToPanel(pauseMenu) },
        { label: 'Settings', run: () => { Sound.resume(); settingsPanel(pauseMenu); } },
        { label: 'Abandon run', danger: true, run: () => confirm('Abandon this run?', 'Everything you carry will be lost, with no echo to recover.', 'Abandon', () => { Sound.resume(); closeModalQuietly(); Run.abandon(); }, pauseMenu) }
      ], { escape: resume });
    }

    function recommendation(sum) {
      const s = Save.data;
      const prefer = sum.deathKey === 'dark' || sum.deathKey === 'leech' || sum.wasDark ? ['reservoir', 'wick'] : sum.deathKey ? ['boots', 'lens'] : ['satchel', 'reservoir'];
      const open = Object.keys(CONFIG.upgrades).filter(id => s.upgrades[id] < CONFIG.upgrades[id].costs.length);
      if (!open.length) return 'Your gear is complete. Seek the deepest door.';
      const cost = id => CONFIG.upgrades[id].costs[s.upgrades[id]];
      const affordable = open.filter(id => cost(id) <= s.currency).sort((a, b) => (prefer.includes(b) ? 1 : 0) - (prefer.includes(a) ? 1 : 0) || cost(a) - cost(b));
      if (affordable.length) return 'You can afford <b>' + CONFIG.upgrades[affordable[0]].name + '</b>: ' + CONFIG.upgrades[affordable[0]].desc + '.';
      const next = open.sort((a, b) => cost(a) - cost(b))[0];
      return '<b>' + (cost(next) - s.currency) + '</b> more Marks buys <b>' + CONFIG.upgrades[next].name + '</b>.';
    }

    function endScreen(sum) {
      hint('');
      el.hud.hidden = el.touch.hidden = el.loreCard.hidden = el.banner.hidden = true;
      el.toasts.innerHTML = '';
      el.fade.classList.remove('on');
      const stat = (a, b) => '<span>' + a + '</span><span>' + b + '</span>';
      if (sum.won) {
        const s = Save.data;
        modal('★ YOU WIN! ★', '<p style="text-align:center">You slammed the Big Door and locked it with all three Lamp Pieces. The Big Sleeper is snoring again.</p>' +
          '<p class="big-number">★★★</p><div class="stats">' +
          stat('Descents it took', s.stats.runs) + stat('Times you fell', s.stats.deaths) + stat('Treasure banked, with a ' + WIN_BONUS + ' hero bonus', sum.banked) + '</div>' +
          '<p class="tip">The village is safe. Keep exploring to find every relic, or start a New Game in Settings to win it again.</p>', [
          { label: 'See the party', primary: true, run: showVillage },
          { label: 'Main menu', run: showTitle }
        ], { focusDelay: 900, escape: showVillage });
        return;
      }
      const pieceName = id => PIECES.find(p => p.id === id).name;
      const names = ids => { const n = {}; ids.forEach(id => { n[id] = (n[id] || 0) + 1; }); return Object.keys(n).map(id => RELICS[id].name + (n[id] > 1 ? ' x' + n[id] : '')).join(', '); };
      const deathTips = { watcher: CREATURE_NOTES.watcher.tip, burrower: CREATURE_NOTES.burrower.tip, leech: CREATURE_NOTES.leech.tip, thorn: 'Thorn roots only hurt while you move through them. Go around.', vent: 'Spore vents warn before they burst. Wait, then cross.', geyser: 'Geysers warn before they burst. Wait, then cross.', dark: 'At 25% fuel, head for a lift. Amber Seeds can be burned for fuel.' };
      const pieceNews = sum.gained.map(id => '<p class="tip"><b>★ You brought home the ' + pieceName(id) + '!</b></p>').join('') +
        sum.dropped.map(id => '<p class="bad-text" style="text-align:center">You dropped the ' + pieceName(id) + '! It rolled back to where you found it.</p>').join('');
      let html = '<p class="' + (sum.escaped ? '' : 'bad-text') + '" style="text-align:center">' + sum.cause + '</p>' + pieceNews +
        '<p style="text-align:center"><span class="stars">' + stars() + '</span><br><b>Next:</b> ' + objective() + '</p>' +
        '<p style="text-align:center;color:var(--muted)"><i>' + (sum.abandoned ? '' : quip(sum.escaped ? 'escape' : sum.deathKey)) + '</i></p>' +
        '<p class="big-number" id="endBanked">' + coin(sum.banked) + '</p><div class="stats">' +
        stat('Depth reached', sum.layer + ' · ' + CONFIG.layers[sum.layer].name) + stat('Marks banked', sum.banked) +
        (sum.escaped ? '' : stat('Treasure lost', sum.lost)) + stat('Relics found', sum.found.length) + '</div>';
      if (sum.found.length) html += '<p><b>Found:</b> ' + names(sum.found) + '</p>';
      if (!sum.escaped && sum.kept.length) html += '<p class="bad-text"><b>Lost with your satchel:</b> ' + names(sum.kept) + '</p>';
      if (sum.echoMade) html += '<p class="tip">☠ A death echo worth <b>' + sum.echoValue + '</b> waits in the ' + CONFIG.layers[sum.layer].name + '. Go back for it.</p>';
      if (sum.faded) html += '<p class="bad-text">An old echo has faded for good.</p>';
      if (sum.discoveries.length) html += '<h3>New discoveries</h3><ul>' + sum.discoveries.map(d => '<li>' + d + '</li>').join('') + '</ul>';
      if (!sum.escaped && deathTips[sum.deathKey]) html += '<h3>Next time</h3><p>' + deathTips[sum.deathKey] + '</p>';
      html += '<h3>Village</h3><p class="tip">' + recommendation(sum) + '</p><p style="color:var(--muted);font-size:0.7rem">Seed ' + sum.seed + '</p>';
      modal(sum.escaped ? 'You made it home' : sum.abandoned ? 'Run abandoned' : 'The lantern fell', html, [
        { label: 'One more attempt', primary: true, run: () => { closeModalQuietly(); Run.start(); } },
        { label: 'Continue to village', run: showVillage }
      ], { focusDelay: 900, escape: showVillage });
      if (sum.banked > 0) bounce($('endBanked'));
    }

    function campfire() {
      const present = Village.npcs();
      const line = present.length ? Story.npcLine(present[speaker++ % present.length])
        : 'The fire is warm, and nobody else sits here yet. Improve a station and the village will begin to wake.';
      el.speech.textContent = line;
      el.speech.hidden = false;
      speechTime = 7;
    }

    const actions = {
      start: beginRun,
      village: showVillage,
      title: showTitle,
      workshop: () => stationPanel('workshop'),
      bench: () => stationPanel('bench'),
      archive: () => archivePanel(),
      board: boardPanel,
      campfire,
      howto: () => howToPanel(),
      settings: () => settingsPanel()
    };

    return {
      cinematic, toast, hint, banner, loreCard, refreshInventory, dirtyMap, closeModal, closeAll, showTitle, showVillage, showRun, updateVillage, applySettings, pauseMenu, endScreen,
      choice(title, html, buttons) { modal(title, html, buttons); },
      bumpCarried() { bounce(el.carriedBox); },
      pulseButton(id, on) { $(id).classList.toggle('pulse', on); },
      fade(on) { el.fade.classList.toggle('on', on); },
      modalOpen: () => !el.modal.hidden,
      escape() { if (!el.modal.hidden && escapeHandler) escapeHandler(); },
      init() {
        IDS.forEach(id => { el[id] = $(id); });
        document.addEventListener('click', e => {
          const button = e.target.closest ? e.target.closest('button') : null;
          if (!button || button.disabled) return;
          if (button.dataset.action) { Sound.play('click'); actions[button.dataset.action](); }
          else if (button.dataset.do && handlers[button.dataset.do]) { Sound.play('click'); handlers[button.dataset.do](); }
        });
        el.btnPause.addEventListener('click', () => Input.push('pause'));
        el.loreClose.addEventListener('click', () => { el.loreCard.hidden = true; });
        applySettings();
      },
      update(dt) {
        if (G.state !== 'paused' && G.state !== 'choice') {
          if (hintTime > 0 && (hintTime -= dt) <= 0) el.hint.hidden = true;
          if (loreTime > 0 && (loreTime -= dt) <= 0) el.loreCard.hidden = true;
        }
        if (bannerTime > 0 && (bannerTime -= dt) <= 0) el.banner.hidden = true;
        if (speechTime > 0 && (speechTime -= dt) <= 0) el.speech.hidden = true;
        updateHUD(dt);
      }
    };
  })();

  // === 18b. DEBUG MODE (backtick) ===========================================
  const Debug = (function () {
    let timer = 0;
    return {
      toggle() {
        G.debug = !G.debug;
        Input.debugActive = G.debug;
        $('debug').hidden = !G.debug;
        if (!G.debug) G.god = false;
        timer = 0;
      },
      key(code) {
        const run = G.run && G.state === 'run' ? G.run : null;
        if (code === 'F2') { Save.data.currency += 500; Save.persist(); UI.toast('Debug: +500 Marks'); if (G.state === 'village') UI.updateVillage(); return; }
        if (!run) return;
        if (code === 'F1') { Lantern.addFuel(run, run.maxFuel); run.player.hp = run.player.maxHp; UI.toast('Debug: fuel and health refilled'); }
        else if (code === 'F3') {
          run.world.rooms.forEach(r => { r.discovered = true; });
          run.world.items.forEach(i => { i.known = true; });
          UI.dirtyMap(); UI.toast('Debug: map revealed');
        } else if (code === 'F4') { Run.loadLayer(run, run.layer === 1 ? 2 : 1); UI.toast('Debug: changed layer'); }
        else if (code === 'F5') {
          const p = run.player;
          const echo = { x: p.x, y: p.y, layoutSeed: run.layoutSeed, tut: run.layoutTutorial, age: 0, value: 50, danger: 1 };
          Save.data.echoes[run.layer] = echo; Save.persist();
          const at = World.nearestFloor(run.world, p.x + 70, p.y);
          run.world.items.push({ type: 'echo', x: at.x, y: at.y, gone: false, hidden: false, revealed: true, value: 50, danger: 1 });
          UI.toast('Debug: echo spawned');
        } else if (code === 'F6') { G.god = !G.god; UI.toast('Debug: invincibility ' + (G.god ? 'on' : 'off')); }
      },
      update(dt) {
        if (!G.debug || (timer -= dt) > 0) return;
        timer = 0.25;
        const run = G.run;
        let text = 'DEBUG  fps ' + G.fps.toFixed(0) + '  state ' + G.state + (G.god ? '  GOD' : '') + '\n';
        if (run) {
          const p = run.player, room = World.roomAt(run.world, p.x, p.y);
          const live = a => a.items.filter(i => i.on).length;
          text += 'pos ' + p.x.toFixed(0) + ',' + p.y.toFixed(0) + '  room ' + (room ? room.id + ' ' + room.role + ' d' + room.depth : '-') + '\n' +
            'seed ' + run.seed + '  layout ' + run.layoutSeed + '  layer ' + run.layer + '\n' +
            'fuel ' + run.fuel.toFixed(1) + '/' + run.maxFuel + '  hp ' + p.hp.toFixed(0) + '  radius ' + run.radius.toFixed(0) + '\n' +
            'creatures ' + run.creatures.length + '  items ' + run.world.items.length + '  particles ' + live(FX.particles) + '  chunks ' + Render.chunkCount() + '\n';
          const near = run.creatures.filter(c => dist(c.x, c.y, p.x, p.y) < 360).slice(0, 8);
          text += near.map(c => '  ' + c.type + (c.elite ? '*' : '') + ' ' + (c.stun > 0 ? 'stunned' : c.state) + ' wake ' + c.wake.toFixed(1) + ' hp ' + c.hp).join('\n') + '\n';
        }
        $('debug').textContent = text + 'F1 refill  F2 marks  F3 map  F4 layer  F5 echo  F6 god';
      }
    };
  })();

  // === 18c. MAIN LOOP =======================================================
  const Game = (function () {
    const SIMULATING = { run: 1, dying: 1, transition: 1, ascending: 1, winning: 1 };
    const params = new URLSearchParams(window.location.search);
    let last = 0, slowFrames = 0, sampled = 0;

    /** Optional URL hooks: ?seed=123 replays a cave, ?daily uses today's shared seed. */
    function startOptions() {
      const seed = Number(params.get('seed'));
      if (params.has('seed') && Number.isFinite(seed)) return { seed };
      return params.has('daily') ? { daily: true } : {};
    }

    function handleActions() {
      let a;
      while ((a = Input.next()) !== undefined) {
        if (a === 'debug') { Debug.toggle(); continue; }
        if (/^F\d$/.test(a)) { Debug.key(a); continue; }
        if (a === 'pause') {
          if (G.state === 'run') UI.pauseMenu();
          else if (UI.modalOpen()) UI.escape();
          continue;
        }
        const run = G.run;
        if (G.state === 'ascending' && a === 'interact') { Run.skipAscent(); continue; }
        if (G.state !== 'run' || !run) continue;
        if (a === 'interact') Run.interact(run);
        else if (a === 'lantern') Lantern.cycle(run);
        else if (a === 'flare') Lantern.flare(run);
        else if (a === 'combine') Inventory.combine(run);
        else if (a.startsWith('combo:')) Inventory.combine(run, a.slice(6));
        else if (a.startsWith('slot')) Inventory.use(run, Number(a.slice(4)));
      }
    }

    /** One simulation and render step. */
    function step(dt) {
      G.time += dt;
      handleActions();
      let sim = dt;
      if (G.slowmo > 0) { G.slowmo -= dt; sim *= 0.35; }
      if (SIMULATING[G.state]) {
        Run.update(sim);
        FX.update(sim);
        if (G.run && G.state === 'run') Sound.update(dt, { layer: G.run.layer, mode: G.run.mode, fuel: G.run.fuel / G.run.maxFuel * 100 });
      }
      Render.draw(dt);
      UI.update(dt);
      Debug.update(dt);
    }

    function frame(now) {
      let raw = last ? (now - last) / 1000 : 0;
      last = now;
      if (!(raw > 0)) raw = 0;
      if (raw > 0 && raw < 0.5) {
        G.fps = lerp(G.fps, 1 / raw, 0.05);
        // After a few seconds of consistently slow frames, trade resolution for smoothness.
        if (G.state === 'run') {
          sampled += raw; if (raw > 1 / 38) slowFrames += raw;
          if (sampled > 4) { if (slowFrames / sampled > 0.6) Render.lowerQuality(); sampled = 0; slowFrames = 0; }
        }
      }
      step(Math.min(raw, CONFIG.maxDelta)); // capped so a hidden tab cannot cause a leap
      window.requestAnimationFrame(frame);
    }

    function init() {
      Save.load();
      Input.init();
      Input.inRun = () => G.state === 'run' || G.state === 'ascending';
      UI.init();
      Render.init();
      FX.setBudget(Input.isTouch);
      UI.showTitle();
      const onResize = () => { Render.resize(); FX.setBudget(Input.isTouch); if (G.state === 'village') UI.updateVillage(); };
      window.addEventListener('resize', onResize);
      window.addEventListener('orientationchange', onResize);
      const wake = () => Sound.init();
      window.addEventListener('pointerdown', wake);
      window.addEventListener('keydown', wake);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) { Input.clear(); if (G.state === 'run') UI.pauseMenu(); Sound.suspend(); }
        else { last = 0; if (G.state !== 'paused') Sound.resume(); }
      });
      $('game').addEventListener('pointerdown', () => { if (G.state === 'ascending') Run.skipAscent(); });
      window.requestAnimationFrame(frame);
    }

    return { init, step, startOptions };
  })();

  // A small handle for testing and balancing from the browser console.
  window.LanternDeep = { PIECES, CONFIG, G, Save, World, Run, Game, Inventory, Lantern, Creatures, Render, UI, Input };

  Game.init();
})();
