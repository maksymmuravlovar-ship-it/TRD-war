// Controles tactiles para el movil y pantalla "PC o movil". Usa las variables globales de game.js / net.js.
const TouchUI = (() => {
  const web = location.protocol.startsWith("http") && !/Electron/i.test(navigator.userAgent);
  const looksPhone = matchMedia("(pointer: coarse)").matches || /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
  const R = 70;                       // radio de los joysticks
  const move = { id: null, dx: 0, dy: 0, ox: 0, oy: 0 };
  const aim = { id: null, dx: 0, dy: 0, ox: 0, oy: 0, dragged: false };
  const held = new Map();             // dedo -> boton que mantiene pulsado
  let on = false, tapFire = 0, angle = 0, moving = false;

  // ---------- eleccion del dispositivo ----------
  const css = document.createElement("style");
  css.textContent = `.tOver{position:fixed;inset:0;z-index:20;display:none;flex-direction:column;gap:18px;align-items:center;justify-content:center;background:#111e;color:#fff;font:bold 24px sans-serif;text-align:center}
    .tOver button{width:260px;padding:18px;font:bold 22px sans-serif;color:#fff;background:#1b2a1b;border:3px solid #4a6a4a;border-radius:14px;cursor:pointer}
    .tOver button.sel{border-color:#ffe27a}
    .tSmall{position:fixed;left:8px;bottom:8px;z-index:12;display:none;padding:8px 14px;font:bold 14px sans-serif;color:#fff;background:#1b2a1bdd;border:2px solid #4a6a4a;border-radius:10px;cursor:pointer}`;
  document.head.appendChild(css);
  const el = (tag, cls, html) => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; document.body.appendChild(e); return e; };
  const chooser = el("div", "tOver", `<div>Where are you playing?</div><button data-d="pc">🖥 Computer</button><button data-d="phone">📱 Phone / Tablet</button>`);
  const rotate = el("div", "tOver", `<div style="font-size:60px">🔄</div><div>Turn your phone sideways</div><button>Tap to rotate</button><div id="tRotHelp" style="display:none;max-width:300px;font-size:16px">It did not rotate. Turn on Auto-rotate in your phone's quick settings, then turn the phone.</div>`);
  rotate.onclick = async () => {
    const help = rotate.querySelector("#tRotHelp"), d = document.documentElement;
    try {   // Android solo deja bloquear la orientacion en pantalla completa o en la app instalada
      if (!document.fullscreenElement && d.requestFullscreen) await d.requestFullscreen().catch(() => {});
      await screen.orientation.lock("landscape");
      help.style.display = "none";
    } catch (e) { help.style.display = "block"; }
  };
  const devBtn = el("button", "tSmall", "");
  const codeBtn = el("button", "tSmall", "⌨ Type room code");
  codeBtn.style.bottom = "52px";

  function setDevice(d) {
    on = d === "phone";
    try { localStorage.setItem("trd-device", d); } catch (e) {}
    devBtn.textContent = on ? "📱 Phone · change" : "🖥 Computer · change";
    chooser.style.display = "none";
    release();
  }
  chooser.querySelectorAll("button").forEach(b => {
    if ((b.dataset.d === "phone") === looksPhone) b.classList.add("sel");
    b.onclick = () => choose(b.dataset.d);
  });
  function choose(d) {
      setDevice(d);
      if (on) try {   // pantalla completa y horizontal (si el navegador lo permite)
        const p = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
        if (p) p.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock("landscape")).catch(() => {});
      } catch (e) {}
  }
  devBtn.onclick = () => { chooser.style.display = "flex"; };
  codeBtn.onclick = () => {
    const c = (window.prompt("Room code (4 letters)") || "").replace(/[^a-z]/gi, "").slice(0, 4);
    if (!c) return;
    for (let i = 0; i < 4; i++) Net.key({ key: "Backspace" });
    for (const ch of c) Net.key({ key: ch });
  };
  let saved = null;
  try { saved = localStorage.getItem("trd-device"); } catch (e) {}
  if (web) { if (saved) setDevice(saved); else { setDevice(looksPhone ? "phone" : "pc"); try { localStorage.removeItem("trd-device"); } catch (e) {} chooser.style.display = "flex"; } }
  setInterval(() => {
    devBtn.style.display = "none";   // la opcion esta en Settings
    codeBtn.style.display = on && state === "online" ? "block" : "none";
    rotate.style.display = on && window.innerHeight > window.innerWidth && chooser.style.display !== "flex" ? "flex" : "none";
    if (on && state === "menu") twoPlayer = false;   // en un movil no hay segundo jugador
  }, 200);

  // ---------- botones en pantalla ----------
  function buttons() {
    const p = player, list = [
      { id: "pause", x: 36, y: 82, r: 24, label: "II" },
      { id: "inv", x: 36, y: 142, r: 24, label: "BAG" },
    ];
    if (!p || p.dead) return list;
    list.push({ id: "use", x: 55, y: 355, r: 34, label: "HEAL" });
    if (p.hasGun && !p.fists) list.push({ id: "reload", x: W - 250, y: 510, r: 32, label: "RELOAD" });
    if (p.drone || p.char === "operator" || p.char === "medic") list.push({ id: "ability", x: W - 225, y: 330, r: 38, label: p.drone ? "BOOM" : p.char === "medic" ? "DROP" : "DRONE" });
    if (p.hasGun && (p.char === "mp5" || MELEE[p.char])) list.push({ id: "swap", x: W - 100, y: 285, r: 30, label: "SWAP" });
    const act = typeof CS !== "undefined" && CS.on() && CS.canAct(p);   // CS2: mantener pulsado para plantar / desactivar
    if (act) list.push({ id: "bomb", x: W - 150, y: 355, r: 42, label: act, ready: true });
    list.push({ id: "pick", x: W - 55, y: 355, r: 36, label: "TAKE", ready: !!nearestPickup(p) });   // siempre visible; verde si hay algo que coger
    return list;
  }
  function press(id) {
    if (id === "pause") { state = "pause"; release(); }
    else if (id === "inv") { release(); toggleInv(player); }
    else if (id === "use") invDo(player, "use", -1);
    else if (id === "pick") invDo(player, "pick");
    else if (id === "swap") invDo(player, "fists");
    else if (id === "ability") { if (online) Net.ability(); else special(player); }
    else if (id === "reload") keys[b1.reload] = true;
    else if (id === "bomb") keys[b1.pickup] = true;
  }
  // los 4 huecos de abajo tambien se pueden tocar
  function hotbarSlot(x, y) {
    const S = 40, G = 4, total = 92 + 6 + (4 * S + 3 * G + 8) + 6 + 96, tx = (W - total) / 2 + 98, y0 = H - 10 - S - PHONE_LIFT;
    for (let i = 0; i < 4; i++) { const sx = tx + 4 + i * (S + G); if (x >= sx && x < sx + S && y >= y0 - 6 && y <= y0 + S + 6) return i; }
    return -1;
  }

  // ---------- dedos ----------
  const point = t => { const r = canvas.getBoundingClientRect(); return { x: (t.clientX - r.left) * (W / r.width), y: (t.clientY - r.top) * (H / r.height) }; };
  function stickMove(s, p) {
    let dx = (p.x - s.ox) / R, dy = (p.y - s.oy) / R;
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    s.dx = dx; s.dy = dy;
  }
  const mine = new Set();   // dedos que manejan los controles (no generan clics)
  canvas.addEventListener("touchstart", ev => {
    if (!on || state !== "play") return;
    if (invOpen) {   // inventario: fuera del panel cierra (o suelta lo seleccionado)
      const p = point(ev.changedTouches[0]), L = invLayout();
      if (p.x < L.px || p.x > L.px + L.PW || p.y < L.py || p.y > L.py + L.PH) {
        ev.preventDefault();
        if (invSel >= 0) { invDo(invOpen, "drop", invSel); invSel = -1; } else closeInv();
      }
      return;
    }
    ev.preventDefault();
    for (const t of ev.changedTouches) {
      const p = point(t);
      mine.add(t.identifier);
      const b = buttons().find(b => Math.hypot(p.x - b.x, p.y - b.y) <= b.r + 8);
      if (b) { held.set(t.identifier, b.id); press(b.id); continue; }
      const slot = hotbarSlot(p.x, p.y);
      if (slot >= 0) { invDo(player, "use", slot); continue; }
      const s = p.x < W / 2 ? move : aim;
      if (s.id === null) { s.id = t.identifier; s.ox = p.x; s.oy = p.y; s.dx = s.dy = 0; s.dragged = false; }
    }
  }, { passive: false });
  canvas.addEventListener("touchmove", ev => {
    if (!on) return;
    ev.preventDefault();
    for (const t of ev.changedTouches) {
      if (t.identifier === move.id) stickMove(move, point(t));
      else if (t.identifier === aim.id) { stickMove(aim, point(t)); if (Math.hypot(aim.dx, aim.dy) > 0.3) aim.dragged = true; }
      else if (state !== "play" && dragSlider) { setMouse(t); setSliderFromMouse(dragSlider); }
    }
  }, { passive: false });
  // al soltar se dispara: rafaga corta con armas automaticas, un tiro (o golpe) con el resto
  function fire() {
    const M = meleeNow(player), w = WEAPONS[player.weaponIdx];
    const n = !M && (player.weaponIdx === 0 || player.weaponIdx === 2) ? 3 : 1;
    tapFire = Math.max(0.1, Math.max(0, player.shotTimer) + (M ? 0 : w.delay * (n - 0.5)));
  }
  // por donde van a salir las balas (o hasta donde llega el golpe)
  function drawAim() {
    if (!player || player.dead || player.drone) return;
    if (on && (aim.id === null || Math.hypot(aim.dx, aim.dy) <= 0.3)) return;
    const angle = player.angle;
    const x = player.x - cam.x, y = player.y - 9 - cam.y, M = meleeNow(player), w = WEAPONS[player.weaponIdx];
    ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y);
    if (M) ctx.arc(x, y, M.range, angle - M.arc, angle + M.arc);
    else {
      const max = Math.min(340, w.speed * (w.life || 1.2)), half = Math.max(0.035, w.spread);
      for (let i = 0; i <= 6; i++) {   // cada borde del cono se corta en arboles y casas
        const a = angle - half + (i / 6) * 2 * half;
        let d = 20;
        while (d < max && !segBlocked(player.x, player.y - 9, player.x + Math.cos(a) * (d + 10), player.y - 9 + Math.sin(a) * (d + 10))) d += 10;
        ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
      }
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  function end(ev) {
    for (const t of ev.changedTouches) {
      if (mine.delete(t.identifier) && ev.cancelable) ev.preventDefault();
      if (held.get(t.identifier) === "reload") keys[b1.reload] = false;
      if (held.get(t.identifier) === "bomb") keys[b1.pickup] = false;
      held.delete(t.identifier);
      if (t.identifier === move.id) { move.id = null; move.dx = move.dy = 0; }
      if (t.identifier === aim.id) {
        if (ev.type !== "touchcancel" && state === "play" && player && !player.dead) {
          if (!aim.dragged) { autoAim(player); angle = player.angle; fire(); }   // toque = disparo al mas cercano
          else if (Math.hypot(aim.dx, aim.dy) > 0.3) { angle = Math.atan2(aim.dy, aim.dx); fire(); }   // volver al centro = cancelar
        }
        aim.id = null; aim.dx = aim.dy = 0; aim.dragged = false;
      }
    }
  }
  canvas.addEventListener("touchend", end, { passive: false });
  canvas.addEventListener("touchcancel", end, { passive: false });
  canvas.addEventListener("contextmenu", ev => { if (on) ev.preventDefault(); });
  canvas.style.touchAction = "none";

  function setKeys(x, y) {
    keys[b1.left] = x < -0.35; keys[b1.right] = x > 0.35; keys[b1.up] = y < -0.35; keys[b1.down] = y > 0.35;
  }
  function release() {
    if ([...held.values()].includes("bomb")) keys[b1.pickup] = false;
    move.id = aim.id = null; move.dx = move.dy = aim.dx = aim.dy = 0; tapFire = 0; held.clear();
    if (moving) { setKeys(0, 0); moving = false; }
    if (on) { mouse.down = false; if (typeof b1 !== "undefined") keys[b1.reload] = false; }
  }
  // antes de actualizar el juego: convierte los joysticks en teclas y raton
  function frame(dt) {
    if (!on || !player) return;
    if (state !== "play" || invOpen) { release(); return; }
    if (move.id !== null) { setKeys(move.dx, move.dy); moving = true; }
    else if (moving) { setKeys(0, 0); moving = false; }
    const pull = Math.hypot(aim.dx, aim.dy);
    if (pull > 0.3) angle = Math.atan2(aim.dy, aim.dx);
    else if (!aim.dragged && tapFire <= 0 && move.id !== null) angle = Math.atan2(move.dy, move.dx);   // sin apuntar, mira hacia donde camina
    mouse.down = tapFire > 0;
    tapFire = Math.max(0, tapFire - dt);
    mouse.x = player.x - cam.x + Math.cos(angle) * 120; mouse.y = player.y - 9 - cam.y + Math.sin(angle) * 120;
  }

  function circle(x, y, r, fill, line) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = fill; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = line; ctx.stroke();
  }
  function draw() {
    if (state !== "play" || invOpen) return;
    if (!on) { if (settings.aimLine !== false) { ctx.save(); drawAim(); ctx.restore(); } return; }   // PC: segun Settings
    ctx.save();
    drawAim();
    for (const [s, x, col] of [[move, 130, "120,190,255"], [aim, W - 130, "255,110,90"]]) {
      const ox = s.id === null ? x : s.ox, oy = s.id === null ? 440 : s.oy;
      circle(ox, oy, R, `rgba(${col},.14)`, `rgba(${col},.55)`);
      circle(ox + s.dx * R, oy + s.dy * R, 30, `rgba(${col},.5)`, "rgba(255,255,255,.7)");
    }
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const b of buttons()) {
      circle(b.x, b.y, b.r, b.ready ? "rgba(40,200,70,.9)" : b.id === "ability" ? "rgba(230,170,30,.75)" : "rgba(0,0,0,.45)", "rgba(255,255,255,.7)");
      ctx.fillStyle = "#fff"; ctx.font = "bold " + (b.label.length > 4 ? 11 : 14) + "px sans-serif"; ctx.fillText(b.label, b.x, b.y);
    }
    ctx.restore();
  }
  return { get on() { return on; }, frame, draw, setDevice, choose };
})();
