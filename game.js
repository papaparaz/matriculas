"use strict";

/* =========================================================================
   Datos y reglas
   ========================================================================= */

const LETTERS = window.PLATE_LETTERS; // "BCDFGHJKLMNPRSTVWXYZ"
const LETTER_INDEX = {};
for (let i = 0; i < LETTERS.length; i++) LETTER_INDEX[LETTERS[i]] = i;

// Valor de cada consonante según lo poco que se usa en el diccionario.
const LETTER_VALUE = {
  R: 1, N: 1, C: 1, T: 1, L: 1, S: 1, D: 2, M: 2, P: 3, B: 3,
  G: 3, F: 4, H: 4, V: 4, Z: 5, J: 5, X: 8, Y: 8, K: 10, W: 10,
};

// Cada ruta es un nivel de dificultad: rango de soluciones posibles y tiempo. Estrellas:
// stars = palabras (modo clásico), overtake = coches adelantados, park = coches aparcados resueltos.
const WORLDS = [
  { theme: "barrio",    name: "Barrio",             level: "Muy fácil", min: 300, max: 1500, time: 90, stars: [3, 6, 10], overtake: [3, 6, 9], park: [2, 4, 6] },
  { theme: "ciudad",    name: "Ciudad",             level: "Fácil",     min: 101, max: 300,  time: 90, stars: [3, 5, 8],  overtake: [3, 5, 8], park: [2, 4, 6] },
  { theme: "carretera", name: "Carretera nacional", level: "Normal",    min: 41,  max: 100,  time: 90, stars: [2, 4, 6],  overtake: [3, 5, 7], park: [2, 4, 6] },
  { theme: "costa",     name: "Costa",              level: "Difícil",   min: 16,  max: 40,   time: 75, stars: [2, 3, 5],  overtake: [2, 4, 6], park: [2, 3, 5] },
  { theme: "montana",   name: "Puerto de montaña",  level: "Muy difícil", min: 6, max: 15,   time: 75, stars: [1, 2, 4],  overtake: [2, 3, 5], park: [1, 3, 4] },
  { theme: "noche",     name: "Autopista de noche", level: "Experto",   min: 3,   max: 5,    time: 60, stars: [1, 2, 3],  overtake: [1, 2, 4], park: [1, 2, 3] },
  { theme: "desierto",  name: "Rally del desierto", level: "Leyenda",   min: 1,   max: 2,    time: 60, stars: [1, 1, 2],  overtake: [1, 2, 3], park: [1, 2, 3] },
];

// Tipos de pantalla: «words» = todas las palabras posibles de una matrícula; «overtake» = una palabra
// por coche para adelantarlo; «parking» = coches aparcados en batería, una palabra para cada uno.
const MODES = {
  words:    { name: "Palabras",  ico: "Aa", desc: "Todas las palabras que puedas con una matrícula" },
  overtake: { name: "Adelantar", ico: "»",  desc: "Una palabra por coche para adelantarlo" },
  parking:  { name: "Aparcar",   ico: "P",  desc: "Una palabra para cada coche aparcado" },
};
const STAGE_MODES = ["overtake", "parking", "words", "overtake", "parking", "words"]; // siempre Adelantar, Aparcar, Palabras
const STAGES_PER_WORLD = STAGE_MODES.length;
const PARKING_CARS = 6;
const PARKING_EXTRA_TIME = 30; // los aparcamientos tienen más tiempo: son seis matrículas
const SKIP_PENALTY = 5;        // segundos que cuesta saltarse un coche en «Adelantar»

/* ---------- Diccionario ---------- */

const NORMS = [];
const DISPS = [];
const WORD_INDEX = new Map();
// Las palabras del diccionario ocupan los índices [0, FIRST_PROPER); los nombres propios van detrás.
let FIRST_PROPER = 0;
(function loadDict() {
  for (const list of [window.DICT, window.PROPER]) {
    for (const e of list.split("|")) {
      const k = e.indexOf(":");
      const n = k < 0 ? e : e.slice(0, k);
      WORD_INDEX.set(n, NORMS.length);
      NORMS.push(n);
      DISPS.push(k < 0 ? e : e.slice(k + 1));
    }
    if (!FIRST_PROPER) FIRST_PROPER = NORMS.length;
  }
  window.DICT = window.PROPER = null;
})();
function isProper(i) { return i >= FIRST_PROPER; }

// Frecuencia de uso (freq.js): palabras del diccionario de la más usada a la menos (lista de subtítulos
// FrequencyWords). Las que no aparecen son poco usadas. EASE = lo fácil que es cada matrícula según lo
// conocidas que son sus palabras.
const FREQ_RANK = new Map();
(window.FREQ || "").split("|").forEach((w, r) => { if (w && !FREQ_RANK.has(w)) FREQ_RANK.set(w, r); });
window.FREQ = null;
const EASE = window.EASE || window.COUNTS.map((n) => n * 10);
// Uso de la palabra: [nombre, multiplicador]. Las menos usadas suman más.
function wordUse(norm) {
  const r = FREQ_RANK.get(norm);
  if (r === undefined) return ["rara", 2];
  if (r < 1000) return ["muy común", 1];
  if (r < 3000) return ["común", 1.2];
  if (r < 10000) return ["normal", 1.5];
  return ["poco común", 1.8];
}

function normalize(s) {
  return s.toLowerCase().replace(/[áàä]/g, "a").replace(/[éèë]/g, "e").replace(/[íìï]/g, "i")
    .replace(/[óòö]/g, "o").replace(/[úùü]/g, "u").replace(/[^a-zñ]/g, "");
}

function comboIndex(combo) {
  return LETTER_INDEX[combo[0]] * 400 + LETTER_INDEX[combo[1]] * 20 + LETTER_INDEX[combo[2]];
}
function comboFromIndex(i) {
  return LETTERS[Math.floor(i / 400)] + LETTERS[Math.floor(i / 20) % 20] + LETTERS[i % 20];
}
function solutionCount(combo) { return window.COUNTS[comboIndex(combo)]; }

// Posiciones de las tres letras en la palabra (en orden), o null si no las contiene.
function matchPositions(word, combo) {
  const a = combo[0].toLowerCase(), b = combo[1].toLowerCase(), c = combo[2].toLowerCase();
  const i = word.indexOf(a);
  if (i < 0) return null;
  const j = word.indexOf(b, i + 1);
  if (j < 0) return null;
  const k = word.indexOf(c, j + 1);
  if (k < 0) return null;
  return [i, j, k];
}

function findSolutions(combo, withProper) {
  const out = [];
  const end = withProper ? NORMS.length : FIRST_PROPER;
  for (let i = 0; i < end; i++) if (matchPositions(NORMS[i], combo)) out.push(i);
  out.sort((x, y) => NORMS[x].length - NORMS[y].length || NORMS[x].localeCompare(NORMS[y], "es"));
  return out;
}

/* ---------- Raíces (para puntuar menos las palabras de la misma familia) ---------- */
// Lematizador de Snowball para español (versión sin tildes, porque las palabras se normalizan antes).
// Es una aproximación: «morder», «mordido» y «mordida» dan todas «mord».
const VOWELS = "aeiou";
const isV = (ch) => VOWELS.includes(ch);
function regions(w) {
  const afterVC = (from) => { for (let i = from + 1; i < w.length; i++) if (!isV(w[i]) && isV(w[i - 1])) return i + 1; return w.length; };
  const r1 = afterVC(0), r2 = afterVC(r1);
  let rv = w.length;
  if (w.length > 3) {
    if (!isV(w[1])) { for (let i = 2; i < w.length; i++) if (isV(w[i])) { rv = i + 1; break; } }
    else if (isV(w[0])) { for (let i = 2; i < w.length; i++) if (!isV(w[i])) { rv = i + 1; break; } }
    else rv = 3;
  }
  return { r1, r2, rv };
}
const longestSuffix = (w, list) => list.filter((s) => w.endsWith(s)).sort((a, b) => b.length - a.length)[0];
const STEM_S1 = [
  [["anza", "anzas", "ico", "ica", "icos", "icas", "ismo", "ismos", "able", "ables", "ible", "ibles", "ista", "istas", "oso", "osa", "osos", "osas", "amiento", "amientos", "imiento", "imientos"], "del"],
  [["adora", "ador", "acion", "adoras", "adores", "aciones", "ante", "antes", "ancia", "ancias"], "ic"],
  [["logia", "logias"], "log"],
  [["ucion", "uciones"], "u"],
  [["encia", "encias"], "ente"],
  [["amente"], "amente"],
  [["mente"], "mente"],
  [["idad", "idades"], "idad"],
  [["iva", "ivo", "ivas", "ivos"], "iva"],
];
const STEM_S1_ALL = STEM_S1.flatMap(([l]) => l);
const STEM_2A = ["ya", "ye", "yan", "yen", "yeron", "yendo", "yo", "yas", "yes", "yais", "yamos"];
const STEM_2B = ("arian arias aran aras ariais aria areis ariamos aremos ara are erian erias eran eras eriais eria ereis eriamos " +
  "eremos era ere irian irias iran iras iriais iria ireis iriamos iremos ira ire aba ada ida ia ara iera ad ed id ase iese aste " +
  "iste an aban ian aran ieran asen iesen aron ieron ado ido ando iendo io ar er ir as abas adas idas ias aras ieras ases ieses " +
  "is ais abais iais arais ierais aseis ieseis asteis isteis ados idos amos abamos iamos imos aramos ieramos iesemos asemos").split(" ");
function stem(word) {
  let w = word;
  let { r1, r2, rv } = regions(w);
  // Paso 0 (simplificado): verbos pronominales del diccionario («abalanzarse» -> «abalanzar»).
  if (/(ar|er|ir)se$/.test(w) && w.length - 2 >= rv) w = w.slice(0, -2);
  const inR = (s, r) => w.length - s.length >= r;
  let done = false;
  const s1 = longestSuffix(w, STEM_S1_ALL);
  if (s1) {
    const rule = STEM_S1.find(([l]) => l.includes(s1))[1];
    const cut = (s) => { w = w.slice(0, -s.length); done = true; };
    if (rule === "del" && inR(s1, r2)) cut(s1);
    else if (rule === "ic" && inR(s1, r2)) { cut(s1); if (w.endsWith("ic") && inR("ic", r2)) w = w.slice(0, -2); }
    else if (rule === "log" && inR(s1, r2)) { w = w.slice(0, -s1.length) + "log"; done = true; }
    else if (rule === "u" && inR(s1, r2)) { w = w.slice(0, -s1.length) + "u"; done = true; }
    else if (rule === "ente" && inR(s1, r2)) { w = w.slice(0, -s1.length) + "ente"; done = true; }
    else if (rule === "amente" && inR(s1, r1)) {
      cut(s1);
      if (w.endsWith("iv") && inR("iv", r2)) { w = w.slice(0, -2); if (w.endsWith("at") && inR("at", r2)) w = w.slice(0, -2); }
      else for (const p of ["os", "ic", "ad"]) if (w.endsWith(p) && inR(p, r2)) { w = w.slice(0, -2); break; }
    } else if (rule === "mente" && inR(s1, r2)) {
      cut(s1);
      for (const p of ["ante", "able", "ible"]) if (w.endsWith(p) && inR(p, r2)) { w = w.slice(0, -p.length); break; }
    } else if (rule === "idad" && inR(s1, r2)) {
      cut(s1);
      for (const p of ["abil", "ic", "iv"]) if (w.endsWith(p) && inR(p, r2)) { w = w.slice(0, -p.length); break; }
    } else if (rule === "iva" && inR(s1, r2)) { cut(s1); if (w.endsWith("at") && inR("at", r2)) w = w.slice(0, -2); }
  }
  if (!done) {
    const s2a = longestSuffix(w, STEM_2A);
    if (s2a && inR(s2a, rv) && w[w.length - s2a.length - 1] === "u") { w = w.slice(0, -s2a.length); done = true; }
  }
  if (!done) {
    const s2b = longestSuffix(w, [...STEM_2B, "en", "es", "eis", "emos"]);
    if (s2b && inR(s2b, rv)) {
      w = w.slice(0, -s2b.length);
      if (["en", "es", "eis", "emos"].includes(s2b) && w.endsWith("gu")) w = w.slice(0, -1);
    }
  }
  const s3 = longestSuffix(w, ["os", "a", "o", "i", "e"]);
  if (s3 && inR(s3, rv)) {
    w = w.slice(0, -s3.length);
    if (s3 === "e" && w.endsWith("gu") && w.length - 1 >= rv) w = w.slice(0, -1);
  }
  return w;
}
// Misma raíz: misma raíz de Snowball, o una contiene a la otra y solo le sobran 1–3 letras («mord» / «mordisc»).
function sameRoot(a, b) {
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return s.length >= 4 && l.startsWith(s) && l.length - s.length <= 3;
}
const ROOT_MULT = 0.5;

/* ---------- Puntuación ---------- */

function letterBase(combo) { return LETTER_VALUE[combo[0]] + LETTER_VALUE[combo[1]] + LETTER_VALUE[combo[2]]; }
// Rareza de la matrícula según su facilidad (EASE): cuantas menos palabras conocidas, mayor multiplicador.
function rarityMult(ease) { return Math.round(Math.min(4, Math.max(1, 1 + 1.15 * Math.log10(400 / Math.max(1, ease)))) * 10) / 10; }
function lengthMult(len) { return 1 + 0.1 * Math.max(0, 10 - len); }
const PROPER_MULT = 0.5; // los nombres propios puntúan la mitad
// ease = facilidad de la matrícula (los nombres propios no cambian la rareza de la matrícula).
function wordPoints(word, combo, ease, minLen, proper) {
  let p = 10 * letterBase(combo) * rarityMult(ease) * lengthMult(word.length);
  if (!proper) p *= wordUse(word)[1];
  if (word.length <= minLen) p *= 1.5;
  if (proper) p *= PROPER_MULT;
  return Math.round(p);
}
// type: tipo de pantalla; n: palabras (clásico), coches adelantados o coches aparcados resueltos;
// total: tope (soluciones posibles, o coches del aparcamiento).
function starsFor(world, type, n, total) {
  const W = WORLDS[world];
  const thr = type === "overtake" ? W.overtake : type === "parking" ? W.park : W.stars;
  let s = 0;
  for (const t of thr) if (n >= (total ? Math.min(t, total) : t)) s++;
  return s;
}

/* ---------- Elección de matrículas ---------- */

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function combosInBand(w) {
  const { min, max } = WORLDS[w];
  const out = [];
  for (let i = 0; i < 8000; i++) {
    const c = window.COUNTS[i];
    if (c >= min && c <= max) out.push(i);
  }
  return out;
}

function randomDigits(rng) { return String(Math.floor(rng() * 10000)).padStart(4, "0"); }

// Matrículas ordenadas de más fácil a más difícil según lo conocidas que son sus palabras (EASE); cada ruta
// se queda con tantas como le tocan por su número de soluciones (min/max), y cada pantalla saca las suyas
// de un tramo (las primeras pantallas, más fáciles). Cada partida elige al azar y evita las recientes.
const POOLS = (() => {
  const sizes = WORLDS.map((w, wi) => combosInBand(wi).length);
  const all = [];
  for (let i = 0; i < 8000; i++) if (window.COUNTS[i] >= 1 && window.COUNTS[i] <= WORLDS[0].max) all.push(i);
  all.sort((a, b) => EASE[b] - EASE[a] || window.COUNTS[b] - window.COUNTS[a] || a - b);
  let a = 0;
  return sizes.map((n) => all.slice(a, a += n));
})();
// Reto diario hasta el 16/12/2026: ruta «Ciudad» ordenada por número de soluciones (como entonces).
const OLD_CITY_POOL = combosInBand(1).sort((a, b) => window.COUNTS[b] - window.COUNTS[a]);
const RECENT_MAX = 80;
function poolSlice(w, stage) {
  const p = POOLS[w];
  if (stage === undefined) return p;
  const n = STAGES_PER_WORLD, a = Math.floor(stage * p.length / n), b = Math.floor((stage + 1) * p.length / n);
  return p.slice(a, Math.max(b, a + 1));
}
function pickCombos(w, stage, count, exclude = []) {
  const pool = poolSlice(w, stage);
  const recent = new Set([...(save.recent || []), ...exclude]);
  let cand = pool.filter((i) => !recent.has(i));
  if (cand.length < count) cand = pool.filter((i) => !exclude.includes(i));
  const out = [];
  while (out.length < count && cand.length) out.push(cand.splice(Math.floor(Math.random() * cand.length), 1)[0]);
  save.recent = [...(save.recent || []), ...out].slice(-RECENT_MAX);
  persist();
  return out.map(comboFromIndex);
}

/* =========================================================================
   Progreso y ajustes
   ========================================================================= */

const SAVE_KEY = "matriculas.v1";
let save = { stages: {}, free: {}, recent: [], settings: { sound: true, music: true, mix: true, vib: true, proper: true, freeMode: "words" } };
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) {
    const loaded = JSON.parse(raw);
    save = Object.assign(save, loaded, { settings: Object.assign(save.settings, loaded.settings) });
  }
} catch (e) { /* sin almacenamiento: se juega igual */ }
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { } }

function stageRec(w, s) { return save.stages[w + "-" + s] || { stars: 0, best: 0 }; }
function worldStars(w) { let n = 0; for (let s = 0; s < STAGES_PER_WORLD; s++) n += stageRec(w, s).stars; return n; }
function totalStars() { let n = 0; for (let w = 0; w < WORLDS.length; w++) n += worldStars(w); return n; }
function worldCleared(w) { for (let s = 0; s < STAGES_PER_WORLD; s++) if (!stageRec(w, s).stars) return false; return true; }
function worldUnlocked(w) { return w === 0 || worldCleared(w - 1); }
function stageUnlocked(w, s) { return worldUnlocked(w) && (s === 0 || stageRec(w, s - 1).stars > 0); }
function highestUnlockedWorld() { let w = 0; while (w + 1 < WORLDS.length && worldUnlocked(w + 1)) w++; return w; }

/* =========================================================================
   Sonido y vibración
   ========================================================================= */

let audioCtx = null;
// En el iPhone, el audio de la web va como «ambient» y el interruptor de silencio lo apaga (los sonidos nativos no).
// Con la API audioSession (iOS 16.4+) el juego puede pedir sonar como reproductor («playback»), igual que una
// app de música: así suena aunque el iPhone esté en silencio, pero corta Spotify y las demás apps.
// Por eso, si suena música de otra app, el juego pasa a «ambient»: se mezcla con ella (y su propia música se calla).
// - En la app de iPhone lo decide solo: la app avisa con window.onOtherAudio(true/false) si suena otra app.
// - En la web no se puede saber: lo decide el ajuste «Música de otras apps».
const IOS_APP = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.voice);
let otherAudio = !!window.__otherAudio;
function mixWithOthers() { return IOS_APP ? otherAudio : !!save.settings.mix; }
function applyAudioSession() {
  try {
    if (!navigator.audioSession) return;
    const type = mixWithOthers() ? "ambient" : "playback";
    if (navigator.audioSession.type !== type) { navigator.audioSession.type = type; console.log("audio: audioSession = " + type); }
  } catch (e) { console.log("audio: audioSession error " + e); }
}
applyAudioSession();
window.onOtherAudio = (on) => {
  otherAudio = !!on;
  console.log("audio: otra app " + (otherAudio ? "suena" : "callada"));
  applyAudioSession();
  musicUpdate();
};
function tone(freqs, dur = 0.12, type = "sine", vol = 0.18) {
  if (!save.settings.sound) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume(); // iOS lo arranca suspendido
    let t = audioCtx.currentTime;
    for (const f of freqs) {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(audioCtx.destination);
      o.start(t); o.stop(t + dur);
      t += dur * 0.8;
    }
  } catch (e) { }
}
const sfx = {
  key: () => tone([520], 0.03, "square", 0.04),
  ok: () => tone([660, 880, 1320], 0.09, "triangle"),
  bad: () => tone([180, 140], 0.12, "sawtooth", 0.1),
  tick: () => tone([1000], 0.05, "square", 0.06),
  end: () => tone([880, 660, 440, 330], 0.14, "triangle"),
  star: () => tone([1047, 1319, 1568, 2093], 0.1, "triangle", 0.14),
};
function vibrate(p) { if (save.settings.vib && navigator.vibrate) try { navigator.vibrate(p); } catch (e) { } }

/* =========================================================================
   Escena animada (canvas)
   ========================================================================= */

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (f < 0) { r *= 1 + f; g *= 1 + f; b *= 1 + f; } else { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
  return "rgb(" + (r | 0) + "," + (g | 0) + "," + (b | 0) + ")";
}

const THEMES = {
  barrio: {
    sky: ["#3f9cff", "#cdeeff"], ground: ["#62c053", "#57b248"], road: "#5c6070", center: "#fff", edge: "#fff",
    clouds: true, sun: { x: 0.8, y: 0.35, r: 0.07, c: "#fff6b8" },
    objects: [["tree", 5], ["house", 3], ["bush", 2]], gap: 2.6, side: [1.5, 3.2],
  },
  ciudad: {
    sky: ["#6c8fd6", "#ffd9b5"], ground: ["#a3a3a8", "#9a9aa0"], road: "#4b4e57", center: "#fff", edge: "#f4d35e",
    clouds: true, sun: { x: 0.18, y: 0.7, r: 0.06, c: "#ffe0a8" },
    objects: [["lamp", 3], ["block", 4], ["tree", 1]], gap: 2.4, side: [1.4, 2.6],
  },
  carretera: {
    sky: ["#3b97ff", "#d8f0ff"], ground: ["#dcbc5c", "#d2b152"], road: "#5d5f66", center: "#fff", edge: "#fff",
    clouds: true, sun: { x: 0.85, y: 0.3, r: 0.06, c: "#fffbd0" },
    objects: [["olive", 4], ["post", 3], ["windmill", 1], ["bush", 2]], gap: 2.8, side: [1.4, 4],
  },
  costa: {
    sky: ["#ff6f61", "#ffc78a"], ground: ["#ecd49a", "#e4ca8c"], road: "#5b5963", center: "#fff", edge: "#fff",
    clouds: true, sun: { x: 0.25, y: 0.97, r: 0.11, c: "#fff0a0" }, sea: true,
    objects: [["palm", 5], ["bush", 2], ["post", 1]], gap: 2.8, side: [1.5, 3],
  },
  montana: {
    sky: ["#5ea9ea", "#e8f4ff"], ground: ["#4f9460", "#478858"], road: "#55585f", center: "#fff", edge: "#fff",
    clouds: true, sun: { x: 0.82, y: 0.25, r: 0.05, c: "#ffffff" },
    objects: [["pine", 6], ["rock", 2], ["snowpole", 2]], gap: 2.2, side: [1.3, 3.5],
  },
  noche: {
    sky: ["#03050f", "#1d2756"], ground: ["#141a2e", "#10162a"], road: "#24272f", center: "#e8e8e8", edge: "#e8e8e8",
    night: true, moon: { x: 0.78, y: 0.25, r: 0.045 },
    objects: [["lamp", 5], ["reflector", 4]], gap: 2.2, side: [1.3, 1.6],
  },
  desierto: {
    sky: ["#f08a3c", "#fde0a0"], ground: ["#e2a35d", "#d99a53"], road: "#a07a52", center: null, edge: "#c99a6a",
    sun: { x: 0.7, y: 0.4, r: 0.09, c: "#fff6d6" },
    objects: [["cactus", 4], ["rock", 3], ["bush", 1]], gap: 3, side: [1.4, 4],
  },
};

