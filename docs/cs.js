"use strict";
// TRD modo CS2: terroristas contra antiterroristas, plantar / desactivar la bomba, gana quien llegue a 8 rondas.
// Usa las variables globales de game.js. El anfitrion ejecuta las reglas; los clientes reciben el estado (net.js).
const CS = (() => {
  const MAP_W = 2576, MAP_H = 1449;   // el mundo coincide pixel a pixel con assets/cs_map.jpg
  const WIN = 8, SWAP_AFTER = 7, FREEZE = 5, ROUND = 115, BOMB = 40, PLANT = 3, DEFUSE = 5, END = 5;
  const SIDE_NAMES = ["TERRORISTS", "COUNTER-TERRORISTS"], SIDE_SHORT = ["T", "CT"], SIDE_COLORS = ["#ffab3d", "#5cb4ff"];
  const SITES = [{ name: "A", x: 1772, y: 372, r: 150 }, { name: "B", x: 1722, y: 1052, r: 140 }];
  const SPAWNS = [   // T: campamento de la izquierda; CT: patio de los vehiculos
    [[300, 600], [345, 640], [300, 680], [345, 720]],
    [[2185, 600], [2230, 660], [2185, 720], [2230, 780]],
  ];
  const img = src => { const i = new Image(); i.src = "assets/" + src; return i; };
  const mapImg = img("cs_map.jpg"), bombImg = img("cs_bomb.png"), kitImg = img("cs_kit.png");

  // ---------- paredes y obstaculos, trazados sobre el dibujo: [x0, y0, x1, y1] ----------
  const WALLS = [
    // edificio de arriba
    [607,107,1375,124], [607,124,623,272], [456,257,623,273], [456,273,473,397], [456,462,473,503], [670,173,739,182], [670,182,680,272], [739,124,750,272],
    [670,265,835,273], [872,265,942,273], [978,265,1095,273], [1130,265,1182,273], [892,124,903,265], [1025,124,1036,265], [1171,124,1182,286], [1171,340,1182,463],
    [1358,107,1375,283], [1358,332,1375,463], [1171,462,1375,480], [609,273,621,287], [609,327,621,350],
    [609,340,695,350], [735,340,813,350], [850,340,1000,350], [1070,340,1097,350], [1142,340,1171,350],
    [609,350,621,487], [757,350,768,487], [861,350,872,367], [861,402,872,487], [999,340,1070,503], [456,487,1000,503],
    // bloque central de arriba
    [1160,478,1563,503], [1375,402,1563,480], [1374,190,1563,207], [1545,145,1563,262], [1545,350,1563,590],
    // sitio A
    [1545,145,2000,161], [1984,145,2000,447], [1984,428,2072,447], [1545,575,1708,590], [1797,575,2005,612], [1983,527,2072,840], [1790,772,1990,840],
    // patio antiterrorista
    [2072,412,2343,427], [2322,412,2343,617], [2343,600,2483,617], [2468,600,2483,855], [2325,838,2483,855], [2325,855,2343,1058], [2072,1042,2343,1058],
    // habitacion pequena y jardin
    [1210,503,1226,690], [1402,503,1420,710], [1210,675,1270,690], [1316,675,1420,690], [1540,503,1563,612], [1563,590,1692,612], [1658,612,1692,660],
    [1658,750,1707,840], [1420,800,1707,840], [1402,785,1420,840],
    // centro
    [850,503,903,702], [1210,868,1420,915], [1345,915,1420,1062], [1325,988,1345,1062], [1405,800,1482,1017], [1420,1017,1482,1062], [1013,988,1270,1027],
    [1013,800,1081,870], [1045,870,1081,988], [1013,935,1045,1030], [1013,1027,1033,1245],
    // limite de abajo y sitio B
    [1255,1027,1270,1135], [1255,1120,1482,1135], [1465,1135,1482,1265], [1465,1250,2072,1266], [2057,838,2072,938], [2057,1018,2072,1083],
    [1957,1083,2072,1097], [1957,1083,1972,1125], [1957,1180,1972,1265], [2057,1083,2072,1265], [1957,1225,2072,1265],
    // pasillo de abajo y sala de las columnas
    [456,497,473,810], [456,897,473,962], [870,785,903,870], [830,818,870,962], [785,840,830,962], [740,865,785,962], [700,885,740,962], [640,898,700,962], [590,912,640,962], [550,930,590,962],
    [550,945,806,962], [806,962,903,1083], [872,935,903,962], [456,945,500,962], [456,962,473,1370], [456,1353,822,1370], [806,1083,822,1130], [806,1185,822,1370], [822,1228,1033,1245],
    // restos de muro: borde izquierdo del foso, esquinas y pilastras
    [473,503,500,752], [1070,478,1085,503], [1692,590,1708,612], [2000,408,2072,428],
    [566,962,586,990], [694,962,714,990], [566,1327,586,1353], [694,1327,714,1353], [473,1072,488,1092], [473,1225,488,1245], [791,1072,806,1092], [791,1225,806,1245],
    // valla del campamento terrorista
    [95,345,456,358], [95,345,110,962], [95,950,473,962],
    // tiendas, sacos, cajas y vehiculos (tambien cubren)
    [135,425,245,525], [122,662,213,745], [135,805,245,900], [115,572,228,598], [365,515,400,585], [388,508,452,535], [362,700,392,780], [385,765,455,795],
    [415,543,450,625], [415,710,448,743], [325,365,362,398], [263,915,350,948], [478,333,508,368], [575,388,603,420],
    [975,600,1062,668], [1212,800,1326,866], [1082,820,1116,890], [1430,210,1532,245],
    [1652,254,1688,290], [1853,254,1890,290], [1706,306,1741,342], [1805,306,1840,342], [1706,396,1741,432], [1805,396,1840,432], [1652,450,1688,486], [1853,450,1890,486],
    [1890,178,1975,232], [1578,482,1638,562], [1572,170,1615,213], [1952,338,1982,415], [1845,540,1925,575],
    [2250,465,2310,610], [2250,880,2310,1025], [2397,622,2462,720], [2382,752,2460,828], [2125,610,2150,700], [2125,745,2150,845], [2080,825,2130,850],
    [1578,920,1675,955], [1578,955,1610,990], [1770,933,1870,965], [1835,965,1870,1045], [1572,1062,1610,1155], [1610,1122,1670,1155], [1750,1133,1803,1183],
    [1918,842,1965,930], [1815,842,1855,872], [1518,1215,1585,1248],
    // muebles
    [1250,335,1292,402], [1255,237,1357,275], [1228,432,1322,462], [1808,748,1875,775], [1815,612,1982,645], [1955,645,1982,748],
  ];
  const ROUNDS_OBJ = [   // columnas y sacos en diagonal: [x, y, radio]
    [575,1083,15], [703,1083,15], [575,1233,15], [703,1233,15],
    [690,745,13], [712,736,13], [734,727,13], [756,718,13], [778,709,13], [792,704,11],
    [714,856,13], [736,847,13], [758,838,13], [780,829,13], [800,821,13],
  ];
  const PIT = [[500,503,852,668], [500,668,765,690], [500,690,720,715], [500,715,670,735], [500,735,600,752]];   // foso: no se puede pasar, pero se ve y se dispara por encima

  let st = null;          // estado de la partida (null fuera del modo CS2)
  let day = true;         // eleccion del anfitrion en la sala
  const on = () => !!(online && online.mode === "cs") && !!st;
  const sideOf = team => st && st.swapped ? 1 - team : team;
  const carrier = () => st.bomb.state === "carried" ? fighters.find(f => f.id === st.bomb.id) : null;
  const siteAt = (x, y) => SITES.find(s => Math.hypot(x - s.x, y - s.y) <= s.r);
  const frozen = () => on() && st.phase === "freeze";
  const busy = f => on() && (st.phase === "freeze" || st.who === f.id);

  // ---------- mundo (anfitrion y clientes) ----------
  function buildMap() {
    WW = MAP_W; WH = MAP_H;
    const solids = WALLS.map(([x0, y0, x1, y1]) => ({ x0, y0, x1, y1 }));
    for (const [cx, cy, r] of ROUNDS_OBJ) solids.push({ circle: true, cx, cy, r });
    for (const [x0, y0, x1, y1] of PIT) solids.push({ x0, y0, x1, y1, low: true });
    world = { items: [], solids, bushes: [] };
    biome = { name: "CS2 · DESERT", outside: "#e8c98a" }; biomeId = "desert"; biomeBanner = 3;
    groundCv = mapImg; medkitImg = getImg(BIOMES.desert.med);
  }

  // ---------- fuera del mapa ----------
  const CELL = 4;
  let outCv = null;
  // lo que se puede alcanzar desde la esquina sin cruzar ninguna pared es "fuera"
  function outsideGrid() {
    const gw = Math.ceil(MAP_W / CELL), gh = Math.ceil(MAP_H / CELL), wall = new Uint8Array(gw * gh), out = new Uint8Array(gw * gh);
    for (const [x0, y0, x1, y1] of WALLS)   // con 4 px de margen para tapar rendijas entre rectangulos
      for (let j = Math.max(0, Math.floor((y0 - 4) / CELL)); j <= Math.min(gh - 1, Math.floor((y1 + 4) / CELL)); j++)
        for (let i = Math.max(0, Math.floor((x0 - 4) / CELL)); i <= Math.min(gw - 1, Math.floor((x1 + 4) / CELL)); i++) wall[j * gw + i] = 1;
    const stack = [0]; out[0] = 1;
    const go = k => { if (!out[k] && !wall[k]) { out[k] = 1; stack.push(k); } };
    while (stack.length) {
      const k = stack.pop(), i = k % gw;
      if (i) go(k - 1); if (i < gw - 1) go(k + 1); if (k >= gw) go(k - gw); if (k < gw * (gh - 1)) go(k + gw);
    }
    // devolver el margen: el gris llega justo hasta la cara exterior de la pared
    const full = out.slice();
    for (let k = 0; k < out.length; k++) if (out[k]) { const i = k % gw, j = (k - i) / gw; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) if (i + a >= 0 && i + a < gw && j + b >= 0 && j + b < gh) full[(j + b) * gw + i + a] = 1; }
    return { gw, gh, out: full };
  }
  function makeOutside() {
    const { gw, gh, out } = outsideGrid();
    const c = document.createElement("canvas"); c.width = gw; c.height = gh;
    const x = c.getContext("2d");
    x.fillStyle = "rgba(78,80,86,0.86)";
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) if (out[j * gw + i]) { let e = i; while (e + 1 < gw && out[j * gw + e + 1]) e++; x.fillRect(i, j, e - i + 1, 1); i = e; }
    return c;
  }
  function drawOutside() {   // en coordenadas de pantalla
    if (!on()) return;
    if (!outCv) outCv = makeOutside();
    ctx.drawImage(outCv, -Math.round(cam.x), -Math.round(cam.y), outCv.width * CELL, outCv.height * CELL);
  }
  // altura desde la que se mira: pegado a una pared los "ojos" quedaban dentro de ella y se veia al otro lado
  const eyeY = (x, y) => on() && [-12, -9, -6].some(d => pointSolid(x, y + d)) ? y : y - 9;

  // ---------- la bomba ocupa un hueco del inventario de quien la lleva ----------
  function syncBomb() {
    for (const f of fighters) {
      const has = f.inv.indexOf("bomb"), should = st.bomb.state === "carried" && st.bomb.id === f.id && !f.dead;
      if (should && has < 0) {
        let i = f.inv.findIndex(x => !x);
        if (i < 0) i = INV_SIZE - 1;
        f.inv[i] = "bomb";
      } else if (!should && has >= 0) f.inv[has] = null;
    }
  }

  // ---------- rondas (anfitrion) ----------
  function start() {
    buildMap(); daytime = day;
    st = { score: [0, 0], round: 0, swapped: false, phase: "freeze", t: FREEZE, bomb: { state: "none", x: 0, y: 0, id: -1 }, who: -1, prog: 0, msg: "", win: -1 };
    newRound();
  }
  function newRound() {
    st.round++;
    const swap = st.round > SWAP_AFTER;   // cambio de lado a mitad
    st.msg = swap && !st.swapped ? "SIDES SWAPPED" : ""; st.swapped = swap;
    st.phase = "freeze"; st.t = FREEZE; st.who = -1; st.prog = 0;
    bullets = []; pickups = []; particles = []; floaters = [];
    const used = [0, 0];
    for (const f of fighters) {
      const side = sideOf(f.team), p = SPAWNS[side][used[side]++ % 4];
      f.x = p[0]; f.y = p[1]; f.col = SIDE_COLORS[side];
      if (f.nextChar) {   // cambio de personaje pedido en la ronda anterior
        f.char = f.nextChar; f.nextChar = null; const s = CHAR_STATS[f.char]; f.maxHp = s.hp; f.speed = s.speed; f.weaponIdx = weaponFor(f.char);
        if (f === player) selected = f.char;
      }
      f.dead = false; f.hp = f.maxHp; f.hurt = 0; f.drone = null; f.drones = DRONES_TOTAL; f.healT = 0; f.cd = 0; f.lastHitBy = null;
      f.inv = invStart(f.char); resetGun(f); f.reloadT = 0; f.heat = 0; f.shotTimer = 0.3; f.swingT = 0; f.angle = side ? Math.PI : 0;
    }
    const ts = fighters.filter(f => sideOf(f.team) === 0), c = ts[Math.floor(Math.random() * ts.length)];
    st.bomb = c ? { state: "carried", id: c.id, x: c.x, y: c.y } : { state: "none", id: -1, x: 0, y: 0 };
    syncBomb();
    mouse.down = false;
  }
  function endRound(side, why) {
    st.phase = "end"; st.t = END; st.who = -1; st.prog = 0; st.win = side;
    const team = st.swapped ? 1 - side : side;   // lado ganador -> equipo (escuadra)
    st.score[team]++;
    st.msg = SIDE_NAMES[side] + " WIN · " + why;
    if (st.score[team] >= WIN) { winTeam = team; state = "over"; }
  }
  // ¿esta f manteniendo la tecla de plantar / desactivar, quieto?
  const holding = f => {
    const inp = f.remote ? f.inp || {} : null;
    const use = inp ? !!inp.u : !!keys[b1.pickup];
    const still = inp ? !inp.mv : !(keys[b1.left] || keys[b1.right] || keys[b1.up] || keys[b1.down] || keys.arrowleft || keys.arrowright || keys.arrowup || keys.arrowdown);
    return use && still && !f.dead && !f.drone;
  };
  function canAct(f) {
    if (!st || f.dead) return null;
    const side = sideOf(f.team);
    if (st.phase === "live" && side === 0 && st.bomb.state === "carried" && st.bomb.id === f.id && siteAt(f.x, f.y)) return "PLANT";
    if (st.phase === "planted" && side === 1 && Math.hypot(f.x - st.bomb.x, f.y - st.bomb.y) < 55) return "DEFUSE";
    return null;
  }
  function update(dt) {
    if (!st) return;
    step(dt);
    if (st) syncBomb();
  }
  function step(dt) {
    // un equipo se quedo sin jugadores: gana el otro
    for (const team of [0, 1]) if (!fighters.some(f => f.team === team)) { winTeam = 1 - team; state = "over"; return; }
    st.t -= dt;
    if (st.phase === "freeze") { if (st.t <= 0) { st.phase = "live"; st.t = ROUND; st.msg = ""; } return; }
    if (st.phase === "end") { if (st.t <= 0) newRound(); return; }

    const b = st.bomb;
    if (b.state === "carried") {
      const c = carrier();
      if (!c || c.dead) { b.state = "dropped"; if (c) { b.x = c.x; b.y = c.y; } float(b.x, b.y - 30, "Bomb dropped!", "#ffab3d"); }
      else { b.x = c.x; b.y = c.y; }
    } else if (b.state === "dropped") {
      const f = fighters.find(o => !o.dead && sideOf(o.team) === 0 && Math.hypot(o.x - b.x, o.y - b.y) < 34);
      if (f) { b.state = "carried"; b.id = f.id; float(f.x, f.y - 45, "Got the bomb", "#ffab3d"); }
    }

    // plantar / desactivar: mantener la tecla sin moverse
    let actor = st.who >= 0 ? fighters.find(f => f.id === st.who) : null;
    if (actor && !(canAct(actor) && holding(actor))) { actor = null; st.who = -1; st.prog = 0; }
    if (!actor) { actor = fighters.find(f => canAct(f) && holding(f)); if (actor) { st.who = actor.id; st.prog = 0; Sfx.reload(); } }
    if (actor) {
      const planting = st.phase === "live";
      st.prog += dt / (planting ? PLANT : DEFUSE);
      if (st.prog >= 1) {
        if (planting) {
          b.state = "planted"; b.x = actor.x; b.y = actor.y; b.id = -1; st.phase = "planted"; st.t = BOMB; st.who = -1; st.prog = 0;
          float(b.x, b.y - 45, "BOMB PLANTED at " + siteAt(b.x, b.y).name, "#ff6a5a"); Sfx.clang();
        } else { float(b.x, b.y - 45, "BOMB DEFUSED", "#7dff8a"); b.state = "none"; return endRound(1, "bomb defused"); }
      }
    }

    const alive = side => fighters.some(f => !f.dead && sideOf(f.team) === side);
    if (st.phase === "planted") {
      if (st.t <= 0) {
        for (const c of ["#ffb347", "#ff6a2a", "#555"]) puff(b.x, b.y, c, 40);
        shake = 20; Sfx.boom(); b.state = "none";
        for (const f of fighters) if (!f.dead && Math.hypot(f.x - b.x, f.y - b.y) < 330) f.hp = 0;
        return endRound(0, "bomb exploded");
      }
      if (!alive(1)) return endRound(0, "all CT eliminated");
      // como en CS2: con la bomba puesta no basta con eliminar a los terroristas, hay que desactivarla
    } else {
      if (!alive(0)) return endRound(1, "all terrorists eliminated");
      if (!alive(1)) return endRound(0, "all CT eliminated");
      if (st.t <= 0) return endRound(1, "time is up");
    }
  }

  // ---------- red ----------
  const snap = () => st && { s: st.score, n: st.round, w: st.swapped ? 1 : 0, p: st.phase, t: +st.t.toFixed(1), b: [st.bomb.state, Math.round(st.bomb.x), Math.round(st.bomb.y), st.bomb.id], who: st.who, g: +st.prog.toFixed(2), m: st.msg, d: day ? 1 : 0 };
  function apply(m) {
    if (!m) return;
    if (!st) st = {};
    const newR = st.round !== m.n;
    if (st.phase === "planted" && m.p === "end" && /exploded/.test(m.m)) { for (const c of ["#ffb347", "#ff6a2a", "#555"]) puff(st.bomb.x, st.bomb.y, c, 40); shake = 20; }
    Object.assign(st, { score: m.s, round: m.n, swapped: !!m.w, phase: m.p, t: m.t, bomb: { state: m.b[0], x: m.b[1], y: m.b[2], id: m.b[3] }, who: m.who, prog: m.g, msg: m.m });
    for (const f of fighters) f.col = SIDE_COLORS[sideOf(f.team)];
    return newR;
  }
  function clientStart(m) {
    buildMap(); daytime = !!m.d; st = { round: m.n }; apply(m);
  }
  const stop = () => { st = null; };
  const round = () => st ? st.round : 0;

  // ---------- dibujo ----------
  const label = (t, x, y, font, color, align = "center") => {
    ctx.textAlign = align; ctx.textBaseline = "middle"; ctx.font = font;
    ctx.fillStyle = "#000"; ctx.fillText(t, x + 1.5, y + 1.5); ctx.fillStyle = color; ctx.fillText(t, x, y);
  };
  function drawBombAt(x, y, w) {
    if (bombImg.complete && bombImg.naturalWidth) { const h = w * bombImg.naturalHeight / bombImg.naturalWidth; ctx.drawImage(bombImg, x - w / 2, y - h / 2, w, h); }
    else { ctx.fillStyle = "#c9a05a"; ctx.fillRect(x - w / 2, y - w / 3, w, w * 0.66); }
  }
  // en el suelo (coordenadas del mapa): sitios, circulo de equipo bajo los pies y bomba caida / puesta
  function drawFloor() {
    if (!on()) return;
    for (const s of SITES) {
      ctx.strokeStyle = "rgba(220,60,40,.7)"; ctx.lineWidth = 4; ctx.setLineDash([14, 10]);
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 0.55; label(s.name, s.x, s.y, "bold 90px Impact, sans-serif", "#c8321f"); ctx.globalAlpha = 1;
    }
    for (const f of fighters) if (!f.dead && fighterShown(f)) {
      ctx.strokeStyle = SIDE_COLORS[sideOf(f.team)]; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(f.x, f.y + 6, 17, 8, 0, 0, 7); ctx.stroke();
    }
  }
  function drawBomb() {   // por encima de la niebla: la bomba puesta se ve siempre
    if (!on()) return;
    const b = st.bomb, x = b.x - Math.round(cam.x), y = b.y - Math.round(cam.y);
    const tSide = player && sideOf(player.team) === 0;
    if (b.state === "planted") {
      drawBombAt(x, y, 46);
      if (Math.floor(st.t * (st.t < 10 ? 6 : 2)) % 2) { ctx.fillStyle = "#ff3a2a"; ctx.beginPath(); ctx.arc(x, y - 16, 6, 0, 7); ctx.fill(); }
    } else if (b.state === "dropped" && (tSide || anyViewerSees(b.x, b.y + 9))) drawBombAt(x, y, 38);
  }
  function drawRadar() {
    const w = 190, k = w / MAP_W, h = MAP_H * k, x = 10, y = 30;
    ctx.globalAlpha = 0.85; if (mapImg.complete && mapImg.naturalWidth) ctx.drawImage(mapImg, x, y, w, h); ctx.globalAlpha = 1;
    ctx.strokeStyle = "#000"; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h);
    for (const s of SITES) label(s.name, x + s.x * k, y + s.y * k, "bold 13px sans-serif", "#ff5a4a");
    for (const f of fighters) if (!f.dead && player && f.team === player.team) {
      ctx.fillStyle = f === player ? "#fff" : SIDE_COLORS[sideOf(f.team)]; ctx.beginPath(); ctx.arc(x + f.x * k, y + f.y * k, 3.5, 0, 7); ctx.fill();
    }
    const b = st.bomb;
    if (b.state === "planted" || (player && sideOf(player.team) === 0 && b.state !== "none")) { ctx.fillStyle = "#ff2a1a"; ctx.fillRect(x + b.x * k - 3, y + b.y * k - 3, 7, 7); }
  }
  const clock = t => { t = Math.max(0, Math.ceil(t)); return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"); };
  function drawHUD() {
    if (!st || !player) return;
    const side = sideOf(player.team);
    drawRadar();
    const tTeam = st.swapped ? 1 : 0;
    label("T  " + st.score[tTeam], W / 2 - 75, 18, "bold 24px sans-serif", SIDE_COLORS[0]);
    label(st.score[1 - tTeam] + "  CT", W / 2 + 75, 18, "bold 24px sans-serif", SIDE_COLORS[1]);
    label(st.phase === "end" ? "-" : clock(st.t), W / 2, 18, "bold 26px sans-serif", st.phase === "planted" ? "#ff5a4a" : "#fff");
    label("Round " + st.round + " · first to " + WIN, W / 2, 40, "12px sans-serif", "#ddd");
    label("You are " + SIDE_NAMES[side], W / 2, 76, "bold 15px sans-serif", SIDE_COLORS[side]);
    if (st.phase === "freeze") label((st.msg ? st.msg + " · " : "") + "Get ready: " + Math.ceil(st.t), W / 2, 130, "bold 30px Impact, sans-serif", "#ffe27a");
    if (st.phase === "end") label(st.msg, W / 2, 130, "bold 34px Impact, sans-serif", SIDE_COLORS[/^TERR/.test(st.msg) ? 0 : 1]);
    if (st.phase === "planted") label("BOMB PLANTED", W / 2, 97, "bold 18px sans-serif", "#ff5a4a");
    if (player.dead) label("YOU ARE OUT · back next round", W / 2, 165, "bold 20px sans-serif", "#ff9c9c");
    // que llevas: la bomba (T) o el kit de desactivar (CT)
    const has = side === 1 ? kitImg : null;
    if (has && !player.dead && has.complete && has.naturalWidth) {
      const iw = 54, ih = iw * has.naturalHeight / has.naturalWidth, x = W - iw - 14, y = 440;
      ctx.fillStyle = "#000a"; ctx.fillRect(x - 6, y - 6, iw + 12, ih + 12); ctx.drawImage(has, x, y, iw, ih);
    }
    const act = canAct(player), key = typeof TouchUI !== "undefined" && TouchUI.on ? act : keyLabel(b1.pickup);
    if (st.who >= 0 && (st.who === player.id || fighters.some(f => f.id === st.who && f.team === player.team))) {
      const planting = st.phase === "live";
      ctx.fillStyle = "#000c"; ctx.fillRect(W / 2 - 122, 420, 244, 28);
      ctx.fillStyle = planting ? SIDE_COLORS[0] : SIDE_COLORS[1]; ctx.fillRect(W / 2 - 119, 423, 238 * Math.min(1, st.prog), 22);
      label(planting ? "PLANTING..." : "DEFUSING...", W / 2, 434, "bold 14px sans-serif", "#fff");
    } else if (act) label("Hold " + key + " to " + act + " (don't move)", W / 2, 434, "bold 18px sans-serif", "#ffe27a");
  }
  function drawOver() {
    const mine = player && player.team === winTeam, tTeam = st && st.swapped ? 1 : 0;
    label(mine ? "VICTORY!" : "DEFEAT", W / 2, 80, "bold 60px sans-serif", mine ? "#3ddc55" : "#ff5a5a");
    if (st) label("T  " + st.score[tTeam] + "  :  " + st.score[1 - tTeam] + "  CT", W / 2, 140, "bold 30px sans-serif", "#fff");
    const rows = fighters.slice().sort((a, b) => (b.team === winTeam) - (a.team === winTeam) || (b.kills || 0) - (a.kills || 0));
    rows.forEach((o, i) => label(SIDE_SHORT[sideOf(o.team)] + " · " + o.name + (o === player ? " (you)" : "") + " · " + (CHAR_NAMES[o.char] || "") + "  ·  " + (o.kills || 0) + " kills / " + (o.deaths || 0) + " deaths", W / 2, 190 + i * 28, "bold 19px sans-serif", o.col || "#fff"));
    drawExitBtn();
  }

  return { get day() { return day; }, set day(v) { day = v; }, get st() { return st; }, on, frozen, busy, canAct, start, update, snap, apply, clientStart, stop, round, sideOf, drawOutside, outsideGrid, eyeY, bombImg, syncBomb, drawFloor, drawBomb, drawHUD, drawOver, SIDE_SHORT, SIDE_COLORS, SITES, SPAWNS, MAP_W, MAP_H, WALLS };
})();
