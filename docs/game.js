"use strict";
// Фиди Миди - Sergiy vs Z  (juego de disparos 2D, vista desde arriba)
// Controls: WASD / arrows = move, mouse = aim, hold click = attack

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const BW = 960;                                   // ancho base de los menus
let W = canvas.width, RW = W, OFFX = 0;           // W = ancho de la camara (se adapta a la ventana); RW = ancho real; OFFX = margen para centrar los menus
const H = canvas.height;
let WW = 1536, WH = 960;                        // tamano del mapa (mas grande que la camara); el modo CS2 usa el suyo
const cam = { x: 0, y: 0 };                     // esquina superior izquierda de la camara en el mapa
function updateCamera() {
  const f = player && !player.dead ? player : spectated(player) || p2 || player;
  if (!f) return;
  cam.x = Math.max(0, Math.min(WW - W, f.x - W / 2));
  cam.y = Math.max(0, Math.min(WH - H, f.y - H / 2));
}

// Anti-spam del AK-47: cargador limitado, recarga y dispersion que crece al disparar sin parar.
const MAG = 24, RELOAD_TIME = 1.6;

const WEAPONS = [
  // Sergiy solo lleva el AK-47: automatico, buen daño, poca dispersion.
  { name: "AK-47", unlock: 1, delay: 0.16, dmg: 2, speed: 850, pellets: 1, spread: 0.05, pierce: 0, color: "#ffd24a" },
  // El operador de drones lleva una pistola debil (su arma principal es el dron)
  { name: "Pistol", unlock: 1, delay: 0.28, dmg: 1.5, speed: 800, pellets: 1, spread: 0.03, pierce: 0, color: "#ffd24a" },
  // MP5-SD (Pozdnikov): subfusil con silenciador, muy rapido
  { name: "MP5-SD", unlock: 1, delay: 0.09, dmg: 1.34, speed: 800, pellets: 1, spread: 0.04, pierce: 0, color: "#ffe9a8", silent: true },
  // Escopeta: la sueltan los soldados con escopeta
  { name: "Shotgun", unlock: 1, delay: 0.8, dmg: 1, speed: 750, pellets: 6, spread: 0.17, pierce: 0, color: "#ffd24a", life: 0.45 },
];
const MAG_BY_WEAPON = [24, 12, 30, 6];   // AK-47, pistola, MP5-SD, escopeta
const GUN_DRAW = [5, 0, 8, 2];           // dibujo de cada arma (ver drawGun)
const FOOD = { snickers: { name: "Snickers", heal: 12 }, apple: { name: "Apple", heal: 8 } };
const MEDIC_KITS = 3;
const MP5_MAG = 30, PISTOL_MAG = 12, DRONES_TOTAL = 3;   // balas por cargador y drones por partida
const magSizeOf = char => MAG_BY_WEAPON[weaponFor(char)];
const magSize = o => MAG_BY_WEAPON[o.weaponIdx];
const spareMags = char => hasSidearm(char) ? 2 : 3;   // cargadores de repuesto: pistola 2, AK y MP5 3
const weaponFor = id => id === "uncle" ? 3 : id === "mp5" ? 2 : hasSidearm(id) ? 1 : 0;
// punos (Pozdnikov): con la tecla de cambiar arma, o solos al quedarse sin municion
const FISTS = { range: 46, dmg: 0.75, cd: 0.22, arc: 1.0, block: false, kb: 22 };
// fists = usando cuerpo a cuerpo (pala, cuchillo o punos) en vez del arma de fuego
const meleeOf = o => o.fists ? MELEE[o.char] || FISTS : undefined;
// culatazo: con la escopeta sin balas (quien no tiene pala, cuchillo ni punos) se puede golpear de cerca
const BUTT = { range: 52, dmg: 2, cd: 0.5, arc: 1.0, block: false, kb: 30 };
const outOfShells = o => !o.fists && o.hasGun && o.weaponIdx === 3 && o.ammo <= 0 && o.mags <= 0;
const meleeNow = o => meleeOf(o) || (outOfShells(o) ? BUTT : undefined);
const startsMelee = char => !!MELEE[char];
const meleeName = char => char === "lopata" ? "Shovel" : char === "knife" ? "Knife" : "Fists";
function toggleFists(f) {
  if (!f || f.dead || !f.hasGun || !(f.char === "mp5" || MELEE[f.char])) return;
  if (f.fists && f.ammo <= 0 && f.mags <= 0) { float(f.x, f.y - 45, "No ammo", "#ffd27a"); return; }
  f.fists = !f.fists; f.reloadT = 0; f.swingT = 0; f.shotTimer = 0.2;
  float(f.x, f.y - 45, f.fists ? meleeName(f.char) : WEAPONS[f.weaponIdx].name, "#ffe27a");
}
const keys = {};
const mouse = { x: W / 2, y: H / 2, down: false };

let state = "menu"; // menu | play | over
let player, bullets, enemyBullets, enemies, particles, pickups, floaters;
let wave, playTime, kills, score, spawnTimer, best = 0;
// Misiones: "m1" = Mision 1 (bosque, matar 50 y sobrevivir 5 min), "free" = partida normal (mapa al azar)
let mission = "free", missionWon = false;
const MISSIONS = {
  m1: { n: 1, title: "FOREST AMBUSH", sub: "Forest Ambush", map: "forest", mapName: "the Forest", day: true, kills: 50, time: 300 },
  m2: { n: 2, title: "NIGHT WAR ZONE", sub: "Night War Zone", map: "war", mapName: "the War Zone", day: false, kills: 70, time: 360 },
};
const EAT_TIME = 2;   // segundos que se tarda en comer
const MED_HEAL = 25, MED_TIME = 5;   // cuanto cura cada botiquin y cuantos segundos tarda en usarse
// ---- Inventario: 20 huecos por jugador. 0-3 = hotbar (teclas 1-4), 4-19 = mochila. Objetos: "medkit", "drone" (hueco 0 del operador, fijo) ----
const INV_SIZE = 20;
const INV_THEMES = [
  { name: "Orange", frame: "#d98a3a", panel: "#a65a22", slot: "#7a3f17", line: "#e8a35a" },
  { name: "Blue", frame: "#7f9fb3", panel: "#3c586b", slot: "#2b4252", line: "#9cc0d6" },
  { name: "Black", frame: "#4a4a4a", panel: "#1e1e1e", slot: "#121212", line: "#5a5a5a" },
  { name: "Gray", frame: "#c4c4c4", panel: "#8c8c8c", slot: "#6a6a6a", line: "#dcdcdc" },
];
const themeOf = () => INV_THEMES[settings.invTheme] || INV_THEMES[0];
const ITEM_NAMES = { medkit: "Medkit (+" + MED_HEAL + " HP over " + MED_TIME + "s)", drone: "Kamikaze drone (locked)", snickers: "Snickers (+12 HP)", apple: "Apple (+8 HP)", ammo0: "AK-47 magazine", ammo1: "Pistol magazine", ammo2: "MP5-SD magazine", ammo3: "Shotgun shells", fpv: "Drone (use it, then the ability key detonates)", bomb: "Bomb (hold the pick-up key on site A or B to plant)" };
function invNew(char) { const a = new Array(INV_SIZE).fill(null); if (char === "operator") a[0] = "drone"; return a; }
function invStart(char) {
  const a = invNew(char);
  if (char === "medic") a.fill("medkit", 0, MEDIC_KITS);
  if (!startsMelee(char)) a.fill("ammo" + weaponFor(char), 4, 4 + spareMags(char));
  return a;
}
const isAmmo = id => typeof id === "string" && id.startsWith("ammo");
function addAmmo(f, w) {
  for (let k = 0; k < INV_SIZE; k++) { const i = (k + 4) % INV_SIZE; if (!f.inv[i]) { f.inv[i] = "ammo" + w; return true; } }
  return false;
}
function useMag(f) { const i = f.inv.lastIndexOf("ammo" + f.weaponIdx); if (i >= 0) f.inv[i] = null; }
function invAdd(f, id) { for (let i = 0; i < INV_SIZE; i++) if (!f.inv[i]) { f.inv[i] = id; return true; } return false; }
const invCount = (f, id) => f.inv.filter(x => x === id).length;
// al cambiar de personaje: el operador tiene el dron en el hueco 0; los demas no
function invFixChar(f) {
  if (f.char === "operator") {
    if (f.inv[0] !== "drone") { const it = f.inv[0]; f.inv[0] = "drone"; if (it && !invAdd(f, it)) invDropItem(f, it); }
  } else if (f.inv[0] === "drone") f.inv[0] = null;
}
function invSwap(f, a, b) {
  if (!(a >= 0 && a < INV_SIZE && b >= 0 && b < INV_SIZE) || a === b) return;
  if (f.inv[a] === "drone" || f.inv[b] === "drone") return;
  const t = f.inv[a]; f.inv[a] = f.inv[b]; f.inv[b] = t;
}
function invDropItem(f, it) {
  if (isAmmo(it)) {
    pickups.push({ kind: "ammo", w: +it.slice(4), x: f.x, y: f.y + 16, t: 60, noPick: f, noT: 1.5 });
    float(f.x, f.y - 45, "Ammo dropped", "#ffd27a"); return;
  }
  if (it === "fpv") { pickups.push({ kind: "drone", x: f.x, y: f.y + 16, t: 60, noPick: f, noT: 1.5 }); float(f.x, f.y - 45, "Drone dropped", "#ffd27a"); return; }
  if (it !== "medkit" && !FOOD[it]) return;
  pickups.push({ kind: it === "medkit" ? "med" : it, x: f.x, y: f.y + 16, t: 60, noPick: f, noT: 1.5 });
  float(f.x, f.y - 45, (FOOD[it] ? FOOD[it].name : "Medkit") + " dropped", "#ff8080");
}
function invDrop(f, i) {
  const it = f.inv[i]; if (!it || it === "drone" || f.dead) return;
  f.inv[i] = null; invDropItem(f, it);
}
// accion de inventario: en un cliente online se pide al anfitrion
function invDo(f, kind, a, b) {
  if (online && online.role === "client") { Net.invMsg({ t: "iv", k: kind, a, b }); return; }
  invApply(f, kind, a, b);
}
function invApply(f, kind, a, b) {
  if (!f || f.dead) return;
  if (kind === "use") { if (a >= 0 && f.inv[a] === "drone") special(f); else if (a >= 0 && f.inv[a] === "fpv") useFpv(f, a); else useMedkit(f, a); }
  else if (kind === "swap") invSwap(f, a, b);
  else if (kind === "drop") invDrop(f, a);
  else if (kind === "pick") pickupNear(f);
  else if (kind === "fists") toggleFists(f);
}
// recoger lo que haya mas cerca en el suelo (hay que pulsar la tecla)
function nearestPickup(f) {
  let best = null, bd = 1e9;
  for (const p of pickups) {
    if (!(p.t > 0) || (p.noPick === f && p.noT > 0)) continue;
    const d = Math.hypot(f.x - p.x, f.y - p.y);
    if (d < f.r + 26 && d < bd) { best = p; bd = d; }
  }
  return best;
}
function pickupName(p) {
  if (p.kind === "gun") return WEAPONS[p.w].name;
  if (p.kind === "ammo") return WEAPONS[p.w].name + " ammo";
  if (p.kind === "drone") return "Drone";
  return FOOD[p.kind] ? FOOD[p.kind].name : "Medkit";
}
function pickupNear(f) {
  if (!f || f.dead || state !== "play") return;
  const p = nearestPickup(f);
  if (!p) return;
  const say = (t, c) => float(f.x, f.y - 45, t, c || "#ffe27a");
  if (p.kind === "gun") takeGun(f, p, say);
  else if (p.kind === "drone") {
    if (f.char === "operator") { f.drones++; p.t = 0; say("+1 drone", "#7dff8a"); }
    else if (invAdd(f, "fpv")) { p.t = 0; say("+1 drone", "#7dff8a"); }
    else say("Inventory full", "#ffd27a");
  }
  else if (p.kind === "ammo") {
    if (addAmmo(f, p.w)) { p.t = 0; say("+1 " + WEAPONS[p.w].name + " mag"); }
    else say("Inventory full", "#ffd27a");
  } else if (invAdd(f, p.kind === "med" || !p.kind ? "medkit" : p.kind)) { p.t = 0; say("+1 " + pickupName(p), "#7dff8a"); }
  else say("Inventory full", "#ffd27a");
}
// coger un arma: si es la misma que llevas, le sacas las balas; si es otra, sueltas la tuya
function takeGun(f, p, say) {
  if (f.hasGun && f.weaponIdx === p.w) {
    const n = Math.min(p.ammo, MAG_BY_WEAPON[p.w] - f.ammo);
    if (n <= 0) { say(p.ammo ? "Already loaded" : "Empty gun", "#ffd27a"); return; }
    f.ammo += n; p.ammo -= n; say("+" + n + " bullets");
    if (p.ammo <= 0) p.t = 0;
    return;
  }
  if (f.hasGun) {
    pickups.push({ kind: "gun", w: f.weaponIdx, ammo: f.ammo, x: f.x, y: f.y + 16, t: 60, noPick: f, noT: 0.8 });
  }
  f.weaponIdx = p.w; f.ammo = p.ammo; f.hasGun = true; f.fists = false;
  f.reloadT = 0; f.shotTimer = 0.3; f.heat = 0; p.t = 0;
  say(WEAPONS[p.w].name);
}
// lo que suelta un enemigo al morir
function dropLoot(e) {
  const add = (o, dx, dy) => { const p = Object.assign({ x: e.x + dx, y: e.y + dy, t: 25 }, o); resolveSolids(p, 14); pickups.push(p); };
  const w = e.type === "rifle" ? 0 : e.type === "shotgun" ? 3 : e.type === "mp5" ? 2 : -1;   // solo los armados dejan arma y municion
  if (e.type === "pilot") add({ kind: "drone" }, 0, 8);
  if (w >= 0) { add({ kind: "gun", w, ammo: MAG_BY_WEAPON[w] }, -22, 0); add({ kind: "ammo", w }, 22, 6); }
  if (Math.random() < 0.25) add({ kind: Math.random() < 0.5 ? "snickers" : "apple" }, 0, 24);
  // en 2 jugadores los botiquines los pone el medico (salvo en la Mision 1)
  if ((!twoPlayer || MISSIONS[mission]) && Math.random() < (MISSIONS[mission] ? 0.18 : 0.15)) add({ kind: "med" }, 0, -22);
}
const fmtTime = t => Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
let shake = 0;

let selected = "sergiy";   // personaje elegido: "sergiy" | "lopata" | "knife"
const CHAR_STATS = { sergiy: { hp: 100, speed: 190 }, lopata: { hp: 150, speed: 215 }, knife: { hp: 200, speed: 240 }, operator: { hp: 100, speed: 200 }, medic: { hp: 100, speed: 205 }, mp5: { hp: 100, speed: 205 }, uncle: { hp: 100, speed: 200 } };
const MEDKIT_CD = 15;
const hasSidearm = id => id === "operator" || id === "medic";   // llevan pistola en vez de AK
// armas cuerpo a cuerpo: alcance, daño, tiempo entre golpes, arco, si desvia balas, empuje
const MELEE = {
  lopata: { range: 82, dmg: 3, cd: 0.38, arc: 1.05, block: true, kb: 40 },
  knife: { range: 58, dmg: 2, cd: 0.17, arc: 1.25, block: false, kb: 16 },
};
// Modo 2 jugadores: J1 = WASD + raton, J2 = operador de dron (flechas + Espacio)
let twoPlayer = false, p2 = null, targets = [];
// Online: fighters = todos los combatientes de la partida (yo, J2 local y los remotos). online = { role: "host"|"client", mode: "coop"|"versus", ... } (ver net.js)
let fighters = [], online = null, netHost = false, evq = [], enemyIdSeq = 1, vsTime = 0;
const isVersus = () => !!(online && online.mode === "versus");
const VS_MULT = 7, VS_TIME = 180, VS_RESPAWN = 4;   // en versus el daño se multiplica (la vida es 100, no 2)
const RES_ALIVE = f => f && !f.dead;
// Battle Royale: una sola vida, gana el ultimo jugador o equipo en pie
const isBR = () => !!(online && online.mode === "br");
const isCS = () => !!(online && online.mode === "cs");
const isTeams = () => isBR() || isCS();   // una vida y equipos
const isPvp = () => isVersus() || isTeams();
const isAlly = (a, b) => isTeams() && !!a && !!b && a.team === b.team;
const spectated = f => (isTeams() && f && fighters.find(o => !o.dead && o.team === f.team)) || fighters.find(o => !o.dead);
let zone = null, winTeam = -1;   // zona segura { x, y, r0, r } y equipo ganador
const ZONE_WAIT = 25, ZONE_SHRINK = 150, ZONE_MIN = 90, ZONE_LAST = 30, ZONE_DPS = 4, ZONE_END_DPS = 10;
function zoneRadius(z, t) {
  if (t <= ZONE_WAIT) return z.r0;
  if (t <= ZONE_WAIT + ZONE_SHRINK) return z.r0 + (ZONE_MIN - z.r0) * (t - ZONE_WAIT) / ZONE_SHRINK;
  return Math.max(0, ZONE_MIN * (1 - (t - ZONE_WAIT - ZONE_SHRINK) / ZONE_LAST));
}
// prepara la partida (anfitrion): zona, equipos separados por el mapa y botin repartido
function setupBR() {
  const x = WW * (0.3 + Math.random() * 0.4), y = WH * (0.3 + Math.random() * 0.4);
  const r0 = Math.hypot(Math.max(x, WW - x), Math.max(y, WH - y));
  zone = { x, y, r0, r: r0 }; winTeam = -1;
  const teams = [...new Set(fighters.map(f => f.team))], turn = Math.random() * Math.PI * 2;
  teams.forEach((t, i) => {
    const a = turn + i * Math.PI * 2 / teams.length;
    fighters.filter(f => f.team === t).forEach((f, k) => {
      f.x = WW / 2 + Math.cos(a) * WW * 0.4 + (k % 2) * 34; f.y = WH / 2 + Math.sin(a) * WH * 0.4 + Math.floor(k / 2) * 34;
      f.x = Math.max(30, Math.min(WW - 30, f.x)); f.y = Math.max(30, Math.min(WH - 30, f.y));
      for (let n = 0; n < 3; n++) resolveSolids(f, 14);
    });
  });
  const drop = o => {
    const p = Object.assign({ x: 60 + Math.random() * (WW - 120), y: 60 + Math.random() * (WH - 120), t: 60 }, o);
    for (let n = 0; n < 3; n++) resolveSolids(p, 16);
    pickups.push(p);
  };
  for (const w of [0, 0, 2, 2, 3, 3]) drop({ kind: "gun", w, ammo: MAG_BY_WEAPON[w] });
  for (const f of fighters) { drop({ kind: "ammo", w: f.hasGun ? f.weaponIdx : 0 }); drop({ kind: "med" }); }
  for (const w of [0, 1, 2, 3]) drop({ kind: "ammo", w });
  for (let i = 0; i < 6; i++) drop({ kind: i % 2 ? "apple" : "snickers" });
}
// zona + fin de la partida (anfitrion)
function updateBR(dt) {
  if (!zone) return;
  zone.r = zoneRadius(zone, playTime);
  const dps = playTime > ZONE_WAIT + ZONE_SHRINK ? ZONE_END_DPS : ZONE_DPS;
  for (const f of fighters) if (!f.dead && Math.hypot(f.x - zone.x, f.y - zone.y) > zone.r) f.hp -= dps * dt;
}
function checkBR() {
  const alive = [...new Set(fighters.filter(RES_ALIVE).map(f => f.team))];
  if (alive.length <= 1) { winTeam = alive.length ? alive[0] : -1; state = "over"; }
}
function drawZone() {   // en coordenadas de pantalla, por encima de la niebla
  if (!isBR() || !zone) return;
  const x = zone.x - Math.round(cam.x), y = zone.y - Math.round(cam.y);
  ctx.save();
  ctx.fillStyle = "rgba(200,40,40,0.22)"; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(x, y, zone.r, 0, Math.PI * 2, true); ctx.fill("evenodd");
  ctx.strokeStyle = "#ff5a5a"; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x, y, zone.r, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}
// quienes aportan vision: en coop todo el equipo; en versus solo yo (o todos si estoy muerto: espectador)
function visionViewers() {
  const alive = fighters.filter(RES_ALIVE);
  if (isVersus() && RES_ALIVE(player)) return [player];
  if (isTeams() && player) { const mates = alive.filter(f => f.team === player.team); if (mates.length) return mates; }
  return alive;
}
const DRONE_CD = 10, DRONE_LIFE = 9, DRONE_R = 80, DRONE_DMG = 7, DRONE_SPEED = 290;
let selected2 = "operator";   // personaje del jugador 2
const SWING_TIME = 0.22;

// ---- Sonido (sintetizado con Web Audio, sin archivos): estilo guerra ----
const Sfx = (() => {
  let ac = null, master = null, reverb = null, noiseBuf = null, muted = false;
  let ambT = 2, vol = 0.7;
  function init() {
    if (ac) { if (ac.state === "suspended") ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    // compresor para que las explosiones y disparos suenen "gordos" sin saturar
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    master = ac.createGain(); master.gain.value = vol;
    master.connect(comp); comp.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // eco/reverberacion de campo abierto (impulso de ruido que se apaga)
    const len = Math.floor(ac.sampleRate * 1.8);
    const ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    reverb = ac.createConvolver(); reverb.buffer = ir;
    const rg = ac.createGain(); rg.gain.value = 0.55;
    reverb.connect(rg); rg.connect(master);
  }
  function route(node, wet) {
    node.connect(master);
    if (wet > 0 && reverb) { const w = ac.createGain(); w.gain.value = wet; node.connect(w); w.connect(reverb); }
  }
  // delay = segundos de retraso
  function noise(dur, vol, freq, type = "lowpass", q = 0.7, freqEnd, wet = 0, delay = 0) {
    if (!ac || muted) return;
    const t = ac.currentTime + delay;
    const s = ac.createBufferSource(); s.buffer = noiseBuf;
    const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); route(g, wet);
    s.start(t, Math.random() * 0.8, dur);
  }
  function tone(f0, f1, dur, vol, type = "sine", wet = 0, delay = 0) {
    if (!ac || muted) return;
    const t = ac.currentTime + delay;
    const o = ac.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); route(g, wet); o.start(t); o.stop(t + dur);
  }
  const r = () => 0.9 + Math.random() * 0.2; // variacion para que no suene repetido
  function explosion(vol, delay = 0) {
    noise(1.6, vol, 500, "lowpass", 0.7, 40, 0.9, delay);
    noise(0.5, vol * 0.8, 3000, "lowpass", 0.7, 150, 0.6, delay);
    tone(70, 22, 1.2, vol * 1.1, "sine", 0.5, delay);
  }
  return {
    init,
    rifle()   {
      noise(0.04, 1.0, 6000, "highpass", 0.7, 2500, 0.5);       // chasquido seco
      noise(0.22, 0.8, 3500 * r(), "lowpass", 0.7, 400, 0.7);   // cuerpo del disparo
      tone(150 * r(), 38, 0.2, 0.8, "sine", 0.4);                // golpe grave
      noise(0.05, 0.12, 4500, "bandpass", 3, 3000, 0, 0.32);     // casquillo al suelo
    },
    silenced(){   // disparo con silenciador: un "pfut" corto y el cerrojo
      noise(0.09, 0.45, 1400 * r(), "lowpass", 0.8, 300, 0.15);
      noise(0.03, 0.2, 3500, "bandpass", 3, 2500, 0);
      tone(120 * r(), 55, 0.07, 0.25, "sine");
    },
    enemyGun(){
      noise(0.03, 0.5, 5000, "highpass", 0.7, 2000, 0.8);
      noise(0.2, 0.45, 2500 * r(), "lowpass", 0.7, 350, 0.9);
      tone(110 * r(), 35, 0.18, 0.45, "sine", 0.7);
    },
    shotgun() {
      noise(0.05, 1.0, 5000, "highpass", 0.7, 1500, 0.6);
      noise(0.45, 1.0, 2500, "lowpass", 0.7, 150, 0.9);
      tone(80, 25, 0.4, 1.0, "sine", 0.6);
      noise(0.1, 0.25, 1800, "bandpass", 3, 1200, 0.3, 0.5);     // montar la escopeta
    },
    whiz()    { tone(3200 * r(), 1400, 0.22, 0.12, "sine", 0.2, 0.05); }, // bala que pasa cerca
    reload()  {
      noise(0.05, 0.4, 3500, "bandpass", 4, 2000, 0.2);          // sacar cargador
      noise(0.05, 0.4, 2500, "bandpass", 4, 1500, 0.2, 0.9);     // meter cargador
      noise(0.06, 0.5, 4000, "highpass", 0.7, 2500, 0.2, 1.35);  // cerrojo
    },
    step()    { noise(0.09, 0.3, 450 + Math.random() * 250, "lowpass", 1, 120, 0.1); tone(80, 40, 0.07, 0.2, "sine"); },
    hurt()    {
      tone(180, 50, 0.35, 0.8, "sawtooth", 0.3);
      noise(0.25, 0.6, 1200, "lowpass", 0.7, 150, 0.3);
      tone(2000, 1800, 0.4, 0.06, "sine", 0.2, 0.05);            // pitido en el oido
    },
    swing()   { noise(0.18, 0.3, 500, "bandpass", 1.5, 2800, 0.1); },
    hit()     { noise(0.12, 0.7, 1800, "lowpass", 1, 250, 0.3); tone(130, 45, 0.15, 0.7, "square", 0.2); },
    clang()   { tone(1600, 1200, 0.3, 0.3, "square", 0.5); tone(2400, 1900, 0.25, 0.15, "sine", 0.5); },
    boom()    { explosion(0.55); },
    die()     { noise(0.3, 0.4, 800, "lowpass", 0.7, 100, 0.5); tone(100, 35, 0.25, 0.4, "sine", 0.3); },
    // Ambiente de guerra: explosiones lejanas y rafagas a lo lejos
    tick(dt)  {
      if (!ac || muted) return;
      ambT -= dt;
      if (ambT > 0) return;
      ambT = 2.5 + Math.random() * 5;
      if (Math.random() < 0.6) explosion(0.22 + Math.random() * 0.2);
      else for (let i = 0; i < 5 + Math.floor(Math.random() * 6); i++) {
        noise(0.12, 0.1, 1500, "lowpass", 0.7, 300, 0.9, i * 0.09);
      }
    },
    toggleMute() { muted = !muted; return muted; },
    setVolume(v) { vol = Math.max(0, Math.min(100, v)) / 100; if (master) master.gain.value = vol; },
  };
})();