const D0 = 1.5;     // distancia que cae justo en el borde inferior
const DFAR = 70;    // distancia del horizonte donde aparecen los objetos
const CAMX = 0.5;   // vamos por el carril derecho (al adelantar pasa a -0,5: carril izquierdo)

class Scene {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.horizon = opts.horizon || 0.44;
    this.travel = 0;
    this.speed = 14;
    this.t = 0;
    this.objs = [];
    this.themeName = null;
    this.camX = CAMX;     // posición lateral de la cámara (centro del carril por el que vamos)
    this.camTarget = CAMX;
    this.kRatio = 0.62;   // anchura de medio carril en el borde inferior, en fracción del ancho del lienzo
    this.baseSpeed = 14;
    this.boost = 0;       // acelerón al adelantar
    this.resize();
  }

  setTheme(name) {
    if (name === this.themeName) return;
    this.themeName = name;
    this.theme = THEMES[name];
    this.rng = mulberry32(name.length * 977 + 13);
    this.objs = [];
    this.spawnAt = 0;
    for (let d = DFAR; d > 0.6; d -= this.theme.gap) this.spawn(d);
    this.clouds = [];
    for (let i = 0; i < 5; i++) this.clouds.push({ x: this.rng(), y: 0.08 + this.rng() * 0.45, s: 0.6 + this.rng() * 0.8, v: 0.004 + this.rng() * 0.006 });
    this.bg = null;
  }

  spawn(d) {
    const th = this.theme, rng = this.rng;
    const total = th.objects.reduce((a, o) => a + o[1], 0);
    for (const side of [-1, 1]) {
      if (rng() < 0.25) continue;
      let r = rng() * total, type = th.objects[0][0];
      for (const o of th.objects) { if ((r -= o[1]) < 0) { type = o[0]; break; } }
      let lat = th.side[0] + rng() * (th.side[1] - th.side[0]);
      if (type === "windmill") lat += 3;
      if (type === "block") lat = th.side[0] + 0.9 + rng() * 0.4;
      if (type === "post" || type === "snowpole" || type === "reflector") lat = 1.2;
      if (type === "lamp") lat = th.side[0];
      const x = side * lat;
      this.objs.push({ d: d + rng() * th.gap * 0.6, x, side, type, v: rng(), h: 0.8 + rng() * 0.5 });
    }
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dpr = dpr;
    this.bg = null;
  }

  // Proyección: distancia d y posición lateral x (en semianchos de carretera) -> píxeles.
  sc(d) { return D0 / d; }
  py(d) { return this.hy + (this.h - this.hy) * this.sc(d); }
  px(x, d) { return this.w / 2 + (x - this.camX) * this.sc(d) * this.K; }

  frame(dt) {
    const th = this.theme;
    if (!th) return;
    this.t += dt;
    // Cambio de carril suave y acelerón al adelantar.
    this.camX += (this.camTarget - this.camX) * Math.min(1, dt * 5);
    this.boost = Math.max(0, this.boost - dt * 10);
    this.speed = this.baseSpeed + this.boost;
    this.travel += this.speed * dt;
    this.hy = this.h * this.horizon;
    this.K = this.w * this.kRatio;
    const ctx = this.ctx;

    if (!this.bg) this.bg = this.renderBackground();
    ctx.drawImage(this.bg, 0, 0, this.w, this.h);

    if (th.clouds) this.drawClouds(dt);
    this.drawGround();
    this.drawRoad();

    // Objetos: avanzan hacia la cámara y se reponen en el horizonte.
    const step = this.speed * dt;
    for (const o of this.objs) o.d -= step;
    this.objs = this.objs.filter((o) => o.d > 0.45);
    this.spawnAt += step;
    while (this.spawnAt >= th.gap) { this.spawnAt -= th.gap; this.spawn(DFAR); }
    this.objs.sort((a, b) => b.d - a.d);
    for (const o of this.objs) {
      const s = this.sc(o.d) * this.K;
      if (s < 0.6) continue;
      const fade = Math.min(1, (DFAR - o.d) / 12);
      ctx.globalAlpha = fade;
      DRAW[o.type](ctx, this.px(o.x, o.d), this.py(o.d), s, o, this);
    }
    ctx.globalAlpha = 1;
  }

  renderBackground() {
    const th = this.theme, w = this.w, h = this.h, hy = this.h * this.horizon;
    const c = document.createElement("canvas");
    c.width = Math.round(w * this.dpr); c.height = Math.round(h * this.dpr);
    const g = c.getContext("2d");
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const rng = mulberry32(42);
    const sky = g.createLinearGradient(0, 0, 0, hy);
    sky.addColorStop(0, th.sky[0]); sky.addColorStop(1, th.sky[1]);
    g.fillStyle = sky; g.fillRect(0, 0, w, hy + 2);

    if (th.night) {
      for (let i = 0; i < 90; i++) {
        g.fillStyle = "rgba(255,255,255," + (0.3 + rng() * 0.7) + ")";
        const r = rng() < 0.1 ? 1.4 : 0.8;
        g.beginPath(); g.arc(rng() * w, rng() * hy * 0.95, r, 0, 7); g.fill();
      }
    }
    if (th.sun) {
      const sx = th.sun.x * w, sy = th.sun.y * hy, sr = th.sun.r * w;
      const glow = g.createRadialGradient(sx, sy, sr * 0.5, sx, sy, sr * 3.2);
      glow.addColorStop(0, "rgba(255,255,220,.7)"); glow.addColorStop(1, "rgba(255,255,220,0)");
      g.fillStyle = glow; g.fillRect(0, 0, w, hy);
      g.fillStyle = th.sun.c; g.beginPath(); g.arc(sx, sy, sr, 0, 7); g.fill();
    }
    if (th.moon) {
      const mx = th.moon.x * w, my = th.moon.y * hy, mr = th.moon.r * w;
      const glow = g.createRadialGradient(mx, my, mr, mx, my, mr * 4);
      glow.addColorStop(0, "rgba(200,215,255,.35)"); glow.addColorStop(1, "rgba(200,215,255,0)");
      g.fillStyle = glow; g.fillRect(0, 0, w, hy);
      g.fillStyle = "#f4f1dc"; g.beginPath(); g.arc(mx, my, mr, 0, 7); g.fill();
      g.fillStyle = th.sky[0]; g.beginPath(); g.arc(mx + mr * 0.45, my - mr * 0.2, mr * 0.85, 0, 7); g.fill();
    }

    const hills = (color, base, amp, freq, seed) => {
      const r = mulberry32(seed);
      const ph = r() * 6;
      g.fillStyle = color; g.beginPath(); g.moveTo(0, hy);
      for (let x = 0; x <= w; x += 4) g.lineTo(x, hy - base - amp * (0.5 + 0.5 * Math.sin(x / w * freq + ph) * Math.sin(x / w * freq * 0.37 + ph * 2)));
      g.lineTo(w, hy); g.closePath(); g.fill();
    };

    switch (this.themeName) {
      case "barrio":
        hills("#8fd27a", h * 0.03, h * 0.07, 9, 1);
        hills("#74c463", h * 0.01, h * 0.04, 14, 2);
        for (let i = 0; i < 14; i++) {
          const x = rng() * w, s = h * (0.012 + rng() * 0.01), y = hy - h * 0.012 - rng() * h * 0.02;
          g.fillStyle = ["#f1e3c8", "#f6d2c4", "#e9ecef"][i % 3]; g.fillRect(x - s, y - s, s * 2, s * 1.4);
          g.fillStyle = "#c4553b"; g.beginPath(); g.moveTo(x - s * 1.2, y - s); g.lineTo(x, y - s * 2); g.lineTo(x + s * 1.2, y - s); g.fill();
        }
        break;
      case "ciudad":
      case "noche": {
        const night = this.themeName === "noche";
        const layers = night ? [["#0d1330", 0.22], ["#151c3d", 0.14]] : [["#8c95b8", 0.25], ["#6f7aa1", 0.16]];
        for (const [col, maxH] of layers) {
          let x = -5;
          while (x < w) {
            const bw = w * (0.04 + rng() * 0.07), bh = h * (0.04 + rng() * maxH);
            g.fillStyle = col; g.fillRect(x, hy - bh, bw, bh);
            if (rng() < 0.2) g.fillRect(x + bw * 0.45, hy - bh - h * 0.03, bw * 0.08, h * 0.03);
            g.fillStyle = night ? "rgba(255,214,120,.85)" : "rgba(255,255,255,.35)";
            for (let wy = hy - bh + 4; wy < hy - 4; wy += 6) for (let wx = x + 3; wx < x + bw - 3; wx += 5)
              if (rng() < (night ? 0.35 : 0.5)) g.fillRect(wx, wy, 2, 3);
            x += bw + 1;
          }
        }
        break;
      }
      case "carretera":
        hills("#b7c46c", h * 0.02, h * 0.06, 7, 3);
        hills("#c9b45a", h * 0.005, h * 0.03, 11, 4);
        for (let i = 0; i < 4; i++) {
          const x = w * (0.1 + i * 0.09), y = hy - h * 0.055 - i * 2, s = h * 0.012;
          g.fillStyle = "#fff"; g.fillRect(x - s * 0.6, y - s * 2.6, s * 1.2, s * 2.6);
          g.fillStyle = "#333"; g.beginPath(); g.moveTo(x - s * 0.8, y - s * 2.6); g.lineTo(x, y - s * 3.6); g.lineTo(x + s * 0.8, y - s * 2.6); g.fill();
          g.strokeStyle = "#555"; g.lineWidth = 1;
          for (let k = 0; k < 4; k++) {
            const a = k * Math.PI / 2 + i;
            g.beginPath(); g.moveTo(x, y - s * 2.8); g.lineTo(x + Math.cos(a) * s * 2.6, y - s * 2.8 + Math.sin(a) * s * 2.6); g.stroke();
          }
        }
        break;
      case "costa": {
        const sea = g.createLinearGradient(0, hy - h * 0.06, 0, hy);
        sea.addColorStop(0, "#3a6fb0"); sea.addColorStop(1, "#5b9bd8");
        g.fillStyle = sea; g.fillRect(0, hy - h * 0.06, w, h * 0.06);
        g.fillStyle = "rgba(255,240,160,.7)";
        for (let i = 0; i < 9; i++) { const yy = hy - h * 0.055 + i * h * 0.006; const ww = w * (0.13 - i * 0.012); /* más ancho junto al sol */ g.fillRect(w * 0.25 - ww / 2, yy, ww, 1.5); }
        g.fillStyle = "#7c5b6e"; g.beginPath(); g.moveTo(w * 0.62, hy - h * 0.06);
        g.quadraticCurveTo(w * 0.8, hy - h * 0.14, w, hy - h * 0.1); g.lineTo(w, hy - h * 0.06); g.fill();
        g.fillStyle = "#fff"; g.beginPath(); g.moveTo(w * 0.45, hy - h * 0.065); g.lineTo(w * 0.45, hy - h * 0.1); g.lineTo(w * 0.47, hy - h * 0.065); g.fill();
        break;
      }
      case "montana": {
        const peaks = (col, snow, n, hh, seed) => {
          const r = mulberry32(seed);
          for (let i = 0; i < n; i++) {
            const x = (i + r() * 0.6) * w / (n - 1) - w * 0.1, ph = h * hh * (0.6 + r() * 0.5), pw = ph * (1.1 + r() * 0.6);
            g.fillStyle = col; g.beginPath(); g.moveTo(x - pw, hy); g.lineTo(x, hy - ph); g.lineTo(x + pw, hy); g.fill();
            if (snow) {
              g.fillStyle = "#f7fbff"; g.beginPath(); g.moveTo(x - pw * 0.28, hy - ph * 0.72); g.lineTo(x, hy - ph);
              g.lineTo(x + pw * 0.28, hy - ph * 0.72); g.lineTo(x + pw * 0.1, hy - ph * 0.78); g.lineTo(x - pw * 0.05, hy - ph * 0.7); g.fill();
            }
          }
        };
        peaks("#8aa3c4", true, 5, 0.3, 5);
        peaks("#5d7f99", true, 6, 0.18, 6);
        hills("#3f7f50", 0, h * 0.04, 13, 7);
        break;
      }
      case "desierto":
        g.fillStyle = "#c56f3c";
        for (const [x0, ww, hh] of [[0.05, 0.22, 0.09], [0.55, 0.3, 0.12], [0.85, 0.2, 0.06]]) {
          g.beginPath(); g.moveTo(w * x0, hy); g.lineTo(w * (x0 + 0.03), hy - h * hh); g.lineTo(w * (x0 + ww - 0.03), hy - h * hh); g.lineTo(w * (x0 + ww), hy); g.fill();
        }
        hills("#e8b26a", 0, h * 0.035, 8, 8);
        break;
    }
    return c;
  }

  drawClouds(dt) {
    const ctx = this.ctx;
    ctx.fillStyle = this.themeName === "costa" ? "rgba(255,230,220,.85)" : "rgba(255,255,255,.9)";
    for (const c of this.clouds) {
      c.x -= c.v * dt;
      if (c.x < -0.25) c.x = 1.25;
      const x = c.x * this.w, y = c.y * this.hy, s = c.s * this.w * 0.05;
      ctx.beginPath();
      ctx.ellipse(x, y, s * 1.6, s * 0.6, 0, 0, 7);
      ctx.ellipse(x - s * 0.7, y - s * 0.2, s * 0.8, s * 0.6, 0, 0, 7);
      ctx.ellipse(x + s * 0.5, y - s * 0.45, s * 0.9, s * 0.75, 0, 0, 7);
      ctx.fill();
    }
  }

  drawGround() {
    const ctx = this.ctx, th = this.theme;
    ctx.fillStyle = th.ground[0];
    ctx.fillRect(0, this.hy, this.w, this.h - this.hy);
    ctx.fillStyle = th.ground[1];
    const band = 5, off = this.travel % (band * 2);
    for (let d = 0.4 - off; d < DFAR; d += band * 2) {
      const d1 = Math.max(0.4, d), d2 = d + band;
      if (d2 <= 0.4) continue;
      const y1 = Math.min(this.h, this.py(d1)), y2 = this.py(d2);
      ctx.fillRect(0, y2, this.w, y1 - y2);
    }
  }

  drawRoad() {
    const ctx = this.ctx, th = this.theme, dn = 0.4;
    const quad = (x1, x2, d1, d2, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(this.px(x1, d1), this.py(d1)); ctx.lineTo(this.px(x2, d1), this.py(d1));
      ctx.lineTo(this.px(x2, d2), this.py(d2)); ctx.lineTo(this.px(x1, d2), this.py(d2));
      ctx.fill();
    };
    quad(-1.12, 1.12, dn, 400, shade(th.road, -0.25));
    quad(-1, 1, dn, 400, th.road);
    if (this.themeName === "desierto") {
      // Pista de tierra: rodadas más oscuras.
      quad(-0.75, -0.45, dn, 400, shade(th.road, -0.12));
      quad(0.25, 0.55, dn, 400, shade(th.road, -0.12));
    }
    if (th.edge) {
      if (this.themeName === "desierto") {
        const off = this.travel % 3;
        for (let d = dn - off; d < DFAR; d += 3) {
          if (d + 0.8 < dn) continue;
          quad(-1.06, -1, Math.max(dn, d), d + 0.8, th.edge); quad(1, 1.06, Math.max(dn, d), d + 0.8, th.edge);
        }
      } else {
        quad(-0.97, -0.92, dn, 400, th.edge); quad(0.92, 0.97, dn, 400, th.edge);
      }
    }
    if (th.center) {
      const gap = 4.5, len = 2, off = this.travel % gap;
      for (let d = dn - off; d < DFAR; d += gap) {
        if (d + len < dn) continue;
        quad(-0.025, 0.025, Math.max(dn, d), d + len, th.center);
      }
    }
    // Neblina en el horizonte para fundir la carretera con el fondo.
    const fog = ctx.createLinearGradient(0, this.hy, 0, this.hy + (this.h - this.hy) * 0.12);
    fog.addColorStop(0, th.sky[1]); fog.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalAlpha = th.night ? 0.25 : 0.5; ctx.fillStyle = fog;
    ctx.fillRect(0, this.hy, this.w, (this.h - this.hy) * 0.12);
    ctx.globalAlpha = 1;
  }
}

/* ---------- Objetos de la cuneta ---------- */
// (x, y) es el punto de apoyo en el suelo y s los píxeles por unidad (1 unidad = medio ancho de carretera).
const DRAW = {
  tree(c, x, y, s, o) {
    c.fillStyle = "#7a4e2d"; c.fillRect(x - 0.06 * s, y - 0.8 * s * o.h, 0.12 * s, 0.8 * s * o.h);
    const g = ["#2f8f3a", "#3aa045", "#26803a"][Math.floor(o.v * 3)];
    c.fillStyle = g;
    const cy = y - 1.05 * s * o.h, r = 0.42 * s;
    c.beginPath(); c.arc(x, cy, r, 0, 7); c.arc(x - r * 0.6, cy + r * 0.35, r * 0.7, 0, 7); c.arc(x + r * 0.6, cy + r * 0.35, r * 0.7, 0, 7); c.fill();
    c.fillStyle = "rgba(255,255,255,.12)"; c.beginPath(); c.arc(x - r * 0.3, cy - r * 0.3, r * 0.4, 0, 7); c.fill();
  },
  olive(c, x, y, s, o) {
    c.fillStyle = "#6b5a45"; c.fillRect(x - 0.05 * s, y - 0.35 * s, 0.1 * s, 0.35 * s);
    c.fillStyle = "#7d8f5a"; c.beginPath(); c.ellipse(x, y - 0.5 * s, 0.45 * s, 0.25 * s, 0, 0, 7); c.fill();
    c.fillStyle = "rgba(0,0,0,.12)"; c.beginPath(); c.ellipse(x, y, 0.35 * s, 0.06 * s, 0, 0, 7); c.fill();
  },
  bush(c, x, y, s, o, sc) {
    const col = sc.themeName === "desierto" ? "#9a8b4f" : sc.themeName === "costa" ? "#a9b06a" : "#3d9a46";
    c.fillStyle = col; c.beginPath();
    c.ellipse(x, y - 0.12 * s, 0.3 * s, 0.16 * s, 0, 0, 7); c.ellipse(x + 0.15 * s, y - 0.18 * s, 0.18 * s, 0.14 * s, 0, 0, 7); c.fill();
  },
  house(c, x, y, s, o) {
    const w = 1.1 * s, h = 0.75 * s;
    const walls = ["#f3e2c7", "#f7d0c2", "#e6eef2", "#fff3b8"][Math.floor(o.v * 4)];
    c.fillStyle = walls; c.fillRect(x - w / 2, y - h, w, h);
    c.fillStyle = "#c4553b"; c.beginPath(); c.moveTo(x - w * 0.6, y - h); c.lineTo(x, y - h - 0.45 * s); c.lineTo(x + w * 0.6, y - h); c.fill();
    c.fillStyle = "#7a4e2d"; c.fillRect(x - 0.1 * s, y - 0.4 * s, 0.2 * s, 0.4 * s);
    c.fillStyle = "#8fc4ec"; c.fillRect(x - 0.42 * s, y - 0.55 * s, 0.2 * s, 0.18 * s); c.fillRect(x + 0.22 * s, y - 0.55 * s, 0.2 * s, 0.18 * s);
  },
  block(c, x, y, s, o) {
    const w = 1.6 * s, h = (1.8 + o.v * 2.2) * s;
    const col = ["#c9b8a6", "#b5a28f", "#d8cfc4", "#a7b3c2"][Math.floor(o.v * 4)];
    c.fillStyle = col; c.fillRect(x - w / 2, y - h, w, h);
    c.fillStyle = "rgba(0,0,0,.15)"; c.fillRect(x - w / 2, y - h, w * 0.12, h);
    if (s > 8) {
      c.fillStyle = "#5e7fa3";
      const cols = 3, rows = Math.floor(h / (0.4 * s));
      for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++)
        c.fillRect(x - w / 2 + (0.2 + k * 0.45) * s, y - h + (0.15 + r * 0.4) * s, 0.25 * s, 0.22 * s);
    }
  },
  lamp(c, x, y, s, o, sc) {
    const h = 2.2 * s, dir = o.side > 0 ? -1 : 1;
    c.fillStyle = "#3d4250"; c.fillRect(x - 0.03 * s, y - h, 0.06 * s, h);
    c.fillRect(x, y - h, dir * 0.45 * s, 0.05 * s);
    const lx = x + dir * 0.45 * s, ly = y - h + 0.06 * s;
    if (sc.theme.night) {
      const g = c.createRadialGradient(lx, ly, 0, lx, ly, 0.9 * s);
      g.addColorStop(0, "rgba(255,220,140,.7)"); g.addColorStop(1, "rgba(255,220,140,0)");
      c.fillStyle = g; c.fillRect(lx - 0.9 * s, ly - 0.9 * s, 1.8 * s, 1.8 * s);
      c.fillStyle = "#ffe9a8";
    } else c.fillStyle = "#dfe3ea";
    c.beginPath(); c.ellipse(lx, ly, 0.13 * s, 0.05 * s, 0, 0, 7); c.fill();
  },
  post(c, x, y, s) {
    c.fillStyle = "#f2f2f2"; c.fillRect(x - 0.035 * s, y - 0.3 * s, 0.07 * s, 0.3 * s);
    c.fillStyle = "#d32f2f"; c.fillRect(x - 0.035 * s, y - 0.3 * s, 0.07 * s, 0.07 * s);
  },
  reflector(c, x, y, s) {
    c.fillStyle = "#cfd3da"; c.fillRect(x - 0.03 * s, y - 0.28 * s, 0.06 * s, 0.28 * s);
    c.fillStyle = "#ffb43a"; c.fillRect(x - 0.03 * s, y - 0.25 * s, 0.06 * s, 0.05 * s);
    const g = c.createRadialGradient(x, y - 0.22 * s, 0, x, y - 0.22 * s, 0.15 * s);
    g.addColorStop(0, "rgba(255,180,60,.6)"); g.addColorStop(1, "rgba(255,180,60,0)");
    c.fillStyle = g; c.fillRect(x - 0.15 * s, y - 0.37 * s, 0.3 * s, 0.3 * s);
  },
  snowpole(c, x, y, s) {
    for (let i = 0; i < 5; i++) {
      c.fillStyle = i % 2 ? "#ffffff" : "#e53935";
      c.fillRect(x - 0.025 * s, y - (i + 1) * 0.12 * s, 0.05 * s, 0.12 * s);
    }
  },
  windmill(c, x, y, s, o, sc) {
    const h = 1.4 * s;
    c.fillStyle = "#f8f8f4"; c.beginPath(); c.moveTo(x - 0.28 * s, y); c.lineTo(x - 0.2 * s, y - h); c.lineTo(x + 0.2 * s, y - h); c.lineTo(x + 0.28 * s, y); c.fill();
    c.fillStyle = "#3c3c3c"; c.beginPath(); c.moveTo(x - 0.26 * s, y - h); c.lineTo(x, y - h - 0.35 * s); c.lineTo(x + 0.26 * s, y - h); c.fill();
    c.fillStyle = "#6b4a2a"; c.fillRect(x - 0.06 * s, y - 0.25 * s, 0.12 * s, 0.25 * s);
    const hx = x, hy = y - h - 0.05 * s, a0 = sc.t * 0.8 + o.v * 6;
    c.strokeStyle = "#5a4630"; c.lineWidth = Math.max(1, 0.03 * s);
    for (let k = 0; k < 4; k++) {
      const a = a0 + k * Math.PI / 2, ex = hx + Math.cos(a) * 0.8 * s, ey = hy + Math.sin(a) * 0.8 * s;
      c.beginPath(); c.moveTo(hx, hy); c.lineTo(ex, ey); c.stroke();
      c.fillStyle = "rgba(240,236,220,.85)";
      c.beginPath(); c.moveTo(hx + Math.cos(a) * 0.25 * s, hy + Math.sin(a) * 0.25 * s); c.lineTo(ex, ey);
      c.lineTo(ex + Math.cos(a + 1.57) * 0.13 * s, ey + Math.sin(a + 1.57) * 0.13 * s);
      c.lineTo(hx + Math.cos(a) * 0.25 * s + Math.cos(a + 1.57) * 0.13 * s, hy + Math.sin(a) * 0.25 * s + Math.sin(a + 1.57) * 0.13 * s); c.fill();
    }
  },
  palm(c, x, y, s, o, sc) {
    const h = 2.3 * s * o.h, lean = (o.side > 0 ? 1 : -1) * 0.35 * s;
    c.strokeStyle = "#8a6a43"; c.lineWidth = Math.max(1, 0.1 * s); c.lineCap = "round";
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x, y - h * 0.6, x + lean, y - h); c.stroke();
    const tx = x + lean, ty = y - h, sway = Math.sin(sc.t * 1.5 + o.v * 6) * 0.05;
    c.strokeStyle = "#2e7d32"; c.lineWidth = Math.max(1, 0.08 * s);
    for (let k = 0; k < 6; k++) {
      const a = -Math.PI / 2 + (k - 2.5) * 0.55 + sway;
      const ex = tx + Math.cos(a) * 0.8 * s, ey = ty + Math.sin(a) * 0.4 * s + 0.35 * s;
      c.beginPath(); c.moveTo(tx, ty); c.quadraticCurveTo(tx + Math.cos(a) * 0.5 * s, ty + Math.sin(a) * 0.6 * s - 0.15 * s, ex, ey); c.stroke();
    }
    c.lineCap = "butt";
  },
  pine(c, x, y, s, o) {
    const h = 1.9 * s * o.h;
    c.fillStyle = "#5b4030"; c.fillRect(x - 0.05 * s, y - 0.3 * s, 0.1 * s, 0.3 * s);
    const col = o.v < 0.5 ? "#1f5e3a" : "#24704a";
    for (let i = 0; i < 3; i++) {
      const by = y - 0.25 * s - i * h * 0.25, ww = (0.5 - i * 0.12) * s;
      c.fillStyle = col; c.beginPath(); c.moveTo(x - ww, by); c.lineTo(x, by - h * 0.42); c.lineTo(x + ww, by); c.fill();
    }
    c.fillStyle = "#f4f8ff"; c.beginPath(); c.moveTo(x - 0.1 * s, y - 0.25 * s - h * 0.5 - h * 0.1); c.lineTo(x, y - 0.25 * s - h * 0.92); c.lineTo(x + 0.1 * s, y - 0.25 * s - h * 0.6); c.fill();
  },
  rock(c, x, y, s, o, sc) {
    const col = sc.themeName === "desierto" ? "#b0703f" : "#8d929b";
    c.fillStyle = col; c.beginPath();
    c.moveTo(x - 0.3 * s, y); c.lineTo(x - 0.22 * s, y - 0.2 * s); c.lineTo(x - 0.02 * s, y - 0.3 * s * o.h); c.lineTo(x + 0.2 * s, y - 0.18 * s); c.lineTo(x + 0.3 * s, y); c.fill();
    c.fillStyle = "rgba(255,255,255,.15)"; c.beginPath(); c.moveTo(x - 0.22 * s, y - 0.2 * s); c.lineTo(x - 0.02 * s, y - 0.3 * s * o.h); c.lineTo(x - 0.05 * s, y - 0.1 * s); c.fill();
  },
  cactus(c, x, y, s, o) {
    const h = 1.1 * s * o.h, w = 0.14 * s;
    c.fillStyle = "#4f8a3c";
    const rr = (x0, y0, ww, hh) => { c.beginPath(); c.roundRect(x0, y0, ww, hh, ww / 2); c.fill(); };
    rr(x - w / 2, y - h, w, h);
    rr(x - w * 2.2, y - h * 0.75, w * 0.8, h * 0.35); rr(x - w * 2.2, y - h * 0.5, w * 2, w * 0.8);
    rr(x + w * 1.4, y - h * 0.85, w * 0.8, h * 0.4); rr(x, y - h * 0.5, w * 2.2, w * 0.8);
  },
};

