"use strict";

/* =========================================================================
   Online: tabla de récords y salas para jugar a la vez contra otras personas.
   Usa Firebase Realtime Database (plan gratuito). Sin configuración (firebase-config.js vacío)
   o sin conexión, no aparece nada y el juego funciona igual que siempre.
   ========================================================================= */

(function () {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.databaseURL || !window.FB) return;
  const F = window.FB;
  let db;
  try {
    db = F.getDatabase(F.initializeApp(cfg));
    if (cfg.emulator) F.connectDatabaseEmulator(db, cfg.emulator.host, cfg.emulator.port);
  } catch (e) { console.log("online: no se pudo iniciar", e); return; }
  // En <html> y no en <body>: show() reescribe las clases del body.
  document.documentElement.classList.add("has-online");

  const R = (path) => F.ref(db, path);
  const CODE_LETTERS = "BCDFGHJKLMNPRSTVXYZ";
  const MAX_PLAYERS = 6;
  const COUNTDOWN_MS = 4000;
  const OVERTAKE_INTRO_MS = 2000; // en «Adelantar» el reloj espera mientras se acerca el primer coche

  if (!save.pid) { save.pid = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); persist(); }
  const pid = save.pid;
  const myName = () => (save.settings.name || "").trim();
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const recKey = (type, w) => type + "-" + w;

  /* ---------- Hora del servidor y conexión ---------- */

  let offset = 0, connected = false;
  F.onValue(R(".info/serverTimeOffset"), (s) => { offset = s.val() || 0; });
  F.onValue(R(".info/connected"), (s) => {
    connected = !!s.val();
    if (connected) { syncRecords(); if (room.code) joinPlayer(); }
    setStatus();
  });
  window.onlineNow = () => Date.now() + offset;

  function setStatus(text, bad) {
    const el = $("online-status");
    el.textContent = text || (connected ? "" : "Conectando…");
    el.classList.toggle("bad", !!bad);
  }

  /* ---------- Nombre ---------- */

  const nameInput = $("player-name");
  nameInput.addEventListener("input", () => {
    save.settings.name = nameInput.value.replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 14);
    if (save.settings.name !== nameInput.value) nameInput.value = save.settings.name;
    persist();
  });
  nameInput.addEventListener("change", () => {
    save.sentRec = {}; persist();       // vuelve a mandar los récords con el nombre nuevo
    syncRecords();
    if (room.code) F.update(R(`rooms/${room.code}/players/${pid}`), { name: myName() || "Sin nombre" });
  });
  nameInput.addEventListener("keydown", (e) => { if (e.key === "Enter") nameInput.blur(); });
  function needName() {
    if (myName()) return false;
    setStatus("Escribe primero tu nombre", true);
    nameInput.focus();
    return true;
  }

  /* ---------- Récords ---------- */
  // Cada jugador tiene una sola entrada por juego y dificultad: su mejor puntuación en la Partida libre.

  function sendRecord(type, w, score) {
    const key = recKey(type, w);
    save.sentRec = save.sentRec || {};
    if (!myName() || !score || score <= (save.sentRec[key] || 0)) return Promise.resolve(false);
    return F.set(R(`records/${key}/${pid}`), { name: myName(), score, t: F.serverTimestamp() })
      .then(() => { save.sentRec[key] = score; persist(); return true; })
      .catch((e) => { console.log("online: récord no guardado", e); return false; });
  }
  // Manda los récords locales que aún no estén en la tabla (por ejemplo, jugados sin conexión o antes de poner nombre).
  function syncRecords() {
    if (!myName()) return;
    for (const type of Object.keys(MODES)) for (let w = 0; w < WORLDS.length; w++) {
      const best = save.free[freeKey(type, w)] || 0;
      if (best) sendRecord(type, w, best);
    }
  }
  function topTen(type, w) {
    return F.get(F.query(R(`records/${recKey(type, w)}`), F.orderByChild("score"), F.limitToLast(10)))
      .then((s) => {
        const out = [];
        s.forEach((c) => { out.push(Object.assign({ id: c.key }, c.val())); });
        return out.sort((a, b) => b.score - a.score);
      });
  }

  let recordNote = null; // promesa con el puesto conseguido en la última partida libre
  window.submitRecord = (type, w, score) => {
    recordNote = null;
    if (!myName() || !score) return;
    recordNote = sendRecord(type, w, score).then((sent) => sent && topTen(type, w)).then((list) => {
      if (!list) return null;
      const i = list.findIndex((r) => r.id === pid);
      return i >= 0 ? i + 1 : null;
    }).catch(() => null);
  };

  let recMode = null, recWorld = null;
  const recWorldSel = $("rec-world");
  WORLDS.forEach((W, i) => recWorldSel.insertAdjacentHTML("beforeend", `<option value="${i}">${W.level} · ${W.name}</option>`));
  window.renderRecords = function () {
    if (recMode === null) recMode = MODES[save.settings.freeMode] ? save.settings.freeMode : "overtake";
    if (recWorld === null) recWorld = highestUnlockedWorld();
    $("rec-modes").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.mode === recMode));
    recWorldSel.value = recWorld;
    const box = $("rec-list");
    box.innerHTML = `<li class="empty">Cargando…</li>`;
    const want = recKey(recMode, recWorld);
    topTen(recMode, recWorld).then((list) => {
      if (recKey(recMode, recWorld) !== want || current !== "records") return;
      box.innerHTML = list.length
        ? list.map((r) => `<li class="${r.id === pid ? "me" : ""}"><span>${esc(r.name)}</span><b>${r.score}</b></li>`).join("")
        : `<li class="empty">Todavía no hay récords. ¡Sé el primero!</li>`;
    }).catch(() => { box.innerHTML = `<li class="empty">No se ha podido cargar. Comprueba la conexión.</li>`; });
  };
  $("rec-modes").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    sfx.key(); recMode = b.dataset.mode; renderRecords();
  });
  recWorldSel.addEventListener("change", () => { recWorld = +recWorldSel.value; renderRecords(); });

  /* ---------- Salas ---------- */

  const room = { code: null, data: null, off: null, round: 0, pending: null };
  let roomMode = null;
  const roomWorldSel = $("room-world");
  WORLDS.forEach((W, i) => roomWorldSel.insertAdjacentHTML("beforeend", `<option value="${i}">${W.level} · ${W.name}</option>`));

  const playersOf = (d) => Object.entries((d && d.players) || {}).map(([id, p]) => Object.assign({ id }, p))
    .sort((a, b) => (a.j || 0) - (b.j || 0));
  // El anfitrión es el que lleva más tiempo en la sala (si se va, pasa al siguiente).
  const isHost = () => { const ps = playersOf(room.data); return ps.length && ps[0].id === pid; };

  function joinPlayer() {
    const me = R(`rooms/${room.code}/players/${pid}`);
    F.onDisconnect(me).remove();
    const prev = room.data && room.data.players && room.data.players[pid];
    return F.update(me, { name: myName() || "Sin nombre", j: prev && prev.j ? prev.j : F.serverTimestamp(),
      score: prev ? prev.score || 0 : 0, n: prev ? prev.n || 0 : 0, round: prev ? prev.round || 0 : 0, done: prev ? !!prev.done : false });
  }

  function enterRoom(code, data) {
    room.code = code; room.data = data;
    // Si al entrar ya hay una partida en marcha, se espera a la siguiente.
    room.round = data.state === "playing" ? data.round || 0 : 0;
    joinPlayer();
    room.off = F.onValue(R(`rooms/${code}`), (s) => onRoom(s.val()));
    history.replaceState(null, "", location.pathname);
    renderOnline();
  }

  function leaveRoom() {
    if (!room.code) return;
    if (room.off) room.off();
    const me = R(`rooms/${room.code}/players/${pid}`);
    F.onDisconnect(me).cancel();
    F.remove(me);
    if (playersOf(room.data).length <= 1) F.remove(R(`rooms/${room.code}`)); // era el último: se borra la sala
    clearInterval(room.pending);
    $("countdown").classList.remove("active");
    Object.assign(room, { code: null, data: null, off: null, round: 0, pending: null });
  }

  function onRoom(d) {
    if (!room.code) return;
    if (!d) {
      leaveRoom();
      setStatus("La sala se ha cerrado", true);
      if (current === "online") renderOnline();
      return;
    }
    room.data = d;
    if (d.state === "playing" && (d.round || 0) > room.round) {
      room.round = d.round;
      launch(d);
    }
    if (current === "online") renderLobby();
    if (current === "game" && game && game.origin === "online") renderRivals();
    if ($("results").classList.contains("active") && game && game.origin === "online") renderResultsOnline();
  }

  function randomCode() { let c = ""; for (let i = 0; i < 4; i++) c += CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]; return c; }

  async function createRoom() {
    if (needName()) return;
    if (!connected) return setStatus("Sin conexión a internet", true);
    setStatus("Creando sala…");
    try {
      let code;
      for (let tries = 0; tries < 8; tries++) {
        code = randomCode();
        const s = await F.get(R(`rooms/${code}`));
        const old = s.val();
        // Un código libre, o una sala vacía o abandonada hace más de un día.
        if (!old || !old.players || onlineNow() - (old.created || 0) > 864e5) break;
        code = null;
      }
      if (!code) return setStatus("No se ha podido crear la sala. Prueba otra vez.", true);
      const data = { type: roomMode, world: +roomWorldSel.value, state: "lobby", round: 0, seed: 0, start: 0, created: F.serverTimestamp() };
      await F.set(R(`rooms/${code}`), data);
      setStatus("");
      enterRoom(code, data);
    } catch (e) {
      console.log("online: error al crear la sala", e);
      setStatus("No se ha podido crear la sala. Comprueba la conexión.", true);
    }
  }

  async function joinRoom(code) {
    if (needName()) return;
    code = (code || "").toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) return setStatus("El código tiene 4 letras", true);
    if (!connected) return setStatus("Sin conexión a internet", true);
    setStatus("Buscando la sala…");
    try {
      const s = await F.get(R(`rooms/${code}`));
      const d = s.val();
      if (!d || !d.type) return setStatus(`No hay ninguna sala con el código ${code}`, true);
      if (playersOf(d).length >= MAX_PLAYERS && !(d.players && d.players[pid])) return setStatus("Esa sala está llena", true);
      setStatus("");
      enterRoom(code, d);
    } catch (e) {
      console.log("online: error al entrar", e);
      setStatus("No se ha podido entrar. Comprueba la conexión.", true);
    }
  }

  function startRound() {
    if (!room.code || !isHost()) return;
    const seed = 1 + Math.floor(Math.random() * 2147483646);
    F.update(R(`rooms/${room.code}`), { state: "playing", round: (room.data.round || 0) + 1, seed, start: Math.round(onlineNow() + COUNTDOWN_MS) });
  }

  // Cuenta atrás y arranque de la partida a la vez para todos.
  function launch(d) {
    const time = WORLDS[d.world].time + (d.type === "parking" ? PARKING_EXTRA_TIME : 0);
    const endsAt = d.start + time * 1000 + (d.type === "overtake" ? OVERTAKE_INTRO_MS : 0);
    if (onlineNow() > endsAt - 5000) return; // llegamos tarde: ya casi ha terminado
    if (game && game.running) { game.running = false; cancelVoice(); }
    $("results").classList.remove("active");
    $("pause").classList.remove("active");
    if (current !== "online") show("online");
    const cd = $("countdown"), num = $("count-num");
    cd.classList.add("active");
    clearInterval(room.pending);
    let lastN = null;
    const step = () => {
      const left = d.start - onlineNow();
      if (left <= 0) {
        clearInterval(room.pending); room.pending = null;
        cd.classList.remove("active");
        if (!room.code) return;
        startGame({ origin: "online", world: d.world, type: d.type, seed: d.seed, endsAt, room: room.code });
        return;
      }
      const n = Math.ceil(left / 1000);
      if (n !== lastN) { lastN = n; num.textContent = n; num.style.animation = "none"; void num.offsetWidth; num.style.animation = ""; sfx.tick(); }
    };
    room.pending = setInterval(step, 50);
    step();
  }

  window.onlineGameStarted = () => {
    if (!room.code) return;
    F.update(R(`rooms/${room.code}/players/${pid}`), { score: 0, n: 0, done: false, round: room.round });
    renderRivals();
  };
  window.onlineReport = (final) => {
    if (!room.code || !game || game.origin !== "online") return;
    F.update(R(`rooms/${room.code}/players/${pid}`), { score: game.score, n: progress().n, done: !!final || !game.running, round: room.round });
  };

  const roundPlayers = () => playersOf(room.data).filter((p) => p.round === room.round);
  function renderRivals() {
    const box = $("rivals");
    if (!game || game.origin !== "online") { box.innerHTML = ""; return; }
    const others = roundPlayers().filter((p) => p.id !== pid).sort((a, b) => b.score - a.score);
    box.innerHTML = others.map((p) => `<span class="${p.done ? "done" : ""}">${esc(p.name)} <b>${p.score}</b></span>`).join("");
  }

  const unit = (type, n) => type === "words" ? (n === 1 ? "palabra" : "palabras")
    : type === "overtake" ? (n === 1 ? "adelantado" : "adelantados") : (n === 1 ? "aparcado" : "aparcados");

  window.renderResultsOnline = function () {
    const box = $("res-online");
    if (!game) return;
    if (game.origin === "free") {
      if (!myName()) {
        if (game.score) box.innerHTML = `<div class="rec-note">Ponte un nombre en «Jugar online» para salir en los récords</div>`;
        return;
      }
      const g = game;
      if (recordNote) recordNote.then((pos) => {
        if (pos && game === g) box.innerHTML = `<div class="rec-note">🏆 ¡Puesto ${pos} en la tabla de récords!</div>`;
      });
      return;
    }
    if (game.origin !== "online" || !room.data) return;
    // Mi puntuación local manda (la de la base de datos puede ir un poco por detrás).
    const list = roundPlayers().map((p) => p.id === pid ? Object.assign({}, p, { score: game.score, n: progress().n, done: true }) : p)
      .sort((a, b) => b.score - a.score);
    const allDone = list.every((p) => p.done);
    let verdict = "Esperando a los demás…";
    if (allDone && list.length > 1) {
      const pos = list.findIndex((p) => p.id === pid);
      const tie = list.filter((p) => p.score === list[pos].score).length > 1;
      verdict = tie ? (pos === 0 || list[0].score === list[pos].score ? "¡Empate!" : `Has quedado ${pos + 1}º`)
        : pos === 0 ? "🏆 ¡Has ganado!" : `Has quedado ${pos + 1}º`;
    } else if (list.length <= 1) verdict = "Los demás se han ido";
    box.innerHTML = `<div class="verdict">${verdict}</div>` + list.map((p) =>
      `<div class="rank ${p.id === pid ? "me" : ""}"><span>${esc(p.name)} <small>${p.done ? p.n + " " + unit(game.type, p.n) : "jugando…"}</small></span><span>${p.score}</span></div>`).join("");
  };

  /* ---------- Pantalla «Jugar online» ---------- */

  window.renderOnline = function () {
    nameInput.value = save.settings.name || "";
    if (roomMode === null) roomMode = MODES[save.settings.freeMode] ? save.settings.freeMode : "overtake";
    $("room-modes").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.mode === roomMode));
    if (!roomWorldSel.dataset.set) { roomWorldSel.value = highestUnlockedWorld(); roomWorldSel.dataset.set = "1"; }
    $("online").classList.toggle("in-room", !!room.code);
    if (room.code) renderLobby();
    setStatus($("online-status").classList.contains("bad") ? $("online-status").textContent : "", $("online-status").classList.contains("bad"));
    carWrap.classList.add("hidden");
  };

  function renderLobby() {
    const d = room.data;
    if (!d) return;
    $("room-code").textContent = room.code;
    const W = WORLDS[d.world];
    $("room-info").innerHTML = `<b>${MODES[d.type].name}</b> · ${W.level} · ${W.time + (d.type === "parking" ? PARKING_EXTRA_TIME : 0)} s`;
    const ps = playersOf(d);
    $("room-players").innerHTML = ps.map((p, i) => `<li class="${p.id === pid ? "me" : ""}">${esc(p.name)}${i === 0 ? " <small>anfitrión</small>" : ""}` +
      `${d.round && p.round === d.round && p.done ? `<small>${p.score} pts</small>` : ""}</li>`).join("");
    const host = isHost(), enough = ps.length >= 2;
    $("room-start").style.display = host ? "" : "none";
    $("room-start").disabled = !enough;
    const host0 = ps[0] ? esc(ps[0].name) : "el anfitrión";
    $("room-wait").innerHTML = !enough ? "Esperando a que entre alguien más con el código…"
      : host ? "Cuando estéis todos, pulsa ¡Empezar!" : `Esperando a que ${host0} empiece la partida…`;
  }

  $("room-modes").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    sfx.key(); roomMode = b.dataset.mode; renderOnline();
  });
  $("room-create").addEventListener("click", () => { sfx.key(); createRoom(); });
  const joinInput = $("join-code");
  joinInput.addEventListener("input", () => {
    const clean = joinInput.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
    if (clean !== joinInput.value) joinInput.value = clean;
  });
  joinInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { joinInput.blur(); joinRoom(joinInput.value); } });
  $("room-join").addEventListener("click", () => { sfx.key(); joinRoom(joinInput.value); });
  $("room-start").addEventListener("click", () => { sfx.key(); startRound(); });
  $("room-leave").addEventListener("click", () => { sfx.key(); leaveRoom(); renderOnline(); });
  $("online-back").addEventListener("click", () => { sfx.key(); leaveRoom(); setStatus(""); show("home"); });
  $("room-share").addEventListener("click", () => {
    const url = location.origin + location.pathname + "?sala=" + room.code;
    const text = `¡Te reto a Matrículas! Entra en la sala ${room.code}: ${url}`;
    if (navigator.share) navigator.share({ text }).catch(() => { });
    else if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => setStatus("Enlace copiado"), () => { });
  });

  // Enlace compartido: …/?sala=ABCD abre la pantalla online con el código puesto.
  const linkCode = (new URLSearchParams(location.search).get("sala") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  if (linkCode.length === 4) {
    joinInput.value = linkCode;
    show("online");
    if (myName()) {
      const tryJoin = () => (connected ? joinRoom(linkCode) : setTimeout(tryJoin, 300));
      setTimeout(tryJoin, 300);
    } else setStatus("Escribe tu nombre y pulsa «Entrar»");
  }
})();