// ---- Opciones (se guardan en el equipo) ----
const settings = { volume: 70, sens: 50, invTheme: 0 };   // volumen 0-100, sensibilidad 1-100
try { Object.assign(settings, JSON.parse(localStorage.getItem("trd-settings") || "{}")); } catch (e) {}
function saveSettings() { try { localStorage.setItem("trd-settings", JSON.stringify(settings)); } catch (e) {} }
Sfx.setVolume(settings.volume);
// sensibilidad 1..100 -> multiplicador 0.25x .. 4x (50 = 1x)
const sensMult = () => Math.pow(10, 0.6 * (settings.sens - 50) / 50);
window.addEventListener("pointerdown", Sfx.init);
// Nombre de tecla independiente de la distribucion del teclado: letras y numeros por posicion fisica
function keyName(ev) {
  const c = ev.code || "";
  if (/^Key[A-Z]$/.test(c)) return c[3].toLowerCase();
  if (/^Digit\d$/.test(c)) return c[5];
  if (/^Numpad/.test(c)) return "num" + c.slice(6).toLowerCase();   // num8, num4, numenter...
  return ev.key.toLowerCase();
}
// ---- Controles configurables (se guardan en localStorage) ----
const DEFAULT_BINDS = {
  p1: { up: "w", down: "s", left: "a", right: "d", reload: "r", ability: "q", medkit: "e", inv: "tab", pickup: "f", swap: "g" },
  p2: { up: "arrowup", down: "arrowdown", left: "arrowleft", right: "arrowright", aimUp: "i", aimDown: "k", aimLeft: "j", aimRight: "l", attack: "enter", reload: "shift", ability: " ", medkit: "backspace", inv: "o", pickup: "p", swap: "u" },
};
const binds = { p1: Object.assign({}, DEFAULT_BINDS.p1), p2: Object.assign({}, DEFAULT_BINDS.p2) };
try { const s = JSON.parse(localStorage.getItem("trd-binds") || "{}"); for (const p of ["p1", "p2"]) Object.assign(binds[p], s[p] || {}); } catch (e) {}
const b1 = binds.p1, b2 = binds.p2;
function saveBinds() { try { localStorage.setItem("trd-binds", JSON.stringify(binds)); } catch (e) {} }
const KEY_LABELS = { " ": "Space", arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→", enter: "Enter", shift: "Shift", control: "Ctrl", alt: "Alt", tab: "Tab", backspace: "Backspace" };
function keyLabel(k) {
  if (!k) return "—";
  if (KEY_LABELS[k]) return KEY_LABELS[k];
  if (k.startsWith("num")) return "Num " + k.slice(3).toUpperCase();
  return k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1);
}
const moveStr = b => [b.up, b.left, b.down, b.right].map(keyLabel).join(" ");
window.addEventListener("keydown", Sfx.init);
window.addEventListener("keydown", ev => { if (keyName(ev) === "m") Sfx.toggleMute(); }); // M = silenciar

// ---- Mundo: biomas, arboles, arbustos y estructuras ----
// Cada partida se sortea un bioma. Cada uno define su suelo y sus sprites.
// Formato de sprite: [archivo, ancho en pantalla, opciones]
const BIOMES = {
  forest: {
    name: "FOREST", nTrees: 32, ground: "grass.jpg", med: "medkit", outside: "#1c2a16",
    trees: [["tree_spruce1", 90], ["tree_spruce2", 90], ["tree_pine", 85], ["tree_oak", 120], ["tree_burnt", 110], ["tree_bare", 110], ["f_oak2", 120], ["f_willow", 125]],
    camps: [["camp_tower", 140], ["camp_bunker", 140], ["camp_net", 140], ["camp_tent", 140], ["camp_spruce", 110], ["camp_tower2", 140], ["camp_netoak", 140],
            ["f_tower", 140], ["f_net", 140], ["f_sandtree", 140]],
    bushes: [["bush_small", 60, { hide: false }], ["bush_low", 75, { hide: false }], ["bush_a", 95], ["bush_wide", 135], ["bush_hedge", 120],
             ["bush_tall", 100], ["bush_dry", 100], ["bush_fern1", 105], ["bush_fern2", 105], ["bush_leafy", 115], ["bush_fern3", 105],
             ["f_bush1", 100], ["f_bush2", 100, { hide: false }], ["f_bush3", 120], ["f_fern", 105], ["f_bush5", 110], ["f_bush6", 100]],
    structs: [["hut_green", 150], ["tent_camo", 150], ["hut_radio", 150], ["hut_metal", 150], ["tent_med", 150], ["hut_brown", 150],
              ["bunker_a", 150], ["bunker_net", 150], ["guard_post", 100], ["brick_house", 110],
              ["sand_a", 110, { low: true }], ["sand_b", 110, { low: true }], ["sand_c", 110, { low: true }], ["sand_wire", 110, { low: true }],
              ["sand_pit", 110, { low: true }], ["sand_d", 110, { low: true }],
              ["wall_a", 100, { low: true }], ["wall_b", 100, { low: true }], ["wall_c", 100, { low: true }], ["wall_d", 100, { low: true }], ["wall_e", 100, { low: true }],
              ["f_tower2", 110], ["f_bunker", 150], ["f_tent", 150], ["f_fence", 120, { low: true }], ["f_sandbag", 110, { low: true }], ["f_hut", 130]],
  },
  desert: {
    name: "DESERT", med: "d_med", outside: "#b8985c",
    gen: {   // suelo generado: color base, manchas suaves, lineas (dunas), granos y piedras
      base: "#d7b57a",
      blotches: [["#e8cd94", 60, 60, 160, 0.45], ["#c49a5c", 50, 50, 130, 0.35], ["#b98c52", 14, 40, 90, 0.25]],
      lines: [["#b88c50", 150, 90, 0.3], ["#f0dba8", 130, 80, 0.4]],
      specks: [["#8c6d42", 900, 1, 3], ["#f3e2b4", 600, 1, 2], ["#9a8466", 70, 3, 6]],
    },
    trees: [["d_acacia", 125], ["d_dead1", 110]],
    camps: [["d_palmtower", 130], ["d_deadsand", 130], ["d_deadwire", 120], ["d_palmtent", 150]],
    bushes: [["d_bush1", 90], ["d_bush2", 90, { hide: false }], ["d_cactus", 85, { hide: false }], ["d_bush4", 100], ["d_bush5", 105], ["d_bush6", 100]],
    structs: [["d_tower", 130], ["d_adobe", 150], ["d_tent", 150], ["d_pillar", 85], ["d_sandbag", 110, { low: true }], ["d_bunker", 150]],
  },
  snow: {
    name: "SNOW", med: "s_med", outside: "#c9d6df",
    gen: {
      base: "#e9eff3",
      blotches: [["#ffffff", 70, 60, 150, 0.7], ["#c9d9e6", 60, 50, 130, 0.5], ["#b8dff0", 14, 40, 90, 0.4], ["#8b7a66", 12, 18, 45, 0.3]],
      lines: [["#b4c7d6", 90, 70, 0.35], ["#ffffff", 90, 60, 0.5]],
      specks: [["#ffffff", 800, 1, 3], ["#aebfcc", 500, 1, 2]],
    },
    trees: [["s_spruce", 85], ["s_spruce", 105]],
    camps: [["s_sprucenet", 110], ["s_baresniper", 135], ["s_whitesand", 120], ["s_icewire", 130]],
    bushes: [["s_bush1", 110], ["s_bush2", 110, { hide: false }], ["s_bush3", 110, { hide: false }], ["s_bush4", 110], ["s_bush5", 105]],
    structs: [["s_tower", 100], ["s_bunker", 150], ["s_tent", 150], ["s_sandbag", 110, { low: true }], ["s_booth", 85], ["s_round", 130]],
  },
  war: {
    name: "WAR ZONE", med: "w_med", outside: "#2c251f",
    gen: {
      base: "#4b4136",
      blotches: [["#5c4d3c", 70, 60, 150, 0.5], ["#2f2a25", 60, 40, 120, 0.5], ["#6a5a44", 30, 40, 90, 0.35], ["#3d4b4d", 8, 40, 80, 0.45]],
      lines: [["#2a2520", 100, 70, 0.5], ["#7a6a55", 60, 60, 0.3]],
      specks: [["#1f1b17", 900, 1, 3], ["#7a6a55", 500, 1, 3], ["#8c8a85", 70, 3, 7]],
      craters: 9,
    },
    trees: [["w_nettree", 120], ["w_stump", 85]],
    camps: [["w_burnt", 125], ["w_stumpsand", 125], ["w_sniper", 140]],
    bushes: [["w_bush1", 100], ["w_bush2", 100], ["w_bush3", 110, { hide: false }], ["w_bush4", 110], ["w_bush5", 110, { hide: false }]],
    structs: [["w_tower", 105], ["w_bunker", 150], ["w_ruin", 130, { low: true }], ["w_sandcrate", 140, { low: true }], ["w_barrier", 110, { low: true }], ["w_hedgehog", 120, { low: true }]],
  },
};
let biome = BIOMES.forest, biomeId = "forest", biomeBanner = 0;
const imgCache = {};
function getImg(name) {
  if (!imgCache[name]) { const i = new Image(); i.src = "assets/" + name + (name === "grass" ? ".jpg" : ".png"); imgCache[name] = i; }
  return imgCache[name];
}
const grassImg = new Image(); grassImg.src = "assets/grass.jpg";
let groundCv = grassImg;   // suelo del bioma actual (imagen del bosque o canvas generado)
let medkitImg = getImg("medkit");
for (const b of Object.values(BIOMES)) for (const v of Object.values(b)) if (Array.isArray(v)) v.forEach(d => getImg(d[0]));
for (const b of Object.values(BIOMES)) getImg(b.med);

// Suelo generado para los biomas que no tienen textura propia
function makeGroundCanvas(g) {
  const c = document.createElement("canvas"); c.width = WW; c.height = WH;
  const x = c.getContext("2d");
  const rnd = (a, b) => a + Math.random() * (b - a);
  x.fillStyle = g.base; x.fillRect(0, 0, WW, WH);
  x.filter = "blur(16px)";
  for (const [col, n, r0, r1, a] of g.blotches) {
    x.fillStyle = col; x.globalAlpha = a;
    for (let i = 0; i < n; i++) { x.beginPath(); x.ellipse(rnd(0, WW), rnd(0, WH), rnd(r0, r1), rnd(r0, r1) * rnd(0.5, 1), rnd(0, 3), 0, 7); x.fill(); }
  }
  x.filter = "none";
  for (const [col, n, len, a] of g.lines || []) {
    x.strokeStyle = col; x.globalAlpha = a; x.lineWidth = 1.5;
    for (let i = 0; i < n; i++) {
      const px = rnd(0, WW), py = rnd(0, WH), ang = rnd(-0.4, 0.4), l = rnd(len * 0.4, len);
      x.beginPath(); x.moveTo(px, py);
      x.quadraticCurveTo(px + Math.cos(ang) * l / 2, py + Math.sin(ang) * l / 2 + rnd(-8, 8), px + Math.cos(ang) * l, py + Math.sin(ang) * l);
      x.stroke();
    }
  }
  for (let i = 0; i < (g.craters || 0); i++) {   // crateres de obus
    const px = rnd(80, WW - 80), py = rnd(80, WH - 80), r = rnd(22, 46);
    x.globalAlpha = 0.55; x.fillStyle = "#6a5a44"; x.beginPath(); x.ellipse(px, py, r * 1.15, r * 0.8, 0, 0, 7); x.fill();
    x.globalAlpha = 0.85; x.fillStyle = "#231e19"; x.beginPath(); x.ellipse(px, py + 2, r * 0.85, r * 0.55, 0, 0, 7); x.fill();
    x.globalAlpha = 0.5; x.fillStyle = "#0e0c0a"; x.beginPath(); x.ellipse(px, py + 4, r * 0.5, r * 0.3, 0, 0, 7); x.fill();
  }
  for (const [col, n, s0, s1] of g.specks) {
    x.fillStyle = col; x.globalAlpha = 0.8;
    for (let i = 0; i < n; i++) { const s = rnd(s0, s1); x.fillRect(rnd(0, WW), rnd(0, WH), s, s * rnd(0.6, 1)); }
  }
  x.globalAlpha = 1;
  return c;
}
// Sortea el bioma de la partida (distinto al anterior si se puede)
let lastBiome = null;
let brMap = "random";   // mapa de Battle Royale elegido por el anfitrion
function pickBiome() {
  const ids = isBR() && BIOMES[brMap] ? [brMap] : MISSIONS[mission] ? [MISSIONS[mission].map] : mission === "creative" ? [creativeMap] : Object.keys(BIOMES).filter(k => k !== lastBiome);
  biomeId = ids[Math.floor(Math.random() * ids.length)];
  if (!MISSIONS[mission]) lastBiome = biomeId;
  biome = BIOMES[biomeId];
  groundCv = biome.gen ? makeGroundCanvas(biome.gen) : grassImg;
  medkitImg = getImg(biome.med);
  biomeBanner = 3;
}
let world = { items: [], solids: [], bushes: [] };
function buildWorld() {
  world = { items: [], solids: [], bushes: [] };
  const boxes = [];
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  function place(def, kind) {
    const [name, w, opt = {}] = def;
    const im = getImg(name);
    const h = w * (im.naturalWidth ? im.naturalHeight / im.naturalWidth : 1);
    for (let t = 0; t < 80; t++) {
      const x = 70 + Math.random() * (WW - 140), y = 90 + Math.random() * (WH - 110);
      const box = { x0: x - w * 0.4, x1: x + w * 0.4, y0: y - h * 0.45, y1: y };
      // zona despejada donde aparece el jugador
      const cx = Math.max(box.x0, Math.min(WW / 2, box.x1)), cy = Math.max(box.y0, Math.min(WH / 2, box.y1));
      if (Math.hypot(cx - WW / 2, cy - WH / 2) < 110) continue;
      if (boxes.some(b => box.x0 < b.x1 + 14 && box.x1 > b.x0 - 14 && box.y0 < b.y1 + 14 && box.y1 > b.y0 - 14)) continue;
      boxes.push(box);
      const it = { im, name, x, y, w, h, kind };
      world.items.push(it);
      if (kind === "tree") {   // solo el tronco es solido: las hojas no cuentan
        const r = w * (opt.camp ? 0.12 : 0.075);
        // r = tronco (lo que para las balas); mr = radio mayor que bloquea el paso de personajes
        world.solids.push({ circle: true, cx: x, cy: y - r * 1.1, r, mr: w * (opt.camp ? 0.19 : 0.15) });
      } else if (kind === "struct") {
        const a = opt.low ? 0.04 : 0.08, b = opt.low ? 0.35 : 0.42, top = y - h;
        world.solids.push({ x0: x - w / 2 + w * a, x1: x + w / 2 - w * a, y0: top + h * b, y1: y - h * 0.03, vy0: top });   // vy0: la vista tambien la tapa el tejado
      } else if (kind === "bush" && opt.hide !== false) {
        const b = { it, ex: x, ey: y - h * 0.35, rx: w * 0.36, ry: h * 0.3 };
        world.bushes.push(b); it.bush = b;
      }
      return;
    }
  }
  // El mapa es mas grande, pero con pocas estructuras
  const nStructs = 2 + Math.floor(Math.random() * 2);   // 2 o 3
  for (let i = 0; i < nStructs; i++) place(pick(biome.structs), "struct");
  for (let i = 0; i < 3; i++) place(pick(biome.camps), "tree");
  for (let i = 0; i < (biome.nTrees || 12); i++) place(pick(biome.trees), "tree");
  for (let i = 0; i < 12; i++) place(pick(biome.bushes), "bush");
}
// Saca a "o" (x, y) de los solidos con radio r. Devuelve la normal del choque o null.
function resolveSolids(o, r) {
  let hit = null;
  for (const s of world.solids) {
    let nx, ny, pen;
    if (s.circle) {
      const dx = o.x - s.cx, dy = o.y - s.cy, d = Math.hypot(dx, dy), min = (s.mr || s.r) + r;
      if (d >= min) continue;
      nx = d ? dx / d : 1; ny = d ? dy / d : 0; pen = min - d;
    } else {
      const cx = Math.max(s.x0, Math.min(o.x, s.x1)), cy = Math.max(s.y0, Math.min(o.y, s.y1));
      const dx = o.x - cx, dy = o.y - cy, d = Math.hypot(dx, dy);
      if (d >= r) continue;
      if (d > 0) { nx = dx / d; ny = dy / d; pen = r - d; }
      else {   // el centro esta dentro del rectangulo: salir por el lado mas cercano
        const l = o.x - s.x0, rt = s.x1 - o.x, t = o.y - s.y0, b = s.y1 - o.y, m = Math.min(l, rt, t, b);
        nx = m === l ? -1 : m === rt ? 1 : 0; ny = m === t ? -1 : m === b ? 1 : 0; pen = m + r;
      }
    }
    o.x += nx * pen; o.y += ny * pen; hit = { nx, ny };
  }
  return hit;
}
function pointSolid(x, y) {
  for (const s of world.solids) {
    if (s.low) continue;
    if (s.circle ? Math.hypot(x - s.cx, y - s.cy) < s.r : (x > s.x0 && x < s.x1 && y > s.y0 && y < s.y1)) return true;
  }
  return false;
}
// ¿hay un tronco o una estructura entre dos puntos? (las balas y la vista no pasan)
function segBlocked(x0, y0, x1, y1) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 4));
  for (let i = 0; i <= n; i++) if (pointSolid(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n)) return true;
  return false;
}

// ---- Campo de vision ----
// Jugadores: cono hacia donde apuntan + circulo pequeño a su alrededor. Enemigos: cono hacia donde miran.
// Troncos, arboles y casas tapan la vista (nadie ve ni dispara a traves de ellos).
const V_HALF = Math.PI, DRONE_SIGHT = 170;
// de noche ves un circulo de 320 px; de dia mucho mas y las sombras son grises
const NIGHT_VIEW = 320, DAY_VIEW = 760, DAY_CHANCE = 0.4;
let daytime = false;
const viewRange = () => daytime ? DAY_VIEW : NIGHT_VIEW;   // tu vision: circulo de 320 px (V_HALF = PI = 360°)
const E_RANGE = 420, E_HALF = 0.78, E_NEAR = 60;
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
// distancia hasta el primer obstaculo que tapa la vista en esa direccion (max si no hay)
// obstaculos que pueden tapar la vista dentro de 'range' desde (ox, oy) (asi cada rayo no recorre todo el mapa)
function solidsNear(ox, oy, range) {
  const out = [];
  for (const s of world.solids) {
    if (s.low) continue;
    if (s.circle) { const R = (s.mr || s.r) + range; if (Math.abs(s.cx - ox) < R && Math.abs(s.cy - oy) < R) out.push(s); }
    else if (s.x1 > ox - range && s.x0 < ox + range && s.y1 > oy - range && Math.min(s.y0, s.vy0 === undefined ? s.y0 : s.vy0) < oy + range) out.push(s);
  }
  return out;
}
function rayDist(ox, oy, ang, max, list) {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  let best = max;
  for (const s of (list || world.solids)) {
    if (s.circle) {
      const R = s.mr || s.r, fx = ox - s.cx, fy = oy - s.cy;
      const b = fx * dx + fy * dy, c = fx * fx + fy * fy - R * R;
      if (c <= 0) continue;
      const disc = b * b - c;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t > 0 && t < best) best = t;
    } else {
      const top = s.vy0 !== undefined && !(ox > s.x0 && ox < s.x1 && oy > s.vy0 && oy < s.y1) ? s.vy0 : s.y0;
      let tmin = -Infinity, tmax = Infinity;
      if (Math.abs(dx) < 1e-9) { if (ox <= s.x0 || ox >= s.x1) continue; }
      else { const t1 = (s.x0 - ox) / dx, t2 = (s.x1 - ox) / dx; tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2)); }
      if (Math.abs(dy) < 1e-9) { if (oy <= top || oy >= s.y1) continue; }
      else { const t1 = (top - oy) / dy, t2 = (s.y1 - oy) / dy; tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2)); }
      if (tmax >= tmin && tmin > 0 && tmin < best) best = tmin;
    }
  }
  return best;
}
// ¿el enemigo e ve al objetivo T?
function enemyCanSee(e, T) {
  const dx = T.x - e.x, dy = T.y - e.y, d = Math.hypot(dx, dy);
  if (T.hidden && d >= 40) return false;          // escondido en un arbusto
  if (d > E_RANGE) return false;
  const a = Math.atan2(dy, dx);
  if (d > E_NEAR && Math.abs(angDiff(a, e.angle)) > E_HALF) return false;
  return rayDist(e.x, e.y - 9, a, d) >= d - 2;
}
// ¿el combatiente v ve el punto (x, y)?
function viewerSees(v, x, y) {
  const V_RANGE = viewRange(), V_NEAR = V_RANGE;
  if (v.drone && Math.hypot(x - v.drone.x, y - v.drone.y) < DRONE_SIGHT) return true;
  const dx = x - v.x, dy = y - 9 - (v.y - 9), d = Math.hypot(dx, dy);
  if (d > V_RANGE) return false;
  const a = Math.atan2(dy, dx);
  if (d > V_NEAR && Math.abs(angDiff(a, v.angle)) > V_HALF + 0.05) return false;
  return rayDist(v.x, isCS() ? CS.eyeY(v.x, v.y) : v.y - 9, a, d) >= d - 2;
}
const anyViewerSees = (x, y) => visionViewers().some(v => viewerSees(v, x, y));
function computeVis() { for (const e of enemies) e.vis = anyViewerSees(e.x, e.y); }
// arbusto en el que esta o (o null)
const bushAt = o => world.bushes.find(b => ((o.x - b.ex) / b.rx) ** 2 + ((o.y - b.ey) / b.ry) ** 2 < 1) || null;
// poligono de lo que ve (ox, oy) mirando hacia "ang", cortado por los obstaculos
function visPoly(ox, oy, ang, half, range, near) {
  const obs = solidsNear(ox, oy, range + 8);
  const pts = [], push = (a, lim) => { let d = rayDist(ox, oy, a, lim, obs); if (d < lim && isCS()) d += 10; pts.push([ox + Math.cos(a) * d, oy + Math.sin(a) * d]); };
  if (half >= Math.PI) {   // circulo completo: rayos en angulos fijos (no dependen de hacia donde apuntas, asi no tiembla)
    const N = range > 400 ? 420 : 240;
    for (let i = 0; i < N; i++) push(Math.PI * 2 * i / N, range);
    return pts;
  }
  const n = Math.max(6, Math.ceil(half * 2 / 0.015));
  for (let i = 0; i <= n; i++) push(ang - half + (2 * half) * i / n, range);
  push(ang + half, near);
  const rest = Math.PI * 2 - 2 * half, m = Math.max(4, Math.ceil(rest / 0.06));
  for (let i = 1; i < m; i++) push(ang + half + rest * i / m, near);
  push(ang - half, near);
  return pts;
}