/* =========================================================================
   Coche (SVG) con matrícula
   ========================================================================= */

const CAR_COLORS = ["#d7263d", "#1b75d0", "#f2c230", "#2e933c", "#f1f1f1", "#2b2d42", "#ff7f2a", "#7d3c98", "#b8bec6", "#0fa3a3"];

let svgUid = 0;
function carSVG(color, digits, letters, night, bigPlate) {
  // Cada SVG lleva sus propios ids: si no, varios coches en pantalla compartirían degradados (y color).
  const u = "c" + (++svgUid);
  const dark = shade(color, -0.3), light = shade(color, 0.25);
  const stars = Array.from({ length: 12 }, (_, i) => {
    const a = i * Math.PI / 6;
    return `<circle cx="${(94 + Math.cos(a) * 5).toFixed(1)}" cy="${(161 + Math.sin(a) * 5).toFixed(1)}" r="0.9" fill="#ffd200"/>`;
  }).join("");
  const glow = night ? `filter="url(#tailglow${u})"` : "";
  return `<svg viewBox="0 0 320 222" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="glass${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fb8d8"/><stop offset="1" stop-color="#2b3954"/></linearGradient>
    <linearGradient id="body${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${light}"/><stop offset=".55" stop-color="${color}"/><stop offset="1" stop-color="${dark}"/></linearGradient>
    <filter id="tailglow${u}" x="-50%" y="-80%" width="200%" height="260%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <ellipse cx="160" cy="214" rx="150" ry="9" fill="rgba(0,0,0,.4)"/>
  <rect x="26" y="168" width="48" height="46" rx="8" fill="#151515"/>
  <rect x="246" y="168" width="48" height="46" rx="8" fill="#151515"/>
  <path d="M56 100 L80 38 Q85 26 99 26 L221 26 Q235 26 240 38 L264 100 Z" fill="${dark}"/>
  <path d="M72 95 L92 44 Q95 37 103 37 L217 37 Q225 37 228 44 L248 95 Z" fill="url(#glass${u})"/>
  <path d="M110 40 L96 92 L112 92 L126 40 Z" fill="rgba(255,255,255,.18)"/>
  <rect x="36" y="84" width="22" height="13" rx="4" fill="${dark}"/>
  <rect x="262" y="84" width="22" height="13" rx="4" fill="${dark}"/>
  <path d="M12 122 Q12 100 36 97 L284 97 Q308 100 308 122 L308 176 Q308 192 292 192 L28 192 Q12 192 12 176 Z" fill="url(#body${u})"/>
  <path d="M30 104 L290 104" stroke="${light}" stroke-width="2" opacity=".6"/>
  <g ${glow}>
    <rect x="20" y="108" width="66" height="24" rx="7" fill="#a50f17"/>
    <rect x="24" y="112" width="58" height="16" rx="5" fill="${night ? "#ff4040" : "#e0262f"}"/>
    <rect x="234" y="108" width="66" height="24" rx="7" fill="#a50f17"/>
    <rect x="238" y="112" width="58" height="16" rx="5" fill="${night ? "#ff4040" : "#e0262f"}"/>
  </g>
  <rect x="28" y="114" width="18" height="12" rx="3" fill="#ffb24a" opacity=".85"/>
  <rect x="274" y="114" width="18" height="12" rx="3" fill="#ffb24a" opacity=".85"/>
  <circle cx="160" cy="120" r="8" fill="#d9dde3" stroke="#8a9099" stroke-width="2"/>
  <rect x="12" y="148" width="296" height="44" rx="14" fill="#26272c"/>
  <rect x="80" y="149" width="160" height="40" rx="5" fill="#1a1b1f"/>
  <g${bigPlate ? ' display="none"' : ""}>
    <rect x="84" y="151" width="152" height="35" rx="4" fill="#fdfdfd" stroke="#111" stroke-width="2"/>
    <path d="M85 152 h17 v33 h-17 a3 3 0 0 1 -0 0 Z" fill="#1f4fbf"/>
    ${stars}
    <text x="93.5" y="181" font-size="10" font-weight="700" fill="#fff" text-anchor="middle" font-family="Arial, sans-serif">E</text>
    <text x="169" y="179" font-size="27" font-weight="700" fill="#111" text-anchor="middle" textLength="124" lengthAdjust="spacingAndGlyphs"
      font-family="'Roboto Condensed','sans-serif-condensed','Arial Narrow',sans-serif">${digits}&#160;${letters}</text>
  </g>
  ${bigPlate ? "" : `<ellipse cx="256" cy="194" rx="9" ry="5" fill="#555" stroke="#333" stroke-width="2"/>
  <circle class="exhaust" cx="252" cy="200" r="7" fill="rgba(210,210,215,.6)"/>
  <circle class="exhaust e2" cx="250" cy="202" r="6" fill="rgba(210,210,215,.5)"/>`}
</svg>`;
}

const carWrap = document.getElementById("car-wrap");
const carEl = document.getElementById("car");
const CAR_ANIMS = ["arrive", "approach", "approach-intro", "leave", "overtaken", "hidden"];
function randomColor(not) {
  let c;
  do c = CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)]; while (c === not);
  return c;
}
// opts.from = "far": el coche aparece a lo lejos y se acerca (al adelantar); si no, llega desde detrás.
function showCar(digits, letters, opts = {}) {
  const color = opts.color || randomColor(carEl.dataset.color);
  carEl.dataset.color = color;
  carEl.innerHTML = carSVG(color, digits, letters, opts.night);
  carAnim(opts.from === "far" ? "approach" : "arrive");
}
function carAnim(name) {
  carWrap.classList.remove(...CAR_ANIMS);
  void carWrap.offsetWidth;
  carWrap.classList.add(name);
}
function carLeave() { carAnim("leave"); }

/* =========================================================================
   Navegación entre pantallas
   ========================================================================= */

const $ = (id) => document.getElementById(id);
const stageEl = $("stage");
const scene = new Scene($("scene"));
let current = "home";
const SCREENS = ["home", "map", "free", "dict", "help", "settings", "game", "duo"];

// Tamaño del coche y perspectiva de la carretera: el carril se calcula para que el coche quepa entero
// dentro de él (antes el coche era más ancho que la carretera y se salía por un lado).
function layoutCar() {
  const r = stageEl.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const inGame = current === "game";
  const maxW = r.width * (inGame ? 0.8 : 0.56);
  const maxH = r.height * (inGame ? 0.6 : 0.3);
  const w = Math.min(maxW, maxH * 320 / 222), h = w * 222 / 320;
  carWrap.style.width = w + "px";
  carWrap.style.height = h + "px";
  const bottom = inGame ? 0.03 : 0.33;             // igual que «bottom» de #car-wrap en style.css
  const groundY = r.height * (1 - bottom) - h * 8 / 222; // donde apoyan las ruedas
  const hy = r.height * scene.horizon;
  const sc = Math.max(0.05, (groundY - hy) / (r.height - hy));
  const lane = w * 1.08;                            // carril algo más ancho que la carrocería
  scene.kRatio = lane / (sc * r.width);
  carWrap.style.setProperty("--lane", lane + "px");
}

new ResizeObserver(() => { scene.resize(); layoutCar(); if (typeof layoutLot === "function") layoutLot(); }).observe(stageEl);

function show(name) {
  current = name;
  for (const s of SCREENS) $(s).classList.toggle("active", s === name);
  document.body.className = "mode-" + name + (name === "game" && game ? " type-" + game.type : "");
  scene.horizon = name === "game" ? 0.42 : 0.4;
  scene.camTarget = scene.camX = CAMX;
  scene.bg = null;
  if (name !== "game") $("lot").innerHTML = "";
  if (name === "home") renderHome();
  if (name === "map") renderMap();
  if (name === "free") renderFree();
  if (name === "dict") renderDict();
  if (name === "duo") renderDuo();
  layoutCar();
  if (typeof musicUpdate === "function") musicUpdate();
}

document.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => { sfx.key(); show(b.dataset.go); }));
document.querySelectorAll("[data-back]").forEach((b) => b.addEventListener("click", () => { sfx.key(); show("home"); }));

/* ---------- Portada ---------- */

let homeTimer = null;
function renderHome() {
  renderDailyBtn();
  $("home-stars").textContent = totalStars();
  $("home-stars-max").textContent = WORLDS.length * STAGES_PER_WORLD * 3;
  const w = highestUnlockedWorld();
  scene.setTheme(WORLDS[w].theme);
  const pool = POOLS[w];
  const combo = comboFromIndex(pool[Math.floor(Math.random() * pool.length)]);
  showCar(randomDigits(Math.random), combo, { night: THEMES[WORLDS[w].theme].night });
  clearInterval(homeTimer);
  homeTimer = setInterval(() => {
    if (current !== "home") return clearInterval(homeTimer);
    carLeave();
    setTimeout(() => {
      if (current !== "home") return;
      const c = comboFromIndex(pool[Math.floor(Math.random() * pool.length)]);
      showCar(randomDigits(Math.random), c, { night: THEMES[WORLDS[w].theme].night });
    }, 900);
  }, 6000);
}

/* ---------- Mapa de rutas ---------- */

const thumbCache = {};
function worldThumb(theme) {
  if (thumbCache[theme]) return thumbCache[theme];
  const c = document.createElement("canvas");
  c.style.width = "340px"; c.style.height = "92px";
  document.body.appendChild(c);
  const sc = new Scene(c, { horizon: 0.62 });
  sc.setTheme(theme);
  sc.frame(0.016);
  const url = c.toDataURL();
  c.remove();
  return (thumbCache[theme] = url);
}

function starsText(n) { return "★".repeat(n) + "☆".repeat(3 - n); }

function renderMap() {
  $("map-stars").textContent = totalStars();
  const box = $("worlds");
  box.innerHTML = "";
  WORLDS.forEach((w, wi) => {
    const unlocked = worldUnlocked(wi);
    const el = document.createElement("div");
    el.className = "world" + (unlocked ? "" : " locked");
    el.innerHTML = `<div class="world-head" style="background:url(${worldThumb(w.theme)}) center/cover">
        <div class="world-stars"><span class="star">★</span> ${worldStars(wi)}/${STAGES_PER_WORLD * 3}</div>
        <div><div class="world-name">${wi + 1}. ${w.name}</div>
        <div class="world-desc">${w.level} · ${w.min === w.max ? w.min : w.min + "–" + w.max} palabras posibles · ${w.time} s</div></div>
      </div><div class="stages"></div>
      ${unlocked ? "" : `<div class="world-lock-msg">Supera las ${STAGES_PER_WORLD} pantallas de «${WORLDS[wi - 1].name}» para desbloquear.</div>`}`;
    const grid = el.querySelector(".stages");
    let nextMarked = false;
    for (let s = 0; s < STAGES_PER_WORLD; s++) {
      const rec = stageRec(wi, s), ok = stageUnlocked(wi, s);
      const b = document.createElement("button");
      b.className = "stage-btn";
      if (rec.stars) b.classList.add("done");
      else if (ok && !nextMarked) { b.classList.add("next"); nextMarked = true; }
      b.disabled = !ok;
      const m = MODES[STAGE_MODES[s]];
      b.title = m.name;
      b.innerHTML = (ok ? `${s + 1}<small>${rec.stars ? starsText(rec.stars) : ""}</small>` : `🔒<small></small>`) +
        `<span class="mode-ico m-${STAGE_MODES[s]}">${m.ico}</span>`;
      b.addEventListener("click", () => { sfx.key(); startStage(wi, s); });
      grid.appendChild(b);
    }
    box.appendChild(el);
  });
  scene.setTheme(WORLDS[highestUnlockedWorld()].theme);
  carWrap.classList.add("hidden");
  // Lleva la vista a la ruta en curso.
  const cur = box.children[highestUnlockedWorld()];
  if (cur) box.scrollTop = Math.max(0, cur.offsetTop - box.offsetTop - 8);
}

/* ---------- Partida libre ---------- */

function renderFree() {
  const mode = MODES[save.settings.freeMode] ? save.settings.freeMode : "words";
  $("free-modes").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
  const relax = !!save.settings.relax;
  $("free-time").querySelectorAll("button").forEach((b) => b.classList.toggle("on", (b.dataset.relax === "1") === relax));
  $("free-mode-desc").textContent = MODES[mode].desc + "." + (relax ? " Sin reloj: juega tranquilo y pulsa STOP cuando quieras terminar (no cuenta para récords)." : "");
  const box = $("free-list");
  box.innerHTML = "";
  WORLDS.forEach((w, wi) => {
    const ok = worldUnlocked(wi);
    const b = document.createElement("button");
    b.className = "btn free-item" + (ok ? "" : " locked");
    b.disabled = !ok;
    const best = save.free[freeKey(mode, wi)] || 0;
    const time = relax ? "sin tiempo" : w.time + (mode === "parking" ? PARKING_EXTRA_TIME : 0) + " s";
    b.innerHTML = `<div class="fi-main"><b>${ok ? "" : "🔒 "}${w.level}</b><span>${w.name} · ${w.min === w.max ? w.min : w.min + "–" + w.max} palabras por matrícula · ${time}</span></div>
      <div class="fi-best">${best ? "Récord<br><b>" + best + "</b>" : ""}</div>`;
    b.addEventListener("click", () => { sfx.key(); startFree(wi); });
    box.appendChild(b);
  });
  carWrap.classList.add("hidden");
}

$("free-modes").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  sfx.key();
  save.settings.freeMode = b.dataset.mode; persist();
  renderFree();
});

$("free-time").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  sfx.key();
  save.settings.relax = b.dataset.relax === "1"; persist();
  renderFree();
});

/* ---------- Ayuda y ajustes ---------- */

$("letter-values").innerHTML = Object.entries(LETTER_VALUE)
  .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
  .map(([l, v]) => `<span>${l}<small>${v}</small></span>`).join("");
$("dict-size").textContent = FIRST_PROPER.toLocaleString("es-ES");
$("proper-size").textContent = (NORMS.length - FIRST_PROPER).toLocaleString("es-ES");

const optSound = $("opt-sound"), optVib = $("opt-vib"), optProper = $("opt-proper");
optProper.checked = save.settings.proper;
optProper.addEventListener("change", () => { save.settings.proper = optProper.checked; persist(); sfx.key(); });
optSound.checked = save.settings.sound;
optVib.checked = save.settings.vib;
optSound.addEventListener("change", () => { save.settings.sound = optSound.checked; persist(); sfx.ok(); });
optVib.addEventListener("change", () => { save.settings.vib = optVib.checked; persist(); vibrate(40); });
// «Música de otras apps»: solo en la web del iPhone (en la app se decide solo; los demás navegadores ya mezclan).
const optMix = $("opt-mix");
optMix.checked = save.settings.mix;
optMix.addEventListener("change", () => { save.settings.mix = optMix.checked; persist(); applyAudioSession(); sfx.key(); });
if (!navigator.audioSession || IOS_APP || window.AndroidVoice) optMix.closest(".toggle").style.display = "none";
// El iPhone no deja vibrar desde una página web: se oculta el ajuste.
if (!navigator.vibrate) optVib.closest(".toggle").style.display = "none";
$("reset-progress").addEventListener("click", () => {
  confirmBox("¿Seguro que quieres borrar todas las estrellas y récords?", () => {
    save.stages = {}; save.free = {}; persist(); show("home");
  });
});

let confirmCb = null;
function confirmBox(text, cb) { $("confirm-text").textContent = text; confirmCb = cb; $("confirm").classList.add("active"); }
$("confirm-no").addEventListener("click", () => $("confirm").classList.remove("active"));
$("confirm-yes").addEventListener("click", () => { $("confirm").classList.remove("active"); if (confirmCb) confirmCb(); });

/* =========================================================================
   Partida
   ========================================================================= */

let game = null;

function newPlate(combo, digits) {
  const sols = findSolutions(combo, save.settings.proper);
  const common = sols.filter((i) => !isProper(i));
  return {
    combo,
    digits: digits || randomDigits(Math.random),
    color: randomColor(),
    sols,
    solSet: new Set(sols.map((i) => NORMS[i])),
    total: sols.length,
    common: common.length,
    ease: EASE[comboIndex(combo)],
    // La bonificación de «la más corta» se mide con las palabras del diccionario.
    minLen: common.length ? NORMS[common[0]].length : sols.length ? NORMS[sols[0]].length : 0,
    word: null,      // en «Adelantar» y «Aparcar»: la palabra con la que se resolvió ({ idx, pts })
    skipped: false,
  };
}
const curPlate = () => game.plates[game.cur];

// replay: matrículas de la partida anterior (botón «Repetir»).
function startStage(w, s, replay) {
  startGame({ origin: "stage", world: w, stage: s, type: STAGE_MODES[s], replay });
}
function startFree(w, replay) {
  startGame({ origin: "free", world: w, type: replay ? game.type : save.settings.freeMode, replay,
    relax: replay ? game.relax : !!save.settings.relax });
}

/* ---------- Estadísticas anónimas (GoatCounter: sin cookies ni datos personales) ---------- */
function track(path, title) {
  try {
    if (window.goatcounter && typeof window.goatcounter.count === "function")
      window.goatcounter.count({ path, title: title || path, event: true });
  } catch (e) { }
}

// Contadores propios (abacus) para la página ?stats. Se cuenta cada partida, de cualquier tipo, en cuanto sale
// una palabra o se termina. Cada móvil recibe un número de jugador la primera vez (sin nombres ni datos personales).
// Claves: jugadores (cuántos hay) · dia-AAAAMMDD · sem-LUNES-<tipo> · sem-LUNES-personas · jug-N · jug-N-LUNES
const STATS_KIND = { stage: "normal", free: "normal", daily: "diaria", duel: "reto", turns: "turnos" };
let statsQueue = Promise.resolve();
function countPlay() {
  if (!game || game.counted) return;
  game.counted = true;
  const now = new Date(), day = todayKey(now).replace(/-/g, "");
  const week = todayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7)).replace(/-/g, "");
  const kind = game.origin === "duel" && duel.local ? "turnos" : STATS_KIND[game.origin];   // mismo móvil
  const hit = (k) => fetch(`${RANK_API}/hit/${RANK_NS}/${k}`, { cache: "no-store", keepalive: true })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((j) => j.value);
  // De una en una: así dos partidas seguidas no piden dos números de jugador.
  statsQueue = statsQueue.then(async () => {
    const sends = [hit(`dia-${day}`), hit(`sem-${week}-${kind}`)];
    if (!save.player) { save.player = await hit("jugadores"); persist(); }
    sends.push(hit(`jug-${save.player}`), hit(`jug-${save.player}-${week}`));
    if (save.playerWeek !== week) sends.push(hit(`sem-${week}-personas`).then(() => { save.playerWeek = week; persist(); }));
    await Promise.allSettled(sends);
  }).catch(() => { });
}

