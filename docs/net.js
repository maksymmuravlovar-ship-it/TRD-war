"use strict";
// TRD online: salas de hasta 6 jugadores (cooperativo o versus) u 8 (battle royale) con PeerJS (WebRTC).
// El anfitrion ejecuta toda la partida; los clientes envian su posicion / apuntado / ataque y reciben el estado ~20 veces por segundo.
// Usa las variables globales de game.js (state, fighters, player, enemies, ...).
const Net = (() => {
  const PREFIX = "trdwar-";                 // id de sala en el servidor de PeerJS = PREFIX + codigo
  const COLORS = ["#ffe27a", "#7ad0ff", "#ff8a8a", "#9cff9c", "#d79cff", "#ffa94d", "#ff7ad9", "#e8e8e8"];
  const MAX_PLAYERS = 8;
  const maxFor = m => m === "br" || m === "cs" ? 8 : 6;
  const TEAM_NAMES = "ABCDEFGH";
  const TEAM_COLORS = ["#ff6a6a", "#6ab8ff", "#8cff7a", "#ffd24a", "#d79cff", "#ffa94d", "#ff7ad9", "#e8e8e8"];
  let brSize = 1;   // jugadores por equipo en battle royale (1 = cada uno solo)
  const emptySlots = () => Array(MAX_PLAYERS).fill(null);
  const SNAP_DT = 0.05, INPUT_DT = 1 / 30;
  const SFX_EVENTS = ["rifle", "silenced", "enemyGun", "shotgun", "hit", "die", "hurt", "boom", "swing", "clang", "reload", "whiz"];

  let peer = null, hostConn = null, code = "", typed = "", status = "", notice = "";
  let slots = emptySlots();                 // anfitrion: { id, c, conn }
  let lobbyView = { mode: "coop", slots: [] };   // lo que se ve en el lobby (en el anfitrion y en los clientes)
  let mode = "coop", mySel = "sergiy", myId = 0, joinTimer = null;
  let snapT = 0, inputT = 0, overSent = false;

  // si hay datos atascados sin enviar, no se anade otro estado a la cola (se manda uno mas nuevo despues)
  const MAX_BACKLOG = 8000;                 // bytes pendientes en el canal
  const congested = c => !!(c && c.dataChannel && c.dataChannel.bufferedAmount > MAX_BACKLOG);
  let ping = null, pingT = 0, fps = 0, frames = 0, fpsFrom = 0;
  const nameOf = id => (lobbyView.slots[id] && lobbyView.slots[id].n) || "P" + (id + 1);
  const randCode = () => { const L = "ABCDEFGHJKLMNPQRSTUVWXYZ"; let s = ""; for (let i = 0; i < 4; i++) s += L[Math.floor(Math.random() * L.length)]; return s; };
  const send = (c, m) => { try { if (c && c.open) c.send(m); } catch (e) {} };
  const sendAll = m => { for (const s of slots) if (s && s.conn) send(s.conn, m); };

  // ---------- abrir / cerrar ----------
  function open() { cleanup(); state = "online"; status = ""; typed = ""; notice = ""; }
  function cleanup() {
    clearTimeout(joinTimer);
    try { if (hostConn) hostConn.close(); } catch (e) {}
    for (const s of slots) if (s && s.conn) try { s.conn.close(); } catch (e) {}
    try { if (peer) peer.destroy(); } catch (e) {}
    peer = null; hostConn = null; slots = emptySlots(); code = "";
  }
  // salir de la sala / partida y volver al menu
  function leave() {
    cleanup();
    online = null; netHost = false; evq = [];
    if (player) { fighters = [player, p2].filter(Boolean); }
    overSent = false;
  }
  function fail(msg) { cleanup(); online = null; netHost = false; status = msg; state = "online"; }
  function back() {
    if (state === "lobby" || (online && state !== "online")) { leave(); state = "online"; status = ""; }
    else { leave(); state = "menu"; }
  }

  // ---------- equipos (battle royale) ----------
  const teamCount = () => Math.ceil(8 / brSize);
  const inTeam = t => slots.filter(s => s && s.tm === t).length;
  function freeTeam() { if (mode === "cs") return inTeam(0) <= inTeam(1) ? 0 : 1; for (let t = 0; t < teamCount(); t++) if (inTeam(t) < brSize) return t; return 0; }
  function setSize(n) {
    brSize = n;
    let k = 0;
    for (const s of slots) if (s) s.tm = Math.floor(k++ / n);
    broadcastLobby();
  }
  // pasar al siguiente equipo con sitio
  function nextTeam(i) {
    const s = slots[i]; if (!s || (mode !== "br" && mode !== "cs") || brSize < 2) return;
    for (let k = 1; k < teamCount(); k++) { const t = (s.tm + k) % teamCount(); if (inTeam(t) < brSize) { s.tm = t; break; } }
    notice = ""; broadcastLobby();
  }

  // ---------- anfitrion ----------
  function host(m) {
    cleanup(); mode = m; brSize = m === "cs" ? 4 : 1; mySel = selected; status = "Creating room..."; notice = "";
    let tries = 0;
    const create = () => {
      code = randCode();
      let p;
      try { p = new Peer(PREFIX + code); } catch (e) { return fail("Online play is not available (PeerJS failed to load)."); }
      peer = p;
      p.on("open", () => {
        status = "";
        slots = emptySlots(); slots[0] = { id: 0, c: mySel, n: Profile.name, conn: null, tm: 0 };
        online = { role: "host", mode, myId: 0 };
        state = "lobby"; broadcastLobby();
      });
      p.on("connection", onClientConn);
      p.on("error", err => {
        if (err.type === "unavailable-id" && tries++ < 6) { try { p.destroy(); } catch (e) {} create(); }
        else if (state === "online" || state === "lobby") fail("Connection error: " + (err.type || err.message || err));
      });
      p.on("disconnected", () => { try { p.reconnect(); } catch (e) {} });
    };
    create();
  }
  function lobbyMsg() { return { t: "lobby", mode, size: brSize, map: brMap, day: CS.day ? 1 : 0, slots: slots.map(s => s ? { id: s.id, c: s.c, n: s.n, tm: s.tm } : null) }; }
  function broadcastLobby() { lobbyView = lobbyMsg(); sendAll(lobbyView); }
  function onClientConn(conn) {
    conn.on("open", () => {
      if (!online || online.role !== "host") return send(conn, { t: "full" }), setTimeout(() => conn.close(), 300);
      if (state !== "lobby") { send(conn, { t: "started" }); setTimeout(() => conn.close(), 300); return; }
      const i = slots.findIndex((s, k) => k > 0 && k < maxFor(mode) && !s);
      if (i < 0) { send(conn, { t: "full" }); setTimeout(() => conn.close(), 300); return; }
      slots[i] = { id: i, c: "sergiy", conn, tm: freeTeam() };
      conn.slotId = i;
      send(conn, { t: "welcome", you: i });
      broadcastLobby();
    });
    conn.on("data", m => hostData(conn, m));
    conn.on("close", () => dropSlot(conn));
    conn.on("error", () => dropSlot(conn));
  }
  function dropSlot(conn) {
    const i = conn.slotId;
    if (i === undefined || !slots[i] || slots[i].conn !== conn) return;
    slots[i] = null;
    if (state === "lobby") broadcastLobby();
    else {   // en plena partida: el jugador desaparece
      const f = fighters.find(o => o.id === i);
      if (f) { float(f.x, f.y - 40, nameOf(i) + " left", "#ff9c9c"); fighters = fighters.filter(o => o !== f); }
    }
  }
  function hostData(conn, m) {
    const i = conn.slotId; if (i === undefined || !m) return;
    if (m.t === "hello" && state === "lobby") { slots[i].n = Profile.clean(m.n); broadcastLobby(); }
    else if (m.t === "pick" && state === "lobby" && CHAR_STATS[m.c]) { slots[i].c = m.c; broadcastLobby(); }
    else if (m.t === "team" && state === "lobby") nextTeam(i);
    else if (m.t === "ping") { if (slots[i]) { slots[i].ping = m.p; slots[i].fps = m.f; } send(conn, { t: "pong", s: m.s }); }
    else if (m.t === "i") { const f = fighters.find(o => o.id === i); if (f) f.inp = m; }
    else if (m.t === "iv") { const f = fighters.find(o => o.id === i); if (f) invApply(f, m.k, m.a, m.b); }
    else if (m.t === "ch") { const f = fighters.find(o => o.id === i); if (f && state !== "lobby") changeChar(f, m.c); }
    else if (m.t === "sp") { const f = fighters.find(o => o.id === i); if (f && !f.dead) special(f); }
  }

  // empieza la partida (anfitrion)
  function startMatch() {
    if (!online || online.role !== "host") return;
    if (mode === "br" && new Set(slots.filter(Boolean).map(s => s.tm)).size < 2) { notice = brSize > 1 ? "You need at least 2 teams to start." : "You need at least 2 players to start."; return; }
    if (mode === "cs" && new Set(slots.filter(Boolean).map(s => s.tm)).size < 2) { notice = "You need at least 1 terrorist and 1 counter-terrorist."; return; }
    notice = "";
    online = { role: "host", mode, myId: 0 };
    netHost = true; twoPlayer = false; selected = slots[0].c; mission = MISSIONS[mode] ? mode : "free";   // la sala puede ser de una mision
    reset();
    player.name = nameOf(0); player.col = COLORS[0];
    for (const s of slots) if (s && s.id > 0) {
      const f = makeFighter(WW / 2 + s.id * 40, WH / 2, s.c);
      f.id = s.id; f.remote = true; f.inp = {}; f.name = nameOf(s.id); f.col = COLORS[s.id]; f.kills = 0; f.deaths = 0;
      fighters.push(f);
    }
    player.kills = 0; player.deaths = 0;
    if (mode === "versus") for (const f of fighters) respawnRandom(f);   // cada uno en un sitio distinto
    if (mode === "br") {
      for (const f of fighters) { f.team = slots[f.id].tm; if (brSize > 1) f.col = TEAM_COLORS[f.team]; }
      floaters = []; setupBR(); updateCamera();
    }
    if (mode === "cs") {
      for (const f of fighters) f.team = slots[f.id].tm;
      CS.start(); updateCamera();
    }
    hookSfx();
    overSent = false; snapT = 0; fps = 0; frames = 0; fpsFrom = performance.now();
    for (const s of slots) if (s) { s.ping = null; s.fps = 0; }
    sendAll({
      t: "start", mode, cs: mode === "cs" ? CS.snap() : 0, size: brSize, zn: mode === "br" ? [r(zone.x), r(zone.y), r(zone.r)] : 0, biome: biomeId, day: daytime ? 1 : 0,
      items: world.items.map(it => [it.name, it.x, it.y, it.w, it.h, it.kind]),
      bushes: world.bushes.map(b => [world.items.indexOf(b.it), b.ex, b.ey, b.rx, b.ry]),
      solids: world.solids,
      fighters: fighters.map(f => ({ id: f.id, c: f.char, tm: f.team, x: Math.round(f.x), y: Math.round(f.y) })),
    });
    state = "play"; lockMouse();
  }
  let sfxHooked = false;
  function hookSfx() {
    if (sfxHooked) return; sfxHooked = true;
    for (const k of SFX_EVENTS) {
      const f = Sfx[k]; if (typeof f !== "function") continue;
      Sfx[k] = function (...a) { if (netHost && evq.length < 90) evq.push(["s", k]); return f.apply(Sfx, a); };
    }
  }
  const r = v => Math.round(v);
  function snapshot() {
    const m = {
      t: "s", pt: Math.floor(playTime), k: kills, sc: score, vt: Math.ceil(vsTime),
      f: fighters.map(o => ({
        i: o.id, x: r(o.x), y: r(o.y), a: +o.angle.toFixed(2), hp: Math.ceil(o.hp), mh: o.maxHp, d: o.dead ? 1 : 0, h: o.hurt > 0 ? 1 : 0,
        mv: o.moving ? 1 : 0, sw: o.swingT > 0 ? +o.swingT.toFixed(2) : 0, c: o.char, wi: o.weaponIdx, am: o.ammo, dn: o.drones, fs: o.fists ? 1 : 0, hg: o.hasGun ? 1 : 0, rl: o.reloadT > 0 ? 1 : 0,
        cd: +o.cd.toFixed(1), dr: o.drone ? [r(o.drone.x), r(o.drone.y), +o.drone.t.toFixed(1), +o.drone.age.toFixed(1), o.drone.hp] : 0,
        rt: Math.ceil(o.rt || 0), k: o.kills || 0, de: o.deaths || 0, ht: +(o.healT || 0).toFixed(1), hi: o.healIt || 0, iv: o.inv.map(x => x === "medkit" ? "m" : x === "drone" ? "d" : x === "bomb" ? "b" : x === "fpv" ? "f" : x === "snickers" ? "s" : x === "apple" ? "a" : isAmmo(x) ? x.slice(4) : "-").join(""),
      })),
      e: enemies.map(e => [e.id, r(e.x), r(e.y), e.type, Math.ceil(e.hp), e.maxHp, e.moving === false ? 0 : 1, e.hit > 0 ? 1 : 0, e.tgt ? e.tgt.id : -1]),
      b: bullets.map(b => [r(b.x), r(b.y), r(b.vx), r(b.vy)]),
      eb: enemyBullets.map(b => [r(b.x), r(b.y), r(b.vx), r(b.vy)]),
      ed: edrones.map(d => [r(d.x), r(d.y), d.hp, +d.age.toFixed(1), d.id]),
      p: pickups.map(p => [r(p.x), r(p.y), +p.t.toFixed(1), p.kind, p.w, p.ammo]),
      cs: mode === "cs" ? CS.snap() : 0, ev: evq, zn: mode === "br" && zone ? [r(zone.x), r(zone.y), r(zone.r)] : 0,
    };
    evq = [];
    return m;
  }
  // a cada cliente solo se le mandan los enemigos / balas cercanos a su pantalla (menos datos = menos lag)
  function snapFor(base, f) {
    if (!f) return base;
    if ((mode === "br" || mode === "cs") && f.dead) f = spectated(f) || f;
    const near = a => Math.abs(a[a.length === 9 ? 1 : 0] - f.x) < 1000 && Math.abs(a[a.length === 9 ? 2 : 1] - f.y) < 650;
    return Object.assign({}, base, { e: base.e.filter(near), b: base.b.filter(near), eb: base.eb.filter(near), p: base.p.filter(near) });
  }
  function hostTick(dt) {
    frames++;
    const now = performance.now();
    if (now - fpsFrom >= 1000) { fps = Math.round(frames * 1000 / (now - fpsFrom)); frames = 0; fpsFrom = now; }
    snapT += dt;
    if (snapT >= SNAP_DT) {
      snapT = 0;
      const base = snapshot();
      for (const sl of slots) if (sl && sl.conn && !congested(sl.conn)) send(sl.conn, snapFor(base, fighters.find(o => o.id === sl.id)));
    }
    else if (evq.length > 120) evq.length = 120;
    if (state === "over" && !overSent) {
      overSent = true;
      sendAll({ t: "over", wt: winTeam, w: missionWon ? 1 : 0, pt: Math.floor(playTime), k: kills, sc: score, f: fighters.map(o => ({ i: o.id, k: o.kills || 0, de: o.deaths || 0 })) });
    }
  }

  // ---------- cliente ----------
  function join(c) {
    c = c.toUpperCase();
    if (c.length !== 4) { status = "Type the 4-letter room code first."; return; }
    cleanup(); status = "Connecting to room " + c + "...";
    try { peer = new Peer(); } catch (e) { return fail("Online play is not available (PeerJS failed to load)."); }
    joinTimer = setTimeout(() => { if (state === "online") fail("Could not connect to room " + c + ". Check the code (or the network)."); }, 12000);
    peer.on("error", err => fail(err.type === "peer-unavailable" ? "Room " + c + " does not exist." : "Connection error: " + (err.type || err.message || err)));
    peer.on("open", () => {
      const conn = peer.connect(PREFIX + c, { reliable: true, serialization: "json" });
      hostConn = conn;
      conn.on("open", () => { send(conn, { t: "hello", n: Profile.name }); });
      conn.on("data", clientData);
      conn.on("close", () => { if (online && online.role === "client" || state === "lobby") { leave(); notice = "The host closed the room."; state = "menu"; } });
      conn.on("error", () => {});
    });
  }
  function clientData(m) {
    if (!m) return;
    if (m.t === "welcome") { clearTimeout(joinTimer); myId = m.you; online = { role: "client", mode: "coop", myId }; mySel = "sergiy"; status = ""; state = "lobby"; }
    else if (m.t === "full") fail("The room is full.");
    else if (m.t === "started") fail("That match has already started.");
    else if (m.t === "lobby") { lobbyView = m; if (online) online.mode = m.mode; }
    else if (m.t === "start") startClient(m);
    else if (m.t === "s") applySnap(m);
    else if (m.t === "pong") ping = Math.round(performance.now() - m.s);
    else if (m.t === "over") {
      for (const a of m.f) { const o = fighters.find(f => f.id === a.i); if (o) { o.kills = a.k; o.deaths = a.de; } }
      playTime = m.pt; kills = m.k; score = m.sc; missionWon = !!m.w; winTeam = m.wt; state = "over"; mouse.down = false;
    }
  }
  function startClient(m) {
    online = { role: "client", mode: m.mode, myId };
    netHost = false; twoPlayer = false; p2 = null; WW = 1536; WH = 960; CS.stop(); mission = MISSIONS[m.mode] ? m.mode : "free"; missionWon = false;
    biomeId = m.biome; biome = BIOMES[biomeId]; daytime = !!m.day;
    groundCv = biome.gen ? makeGroundCanvas(biome.gen) : grassImg; medkitImg = getImg(biome.med); biomeBanner = 3;
    world = { items: m.items.map(a => ({ name: a[0], im: getImg(a[0]), x: a[1], y: a[2], w: a[3], h: a[4], kind: a[5] })), solids: m.solids, bushes: [] };
    world.bushes = m.bushes.map(a => { const b = { it: world.items[a[0]], ex: a[1], ey: a[2], rx: a[3], ry: a[4] }; b.it.bush = b; return b; });
    bullets = []; enemyBullets = []; enemies = []; particles = []; pickups = []; floaters = []; edrones = [];
    brSize = m.size || 1; winTeam = -1; zone = m.zn ? { x: m.zn[0], y: m.zn[1], r: m.zn[2], r0: m.zn[2] } : null;
    fighters = m.fighters.map(a => {
      const f = makeFighter(a.x, a.y, a.c); f.id = a.id; f.name = nameOf(a.id); f.col = COLORS[a.id]; f.kills = 0; f.deaths = 0;
      f.px = a.x; f.py = a.y; f.pa = 0;
      if (m.mode === "br") { f.team = a.tm; if (brSize > 1) f.col = TEAM_COLORS[a.tm]; }
      if (m.mode === "cs") f.team = a.tm;
      if (a.id !== myId) f.remote = true;
      return f;
    });
    player = fighters.find(f => f.id === myId);
    if (m.mode === "cs") CS.clientStart(m.cs);
    playTime = 0; kills = 0; score = 0; vsTime = VS_TIME; inputT = 0;
    ping = null; pingT = 0; fps = 0; frames = 0; fpsFrom = performance.now();
    updateCamera();
    state = "play"; lockMouse();
  }
  function applySnap(m) {
    if (!online || online.role !== "client" || !player) return;
    playTime = m.pt; kills = m.k; score = m.sc; vsTime = m.vt;
    if (m.zn && zone) { zone.x = m.zn[0]; zone.y = m.zn[1]; zone.r = m.zn[2]; }
    const newRound = m.cs ? CS.apply(m.cs) : false;
    const ids = new Set();
    for (const a of m.f) {
      const o = fighters.find(f => f.id === a.i); if (!o) continue;
      ids.add(a.i);
      const wasDead = o.dead;
      if (o === player && a.hp < o.hp) shake = Math.max(shake, 5);
      o.hp = a.hp; o.maxHp = a.mh; o.dead = !!a.d; o.hurt = a.h ? 0.2 : 0; o.swingT = a.sw; o.weaponIdx = a.wi; o.ammo = a.am; o.drones = a.dn; o.fists = !!a.fs; o.hasGun = !!a.hg; o.reloadT = a.rl ? 1 : 0;
      o.cd = a.cd; o.rt = a.rt; o.kills = a.k; o.deaths = a.de; o.speed = (CHAR_STATS[a.c] || CHAR_STATS.sergiy).speed;
      if (o.char !== a.c) o.char = a.c;
      o.healT = a.ht || 0; o.healIt = a.hi || "medkit";
      if (a.iv) o.inv = Array.from(a.iv, c => c === "m" ? "medkit" : c === "d" ? "drone" : c === "b" ? "bomb" : c === "f" ? "fpv" : c === "s" ? "snickers" : c === "a" ? "apple" : c >= "0" && c <= "3" ? "ammo" + c : null);
      o.drone = a.dr ? { x: a.dr[0], y: a.dr[1], t: a.dr[2], age: a.dr[3], hp: a.dr[4], rot: (o.drone ? o.drone.rot : 0) + 20 } : null;
      if (o === player) {
        if (newRound || CS.frozen() || o.dead || wasDead || Math.hypot(a.x - o.x, a.y - o.y) > 250) { o.x = a.x; o.y = a.y; }   // al reaparecer o si hay mucha diferencia, se acepta la posicion del anfitrion
      } else { o.px = a.x; o.py = a.y; o.pa = a.a; o.moving = !!a.mv; if (newRound || o.dead || wasDead) { o.x = a.x; o.y = a.y; } }
    }
    fighters = fighters.filter(f => ids.has(f.id));
    // enemigos: se conservan por id para suavizar su movimiento
    const old = new Map(enemies.map(e => [e.id, e]));
    enemies = m.e.map(a => {
      let e = old.get(a[0]);
      if (!e) { e = { id: a[0], x: a[1], y: a[2], type: a[3], r: a[3] === "tank" ? 19 : 13, walk: 0, vis: false }; }
      e.px = a[1]; e.py = a[2]; e.hp = a[4]; e.maxHp = a[5]; e.moving = !!a[6]; e.hit = a[7] ? 0.1 : 0; e.tgt = fighters.find(f => f.id === a[8]) || null;
      return e;
    });
    bullets = m.b.map(a => ({ x: a[0], y: a[1], vx: a[2], vy: a[3], color: "#ffd24a" }));
    edrones = (m.ed || []).map(a => ({ x: a[0], y: a[1], hp: a[2], age: a[3], id: a[4], owner: 0, rot: a[3] * 50 }));
    enemyBullets = m.eb.map(a => ({ x: a[0], y: a[1], vx: a[2], vy: a[3] }));
    pickups = m.p.map(a => ({ x: a[0], y: a[1], t: a[2], kind: a[3], w: a[4], ammo: a[5] }));
    for (const ev of m.ev) {   // efectos (particulas, textos, sonidos) que ocurrieron en el anfitrion
      if (ev[0] === "p") puff(ev[1], ev[2], ev[3], ev[4]);
      else if (ev[0] === "f") float(ev[1], ev[2], ev[3], ev[4]);
      else if (ev[0] === "s" && Sfx[ev[1]]) Sfx[ev[1]]();
    }
  }
  // un fotograma del cliente: mueve a mi personaje, envia mi estado y suaviza lo que llega del anfitrion
  function clientUpdate(dt) {
    const me = player;
    let dx = 0, dy = 0;
    if (!me.dead) {
      if (keys[b1.left] || keys["arrowleft"]) dx--;
      if (keys[b1.right] || keys["arrowright"]) dx++;
      if (keys[b1.up] || keys["arrowup"]) dy--;
      if (keys[b1.down] || keys["arrowdown"]) dy++;
      moveFighter(me, dx, dy, dt, false, true);
      updateCamera();
      me.angle = Math.atan2(mouse.y + cam.y - (me.y - 9), mouse.x + cam.x - me.x);
    } else { me.moving = false; updateCamera(); }
    inputT += dt;
    frames++;
    const now = performance.now();
    if (now - fpsFrom >= 1000) { fps = Math.round(frames * 1000 / (now - fpsFrom)); frames = 0; fpsFrom = now; }
    pingT += dt;
    if (pingT >= 1) { pingT = 0; send(hostConn, { t: "ping", s: now, p: ping, f: fps }); }
    if (inputT >= INPUT_DT && !congested(hostConn)) {
      inputT = 0;
      send(hostConn, { t: "i", x: r(me.x), y: r(me.y), a: +me.angle.toFixed(3), dx, dy, mv: me.moving ? 1 : 0, f: mouse.down && !me.dead ? 1 : 0, r: keys[b1.reload] ? 1 : 0, u: keys[b1.pickup] ? 1 : 0, rn: CS.round() });
    }
    const k = Math.min(1, dt * 14);
    for (const o of fighters) if (o.healT > 0) o.healT = Math.max(0, o.healT - dt);
    for (const o of fighters) {
      if (o === me) { o.bush = bushAt(o); o.hidden = !!o.bush; continue; }
      if (o.px !== undefined) { o.x += (o.px - o.x) * k; o.y += (o.py - o.y) * k; o.angle = o.pa; }
      if (o.moving) o.walk += dt * 12;
      o.bush = bushAt(o); o.hidden = !!o.bush;
    }
    for (const e of enemies) {
      e.x += (e.px - e.x) * k; e.y += (e.py - e.y) * k;
      if (e.moving) e.walk += dt * (e.type === "runner" ? 14 : 7);
      e.hit = Math.max(0, e.hit - dt);
    }
    for (const b of bullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
    for (const b of enemyBullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
        biomeBanner = Math.max(0, biomeBanner - dt);
    Sfx.tick(dt);
    updateFx(dt);
    computeVis();
  }
  function change(id) {
    if (!online) return;
    if (online.role === "host") changeChar(player, id); else send(hostConn, { t: "ch", c: id });
  }
  // habilidad (dron / medkit)
  function ability() {
    if (!online) return;
    if (online.role === "host") special(player); else send(hostConn, { t: "sp" });
  }

  // ---------- pantallas ----------
  const BTN = {
    hostCoop: { label: "Co-op", x: 330, y: 108, w: 145, h: 54 },
    hostCs: { label: "CS2", x: 485, y: 108, w: 145, h: 54 },
    hostM1: { label: "Mission 1", x: 330, y: 170, w: 145, h: 54 },
    hostM2: { label: "Mission 2", x: 485, y: 170, w: 145, h: 54 },
    hostVs: { label: "Versus", x: 330, y: 232, w: 145, h: 54 },
    hostBr: { label: "Battle Royale", x: 485, y: 232, w: 145, h: 54 },
    join: { label: "Join", x: 640, y: 346, w: 120, h: 50 },
    back: { label: "Back", x: 330, y: 500, w: 300, h: 54 },
    leave: { label: "Leave", x: 20, y: 18, w: 120, h: 36 },
  };
  const START_BTN = { label: "START", x: 330, y: 545, w: 300, h: 50 };
  const SIZE_BTNS = [1, 2, 3, 4].map((n, i) => ({ n, label: n === 1 ? "Solo" : "Teams of " + n, x: 250 + i * 128, y: 200, w: 120, h: 28 }));
  const MAP_BTN = { label: "", x: 20, y: 545, w: 290, h: 50 };
  const mapName = id => BIOMES[id] ? BIOMES[id].name : "Random";
  function nextMap() {
    const list = ["random", ...Object.keys(BIOMES)];
    brMap = list[(list.indexOf(brMap) + 1) % list.length];
    broadcastLobby();
  }
  const TEAM_BTN = { label: "Change my team", x: 780, y: 200, w: 160, h: 28 };
  const CODE_BOX = { x: 330, y: 346, w: 300, h: 50 };
  function bg() {
    ctx.fillStyle = "#0a1208"; ctx.fillRect(-OFFX, 0, RW, H);
    if (menuBg.complete && menuBg.naturalWidth) {
      const s = Math.max(RW / menuBg.naturalWidth, H / menuBg.naturalHeight), w = menuBg.naturalWidth * s, h = menuBg.naturalHeight * s;
      ctx.drawImage(menuBg, (RW - w) / 2 - OFFX, (H - h) / 2, w, h);
    }
    ctx.fillStyle = "#000000b0"; ctx.fillRect(-OFFX, 0, RW, H);
  }
  function text(t, x, y, font, color, align = "center") {
    ctx.textAlign = align; ctx.textBaseline = "middle"; ctx.font = font; ctx.fillStyle = color; ctx.fillText(t, x, y);
  }
  function drawOnline() {
    bg();
    text("ONLINE", W / 2, 70, "bold 54px Impact, sans-serif", "#3ddc55");
    drawButton(BTN.hostCoop, 22); drawButton(BTN.hostCs, 22); drawButton(BTN.hostM1, 22); drawButton(BTN.hostM2, 22); drawButton(BTN.hostVs, 22); drawButton(BTN.hostBr, 18);
    text("up to 6 players · Battle Royale and CS2: up to 8", W / 2, 304, "14px sans-serif", "#bbb");
    text("— or join a friend's room —", W / 2, 328, "bold 16px sans-serif", "#ffe27a");
    ctx.fillStyle = "#1b2a1b"; rr(CODE_BOX.x, CODE_BOX.y, CODE_BOX.w, CODE_BOX.h, 10); ctx.fill();
    ctx.strokeStyle = "#ffe27a"; ctx.lineWidth = 3; rr(CODE_BOX.x, CODE_BOX.y, CODE_BOX.w, CODE_BOX.h, 10); ctx.stroke();
    const caret = Math.floor(performance.now() / 500) % 2 && typed.length < 4 ? "_" : "";
    text(typed ? typed + caret : "ROOM CODE" + (caret ? "" : ""), CODE_BOX.x + CODE_BOX.w / 2, CODE_BOX.y + CODE_BOX.h / 2, "bold 28px monospace", typed ? "#fff" : "#6a7a6a");
    drawButton(BTN.join, 22);
    if (status) text(status, W / 2, 430, "bold 16px sans-serif", /^(Creating|Connecting)/.test(status) ? "#ffe27a" : "#ff9c9c");
    text("The room code travels through the free PeerJS server; the game itself goes directly between players.", W / 2, 470, "12px sans-serif", "#778");
    drawButton(BTN.back, 22);
  }
  function drawLobby() {
    bg();
    const isHost = online && online.role === "host";
    drawButton(BTN.leave, 16);
    text("ROOM " + (isHost ? code : "(connected)"), W / 2, 40, "bold 40px Impact, sans-serif", "#3ddc55");
    const br = lobbyView.mode === "br", cs = lobbyView.mode === "cs";
    text((cs ? "CS2 · plant or defuse the bomb · first to 8 rounds" : br ? "BATTLE ROYALE · one life, the last " + (lobbyView.size > 1 ? "team" : "player") + " standing wins" : lobbyView.mode === "versus" ? "VERSUS · free-for-all, 3 min, most kills wins" : MISSIONS[lobbyView.mode] ? "MISSION " + MISSIONS[lobbyView.mode].n + ": kill " + MISSIONS[lobbyView.mode].kills + " Russians and survive " + MISSIONS[lobbyView.mode].time / 60 + " minutes, together" : "CO-OP · survive together against the Z soldiers") + (isHost ? "  ·  give the code to your friends" : ""), W / 2, 82, "bold 15px sans-serif", "#ffe27a");
    const count = maxFor(lobbyView.mode), step = 942 / count;
    for (let i = 0; i < count; i++) {
      const s = lobbyView.slots[i], x = 14 + i * step, y = 108, w = step - 10, h = 86, teams = br && lobbyView.size > 1, col = cs && s ? CS.SIDE_COLORS[s.tm] : teams && s ? TEAM_COLORS[s.tm] : COLORS[i];
      ctx.fillStyle = s ? "#1f3a1f" : "#141c14"; rr(x, y, w, h, 12); ctx.fill();
      ctx.strokeStyle = s ? col : "#2a3a2a"; ctx.lineWidth = 3; rr(x, y, w, h, 12); ctx.stroke();
      if (s) {
        text(nameOf(i), x + w / 2, y + 22, "bold " + (br || cs ? 13 : 15) + "px sans-serif", COLORS[i]);
        text(CHAR_NAMES[s.c] || s.c, x + w / 2, y + 44, (br || cs ? 11 : 13) + "px sans-serif", "#ddd");
        if (cs) text(s.tm ? "CT" : "TERRORIST", x + w / 2, y + 60, "bold 12px sans-serif", col);
        if (teams) text("TEAM " + TEAM_NAMES[s.tm], x + w / 2, y + 60, "bold 12px sans-serif", TEAM_COLORS[s.tm]);
        text([i === myId ? "you" : "", i === 0 ? "host" : ""].filter(Boolean).join(" · "), x + w / 2, y + 75, "11px sans-serif", "#9ab");
      } else text("waiting...", x + w / 2, y + h / 2, "13px sans-serif", "#556");
    }
    text("Pick your soldier", 25, 214, "bold 16px sans-serif", "#cfd8c4", "left");
    if (cs) {
      drawButton(TEAM_BTN, 14);
      if (isHost) { MAP_BTN.label = "Time: " + (lobbyView.day ? "DAY" : "NIGHT") + "  ▸"; drawButton(MAP_BTN, 18); }
      else text("Time: " + (lobbyView.day ? "DAY" : "NIGHT"), 165, 570, "bold 18px sans-serif", "#7ad0ff");
    }
    if (br) {
      if (isHost) for (const b of SIZE_BTNS) { drawButton(b, 14); if (b.n === lobbyView.size) { ctx.strokeStyle = "#ffe27a"; ctx.lineWidth = 4; rr(b.x, b.y, b.w, b.h, 10); ctx.stroke(); } }
      else text(lobbyView.size > 1 ? "Teams of " + lobbyView.size : "Solo", W / 2, 214, "bold 16px sans-serif", "#ffe27a");
      if (lobbyView.size > 1) drawButton(TEAM_BTN, 14);
      if (isHost) { MAP_BTN.label = "Map: " + mapName(lobbyView.map) + "  ▸"; drawButton(MAP_BTN, 18); }
      else text("Map: " + mapName(lobbyView.map), 165, 570, "bold 18px sans-serif", "#7ad0ff");
    }
    if (notice) text(notice, W / 2, 522, "bold 16px sans-serif", "#ff9c9c");
    layoutCards(false);
    CARDS.forEach(c => { c.y = 232; c.h = 270; });
    drawCardSet(CARDS, mySel);
    if (isHost) drawButton(START_BTN, 26);
    else text("Waiting for the host to start...", W / 2, 570, "bold 22px sans-serif", "#ffe27a");
  }
  function drawScreen() { if (state === "online") drawOnline(); else drawLobby(); }

  function click() {
    if (state === "online") {
      if (inRect(BTN.hostCoop)) host("coop");
      else if (inRect(BTN.hostCs)) host("cs");
      else if (inRect(BTN.hostM1)) host("m1");
      else if (inRect(BTN.hostM2)) host("m2");
      else if (inRect(BTN.hostVs)) host("versus");
      else if (inRect(BTN.hostBr)) host("br");
      else if (inRect(BTN.join)) join(typed);
      else if (inRect(BTN.back)) back();
    } else if (state === "lobby") {
      if (inRect(BTN.leave)) { back(); return; }
      if (lobbyView.mode === "cs") {
        if (inRect(TEAM_BTN)) { if (online.role === "host") nextTeam(0); else send(hostConn, { t: "team" }); return; }
        if (online.role === "host" && inRect(MAP_BTN)) { CS.day = !CS.day; broadcastLobby(); return; }
      }
      if (lobbyView.mode === "br") {
        const b = SIZE_BTNS.find(inRect);
        if (b && online.role === "host") { notice = ""; setSize(b.n); return; }
        if (online.role === "host" && inRect(MAP_BTN)) { nextMap(); return; }
        if (lobbyView.size > 1 && inRect(TEAM_BTN)) { if (online.role === "host") nextTeam(0); else send(hostConn, { t: "team" }); return; }
      }
      const c = CARDS.find(inRect);
      if (c) {
        mySel = c.id;
        if (online.role === "host") { slots[0].c = c.id; broadcastLobby(); } else send(hostConn, { t: "pick", c: c.id });
      }
      if (online.role === "host" && inRect(START_BTN)) startMatch();
    }
  }
  function key(ev) {
    if (ev.key === "Enter") { join(typed); return true; }
    if (ev.key === "Backspace") { typed = typed.slice(0, -1); return true; }
    if (/^[a-zA-Z]$/.test(ev.key) && typed.length < 4) { typed += ev.key.toUpperCase(); return true; }
    return false;
  }

  // ---------- HUD y resultados ----------
  function drawHUD() {
    ctx.textBaseline = "top";
    const ms = v => typeof v === "number" ? v + " ms" : "...", bad = (p, f) => p > 200 || (f > 0 && f < 30);
    if (online.role === "client") text("ping " + ms(ping) + " · " + fps + " fps", W / 2, 52, "12px sans-serif", bad(ping, fps) ? "#ff9c9c" : "#cfd8c4");
    else {   // el anfitrion ve sus fps y el ping y fps de cada amigo
      const others = slots.filter(s => s && s.conn);
      const line = others.map(s => nameOf(s.id) + ": " + ms(s.ping) + (s.fps ? " · " + s.fps + " fps" : ""));
      const all = ["you: " + fps + " fps", ...line], color = bad(0, fps) || others.some(s => bad(s.ping, s.fps)) ? "#ff9c9c" : "#cfd8c4";
      if ((online.mode === "br" || online.mode === "cs") && others.length > 2) {   // muchos jugadores: una sola linea con el que peor va
        const worst = others.slice().sort((a, b) => (b.ping || 0) - (a.ping || 0))[0];
        text("you: " + fps + " fps   |   worst ping: " + nameOf(worst.id) + " " + ms(worst.ping), W / 2, 58, "12px sans-serif", color);
      } else for (let i = 0; i < all.length; i += 3) text(all.slice(i, i + 3).join("   |   "), W / 2, 52 + (i / 3) * 15, "12px sans-serif", color);
    }
    if (online.mode === "versus") {
      const t = Math.max(0, Math.ceil(vsTime));
      text(Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"), W / 2, 22, "bold 28px sans-serif", t <= 15 ? "#ff7a7a" : "#fff");
      const rows = fighters.slice().sort((a, b) => (b.kills || 0) - (a.kills || 0));
      rows.forEach((o, i) => text(o.name + (o === player ? " (you)" : "") + "  " + (o.kills || 0) + " kills", W - 12, 20 + i * 18, "bold 14px sans-serif", o.col || "#fff", "right"));
    } else {
      const br = online.mode === "br" || online.mode === "cs";
      if (online.mode === "br") brHUD();
      if (online.mode === "cs") CS.drawHUD();
      fighters.filter(o => o !== player && (!br || o.team === player.team)).forEach((o, i) => {
        const x = W - 190, y = 12 + i * 30;
        ctx.fillStyle = "#000a"; ctx.fillRect(x - 2, y, 182, 24);
        ctx.fillStyle = o.col || "#7ad0ff"; ctx.fillRect(x, y + 2, 178 * Math.max(0, o.hp) / o.maxHp, 20);
        text(o.name + " " + (CHAR_NAMES[o.char] || "") + (o.dead ? (br ? " · OUT" : " · DOWN " + Math.ceil(o.rt || 0) + "s") : ""), x + 4, y + 13, "bold 12px sans-serif", "#000", "left");
      });
    }
    ctx.textAlign = "left";
  }
  function brHUD() {
    const alive = fighters.filter(o => !o.dead), teams = new Set(alive.map(o => o.team)).size;
    text("ALIVE " + alive.length + (brSize > 1 ? "  ·  TEAMS " + teams : ""), W / 2, 18, "bold 22px sans-serif", "#fff");
    const left = Math.ceil(ZONE_WAIT - playTime);
    const out = zone && !player.dead && Math.hypot(player.x - zone.x, player.y - zone.y) > zone.r;
    text(out ? "OUTSIDE THE ZONE - GET BACK IN!" : left > 0 ? "Zone closes in " + left + "s" : "The zone is closing", W / 2, 41, "bold 14px sans-serif", out ? "#ff5a5a" : "#ffe27a");
    if (player.dead) text("YOU ARE OUT · spectating", W / 2, 100, "bold 22px sans-serif", "#ff9c9c");
  }
  function drawBrOver() {
    const teams = brSize > 1, winners = fighters.filter(o => o.team === winTeam), mine = player && player.team === winTeam;
    text(winTeam < 0 ? "DRAW" : mine ? "VICTORY!" : "DEFEAT", W / 2, 80, "bold 60px sans-serif", winTeam < 0 ? "#ffe27a" : mine ? "#3ddc55" : "#ff5a5a");
    if (winners.length) text("Winner: " + (teams ? "TEAM " + TEAM_NAMES[winTeam] : winners[0].name), W / 2, 140, "bold 28px sans-serif", winners[0].col || "#fff");
    const rows = fighters.slice().sort((a, b) => (b.team === winTeam) - (a.team === winTeam) || (b.kills || 0) - (a.kills || 0));
    rows.forEach((o, i) => text((teams ? TEAM_NAMES[o.team] + " · " : "") + o.name + (o === player ? " (you)" : "") + " · " + (CHAR_NAMES[o.char] || "") + "  ·  " + (o.kills || 0) + " kills", W / 2, 190 + i * 28, "bold 19px sans-serif", o.col || "#fff"));
    drawExitBtn();
  }
  function drawOver() {
    ctx.fillStyle = "#000c"; ctx.fillRect(-OFFX, 0, RW, H);
    if (online.mode === "br") return drawBrOver();
    if (online.mode === "cs") return CS.drawOver();
    const vs = online.mode === "versus";
    const rows = fighters.slice().sort((a, b) => (b.kills || 0) - (a.kills || 0));
    if (MISSIONS[online.mode]) text(missionWon ? "YOU WON" : "YOU DIED", W / 2, 90, "bold 60px sans-serif", missionWon ? "#3ddc55" : "#ff5a5a");
    else text(vs ? "TIME'S UP" : "YOU DIED", W / 2, 90, "bold 60px sans-serif", vs ? "#ffe27a" : "#ff5a5a");
    if (vs && rows.length) text("Winner: " + rows[0].name + " (" + CHAR_NAMES[rows[0].char] + ")", W / 2, 150, "bold 28px sans-serif", rows[0].col || "#fff");
    else text("Time " + Math.floor(playTime / 60) + ":" + String(Math.floor(playTime % 60)).padStart(2, "0") + " · Kills " + kills + (MISSIONS[online.mode] ? "" : " · Score " + score), W / 2, 150, "bold 26px sans-serif", "#fff");
    rows.forEach((o, i) => text(o.name + (o === player ? " (you)" : "") + " · " + (CHAR_NAMES[o.char] || "") + (vs ? "  ·  " + (o.kills || 0) + " kills / " + (o.deaths || 0) + " deaths" : ""), W / 2, 230 + i * 38, "bold 22px sans-serif", o.col || "#fff"));
    drawExitBtn();
  }
  function drawNotice() { if (notice) text(notice, W / 2, H - 40, "bold 16px sans-serif", "#ff9c9c"); }
  function clearNotice() { notice = ""; }

  return { open, leave, back, click, key, drawScreen, drawHUD, drawOver, drawNotice, clearNotice, hostTick, clientUpdate, ability, change, invMsg: m => send(hostConn, m) };
})();