// Un combatiente (J1 o J2): posicion, vida y todo su estado de ataque / habilidad
function makeFighter(x, y, char) {
  const st = CHAR_STATS[char];
  return {
    x, y, r: 14, hp: st.hp, maxHp: st.hp, angle: 0, speed: st.speed, hurt: 0, walk: 0, moving: false, char, cd: 0, drone: null,
    ammo: startsMelee(char) ? 0 : magSizeOf(char), hasGun: !startsMelee(char), get mags() { return this.inv.filter(x => x === "ammo" + this.weaponIdx).length; }, drones: DRONES_TOTAL, reloadT: 0, heat: 0, shotTimer: 0, swingT: 0, weaponIdx: weaponFor(char), fists: startsMelee(char),
    gotKits: char === "medic", inv: invStart(char), healT: 0,
  };
}
function resetGun(f) {
  const m = startsMelee(f.char);
  f.weaponIdx = weaponFor(f.char); f.hasGun = !m; f.fists = m;
  f.ammo = m ? 0 : magSize(f);
  f.inv = f.inv.map(x => isAmmo(x) ? null : x);
  if (!m) for (let i = 0; i < spareMags(f.char); i++) addAmmo(f, f.weaponIdx);
}
function reset() {
  WW = 1536; WH = 960; if (typeof CS !== "undefined") CS.stop();
  pickBiome();
  daytime = MISSIONS[mission] ? MISSIONS[mission].day : mission === "creative" ? creativeDay : Math.random() < DAY_CHANCE;
  player = makeFighter(WW / 2, WH / 2, selected);
  p2 = twoPlayer ? makeFighter(WW / 2 + 45, WH / 2, selected2) : null;
  player.id = 0; if (p2) p2.id = 1;
  fighters = [player, p2].filter(Boolean);
  vsTime = VS_TIME; evq = [];
  bullets = []; enemyBullets = []; enemies = []; particles = []; pickups = []; floaters = []; edrones = [];
  buildWorld();
  wave = 1; playTime = 0; kills = 0; score = 0; missionWon = false;
  spawnTimer = 1.5;
  station = []; dummies = [];
  if (mission === "creative") setupCreative();
  updateCamera();
}

// ---------- Modo creativo: campo de pruebas ----------
let creativeMap = "forest", creativeDay = true, station = [], dummies = [];
const CREATIVE_HURT = 25;   // vida que quita la tecla H (para probar comida y botiquines)
function setupCreative() {
  const cx = WW / 2, cy = WH / 2, clear = (x, y) => Math.abs(x - cx) < 340 && Math.abs(y - cy) < 250;
  // despejar el campo de pruebas
  world.items = world.items.filter(it => !clear(it.x, it.y));
  world.bushes = world.bushes.filter(b => !clear(b.it.x, b.it.y));
  world.solids = world.solids.filter(o => o.circle ? !clear(o.cx, o.cy) : !clear((o.x0 + o.x1) / 2, o.y1));
  // un enemigo de cada tipo, delante y quietos
  dummies = ["grunt", "runner", "tank", "rifle", "shotgun", "mp5", "pilot"].map((type, i) => ({ type, x: cx + 230, y: cy - 200 + i * 66, ref: null, wait: 0 }));
  // todas las armas, su municion, comida y botiquin en el suelo
  const at = (dx, dy, o) => ({ spec: Object.assign({ x: cx + dx, y: cy + dy, t: 1e9 }, o), ref: null, wait: 0 });
  station = [];
  [0, 1, 2, 3].forEach((w, i) => {
    station.push(at(-220, -130 + i * 62, { kind: "gun", w, ammo: MAG_BY_WEAPON[w] }));
    station.push(at(-150, -130 + i * 62, { kind: "ammo", w }));
  });
  ["snickers", "apple", "med", "drone"].forEach((kind, i) => station.push(at(-70 + i * 70, 140, { kind })));
  for (const f of fighters) f.hp = Math.round(f.maxHp / 2);   // a media vida para poder probar la comida
  updateCreative(0);
}
function updateCreative(dt) {
  for (const d of dummies) {   // los enemigos muertos vuelven a su sitio a los 2 s
    if (d.ref && d.ref.hp > 0) continue;
    if (d.ref) { d.ref = null; d.wait = 2; }
    if ((d.wait -= dt) > 0) continue;
    wave = 1;
    spawnEnemy();
    const e = enemies[enemies.length - 1], tank = d.type === "tank";
    Object.assign(e, { type: d.type, x: d.x, y: d.y, hp: tank ? 9 : 2, maxHp: tank ? 9 : 2, r: tank ? 19 : 13, dummy: true, moving: false, keep: 0 });
    d.ref = e;
  }
  for (const it of station) {   // lo que se recoge reaparece
    if (it.ref && it.ref.t > 0 && pickups.includes(it.ref)) { if (it.ref.kind === "gun") it.ref.ammo = MAG_BY_WEAPON[it.ref.w]; continue; }
    if (it.ref) { it.ref = null; it.wait = 1.5; }
    if ((it.wait -= dt) > 0) continue;
    it.ref = Object.assign({}, it.spec); pickups.push(it.ref);
  }
  for (const f of fighters) { if (f.hasGun) for (let n = f.mags; n < spareMags(f.char) && addAmmo(f, f.weaponIdx); n++); f.drones = DRONES_TOTAL; }   // municion y drones sin limite
}

function spawnEnemy() {
  // Aparecen justo fuera de lo que ve la camara
  // (online: fuera de la pantalla de un jugador vivo elegido al azar)
  const alive = fighters.filter(RES_ALIVE), f0 = alive.length ? alive[Math.floor(Math.random() * alive.length)] : player;
  const cm = { x: Math.max(0, Math.min(WW - W, f0.x - W / 2)), y: Math.max(0, Math.min(WH - H, f0.y - H / 2)) };
  const side = Math.floor(Math.random() * 4);
  let x, y;
  if (side === 0) { x = cm.x + Math.random() * W; y = cm.y - 30; }
  else if (side === 1) { x = cm.x + W + 30; y = cm.y + Math.random() * H; }
  else if (side === 2) { x = cm.x + Math.random() * W; y = cm.y + H + 30; }
  else { x = cm.x - 30; y = cm.y + Math.random() * H; }
  // Tipos: grunt (sin arma, cuerpo a cuerpo), runner (sin arma, rapido), tank (sin arma, grande),
  //        rifle (dispara de lejos), shotgun (escopeta, dispara de cerca)
  const roll = Math.random();
  let type = "grunt";
  if (wave >= 5 && roll < 0.10) type = "tank";
  else if (wave >= 3 && roll < 0.20) type = "runner";
  else if (wave >= 2 && roll < 0.38) type = "shotgun";
  else if (roll < (wave === 1 ? 0.35 : 0.58)) type = wave >= 2 && Math.random() < 0.35 ? "mp5" : "rifle";
  if (wave >= 2 && Math.random() < 0.12 && enemies.filter(e => e.type === "pilot").length < 2) type = "pilot";
  const base = 2 + Math.floor(wave / 3);
  const hp = type === "tank" ? 8 + wave : type === "runner" ? 1 + Math.floor(wave / 4) : type === "shotgun" ? base + 1 : base;
  enemies.push({
    id: enemyIdSeq++, x, y, type, hp, maxHp: hp, cd: 0, hit: 0,
    r: type === "tank" ? 19 : 13,
    speed: type === "tank" ? 55 : type === "runner" ? 150 + wave * 3 : type === "rifle" ? 60 : type === "shotgun" ? 75 : type === "mp5" ? 80 : type === "pilot" ? 60 : 70 + wave * 4,
    dmg: type === "tank" ? 18 : 10,
    keep: type === "rifle" ? 260 : type === "shotgun" ? 120 : type === "mp5" ? 200 : type === "pilot" ? 340 : 0,   // distancia a la que se detiene para disparar
    fireCd: 0.8 + Math.random() * 1.5, vis: false,
  });
  // no saben donde estas: empiezan deambulando y solo van a por ti si te ven en su campo de vision
  enemies[enemies.length - 1].angle = Math.random() * Math.PI * 2;
}

// Disparo de los enemigos
function enemyShoot(e, ang) {
  const shotgun = e.type === "shotgun", mp5 = e.type === "mp5";
  const n = shotgun ? 5 : 1;
  const tipX = e.x + Math.cos(ang) * 34, tipY = e.y - 9 + Math.sin(ang) * 34;
  for (let i = 0; i < n; i++) {
    const a = ang + (Math.random() - 0.5) * (shotgun ? 0.55 : 0.08);
    const sp = shotgun ? 300 : 330;
    enemyBullets.push({ x: tipX, y: tipY, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, dmg: shotgun || mp5 ? 5 : 8, life: shotgun ? 0.55 : 2 });
  }
  puff(tipX, tipY, "#ffd9a0", 3);
  if (shotgun) Sfx.shotgun(); else if (mp5) Sfx.silenced(); else Sfx.enemyGun();
  if (Math.hypot(player.x - e.x, player.y - e.y) < 450) Sfx.whiz();
}

// Frases de los soldados rusos (se muestran sobre su cabeza)
const HURT_LINES = ["больно!", "больно, больно!", "ай!", "ой!", "не надо!", "хватит!"];
const DEATH_LINES = ["не надо!", "а-а-а!", "стой!"];
const pickLine = a => a[Math.floor(Math.random() * a.length)];
function float(x, y, text, color) {
  if (netHost) evq.push(["f", Math.round(x), Math.round(y), text, color]);
  floaters.push({ x, y, text, color, t: 1.2 });
}

function puff(x, y, color, n) {
  if (netHost && evq.length < 60) evq.push(["p", Math.round(x), Math.round(y), color, n]);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 40 + Math.random() * 140;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: 0.5 + Math.random() * 0.4, color });
  }
}

function shoot(o) {
  const w = WEAPONS[o.weaponIdx];
  const tipX = o.x + Math.cos(o.angle) * (MUZZLE[o.weaponIdx] + 12);
  const tipY = o.y - 9 + Math.sin(o.angle) * (MUZZLE[o.weaponIdx] + 12);
  for (let i = 0; i < w.pellets; i++) {
    const a = o.angle + (Math.random() - 0.5) * w.spread * 2 * (1 + o.heat * 3);
    bullets.push({
      x: tipX, y: tipY, vx: Math.cos(a) * w.speed, vy: Math.sin(a) * w.speed,
      dmg: w.dmg, pierce: w.pierce, hit: new Set(), life: w.life || 1.2, color: w.color, owner: o,
    });
    if (isCS() && segBlocked(o.x, CS.eyeY(o.x, o.y), tipX, tipY)) bullets[bullets.length - 1].life = 0;
  }
  puff(tipX, tipY, "#fff3b0", 2);
  if (w.silent) Sfx.silenced(); else if (w.pellets > 1) Sfx.shotgun(); else Sfx.rifle();
  shake = Math.max(shake, w.silent ? 0.6 : 1.2);
}

// Golpe de pala: daña y empuja a los enemigos en un arco y desvía las balas enemigas
function swingShovel(o) {
  o.swingT = SWING_TIME;
  const M = meleeNow(o), px = o.x, py = o.y - 9, RANGE = M.range;
  let hitAny = false;
  for (const e of enemies) {
    const d = Math.hypot(e.x - px, e.y - py);
    if (d > RANGE + e.r) continue;
    let da = Math.atan2(e.y - py, e.x - px) - o.angle;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    if (Math.abs(da) > M.arc) continue;
    e.hp -= M.dmg; e.hit = 0.12; hitAny = true;
    const k = e.type === "tank" ? M.kb * 0.35 : M.kb;
    e.x += Math.cos(o.angle) * k; e.y += Math.sin(o.angle) * k;
    puff(e.x, e.y, "#cfcfcf", 6);
  }
  if (isPvp()) for (const f of fighters) {   // en versus / battle royale la pala / cuchillo tambien golpea a otros jugadores
    if (f === o || f.dead || isAlly(f, o)) continue;
    if (Math.hypot(f.x - px, f.y - 9 - py) > RANGE + f.r) continue;
    let da = Math.atan2(f.y - 9 - py, f.x - px) - o.angle;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    if (Math.abs(da) > M.arc) continue;
    hurtFighter(f, M.dmg * VS_MULT, o); hitAny = true;
    f.x += Math.cos(o.angle) * M.kb; f.y += Math.sin(o.angle) * M.kb; resolveSolids(f, 9);
    puff(f.x, f.y, "#cfcfcf", 6);
  }
  const reach = d => { if (!droneHit(d, px, py, RANGE)) return false; let a = Math.atan2(d.y - 14 - py, d.x - px) - o.angle; return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) <= M.arc; };
  for (const d of edrones) if (reach(d)) damageEnemyDrone(d, M.dmg);
  if (isPvp()) for (const f of fighters) if (f !== o && f.drone && !isAlly(f, o) && reach(f.drone)) damageDrone(f, M.dmg);
  Sfx.swing(); if (hitAny) Sfx.hit();
  if (M.block && isPvp()) for (const b of bullets) {   // la pala tambien desvia balas de otros jugadores
    if (b.owner === o || isAlly(b.owner, o) || Math.hypot(b.x - px, b.y - py) > RANGE) continue;
    let da = Math.atan2(b.y - py, b.x - px) - o.angle; da = Math.atan2(Math.sin(da), Math.cos(da));
    if (Math.abs(da) <= 1.05) { b.life = 0; puff(b.x, b.y, "#ffe27a", 5); Sfx.clang(); }
  }
  for (const b of (M.block ? enemyBullets : [])) {
    const d = Math.hypot(b.x - px, b.y - py);
    if (d > RANGE) continue;
    let da = Math.atan2(b.y - py, b.x - px) - o.angle;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    if (Math.abs(da) > 1.05) continue;
    b.life = 0; puff(b.x, b.y, "#ffe27a", 5); Sfx.clang();
  }
  shake = Math.max(shake, hitAny ? 5 : 1);
}

// daño de un jugador a otro (versus); si muere se le acredita la baja a "by"
function hurtFighter(f, dmg, by) {
  if (f.dead) return;
  f.hp -= dmg; f.hurt = 0.25; f.lastHitBy = by; Sfx.hurt();
  if (f === player) shake = Math.max(shake, 6);
}
function moveFighter(o, dx, dy, dt, clampView, noDrone) {
  o.hurt = Math.max(0, o.hurt - dt);
  if (o.cd > 0) o.cd = Math.max(0, o.cd - dt);
  if (o.drone) { if (!noDrone) opDrone(o, dx, dy, dt); dx = 0; dy = 0; }   // el operador pilota el dron: las teclas lo manejan y el se queda quieto
  if (typeof CS !== "undefined" && CS.frozen()) { dx = 0; dy = 0; }
  const len = Math.hypot(dx, dy) || 1;
  const sp = o.speed * (o.healT > 0 ? 0.5 : 1);   // curandote vas a media velocidad
  o.x = Math.max(o.r, Math.min(WW - o.r, o.x + (dx / len) * sp * dt));
  o.y = Math.max(o.r, Math.min(WH - o.r, o.y + (dy / len) * sp * dt));
  if (clampView) {   // el J2 no puede salirse de la pantalla
    o.x = Math.max(cam.x + o.r, Math.min(cam.x + W - o.r, o.x));
    o.y = Math.max(cam.y + o.r + 20, Math.min(cam.y + H - o.r, o.y));
  }
  resolveSolids(o, 9);
  // Arbusto grande: si estas dentro, los enemigos no te ven
  o.bush = bushAt(o);
  o.hidden = !!o.bush;
  o.moving = dx !== 0 || dy !== 0;
  if (o.moving) {
    const before = Math.floor(o.walk / Math.PI);
    o.walk += dt * 12; o.moveAngle = Math.atan2(dy, dx);
    if (Math.floor(o.walk / Math.PI) !== before) Sfx.step();
  }
}
// Ataque: pala/cuchillo (melee) o arma de fuego con cargador
function fighterAttack(o, fire, reload, dt) {
  if (o.healT > 0 || (typeof CS !== "undefined" && CS.busy(o))) fire = false;   // comiendo, curandose, plantando... no se ataca
  o.shotTimer -= dt;
  o.swingT = Math.max(0, o.swingT - dt);
  if (o.drone) return;
  const M = meleeOf(o);
  if (M) {
    if (fire && o.shotTimer <= 0) { swingShovel(o); o.shotTimer = M.cd; }
    return;
  }
  if (o.reloadT > 0) {
    o.reloadT -= dt;
    if (o.reloadT <= 0) { o.reloadT = 0; o.ammo = magSize(o); useMag(o); }
  } else if (o.ammo <= 0 && o.mags <= 0) {   // sin municion: quien tiene cuerpo a cuerpo lo saca, los demas no pueden disparar
    if (o.char === "mp5" || MELEE[o.char]) { o.fists = true; float(o.x, o.y - 45, "Out of ammo - " + meleeName(o.char).toLowerCase() + "!", "#ffd27a"); }
    else if (fire && o.shotTimer <= 0 && o.weaponIdx === 3) { swingShovel(o); o.shotTimer = BUTT.cd; }
    else if (fire && o.shotTimer <= 0) { o.shotTimer = 1; float(o.x, o.y - 45, "No ammo", "#ffd27a"); }
  }
  else if (((reload && o.ammo < magSize(o)) || o.ammo <= 0) && o.mags > 0) { o.reloadT = RELOAD_TIME; Sfx.reload(); }
  else if (fire && o.shotTimer <= 0 && o.ammo > 0) {
    shoot(o); o.ammo--; o.shotTimer = WEAPONS[o.weaponIdx].delay;
    o.heat = Math.min(1, o.heat + 0.1);
    if (o.ammo === 0 && o.mags > 0) { o.reloadT = RELOAD_TIME; Sfx.reload(); }
  }
  if (!(fire && o.reloadT === 0)) o.heat = Math.max(0, o.heat - dt * 0.9);
}
// El J2 no tiene raton: apunta solo al enemigo mas cercano que vea (si no, hacia donde camina)
function autoAim(o) {
  let best = null, bd = 480;
  for (const e of enemies) {
    const d = Math.hypot(e.x - o.x, e.y - o.y);
    if (d < bd && viewerSees(o, e.x, e.y)) { bd = d; best = e; }
  }
  if (best) o.angle = Math.atan2(best.y - (o.y - 9), best.x - o.x);
  else if (o.moveAngle !== undefined) o.angle = o.moveAngle;
}