// Reto diario: la misma matrícula para todo el mundo cada día (como Wordle), una sola partida al día.
function todayKey(d = new Date()) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
function dailyPlate(key) {
  const seed = key.split("-").reduce((a, x) => a * 100 + Number(x), 0);
  const rng = mulberry32(seed);
  // Desde el 17/12/2026, dificultad «Barrio» (más de 300 palabras posibles); antes «Ciudad», para no cambiar días ya jugados.
  const pool = key >= "2026-12-17" ? POOLS[0] : OLD_CITY_POOL;
  return { combo: comboFromIndex(pool[Math.floor(rng() * pool.length)]), digits: randomDigits(rng) };
}
function startDaily() {
  const key = todayKey();
  track("reto-diario", "Reto diario empezado");
  startGame({ origin: "daily", world: key >= "2026-12-17" ? 0 : 1, type: "words", day: key, replay: [dailyPlate(key)] });
}
function dailyStreak() {
  const d = save.daily || {};
  let n = 0; const t = new Date();
  if (!d[todayKey(t)]) t.setDate(t.getDate() - 1);
  while (d[todayKey(t)]) { n++; t.setDate(t.getDate() - 1); }
  return n;
}
function renderDailyBtn() {
  const done = (save.daily || {})[todayKey()], streak = dailyStreak();
  $("daily-btn").innerHTML = `<i>📅</i><b>Matrícula del día</b><small>${done ? `✓ ${done.score} pts` : "¡Nueva!"}${streak ? ` · 🔥${streak}` : ""}</small>`;
}
// Comparación con los demás jugadores del día: contadores anónimos (abacus) por tramos de palabras encontradas.
const RANK_API = "https://abacus.jasoncameron.dev";
const RANK_NS = "matriculas-reto";
const RANK_BUCKETS = [0, 1, 2, 3, 4, 5, 6, 8, 10, 13, 17, 23]; // límite inferior de cada tramo
const rankBucket = (n) => { let b = 0; while (b + 1 < RANK_BUCKETS.length && n >= RANK_BUCKETS[b + 1]) b++; return b; };
const rankKey = (day, b) => `d${day.replace(/-/g, "")}-b${b}`;
async function dailyRank(day, n) {
  const mine = rankBucket(n);
  const fetchFix = (path) => fetch(`${RANK_API}/${path}`).then((r) => (r.ok ? r.json() : { value: 0 })).then((j) => j.value || 0);
  await fetchFix(`hit/${RANK_NS}/${rankKey(day, mine)}`);
  const counts = await Promise.all(RANK_BUCKETS.map((_, b) => fetchFix(`get/${RANK_NS}/${rankKey(day, b)}`)));
  const total = counts.reduce((a, x) => a + x, 0);
  const below = counts.slice(0, mine).reduce((a, x) => a + x, 0);
  if (total <= 1) return { total, pct: null };
  return { total, pct: Math.round(100 * (below + 0.5 * (counts[mine] - 1)) / (total - 1)) };
}
function rankText(r) {
  if (!r) return "";
  if (r.pct === null) return "🥇 Eres el primero en jugar hoy";
  return `🏁 Has superado al ${r.pct}% de los ${r.total} jugadores de hoy`;
}
function showDailyRank(day, n) {
  const el = $("res-unlock"), saved = save.daily[day];
  if (saved.rank) { el.textContent = rankText(saved.rank); return; }
  el.textContent = "Comparando con los demás jugadores…";
  dailyRank(day, n).then((r) => {
    saved.rank = r; persist();
    if (game && game.day === day) el.textContent = rankText(r);
  }).catch(() => { if (game && game.day === day) el.textContent = ""; });
}

function shareDaily(day) {
  const r = (save.daily || {})[day];
  if (!r) return;
  const [y, m, d] = day.split("-"), p = dailyPlate(day), n = r.n, streak = dailyStreak();
  const bar = "🟩".repeat(Math.min(10, n)) + "⬜".repeat(Math.max(0, 10 - n));
  const text = `Matrícula del día ${d}/${m}\n🚗 ${p.digits} ${p.combo}\n${bar}\n${n} ${n === 1 ? "palabra" : "palabras"} · ${r.score} puntos` +
    (streak > 1 ? ` · 🔥 ${streak} días` : "") +
    (r.rank && r.rank.pct !== null ? `\nMejor que el ${r.rank.pct}% de hoy` : "") + "\nhttps://papaparaz.github.io/matriculas/";
  if (navigator.share) navigator.share({ text }).catch(() => { });
  else if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => floater("Copiado", "pégalo donde quieras"));
}

/* ---------- Dos jugadores ---------- */
// Reto por enlace: la matrícula y la puntuación van en el propio enlace (no hace falta servidor).
// Por turnos: una matrícula, cada jugador dice una palabra; pierde quien se queda en blanco o repite.
const TURN_TIME = 15;
const SITE_URL = "https://papaparaz.github.io/matriculas/";
const myName = () => (save.settings.name1 || "").trim();
const duoName = (i) => ((save.settings["name" + (i + 1)] || "").trim() || "Jugador " + (i + 1));
function duoPlate(rng = Math.random) {
  const pool = POOLS[1];
  return { combo: comboFromIndex(pool[Math.floor(rng() * pool.length)]), digits: randomDigits(rng) };
}
// Un reto se juega al mejor de 3 rondas, cada una con una matrícula distinta.
// Al acabar cada ronda, cada uno guarda sus puntos y sus palabras en contadores anónimos de abacus
// (el mismo servicio que la espera del reto) y el otro los lee para comparar. Como un contador solo
// guarda un número, las palabras van como su posición en la lista de soluciones, 4 por contador.
const DUEL_ROUNDS = 3;
const DUEL_MAX_WORDS = 40;
let duel = null; // { id, me: "a" (reta) | "b" (acepta), rival: { name }, plates, round, mine: [], theirs: [] }
function duelPlates(rng) {
  const out = [];
  while (out.length < DUEL_ROUNDS) { const p = duoPlate(rng); if (!out.some((q) => q.combo === p.combo)) out.push(p); }
  return out;
}
function startDuel(d) {
  track("duelo-enlace", d.me === "b" ? "Reto aceptado" : "Reto creado");
  duelStopPoll();
  duel = Object.assign(d, { round: 0, mine: [], theirs: [], solsOf: [], counted: false, nameKnown: d.me === "b" });
  // Enlace antiguo con los puntos del otro: una sola ronda contra ese resultado.
  if (d.oldScore) duel.theirs[0] = { score: d.oldScore.score, n: d.oldScore.n, words: null };
  saveDuel();
  startDuelRound();
}
function startDuelRound() {
  startGame({ origin: "duel", world: 1, type: "words", rival: duel.rival, replay: [duel.plates[duel.round]] });
}
// El reto a medias se guarda: si el móvil cierra o recarga la página, se puede seguir donde estaba.
function saveDuel() {
  if (!duel || duel.local || !duel.id) return;
  const { id, me, rival, plates, round, mine, theirs, counted, nameKnown } = duel;
  save.duel = { id, me, rival, plates, round, mine, theirs, counted, nameKnown, t: Date.now() };
  persist();
}
function forgetDuel() { delete save.duel; persist(); }
// Los dos en el mismo móvil: juega uno, le pasa el móvil al otro y juega la misma matrícula sin ver nada.
// Quien empieza cambia en cada ronda.
const localPlayer = () => (duel.turn + duel.round) % 2;
function startLocalDuel() {
  track("duelo-mismo-movil", "Duelo pasando el móvil");
  duelStopPoll();
  duel = { local: true, id: null, me: "a", rival: { name: duoName(1) }, plates: duelPlates(), round: 0, turn: 0, mine: [], theirs: [], solsOf: [] };
  showPass();
}
function showPass() {
  const who = escapeHtml(duoName(localPlayer())), other = escapeHtml(duoName(1 - localPlayer()));
  $("duel-pass-text").innerHTML = `<small>Ronda ${duel.round + 1} de ${duel.plates.length}</small><br>` +
    (duel.turn ? `📱 Pásale el móvil a <b>${who}</b>.<br><small>Va a jugar la misma matrícula. ${other}, no digas tus palabras.</small>`
      : `📱 Empieza <b>${who}</b>.<br><small>${other}, no mires: luego juegas tú la misma matrícula.</small>`);
  $("duel-pass-go").textContent = `Soy ${duoName(localPlayer())}, empezar`;
  $("results").classList.remove("active");
  $("duel-pass").classList.add("active");
}
function duelTitle() {
  if (duel.local) return `${escapeHtml(duoName(localPlayer()))} · Ronda ${duel.round + 1}/${duel.plates.length}`;
  const who = duel.me === "b" ? "Reto de " + escapeHtml(duel.rival.name) : "Reto a " + escapeHtml(duel.rival.name);
  return who + (duel.plates.length > 1 ? ` · Ronda ${duel.round + 1}/${duel.plates.length}` : "");
}
const duelCell = (id, k) => `${RANK_API}/%s/${RANK_NS}/duelo-${id}${k ? "-" + k : ""}`;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
// Guarda un número. Si falla la conexión o hay demasiadas peticiones, lo intenta otra vez.
// Si ya estaba guardado se queda el primero, así que repetir no estropea nada.
async function duelWrite(id, k, v) {
  for (let i = 0; i < 5; i++) {
    try {
      const r = await fetch(duelCell(id, k).replace("%s", "create") + "?initializer=" + v, { cache: "no-store" });
      if (r.status !== 429 && r.status < 500) return true;
    } catch (e) { }
    await wait(1500 * (i + 1));
  }
  return false;
}
// null = todavía no existe. Si falla la conexión da error, para no confundirlo con «no existe».
async function duelRead(id, k) {
  const r = await fetch(duelCell(id, k).replace("%s", "get"), { cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("abacus " + r.status);
  const j = await r.json();
  return typeof j.value === "number" ? j.value : null;
}
const duelHit = (id, k) => fetch(duelCell(id, k).replace("%s", "hit"), { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error("abacus " + r.status); return r.json(); });
// El nombre del que acepta, para que el que reta sepa contra quién juega: 6 letras por contador.
function duelWriteName(id, name) {
  const bytes = [...new TextEncoder().encode(name.slice(0, 14))].slice(0, 18), out = [];
  for (let k = 0; k < bytes.length; k += 6) out.push(duelWrite(id, `bnm${k / 6}`, bytes.slice(k, k + 6).reduce((v, x, j) => v + x * 256 ** j, 0)));
  return Promise.all(out);
}
async function duelReadName(id) {
  const bytes = [];
  for (let k = 0; k < 3; k++) {
    let v = await duelRead(id, `bnm${k}`);
    if (!v) break;
    for (let j = 0; j < 6 && v > 0; j++) { bytes.push(v % 256); v = Math.floor(v / 256); }
  }
  return new TextDecoder().decode(new Uint8Array(bytes)).replace(/\uFFFD/g, "").trim().slice(0, 14);
}
function duelPublish(r) {
  if (!duel.id) return;
  const id = duel.id, me = duel.me, m = duel.mine[r], sols = duel.solsOf[r] || findSolutions(duel.plates[r].combo, true);
  const pos = m.words.map((w) => sols.findIndex((i) => NORMS[i] === w)).filter((x) => x >= 0 && x < 8192).slice(0, DUEL_MAX_WORDS);
  const cells = [];
  for (let k = 0; k < pos.length; k += 4) cells.push(pos.slice(k, k + 4).reduce((v, x, j) => v + (x + 1) * 8192 ** j, 0));
  const writes = cells.map((v, k) => duelWrite(id, `${me}${r}-${k}`, v));
  // La cabecera (puntos y nº de palabras) va la última: cuando el otro la ve, lo demás ya está.
  Promise.all(writes).then(() => duelWrite(id, `${me}${r}`, m.score * 64 + pos.length + 1));
}
function duelNeedsPoll() {
  return duel && duel.id && duel.mine.some((m, r) => m && !duel.theirs[r]);
}
async function duelFetchRound(d, r) {
  const w = d.me === "a" ? "b" : "a", head = await duelRead(d.id, `${w}${r}`);
  if (head === null) return false;
  const n = (head - 1) % 64, score = Math.floor((head - 1) / 64);
  const cells = await Promise.all(Array.from({ length: Math.ceil(n / 4) }, (_, k) => duelRead(d.id, `${w}${r}-${k}`)));
  const sols = d.solsOf[r] || findSolutions(d.plates[r].combo, true), words = [];
  for (let v of cells) for (let j = 0; j < 4 && v > 0; j++) { const x = (v % 8192) - 1; v = Math.floor(v / 8192); if (x >= 0 && sols[x] !== undefined) words.push(NORMS[sols[x]]); }
  if (r === 0 && !d.nameKnown) {
    const name = await duelReadName(d.id);
    if (name) d.rival.name = name;
    d.nameKnown = true;
  }
  d.theirs[r] = { score, n, words };
  return true;
}
function duelPoll() {
  const d = duel;
  if (!d || d.busy) return;
  if (!duelNeedsPoll()) return duelStopPoll();
  d.busy = true;
  Promise.all(d.mine.map((m, r) => (m && !d.theirs[r] ? duelFetchRound(d, r) : false)))
    .then((got) => {
      if (!got.some(Boolean) || duel !== d) return;
      saveDuel();
      if ($("duel-resume").classList.contains("active")) return renderResume();
      if (game && game.origin === "duel" && $("results").classList.contains("active")) renderDuelResult();
    }).catch(() => { }).finally(() => { d.busy = false; });
}
function duelStartPoll() {
  if (!duel || duel.timer || !duelNeedsPoll()) return;
  duel.timer = setInterval(duelPoll, 5000);
  duelPoll();
}
function duelStopPoll() {
  if (duel && duel.timer) { clearInterval(duel.timer); duel.timer = null; }
}
// Rondas ganadas por cada uno en las rondas que ya han jugado los dos.
function duelTally() {
  let me = 0, them = 0, ms = 0, ts = 0, both = 0;
  duel.plates.forEach((_, r) => {
    const a = duel.mine[r], b = duel.theirs[r];
    if (!a || !b) return;
    both++; ms += a.score; ts += b.score;
    if (a.score > b.score) me++; else if (b.score > a.score) them++;
  });
  const done = both === duel.plates.length;
  return { me, them, ms, ts, both, done, win: !done ? 0 : me !== them ? Math.sign(me - them) : Math.sign(ms - ts) };
}
function rivalRecord(name) {
  save.rivals = save.rivals || {};
  const k = name.trim().toLowerCase();
  return save.rivals[k] || (save.rivals[k] = { w: 0, l: 0, d: 0 });
}
// Quién gana el reto entero. Al enseñarlo, el reto queda terminado y se apunta en el marcador.
function duelFinalLines(d, t) {
  const rv = escapeHtml(d.rival.name);
  if (d.local) return [t.win ? `🏆 ¡${t.win > 0 ? escapeHtml(duoName(0)) : rv} gana el duelo!` : "🤝 ¡Empate total!"];
  const lines = [t.win > 0 ? "🏆 ¡Has ganado el reto!" : t.win < 0 ? `🏆 ${rv} gana el reto` : "🤝 ¡Empate total!"];
  const rec = rivalRecord(d.rival.name);
  if (!d.counted) { d.counted = true; rec[t.win > 0 ? "w" : t.win < 0 ? "l" : "d"]++; }
  if (save.duel && save.duel.id === d.id) delete save.duel;
  persist();
  lines.push(`<small>Contra ${rv} llevas ${rec.w} ${rec.w === 1 ? "victoria" : "victorias"}, ${rec.l} ${rec.l === 1 ? "derrota" : "derrotas"}` +
    (rec.d ? ` y ${rec.d} ${rec.d === 1 ? "empate" : "empates"}` : "") + "</small>");
  return lines;
}
// Texto del resultado del reto en la pantalla final (y lista de palabras con las del rival marcadas).
function renderDuelResult() {
  const d = duel, r = d.round, N = d.plates.length, rv = escapeHtml(d.rival.name);
  const a = d.mine[r], b = d.theirs[r], t = duelTally(), me = d.local ? escapeHtml(duoName(0)) : "tú";
  if (d.local) game.foundSet = new Set(a.words);
  const lines = [];
  if (!b) lines.push(`⏳ Esperando a que ${rv} termine ${N > 1 ? "esta ronda" : "su partida"}…`);
  else {
    lines.push((a.score > b.score ? (d.local ? `✅ Gana ${me}` : "✅ Ganas") : a.score < b.score ? (d.local ? "✅ Gana " : "❌ Gana ") + rv : "🤝 Empate en") + (N > 1 ? ` la ronda ${r + 1}` : "") +
      `: ${me} ${a.score} · ${rv} ${b.score} puntos`);
    if (b.words) {
      const mine = new Set(a.words), theirs = new Set(b.words);
      const both = a.words.filter((w) => theirs.has(w)).length;
      lines.push(`<small>Las dos: ${both} · solo ${me}: ${mine.size - both} · solo ${rv}: ${theirs.size - both}</small>`);
    }
  }
  if (N > 1 && t.both) lines.push(`Rondas: ${me} ${t.me} · ${rv} ${t.them}` + (t.done ? "" : ` <small>(${t.ms} a ${t.ts} puntos)</small>`));
  if (r === N - 1 && t.done) lines.push(...duelFinalLines(d, t));
  $("res-unlock").innerHTML = lines.join("<br>");
  game.rivalWords = b && b.words ? new Set(b.words) : null;
  $("res-sol-title").innerHTML = "Todas las soluciones " + (game.rivalWords
    ? `<small><span class="key-me">${d.local ? "de " + me : "tuyas"}</span> <span class="key-rival">de ${rv}</span></small>` : "<small>toca una para ver su definición</small>");
  renderSolutions(SOL_PAGE);
  const last = r === N - 1;
  $("res-next").textContent = "Ronda " + (r + 2);
  $("res-next").style.display = last ? "none" : "";
  // La revancha sale cuando han terminado los dos: antes, empezarla borraría este reto a medias.
  $("res-retry").style.display = last && (t.done || !d.id) ? "" : "none";
  if (last && t.done && d.id && !d.local) watchRematch(d);
  $("res-share").style.display = last ? "" : "none";
  duelStartPoll();
}
function startTurns() {
  track("duelo-turnos", "Duelo por turnos");
  startGame({ origin: "turns", world: 1, type: "words", turn: 0, names: [duoName(0), duoName(1)], replay: [duoPlate()] });
}
function shareDuel() {
  const d = duel, me = duoName(0), t = duelTally(), N = d.plates.length;
  const ms = d.mine.reduce((s, m) => s + (m ? m.score : 0), 0);
  let text = `🚗 Reto de Matrículas${N > 1 ? " al mejor de " + N : ""}\n` +
    d.plates.map((p, r) => `${p.digits} ${p.combo}: ${me} ${d.mine[r] ? d.mine[r].score : "-"}` + (d.theirs[r] ? ` · ${d.rival.name} ${d.theirs[r].score}` : "")).join("\n");
  if (t.done) text += "\n" + (t.win > 0 ? `🏆 ¡Gana ${me}` : t.win < 0 ? `🏆 Gana ${d.rival.name}` : "🤝 ¡Empate") + (N > 1 ? ` ${Math.max(t.me, t.them)}-${Math.min(t.me, t.them)}` : "") + "!";
  else if (!d.id) {
    // Sin reto en directo: el enlace lleva los puntos para que el otro juegue la misma matrícula.
    const q = new URLSearchParams({ m: encodePlate(d.plates[0]), p: ms, n: d.mine[0].words.length, de: me });
    text += "\n¿Me ganas con la misma matrícula?\n" + SITE_URL + "?" + q.toString();
    return shareLink(text);
  }
  shareLink(text + "\n" + SITE_URL);
}
// Abre el menú de compartir del móvil (WhatsApp, etc.). Sin él, abre WhatsApp directamente.
// El enlace va dentro del texto: WhatsApp en iPhone pierde el texto si se manda aparte.
function shareLink(text) {
  if (navigator.share) return navigator.share({ text }).catch(() => { });
  sendWhatsApp(text);
  return Promise.resolve();
}
// Abre la app de WhatsApp con el mensaje escrito: se elige el amigo y se pulsa Enviar.
// (Desde el menú de compartir del iPhone, WhatsApp a veces no lo manda hasta que se abre la app.)
// En el móvil se abre la app sin pasar por wa.me: así no queda otra pestaña tapando el juego y, al volver,
// la espera sigue en pantalla.
function sendWhatsApp(text) {
  const t = encodeURIComponent(text);
  if (/iPhone|iPod|Android/.test(navigator.userAgent)) location.href = "whatsapp://send?text=" + t;
  else window.open("https://wa.me/?text=" + t, "_blank");
}
// «Reta a un amigo», como en las partidas de ajedrez por enlace (Lichess): el reto queda guardado 24 horas,
// los dos esperan en una sala y la partida empieza cuando están los dos delante, con la misma cuenta atrás.
// Todo va por contadores anónimos de abacus con la clave del reto:
//   duelo-ID      visitas de quien acepta (1 = aceptado; más = ya lo cogió otra persona)
//   duelo-ID-bp   latido del que acepta: sube mientras tiene la sala abierta
//   duelo-ID-ask  quien retó la primera vez pide la revancha (ver startRematch)
//   duelo-ID-go   hora a la que empiezan los dos; 1 = cancelado por quien reta, 2 = rechazado
// La sala se guarda en save.duelWait, porque el móvil puede recargar la página al ir a WhatsApp y volver.
const DUEL_TTL = 24 * 3600 * 1000;
const DUEL_POLL = 2500;
// La matrícula va disfrazada en el enlace (m=...) para que nadie la vea antes de jugar.
const encodePlate = (p) => ((comboIndex(p.combo) * 10000 + Number(p.digits)) * 7919 + 12345).toString(36);
function decodePlate(m) {
  const v = parseInt(m, 36) - 12345;
  if (!(v >= 0) || v % 7919) return null;
  const x = v / 7919, i = Math.floor(x / 10000);
  if (i >= 8000) return null;
  return { combo: comboFromIndex(i), digits: String(x % 10000).padStart(4, "0") };
}
let room = null; // sala abierta: { timer, busy, beat, counting, lock }
function sendChallenge() {
  const plates = duelPlates(), me = myName(), id = Math.random().toString(36).slice(2, 10).padEnd(8, "0");
  const q = { m: plates.map(encodePlate).join("-"), r: id };
  if (me) q.de = me;
  const text = `🚗 ${me ? me + " te reta" : "Te reto"} a Matrículas al mejor de ${DUEL_ROUNDS} rondas: las mismas matrículas para los dos, sorpresa hasta que empecemos. ¿Quién forma más palabras? Juega aquí:`;
  track("duelo-enlace", "Reto enviado");
  const w = { role: "a", id, plates, rival: { name: "tu amigo" }, t: Date.now(), msg: text + "\n" + SITE_URL + "?" + new URLSearchParams(q).toString() };
  openRoom(w);
  sendWhatsApp(w.msg);
}
// Revancha sin mandar otro enlace: los dos móviles sacan del reto anterior la misma clave nueva (la de antes
// más v1, v2…) y, de esa clave, las mismas matrículas. Cada uno mantiene su papel: quien aceptó vuelve a
// «aceptar» al pulsar Revancha y quien retó deja su aviso en -ask.
async function rematchId(id) {
  const base = id.replace(/v\d+$/, "");
  let n = id === base ? 0 : Number(id.slice(base.length + 1));
  // Las revanchas canceladas se saltan.
  for (let go = 1; go === 1 || go === 2; go = await duelRead(`${base}v${n}`, "go")) n++;
  return `${base}v${n}`;
}
const rematchPlates = (id) => duelPlates(mulberry32([...id].reduce((h, c) => Math.imul(h, 31) + c.charCodeAt(0) | 0, 7)));
let rematchBusy = false;
async function startRematch() {
  if (rematchBusy) return;
  rematchBusy = true;
  const d = duel, me = myName();
  try {
    const id = await rematchId(d.id), plates = rematchPlates(id);
    if (duel !== d) return;
    // El enlace solo hace falta si el otro ya ha cerrado el juego. Quien lo abre toma el papel que falta (y).
    const q = { m: plates.map(encodePlate).join("-"), r: id };
    if (me) q.de = me;
    if (d.me === "b") q.y = "a";
    track("duelo-revancha", "Revancha");
    if (d.me === "a") duelWrite(id, "ask", 1);
    duelStopPoll();
    for (const o of ["results", "duel-resume"]) $(o).classList.remove("active");
    show("duo");
    openRoom({ role: d.me, id, plates, rival: { name: d.rival.name }, t: Date.now(), rematch: true, tried: true,
      msg: `🚗 ${me ? me + " quiere" : "Quiero"} la revancha en Matrículas. ¿Juegas?\n${SITE_URL}?${new URLSearchParams(q)}` });
  } catch (e) { $("res-unlock").innerHTML = $("duel-resume-text").innerHTML = "📡 No hay conexión. Prueba otra vez."; }
  finally { rematchBusy = false; }
}
// Con el reto terminado, se mira si el otro ha pedido la revancha para decírselo a este jugador.
let rematchTimer = null;
function watchRematch(d) {
  if (d.watching) return;
  d.watching = true;
  clearInterval(rematchTimer);
  const until = Date.now() + 15 * 60 * 1000;
  let busy = false;
  const stop = () => clearInterval(timer);
  const timer = rematchTimer = setInterval(async () => {
    if (duel !== d || room || Date.now() > until) return stop();
    if (busy || document.hidden) return;
    busy = true;
    try {
      const asked = await duelRead(await rematchId(d.id), d.me === "a" ? "" : "ask");
      if (!asked || duel !== d || room || rematchBusy) return;
      const results = $("results").classList.contains("active");
      if (!results && (current === "game" || document.querySelector(".overlay.active:not(#duel-resume)"))) return;
      stop();
      d.asked = true;
      sfx.star(); vibrate([80, 60, 80]);
      if (results) $("res-retry").textContent = "¡Aceptar revancha!";
      else { renderResume(); $("duel-resume").classList.add("active"); }
    } catch (e) { /* sin conexión: se mira en la siguiente vuelta */ }
    finally { busy = false; }
  }, 4000);
}
function openRoom(w) {
  closeRoom();
  save.duelWait = w; persist();
  room = { timer: setInterval(roomTick, DUEL_POLL) };
  renderRoom();
  $("duel-wait").classList.add("active");
  keepAwake();
  roomTick();
}
// Cierra la sala. Con un mensaje, lo deja en pantalla para que se sepa qué ha pasado.
function closeRoom(msg) {
  if (room) { clearInterval(room.timer); clearInterval(room.counting); if (room.lock) room.lock.release().catch(() => { }); }
  room = null;
  // Revancha cancelada: se vuelve a mirar por si el otro la pide después.
  if (save.duelWait && save.duelWait.rematch && duel && duel.watching) { duel.watching = duel.asked = false; watchRematch(duel); }
  if (save.duelWait) { delete save.duelWait; persist(); }
  if (msg) { $("duel-wait-text").innerHTML = msg; roomButtons(false, false, "Cerrar"); }
  $("duel-wait").classList.toggle("active", !!msg);
}
// Que la pantalla no se apague mientras se espera (si el móvil lo permite).
function keepAwake() {
  const r = room;
  if (navigator.wakeLock) navigator.wakeLock.request("screen").then((l) => { if (room === r && r) r.lock = l; else l.release(); }).catch(() => { });
}
function roomButtons(send, go, no) {
  $("duel-wait-resend").style.display = $("duel-wait-other").style.display = send ? "" : "none";
  $("duel-wait-go").style.display = go ? "" : "none";
  $("duel-wait-no").style.display = no ? "" : "none";
  $("duel-wait-no").textContent = no || "";
}
function renderRoom() {
  const w = save.duelWait, rv = escapeHtml(w.rival.name), Rv = rv[0].toUpperCase() + rv.slice(1);
  $("duel-wait-text").innerHTML = w.rematch
    ? `🔁 <b>Revancha</b><br>⏳ Esperando a que ${rv} pulse Revancha…<br><small>La partida empieza sola en cuanto estéis los dos. Si ya ha cerrado el juego, avísale por WhatsApp.</small>`
    : w.role === "a"
    ? (!w.accepted ? `⏳ <b>Esperando a que tu amigo acepte…</b><br><small>Manda el mensaje en WhatsApp y vuelve aquí. La partida empieza sola cuando estéis los dos.<br>El reto dura 24 horas: si cierras el juego, al abrirlo otra vez seguirá esperando.</small>`
      : `✅ <b>¡${Rv} ha aceptado!</b><br><small>Ahora mismo no tiene el juego delante. En cuanto vuelva, empezáis los dos.</small>`)
    : (!w.accepted ? "⏳ Conectando con el reto…"
      : `✅ <b>¡Reto aceptado!</b><br>⏳ Esperando a ${rv}…<br><small>Empezáis los dos a la vez en cuanto ${rv} tenga el juego delante. No cierres esta pantalla.</small>`);
  $("duel-wait-resend").textContent = w.rematch ? "Avisar por WhatsApp" : "WhatsApp otra vez";
  roomButtons(w.rematch || (w.role === "a" && !w.accepted), w.role === "a" || !!w.accepted, "Cancelar");
}
async function roomTick() {
  const w = save.duelWait, r = room;
  if (!w || !r || r.busy || r.counting || document.hidden) return;
  const gone = () => room !== r || r.counting;
  if (Date.now() - w.t > DUEL_TTL) return closeRoom("⌛ El reto ha caducado: han pasado más de 24 horas.");
  r.busy = true;
  try {
    const go = await duelRead(w.id, "go");
    if (gone()) return;
    if (go === 1 || go === 2) return closeRoom(w.rematch ? `🙅 ${escapeHtml(w.rival.name)} no puede jugar ahora.` : w.role === "a" ? "🙅 Tu amigo no puede jugar ahora." : "El reto está cancelado. ¡Rétale tú!");
    if (w.role === "b" && !w.accepted) {
      await duelWriteName(w.id, myName());
      if (gone()) return;
      const again = w.tried;   // si el primer intento se cortó, la visita de antes era nuestra
      w.tried = true; persist();
      const n = (await duelHit(w.id)).value;
      if (gone()) return;
      if (n > 1 && !again) return closeRoom("Este reto ya lo ha aceptado otra persona. ¡Manda tú uno nuevo!");
      w.accepted = true; persist(); renderRoom();
    }
    if (go) return countDown(go);
    if (w.role === "b") { await duelHit(w.id, "bp"); return; }
    if (!w.accepted) {
      if (!(await duelRead(w.id) > 0) || gone()) return;
      const name = await duelReadName(w.id).catch(() => "");
      if (gone()) return;
      if (name) w.rival.name = name;
      w.accepted = true; persist();
      sfx.star(); vibrate([80, 60, 80]);
      renderRoom();
    }
    // Aceptado: se empieza cuando el latido del otro sube entre dos miradas, o sea, cuando está delante.
    const beat = (await duelRead(w.id, "bp")) || 0;
    if (gone()) return;
    if (r.beat !== undefined && beat > r.beat) {
      const at = Date.now() + 4000;
      await duelWrite(w.id, "go", at);
      if (!gone()) countDown(at);
    }
    r.beat = beat;
  } catch (e) { /* sin conexión: se intenta otra vez en la siguiente vuelta */ }
  finally { r.busy = false; }
}
function countDown(at) {
  const w = save.duelWait, r = room, now = Date.now(), late = now - at > 15000;
  // Los relojes de los dos móviles pueden no ir iguales: nunca menos de 1 segundo ni más de 4.
  const end = Math.min(Math.max(at, now + (late ? 3000 : 1000)), now + 4000);
  const rv = escapeHtml(w.rival.name);
  let shown = 0;
  roomButtons(false, false, "");
  const step = () => {
    const n = Math.ceil((end - Date.now()) / 1000);
    if (n <= 0) return enterDuel();
    if (n === shown) return;
    shown = n; sfx.key();
    $("duel-wait-text").innerHTML = (late ? `${rv[0].toUpperCase() + rv.slice(1)} ya ha empezado. ¡Te toca!` : "✅ ¡Ya estáis los dos!") + `<br><b id="duel-count" style="font-size:40px">${n}</b>`;
  };
  r.counting = setInterval(step, 100);
  step();
}
function enterDuel() {
  const { id, role, rival, plates } = save.duelWait;
  closeRoom();
  startDuel({ id, me: role, rival, plates });
}
$("duel-wait-no").addEventListener("click", () => {
  sfx.key();
  const w = room && save.duelWait;
  if (w) duelWrite(w.id, "go", w.role === "a" ? 1 : 2);
  closeRoom();
});
$("duel-wait-resend").addEventListener("click", () => { if (save.duelWait) sendWhatsApp(save.duelWait.msg); });
$("duel-wait-other").addEventListener("click", () => { if (save.duelWait) shareLink(save.duelWait.msg); });
$("duel-wait-go").addEventListener("click", () => {
  if (!save.duelWait) return;
  duelWrite(save.duelWait.id, "go", Date.now());
  enterDuel();
});
// Al volver de WhatsApp se mira al momento, sin esperar a la siguiente vuelta.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (room) { room.beat = undefined; keepAwake(); roomTick(); }
  else duelPoll();
});
// Reto a medias: seguir en la ronda que toca o ver cómo ha quedado.
function showResume() {
  const s = save.duel;
  if (!s) return;
  duelStopPoll();
  duel = Object.assign({}, s, { mine: s.mine.slice(), theirs: s.theirs.slice(), solsOf: [] });
  duel.mine.forEach((m, r) => { if (m && !duel.theirs[r]) duelPublish(r); });   // por si no llegó a enviarse
  renderResume();
  $("duel-resume").classList.add("active");
  duelStartPoll();
}
function renderResume() {
  const d = duel, t = duelTally(), rv = escapeHtml(d.rival.name), left = d.mine.length < d.plates.length, again = t.done && !!d.id;
  const score = `Rondas: tú ${t.me} · ${rv} ${t.them}`;
  $("duel-resume-text").innerHTML = left ? `Tienes un reto a medias contra <b>${rv}</b>.<br>Te toca la ronda ${d.mine.length + 1} de ${d.plates.length}.` + (t.both ? `<br><small>${score}</small>` : "")
    : t.done ? [`Reto contra <b>${rv}</b>`, score, ...duelFinalLines(d, t)].join("<br>")
    : `⏳ Ya has jugado tus rondas contra <b>${rv}</b>. Falta que termine las suyas.` + (t.both ? `<br><small>${score}</small>` : "");
  if (d.asked) $("duel-resume-text").innerHTML = `🔁 <b>¡${rv} quiere la revancha!</b>`;
  $("duel-resume-go").style.display = left || again ? "" : "none";
  $("duel-resume-go").textContent = left ? "Seguir" : "Revancha";
  if (again) watchRematch(d);
  $("duel-resume-later").textContent = left ? "Luego" : "Cerrar";
  $("duel-resume-drop").style.display = t.done ? "none" : "";
}
function closeResume() { sfx.key(); $("duel-resume").classList.remove("active"); duelStopPoll(); renderDuo(); }
$("duel-resume-go").addEventListener("click", () => {
  if (duelTally().done) return void startRematch();
  $("duel-resume").classList.remove("active");
  duel.round = duel.mine.length;
  startDuelRound();
});
$("duel-resume-later").addEventListener("click", closeResume);
$("duel-resume-drop").addEventListener("click", () => { forgetDuel(); closeResume(); duel = null; });
function renderDuo() { $("duo-resume").style.display = save.duel ? "" : "none"; }
function shareResult() {
  const g = game, b = g.brag;
  if (!b) return;
  const W = WORLDS[g.world], { n, total } = progress();
  let what = g.type === "words" ? `🚗 ${g.plates[0].digits} ${g.plates[0].combo} · ${n} ${n === 1 ? "palabra" : "palabras"}`
    : g.type === "overtake" ? `🚗 He adelantado ${n} ${n === 1 ? "coche" : "coches"}`
    : `🅿️ ${n} de ${total} coches aparcados`;
  let text = (b.record ? "🏆 ¡Nuevo récord en Matrículas!" : b.allFound ? "💯 ¡Las he sacado todas en Matrículas!" : "⭐ ¡Gran partida en Matrículas!") +
    `\n${MODES[g.type].name} · ${W.name}` + (g.origin === "stage" ? ` · pantalla ${g.stage + 1}` : "") +
    `\n${what}\n${g.score} puntos` + (b.stars ? " " + "⭐".repeat(b.stars) : "") +
    (b.unlockMsg.startsWith("🔓 ¡Nueva") ? `\n🔓 He desbloqueado ${WORLDS[g.world + 1].name}` : b.unlockMsg.startsWith("🏆") ? "\n🏆 ¡He completado todas las rutas!" : "") +
    "\n¿Me superas?";
  if (navigator.share) navigator.share({ text, url: SITE_URL }).catch(() => { });
  else if (navigator.clipboard) navigator.clipboard.writeText(text + "\n" + SITE_URL).then(() => floater("Copiado", "pégalo donde quieras"));
}
function nextTurn(prev) {
  game.turn = 1 - game.turn;
  game.timeLeft = game.timeTotal; game.lastTick = 0;
  renderTurn();
  updateHud();
  setMsg(`${prev ? "¡" + prev + "! " : ""}Ahora le toca a ${game.names[game.turn]}`, "good");
  floater("Turno de " + escapeHtml(game.names[game.turn]), "", 350);
}
function renderTurn() {
  const t = game.turn;
  $("hud-title").innerHTML = `<span class="turn-badge p${t + 1}">Turno de ${escapeHtml(game.names[t])}</span>`;
  $("input-box").classList.remove("p1", "p2"); $("input-box").classList.add("p" + (t + 1));
}
function escapeHtml(x) { return String(x).replace(/[&<>"']/g, (ch) => "&#" + ch.charCodeAt(0) + ";"); }
// Pantalla «Dos jugadores»
$("duo-secs").textContent = TURN_TIME;
for (const i of [0, 1]) {
  const inp = $("duo-n" + (i + 1));
  inp.value = save.settings["name" + (i + 1)] || "";
  inp.addEventListener("input", () => { save.settings["name" + (i + 1)] = inp.value.trim(); persist(); });
}
$("duo-link").addEventListener("click", () => { sfx.key(); sendChallenge(); });
$("duo-resume").addEventListener("click", () => { sfx.key(); showResume(); });
$("duo-pass").addEventListener("click", () => { sfx.key(); startLocalDuel(); });
$("duel-pass-no").addEventListener("click", () => { sfx.key(); $("duel-pass").classList.remove("active"); show("duo"); });
$("duel-pass-go").addEventListener("click", () => { $("duel-pass").classList.remove("active"); startDuelRound(); });
$("duo-turns").addEventListener("click", () => { sfx.key(); startTurns(); });
// Reto recibido: ?c=PRT&d=1234&p=85&n=7&de=Ana
let incomingDuel = null;
(function readDuelLink() {
  try {
    const q = new URLSearchParams(location.search), c = (q.get("c") || "").toUpperCase();
    let plates = q.has("m") ? q.get("m").split("-").slice(0, DUEL_ROUNDS).map(decodePlate) : [];
    if (plates.some((p) => !p)) plates = [];
    let plate = plates[0] || null;
    if (!plate && c.length === 3 && [...c].every((ch) => ch in LETTER_INDEX))
      plate = { combo: c, digits: /^\d{4}$/.test(q.get("d")) ? q.get("d") : "0000" };
    if (!plate) return;
    incomingDuel = {
      plates: plates.length ? plates : [plate],
      rival: { name: (q.get("de") || "Tu amigo").slice(0, 14), score: q.has("p") ? parseInt(q.get("p"), 10) || 0 : null,
      id: /^[a-z0-9]{4,12}$/.test(q.get("r") || "") ? q.get("r") : null, n: parseInt(q.get("n"), 10) || 0 },
      role: q.get("y") === "a" ? "a" : "b",
    };
    // Mi propio enlace, o uno que ya había aceptado: se sigue donde estaba.
    const id = incomingDuel.rival.id;
    if (id && [save.duelWait, save.duel].some((x) => x && x.id === id)) incomingDuel = null;
    history.replaceState(null, "", location.pathname);
  } catch (e) { }
})();
function showIncomingDuel() {
  if (!incomingDuel) return;
  const { plates, rival } = incomingDuel, plate = plates[0];
  $("duel-in-text").innerHTML = `<b>${escapeHtml(rival.name)}</b> te reta ` + (rival.score === null
    ? "a Matrículas" + (plates.length > 1 ? ` al mejor de ${plates.length} rondas, cada una con una matrícula distinta` : "") +
      ". La matrícula os sale a los dos a la vez.<br>¿Aceptas?"
    : `con esta matrícula:<br>${miniPlate(plate)}Ha sacado <b>${rival.score} puntos</b> (${rival.n} ${rival.n === 1 ? "palabra" : "palabras"}).<br>¿Le ganas?`);
  $("duel-in-name").value = myName();
  $("duel-in").classList.add("active");
}
$("duel-in-no").addEventListener("click", () => {
  $("duel-in").classList.remove("active");
  if (incomingDuel.rival.id) duelWrite(incomingDuel.rival.id, "go", 2);
});
$("duel-in-go").addEventListener("click", () => {
  $("duel-in").classList.remove("active");
  const name = $("duel-in-name").value.trim();
  if (name) { save.settings.name1 = $("duo-n1").value = name; persist(); }
  const { plates, rival } = incomingDuel;
  if (rival.id && rival.score === null) return openRoom({ role: incomingDuel.role, id: rival.id, plates, rival: { name: rival.name }, t: Date.now() });
  startDuel({ id: null, me: "b", rival: { name: rival.name }, plates,
    oldScore: rival.score === null ? null : { score: rival.score, n: rival.n } });
});
// Al abrir el juego: un reto recibido, la sala en la que se estaba esperando o un reto a medias.
function openPendingDuel() {
  const old = (x) => x && Date.now() - x.t > DUEL_TTL;
  if (old(save.duelWait)) delete save.duelWait;
  if (old(save.duel)) delete save.duel;
  if (incomingDuel) return showIncomingDuel();
  if (save.duelWait) return openRoom(save.duelWait);
  if (save.duel) showResume();
}

function startGame(cfg) {
  const W = WORLDS[cfg.world];
  track(`partida/${cfg.type}`, `Partida empezada: ${MODES[cfg.type].name}`);
  const replay = cfg.replay || [];
  const nFirst = cfg.type === "parking" ? PARKING_CARS : 1;
  let first = replay.slice(0, nFirst);
  if (first.length < nFirst) {
    const more = pickCombos(cfg.world, cfg.stage, nFirst - first.length, first.map((p) => comboIndex(p.combo)));
    first = first.concat(more.map((combo) => ({ combo })));
  }
  const time = cfg.origin === "turns" ? TURN_TIME : W.time + (cfg.type === "parking" ? PARKING_EXTRA_TIME : 0);
  game = Object.assign(cfg, {
    plates: first.map((p) => newPlate(p.combo, p.digits)),
    queue: replay.slice(nFirst),   // al repetir «Adelantar», los coches siguientes son los mismos
    cur: 0,
    found: [],                     // { idx, pts, plate, stem, root }
    foundSet: new Set(),
    score: 0,
    timeTotal: time,
    timeLeft: time,
    running: true,
    paused: false,
    busy: false,                   // cambiando de coche
    counted: false,                // ya sumada en las estadísticas
    input: "",
    lastTick: 0,
  });
  $("results").classList.remove("active");
  $("pause").classList.remove("active");
  $("stop").classList.remove("active");
  $("skip-btn").querySelector("small").textContent = cfg.relax ? "" : `−${SKIP_PENALTY} s`;
  show("game");
  try { menuTrack.currentTime = 0; } catch (e) { }
  scene.setTheme(W.theme);
  const p = curPlate();
  if (game.type === "parking") { carWrap.classList.add("hidden"); renderLot(); }
  else showCar(p.digits, p.combo, { night: THEMES[W.theme].night, color: p.color });

  $("hud-title").innerHTML = `<span class="mode-badge m-${game.type}">${MODES[game.type].ico} ${MODES[game.type].name}</span> ` +
    (game.type === "words" ? `<span class="no-overtake" title="Prohibido adelantar">${NO_OVERTAKE_SVG}</span> ` : "") +
    (cfg.origin === "stage" ? `${W.name} · ${cfg.stage + 1}/${STAGES_PER_WORLD}` : cfg.origin === "daily" ? "Matrícula del día" : cfg.origin === "duel" ? duelTitle() : `Libre · ${W.level}`);
  if (cfg.origin === "turns") renderTurn(); else $("input-box").classList.remove("p1", "p2");
  $("found-list").innerHTML = "";
  $("skip-btn").style.display = game.type === "overtake" ? "" : "none";
  updatePlateInfo();
  // Aviso informativo (con una «i») para que se entienda sin leer las instrucciones.
  setMsg(game.type === "words" ? "Forma todas las palabras que puedas con estas tres consonantes, en este orden"
    : game.type === "overtake" ? "Forma una palabra con estas tres consonantes, en este orden, para adelantar al coche"
    : "Toca un coche y forma una palabra con sus tres consonantes, en este orden, para aparcarlo", "info");
  // En «Adelantar», un ejemplo para que se entienda a la primera.
  if (game.type === "overtake") $("msg").insertAdjacentHTML("beforeend",
    `<span class="msg-ex">Ejemplo con <b>P R T</b>: <b>P</b>a<b>RT</b>e, <b>P</b>e<b>R</b>i<b>T</b>o, de<b>P</b>o<b>RT</b>e</span>`);
  if (cfg.origin === "turns") setMsg(`Empieza ${cfg.names[0]}. Una palabra cada uno con estas tres consonantes, en este orden. Pierde quien tarde más de ${TURN_TIME} s o repita.`, "info");
  updateHud();
  renderInput();
  // (La tarjeta «Cómo se juega» está desactivada: Pepe prefiere solo el aviso resumido.)
  showModeIntro();
}

// Señal de «prohibido adelantar» (en el modo Palabras no se adelanta: hay una sola matrícula).
const NO_OVERTAKE_SVG = `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17.5" fill="#fff" stroke="#d81e1e" stroke-width="5"/>
<g fill="#111"><rect x="21.5" y="15" width="10" height="10" rx="2"/><rect x="22" y="25" width="2.6" height="3.2" rx=".8"/><rect x="28.4" y="25" width="2.6" height="3.2" rx=".8"/></g>
<g fill="#d81e1e"><rect x="8.5" y="15" width="10" height="10" rx="2"/><rect x="9" y="25" width="2.6" height="3.2" rx=".8"/><rect x="15.4" y="25" width="2.6" height="3.2" rx=".8"/></g>
<g fill="#cfe3ff"><rect x="10" y="16.5" width="7" height="3.5" rx="1"/></g><g fill="#9ab"><rect x="23" y="16.5" width="7" height="3.5" rx="1"/></g></svg>`;

const HOW_TO = {
  overtake: ["Vas por la carretera detrás de un coche.",
    "Forma una palabra que lleve las tres consonantes de su matrícula, <b>en el mismo orden</b>. Puedes poner las vocales y otras letras que quieras entre medias.",
    "Cada palabra correcta adelanta a ese coche y aparece otro. ¡Adelanta a todos los que puedas antes de que se acabe el tiempo!",
    "Si te atascas, «Saltar» pasa al siguiente coche, pero cuesta 5 segundos."],
  parking: ["Hay seis coches aparcados.",
    "Toca uno y forma una palabra que lleve las tres consonantes de su matrícula, <b>en el mismo orden</b>. Puedes poner las vocales y otras letras que quieras entre medias.",
    "Cada palabra correcta aparca ese coche. ¡Aparca los seis antes de que se acabe el tiempo!"],
  words: [`${NO_OVERTAKE_SVG_SMALL()} Aquí no se adelanta: tienes una sola matrícula.`,
    "Forma <b>todas las palabras que puedas</b> con sus tres consonantes, en el mismo orden. Puedes poner las vocales y otras letras que quieras entre medias.",
    "Las palabras cortas suman más puntos, y la más corta posible vale todavía más."],
};
function NO_OVERTAKE_SVG_SMALL() { return `<span class="no-overtake">${NO_OVERTAKE_SVG}</span>`; }

function showHowTo() {
  const t = game.type;
  game.paused = true;
  $("howto-title").innerHTML = `<span class="mode-badge m-${t}">${MODES[t].ico} ${MODES[t].name}</span> Cómo se juega`;
  const example = `<div class="howto-ex">Ejemplo con <b>P R T</b>: <span><b>P</b>a<b>RT</b>e</span>, <span><b>P</b>e<b>R</b>i<b>T</b>o</span>, <span>de<b>P</b>o<b>RT</b>e</span></div>`;
  const how = voice.supported ? "Escribe la palabra con el teclado y pulsa ✓, o mantén pulsado el micrófono 🎤 y dila en voz alta."
    : "Escribe la palabra con el teclado y pulsa ✓.";
  $("howto-body").innerHTML = HOW_TO[t].map((s) => `<p>${s}</p>`).join("") + example + `<p>${how}</p>`;
  $("howto").classList.add("active");
}
$("howto-go").addEventListener("click", () => {
  $("howto").classList.remove("active");
  if (!game) return;
  save.seenHelp = save.seenHelp || {};
  save.seenHelp[game.type] = true;
  persist();
  game.paused = false;
  showModeIntro();
});

// En «Adelantar» el coche aparece a lo lejos y lo alcanzamos acelerando; mientras se acerca, el reloj espera.
function showModeIntro() {
  game.intro = false;
  if (game.type !== "overtake") return;
  game.intro = true;
  carAnim("approach-intro");
  scene.boost = 30;
  const g = game;
  setTimeout(() => { if (game === g) hideModeIntro(); }, 2000);
}
function hideModeIntro() {
  if (!game || !game.intro) return;
  game.intro = false;
}

function updatePlateInfo() {
  const p = curPlate(), c = p.combo;
  $("chip-letters").innerHTML = `<b>${c[0]} ${c[1]} ${c[2]}</b> · ${letterBase(c)} pts`;
  const nProper = p.total - p.common;
  $("chip-rarity").innerHTML = `Rareza <b>×${rarityMult(p.ease).toLocaleString("es-ES")}</b> · ${p.common} posibles` +
    (nProper ? ` + ${nProper} <i>nombres</i>` : "");
  renderKeyboard();
}

// Progreso para las estrellas: palabras (clásico) o coches resueltos.
function progress() {
  if (game.type === "words") return { n: game.found.length, total: game.plates[0].total };
  const n = game.plates.filter((p) => p.word).length;
  return { n, total: game.type === "parking" ? game.plates.length : 0 };
}
function currentStars() {
  if (game.origin !== "stage") return 0;
  const { n, total } = progress();
  return starsFor(game.world, game.type, n, total);
}

function updateHud() {
  $("hud-score").textContent = game.score;
  const t = Math.ceil(game.timeLeft);
  $("hud-time").textContent = game.relax ? "sin tiempo" : t + " s";
  $("timebar").style.transform = `scaleX(${game.relax ? 1 : Math.max(0, game.timeLeft / game.timeTotal)})`;
  $("timebar").parentElement.classList.toggle("warn", game.timeLeft <= 10);
  const { n, total } = progress();
  const label = game.type === "words" ? `<b>${n}</b> ${n === 1 ? "palabra" : "palabras"}`
    : game.type === "overtake" ? `<b>${n}</b> ${n === 1 ? "adelantado" : "adelantados"}`
    : `<b>${n}</b>/${total} aparcados`;
  if (game.origin === "turns") {
    const c = [0, 1].map((i) => game.found.filter((_, k) => k % 2 === i).length);
    $("hud-score").textContent = "";
    $("chip-found").innerHTML = game.names.map((nm, i) => `<span class="turn-badge p${i + 1}">${escapeHtml(nm)}: <b>${c[i]}</b></span>`).join(" ");
    return;
  }
  $("chip-found").innerHTML = label +
    (game.origin === "stage" ? ` · <span class="star">${starsText(currentStars())}</span>` : "");
}

function tickGame(dt) {
  if (!game || !game.running || game.paused || game.intro || game.relax) return;
  game.timeLeft -= dt;
  const t = Math.ceil(game.timeLeft);
  if (t <= 5 && t > 0 && t !== game.lastTick) { game.lastTick = t; sfx.tick(); }
  if (game.timeLeft <= 0) { game.timeLeft = 0; updateHud(); endGame(); return; }
  updateHud();
}

/* ---------- Aparcamiento en batería ---------- */
// Escena: el cielo y el paisaje de la ruta, un edificio con su acera y un aparcamiento en perspectiva
// con dos filas de tres plazas. Los coches están aparcados de morro hacia el edificio: se les ve la matrícula.

// Edificio de cada ruta: color de fachada, del rótulo y texto.
const LOT_BUILDINGS = {
  barrio:    { wall: "#f3e2c7", trim: "#c4553b", sign: "MERCADO",       tree: "tree" },
  ciudad:    { wall: "#c9b8a6", trim: "#5e7fa3", sign: "CENTRO COMERCIAL", tree: "tree" },
  carretera: { wall: "#f4efe4", trim: "#d32f2f", sign: "ÁREA DE SERVICIO", tree: "olive" },
  costa:     { wall: "#fbfbf6", trim: "#1b75d0", sign: "PLAYA",          tree: "palm" },
  montana:   { wall: "#8a6244", trim: "#3f2a1c", sign: "REFUGIO",        tree: "pine" },
  noche:     { wall: "#2a3150", trim: "#ffb43a", sign: "24 H",           tree: null },
  desierto:  { wall: "#e7c48f", trim: "#a0522d", sign: "GASOLINERA",     tree: "cactus" },
};

function lotGeometry(W, H) {
  const yv = -1.4 * H;                                  // punto de fuga (muy arriba: perspectiva suave)
  const bayW = (y) => (W / 3.05) * (y - yv) / (H - yv);  // anchura de una plaza a la altura y
  const rows = [{ y0: 0.42 * H, y1: 0.68 * H }, { y0: 0.71 * H, y1: 0.985 * H }];
  return { yv, bayW, rows, curb: 0.38 * H, sidewalk: 0.42 * H };
}

function drawLot(canvas, W, H) {
  const themeName = WORLDS[game.world].theme, th = THEMES[themeName], B = LOT_BUILDINGS[themeName];
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  const g = canvas.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const geo = lotGeometry(W, H);

  // Cielo y paisaje de la ruta (los mismos de la carretera).
  const sc = new Scene(canvas, { horizon: 0.24 });
  sc.w = W; sc.h = H; sc.dpr = dpr;
  sc.setTheme(themeName);
  g.drawImage(sc.renderBackground(), 0, 0, W, H);
  g.fillStyle = th.ground[0]; g.fillRect(0, 0.24 * H, W, H);

  // Edificio.
  const bx = W * 0.08, bw = W * 0.84, by = 0.13 * H, bh = geo.curb - by;
  g.fillStyle = B.wall; g.fillRect(bx, by, bw, bh);
  g.fillStyle = "rgba(0,0,0,.12)"; g.fillRect(bx, by + bh * 0.82, bw, bh * 0.18);
  g.fillStyle = B.trim; g.fillRect(bx - 4, by - 6, bw + 8, 8);
  // Escaparates y puerta.
  const glass = th.night ? "#ffd98a" : "#8fc4ec";
  for (let i = 0; i < 6; i++) {
    const wx = bx + bw * (0.05 + i * 0.155), ww = bw * 0.12;
    g.fillStyle = i === 2 || i === 3 ? (th.night ? "#ffe9b0" : "#5d7f99") : glass;
    g.fillRect(wx, by + bh * 0.42, ww, bh * 0.45);
    g.fillStyle = "rgba(255,255,255,.25)"; g.fillRect(wx + ww * 0.1, by + bh * 0.45, ww * 0.12, bh * 0.38);
  }
  // Rótulo.
  const fs = Math.max(10, Math.min(bh * 0.24, W * 0.045));
  g.font = `800 ${fs}px system-ui, sans-serif`;
  const tw = g.measureText(B.sign).width;
  g.fillStyle = B.trim; g.fillRect(W / 2 - tw / 2 - 10, by + bh * 0.08, tw + 20, fs * 1.45);
  g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(B.sign, W / 2, by + bh * 0.08 + fs * 0.75);
  // Señal azul de aparcamiento.
  const ps = Math.max(14, bh * 0.3), px = bx + bw * 0.03, py = by + bh * 0.06;
  g.fillStyle = "#1f4fbf"; g.fillRect(px, py, ps, ps);
  g.strokeStyle = "#fff"; g.lineWidth = 2; g.strokeRect(px + 2, py + 2, ps - 4, ps - 4);
  g.fillStyle = "#fff"; g.font = `900 ${ps * 0.7}px system-ui, sans-serif`; g.fillText("P", px + ps / 2, py + ps * 0.55);

  // Acera con bordillo.
  g.fillStyle = "#c9ccd3"; g.fillRect(0, geo.curb, W, geo.sidewalk - geo.curb);
  g.fillStyle = "#9aa0ab"; g.fillRect(0, geo.sidewalk - 3, W, 3);
  g.strokeStyle = "rgba(0,0,0,.12)"; g.lineWidth = 1;
  for (let x = 0; x < W; x += 18) { g.beginPath(); g.moveTo(x, geo.curb); g.lineTo(x - 6, geo.sidewalk - 3); g.stroke(); }

  // Asfalto.
  const asphalt = g.createLinearGradient(0, geo.sidewalk, 0, H);
  asphalt.addColorStop(0, shade(th.road, -0.1)); asphalt.addColorStop(1, th.road);
  g.fillStyle = asphalt; g.fillRect(0, geo.sidewalk, W, H - geo.sidewalk);

  // Líneas de las plazas (en perspectiva) y topes de rueda.
  const line = th.night ? "rgba(235,235,235,.75)" : "rgba(255,255,255,.9)";
  const X = (u, y) => W / 2 + u * geo.bayW(y);
  for (const r of geo.rows) {
    for (let u = -1.5; u <= 1.5; u += 1) {
      g.strokeStyle = line; g.lineWidth = Math.max(2, geo.bayW(r.y1) * 0.025);
      g.beginPath(); g.moveTo(X(u, r.y0), r.y0); g.lineTo(X(u, r.y1), r.y1); g.stroke();
    }
    g.beginPath(); g.moveTo(X(-1.5, r.y0), r.y0); g.lineTo(X(1.5, r.y0), r.y0); g.stroke();
  }
  // Calle entre filas con flecha pintada.
  g.fillStyle = line;
  const ay = (geo.rows[0].y1 + geo.rows[1].y0) / 2;
  g.fillRect(W * 0.04, ay - 1, W * 0.1, 2); g.fillRect(W * 0.86, ay - 1, W * 0.1, 2);

  // Farolas y árboles en la acera.
  const s = geo.bayW(geo.sidewalk) * 0.55;
  for (const [x, side] of [[W * 0.03, 1], [W * 0.97, -1]]) {
    if (B.tree) DRAW[B.tree](g, x + side * W * 0.04, geo.sidewalk - 2, s * 0.8, { h: 1, v: 0.4, side }, sc);
    DRAW.lamp(g, x, geo.sidewalk - 1, s * 0.5, { side: -side }, sc);
  }
}

function renderLot() {
  const lot = $("lot"), night = THEMES[WORLDS[game.world].theme].night;
  lot.innerHTML = `<canvas id="lot-bg"></canvas>` + game.plates.map((p, i) =>
    `<button class="bay" data-i="${i}"><div class="bay-car">${carSVG(p.color, p.digits, p.combo, night, true)}</div><div class="bay-plate"><i>E</i><span>${p.digits}</span><b>${p.combo}</b></div><div class="bay-word"></div></button>`).join("");
  layoutLot();
  updateLot();
}
// Coloca cada coche dentro de su plaza (fila de atrás más pequeña que la de delante).
function layoutLot() {
  if (!game || game.type !== "parking" || current !== "game") return;
  const lot = $("lot"), cv = $("lot-bg");
  if (!cv) return;
  const W = lot.clientWidth, H = lot.clientHeight;
  if (!W || !H) return;
  drawLot(cv, W, H);
  const geo = lotGeometry(W, H);
  // Todas las matrículas del mismo tamaño (las de la fila de atrás no se ven más pequeñas): el ancho
  // de la matrícula es el de la carrocería de un coche de la fila de atrás.
  const backBottom = geo.rows[0].y1 - (geo.rows[0].y1 - geo.rows[0].y0) * 0.06;
  const plateW = geo.bayW(backBottom) * 0.9 * 0.86, plateH = plateW * 0.27;
  lot.style.setProperty("--plate-w", plateW + "px");
  lot.style.setProperty("--plate-h", plateH + "px");
  lot.querySelectorAll(".bay").forEach((b, i) => {
    const r = geo.rows[Math.floor(i / 3)], u = (i % 3) - 1;
    const bottom = r.y1 - (r.y1 - r.y0) * 0.06;
    const w = geo.bayW(bottom) * 0.9, h = w * 222 / 320;
    b.style.width = w + "px"; b.style.height = h + "px";
    b.style.left = (W / 2 + u * geo.bayW(bottom) - w / 2) + "px";
    b.style.top = (bottom - h) + "px";
  });
}
function updateLot() {
  if (!game || game.type !== "parking") return;
  $("lot").querySelectorAll(".bay").forEach((b, i) => {
    const p = game.plates[i];
    b.classList.toggle("sel", i === game.cur && game.running);
    b.classList.toggle("done", !!p.word);
    b.querySelector(".bay-word").textContent = p.word ? DISPS[p.word.idx].split("/")[0] : "";
  });
}
$("lot").addEventListener("click", (e) => {
  const b = e.target.closest(".bay");
  if (!b || !game || !game.running || game.paused) return;
  const i = +b.dataset.i;
  if (game.plates[i].word) { setMsg("Ese coche ya está resuelto", ""); return; }
  if (i === game.cur) return;
  sfx.key();
  game.cur = i;
  game.input = ""; game.rejected = false;
  updatePlateInfo(); updateLot(); renderInput();
  const c = curPlate().combo;
  setMsg(`${c[0]}, ${c[1]} y ${c[2]} en ese orden`, "");
});

/* ---------- Adelantamientos ---------- */

function nextCar(skipped) {
  game.busy = true;
  if (skipped) carLeave();
  else { scene.camTarget = -CAMX; scene.boost = 20; carAnim("overtaken"); }
  setTimeout(() => {
    if (!game || !game.running) return;
    const seen = game.plates.map((p) => comboIndex(p.combo));
    const next = game.queue.shift() || { combo: pickCombos(game.world, game.stage, 1, seen)[0] };
    game.plates.push(newPlate(next.combo, next.digits));
    game.cur = game.plates.length - 1;
    scene.camTarget = CAMX;
    const p = curPlate();
    showCar(p.digits, p.combo, { night: THEMES[WORLDS[game.world].theme].night, color: p.color, from: "far" });
    game.busy = false;
    game.input = ""; game.rejected = false;
    updatePlateInfo(); updateHud(); renderInput();
  }, skipped ? 650 : 950);
}

$("skip-btn").addEventListener("click", () => {
  if (!game || !game.running || game.paused || game.busy || game.type !== "overtake") return;
  cancelVoice();
  curPlate().skipped = true;
  if (!game.relax) {
    game.timeLeft = Math.max(0.5, game.timeLeft - SKIP_PENALTY);
    floater(`−${SKIP_PENALTY} s`, "coche saltado");
  }
  setMsg("Saltado. Siguiente coche…", "");
  sfx.bad();
  nextCar(true);
});

/* ---------- Teclado ---------- */

// Teclado al estilo del iPhone / WhatsApp: letras que ocupan todo el ancho, borrar al final de la
// tercera fila y una barra ancha abajo para aceptar la palabra.
const KB_ROWS = ["QWERTYUIOP", "ASDFGHJKLÑ", "_ZXCVBNM<", ">"];
function renderKeyboard() {
  const kb = $("keyboard");
  kb.innerHTML = "";
  const plate = game ? curPlate().combo : "";
  for (const row of KB_ROWS) {
    const r = document.createElement("div");
    r.className = "kb-row";
    for (const ch of row) {
      if (ch === "_") { const sp = document.createElement("span"); sp.className = "kb-gap"; r.appendChild(sp); continue; }
      const k = document.createElement("button");
      k.className = "key";
      if (ch === "<") { k.classList.add("wide", "func"); k.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M11 9l6 6M17 9l-6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'; k.dataset.k = "back"; k.setAttribute("aria-label", "Borrar"); }
      else if (ch === ">") { k.classList.add("enter"); k.textContent = "✓ Aceptar"; k.dataset.k = "enter"; }
      else { k.textContent = ch; k.dataset.k = ch; if (plate.includes(ch)) k.classList.add("plate"); }
      r.appendChild(k);
    }
    kb.appendChild(r);
  }
}

// Un toque en el hueco entre teclas cuenta como la tecla más cercana (en el iPhone no se pierde ninguna pulsación).
function nearestKey(e) {
  const k = e.target.closest && e.target.closest(".key");
  if (k) return k;
  let best = null, bd = Infinity;
  for (const key of $("keyboard").querySelectorAll(".key")) {
    const r = key.getBoundingClientRect();
    const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right);
    const dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
    const d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = key; }
  }
  return bd < 30 * 30 ? best : null;
}
// Al pulsar una letra se ve ampliada encima del dedo, como en el teclado del iPhone.
const keyPop = document.createElement("div");
keyPop.id = "key-pop";
document.body.appendChild(keyPop);
let keyPopTimer = null;
function showKeyPop(k) {
  if (k.dataset.k.length !== 1) return;
  const r = k.getBoundingClientRect();
  keyPop.textContent = k.dataset.k;
  keyPop.classList.toggle("plate", k.classList.contains("plate"));
  keyPop.style.left = r.left + r.width / 2 + "px";
  keyPop.style.top = r.top + "px";
  keyPop.classList.add("on");
  clearTimeout(keyPopTimer);
  keyPopTimer = setTimeout(() => keyPop.classList.remove("on"), 160);
}

let backRepeat = null;
$("keyboard").addEventListener("pointerdown", (e) => {
  const k = nearestKey(e);
  if (!k) return;
  e.preventDefault();
  k.classList.add("down");
  setTimeout(() => k.classList.remove("down"), 90);
  showKeyPop(k);
  pressKey(k.dataset.k);
  if (k.dataset.k === "back") {
    clearInterval(backRepeat);
    const started = Date.now();
    backRepeat = setInterval(() => { if (Date.now() - started > 400) pressKey("back"); }, 70);
  }
});
for (const ev of ["pointerup", "pointercancel"]) document.addEventListener(ev, () => clearInterval(backRepeat));

document.addEventListener("keydown", (e) => {
  if (current !== "game" || !game) return;
  if (e.key === "Escape") { togglePause(); return; }
  if (e.key === "Enter") pressKey("enter");
  else if (e.key === "Backspace") pressKey("back");
  else if (/^[a-zñA-ZÑ]$/.test(e.key)) pressKey(e.key.toUpperCase());
});

function pressKey(k) {
  if (!game || !game.running || game.paused) return;
  if (game.intro) { hideModeIntro(); if (k === "enter") return; }
  if (k === "enter") return submitWord();
  // Tras un fallo, la siguiente letra empieza una palabra nueva; «borrar» permite corregirla.
  if (game.rejected && k !== "back") game.input = "";
  game.rejected = false;
  if (k === "back") game.input = game.input.slice(0, -1);
  else if (game.input.length < 22) game.input += k.toLowerCase();
  sfx.key();
  $("input-box").classList.remove("shake", "ok");
  renderInput();
}

function renderInput() {
  const w = game.input;
  const pos = matchPartial(w, curPlate().combo);
  let html = "";
  for (let i = 0; i < w.length; i++) html += pos.includes(i) ? `<span class="hit">${w[i]}</span>` : w[i];
  $("input-text").innerHTML = html;
}

// Coincidencia voraz de las letras de la matrícula para resaltarlas mientras se escribe.
function matchPartial(word, combo) {
  const out = [];
  let from = 0;
  for (const ch of combo.toLowerCase()) {
    const i = word.indexOf(ch, from);
    if (i < 0) break;
    out.push(i); from = i + 1;
  }
  return out;
}

function setMsg(text, cls) {
  const m = $("msg");
  m.textContent = text;
  m.className = cls;
}

function rejectWord(text) {
  game.rejected = true;
  setMsg(text, "bad");
  const box = $("input-box");
  box.classList.remove("shake", "ok"); void box.offsetWidth; box.classList.add("shake");
  sfx.bad(); vibrate([30, 40, 30]);
  return false;
}

// Devuelve true si la palabra se acepta.
function submitWord() {
  const w = normalize(game.input);
  if (!w) return false;
  if (game.busy) return false;
  const p = curPlate(), c = p.combo;
  if (game.type === "parking" && p.word) return rejectWord("Este coche ya está resuelto: toca otro");
  if (w.length < 3) return rejectWord("Demasiado corta");
  if (!matchPositions(w, c)) return rejectWord(`Tiene que llevar ${c[0]}, ${c[1]} y ${c[2]} en ese orden`);
  if (game.foundSet.has(w) && game.origin === "turns") {
    game.loseWhy = `repitió ${w.toUpperCase()}`;
    rejectWord(`¡${w.toUpperCase()} ya estaba dicha!`);
    endGame();
    return false;
  }
  if (game.foundSet.has(w)) return rejectWord(game.type === "words" ? "¡Esa ya la tienes!" : "Esa ya la has usado");
  if (!p.solSet.has(w)) {
    const i = WORD_INDEX.get(w);
    return rejectWord(i !== undefined && isProper(i) ? "Los nombres propios están desactivados en Ajustes" : "No está en el diccionario");
  }

  const idx = WORD_INDEX.get(w);
  const proper = isProper(idx);
  // Palabras de la misma familia que otra ya dicha (morder -> mordido) puntúan menos.
  const st = stem(w);
  const rel = game.found.find((f) => sameRoot(f.stem, st));
  let pts = wordPoints(w, c, p.ease, p.minLen, proper);
  const use = proper ? null : wordUse(w);
  if (rel) pts = Math.round(pts * ROOT_MULT);
  const prevStars = currentStars();
  game.found.push({ idx, pts, plate: game.cur, stem: st, root: rel ? rel.idx : -1 });
  game.foundSet.add(w);
  countPlay();
  game.score += pts;
  game.input = "";
  if (game.type !== "words") p.word = { idx, pts };

  const disp = DISPS[idx].split("/")[0];
  const chip = document.createElement("span");
  chip.className = "word-chip" + (proper ? " proper" : "") + (rel ? " related" : "") + (use && use[1] >= 1.8 ? " rare" : "") + (game.origin === "turns" ? " p" + (game.turn + 1) : "");
  chip.innerHTML = `${disp}<small>+${pts}</small>`;
  if (use) chip.title = "Palabra " + use[0] + (use[1] > 1 ? " (×" + use[1].toLocaleString("es-ES") + ")" : "");
  $("found-list").prepend(chip);

  const shortest = w.length <= p.minLen;
  const notes = [];
  if (shortest) notes.push("la más corta ×1,5");
  if (proper) notes.push("nombre propio ×0,5");
  if (rel) notes.push(`misma raíz que ${DISPS[rel.idx].split("/")[0].toUpperCase()} ×0,5`);
  setMsg(`¡${disp.toUpperCase()}!` + (notes.length ? " " + notes.join(" · ") : ""), "good");
  const box = $("input-box");
  box.classList.remove("shake"); box.classList.add("ok");
  if (game.origin !== "turns") floater(`+${pts}`, rel ? "misma raíz" : shortest ? "¡la más corta!" : proper ? "nombre propio" : "");
  sfx.ok(); vibrate(25);

  const nowStars = currentStars();
  if (nowStars > prevStars) { setTimeout(sfx.star, 250); floater("★".repeat(nowStars), "", 300); }
  renderInput();
  updateHud();

  if (game.origin === "turns") {
    const commonFound = game.found.filter((f) => !isProper(f.idx)).length;
    if (p.common && commonFound === p.common) setTimeout(() => game && game.running && endGame(true), 600);
    else nextTurn(disp.toUpperCase());
  } else if (game.type === "words") {
    // Se acaba antes de tiempo al encontrar todas las palabras del diccionario (los nombres propios son un extra).
    const commonFound = game.found.filter((f) => !isProper(f.idx)).length;
    if (p.common && commonFound === p.common) setTimeout(() => game && game.running && endGame(true), 600);
  } else if (game.type === "overtake") {
    nextCar(false);
  } else {
    const next = game.plates.findIndex((q, i) => !q.word && i !== game.cur);
    updateLot();
    if (next < 0) setTimeout(() => game && game.running && endGame(true), 600);
    else {
      // Pasa solo al siguiente coche sin resolver.
      let n = game.cur;
      do n = (n + 1) % game.plates.length; while (game.plates[n].word);
      game.cur = n;
      updatePlateInfo(); updateLot(); renderInput();
    }
  }
  return true;
}

function floater(text, sub, delay = 0) {
  setTimeout(() => {
    const f = document.createElement("div");
    f.className = "floater";
    f.innerHTML = text + (sub ? `<small>${sub}</small>` : "");
    $("float-layer").appendChild(f);
    setTimeout(() => f.remove(), 1200);
  }, delay);
}

/* ---------- Dictado por voz ---------- */
// En la app de Android se usa el reconocedor del sistema (window.AndroidVoice, ver VoiceInput.kt);
// en un navegador (Safari del iPhone, Chrome…), la Web Speech API.
// El botón del micrófono funciona de dos maneras:
//  · toque corto: escucha hasta que te callas (como antes);
//  · mantener pulsado: escucha todo el rato mientras lo tengas pulsado; puedes decir varias palabras
//    seguidas y al soltar se procesa lo que falte.

const WebSpeech = window.SpeechRecognition || window.webkitSpeechRecognition;
const voice = {
  native: !!(window.AndroidVoice && window.AndroidVoice.isAvailable()),
  listening: false,
  holding: false,  // el dedo sigue sobre el botón
  web: null,
  readyAt: 0,      // cuándo empezó a escuchar de verdad
  retried: false,
};
// Dentro de un marco (p. ej. la vista previa publicada en claude.ai) el navegador no deja usar el micrófono.
let framed = false;
try { framed = window.self !== window.top; } catch (e) { framed = true; }
voice.supported = voice.native || (!!WebSpeech && !framed);
if (!voice.supported) $("mic-btn").style.display = "none";

const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const VOICE_ERRORS = {
  nomatch: "No te he entendido. Prueba otra vez",
  permission: IS_IOS ? "Sin permiso para el micrófono (Ajustes › Safari › Micrófono, y Siri activado)" : "Sin permiso para usar el micrófono",
  network: "El dictado necesita conexión a internet",
  busy: "El micrófono está ocupado, prueba otra vez",
  language: "El dictado en español no está disponible",
  other: "No se ha podido usar el dictado",
};

function setMicState(state) {
  setTimeout(musicUpdate, 0);
  $("mic-btn").className = state + (voice.holding ? " holding" : "");
  $("input-box").classList.toggle("listening", state === "listening" || state === "starting");
  if (state === "starting") $("input-text").textContent = "un momento…";
  if (state === "listening") $("input-text").textContent = voice.holding ? "¡habla! (suelta al acabar)" : "¡habla!";
}

function startVoice(retry) {
  if (!game || !game.running || game.paused) return;
  voice.listening = true;
  if (!retry) voice.retried = false;
  setMicState("starting");
  if (!retry) setMsg("", "");
  if (voice.native) {
    if (window.AndroidVoice.setHints) {
      try { window.AndroidVoice.setHints(JSON.stringify(voiceHints())); } catch (e) { }
    }
    return window.AndroidVoice.start();
  }
  const r = new WebSpeech();
  r.lang = "es-ES";
  r.interimResults = true;
  r.maxAlternatives = 5;
  r.continuous = voice.holding; // pulsado: no se corta en los silencios
  r.onstart = () => { if (voice.web === r) window.onVoice({ type: "ready", texts: [] }); };
  r.onresult = (e) => {
    if (voice.web !== r) return;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      window.onVoice({ type: res.isFinal ? "final" : "partial", texts: [...res].map((a) => a.transcript) });
    }
  };
  r.onerror = (e) => voice.web === r && window.onVoice({ type: "error", texts: [
    e.error === "no-speech" || e.error === "aborted" ? "nomatch" : e.error === "not-allowed" || e.error === "service-not-allowed" ? "permission"
      : e.error === "network" ? "network" : "other"] });
  r.onend = () => { if (voice.web === r) window.onVoice({ type: "end", texts: [] }); };
  voice.web = r;
  try { r.start(); } catch (e) { window.onVoice({ type: "error", texts: ["busy"] }); }
}

function stopVoice() {
  if (voice.native) window.AndroidVoice.stop();
  else if (voice.web) voice.web.stop();
}

function cancelVoice() {
  voice.holding = false;
  if (!voice.listening) return;
  voice.listening = false;
  setMicState("");
  if (voice.native) window.AndroidVoice.stop();
  else if (voice.web) { const r = voice.web; voice.web = null; r.abort(); }
  if (game) renderInput();
}

// Mientras se mantiene pulsado, al acabar una frase se vuelve a escuchar.
function keepListening() {
  if (voice.holding && game && game.running && !game.paused) { startVoice(true); return true; }
  return false;
}

window.onVoice = (ev) => {
  if (!voice.listening) return; // cancelado (pausa, fin de partida…)
  switch (ev.type) {
    case "ready":
      // Sin sonido ni vibración: el micrófono los oiría y cortaría la escucha.
      voice.readyAt = Date.now();
      setMicState("listening");
      break;
    case "partial":
      if (ev.texts[0]) $("input-text").textContent = ev.texts[0].toLowerCase();
      break;
    case "final":
      // En modo continuo (web, pulsado) llegan varios «final» sin que termine la escucha.
      if (!voice.native && voice.web && voice.web.continuous) { handleSpoken(ev.texts); break; }
      voice.listening = false;
      setMicState("");
      handleSpoken(ev.texts);
      keepListening();
      break;
    case "end":
      voice.listening = false;
      setMicState("");
      if (!keepListening()) renderInput();
      break;
    case "error":
      if (ev.texts[0] === "nomatch" && voice.holding) { voice.listening = false; keepListening(); break; }
      // Si no entiende nada justo al empezar (habla antes de tiempo, un ruido…), reintenta una vez sin avisar.
      if (ev.texts[0] === "nomatch" && !voice.retried && Date.now() - voice.readyAt < 3000) {
        voice.retried = true;
        console.log("voz: sin resultado al empezar, reintento");
        startVoice(true);
        break;
      }
      voice.listening = false;
      voice.holding = false;
      setMicState("");
      renderInput();
      setMsg(VOICE_ERRORS[ev.texts[0]] || VOICE_ERRORS.other, "bad");
      break;
  }
};

// Recibe las alternativas del reconocedor (de más a menos probable) y envía las palabras válidas.
function handleSpoken(texts) {
  if (!game || !game.running || game.paused) return;
  const p = curPlate();
  const isNew = (n) => p.solSet.has(n) && !game.foundSet.has(n);
  // Lo que se oye igual pero se escribe distinto («baca»/«vaca», «hola»/«ola», «caza»/«casa»…) se corrige
  // a la palabra válida de la matrícula que suena igual.
  const alts = texts.map((t) => spokenWords(t, p).map((w) => (isNew(w) ? w : soundFix(w, p, isNew) || w)));
  // La primera alternativa que tenga alguna palabra válida; en el modo clásico se envían todas las que traiga
  // (así se pueden dictar varias seguidas), pero no se mezclan alternativas distintas.
  const best = alts.find((a) => a.some(isNew));
  console.log(`voz [${p.combo}] alternativas: ${JSON.stringify(texts)} -> ${best ? "acepta " + best.filter(isNew).join(", ") : "ninguna válida"}`);
  if (best) {
    for (const n of new Set(best)) {
      if (!isNew(n)) continue;
      game.input = n;
      // En «Adelantar» y «Aparcar» vale una palabra por coche.
      if (submitWord() && game.type !== "words") break;
    }
    return;
  }
  // Ninguna vale: se muestra la que más se parece a la matrícula para que se vea por qué no vale.
  const words = alts.flat();
  if (!words.length) { renderInput(); return setMsg(VOICE_ERRORS.nomatch, "bad"); }
  const score = (n) => matchPartial(n, p.combo).length * 100 + n.length;
  const closest = words.reduce((a, b) => (score(b) > score(a) ? b : a));
  game.input = closest;
  game.rejected = false;
  renderInput();
  submitWord();
}

// Clave de pronunciación en español: b/v, h muda, ll/y, c/z/s, g/j, qu/k, letras dobles…
function soundKey(n) {
  return n.replace(/ch/g, "ç").replace(/h/g, "").replace(/[vw]/g, "b").replace(/ll/g, "y")
    .replace(/qu/g, "k").replace(/gu(?=[ei])/g, "ğ").replace(/g(?=[ei])/g, "j").replace(/ğ/g, "g")
    .replace(/c(?=[ei])/g, "s").replace(/z/g, "s").replace(/c/g, "k").replace(/x/g, "ks")
    .replace(/y$/, "i").replace(/(.)\1+/g, "$1");
}
// Distancia de edición limitada a 1 (para palabras largas mal oídas en una letra).
function within1(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diff > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return diff + (a.length - i) + (b.length - j) <= 1;
}
function soundFix(w, p, isNew) {
  if (w.length < 3) return null;
  if (!p.soundMap) {
    p.soundMap = new Map();
    for (const i of p.sols) { const k = soundKey(NORMS[i]); if (!p.soundMap.has(k)) p.soundMap.set(k, []); p.soundMap.get(k).push(NORMS[i]); }
  }
  const k = soundKey(w);
  const same = (p.soundMap.get(k) || []).find(isNew);
  if (same) return same;
  if (k.length < 6) return null;
  for (const [k2, list] of p.soundMap) if (within1(k, k2)) { const n = list.find(isNew); if (n) return n; }
  return null;
}
// Palabras válidas aún sin decir, para que el reconocedor del móvil las tenga en cuenta (las más cortas primero).
function voiceHints() {
  if (!game || !game.running) return [];
  const p = curPlate();
  return p.sols.filter((i) => !isProper(i) && !game.foundSet.has(NORMS[i])).slice(0, 100).map((i) => DISPS[i]);
}

// Palabras de una alternativa, juntando las que el reconocedor parte en dos («mi asma» -> miasma).
function spokenWords(text, p) {
  const toks = text.split(/[^\p{L}]+/u).map(normalize).filter(Boolean);
  if (toks.length > 1 && p.solSet.has(toks.join(""))) return [toks.join("")];
  const out = [], used = new Set();
  for (let i = 0; i + 1 < toks.length; i++) {
    const joined = toks[i] + toks[i + 1];
    if (!used.has(i) && p.solSet.has(joined)) { out.push(joined); used.add(i).add(i + 1); }
  }
  toks.forEach((t, i) => { if (!used.has(i)) out.push(t); });
  return out;
}

// Sin sonido de tecla: el micrófono lo oiría.
const HOLD_MS = 350;
let micDownAt = 0, micWasListening = false;
const micBtn = $("mic-btn");
micBtn.addEventListener("contextmenu", (e) => e.preventDefault());
micBtn.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  if (!game || !game.running || game.paused) return;
  try { micBtn.setPointerCapture(e.pointerId); } catch (err) { }
  micDownAt = Date.now();
  micWasListening = voice.listening;
  if (voice.listening) { voice.holding = false; return stopVoice(); } // un toque mientras escucha: parar
  voice.holding = true;
  startVoice();
});
function micRelease() {
  if (!micDownAt) return;
  const held = Date.now() - micDownAt;
  micDownAt = 0;
  if (micWasListening || !voice.holding) return;
  voice.holding = false;
  if (held >= HOLD_MS) {
    // Se ha soltado tras mantenerlo: termina y procesa lo dicho.
    if (voice.listening) stopVoice();
  } else if (voice.web && voice.web.continuous) {
    // Toque corto: sigue escuchando hasta el silencio, pero el reconocedor web ya arrancó en continuo.
    const r = voice.web; voice.web = null; r.abort();
    startVoice(true);
  }
  setMicState(voice.listening ? ($("mic-btn").classList.contains("listening") ? "listening" : "starting") : "");
}
micBtn.addEventListener("pointerup", micRelease);
micBtn.addEventListener("pointercancel", micRelease);