function update(dt) {
  if (!player.dead) {
    let dx = 0, dy = 0;
    if (keys[b1.left] || (!p2 && keys["arrowleft"])) dx--;
    if (keys[b1.right] || (!p2 && keys["arrowright"])) dx++;
    if (keys[b1.up] || (!p2 && keys["arrowup"])) dy--;
    if (keys[b1.down] || (!p2 && keys["arrowdown"])) dy++;
    moveFighter(player, dx, dy, dt, false);
    updateCamera();
    // el raton esta en coordenadas de pantalla: se pasa a coordenadas del mapa para apuntar
    player.angle = Math.atan2(mouse.y + cam.y - (player.y - 9), mouse.x + cam.x - player.x);
    fighterAttack(player, mouse.down, keys[b1.reload], dt);
  }
  updateCamera();
  if (p2 && !p2.dead) {
    let dx = 0, dy = 0;
    if (keys[b2.left]) dx--;
    if (keys[b2.right]) dx++;
    if (keys[b2.up]) dy--;
    if (keys[b2.down]) dy++;
    moveFighter(p2, dx, dy, dt, true);
    // apuntar a mano con I J K L (o teclado numerico); si no se toca ninguna, apunta solo
    const ax = ((keys[b2.aimRight] || keys["num6"]) ? 1 : 0) - ((keys[b2.aimLeft] || keys["num4"]) ? 1 : 0);
    const ay = ((keys[b2.aimDown] || keys["num2"] || keys["num5"]) ? 1 : 0) - ((keys[b2.aimUp] || keys["num8"]) ? 1 : 0);
    if (ax || ay) p2.angle = Math.atan2(ay, ax); else autoAim(p2);
    fighterAttack(p2, keys[b2.attack], keys[b2.reload], dt);
  }
  // jugadores remotos (online, solo el anfitrion): su posicion y apuntado vienen de su PC; el ataque se simula aqui
  for (const o of fighters) if (o.remote && !o.dead) {
    const inp = o.inp || {};
    o.hurt = Math.max(0, o.hurt - dt); if (o.cd > 0) o.cd = Math.max(0, o.cd - dt);
    if (o.drone) opDrone(o, inp.dx || 0, inp.dy || 0, dt);
    else if (inp.x !== undefined && !(isCS() && (CS.frozen() || inp.rn !== CS.round()))) { o.x = Math.max(o.r, Math.min(WW - o.r, inp.x)); o.y = Math.max(o.r, Math.min(WH - o.r, inp.y)); resolveSolids(o, 9); }
    o.moving = !!inp.mv && !o.drone; if (o.moving) o.walk += dt * 12;
    o.bush = bushAt(o); o.hidden = !!o.bush;
    if (inp.a !== undefined) o.angle = inp.a;
    fighterAttack(o, !!inp.f, !!inp.r, dt);
  }
  Sfx.tick(dt);
  biomeBanner = Math.max(0, biomeBanner - dt);
  // Enemy spawning
  // Sin oleadas: los rusos aparecen en momentos al azar. La dificultad ("wave", oculta)
  // sube con el tiempo de juego: mejores tipos de enemigo y mas a la vez.
  playTime += dt;
  wave = 1 + Math.floor(playTime / 30);

  const M = MISSIONS[mission];
  if (M && !missionWon && kills >= M.kills && playTime >= M.time) { missionWon = true; best = Math.max(best, score); state = "over"; return; }   // mision cumplida
  if (isVersus()) {   // versus: sin enemigos, con cuenta atras
    vsTime -= dt;
    if (vsTime <= 0) { vsTime = 0; state = "over"; return; }
  }
  if (isBR()) updateBR(dt);
  if (mission === "creative") { updateCreative(dt); spawnTimer = 1; }
  spawnTimer -= dt;
  if (spawnTimer <= 0 && !isPvp()) {
    const cap = Math.min(18, 5 + Math.floor(wave * 1.5));
    if (enemies.length < cap) {
      const n = Math.random() < 0.12 ? 2 + Math.floor(Math.random() * 2) : 1;   // a veces llegan en grupito
      for (let i = 0; i < n && enemies.length < cap; i++) spawnEnemy();
    }
    spawnTimer = (0.4 + Math.random() * 3.6) * Math.max(0.45, 1 - wave * 0.05);
  }
  if (isPvp() && spawnTimer < 99) spawnTimer = 99;

  // Balas
  for (const b of bullets) {
    const ox = b.x, oy = b.y;
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    if (segBlocked(ox, oy, b.x, b.y)) { b.life = 0; puff(b.x, b.y, "#a89870", 3); continue; }   // tronco / estructura
    if (isPvp()) {   // versus / battle royale: las balas dañan a los demas jugadores (no a tu equipo)
      for (const f of fighters) if (b.life > 0 && !f.dead && f !== b.owner && !isAlly(f, b.owner) && Math.hypot(f.x - b.x, f.y - 4 - b.y) < f.r + 3) {
        hurtFighter(f, b.dmg * VS_MULT, b.owner); puff(b.x, b.y, "#ff8a8a", 4); b.life = 0;
      }
      continue;
    }
    for (const e of enemies) {
      if (b.life <= 0) break;
      if (b.hit.has(e)) continue;
      if (Math.hypot(e.x - b.x, e.y - b.y) < e.r + 3) {
        b.hit.add(e);
        e.hp -= b.dmg; e.hit = 0.1;
        puff(b.x, b.y, "#ddd", 3);
        if (b.pierce > 0) b.pierce--; else b.life = 0;
      }
    }
  }
  updateDrones(dt);
  bullets = bullets.filter(b => b.life > 0 && b.x > -20 && b.x < WW + 20 && b.y > -20 && b.y < WH + 20);

  // Enemigos
  targets = fighters.filter(RES_ALIVE);
  if (!targets.length) targets = [player];
  computeVis();   // ¿lo ve algun jugador? (si no, no se dibuja)
  for (const e of enemies) {
    // si lo han herido (y sigue vivo) se queja; con pausa para que no hable en cada bala
    if (e.lastHp === undefined) { e.lastHp = e.hp; e.sayT = 0; }
    e.sayT -= dt;
    if (e.hp < e.lastHp && e.hp > 0 && e.sayT <= 0) { float(e.x, e.y - 38, pickLine(HURT_LINES), "#ffd9a0"); e.sayT = 1.1; }
    e.lastHp = e.hp;
    const T = pickTarget(e); e.tgt = T;
    if (e.dummy) { e.hit = Math.max(0, e.hit - dt); continue; }   // creativo: quieto y sin atacar
    const dReal = Math.hypot(T.x - e.x, T.y - e.y);
    // Si estas escondido en un arbusto solo te ven de muy cerca; si no, van a donde te vieron por ultima vez
    const sees = enemyCanSee(e, T);   // campo de vision: cono hacia donde mira, tapado por obstaculos
    if (sees) { e.tx = T.x; e.ty = T.y; e.lost = false; }
    else if (e.tx === undefined) {   // recien aparecido y no te ve: deambula
      e.tx = Math.max(30, Math.min(WW - 30, e.x + (Math.random() - 0.5) * 500));
      e.ty = Math.max(30, Math.min(WH - 30, e.y + (Math.random() - 0.5) * 500));
    }
    let dist = Math.hypot(e.tx - e.x, e.ty - e.y);
    if (!sees && dist <= 18) {   // llego a donde te vio y no te encuentra: busca por otro lado
      e.lost = true;
      e.tx = Math.max(30, Math.min(WW - 30, e.x + (Math.random() - 0.5) * 500));
      e.ty = Math.max(30, Math.min(WH - 30, e.y + (Math.random() - 0.5) * 500));
      dist = Math.hypot(e.tx - e.x, e.ty - e.y);
    }
    const ang = Math.atan2(e.ty - e.y, e.tx - e.x);
    e.angle = ang;
    e.moving = dist > 18 && !(e.keep && sees && dist <= e.keep);
    if (e.moving) {
      const step = e.speed * dt;
      e.x += Math.cos(ang) * step; e.y += Math.sin(ang) * step;
      const hit = resolveSolids(e, 10);
      if (hit) {   // rodear el obstaculo deslizandose por su lado
        let tx = -hit.ny, ty = hit.nx;
        if (tx * Math.cos(ang) + ty * Math.sin(ang) < 0) { tx = -tx; ty = -ty; }
        e.x += tx * step * 0.9; e.y += ty * step * 0.9; resolveSolids(e, 10);
      }
      e.walk = (e.walk || 0) + dt * e.speed * 0.09;
    }
    e.cd -= dt; e.hit = Math.max(0, e.hit - dt);
    if (e.type === "pilot" && !e.dummy) {   // no dispara: lanza un dron kamikaze cuando te ve
      e.fireCd -= dt;
      const busy = edrones.some(d => d.owner === e.id);
      if (busy) e.fireCd = EDRONE_CD;
      else if (e.fireCd <= 0 && sees && dReal < 460) {
        edrones.push({ id: enemyIdSeq++, owner: e.id, x: e.x, y: e.y, vx: 0, vy: 0, t: EDRONE_LIFE, age: 0, rot: 0, hp: DRONE_HP });
        float(e.x, e.y - 40, "Дрон!", "#ff9c9c"); Sfx.swing();
      }
    } else if (e.keep) {
      e.fireCd -= dt;
      const onScreen = Math.abs(e.x - T.x) < W / 2 && Math.abs(e.y - T.y) < H / 2;   // solo disparan dentro de la pantalla de su objetivo
      if (e.fireCd <= 0 && sees && onScreen && dReal < e.keep + 160 && !segBlocked(e.x, e.y - 9, T.x, T.y - 9)) {
        enemyShoot(e, Math.atan2(T.y - 9 - (e.y - 9), T.x - e.x));
        e.fireCd = (e.type === "shotgun" ? 2.3 : e.type === "mp5" ? 0.9 : 1.7) + Math.random() * 0.5;
      }
    }
    if (sees && dReal < T.r + e.r && e.cd <= 0) {
      T.hp -= e.dmg; T.hurt = 0.25; e.cd = 0.8; shake = 6; Sfx.hurt();
    }
  }
  // Balas enemigas
  for (const b of enemyBullets) {
    const ox = b.x, oy = b.y;
    b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
    if (segBlocked(ox, oy, b.x, b.y)) { b.life = 0; puff(b.x, b.y, "#a89870", 3); continue; }
    for (const T of targets) if (b.life > 0 && Math.hypot(T.x - b.x, T.y - 4 - b.y) < T.r + 3) {
      T.hp -= b.dmg; T.hurt = 0.2; if (T === player) shake = Math.max(shake, 4);
      puff(b.x, b.y, "#ff8a8a", 4); b.life = 0; Sfx.hurt();
    }
  }
  enemyBullets = enemyBullets.filter(b => b.life > 0 && b.x > -20 && b.x < WW + 20 && b.y > -20 && b.y < WH + 20);

  // Separación simple entre enemigos (en el siguiente bloque)
  for (let i = 0; i < enemies.length; i++) for (let j = i + 1; j < enemies.length; j++) {
    const a = enemies[i], b = enemies[j];
    const d = Math.hypot(a.x - b.x, a.y - b.y), min = a.r + b.r;
    if (d > 0 && d < min) {
      const push = (min - d) / 2, nx = (a.x - b.x) / d, ny = (a.y - b.y) / d;
      a.x += nx * push; a.y += ny * push; b.x -= nx * push; b.y -= ny * push;
    }
  }
  // Muertes
  for (const e of enemies) if (e.hp <= 0) {
    kills++; score += e.type === "tank" ? 50 : e.type === "shotgun" ? 25 : e.type === "rifle" || e.type === "mp5" ? 20 : e.type === "runner" ? 15 : e.type === "pilot" ? 30 : 10;
    puff(e.x, e.y, "#9aa38a", 14); Sfx.die();
    if (kills % 10 === 0) float(e.x, e.y - 20, "не надо!", "#7dff7d");
    else float(e.x, e.y - 30, pickLine(DEATH_LINES), "#ffd9a0");
    dropLoot(e);
  }
  enemies = enemies.filter(e => e.hp > 0);

  // Objetos del suelo: se quedan hasta que alguien los recoge con la tecla
  for (const p of pickups) if (p.noT > 0) p.noT -= dt;   // no caducan: t = 0 solo al recogerlos
  // Curacion en curso: el botiquin tarda MED_TIME segundos y cura poco a poco
  for (const f of fighters) if (f.healT > 0) {
    if (f.dead) { f.healT = 0; continue; }
    const d = Math.min(dt, f.healT); f.healT -= d;
    const it = f.healIt || "medkit";
    f.hp = Math.min(f.maxHp, f.hp + (FOOD[it] ? FOOD[it].heal : MED_HEAL) * d / useTime(it));
    if (f.healT <= 0) float(f.x, f.y - 45, FOOD[it] ? "Yum!" : "Healed!", "#7dff8a");
  }
  pickups = pickups.filter(p => p.t > 0);

  updateFx(dt);

  for (const f of fighters) if (f.hp <= 0 && !f.dead) {
    f.dead = true; f.rt = isVersus() ? VS_RESPAWN : isTeams() ? 0 : RESPAWN_TIME; f.drone = null; f.bush = null; f.hidden = false;
    if (f === player) mouse.down = false;
    float(f.x, f.y - 40, "Down!", "#ff8080");
    if (isPvp() && f.lastHitBy && f.lastHitBy !== f) f.lastHitBy.kills = (f.lastHitBy.kills || 0) + 1;
    f.deaths = (f.deaths || 0) + 1;
  }
  if (isCS()) CS.update(dt);
  else if (isBR()) checkBR();
  else if (isVersus()) {   // versus: todos reaparecen solos en un punto al azar a los pocos segundos
    for (const f of fighters) if (f.dead) { f.rt -= dt; if (f.rt <= 0) respawnRandom(f); }
  } else {
    if (fighters.every(f => f.dead)) { state = "over"; best = Math.max(best, score); }
    // Reaparicion: si uno cae y otro sigue vivo, vuelve a los 60 s junto a un companero
    for (const t of fighters) {
      if (!t.dead || state === "over") continue;
      const mate = fighters.find(f => f !== t && !f.dead);
      if (!mate) continue;
      t.rt -= dt;
      if (t.rt <= 0) respawn(t, mate);
    }
  }
}
// particulas, textos flotantes, sacudida y cartel del bioma (lo usan el anfitrion y los clientes)
function updateFx(dt) {
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92; p.t -= dt; }
  particles = particles.filter(p => p.t > 0);
  for (const f of floaters) { f.y -= 25 * dt; f.t -= dt; }
  floaters = floaters.filter(f => f.t > 0);
  shake = Math.max(0, shake - 20 * dt);
}
function respawnRandom(t) {
  let x, y;
  for (let i = 0; i < 40; i++) {
    x = 60 + Math.random() * (WW - 120); y = 60 + Math.random() * (WH - 120);
    const probe = { x, y }; resolveSolids(probe, 14);
    if (Math.hypot(probe.x - x, probe.y - y) < 1 && !fighters.some(f => f !== t && !f.dead && Math.hypot(f.x - x, f.y - y) < 260)) break;
  }
  respawn(t, { x: x - 30, y });
}
const RESPAWN_TIME = 60;
function respawn(t, mate) {
  t.dead = false; t.hp = t.maxHp; t.hurt = 0; t.drone = null;
  t.x = mate.x + 30; t.y = mate.y; resolveSolids(t, 9);
  t.swingT = 0; resetGun(t); t.reloadT = 0; t.heat = 0; t.shotTimer = 0.3; if (t === player) mouse.down = false;
  puff(t.x, t.y, "#9cff9c", 18); float(t.x, t.y - 40, "Respawned!", "#9cff9c");
}

// El enemigo va a por el jugador visible mas cercano (si ninguno es visible, al mas cercano)
function pickTarget(e) {
  let best = null, bd = 1e9, bv = false;
  for (const t of targets) {
    const d = Math.hypot(t.x - e.x, t.y - e.y), vis = enemyCanSee(e, t);
    if ((vis && !bv) || (vis === bv && d < bd)) { best = t; bd = d; bv = vis; }
  }
  return best || player;
}

// ---- Jugador 2: operador de dron ----
function droneBlast(x, y, owner) {
  if (isPvp()) for (const f of fighters) {   // en versus / battle royale el dron daña a los demas jugadores
    if (f === owner || f.dead || isAlly(f, owner)) continue;
    if (Math.hypot(f.x - x, f.y - y) < DRONE_R + f.r) hurtFighter(f, DRONE_DMG * 6, owner);
  }
  for (const e of edrones) if (Math.hypot(e.x - x, e.y - y) < DRONE_R) damageEnemyDrone(e, DRONE_DMG);
  for (const e of enemies) {
    const d = Math.hypot(e.x - x, e.y - y);
    if (d > DRONE_R + e.r) continue;
    e.hp -= DRONE_DMG; e.hit = 0.15;
    const k = e.type === "tank" ? 8 : 35, a = Math.atan2(e.y - y, e.x - x);
    e.x += Math.cos(a) * k; e.y += Math.sin(a) * k;
  }
  puff(x, y, "#ffb347", 30); puff(x, y, "#ff6a2a", 16); puff(x, y, "#555", 14);
  shake = Math.max(shake, 12); Sfx.boom();
}
// Usar un botiquin del inventario (idx = hueco concreto, o -1 = el primero que haya)
function useMedkit(f, idx = -1) {
  if (!f || state !== "play" || f.dead || f.hp >= f.maxHp) return;
  let i = idx >= 0 ? idx : f.inv.indexOf("medkit");
  if (i < 0) i = f.inv.findIndex(x => FOOD[x]);   // sin botiquines, la tecla se come lo que haya
  const it = f.inv[i];
  if (f.healT > 0 || (it !== "medkit" && !FOOD[it])) return;   // de uno en uno
  f.inv[i] = null; f.healIt = it; f.healT = useTime(it);   // mientras dura te mueves mas lento y no puedes atacar
  float(f.x, f.y - 45, FOOD[it] ? "Eating..." : "Healing...", "#7dff8a");
}
const useTime = it => FOOD[it] ? EAT_TIME : MED_TIME;
// Habilidad especial: dron (operador) o medkit (medico)
function special(o) {
  if ((state !== "play" && !online) || o.dead || (typeof CS !== "undefined" && CS.frozen())) return;
  if (o.drone && o.char !== "operator") opSpace(o);   // detonar un dron recogido
  else if (o.char === "operator") opSpace(o);
  else if (o.char === "medic") {   // soltar un botiquin del inventario para que otro jugador lo recoja
    const i = o.inv.indexOf("medkit");
    if (i >= 0) invDrop(o, i);
  }
}
function opSpace(o) {
  if (!o || o.dead || (state !== "play" && !online)) return;
  const d = o.drone;
  if (d) { if (d.age > 0.5) { droneBlast(d.x, d.y, o); o.drone = null; } }   // 2a pulsacion: detonar
  else if (o.healT > 0) return;
  else if (o.cd <= 0 && o.drones <= 0) { o.cd = 1; float(o.x, o.y - 45, "No drones left", "#ffd27a"); }
  else if (o.cd <= 0) {
    o.drones--;
    o.drone = newDrone(o);
    o.cd = DRONE_CD; Sfx.swing(); float(o.x, o.y - 45, "Drone away!", "#9cd0ff");
  }
}
// ---- Drones con vida ----
const DRONE_HP = 4, EDRONE_SPEED = 170, EDRONE_LIFE = 9, EDRONE_R = 70, EDRONE_DMG = 25, EDRONE_CD = 7;
let edrones = [];   // drones de los pilotos rusos
const droneHit = (d, x, y, extra = 0) => Math.hypot(d.x - x, d.y - 14 - y) < 18 + extra;   // vuela un poco por encima de su sombra
function droneDown(d) { puff(d.x, d.y - 20, "#555", 14); puff(d.x, d.y - 20, "#ffb347", 8); float(d.x, d.y - 40, "Drone down!", "#ffd27a"); Sfx.die(); }
// dron de un jugador
function damageDrone(o, dmg) {
  const d = o.drone; if (!d) return;
  d.hp -= dmg; puff(d.x, d.y - 20, "#ffe27a", 4); Sfx.hit();
  if (d.hp <= 0) { droneDown(d); o.drone = null; }
}
function damageEnemyDrone(d, dmg) {
  if (d.hp <= 0) return;
  d.hp -= dmg; puff(d.x, d.y - 20, "#ffe27a", 4); Sfx.hit();
  if (d.hp <= 0) droneDown(d);
}
const newDrone = o => ({ x: o.x, y: o.y, vx: 0, vy: 0, t: DRONE_LIFE, age: 0, rot: 0, hp: DRONE_HP });
// dron recogido (cualquier personaje): se lanza desde el inventario y se detona con la tecla de habilidad
function useFpv(f, i) {
  if (!f || state !== "play" && !online || f.dead || f.drone || f.healT > 0 || f.inv[i] !== "fpv" || (typeof CS !== "undefined" && CS.busy(f))) return;
  f.inv[i] = null; f.drone = newDrone(f); Sfx.swing(); float(f.x, f.y - 45, "Drone away!", "#9cd0ff");
}
// ¿la bala ha pasado por el dron en este fotograma? (se mira todo el tramo recorrido: van muy rapido)
const shotThrough = (d, b, dt) => [0, 0.34, 0.67, 1].some(k => droneHit(d, b.x - b.vx * dt * k, b.y - b.vy * dt * k));
// balas y golpes contra drones
function updateDrones(dt) {
  for (const b of bullets) {
    if (b.life <= 0) continue;
    for (const d of edrones) if (b.life > 0 && d.hp > 0 && shotThrough(d, b, dt)) { damageEnemyDrone(d, b.dmg); b.life = 0; }
    if (isPvp()) for (const f of fighters) if (b.life > 0 && f.drone && f !== b.owner && !isAlly(f, b.owner) && shotThrough(f.drone, b, dt)) { damageDrone(f, b.dmg); b.life = 0; }
  }
  for (const b of enemyBullets) if (b.life > 0) for (const f of fighters) if (b.life > 0 && f.drone && shotThrough(f.drone, b, dt)) { damageDrone(f, 2); b.life = 0; }
  // drones rusos: van a por el jugador vivo mas cercano
  for (const d of edrones) {
    if (d.hp <= 0) continue;
    const pilot = enemies.find(e => e.id === d.owner);
    if (!pilot) { d.hp = 0; droneDown(d); continue; }   // sin piloto se cae
    let T = null, bd = 1e9;
    for (const f of fighters) if (!f.dead) { const v = Math.hypot(f.x - d.x, f.y - d.y); if (v < bd) { bd = v; T = f; } }
    if (T) {
      const k = Math.min(1, dt * 3), len = bd || 1;
      d.vx += ((T.x - d.x) / len * EDRONE_SPEED - d.vx) * k; d.vy += ((T.y - d.y) / len * EDRONE_SPEED - d.vy) * k;
      d.x += d.vx * dt; d.y += d.vy * dt;
    }
    d.t -= dt; d.age += dt; d.rot += dt * 50;
    if (d.t <= 0 || (T && bd < T.r + 10)) {
      d.hp = 0;
      for (const f of fighters) if (!f.dead && Math.hypot(f.x - d.x, f.y - d.y) < EDRONE_R) { f.hp -= EDRONE_DMG; f.hurt = 0.25; Sfx.hurt(); }
      puff(d.x, d.y, "#ffb347", 30); puff(d.x, d.y, "#ff6a2a", 16); puff(d.x, d.y, "#555", 14); shake = Math.max(shake, 10); Sfx.boom();
    }
  }
  edrones = edrones.filter(d => d.hp > 0);
}
// cambiar de personaje en plena partida (tambien online)
function changeChar(f, id) {
  if (!f || !CHAR_STATS[id] || id === f.char) return;
  if (isCS() && !CS.frozen()) { f.nextChar = id; float(f.x, f.y - 45, "Next round: " + CHAR_NAMES[id], "#ffe27a"); return; }
  if (isBR() && (f.dead || playTime > ZONE_WAIT)) { float(f.x, f.y - 45, "Too late to change", "#ffd27a"); return; }
  const full = f.hp >= f.maxHp;
  switchCharacter(id, f); f.nextChar = null;
  if (full) f.hp = f.maxHp;
}
// vuelo del dron de un operador (o) con direccion (dx, dy)
function opDrone(o, dx, dy, dt) {
  const d = o.drone, len = Math.hypot(dx, dy) || 1, k = Math.min(1, dt * 5);
  d.vx += (dx / len * DRONE_SPEED - d.vx) * k; d.vy += (dy / len * DRONE_SPEED - d.vy) * k;
  // el dron no sale de la pantalla de su operador (si es remoto, la pantalla centrada en el)
  const c = o.remote ? { x: Math.max(0, Math.min(WW - W, o.x - W / 2)), y: Math.max(0, Math.min(WH - H, o.y - H / 2)) } : cam;
  d.x = Math.max(c.x + 12, Math.min(c.x + W - 12, d.x + d.vx * dt));
  d.y = Math.max(c.y + 12, Math.min(c.y + H - 12, d.y + d.vy * dt));
  d.t -= dt; d.age += dt; d.rot += dt * 50;
  let boom = d.t <= 0;
  for (const e of enemies) if (Math.hypot(e.x - d.x, e.y - d.y) < e.r + 12) boom = true;   // kamikaze
  if (isPvp()) for (const f of fighters) if (f !== o && !f.dead && !isAlly(f, o) && Math.hypot(f.x - d.x, f.y - d.y) < f.r + 12) boom = true;
  if (edrones.some(e => Math.hypot(e.x - d.x, e.y - d.y) < 24)) boom = true;
  if (boom) { droneBlast(d.x, d.y, o); o.drone = null; }
}
// ---------- Dibujo ----------
function drawGround() {
  ctx.fillStyle = biome.outside; ctx.fillRect(cam.x - 40, cam.y - 40, W + 80, H + 80);   // por si se asoma fuera del mapa
  if (groundCv !== grassImg || (grassImg.complete && grassImg.naturalWidth)) { ctx.drawImage(groundCv, 0, 0, WW, WH); return; }
  ctx.fillStyle = "#2d3b24"; ctx.fillRect(0, 0, WW, WH);
  ctx.strokeStyle = "rgba(255,255,255,0.04)";
  for (let x = 0; x < WW; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, WH); ctx.stroke(); }
  for (let y = 0; y < WH; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WW, y); ctx.stroke(); }
}

// ---------- Personajes (figuras de persona) ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function vgrad(x0, x1, c0, c1) {
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, c0); g.addColorStop(1, c1);
  return g;
}