/* ---------- Pausa ---------- */

function togglePause(force) {
  if (!game || !game.running) return;
  game.paused = force !== undefined ? force : !game.paused;
  if (game.paused) cancelVoice();
  $("pause").classList.toggle("active", game.paused && !$("stop").classList.contains("active"));
  if (!game.paused) $("stop").classList.remove("active");
  musicUpdate();
}
// Señal de STOP: pausa y pregunta si terminar (ver soluciones) o salir al menú.
function openStop() {
  if (!game || !game.running) return;
  $("pause").classList.remove("active");
  $("stop").classList.add("active");
  togglePause(true);
}
$("stop-btn").addEventListener("click", () => { sfx.key(); openStop(); });
$("stop-cancel").addEventListener("click", () => togglePause(false));
function backToMenu() {
  const o = game && game.origin;
  show(o === "stage" ? "map" : o === "daily" ? "home" : o === "duel" || o === "turns" ? "duo" : "free");
}
$("pause-btn").addEventListener("click", () => togglePause(true));
$("resume-btn").addEventListener("click", () => togglePause(false));
$("giveup-btn").addEventListener("click", () => { togglePause(false); endGame(); });
$("quit-btn").addEventListener("click", () => {
  game.running = false;
  duelStopPoll();
  cancelVoice();
  $("pause").classList.remove("active");
  $("stop").classList.remove("active");
  backToMenu();
});
window.onAppPause = () => { if (current === "game") togglePause(true); };
document.addEventListener("visibilitychange", () => { if (document.hidden) window.onAppPause(); });

/* ---------- Fin de partida y soluciones ---------- */

const freeKey = (type, w) => (type === "words" ? String(w) : type + "-" + w);

function endGame(allFound) {
  if (!game.running) return;
  game.running = false;
  countPlay();
  cancelVoice();
  musicUpdate();
  sfx.end(); vibrate([60, 60, 120]);
  if (game.type !== "parking") carLeave();
  updateLot();

  let unlockMsg = "", record = false, stars = 0;

  if (game.origin === "stage") {
    stars = currentStars();
    const key = game.world + "-" + game.stage;
    const prev = stageRec(game.world, game.stage);
    const wasCleared = worldCleared(game.world);
    const nextWasUnlocked = game.stage + 1 < STAGES_PER_WORLD && stageUnlocked(game.world, game.stage + 1);
    record = game.score > prev.best && prev.best > 0;
    save.stages[key] = { stars: Math.max(prev.stars, stars), best: Math.max(prev.best, game.score) };
    persist();
    if (!wasCleared && worldCleared(game.world) && game.world + 1 < WORLDS.length)
      unlockMsg = `🔓 ¡Nueva ruta desbloqueada: ${WORLDS[game.world + 1].name}!`;
    else if (!nextWasUnlocked && game.stage + 1 < STAGES_PER_WORLD && stageUnlocked(game.world, game.stage + 1))
      unlockMsg = `🔓 Pantalla ${game.stage + 2} desbloqueada (${MODES[STAGE_MODES[game.stage + 1]].name})`;
    else if (!wasCleared && worldCleared(game.world))
      unlockMsg = "🏆 ¡Has completado todas las rutas!";
  } else if (game.origin === "daily") {
    save.daily = save.daily || {};
    if (!save.daily[game.day]) { save.daily[game.day] = { score: game.score, n: game.found.length }; persist(); }
  } else if (game.origin === "turns") {
    if (!allFound) { game.loser = game.turn; game.loseWhy = game.loseWhy || "se quedó en blanco"; }
  } else if (game.origin === "duel") {
    const words = game.found.map((f) => NORMS[f.idx]), mineNow = !duel.local || localPlayer() === 0;
    (mineNow ? duel.mine : duel.theirs)[duel.round] = { score: game.score, n: words.length, words };
    duel.solsOf[duel.round] = findSolutions(game.plates[0].combo, true);
    duelPublish(duel.round);
    saveDuel();
    game.passOn = duel.local && duel.turn === 0;   // falta el otro: no se enseñan las soluciones
  } else if (!game.relax) {
    const k = freeKey(game.type, game.world);
    const prev = save.free[k] || 0;
    record = game.score > prev && prev > 0;
    if (game.score > prev) { save.free[k] = game.score; persist(); }
  }

  track(`fin/${game.type}/ruta-${game.world + 1}`, `Partida terminada: ${MODES[game.type].name}, ruta ${game.world + 1}`);
  if (unlockMsg.includes("Nueva ruta")) track(`ruta-desbloqueada/${game.world + 2}`, `Ruta ${game.world + 2} desbloqueada`);

  // Buen resultado (partidas normales): récord, 3 estrellas, todas encontradas o ruta nueva -> botón Compartir
  game.brag = (game.origin === "stage" || game.origin === "free") && game.score > 0 &&
    (record || stars === 3 || allFound || unlockMsg.startsWith("🔓 ¡Nueva") || unlockMsg.startsWith("🏆"))
    ? { record, stars, allFound, unlockMsg } : null;
  if (game.passOn) { duel.turn = 1; return void setTimeout(showPass, 900); }
  setTimeout(() => showResults({ stars, record, unlockMsg, allFound }), 700);
}

function highlight(disp, combo) {
  return disp.split("/").map((v) => {
    const pos = matchPositions(normalize(v), combo) || [];
    let out = "";
    for (let i = 0; i < v.length; i++) out += pos.includes(i) ? `<u>${v[i]}</u>` : v[i];
    return out;
  }).join(" / ");
}
const miniPlate = (p) => `<div class="mini-plate"><i>E</i>${p.digits} <b>${p.combo}</b></div>`;

const SOL_PAGE = 250;
function showResults({ stars, record, unlockMsg, allFound }) {
  const g = game, W = WORLDS[g.world];
  $("res-plate").innerHTML = g.type === "words" ? miniPlate(g.plates[0]) : `<div class="res-mode">${MODES[g.type].name}</div>`;
  const starBox = $("res-stars");
  if (g.origin === "stage") {
    starBox.style.display = "";
    starBox.innerHTML = [0, 1, 2].map((i) => `<span class="${i < stars ? "on" : ""}">★</span>`).join("");
    if (stars) setTimeout(sfx.star, 300);
  } else starBox.style.display = "none";
  $("res-score").textContent = g.score;
  const { n, total } = progress();
  let sub;
  if (g.type === "words") {
    sub = `${n} de ${total} palabras posibles`;
    if (allFound) sub = "¡Las has encontrado todas! " + sub;
  } else if (g.type === "overtake") {
    const skipped = g.plates.filter((p) => p.skipped).length;
    sub = `Has adelantado ${n} ${n === 1 ? "coche" : "coches"}` + (skipped ? ` · ${skipped} ${skipped === 1 ? "saltado" : "saltados"}` : "");
  } else {
    sub = allFound ? `¡Has resuelto los ${total} coches!` : `${n} de ${total} coches resueltos`;
  }
  const related = g.found.filter((f) => f.root >= 0).length;
  if (related) sub += ` · ${related} de la misma raíz (×0,5)`;
  if (record) sub += " · ¡Nuevo récord!";
  if (g.origin === "stage" && !stars) {
    const thr = g.type === "overtake" ? W.overtake[0] : g.type === "parking" ? W.park[0] : W.stars[0];
    const need = total ? Math.min(thr, total) : thr;
    sub += ` · Necesitas ${need} para pasar`;
  }
  if (g.origin === "duel" && duel.plates.length > 1) sub = `Ronda ${duel.round + 1} de ${duel.plates.length} · ` + sub;
  if (g.origin === "turns") {
    const counts = [0, 1].map((i) => g.found.filter((_, k) => k % 2 === i).length);
    sub = (g.loser === undefined ? "¡Empate! Habéis dicho todas las palabras posibles."
      : `¡Gana ${g.names[1 - g.loser]}! ${g.names[g.loser]} ${g.loseWhy}.`) +
      ` · ${g.names[0]}: ${counts[0]} · ${g.names[1]}: ${counts[1]} palabras`;
    $("res-score").parentElement.style.display = "none";
  } else if (g.origin === "duel" && duel.local) {
    sub = `Ronda ${duel.round + 1} de ${duel.plates.length} · ${duoName(0)}: ${duel.mine[duel.round].n} · ${duoName(1)}: ${duel.theirs[duel.round].n} palabras de ${total}`;
    $("res-score").parentElement.style.display = "none";
  } else $("res-score").parentElement.style.display = "";
  $("res-sub").textContent = sub;
  $("res-unlock").textContent = unlockMsg;
  if (g.origin === "daily" && save.daily && save.daily[g.day]) showDailyRank(g.day, save.daily[g.day].n);

  $("res-sol-title").innerHTML = (g.type === "words" ? "Todas las soluciones" : "Soluciones de cada matrícula") +
    ` <small>toca una para ver su definición</small>`;
  if (g.type === "words") renderSolutions(SOL_PAGE);
  else renderPlateSolutions();

  $("res-share").style.display = g.origin === "daily" || g.origin === "duel" || g.brag ? "" : "none";
  $("res-share").textContent = "Compartir";
  $("res-retry").style.display = g.origin === "daily" ? "none" : "";
  $("res-retry").textContent = g.origin === "turns" ? "Revancha" : g.origin === "duel" ? "Revancha" : "Otra vez";
  const next = $("res-next");
  if (g.origin === "daily" || g.origin === "duel" || g.origin === "turns") next.style.display = "none";
  else if (g.origin === "free") { next.textContent = "Otra"; next.style.display = ""; }
  else {
    const nx = nextStage(g.world, g.stage);
    next.textContent = "Siguiente";
    next.style.display = nx && stageUnlocked(nx[0], nx[1]) ? "" : "none";
  }
  $("results").classList.add("active");
  if (g.origin === "duel") renderDuelResult();
}