function drawGun(kind) {
  if (kind < 0) return;   // sin arma
  ctx.fillStyle = "#1b1b1b";
  if (kind === 0) { ctx.fillRect(0, -3, 16, 6); ctx.fillRect(2, 3, 5, 8); }
  else if (kind === 1) { ctx.fillRect(0, -3, 26, 6); ctx.fillRect(6, 3, 5, 10); ctx.fillRect(15, 3, 4, 7); }
  else if (kind === 2) {
    ctx.fillStyle = "#5a3a1f"; ctx.fillRect(-8, -3, 14, 6);
    ctx.fillStyle = "#1b1b1b"; ctx.fillRect(6, -3, 28, 5);
    ctx.fillStyle = "#3a2412"; ctx.fillRect(16, 2, 10, 4);
  } else if (kind === 5) {
    // AK-47: culata de madera, cajon, cargador curvo, guardamanos de madera y cañon
    ctx.fillStyle = "#7a4a22"; ctx.fillRect(-14, -3, 14, 6);              // culata
    ctx.fillStyle = "#2a2a2a"; ctx.fillRect(0, -4, 16, 7);                // cajon
    ctx.fillStyle = "#7a4a22"; ctx.fillRect(16, -3, 12, 5);               // guardamanos
    ctx.fillStyle = "#3a3a3a"; ctx.fillRect(28, -2, 16, 3);               // cañon
    ctx.fillStyle = "#1b1b1b"; ctx.fillRect(41, -4, 3, 5);                // punto de mira
    ctx.fillStyle = "#222";
    ctx.beginPath(); ctx.moveTo(8, 3); ctx.lineTo(14, 3); ctx.lineTo(18, 14); ctx.lineTo(11, 15); ctx.closePath(); ctx.fill();   // cargador
    ctx.fillRect(2, 3, 4, 8);                                             // empuñadura
  } else if (kind === 6) {
    // cuchillo: mango negro, guarda y hoja
    ctx.fillStyle = "#1c1c1c"; rr(-4, -2.5, 14, 5, 2); ctx.fill();
    ctx.fillStyle = "#8a8f94"; ctx.fillRect(10, -4.5, 3, 9);
    ctx.fillStyle = "#d8dde1"; ctx.beginPath(); ctx.moveTo(13, -3); ctx.lineTo(36, -3); ctx.lineTo(44, 1); ctx.lineTo(13, 3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.fillRect(14, -2.4, 22, 1);
  } else if (kind === 8) {
    // MP5-SD: culata retractil, cajon, cargador curvo y silenciador grueso
    ctx.fillStyle = "#1b1b1b"; ctx.fillRect(-14, -3, 12, 2); ctx.fillRect(-14, 1, 12, 2); ctx.fillRect(-16, -4, 3, 9);   // culata
    ctx.fillStyle = "#2a2d2f"; ctx.fillRect(-2, -4, 18, 8);                                   // cajon
    ctx.fillStyle = "#151617"; rr(16, -4, 24, 8, 3); ctx.fill();                              // silenciador
    ctx.fillStyle = "#4a4e52"; ctx.fillRect(18, -3, 20, 1.5); ctx.fillRect(2, -6, 3, 2); ctx.fillRect(14, -6, 2, 2);   // brillo y miras
    ctx.fillStyle = "#202224";
    ctx.beginPath(); ctx.moveTo(9, 4); ctx.lineTo(14, 4); ctx.lineTo(18, 15); ctx.lineTo(13, 16); ctx.closePath(); ctx.fill();   // cargador curvo
    ctx.fillRect(0, 4, 4, 8);                                                                 // empunadura
  } else if (kind === 7) {
    // mando del dron: caja con pantalla, dos palancas y antena
    ctx.fillStyle = "#1a1a1a"; rr(6, -6, 18, 12, 3); ctx.fill();
    ctx.fillStyle = "#4aa0d8"; ctx.fillRect(9, -4, 12, 3);
    ctx.fillStyle = "#888"; ctx.beginPath(); ctx.arc(11, 2.5, 2, 0, 7); ctx.arc(20, 2.5, 2, 0, 7); ctx.fill();
    ctx.fillStyle = "#222"; ctx.fillRect(21, -15, 2, 10);
  } else if (kind === 4) {
    // pala: mango de madera + hoja metalica
    ctx.fillStyle = "#7a5230"; ctx.fillRect(-8, -2, 48, 4);
    ctx.fillStyle = "#5a3a1f"; ctx.fillRect(-8, -3, 5, 6);          // empuñadura en T
    ctx.fillStyle = "#9aa0a6"; rr(40, -7, 20, 14, 5); ctx.fill();
    ctx.fillStyle = "#c9ced3"; ctx.fillRect(42, -5, 14, 3);
    ctx.fillStyle = "#6b7075"; ctx.fillRect(38, -3, 4, 6);
  } else {
    ctx.fillStyle = "#2a2a2a"; ctx.fillRect(-10, -3, 12, 6);
    ctx.fillStyle = "#1b1b1b"; ctx.fillRect(2, -3, 32, 6); ctx.fillRect(10, 3, 5, 10);
    ctx.fillStyle = "#444"; ctx.fillRect(10, -7, 12, 4);
  }
}
const MUZZLE = [40, 12, 36, 30];

// o: { facing, walk, moving, angle, gun, kind, scale, flash }
function drawHuman(x, y, o) {
  const p = o.pal, sc = o.scale || 1;
  const swing = o.moving ? Math.sin(o.walk) * 6 : 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sc, sc);
  // Sombra
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.beginPath(); ctx.ellipse(0, 27, 14, 5, 0, 0, 7); ctx.fill();
  if (o.flash) ctx.filter = "brightness(2.2)";

  ctx.save();
  ctx.scale(o.facing, 1);
  // Brazo trasero
  ctx.fillStyle = p.sleeve; rr(-14, -15, 6, 17, 3); ctx.fill();
  ctx.fillStyle = p.hand; ctx.beginPath(); ctx.arc(-11, 3, 3.2, 0, 7); ctx.fill();
  // Piernas
  for (const i of [-1, 1]) {
    const off = i * swing, len = 17 - (off > 0 ? 3 : 0);
    ctx.fillStyle = p.pants; rr(i * 5 - 4 + off * 0.5, 9, 8, len, 2); ctx.fill();
    ctx.fillStyle = p.pantsDark; ctx.fillRect(i * 5 - 3 + off * 0.5, 15, 6, 3);  // bolsillo de rodilla
    ctx.fillStyle = p.boot; rr(i * 5 - 4 + off * 0.5, 9 + len - 3, 11, 6, 2); ctx.fill();
  }
  // Torso
  ctx.fillStyle = vgrad(-11, 11, p.torsoLight, p.torsoDark); rr(-11, -17, 22, 28, 6); ctx.fill();
  if (o.kind === "player") {
    // capucha y cordones
    ctx.fillStyle = "#12652a"; ctx.beginPath(); ctx.ellipse(0, -16, 9, 4, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = "#e8e8e8"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-2, -13); ctx.lineTo(-2, -7); ctx.moveTo(2, -13); ctx.lineTo(2, -8); ctx.stroke();
  }
  // Chaleco táctico (el de la pala va solo con camiseta)
  if (o.kind === "medic") {   // cruz roja en el pecho y en el hombro
    ctx.fillStyle = "#d52b1e"; ctx.fillRect(-2, -12, 4, 12); ctx.fillRect(-6, -8, 12, 4);
    ctx.fillRect(-12, -10, 2, 6); ctx.fillRect(-14, -8, 6, 2);
  }
  if (o.kind === "operator") {   // brazalete azul y amarillo
    ctx.fillStyle = "#2a6fd6"; ctx.fillRect(-12, -9, 5, 2.2); ctx.fillStyle = "#ffd21f"; ctx.fillRect(-12, -6.8, 5, 2.2);
  }
  if (o.kind === "knife") {
    // chaqueta de camuflaje oscuro con manchas claras + jersey marron al centro
    ctx.fillStyle = "#6b5f5a"; rr(-4, -15, 8, 20, 2); ctx.fill();
    ctx.fillStyle = "#cfd8d4";
    for (const [bx, by, bw, bh] of [[-9,-12,3,2],[-7,-6,2,3],[-10,-1,3,2],[6,-13,3,2],[7,-7,2,3],[5,-2,3,2],[8,3,2,2],[-8,5,3,2]]) ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = "#0d0f0e"; ctx.fillRect(-11, 6, 22, 3);   // cinturon
  }
  if (o.kind === "raketa") {
    ctx.fillStyle = p.vest; rr(-9.5, -13, 19, 20, 3); ctx.fill();
    ctx.fillStyle = p.vestDark; ctx.fillRect(-9, -15, 3, 8); ctx.fillRect(6, -15, 3, 8);       // hombreras
    ctx.fillStyle = "#b09a6c"; for (const bx of [-8, -2.5, 3]) ctx.fillRect(bx, -2, 5, 8);      // portacargadores
    ctx.fillStyle = "#17191a"; ctx.fillRect(-6, -10, 4, 7); ctx.fillRect(2, -9, 4, 6); ctx.fillRect(-5, -15, 1, 6);   // radios y antena
    ctx.fillStyle = "#5d5236"; ctx.fillRect(-11, 6.5, 22, 3);                                   // cinturon
  }
  if (o.kind === "uncle") {   // camuflaje claro, chaleco con portacargadores y brazalete azul
    ctx.fillStyle = "#8f8367"; for (const [bx, by] of [[-10, -13], [8, -3], [-9, 5], [6, 6], [-3, 12]]) ctx.fillRect(bx, by, 3, 2);
    ctx.fillStyle = p.vest; rr(-9, -14, 18, 21, 4); ctx.fill();
    ctx.fillStyle = p.vestDark; for (const bx of [-8, -3.6, 0.8, 5.2]) ctx.fillRect(bx, -2, 3.4, 8);
    ctx.fillRect(-8, -9, 16, 2);
    ctx.fillStyle = "#2a6fd6"; ctx.fillRect(-14, -9, 6, 3);
  }
  if (o.kind !== "lopata" && o.kind !== "knife" && o.kind !== "raketa" && o.kind !== "uncle") {
    ctx.fillStyle = p.vest; rr(-9, -14, 18, 22, 3); ctx.fill();
    ctx.fillStyle = p.vestDark;
    ctx.fillRect(-7, -4, 4, 7); ctx.fillRect(-2, -4, 4, 7); ctx.fillRect(3, -4, 4, 7);
    ctx.fillRect(-9, -14, 3, 8); ctx.fillRect(6, -14, 3, 8);
  }
  if (o.kind === "enemy") {
    // parche tricolor en el hombro
    ctx.fillStyle = "#fff"; ctx.fillRect(-12, -9, 5, 1.6);
    ctx.fillStyle = "#2a52be"; ctx.fillRect(-12, -7.4, 5, 1.6);
    ctx.fillStyle = "#d52b1e"; ctx.fillRect(-12, -5.8, 5, 1.6);
  }
  // Cabeza
  ctx.fillStyle = p.skin; ctx.beginPath(); ctx.arc(0, -25, 8, 0, 7); ctx.fill();
  ctx.fillStyle = p.skinDark; ctx.beginPath(); ctx.arc(-7.5, -25, 2, 0, 7); ctx.fill(); // oreja
  // Barba / barba corta
  ctx.fillStyle = p.beard; ctx.beginPath(); ctx.arc(0, -25, 8, 0.25, Math.PI - 0.25); ctx.fill();
  // Ojos
  ctx.fillStyle = "#fff"; ctx.fillRect(1.5, -27.5, 3, 2.4); ctx.fillRect(5.2, -27.5, 2.6, 2.4);
  ctx.fillStyle = "#1a1a1a"; ctx.fillRect(3, -27.3, 1.6, 2); ctx.fillRect(6.4, -27.3, 1.4, 2);
  if (o.kind === "knife") {
    // gorro negro de lana y bufanda oscura
    ctx.fillStyle = "#0e0e10"; ctx.beginPath(); ctx.arc(0, -26, 8.8, Math.PI, 0); ctx.fill();
    ctx.fillStyle = "#1b1b1e"; ctx.fillRect(-8.8, -28.5, 17.6, 4);
    ctx.fillStyle = "#1a1a1d"; ctx.beginPath(); ctx.ellipse(0, -17.5, 9, 3.6, 0, 0, 7); ctx.fill();
  } else if (o.kind === "lopata") {
    // pasamontañas negro, gafas oscuras y gorra negra
    ctx.fillStyle = "#050505"; rr(-0.5, -28.6, 9.4, 4.4, 1.5); ctx.fill();
    ctx.fillStyle = "#3a3f45"; ctx.fillRect(1, -27.8, 3, 1);             // brillo de las gafas
    ctx.fillStyle = "#141414"; ctx.beginPath(); ctx.arc(0, -26.5, 9, Math.PI, 0); ctx.fill();
    ctx.fillStyle = "#0c0c0c"; ctx.fillRect(3, -28.2, 9, 2.2);           // visera
  } else if (o.kind === "uncle") {
    // caja naranja sonriente que le tapa la cabeza
    ctx.fillStyle = "#c96a12"; rr(-12, -39, 8, 23, 2); ctx.fill();                       // lateral en sombra
    ctx.fillStyle = "#f08c1e"; rr(-8, -40, 20, 24, 3); ctx.fill();
    ctx.fillStyle = "#d97712"; for (const [hx, hy, hr] of [[-5, -37, 1.4], [9, -20, 1.2], [-9, -24, 1.3]]) { ctx.beginPath(); ctx.arc(hx, hy, hr, 0, 7); ctx.fill(); }
    for (const ex of [-1.5, 6.5]) {   // ojos grandes azules
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.ellipse(ex, -33, 3.6, 4.4, 0, 0, 7); ctx.fill();
      ctx.fillStyle = "#2a7fd6"; ctx.beginPath(); ctx.arc(ex + 0.8, -32.5, 2.2, 0, 7); ctx.fill();
      ctx.fillStyle = "#111"; ctx.beginPath(); ctx.arc(ex + 1, -32.5, 1, 0, 7); ctx.fill();
    }
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(-6, -26); ctx.quadraticCurveTo(2.5, -14, 11, -26); ctx.closePath(); ctx.fill();   // sonrisa
    ctx.strokeStyle = "#7a3a08"; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); for (const tx of [-2, 2.5, 7]) { ctx.moveTo(tx, -26); ctx.lineTo(tx, -21); } ctx.stroke();
  } else if (o.kind === "raketa") {
    // gafas de sol oscuras y gorra de beisbol caqui
    ctx.fillStyle = "#0b0b0c"; rr(-0.5, -28.4, 9.6, 3.8, 1.5); ctx.fill(); ctx.fillRect(-6, -27.6, 6, 1.2);
    ctx.fillStyle = p.helmet; ctx.beginPath(); ctx.arc(0, -27.5, 8.8, Math.PI, 0); ctx.fill();
    ctx.fillStyle = "#6f6342"; ctx.fillRect(3, -29.4, 10, 2.4);
  } else if (o.kind === "player") {
    // gorro negro con dobladillo
    ctx.fillStyle = "#101010"; ctx.beginPath(); ctx.arc(0, -26, 8.8, Math.PI, 0); ctx.fill();
    ctx.fillStyle = "#1e1e1e"; ctx.fillRect(-8.8, -28.5, 17.6, 4);
  } else {
    // casco con barbuquejo
    ctx.fillStyle = p.helmet; ctx.beginPath(); ctx.arc(0, -26.5, 9.4, Math.PI, 0); ctx.fill();
    ctx.fillRect(-9.4, -27, 18.8, 2.5);
    ctx.strokeStyle = "#222"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-6, -24); ctx.lineTo(-4, -19); ctx.stroke();
  }
  ctx.restore();

  // Brazo que apunta + arma (sin espejo)
  ctx.save();
  ctx.translate(0, -9);
  ctx.rotate(o.angle);
  if (Math.cos(o.angle) < 0) ctx.scale(1, -1);
  if (o.punch) ctx.translate(o.punch, 0);
  ctx.save(); ctx.translate(8, 0); if (o.butt) { ctx.translate(26, 0); ctx.scale(-1, 1); } drawGun(o.gun); ctx.restore();
  ctx.fillStyle = p.sleeve; rr(-2, -3.5, 16, 7, 3); ctx.fill();
  ctx.fillStyle = p.hand; ctx.beginPath(); ctx.arc(15, 0, 3.4, 0, 7); ctx.fill();
  ctx.restore();

  ctx.filter = "none";
  ctx.restore();
}

const PAL_PLAYER = {
  sleeve: "#1a9a34", hand: "#111", pants: "#262a26", pantsDark: "#1b1e1b", boot: "#0e0e0e",
  torsoLight: "#2bd04a", torsoDark: "#146e28", vest: "#151515", vestDark: "#2c2c2c",
  skin: "#d9a97c", skinDark: "#b98a60", beard: "#2a1c14",
};
const PAL_ENEMY = {
  sleeve: "#6e6a4e", hand: "#d2a47a", pants: "#575238", pantsDark: "#454129", boot: "#1d1a14",
  torsoLight: "#8a8560", torsoDark: "#5a563c", vest: "#3d4430", vestDark: "#2a3020",
  skin: "#e0b48c", skinDark: "#c09468", beard: "rgba(70,48,34,0.35)", helmet: "#4a5240",
};
const PAL_RUNNER = Object.assign({}, PAL_ENEMY, {
  sleeve: "#8a7a4a", pants: "#6a6040", torsoLight: "#a39460", torsoDark: "#70663f", helmet: "#6b6a48", vest: "#4d4a30",
});
const PAL_TANK = Object.assign({}, PAL_ENEMY, {
  sleeve: "#4f4a3a", pants: "#3e3b2c", torsoLight: "#6a6550", torsoDark: "#403d2c", helmet: "#34382c", vest: "#2a2e22", vestDark: "#1b1e15",
  skin: "#caa07a", beard: "rgba(50,34,24,0.55)",
});

const PAL_KNIFE = {
  sleeve: "#1e2823", hand: "#0f0f0f", pants: "#4a5a74", pantsDark: "#3a4860", boot: "#2a2622",
  torsoLight: "#26332d", torsoDark: "#121a16", vest: "#121a16", vestDark: "#121a16",
  skin: "#c9a07a", skinDark: "#a98160", beard: "rgba(60,60,58,0.5)",
};
const PAL_RAKETA = {
  sleeve: "#857449", hand: "#2b2a22", pants: "#867449", pantsDark: "#6e5f3b", boot: "#9a7a4c",
  torsoLight: "#938153", torsoDark: "#6a5b38", vest: "#a08a5e", vestDark: "#7c6a45",
  skin: "#d9a97c", skinDark: "#b98a60", beard: "rgba(80,55,35,0.45)", helmet: "#8a7a50",
};
const PAL_UNCLE = {
  sleeve: "#b7ab8c", hand: "#e0b48c", pants: "#a89c7e", pantsDark: "#8c8166", boot: "#8a6f4a",
  torsoLight: "#c4b899", torsoDark: "#958a6e", vest: "#8a7c58", vestDark: "#6b5f42",
  skin: "#e0b48c", skinDark: "#c09468", beard: "rgba(0,0,0,0)",
};
const PAL_MED = {
  sleeve: "#e8ece8", hand: "#e0b48c", pants: "#2f6a4a", pantsDark: "#24533a", boot: "#1d1a14",
  torsoLight: "#f2f5f2", torsoDark: "#c8cec8", vest: "#e9ede9", vestDark: "#c9cfc9",
  skin: "#e0b48c", skinDark: "#c09468", beard: "rgba(70,48,34,0.4)", helmet: "#f2f5f2",
};
const PAL_OP = {
  sleeve: "#4d6b35", hand: "#1a1a1a", pants: "#3a4a2a", pantsDark: "#2b381f", boot: "#1d1a14",
  torsoLight: "#5d7d40", torsoDark: "#3a5226", vest: "#2b3320", vestDark: "#1b2014",
  skin: "#e0b48c", skinDark: "#c09468", beard: "rgba(70,48,34,0.45)", helmet: "#3a4a2a",
};
function drawDrone(d) {
  // radio de la explosion en el suelo + sombra
  ctx.strokeStyle = "rgba(255,120,60,0.35)"; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
  ctx.beginPath(); ctx.arc(d.x, d.y, DRONE_R, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = "rgba(0,0,0,0.3)"; ctx.beginPath(); ctx.ellipse(d.x, d.y + 2, 14, 6, 0, 0, 7); ctx.fill();
  const y = d.y - 26 + Math.sin(d.age * 9) * 1.5;
  ctx.save(); ctx.translate(d.x, y);
  ctx.strokeStyle = "#1a1d1a"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-13, -8); ctx.lineTo(13, 8); ctx.moveTo(13, -8); ctx.lineTo(-13, 8); ctx.stroke();
  for (const [rx, ry] of [[-13, -8], [13, -8], [-13, 8], [13, 8]]) {
    ctx.fillStyle = "rgba(200,220,255,0.25)"; ctx.beginPath(); ctx.arc(rx, ry, 8, 0, 7); ctx.fill();
    ctx.strokeStyle = "#cfd8e0"; ctx.lineWidth = 1.5; ctx.beginPath();
    ctx.moveTo(rx + Math.cos(d.rot) * 8, ry + Math.sin(d.rot) * 8); ctx.lineTo(rx - Math.cos(d.rot) * 8, ry - Math.sin(d.rot) * 8); ctx.stroke();
  }
  ctx.fillStyle = "#2c322c"; rr(-7, -5, 14, 10, 3); ctx.fill();
  ctx.fillStyle = "#e07a2a"; ctx.fillRect(-3, -2, 6, 5);                                   // carga explosiva
  ctx.fillStyle = Math.floor(d.age * 6) % 2 ? "#ff3b3b" : "#400"; ctx.fillRect(-1, -6, 2, 2);   // led
  ctx.restore();
  if (d.hp < DRONE_HP) { ctx.fillStyle = "#400"; ctx.fillRect(d.x - 14, y - 22, 28, 4); ctx.fillStyle = "#7dff8a"; ctx.fillRect(d.x - 14, y - 22, 28 * Math.max(0, d.hp) / DRONE_HP, 4); }
  if (d.owner !== undefined) { ctx.strokeStyle = "#ff3b3b"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(d.x, y, 21, 0, 7); ctx.stroke(); }   // ruso
}

const PAL_LOPATA = {
  sleeve: "#d2a47a", hand: "#d2a47a", pants: "#1d2026", pantsDark: "#14171b", boot: "#0e0e0e",
  torsoLight: "#2c3a63", torsoDark: "#161e38", vest: "#161e38", vestDark: "#161e38",
  skin: "#0b0b0b", skinDark: "#050505", beard: "#0b0b0b",
};

const LOOK = () => ({
  sergiy: ["player", PAL_PLAYER], medic: ["medic", PAL_MED], operator: ["operator", PAL_OP],
  mp5: ["raketa", PAL_RAKETA], uncle: ["uncle", PAL_UNCLE], lopata: ["lopata", PAL_LOPATA], knife: ["knife", PAL_KNIFE],
});
function drawFighter(o) {
  const facing = Math.cos(o.angle) >= 0 ? 1 : -1;
  const [kind, pal] = LOOK()[o.char] || LOOK().sergiy;
  const base = { facing, walk: o.walk, moving: o.moving, angle: o.angle, kind, pal, scale: 1, flash: o.hurt > 0 };
  if (o.drone) {
    drawHuman(o.x, o.y, Object.assign(base, { angle: facing >= 0 ? 0.35 : Math.PI - 0.35, gun: 7 }));
    ctx.fillStyle = "#9cd0ff"; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center"; ctx.fillText("PILOTING", o.x, o.y - 44);
  } else if (outOfShells(o) && o.swingT > 0) {
    const hit = Math.sin((1 - o.swingT / SWING_TIME) * Math.PI) * 14;
    drawHuman(o.x, o.y, Object.assign(base, { gun: GUN_DRAW[o.weaponIdx], punch: hit, butt: true }));
  } else if (!o.fists) drawHuman(o.x, o.y, Object.assign(base, { gun: GUN_DRAW[o.weaponIdx] }));
  else if (MELEE[o.char]) {   // pala / cuchillo: en reposo apunta algo hacia arriba y al golpear barre un arco
    const prog = o.swingT > 0 ? 1 - o.swingT / SWING_TIME : -1, off = prog >= 0 ? -1.0 + 2.0 * prog : -0.9;
    drawHuman(o.x, o.y, Object.assign(base, { angle: o.angle + off * facing, gun: o.char === "knife" ? 6 : 4 }));
  } else {   // punos
    const hit = o.swingT > 0 ? Math.sin((1 - o.swingT / SWING_TIME) * Math.PI) * 13 : 0;
    drawHuman(o.x, o.y, Object.assign(base, { gun: -1, punch: hit }));
  }
}