// Enlace a la definición: la RAE para las palabras y Wikipedia para los nombres propios.
function wordLink(i, found, combo, rival) {
  const first = DISPS[i].split("/")[0];
  const url = isProper(i) ? "https://es.wikipedia.org/wiki/" + encodeURIComponent(first) : "https://dle.rae.es/" + encodeURIComponent(first);
  const cls = (found ? "found " : "") + (rival ? "rival " : "") + (isProper(i) ? "proper" : "");
  return `<a class="${cls}" href="${url}" target="_blank" rel="noopener">${highlight(DISPS[i], combo)}</a>`;
}

function renderSolutions(limit) {
  const g = game, p = g.plates[0], box = $("solutions");
  box.innerHTML = "";
  box.scrollTop = 0;
  const addGroup = (title, list) => {
    const sec = document.createElement("div");
    sec.className = "sol-group";
    sec.innerHTML = `<h4>${title}</h4><div class="sol-words">${list.map((i) => wordLink(i, g.foundSet.has(NORMS[i]), p.combo, g.rivalWords && g.rivalWords.has(NORMS[i]))).join("")}</div>`;
    box.appendChild(sec);
  };
  // Palabras del diccionario agrupadas por longitud; los nombres propios, aparte al final.
  const common = p.sols.filter((i) => !isProper(i));
  const proper = p.sols.filter(isProper);
  const groups = new Map();
  for (const i of common.slice(0, limit)) {
    const L = NORMS[i].length;
    if (!groups.has(L)) groups.set(L, []);
    groups.get(L).push(i);
  }
  for (const [L, list] of groups) addGroup(`${L} letras · ${list.length}`, list);
  // Las encontradas que queden fuera de la página también se muestran.
  const missed = g.found.filter((f) => !isProper(f.idx) && common.indexOf(f.idx) >= limit).map((f) => f.idx);
  if (missed.length) addGroup("Tus otras palabras", missed);
  if (g.rivalWords) {
    const theirs = common.slice(limit).filter((i) => g.rivalWords.has(NORMS[i]) && !g.foundSet.has(NORMS[i]));
    if (theirs.length) addGroup("Otras palabras de " + escapeHtml(duel.rival.name), theirs);
  }
  if (common.length > limit) {
    const more = document.createElement("button");
    more.className = "btn sol-more";
    more.textContent = `Ver todas (${common.length.toLocaleString("es-ES")})`;
    more.addEventListener("click", () => renderSolutions(common.length));
    box.appendChild(more);
  }
  if (proper.length) addGroup(`Nombres propios · ${proper.length} <small>(puntúan la mitad)</small>`, proper);
}

// «Adelantar» y «Aparcar»: cada matrícula con tu palabra y sus soluciones (las más cortas primero).
const PLATE_SOL_PAGE = 40;
function renderPlateSolutions() {
  const g = game, box = $("solutions");
  box.innerHTML = "";
  box.scrollTop = 0;
  g.plates.forEach((p) => {
    const sec = document.createElement("div");
    sec.className = "sol-group plate-sol";
    const yours = p.word ? `<span class="ps-word ok">${DISPS[p.word.idx].split("/")[0]} <small>+${p.word.pts}</small></span>`
      : `<span class="ps-word">${p.skipped ? "saltado" : "sin resolver"}</span>`;
    const draw = (limit) => {
      const list = p.sols.slice(0, limit);
      const more = p.sols.length > limit ? `<button class="btn sol-more small-more">Ver las ${p.sols.length.toLocaleString("es-ES")}</button>` : "";
      sec.innerHTML = `<h4>${miniPlate(p)} ${yours}<small>${p.common} posibles${p.total > p.common ? " + " + (p.total - p.common) + " nombres" : ""}</small></h4>
        <div class="sol-words">${list.map((i) => wordLink(i, p.word && p.word.idx === i, p.combo)).join("")}</div>${more}`;
      const b = sec.querySelector(".sol-more");
      if (b) b.addEventListener("click", () => draw(p.sols.length));
    };
    draw(PLATE_SOL_PAGE);
    box.appendChild(sec);
  });
}

/* ---------- Buscador de palabras ---------- */
const dictInput = $("dict-input");
// Solo se aceptan las letras que salen en las matrículas (sin vocales, Ñ ni Q).
dictInput.addEventListener("input", () => {
  const clean = dictInput.value.toUpperCase().split("").filter((ch) => LETTER_INDEX[ch] !== undefined).join("").slice(0, 3);
  if (clean !== dictInput.value) dictInput.value = clean;
  renderDict();
});
dictInput.addEventListener("keydown", (e) => { if (e.key === "Enter") dictInput.blur(); });
function renderDict(showAll) {
  const combo = dictInput.value, box = $("dict-results"), sub = $("dict-sub");
  box.innerHTML = "";
  if (combo.length < 3) {
    sub.textContent = combo.length ? `Te ${3 - combo.length === 1 ? "falta 1 letra" : "faltan " + (3 - combo.length) + " letras"}.` : "";
    if (!combo.length && current === "dict") dictInput.focus();
    return;
  }
  dictInput.blur();
  const sols = findSolutions(combo, true);
  const common = sols.filter((i) => !isProper(i)), proper = sols.filter(isProper);
  sub.innerHTML = common.length
    ? `<b>${common.length.toLocaleString("es-ES")}</b> ${common.length === 1 ? "palabra" : "palabras"}${proper.length ? ` y ${proper.length.toLocaleString("es-ES")} ${proper.length === 1 ? "nombre propio" : "nombres propios"}` : ""} · toca una para ver su definición`
    : proper.length ? `Ninguna palabra del diccionario, solo ${proper.length} ${proper.length === 1 ? "nombre propio" : "nombres propios"}.` : "No sale ninguna palabra con estas letras.";
  const addGroup = (title, list) => {
    const sec = document.createElement("div");
    sec.className = "sol-group";
    sec.innerHTML = `<h4>${title}</h4><div class="sol-words">${list.map((i) => wordLink(i, false, combo)).join("")}</div>`;
    box.appendChild(sec);
  };
  const limit = showAll ? common.length : SOL_PAGE, groups = new Map();
  for (const i of common.slice(0, limit)) {
    const L = NORMS[i].length;
    if (!groups.has(L)) groups.set(L, []);
    groups.get(L).push(i);
  }
  for (const [L, list] of groups) addGroup(`${L} letras · ${list.length}`, list);
  if (common.length > limit) {
    const more = document.createElement("button");
    more.className = "btn sol-more";
    more.textContent = `Ver todas (${common.length.toLocaleString("es-ES")})`;
    more.addEventListener("click", () => renderDict(true));
    box.appendChild(more);
  }
  if (proper.length) addGroup(`Nombres propios · ${proper.length}`, proper);
}

function nextStage(w, s) {
  if (s + 1 < STAGES_PER_WORLD) return [w, s + 1];
  if (w + 1 < WORLDS.length) return [w + 1, 0];
  return null;
}

$("res-map").addEventListener("click", () => {
  $("results").classList.remove("active");
  duelStopPoll();
  backToMenu();
});
// «Otra vez» repite la pantalla con letras nuevas (con las mismas sería repetir las palabras de memoria).
$("res-share").addEventListener("click", () => game.origin === "duel" ? shareDuel() : game.origin === "daily" ? shareDaily(game.day) : shareResult());
$("daily-btn").addEventListener("click", () => {
  sfx.key();
  const day = todayKey();
  if ((save.daily || {})[day]) return shareDaily(day);
  startDaily();
});
$("res-retry").addEventListener("click", () => {
  if (game.origin === "duel" && duel.local) return startLocalDuel();
  if (game.origin === "duel" && duel.id) return void startRematch();
  if (game.origin === "duel") { duelStopPoll(); $("results").classList.remove("active"); show("duo"); return sendChallenge(); }
  if (game.origin === "turns") return startTurns();
  if (game.origin === "stage") startStage(game.world, game.stage); else startFree(game.world, []);
});
$("res-next").addEventListener("click", () => {
  if (game.origin === "duel") { duel.round++; if (duel.local) { duel.turn = 0; return showPass(); } return startDuelRound(); }
  if (game.origin === "free") return startFree(game.world);
  const nx = nextStage(game.world, game.stage);
  if (nx) startStage(nx[0], nx[1]);
});

// Al cerrar los resultados vuelve la música del menú (se llama desde show()).
/* ---------- Botón «atrás» de Android ---------- */

window.handleBack = function () {
  if ($("confirm").classList.contains("active")) { $("confirm").classList.remove("active"); return true; }
  if ($("stop").classList.contains("active")) { togglePause(false); return true; }
  if ($("results").classList.contains("active")) { $("res-map").click(); return true; }
  if (current === "game") {
    if (game && game.running) togglePause();
    else backToMenu();
    return true;
  }
  if (current !== "home") { show("home"); return true; }
  return false;
};

/* ---------- iPhone: sin zoom con dos dedos ni doble toque ---------- */
for (const ev of ["gesturestart", "gesturechange"]) document.addEventListener(ev, (e) => e.preventDefault());
let lastTouchEnd = 0;
document.addEventListener("touchend", (e) => {
  const now = Date.now();
  if (now - lastTouchEnd < 300 && !e.target.closest("a")) e.preventDefault();
  lastTouchEnd = now;
}, { passive: false });

/* =========================================================================
   Música (compuesta por código con Web Audio: no hay archivos de audio)
   ========================================================================= */
// Cada ruta tiene su tema y el menú otro más tranquilo. Cada tema es una canción de 8 compases que se
// repite: bajo, arpegio de acordes, melodía y batería. La melodía se genera con una semilla fija, así que
// cada ruta suena siempre igual. En los últimos 10 segundos la música acelera; al dictar se calla
// (el micrófono la oiría) y en la pausa se para.

const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], mixo: [0, 2, 4, 5, 7, 9, 10],
};
// prog: grados de los 4 acordes; lead: timbre de la melodía; drums: 0 sin batería, 1 suave, 2 completa;
// swing: retraso de las corcheas pares (0–0,3).
const SONGS = {
  menu:      { bpm: 92,  root: 60, scale: "major",    prog: [0, 4, 5, 3], lead: "triangle", arp: "sine",     drums: 1, swing: 0.12, seed: 11 },
  barrio:    { bpm: 112, root: 55, scale: "major",    prog: [0, 3, 4, 3], lead: "square",   arp: "triangle", drums: 2, swing: 0,    seed: 21 },
  ciudad:    { bpm: 120, root: 62, scale: "major",    prog: [0, 5, 3, 4], lead: "square",   arp: "square",   drums: 2, swing: 0,    seed: 31 },
  carretera: { bpm: 126, root: 57, scale: "mixo",     prog: [0, 6, 3, 0], lead: "sawtooth", arp: "triangle", drums: 2, swing: 0,    seed: 41 },
  costa:     { bpm: 104, root: 53, scale: "major",    prog: [0, 2, 3, 4], lead: "triangle", arp: "sine",     drums: 1, swing: 0.22, seed: 51 },
  montana:   { bpm: 100, root: 50, scale: "dorian",   prog: [0, 6, 5, 6], lead: "triangle", arp: "triangle", drums: 1, swing: 0,    seed: 61 },
  noche:     { bpm: 118, root: 57, scale: "minor",    prog: [0, 5, 2, 6], lead: "sawtooth", arp: "square",   drums: 2, swing: 0,    seed: 71 },
  desierto:  { bpm: 130, root: 52, scale: "phrygian", prog: [0, 1, 0, 6], lead: "square",   arp: "triangle", drums: 2, swing: 0.1,  seed: 81 },
};
const STEPS = 8; // corcheas por compás

function buildSong(name) {
  const s = SONGS[name], sc = SCALES[s.scale], rng = mulberry32(s.seed);
  const pitch = (deg, oct = 0) => s.root + sc[((deg % 7) + 7) % 7] + 12 * (Math.floor(deg / 7) + oct);
  // Motivo de 2 compases que se repite con variaciones; notas del acorde en los tiempos fuertes.
  const motif = (chordA, chordB) => {
    const out = [];
    let deg = chordA + 2 * Math.floor(rng() * 3);
    for (let i = 0; i < STEPS * 2; i++) {
      const chord = i < STEPS ? chordA : chordB;
      if (i % 2 === 0 && rng() < 0.7) deg = chord + 2 * Math.floor(rng() * 3);           // nota del acorde
      else deg += [-1, 1, -2, 2, 0][Math.floor(rng() * 5)];                              // paso por la escala
      deg = Math.max(chord - 2, Math.min(chord + 7, deg));
      const rest = rng() < (i % 2 ? 0.45 : 0.15);
      out.push(rest ? null : { midi: pitch(deg, 1), len: i % 4 === 3 || rng() < 0.2 ? 2 : 1 });
    }
    return out;
  };
  const m1 = motif(s.prog[0], s.prog[1]), m2 = motif(s.prog[2], s.prog[3]);
  const m3 = m1.map((n, i) => (i >= 12 && rng() < 0.5 ? null : n)), m4 = motif(s.prog[2], s.prog[3]);
  const lead = [...m1, ...m2, ...m3, ...m4];
  const bars = [];
  for (let b = 0; b < 8; b++) {
    const chord = s.prog[b % 4];
    bars.push({
      bass: pitch(chord, -2), fifth: pitch(chord + 4, -2),
      arp: [0, 2, 4, 2, 4, 7, 4, 2].map((d) => pitch(chord + d, 0)),
      lead: lead.slice(b * STEPS, (b + 1) * STEPS),
    });
  }
  return { s, bars };
}

const music = { song: null, name: null, step: 0, nextTime: 0, timer: null, gain: null, noise: null, playing: false };
const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

function musicCtx() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
  } catch (e) { return null; }
  if (!music.gain) {
    // Directo a la salida, igual que los efectos (que sí suenan en el iPhone); sin compresor.
    music.gain = audioCtx.createGain();
    music.gain.gain.value = 0;
    music.gain.connect(audioCtx.destination);
    const len = audioCtx.sampleRate * 0.5, buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    music.noise = buf;
  }
  return audioCtx;
}

function mNote(t, midi, dur, type, vol, glide) {
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = type; o.frequency.setValueAtTime(midiHz(midi), t);
  if (glide) o.frequency.exponentialRampToValueAtTime(midiHz(midi) * glide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(music.gain);
  o.start(t); o.stop(t + dur + 0.02);
}
function mDrum(t, kind, vol) {
  if (kind === "kick") {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(music.gain); o.start(t); o.stop(t + 0.2);
    return;
  }
  const src = audioCtx.createBufferSource(), f = audioCtx.createBiquadFilter(), g = audioCtx.createGain();
  src.buffer = music.noise;
  f.type = kind === "hat" ? "highpass" : "bandpass";
  f.frequency.value = kind === "hat" ? 7000 : 1800;
  const dur = kind === "hat" ? 0.04 : 0.12;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(music.gain);
  src.start(t); src.stop(t + dur + 0.02);
}

function scheduleStep(t, stepDur) {
  const { s, bars } = music.song;
  const bar = bars[Math.floor(music.step / STEPS) % bars.length], i = music.step % STEPS;
  // Los altavoces del móvil apenas dan graves: el bajo va una octava más arriba de lo normal y con más volumen.
  if (i === 0 || i === 4) mNote(t, (i === 0 ? bar.bass : bar.fifth) + 12, stepDur * 3.5, "triangle", 0.35);
  if (i === 6 && s.drums === 2) mNote(t, bar.bass + 12, stepDur * 1.5, "triangle", 0.25);
  mNote(t, bar.arp[i], stepDur * 0.9, s.arp, s.arp === "square" ? 0.06 : 0.12);
  const n = bar.lead[i];
  if (n) mNote(t, n.midi, stepDur * n.len * 0.95, s.lead, s.lead === "triangle" ? 0.28 : 0.13);
  if (s.drums) {
    if (i === 0 || (i === 4 && s.drums === 2)) mDrum(t, "kick", 0.6);
    if ((i === 2 || i === 6) && s.drums === 2) mDrum(t, "snare", 0.3);
    mDrum(t, "hat", i % 2 ? 0.06 : 0.1);
  }
}

function musicTick() {
  if (!music.playing || !audioCtx) return;
  // Sin permiso para sonar todavía (o interrumpido por una llamada o el dictado): espera al próximo toque.
  // En el iPhone el estado puede ser «interrupted» aunque el audio funcione: lo que cuenta es que el reloj avance.
  const now = audioCtx.currentTime;
  if (audioCtx.state !== music.lastState) { console.log(`audio: estado ${audioCtx.state}, reloj ${now.toFixed(2)}`); music.lastState = audioCtx.state; }
  if (audioCtx.state === "suspended" || audioCtx.state === "interrupted") { try { audioCtx.resume(); } catch (e) { } }
  if (now === music.lastClock) return;
  if (music.nextTime < now) music.nextTime = now + 0.05;
  music.lastClock = now;
  const s = music.song.s;
  const hurry = current === "game" && game && game.running && game.timeLeft <= 10 ? 1.25 : 1;
  const stepDur = 60 / (s.bpm * hurry) / 2;
  while (music.nextTime < audioCtx.currentTime + 0.25) {
    const swing = music.step % 2 ? stepDur * s.swing : 0;
    scheduleStep(music.nextTime + swing, stepDur);
    music.nextTime += stepDur;
    music.step++;
  }
}

const MUSIC_VOL = 0.6;
const menuTrack = new Audio("musica-inicio.mp3");
menuTrack.loop = true;
menuTrack.preload = "auto";
// Decide qué debe sonar según la pantalla; se llama al cambiar de pantalla, pausar, dictar, etc.
function musicUpdate() {
  let want = null;
  if (save.settings.music && !document.hidden) {
    // Durante la partida no suena música (lo pidió Pepe): solo su tema en los menús.
    // Si suena la música de otra app (Spotify…), la del juego se calla para no pisarla.
    if (current !== "game" && !otherAudio) want = "menu";
  }
  if (want && !musicCtx()) want = null;
  // En los menús suena el tema de Pepe tal cual (musica-inicio.mp3); en la partida, la música del juego.
  if (want === "menu") {
    if (menuTrack.paused) { const pr = menuTrack.play(); if (pr && pr.catch) pr.catch(() => { }); }
    want = null;
  } else if (!menuTrack.paused) {
    menuTrack.pause();
  }
  if (!want) {
    if (music.playing && music.gain) {
      music.gain.gain.cancelScheduledValues(audioCtx.currentTime);
      music.gain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.08);
    }
    music.playing = false;
    clearInterval(music.timer); music.timer = null;
    return;
  }
  if (want !== music.name) { music.name = want; music.song = buildSong(want); music.step = 0; }
  if (!music.playing) {
    music.playing = true;
    music.nextTime = audioCtx.currentTime + 0.05;
    // Volumen fijo (sin rampa): si el reloj estaba parado, una rampa programada podía dejarlo a 0.
    music.gain.gain.cancelScheduledValues(0);
    music.gain.gain.value = MUSIC_VOL;
    music.timer = setInterval(musicTick, 50);
    musicTick();
  }
}
// Los navegadores (y sobre todo el iPhone) solo dejan sonar audio si se arranca DENTRO del gesto de tocar
// la pantalla: aquí se reanuda el AudioContext y se reproduce un sonido vacío en ese mismo momento.
// (Antes se hacía un instante después y en el iPhone la música no llegaba a sonar.)
function unlockAudio() {
  const ctx = musicCtx();
  if (!ctx) return;
  console.log(`audio: toque, AudioContext ${ctx.state}, música ${save.settings.music ? "sí" : "no"}, sonando ${music.playing}`);
  if (ctx.state !== "running") { try { ctx.resume(); } catch (e) { } }
  try {
    const b = ctx.createBuffer(1, 1, 22050), src = ctx.createBufferSource();
    src.buffer = b; src.connect(ctx.destination); src.start(0);
  } catch (e) { }
  if (ctx.state === "running" && music.playing && music.nextTime < ctx.currentTime) music.nextTime = ctx.currentTime + 0.05;
  musicUpdate();
}
for (const ev of ["touchend", "pointerdown", "click", "keydown"]) document.addEventListener(ev, unlockAudio, true);
document.addEventListener("visibilitychange", () => musicUpdate());

function setMusic(on) {
  save.settings.music = on; persist();
  $("opt-music").checked = on;
  for (const b of document.querySelectorAll(".music-btn")) {
    b.classList.toggle("off", !on);
    b.setAttribute("aria-label", on ? "Quitar la música" : "Poner la música");
  }
  musicUpdate();
}
for (const b of document.querySelectorAll(".music-btn")) b.addEventListener("click", (e) => { e.stopPropagation(); setMusic(!save.settings.music); });
$("opt-music").addEventListener("change", () => setMusic($("opt-music").checked));
setMusic(save.settings.music);

/* =========================================================================
   Bucle principal
   ========================================================================= */

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const inGame = current === "game" && game;
  const paused = inGame && game.paused;
  // En el aparcamiento la carretera queda tapada: no hace falta dibujarla.
  if (!paused && !(inGame && game.type === "parking")) scene.frame(dt);
  if (current === "game") tickGame(dt);
  requestAnimationFrame(loop);
}

show("home");
$("loading").classList.add("gone");
openPendingDuel();
requestAnimationFrame(loop);