function drawEnemy(e) {
  const T = e.tgt || player || e;
  const ang = Math.atan2(T.y - e.y, T.x - e.x);
  const pal = e.type === "tank" ? PAL_TANK : e.type === "runner" ? PAL_RUNNER : PAL_ENEMY;
  // Armas: rifle -> fusil, shotgun -> escopeta, el resto va sin arma
  const gun = e.type === "pilot" ? 7 : e.type === "rifle" ? 3 : e.type === "shotgun" ? 2 : e.type === "mp5" ? 8 : -1;
  drawHuman(e.x, e.y, {
    facing: Math.cos(ang) >= 0 ? 1 : -1, walk: e.walk || 0, moving: e.moving !== false,
    angle: gun < 0 ? (Math.cos(ang) >= 0 ? 0.5 : Math.PI - 0.5) : ang, gun, kind: "enemy", scale: e.type === "tank" ? 1.3 : 1,
    flash: e.hit > 0, pal,
  });
  if (e.hp < e.maxHp) {
    const top = e.y - (e.type === "tank" ? 46 : 38);
    ctx.fillStyle = "#400"; ctx.fillRect(e.x - 14, top, 28, 4);
    ctx.fillStyle = "#e33"; ctx.fillRect(e.x - 14, top, 28 * e.hp / e.maxHp, 4);
  }
}

const CHAR_NAMES = { sergiy: "Sergiy", lopata: "Maksym", knife: "Ophthalmologist", operator: "Drone Operator", medic: "Medic", mp5: "Pozdnikov", uncle: "Uncle" };
// texto de la habilidad especial (dron / medkit) o null si el personaje no tiene
function abilityLine(o, key, steer) {
  if (o.char === "medic") return ["Medkits: " + invCount(o, "medkit") + " · " + key + " = drop one", invCount(o, "medkit") ? "#fff" : "#ffd27a"];
  if (o.drone && o.char !== "operator") return ["DRONE LIVE " + Math.ceil(o.drone.t) + "s · " + steer + " steer · " + key + " = detonate", "#9cd0ff"];
  if (o.char === "operator") {
    if (o.drone) return ["DRONE LIVE " + Math.ceil(o.drone.t) + "s · " + steer + " steer · " + key + " = detonate", "#9cd0ff"];
    if (o.drones <= 0) return ["No drones left", "#ffd27a"];
    return o.cd > 0 ? ["Drones " + o.drones + " · ready in " + Math.ceil(o.cd) + "s", "#fff"] : ["DRONE READY (" + o.drones + " left) · press " + key, "#9cff9c"];
  }
  return null;
}
function drawHUD() {
  if (p2) drawHotbarHUD(p2, "right", "#3a8fd8", "P2 " + CHAR_NAMES[p2.char], b2, false);
  if (online) Net.drawHUD();
  if (biomeBanner > 0 && !isCS()) {   // nombre del bioma al empezar
    ctx.globalAlpha = Math.min(1, biomeBanner); ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = "bold 40px Impact, sans-serif"; ctx.fillStyle = "#000"; ctx.fillText(biome.name + (daytime ? " · DAY" : " · NIGHT"), W / 2 + 2, 92);
    ctx.fillStyle = "#ffe27a"; ctx.fillText(biome.name + (daytime ? " · DAY" : " · NIGHT"), W / 2, 90); ctx.globalAlpha = 1;
  }
  if (mission === "creative") {
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#000a"; ctx.fillRect(W / 2 - 235, 8, 470, 26);
    ctx.font = "bold 13px sans-serif"; ctx.fillStyle = "#7ad0ff";
    ctx.fillText("CREATIVE · H = lose " + CREATIVE_HURT + " HP · Esc = change character", W / 2, 21);
  }
  const M = MISSIONS[mission], freeRun = mission === "free" && !isPvp();
  if (freeRun) {   // free play: mismo panel, sin limite
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    ctx.fillStyle = "#000a"; ctx.fillRect(W / 2 - 190, 8, 380, 46);
    ctx.font = "bold 12px sans-serif"; ctx.fillStyle = "#ffe27a"; ctx.fillText("FREE PLAY", W / 2, 11);
    ctx.font = "bold 15px sans-serif"; ctx.fillStyle = "#fff";
    ctx.fillText("Kills " + kills, W / 2 - 85, 30); ctx.fillText("Time " + fmtTime(playTime), W / 2 + 80, 30);
  }
  if (M) {   // objetivos de la mision
    const okK = kills >= M.kills, okT = playTime >= M.time;
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    ctx.fillStyle = "#000a"; ctx.fillRect(W / 2 - 190, 8, 380, 46);
    ctx.font = "bold 12px sans-serif"; ctx.fillStyle = "#ffe27a"; ctx.fillText("MISSION " + M.n + " · " + M.title, W / 2, 11);
    ctx.font = "bold 15px sans-serif";
    ctx.fillStyle = okK ? "#7dff8a" : "#fff"; ctx.fillText((okK ? "✔ " : "") + "Kills " + Math.min(kills, M.kills) + " / " + M.kills, W / 2 - 85, 30);
    ctx.fillStyle = okT ? "#7dff8a" : "#fff"; ctx.fillText((okT ? "✔ " : "") + "Survive " + fmtTime(Math.min(playTime, M.time)) + " / " + fmtTime(M.time), W / 2 + 80, 30);
  }
  ctx.textBaseline = "top"; ctx.textAlign = "left"; ctx.fillStyle = "#fff";
  ctx.font = "bold 16px sans-serif";
  if (!M && !freeRun) if (!isCS()) ctx.fillText(isBR() ? "Kills " + (player.kills || 0) : isVersus() ? "Kills " + (player.kills || 0) + "   Deaths " + (player.deaths || 0) : "Kills " + kills + "   Score " + score, 10, 10);
  if (player.hidden) { ctx.fillStyle = "#9cff9c"; ctx.fillText("HIDDEN", 10, M || freeRun ? 10 : 32); }
  drawHotbarHUD(player, "left", "#d33", (p2 ? "P1 " : "") + "Health", b1, true);
}

// dibujo del arma que llevas en la mano (con borde claro para que se vea en cualquier color de inventario)
const ICON_SPAN = { 0: [0, 16], 2: [-8, 34], 4: [-8, 60], 5: [-14, 44], 6: [-4, 44], 8: [-16, 40] };   // donde empieza y acaba cada dibujo
function drawWeaponIcon(f, cx, cy) {
  const kind = !f.fists ? GUN_DRAW[f.weaponIdx] : f.char === "lopata" ? 4 : f.char === "knife" ? 6 : -1;
  ctx.save();
  ctx.shadowColor = "#fff"; ctx.shadowBlur = 4;
  if (kind < 0) {   // punos
    for (const dx of [-13, 13]) {
      ctx.fillStyle = "#d9a97c"; rr(cx + dx - 10, cy - 9, 20, 17, 6); ctx.fill();
      ctx.shadowBlur = 0; ctx.fillStyle = "#b98a60"; for (let k = 0; k < 3; k++) ctx.fillRect(cx + dx - 5 + k * 5, cy - 9, 1.2, 8);
      ctx.shadowBlur = 4;
    }
  } else {
    const [a, b] = ICON_SPAN[kind], sc = Math.min(1.9, 72 / (b - a));
    ctx.translate(cx - (a + b) / 2 * sc, cy - (kind === 6 || kind === 4 ? 0 : 4));
    ctx.scale(sc, sc); drawGun(kind);
  }
  ctx.restore();
}

const PHONE_LIFT = 34;
// ---- Hotbar (abajo): [arma] [4 huecos] [municion], con la vida encima ----
function drawHotbarHUD(f, side, barCol, label, bnd, numbers) {
  const th = themeOf(), S = 40, G = 4, trayW = 4 * S + 3 * G + 8;
  const total = 92 + 6 + trayW + 6 + 96;
  const phone = typeof TouchUI !== "undefined" && TouchUI.on, x0 = phone ? (W - total) / 2 : side === "left" ? 10 : W - 10 - total, y0 = H - 10 - S - (phone ? PHONE_LIFT : 0);
  ctx.textBaseline = "middle";
  // vida
  ctx.fillStyle = "#000b"; ctx.fillRect(x0, y0 - 32, total, 22);
  ctx.fillStyle = barCol; ctx.fillRect(x0 + 2, y0 - 30, (total - 4) * Math.max(0, f.hp) / f.maxHp, 18);
  ctx.fillStyle = "#fff"; ctx.font = "bold 13px sans-serif"; ctx.textAlign = "left";
  ctx.fillText(f.dead ? label + (isTeams() ? " · OUT" : " · DOWN, respawn in " + Math.ceil(f.rt) + "s") : label + " " + Math.max(0, Math.ceil(f.hp)) + " / " + f.maxHp, x0 + 8, y0 - 20);
  // habilidad (texto sobre la vida)
  if (!f.dead) {
    const a = abilityLine(f, keyLabel(bnd.ability), "move keys");
    if (a) { ctx.font = "bold 13px sans-serif"; ctx.fillStyle = a[1]; ctx.textAlign = side === "left" ? "left" : "right"; ctx.fillText(a[0], side === "left" ? x0 : x0 + total, y0 - 44); }
  }
  // arma (izquierda)
  ctx.fillStyle = th.frame; rr(x0, y0 - 4, 92, S + 8, 8); ctx.fill();
  ctx.fillStyle = th.panel; rr(x0 + 3, y0 - 1, 86, S + 2, 6); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.font = "bold 14px sans-serif"; ctx.textAlign = "center";
  const melee = meleeOf(f);
  drawWeaponIcon(f, x0 + 46, y0 + S / 2);
  if (f.hasGun && (f.char === "mp5" || MELEE[f.char])) {   // tecla para alternar arma / cuerpo a cuerpo
    ctx.fillStyle = "#ffffffcc"; ctx.font = "bold 10px sans-serif"; ctx.textAlign = "right"; ctx.fillText(keyLabel(bnd.swap), x0 + 86, y0 + S - 3);
  }
  // hotbar (4 huecos)
  const tx = x0 + 92 + 6;
  ctx.fillStyle = th.frame; rr(tx, y0 - 4, trayW, S + 8, 8); ctx.fill();
  for (let i = 0; i < 4; i++) {
    const sx = tx + 4 + i * (S + G);
    ctx.fillStyle = th.slot; rr(sx, y0, S, S, 5); ctx.fill();
    ctx.strokeStyle = th.line; ctx.lineWidth = 2; rr(sx, y0, S, S, 5); ctx.stroke();
    const it = f.inv[i];
    if (it) drawItemIcon(it, sx + S / 2, y0 + S / 2, S - 10);
    if (it === "drone") {
      if (f.drone) { ctx.fillStyle = "#4aa0d899"; rr(sx, y0, S, S, 5); ctx.fill(); ctx.fillStyle = "#fff"; ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center"; ctx.fillText("LIVE", sx + S / 2, y0 + S - 8); }
      else if (f.cd > 0 && f.drones > 0) { ctx.fillStyle = "#000a"; rr(sx, y0, S, S, 5); ctx.fill(); ctx.fillStyle = "#fff"; ctx.font = "bold 16px sans-serif"; ctx.textAlign = "center"; ctx.fillText(Math.ceil(f.cd), sx + S / 2, y0 + S / 2); }
    }
    if (it === "drone") {   // drones que quedan
      if (f.drones <= 0 && !f.drone) { ctx.fillStyle = "#000b"; rr(sx, y0, S, S, 5); ctx.fill(); }
      ctx.fillStyle = "#ffe27a"; ctx.font = "bold 11px sans-serif"; ctx.textAlign = "right"; ctx.fillText("x" + f.drones, sx + S - 3, y0 + 8);
    }
    if (numbers) { ctx.fillStyle = "#ffffffcc"; ctx.font = "bold 10px sans-serif"; ctx.textAlign = "left"; ctx.fillText(String(i + 1), sx + 4, y0 + 8); }
  }
  // municion (derecha)
  const ax = tx + trayW + 6;
  ctx.fillStyle = th.frame; rr(ax, y0 - 4, 96, S + 8, 8); ctx.fill();
  ctx.fillStyle = th.panel; rr(ax + 3, y0 - 1, 90, S + 2, 6); ctx.fill();
  ctx.textAlign = "center"; ctx.fillStyle = "#fff";
  if (melee) { ctx.font = "bold 14px sans-serif"; ctx.fillText("MELEE", ax + 48, y0 + S / 2); }
  else if (f.reloadT > 0) { ctx.font = "bold 13px sans-serif"; ctx.fillStyle = "#ffe27a"; ctx.fillText("RELOADING", ax + 48, y0 + S / 2); }
  else {
    ctx.font = "bold 20px sans-serif"; ctx.fillText(f.ammo + " / " + magSize(f), ax + 48, y0 + S / 2 - 6);
    ctx.font = "10px sans-serif"; ctx.fillStyle = "#ffffffcc"; ctx.fillText(outOfShells(f) ? "attack = hit" : "mags " + f.mags + " · " + keyLabel(bnd.reload), ax + 48, y0 + S / 2 + 11);
  }
  ctx.textAlign = "left";
}
// animacion de curacion: aura verde, cruces que suben y anillo de progreso con el botiquin encima
function drawHealFx(o) {
  const t = performance.now() / 1000, it = o.healIt || "medkit", pr = 1 - o.healT / useTime(it);
  ctx.save();
  ctx.globalAlpha = 0.25 + 0.15 * Math.sin(t * 6);
  ctx.fillStyle = "#5dff7a"; ctx.beginPath(); ctx.ellipse(o.x, o.y + 6, 22, 9, 0, 0, 7); ctx.fill();
  ctx.globalAlpha = 1; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "bold 16px sans-serif";
  for (let k = 0; k < 3; k++) {
    const ph = (t * 0.9 + k / 3) % 1;
    ctx.globalAlpha = 1 - ph; ctx.fillStyle = "#7dff8a";
    ctx.fillText("+", o.x + Math.sin(k * 2.1 + t * 2) * 14, o.y - 8 - ph * 42);
  }
  ctx.globalAlpha = 1;
  const cx = o.x, cy = o.y - 64;
  ctx.fillStyle = "#000c"; ctx.beginPath(); ctx.arc(cx, cy, 17, 0, 7); ctx.fill();
  ctx.strokeStyle = "#ffffff33"; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(cx, cy, 14, 0, 7); ctx.stroke();
  ctx.strokeStyle = "#7dff8a"; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(cx, cy, 14, -Math.PI / 2, -Math.PI / 2 + pr * Math.PI * 2); ctx.stroke();
  drawItemIcon(it, cx, cy, 16);
  ctx.restore();
}
function drawAmmoBox(w, cx, cy, s) {
  const k = s / 30;
  ctx.fillStyle = "#4a5a2a"; rr(cx - 13 * k, cy - 7 * k, 26 * k, 18 * k, 3 * k); ctx.fill();
  ctx.fillStyle = "#d8b04a"; for (let i = -1; i <= 1; i++) ctx.fillRect(cx + (i * 7 - 2) * k, cy - 12 * k, 4 * k, 7 * k);
  ctx.fillStyle = "#fff"; ctx.font = "bold " + Math.max(7, Math.round(9 * k)) + "px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(["AK", "9mm", "MP5", "12GA"][w], cx, cy + 3 * k);
}
function drawItemIcon(id, cx, cy, s) {
  if (id === "bomb") { const im = CS.bombImg, w = s * 0.95, h = w * (im.naturalHeight / (im.naturalWidth || 1) || 0.8); ctx.drawImage(im, cx - w / 2, cy - h / 2, w, h); return; }
  if (isAmmo(id)) drawAmmoBox(+id.slice(4), cx, cy, s);
  else if (id === "snickers") {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.35);
    ctx.fillStyle = "#4a2a14"; rr(-s / 2, -s / 5, s, s * 0.4, 3); ctx.fill();
    ctx.fillStyle = "#e8e2d6"; ctx.fillRect(-s * 0.36, -s * 0.13, s * 0.72, s * 0.26);
    ctx.fillStyle = "#1f3f9a"; ctx.font = "bold " + Math.max(5, Math.round(s * 0.17)) + "px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("SNICKERS", 0, 0, s * 0.68);
    ctx.restore();
  } else if (id === "apple") {
    ctx.fillStyle = "#c8261c"; ctx.beginPath(); ctx.arc(cx - s * 0.13, cy + s * 0.05, s * 0.27, 0, 7); ctx.arc(cx + s * 0.13, cy + s * 0.05, s * 0.27, 0, 7); ctx.fill();
    ctx.fillStyle = "#ff9a8a"; ctx.beginPath(); ctx.arc(cx - s * 0.2, cy - s * 0.05, s * 0.07, 0, 7); ctx.fill();
    ctx.fillStyle = "#5a3a1f"; ctx.fillRect(cx - 1, cy - s * 0.38, 2, s * 0.2);
    ctx.fillStyle = "#4a9a2a"; ctx.beginPath(); ctx.ellipse(cx + s * 0.13, cy - s * 0.3, s * 0.13, s * 0.07, -0.5, 0, 7); ctx.fill();
  } else if (id === "medkit") {
    if (medkitImg.complete && medkitImg.naturalWidth) {
      const k = s / Math.max(medkitImg.naturalWidth, medkitImg.naturalHeight), w = medkitImg.naturalWidth * k, h = medkitImg.naturalHeight * k;
      ctx.drawImage(medkitImg, cx - w / 2, cy - h / 2, w, h);
    } else { ctx.fillStyle = "#e8e8e8"; ctx.fillRect(cx - s / 2, cy - s / 3, s, s * 2 / 3); ctx.fillStyle = "#d33"; ctx.fillRect(cx - 2, cy - 8, 4, 16); ctx.fillRect(cx - 8, cy - 2, 16, 4); }
  } else if (id === "drone" || id === "fpv") {
    ctx.save(); ctx.translate(cx, cy); const k = s / 36;
    ctx.strokeStyle = "#1a1d1a"; ctx.lineWidth = 3 * k;
    ctx.beginPath(); ctx.moveTo(-13 * k, -8 * k); ctx.lineTo(13 * k, 8 * k); ctx.moveTo(13 * k, -8 * k); ctx.lineTo(-13 * k, 8 * k); ctx.stroke();
    for (const [rx, ry] of [[-13, -8], [13, -8], [-13, 8], [13, 8]]) { ctx.fillStyle = "rgba(200,220,255,0.55)"; ctx.beginPath(); ctx.arc(rx * k, ry * k, 7 * k, 0, 7); ctx.fill(); }
    ctx.fillStyle = "#2c322c"; rr(-7 * k, -5 * k, 14 * k, 10 * k, 3 * k); ctx.fill();
    ctx.fillStyle = "#e07a2a"; ctx.fillRect(-3 * k, -2 * k, 6 * k, 5 * k);
    ctx.restore();
  }
}

// ---- Inventario completo (se abre con la tecla de inventario; Esc o la misma tecla lo cierran) ----
let invOpen = null, invSel = -1;
function invLayout() {
  const PW = 290, PH = 390, px = Math.round(W / 2 - PW / 2), py = Math.round(H / 2 - PH / 2);
  const S = 48, G = 6, gx = px + (PW - (4 * S + 3 * G)) / 2, gy = py + 54, hy = py + 292, rects = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) rects.push({ i: 4 + r * 4 + c, x: gx + c * (S + G), y: gy + r * (S + G), w: S, h: S });
  for (let c = 0; c < 4; c++) rects.push({ i: c, x: gx + c * (S + G), y: hy, w: S, h: S });
  return { px, py, PW, PH, rects };
}
function toggleInv(f) {
  if (invOpen === f) { closeInv(); return; }
  if (!f || f.dead) return;
  invOpen = f; invSel = -1; mouse.down = false; for (const key in keys) keys[key] = false;
  if (document.pointerLockElement) document.exitPointerLock();
}
function closeInv() { invOpen = null; invSel = -1; lockMouse(); }
function invClick(ev) {
  const L = invLayout(), r = L.rects.find(inRect), f = invOpen;
  if (!r) return;
  if (ev.button === 2) { if (f.inv[r.i]) invDo(f, "drop", r.i); invSel = -1; return; }
  if (invSel < 0) { if (f.inv[r.i] && f.inv[r.i] !== "drone") invSel = r.i; }
  else { if (r.i !== invSel) invDo(f, "swap", invSel, r.i); invSel = -1; }
}
function drawPickup(p) {
  ctx.fillStyle = "#0004"; ctx.beginPath(); ctx.ellipse(p.x, p.y + 8, 16, 6, 0, 0, 7); ctx.fill();
  if (p.kind === "gun") {
    ctx.save(); ctx.translate(p.x - 12, p.y); ctx.strokeStyle = "#ffe27a66"; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(12, 6, 26, 10, 0, 0, 7); ctx.stroke(); drawGun(GUN_DRAW[p.w]); ctx.restore();
  } else if (p.kind === "ammo") drawAmmoBox(p.w, p.x, p.y - 3, 30);
  else if (FOOD[p.kind]) drawItemIcon(p.kind, p.x, p.y - 2, 26);
  else if (p.kind === "drone") drawItemIcon("fpv", p.x, p.y - 2, 30);
  else drawItemIcon("medkit", p.x, p.y - 6, 38);
}
function drawInventory() {
  const f = invOpen; if (!f) return;
  if (f.dead) { invOpen = null; return; }
  const th = themeOf(), L = invLayout();
  ctx.fillStyle = "rgba(0,0,0,0.55)"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = th.frame; rr(L.px, L.py, L.PW, L.PH, 16); ctx.fill();
  ctx.fillStyle = th.panel; rr(L.px + 6, L.py + 6, L.PW - 12, L.PH - 12, 12); ctx.fill();
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff"; ctx.font = "bold 16px sans-serif";
  ctx.fillText("INVENTORY" + (p2 ? (f === player ? " · P1" : " · P2") : "") + " · " + CHAR_NAMES[f.char], L.px + L.PW / 2, L.py + 28);
  let hover = null;
  for (const r of L.rects) {
    const on = r.i === invSel, hv = inRect(r), it = f.inv[r.i];
    ctx.fillStyle = th.slot; rr(r.x, r.y, r.w, r.h, 6); ctx.fill();
    ctx.strokeStyle = on ? "#ffe27a" : hv ? "#fff" : th.line; ctx.lineWidth = on ? 3 : 2; rr(r.x, r.y, r.w, r.h, 6); ctx.stroke();
    if (it) drawItemIcon(it, r.x + r.w / 2, r.y + r.h / 2, r.w - 12);
    if (hv && it) hover = it;
  }
  ctx.fillStyle = "#ffffffcc"; ctx.font = "bold 12px sans-serif"; ctx.fillText("HOTBAR  (keys 1-4)", L.px + L.PW / 2, L.py + 279);
  ctx.font = "12px sans-serif"; ctx.fillStyle = "#fff";
  if (hover) ctx.fillText(ITEM_NAMES[hover], L.px + L.PW / 2, L.py + 358);
  else if (typeof TouchUI !== "undefined" && TouchUI.on) { ctx.fillText("Tap a slot, then another to move it", L.px + L.PW / 2, L.py + 352); ctx.fillText("Tap outside = drop selected / close", L.px + L.PW / 2, L.py + 370); }
  else { ctx.fillText("Click a slot, then another to move it", L.px + L.PW / 2, L.py + 352); ctx.fillText("Right-click = drop · Esc / Tab = close", L.px + L.PW / 2, L.py + 370); }
}
function drawCenterText(lines, y0 = 190, step = 46) {
  ctx.fillStyle = "#000c"; ctx.fillRect(-OFFX, 0, RW, H);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  lines.forEach((l, i) => { ctx.font = l.font; ctx.fillStyle = l.color || "#fff"; ctx.fillText(l.text, W / 2, y0 + i * step); });
}

// Botones del menu de pausa
const BUTTONS = [
  { id: "resume", label: "Resume", x: 330, y: 190, w: 300, h: 56 },
  { id: "change", label: "Change character", x: 330, y: 256, w: 300, h: 56 },
  { id: "settings", label: "Settings", x: 330, y: 322, w: 300, h: 56 },
  { id: "quit", label: "Quit to title", x: 330, y: 388, w: 300, h: 56 },
];
// boton de la pantalla final: es la unica forma de salir
const EXIT_BTN = { x: 370, y: 440, w: 220, h: 56 };
function drawExitBtn() {
  const b = EXIT_BTN, hover = inRect(b);
  ctx.fillStyle = hover ? "#6a2a2a" : "#3a1a1a"; rr(b.x, b.y, b.w, b.h, 12); ctx.fill();
  ctx.strokeStyle = hover ? "#ffe27a" : "#b05a5a"; ctx.lineWidth = 3; rr(b.x, b.y, b.w, b.h, 12); ctx.stroke();
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff"; ctx.font = "bold 26px sans-serif"; ctx.fillText("EXIT", b.x + b.w / 2, b.y + b.h / 2);
}
// Pantalla de opciones
const SETTINGS_BTN = { label: "Settings", x: 800, y: 52, w: 140, h: 40 };   // boton en el menu principal
const MODE1_BTN = { label: "1 Player", x: 20, y: 52, w: 130, h: 40 };    // botones de modo: 1 jugador / 2 jugadores
const MODE2_BTN = { label: "2 Players", x: 160, y: 52, w: 140, h: 40 };
const ONLINE_BTN = { label: "Online", x: 20, y: 100, w: 280, h: 40 };   // debajo de 1P / 2P (asi no tapa el titulo)
function drawModeBtn(b, on) {
  const hover = inRect(b);
  ctx.fillStyle = on ? "#5a4a12" : hover ? "#2c4a2c" : "#1b2a1b"; rr(b.x, b.y, b.w, b.h, 12); ctx.fill();
  ctx.strokeStyle = on ? "#ffe27a" : hover ? "#bfae5a" : "#4a6a4a"; ctx.lineWidth = on ? 4 : 3; rr(b.x, b.y, b.w, b.h, 12); ctx.stroke();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = on ? "#ffe27a" : "#fff"; ctx.font = "bold 18px sans-serif"; ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2);
}
const CONTROLS_BTN = { label: "Controls (keybinds)", x: 330, y: 456, w: 300, h: 44 };
const THEME_RECTS = INV_THEMES.map((t, i) => ({ i, x: 280 + i * 104, y: 412, w: 92, h: 32 }));
const CTRL_RESET = { label: "Reset defaults", x: 190, y: 562, w: 260, h: 36 };
const CTRL_BACK = { label: "Back", x: 510, y: 562, w: 260, h: 36 };
const BIND_ROWS = {
  p1: [["up", "Move up"], ["down", "Move down"], ["left", "Move left"], ["right", "Move right"], ["reload", "Reload"], ["ability", "Ability (drone/medkit)"], ["medkit", "Use medkit"], ["inv", "Open inventory"], ["pickup", "Pick up item"], ["swap", "MP5 / fists"]],
  p2: [["up", "Move up"], ["down", "Move down"], ["left", "Move left"], ["right", "Move right"], ["aimUp", "Aim up"], ["aimDown", "Aim down"], ["aimLeft", "Aim left"], ["aimRight", "Aim right"], ["attack", "Attack"], ["reload", "Reload"], ["ability", "Ability (drone/medkit)"], ["medkit", "Use medkit"], ["inv", "Open inventory"], ["pickup", "Pick up item"], ["swap", "MP5 / fists"]],
};
let rebinding = null;   // { pl, act } mientras se espera una tecla
function bindRects() {
  const out = [];
  for (const [pl, cx] of [["p1", 40], ["p2", 500]]) BIND_ROWS[pl].forEach(([act, label], i) => out.push({ pl, act, label, lx: cx, x: cx + 235, y: 130 + i * 26, w: 150, h: 23 }));
  return out;
}
function assignKey(pl, act, k) {
  const m = binds[pl], old = m[act];
  for (const a in m) if (a !== act && m[a] === k) m[a] = old;   // si la tecla ya se usaba, se intercambian
  m[act] = k; saveBinds();
}
function drawControls() {
  drawCenterText([{ text: "CONTROLS", font: "bold 44px sans-serif", color: "#3ddc55" }], 44);
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "bold 22px sans-serif"; ctx.fillStyle = "#ffe27a";
  ctx.fillText("PLAYER 1", 40 + 195, 104); ctx.fillText("PLAYER 2", 500 + 195, 104);
  for (const r of bindRects()) {
    const wait = rebinding && rebinding.pl === r.pl && rebinding.act === r.act, hover = inRect(r);
    ctx.textAlign = "left"; ctx.fillStyle = "#fff"; ctx.font = "15px sans-serif"; ctx.fillText(r.label, r.lx, r.y + r.h / 2);
    ctx.fillStyle = wait ? "#5a4a12" : hover ? "#2c4a2c" : "#1b2a1b"; rr(r.x, r.y, r.w, r.h, 8); ctx.fill();
    ctx.strokeStyle = wait ? "#ffe27a" : hover ? "#bfae5a" : "#4a6a4a"; ctx.lineWidth = 2; rr(r.x, r.y, r.w, r.h, 8); ctx.stroke();
    ctx.textAlign = "center"; ctx.fillStyle = wait ? "#ffe27a" : "#fff"; ctx.font = "bold 15px sans-serif";
    ctx.fillText(wait ? "press a key..." : keyLabel(binds[r.pl][r.act]), r.x + r.w / 2, r.y + r.h / 2);
  }
  ctx.textAlign = "left"; ctx.fillStyle = "#bbb"; ctx.font = "14px sans-serif";
  ctx.fillText("Attack / aim: mouse (click)", 40, 130 + 10 * 26 + 14);
  ctx.textAlign = "center"; ctx.fillStyle = "#ccc";
  ctx.fillText("Click a box, then press the new key · Esc = cancel · a key already in use swaps with its owner · 1-4 = hotbar slots (P1)", W / 2, 548);
  drawButton(CTRL_RESET, 18); drawButton(CTRL_BACK, 18);
}
const DEVICE_BTN = { label: "", x: 280, y: 126, w: 400, h: 34 };   // jugar en PC o en movil
const canSwitchDevice = () => typeof TouchUI !== "undefined" && (settingsBack === "menu" || !p2);   // en una partida de 2 jugadores no
const NAME_BTN = { label: "", x: 280, y: 250, w: 400, h: 34 };
const BACK_BTN = { label: "Back", x: 330, y: 514, w: 300, h: 50 };
const FULL_BTN = { label: "", x: 720, y: 70, w: 220, h: 40 };
const AIM_BTN = { label: "", x: 20, y: 70, w: 220, h: 40 };   // guia de punteria en PC (en el movil sale siempre al apuntar)
const onPC = () => !(typeof TouchUI !== "undefined" && TouchUI.on);
const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
function toggleFullscreen() {
  const el = document.documentElement, enter = el.requestFullscreen || el.webkitRequestFullscreen;
  if (isFullscreen()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
  if (!enter) { const b = document.getElementById("installBtn"); if (b && b.onclick) b.onclick(); return; }   // iPhone: solo instalando el juego
  const p = enter.call(el);
  if (p) p.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock("landscape")).catch(() => {});
}
const SLIDERS = [
  { id: "volume", label: "Sound volume", min: 0, max: 100, x: 280, y: 215, w: 400 },
  { id: "sens", label: "Mouse sensitivity", min: 1, max: 100, x: 280, y: 345, w: 400 },
];
let settingsBack = "menu", dragSlider = null;
function drawButton(b, size = 24) {
  const hover = inRect(b);
  ctx.fillStyle = hover ? "#2c4a2c" : "#1b2a1b"; rr(b.x, b.y, b.w, b.h, 12); ctx.fill();
  ctx.strokeStyle = hover ? "#ffe27a" : "#4a6a4a"; ctx.lineWidth = 3; rr(b.x, b.y, b.w, b.h, 12); ctx.stroke();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff"; ctx.font = "bold " + size + "px sans-serif"; ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2);
}
function setSliderFromMouse(s) {
  const v = Math.round(s.min + Math.max(0, Math.min(1, (mouse.x - s.x) / s.w)) * (s.max - s.min));
  settings[s.id] = v;
  if (s.id === "volume") Sfx.setVolume(v);
}
function drawSettings() {
  drawCenterText([{ text: "SETTINGS", font: "bold 54px sans-serif", color: "#3ddc55" }], 90);
  if (onPC()) { AIM_BTN.label = "Aim line: " + (settings.aimLine !== false ? "ON" : "OFF"); drawButton(AIM_BTN, 18); }
  FULL_BTN.label = isFullscreen() ? "⛶ Exit full screen" : "⛶ Full screen"; drawButton(FULL_BTN, 18);
  if (canSwitchDevice()) { DEVICE_BTN.label = "Playing on: " + (TouchUI.on ? "PHONE / TABLET" : "COMPUTER") + "  ⇄"; drawButton(DEVICE_BTN, 18); }
  if (typeof Profile !== "undefined") { NAME_BTN.label = "Name: " + (Profile.name || "Player") + "  ✎"; drawButton(NAME_BTN, 18); }
  for (const s of SLIDERS) {
    const v = settings[s.id], f = (v - s.min) / (s.max - s.min);
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff"; ctx.font = "bold 24px sans-serif"; ctx.fillText(s.label, s.x, s.y - 30);
    ctx.textAlign = "right"; ctx.fillStyle = "#ffe27a"; ctx.fillText(String(v), s.x + s.w, s.y - 30);
    ctx.fillStyle = "#1b2a1b"; rr(s.x, s.y - 6, s.w, 12, 6); ctx.fill();
    ctx.fillStyle = "#3ddc55"; rr(s.x, s.y - 6, Math.max(12, s.w * f), 12, 6); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(s.x + s.w * f, s.y, 15, 0, 7); ctx.fill();
    ctx.strokeStyle = "#ffe27a"; ctx.lineWidth = 3; ctx.stroke();
  }
  ctx.textAlign = "center"; ctx.fillStyle = "#ccc"; ctx.font = "16px sans-serif";
  ctx.fillText("Volume 0-100 · Sensitivity 1-100 · drag the sliders · M = mute", W / 2, 372);
  ctx.textAlign = "left"; ctx.fillStyle = "#fff"; ctx.font = "bold 20px sans-serif"; ctx.fillText("Inventory color", 280, 398);
  for (const r of THEME_RECTS) {
    const t = INV_THEMES[r.i], on = settings.invTheme === r.i, hv = inRect(r);
    ctx.fillStyle = t.frame; rr(r.x, r.y, r.w, r.h, 8); ctx.fill();
    ctx.fillStyle = t.panel; rr(r.x + 4, r.y + 4, r.w - 8, r.h - 8, 5); ctx.fill();
    ctx.strokeStyle = on ? "#ffe27a" : hv ? "#fff" : "#00000088"; ctx.lineWidth = on ? 4 : 2; rr(r.x, r.y, r.w, r.h, 8); ctx.stroke();
    ctx.textAlign = "center"; ctx.fillStyle = "#fff"; ctx.font = "bold 13px sans-serif"; ctx.fillText(t.name, r.x + r.w / 2, r.y + r.h / 2);
  }
  ctx.textAlign = "center";
  drawButton(CONTROLS_BTN, 22);
  drawButton(BACK_BTN);
}
function inRect(c) { return mouse.x > c.x && mouse.x < c.x + c.w && mouse.y > c.y && mouse.y < c.y + c.h; }
const pauseButtons = () => BUTTONS;
function drawButtons() {
  const list = pauseButtons();
  list.forEach((b, i) => { b.y = 190 + i * 66; });
  for (const b of list) {
    const hover = inRect(b);
    ctx.fillStyle = hover ? "#2c4a2c" : "#1b2a1b"; rr(b.x, b.y, b.w, b.h, 12); ctx.fill();
    ctx.strokeStyle = hover ? "#ffe27a" : "#4a6a4a"; ctx.lineWidth = 3; rr(b.x, b.y, b.w, b.h, 12); ctx.stroke();
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff"; ctx.font = "bold 24px sans-serif"; ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2);
  }
  ctx.fillStyle = "#ccc"; ctx.font = "16px sans-serif"; ctx.fillText("Esc = resume", W / 2, 470);
}

// Cambiar de personaje en plena partida (mantiene ola, puntos y bajas)
function switchCharacter(id, f = player) {
  if (id === f.char) return;
  const ratio = f.hp / f.maxHp;
  f.char = id; if (f === player) selected = id; else if (f === p2) selected2 = id;
  f.maxHp = CHAR_STATS[id].hp;
  f.hp = Math.max(1, Math.round(f.maxHp * ratio));
  f.speed = CHAR_STATS[id].speed;
  f.swingT = 0; f.shotTimer = 0.3; f.drone = null; f.weaponIdx = weaponFor(id);
  resetGun(f); f.reloadT = 0; f.heat = 0; invFixChar(f);
  if (id === "medic" && !f.gotKits) { f.gotKits = true; for (let i = 0; i < MEDIC_KITS; i++) invAdd(f, "medkit"); }
  float(f.x, f.y - 45, CHAR_NAMES[id], "#ffe27a");
}

// Tarjetas de seleccion de personaje: fila 1 = J1, fila 2 (solo en 2 jugadores) = J2
const CARD_DEFS = [
  { id: "sergiy", name: "Sergiy", info: "AK-47: automatic rifle" },
  { id: "lopata", name: "Maksym", info: "Shovel: melee + block" },
  { id: "knife", name: "Ophthalmologist", info: "Knife: fast melee, 200 HP" },
  { id: "operator", name: "Drone Operator", info: "Pistol + 3 drones" },
  { id: "medic", name: "Medic", info: "Pistol + 3 medkits" },
  { id: "mp5", name: "Pozdnikov", info: "MP5-SD + fists" },
  { id: "uncle", name: "Uncle", info: "Shotgun" },
];
const CARDS = CARD_DEFS.map(d => Object.assign({ x: 0, y: 0, w: 132, h: 240 }, d));
const CARDS2 = CARD_DEFS.map(d => Object.assign({ x: 0, y: 0, w: 132, h: 130 }, d));
const READY_BTN = { label: "READY", x: 330, y: 545, w: 300, h: 50 };
function layoutCards(double) {
  CARDS.forEach((c, i) => { c.x = 6 + i * 136; c.y = double ? 288 : 290; c.h = double ? 112 : 240; });
  CARDS2.forEach((c, i) => { c.x = 6 + i * 136; c.y = 424; c.h = 112; });
  READY_BTN.y = double ? 550 : 545; READY_BTN.h = 50;
}
function drawCardChar(id, cx, cy, sc) {
  const o = { facing: 1, walk: 0, moving: false, scale: sc, flash: false };
  if (id === "sergiy") drawHuman(cx, cy, Object.assign(o, { angle: 0, gun: 5, kind: "player", pal: PAL_PLAYER }));
  else if (id === "uncle") drawHuman(cx, cy, Object.assign(o, { angle: 0.15, gun: 2, kind: "uncle", pal: PAL_UNCLE }));
  else if (id === "mp5") drawHuman(cx, cy, Object.assign(o, { angle: 0.15, gun: 8, kind: "raketa", pal: PAL_RAKETA }));
  else if (id === "medic") drawHuman(cx, cy, Object.assign(o, { angle: 0.2, gun: 0, kind: "medic", pal: PAL_MED }));
  else if (id === "operator") drawHuman(cx, cy, Object.assign(o, { angle: 0.35, gun: 7, kind: "operator", pal: PAL_OP }));
  else if (id === "knife") drawHuman(cx, cy, Object.assign(o, { angle: -0.5, gun: 6, kind: "knife", pal: PAL_KNIFE }));
  else drawHuman(cx, cy, Object.assign(o, { angle: -0.7, gun: 4, kind: "lopata", pal: PAL_LOPATA }));
}
function drawCardSet(set, sel) {
  for (const c of set) {
    const hover = inRect(c), on = c.id === sel, big = c.h > 200;
    ctx.fillStyle = on ? "#34542f" : hover ? "#2c4a2c" : "#1b2a1b"; rr(c.x, c.y, c.w, c.h, 14); ctx.fill();
    ctx.strokeStyle = on ? "#ffe27a" : hover ? "#bfae5a" : "#4a6a4a"; ctx.lineWidth = on ? 4 : 3; rr(c.x, c.y, c.w, c.h, 14); ctx.stroke();
    const cx = c.x + c.w / 2;
    ctx.save(); rr(c.x + 2, c.y + 2, c.w - 4, c.h - 4, 12); ctx.clip();   // el arma nunca sale de la tarjeta
    drawCardChar(c.id, cx - (big ? 12 : 6), c.y + (big ? 118 : 50), big ? 1.35 : 0.8);
    ctx.restore();
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff"; ctx.font = "bold " + (big ? (c.name.length > 10 ? 17 : 26) : (c.name.length > 10 ? 14 : 18)) + "px sans-serif";
    ctx.fillText(c.name, cx, c.y + c.h - (big ? 52 : 26), c.w - 10);
    ctx.fillStyle = "#bbb"; ctx.font = (big ? 12 : 10) + "px sans-serif"; ctx.fillText(c.info, cx, c.y + c.h - (big ? 24 : 10), c.w - 8);
  }
}
// pause = true: solo cambio de personaje del J1 en plena partida
function drawCards(pause) {
  layoutCards(pause ? !!p2 : twoPlayer);
  if (pause) {
    drawCardSet(CARDS, player.char);
    if (p2) {
      drawCardSet(CARDS2, p2.char);
      ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.font = "bold 13px monospace"; ctx.fillStyle = "#cfd8c4";
      ctx.fillText("PLAYER 1", 25, 277); ctx.fillText("PLAYER 2", 25, 412);
    }
    return;
  }
  drawCardSet(CARDS, selected);
  if (twoPlayer) {
    drawCardSet(CARDS2, selected2);
    ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.font = "bold 13px monospace"; ctx.fillStyle = "#cfd8c4";
    ctx.fillText("PLAYER 1", 25, 277);
    ctx.fillText("PLAYER 2", 25, 412);
  }
  drawButton(READY_BTN, twoPlayer ? 20 : 26);
}
const menuBg = new Image(); menuBg.src = "menu-bg.jpg";

// Menu principal con tema de guerra
function drawWarMenu(phase = "missions") {
  const t = performance.now() / 1000;
  if (menuBg.complete && menuBg.naturalWidth) {
    // la imagen es vertical: se escala para cubrir todo y se recorta el centro
    const s = Math.max(RW / menuBg.naturalWidth, H / menuBg.naturalHeight);
    const w = menuBg.naturalWidth * s, h = menuBg.naturalHeight * s;
    ctx.fillStyle = "#000"; ctx.fillRect(-OFFX, 0, RW, H);
    ctx.drawImage(menuBg, (RW - w) / 2 - OFFX, (H - h) / 2, w, h);
    ctx.fillStyle = "#00000066"; ctx.fillRect(-OFFX, 0, RW, H);   // oscurece un poco para leer el texto
  } else { ctx.fillStyle = "#0a1208"; ctx.fillRect(-OFFX, 0, RW, H); }
  // Franjas de peligro arriba y abajo (se mueven despacio)
  for (const y of [0, H - 18]) {
    ctx.save(); ctx.beginPath(); ctx.rect(-OFFX, y, RW, 18); ctx.clip();
    for (let x = -OFFX - 40 + ((t * 20) % 40); x < RW + 40; x += 40) {
      ctx.fillStyle = "#e6b800"; ctx.beginPath();
      ctx.moveTo(x, y + 18); ctx.lineTo(x + 20, y + 18); ctx.lineTo(x + 38, y); ctx.lineTo(x + 18, y); ctx.fill();
    }
    ctx.restore();
  }
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = "#8fa37a"; ctx.font = "bold 14px monospace";
  ctx.fillText("TOP SECRET  ·  FRONT LINE BRIEFING", W / 2, 38);
  // Titulo estilo plantilla militar
  ctx.font = "bold 76px Impact, 'Arial Black', sans-serif";
  ctx.fillStyle = "#000"; ctx.fillText("TRD", W / 2 + 4, 88);
  ctx.fillStyle = "#3ddc55"; ctx.fillText("TRD", W / 2, 84);
  ctx.fillStyle = "#e6b800"; ctx.font = "bold 22px monospace";
  ctx.fillText("★  OPERATION FIDI MIDI  ★", W / 2, 140);
  ctx.fillStyle = "#cfd8c4"; ctx.font = "bold 18px monospace";
  ctx.fillText(phase === "chars" ? (MISSIONS[mission] ? "MISSION " + MISSIONS[mission].n + " · " + MISSIONS[mission].title : mission === "creative" ? "CREATIVE · " + BIOMES[creativeMap].name : "FREE PLAY · RANDOM MAP") : "MISSION: hold the line, the Russians Z come when they please", W / 2, 176);
  ctx.fillStyle = "#8fa37a"; ctx.font = "14px monospace";
  ctx.fillText(phase === "missions" ? "Pick a mode (1 / 2 players), then choose your mission" : twoPlayer ? "Pick a soldier for each player, then press READY   ·   Esc = back" : (moveStr(b1) + " move  ·  mouse aim  ·  hold click to attack  ·  Esc pause"), W / 2, 204);
  // Linea tipo "sello"
  ctx.strokeStyle = "#4a6a4a"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(150, 228); ctx.lineTo(810, 228); ctx.stroke();
  ctx.fillStyle = "#ffe27a"; ctx.font = "bold 22px monospace";
  ctx.fillText(phase === "map" ? "[ SELECT THE MAP ]" : phase === "missions" ? "[ SELECT YOUR MISSION ]" : twoPlayer ? "[ SELECT YOUR SOLDIERS ]" : "[ SELECT YOUR SOLDIER ]", W / 2, 256);
}

function draw() {
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  ctx.save(); ctx.translate(-Math.round(cam.x), -Math.round(cam.y));   // a partir de aqui: coordenadas del mapa
  drawGround();
  if (typeof CS !== "undefined") CS.drawFloor();
  for (const p of pickups) {
    if (p.t < 3 && Math.floor(p.t * 6) % 2) continue;   // parpadea justo antes de desaparecer
    drawPickup(p);
  }
  for (const f of [player, p2]) {   // aviso: pulsa la tecla para coger lo mas cercano
    const p = f && !f.dead && nearestPickup(f);
    if (!p) continue;
    const lab = keyLabel(f === player ? b1.pickup : b2.pickup) + "  " + pickupName(p), by = p.y - 34 - (f === p2 ? 22 : 0);
    ctx.font = "bold 13px sans-serif"; const bw = ctx.measureText(lab).width + 16;
    ctx.fillStyle = "#000c"; rr(p.x - bw / 2, by - 11, bw, 22, 6); ctx.fill();
    ctx.strokeStyle = "#ffe27a"; ctx.lineWidth = 2; rr(p.x - bw / 2, by - 11, bw, 22, 6); ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(lab, p.x, by);
  }
  // Ordenar por profundidad (y) para que se tapen bien
  const actors = enemies.filter(e => e.vis !== false).map(e => ({ y: e.y, draw: () => drawEnemy(e) }));
  // arbustos y arboles: se dibujan segun su base; el arbusto que te esconde se pinta encima de ti
  for (const it of world.items) {
    const hider = it.bush ? fighters.find(f => f.bush && f.bush === it.bush) : null;
    actors.push({ y: hider ? hider.y + 0.5 : it.y, draw: () => ctx.drawImage(it.im, it.x - it.w / 2, it.y - it.h, it.w, it.h) });
  }
  for (const o of fighters) if (!o.dead && fighterShown(o)) actors.push({ y: o.y, draw: () => {
    if (o.hidden) ctx.globalAlpha = 0.5; drawFighter(o); ctx.globalAlpha = 1;
    const tag = o === player ? (typeof Profile !== "undefined" ? Profile.name : "") : online ? o.name : "";
    if (tag) {   // nombre sobre la cabeza
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "bold 12px sans-serif";
      ctx.fillStyle = "#000"; ctx.fillText(tag, o.x + 1, o.y - 49); ctx.fillStyle = o.col || "#fff"; ctx.fillText(tag, o.x, o.y - 50);
    }
  } });
  actors.sort((a, b) => a.y - b.y);
  for (const a of actors) a.draw();
  for (const o of fighters) if (o.healT > 0 && !o.dead) drawHealFx(o);
  for (const o of fighters) if (o.drone && (o === player || !isPvp() || isAlly(o, player) || anyViewerSees(o.drone.x, o.drone.y + 9))) drawDrone(o.drone);
  for (const d of edrones) if (anyViewerSees(d.x, d.y + 9)) drawDrone(d);
  for (const o of fighters) if (!o.dead && o.swingT > 0 && meleeNow(o)) {
    ctx.strokeStyle = "rgba(255,255,255," + (0.6 * o.swingT / SWING_TIME) + ")"; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(o.x, o.y - 9, meleeNow(o).range - 12, o.angle - meleeNow(o).arc, o.angle + meleeNow(o).arc); ctx.stroke();
  }
  for (const b of bullets) {
    if (isPvp() && !anyViewerSees(b.x, b.y + 9)) continue;
    ctx.fillStyle = b.color; ctx.beginPath(); ctx.arc(b.x, b.y, 3, 0, 7); ctx.fill();
  }
  for (const b of enemyBullets) {
    if (state === "play" && !anyViewerSees(b.x, b.y + 9)) continue;
    ctx.fillStyle = "#ff4d4d"; ctx.beginPath(); ctx.arc(b.x, b.y, 3.5, 0, 7); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(b.x, b.y, 1.5, 0, 7); ctx.fill();
  }
  for (const p of particles) { ctx.globalAlpha = Math.min(1, p.t * 2); ctx.fillStyle = p.color; ctx.fillRect(p.x - 2, p.y - 2, 4, 4); }
  ctx.globalAlpha = 1;
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "bold 16px sans-serif";
  for (const f of floaters) { ctx.globalAlpha = Math.min(1, f.t); ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y); }
  ctx.globalAlpha = 1;
  ctx.restore();   // vuelve a coordenadas de pantalla para el HUD
  if (state === "play" || state === "pause" || state === "over" || (online && state !== "menu" && state !== "online" && state !== "lobby")) drawFog();
  drawZone();
  if (typeof CS !== "undefined") { CS.drawOutside(); CS.drawBomb(); }
  drawHUD();
  ctx.restore();
  if (state === "play" && !(typeof TouchUI !== "undefined" && TouchUI.on)) drawCrosshair();
}
// ¿se dibuja este combatiente? (en versus, los rivales solo si estan dentro de mi circulo de vision y no escondidos)
function fighterShown(o) {
  if (!isPvp() || o === player || isAlly(o, player)) return true;
  if (isVersus() ? !RES_ALIVE(player) : !visionViewers().some(v => v.team === player.team)) return true;   // espectador
  return visionViewers().some(v => viewerSees(v, o.x, o.y) && (!o.hidden || Math.hypot(o.x - v.x, o.y - v.y) < 60));
}
// Niebla: lo que no ve ningun jugador queda oscuro (cada jugador tiene su propio cono)
const FOG_DIV = 3;   // la niebla se dibuja a 1/3 de resolucion: los bordes de las sombras salen suaves y es mas rapido
const fogCv = document.createElement("canvas"); fogCv.width = Math.ceil(W / FOG_DIV); fogCv.height = Math.ceil(H / FOG_DIV);   // media resolucion: es mas rapido y se ve suave sin desenfoque
const fogX = fogCv.getContext("2d");
function drawFog() {
  const V_RANGE = viewRange(), V_NEAR = V_RANGE;
  const cx = Math.round(cam.x), cy = Math.round(cam.y);
  fogX.setTransform(1 / FOG_DIV, 0, 0, 1 / FOG_DIV, 0, 0);
  fogX.globalCompositeOperation = "source-over";
  fogX.clearRect(0, 0, W, H);
  fogX.fillStyle = daytime ? "rgba(92,96,102,0.55)" : "rgba(4,7,14,0.88)"; fogX.fillRect(0, 0, W, H);
  fogX.globalCompositeOperation = "destination-out";
  for (const v of visionViewers()) {
    const ox = v.x - cx, oy = v.y - 9 - cy;
    const pts = visPoly(v.x, isCS() ? CS.eyeY(v.x, v.y) : v.y - 9, v.angle, V_HALF, V_RANGE, V_NEAR);
    const g = fogX.createRadialGradient(ox, oy, V_NEAR * 0.5, ox, oy, V_RANGE);
    g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(0.55, "rgba(0,0,0,1)"); g.addColorStop(0.8, "rgba(0,0,0,0.75)"); g.addColorStop(1, "rgba(0,0,0,0)");   // se desvanece hasta el borde, sin corte duro
    fogX.fillStyle = g; fogX.beginPath();
    pts.forEach((p, i) => i ? fogX.lineTo(p[0] - cx, p[1] - cy) : fogX.moveTo(p[0] - cx, p[1] - cy));
    fogX.closePath(); fogX.fill();
    if (v.drone) {   // el dron tambien ve (circulo a su alrededor)
      const dx = v.drone.x - cx, dy = v.drone.y - cy;
      const g2 = fogX.createRadialGradient(dx, dy, DRONE_SIGHT * 0.5, dx, dy, DRONE_SIGHT);
      g2.addColorStop(0, "rgba(0,0,0,1)"); g2.addColorStop(1, "rgba(0,0,0,0)");
      fogX.fillStyle = g2; fogX.beginPath(); fogX.arc(dx, dy, DRONE_SIGHT, 0, 7); fogX.fill();
    }
  }
  ctx.imageSmoothingEnabled = true; ctx.drawImage(fogCv, 0, 0, fogCv.width, fogCv.height, 0, 0, W, H);
}
function drawCrosshair() {
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(mouse.x, mouse.y, 9, 0, 7);
  ctx.moveTo(mouse.x - 15, mouse.y); ctx.lineTo(mouse.x - 5, mouse.y);
  ctx.moveTo(mouse.x + 5, mouse.y); ctx.lineTo(mouse.x + 15, mouse.y);
  ctx.moveTo(mouse.x, mouse.y - 15); ctx.lineTo(mouse.x, mouse.y - 5);
  ctx.moveTo(mouse.x, mouse.y + 5); ctx.lineTo(mouse.x, mouse.y + 15);
  ctx.stroke();
}

// ---------- Seleccion de mision (menu principal) ----------
const MISSION_CARDS = [
  ...Object.entries(MISSIONS).map(([id, m], i) => ({ id, x: 12 + i * 237, y: 275, w: 225, h: 290, title: "MISSION " + m.n, sub: m.sub, col: i ? "#ff8a5a" : "#3ddc55",
    lines: ["Map: " + m.mapName + (m.day ? " (day)" : " (night)"), "Kill " + m.kills + " Russians", "Survive " + (m.time / 60) + " minutes", "Medkits go to your inventory"] })),
  { id: "free", x: 486, y: 275, w: 225, h: 290, title: "FREE PLAY", sub: "Normal mode", col: "#ffe27a",
    lines: ["Random map", "Kill as many enemies as you can", "Survive as long as you can", "Change character any time"] },
  { id: "creative", x: 723, y: 275, w: 225, h: 290, title: "CREATIVE", sub: "Test range", col: "#7ad0ff",
    lines: ["Choose the map", "Try every weapon and food", "Enemies stand still", "Change character any time"] },
];
const MAP_BTNS = Object.keys(BIOMES).map((id, i) => ({ id, label: BIOMES[id].name, x: 50 + i * 220, y: 300, w: 200, h: 90 }));
const TIME_BTN = { label: "", x: 330, y: 430, w: 300, h: 54 };
function drawMapSelect() {
  for (const b of MAP_BTNS) drawButton(b, 26);
  TIME_BTN.label = "Time: " + (creativeDay ? "DAY" : "NIGHT");
  drawButton(TIME_BTN, 22);
  ctx.fillStyle = "#cfd8c4"; ctx.font = "bold 15px monospace"; ctx.textAlign = "center"; ctx.fillText("Pick day or night, then click a map", W / 2, 510);
  drawButton(CHAR_BACK, 18);
}
const CHAR_BACK = { label: "◀ Back", x: 20, y: 52, w: 130, h: 40 };
function drawMissionCards() {
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (const c of MISSION_CARDS) {
    const hover = inRect(c);
    ctx.fillStyle = hover ? "#2c4a2c" : "#1b2a1b"; rr(c.x, c.y, c.w, c.h, 16); ctx.fill();
    ctx.strokeStyle = hover ? c.col : "#4a6a4a"; ctx.lineWidth = hover ? 5 : 3; rr(c.x, c.y, c.w, c.h, 16); ctx.stroke();
    const cx = c.x + c.w / 2;
    ctx.fillStyle = c.col; ctx.font = "bold 38px Impact, sans-serif"; ctx.fillText(c.title, cx, c.y + 42, c.w - 20);
    ctx.fillStyle = "#fff"; ctx.font = "bold 22px sans-serif"; ctx.fillText(c.sub, cx, c.y + 86, c.w - 16);
    ctx.fillStyle = "#4a6a4a"; ctx.fillRect(c.x + 24, c.y + 108, c.w - 48, 2);
    ctx.fillStyle = "#cfd8c4"; ctx.font = "16px sans-serif";
    c.lines.forEach((l, i) => ctx.fillText(l, cx, c.y + 140 + i * 28, c.w - 16));
    ctx.fillStyle = hover ? c.col : "#8aa08a"; ctx.font = "bold 18px sans-serif"; ctx.fillText("▶ CLICK TO CHOOSE", cx, c.y + c.h - 26);
    if (typeof Profile !== "undefined") {
      const d = Profile.done(c.id);
      const t = d ? "✔ COMPLETED · " + fmtTime(d.time) + " · " + d.kills + " kills" : c.id === "free" && Profile.best ? "Best score: " + Profile.best : "";
      if (t) { ctx.fillStyle = d ? "#7dff8a" : "#ffe27a"; ctx.font = "bold 14px sans-serif"; ctx.fillText(t, cx, c.y + c.h - 52, c.w - 14); }
    }
  }
}

// ---------- Bucle ----------
let last = performance.now(), prevState = "";
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (state === "over" && prevState !== "over" && typeof Profile !== "undefined") Profile.record();
  prevState = state;
  if (state !== "play") invOpen = null;
  canvas.style.cursor = state === "play" && !invOpen ? "none" : "default";
  if (state !== "play" && document.pointerLockElement) document.exitPointerLock();
  // online: la partida sigue corriendo aunque abras pausa / ajustes (no se puede pausar a los demas)
  const live = state === "play" || (online && ["pause", "pausechar", "settings", "controls"].includes(state));
  if (typeof TouchUI !== "undefined") TouchUI.frame(dt);
  if (live) {
    if (online && online.role === "client") Net.clientUpdate(dt);
    else { if (!invOpen || online) update(dt); if (online) Net.hostTick(dt); }   // con el inventario abierto la partida se congela (menos online)
    draw();
    if (typeof TouchUI !== "undefined") TouchUI.draw();
    if (invOpen) drawInventory();
  }
  if (state !== "play") {
    if (!live) { if (player && !(state === "online" || state === "lobby")) draw(); else drawGround(); }
    const realW = W; W = BW; ctx.save(); ctx.translate(OFFX, 0);   // menus: centrados en el ancho base
    if (state === "online" || state === "lobby") {
      Net.drawScreen();
    } else if (state === "mapselect") {
      drawWarMenu("map");
      drawMapSelect();
    } else if (state === "charselect") {
      drawWarMenu("chars");
      drawCards(false);
      drawButton(CHAR_BACK, 18);
    } else if (state === "menu") {
      drawWarMenu("missions");
      drawMissionCards();
      drawButton(SETTINGS_BTN, 18);
      drawModeBtn(MODE1_BTN, !twoPlayer); drawModeBtn(MODE2_BTN, twoPlayer); drawModeBtn(ONLINE_BTN, false);
      Net.drawNotice();
    } else if (state === "settings") {
      drawSettings();
    } else if (state === "controls") {
      drawControls();
    } else if (state === "pause") {
      drawCenterText([{ text: "PAUSED", font: "bold 60px sans-serif", color: "#3ddc55" }], 110);
      drawButtons();
    } else if (state === "pausechar") {
      drawCenterText([
        { text: "Change character", font: "bold 44px sans-serif", color: "#3ddc55" },
        { text: "Your score and kills are kept · Esc = back", font: "16px sans-serif", color: "#ccc" },
      ], 70, 50);
      drawCards(true);
    } else if (online) { Net.drawOver(); }
    else drawCenterText([
      missionWon ? { text: "YOU WON", font: "bold 60px sans-serif", color: "#3ddc55" }
        : { text: "YOU DIED", font: "bold 60px sans-serif", color: "#ff5a5a" },
      { text: (typeof Profile !== "undefined" && Profile.name ? Profile.name + " · " : "") + "Time " + Math.floor(playTime / 60) + ":" + String(Math.floor(playTime % 60)).padStart(2, "0") + " · Kills " + kills + (MISSIONS[mission] ? "" : " · Score " + score), font: "bold 28px sans-serif" },
      { text: MISSIONS[mission] ? "" : "Best score: " + best, font: "20px sans-serif", color: "#ccc" },
    ]);
    if (state === "over" && !online) drawExitBtn();
    ctx.restore(); W = realW;
  }
  if (state === "over" && document.pointerLockElement) document.exitPointerLock();
  requestAnimationFrame(loop);
}

// ---------- Entrada ----------
// En partida el raton se "captura" (pointer lock) para poder aplicar la sensibilidad
function lockMouse() {
  if (typeof TouchUI !== "undefined" && TouchUI.on) return;   // en el movil no hay raton que capturar
  if (document.pointerLockElement === canvas) return;
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
}
let lockLostAt = 0;
document.addEventListener("pointerlockchange", () => {
  if (!document.pointerLockElement && state === "play" && !invOpen) {   // Esc libera el raton: pausar
    lockLostAt = performance.now();
    state = "pause"; mouse.down = false; for (const key in keys) keys[key] = false;
  }
});
function setMouse(ev) {
  const r = canvas.getBoundingClientRect();
  if (document.pointerLockElement === canvas) {
    const m = sensMult();
    mouse.x = Math.max(0, Math.min(W, mouse.x + (ev.movementX || 0) * (W / r.width) * m));
    mouse.y = Math.max(0, Math.min(H, mouse.y + (ev.movementY || 0) * (H / r.height) * m));
  } else {
    mouse.x = (ev.clientX - r.left) * (W / r.width) - (state === "play" ? 0 : OFFX);
    mouse.y = (ev.clientY - r.top) * (H / r.height);
  }
}
canvas.addEventListener("mousemove", ev => { setMouse(ev); if (dragSlider) setSliderFromMouse(dragSlider); });
canvas.addEventListener("mousedown", ev => {
  setMouse(ev);
  if (invOpen) { invClick(ev); return; }
  if (state === "over") { if (inRect(EXIT_BTN)) { if (online) Net.leave(); state = "menu"; } return; }
  if (state === "online" || state === "lobby") { Net.click(); return; }
  if (state === "settings") {
    const s = SLIDERS.find(s => Math.abs(mouse.x - (s.x + s.w / 2)) <= s.w / 2 + 16 && Math.abs(mouse.y - s.y) <= 24);
    if (s) { dragSlider = s; setSliderFromMouse(s); }
    else if (THEME_RECTS.find(inRect)) { settings.invTheme = THEME_RECTS.find(inRect).i; saveSettings(); }
    else if (inRect(FULL_BTN)) toggleFullscreen();
    else if (onPC() && inRect(AIM_BTN)) { settings.aimLine = settings.aimLine === false; saveSettings(); }
    else if (canSwitchDevice() && inRect(DEVICE_BTN)) TouchUI.choose(TouchUI.on ? "pc" : "phone");
    else if (typeof Profile !== "undefined" && inRect(NAME_BTN)) Profile.ask();
    else if (inRect(CONTROLS_BTN)) { saveSettings(); state = "controls"; rebinding = null; }
    else if (inRect(BACK_BTN)) { saveSettings(); state = settingsBack; }
    return;
  }
  if (state === "controls") {
    const r = bindRects().find(inRect);
    if (r) rebinding = { pl: r.pl, act: r.act };
    else if (inRect(CTRL_RESET)) { Object.assign(binds.p1, DEFAULT_BINDS.p1); Object.assign(binds.p2, DEFAULT_BINDS.p2); saveBinds(); rebinding = null; }
    else if (inRect(CTRL_BACK)) { saveBinds(); rebinding = null; state = "settings"; }
    else rebinding = null;
    return;
  }
  if (state === "pause") {
    const b = pauseButtons().find(inRect);
    if (b && b.id === "resume") { state = "play"; lockMouse(); }
    else if (b && b.id === "change") state = "pausechar";
    else if (b && b.id === "settings") { settingsBack = "pause"; state = "settings"; }
    else if (b && b.id === "quit") { if (online) Net.leave(); state = "menu"; }
    return;
  }
  if (state === "pausechar") {
    const c = CARDS.find(inRect);
    if (c) { if (online) Net.change(c.id); else switchCharacter(c.id, player); state = "play"; lockMouse(); return; }
    const c2 = p2 && CARDS2.find(inRect);
    if (c2) { switchCharacter(c2.id, p2); state = "play"; lockMouse(); }
    return;
  }
  if (state === "mapselect") {
    const m = MAP_BTNS.find(inRect);
    if (inRect(CHAR_BACK)) state = "menu";
    else if (inRect(TIME_BTN)) creativeDay = !creativeDay;
    else if (m) { creativeMap = m.id; state = "charselect"; }
    return;
  }
  if (state === "charselect") {   // elegir personaje(s) despues de elegir la mision
    if (inRect(CHAR_BACK)) { state = mission === "creative" ? "mapselect" : "menu"; return; }
    const c = CARDS.find(inRect);
    if (c) { selected = c.id; return; }
    const c2 = twoPlayer && CARDS2.find(inRect);
    if (c2) { selected2 = c2.id; return; }
    if (inRect(READY_BTN)) { if (typeof Profile !== "undefined") Profile.saveChars(); reset(); state = "play"; lockMouse(); }   // la partida empieza al pulsar READY
    return;
  }
  if (state === "menu") {
    if (inRect(SETTINGS_BTN)) { settingsBack = "menu"; state = "settings"; return; }
    if (inRect(MODE1_BTN)) { twoPlayer = false; return; }
    if (inRect(MODE2_BTN)) { twoPlayer = true; return; }
    if (inRect(ONLINE_BTN)) { Net.open(); return; }
    const mc = MISSION_CARDS.find(inRect);
    if (mc) { mission = mc.id; state = mission === "creative" ? "mapselect" : "charselect"; }   // elegir mision -> pantalla de personaje
    return;
  }
  lockMouse();
  mouse.down = true;
});
window.addEventListener("mouseup", () => {
  mouse.down = false;
  if (dragSlider) {
    const was = dragSlider; dragSlider = null; saveSettings();
    if (was.id === "volume") Sfx.rifle();   // sonido de prueba
  }
});
canvas.addEventListener("contextmenu", ev => ev.preventDefault());
window.addEventListener("keydown", ev => {
  const k = keyName(ev);
  if (rebinding) {   // esperando la nueva tecla
    ev.preventDefault();
    if (k !== "escape") assignKey(rebinding.pl, rebinding.act, k);
    rebinding = null; return;
  }
  if (state === "online" && Net.key(ev, k)) { ev.preventDefault(); return; }   // escribir el codigo de sala
  keys[k] = true;
  if (k === "escape") {
    if (invOpen) { closeInv(); return; }
    if (state === "online" || state === "lobby") { Net.back(); return; }
    if (state === "controls") { saveBinds(); state = "settings"; return; }
    if (state === "play") { state = "pause"; mouse.down = false; for (const key in keys) keys[key] = false; }
    else if (state === "pause") { if (performance.now() - lockLostAt > 250) { state = "play"; lockMouse(); } }
    else if (state === "pausechar") state = "pause";
    else if (state === "charselect") state = mission === "creative" ? "mapselect" : "menu";
    else if (state === "mapselect") state = "menu";
    else if (state === "settings") { saveSettings(); state = settingsBack; }
  }
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " ", "backspace", "tab"].includes(k)) ev.preventDefault();
  if (!ev.repeat && state === "play" && player) {   // botiquin, inventario y hotbar 1-4
    if (k === b1.inv) toggleInv(player);
    else if (p2 && k === b2.inv) toggleInv(p2);
    else if (!invOpen || online) {
      if (k === b1.swap) invDo(player, "fists");
      if (p2 && k === b2.swap) invDo(p2, "fists");
      if (k === b1.pickup) invDo(player, "pick");
      if (p2 && k === b2.pickup) invDo(p2, "pick");
      if (k === b1.medkit) invDo(player, "use", -1);
      if (p2 && k === b2.medkit) invDo(p2, "use", -1);
      if (/^[1-4]$/.test(k)) invDo(player, "use", +k - 1);
    }
  }
  if (!ev.repeat && k === "h" && state === "play" && mission === "creative" && !online) for (const f of fighters) f.hp = Math.max(1, f.hp - CREATIVE_HURT);
  // Habilidades: tecla del J2 y tecla del J1 (en solitario, Espacio tambien vale para el J1)
  if (!ev.repeat && online) { if (state === "play" && (k === b1.ability || k === " ")) Net.ability(); }
  else if (!ev.repeat) {
    if (p2 && k === b2.ability) special(p2);
    if (k === b1.ability || (!p2 && k === " ")) special(player);
  }
});
window.addEventListener("keyup", ev => { keys[keyName(ev)] = false; });

// Escalar el juego para llenar la ventana / pantalla completa (mantiene la proporcion)
function fitCanvas() {
  // Area que de verdad se ve. En la app instalada del movil algunas medidas salen mas altas que la pantalla
  // (se cortaba lo de abajo), asi que se usa la menor y el lienzo se coloca a mano.
  const vv = window.visualViewport, de = document.documentElement || {};
  const least = (...a) => Math.min(...a.filter(v => v > 0));
  const vw = least(window.innerWidth, vv && vv.width, de.clientWidth), vh = least(window.innerHeight, vv && vv.height, de.clientHeight);
  // el lienzo se ensancha segun la forma de la ventana (asi no quedan bandas negras a los lados)
  const nw = Math.max(BW, Math.min(1500, Math.round(H * vw / vh)));
  if (nw !== canvas.width) {
    canvas.width = nw; W = RW = nw; OFFX = Math.round((nw - BW) / 2);
    fogCv.width = Math.ceil(nw / FOG_DIV);
  }
  const sc = Math.min(vw / W, vh / H), cw = Math.floor(W * sc), ch = Math.floor(H * sc);
  canvas.style.position = "fixed";
  canvas.style.width = cw + "px";
  canvas.style.height = ch + "px";
  canvas.style.left = Math.round((vv ? vv.offsetLeft : 0) + (vw - cw) / 2) + "px";
  canvas.style.top = Math.round((vv ? vv.offsetTop : 0) + (vh - ch) / 2) + "px";
}
window.addEventListener("resize", fitCanvas);
if (window.visualViewport) { window.visualViewport.addEventListener("resize", fitCanvas); window.visualViewport.addEventListener("scroll", fitCanvas); }
if (typeof setInterval === "function") setInterval(fitCanvas, 500);   // al girar o abrir la app a veces las medidas llegan tarde
fitCanvas();

// arranca cuando todos los scripts (net.js) ya cargaron; si no, el primer fotograma podia fallar y congelar el juego
if (document.readyState === "complete") requestAnimationFrame(loop); else window.addEventListener("load", () => requestAnimationFrame(loop));

