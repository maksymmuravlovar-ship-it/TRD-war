// Perfil del jugador guardado en este dispositivo: nombre, misiones completadas, mejor puntuacion y ultimo personaje.
const Profile = (() => {
  const KEY = "trd-profile", MAX = 12;
  const data = { name: "", missions: {}, best: 0, char: "", char2: "" };
  try { Object.assign(data, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {} };
  const clean = n => String(n || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, MAX);
  data.name = clean(data.name);
  if (CHAR_STATS[data.char]) selected = data.char;
  if (CHAR_STATS[data.char2]) selected2 = data.char2;
  best = data.best || 0;

  // ---------- ventana para escribir el nombre ----------
  const css = document.createElement("style");
  css.textContent = `#nameBox{position:fixed;inset:0;z-index:19;display:none;align-items:center;justify-content:center;background:#111d}
    #nameBox form{display:flex;flex-direction:column;gap:14px;align-items:center;color:#fff;font:bold 22px sans-serif;text-align:center;padding:16px}
    #nameBox input{width:240px;padding:12px;font:bold 22px sans-serif;text-align:center;color:#fff;background:#1b2a1b;border:3px solid #4a6a4a;border-radius:12px}
    #nameBox button{width:270px;padding:12px;font:bold 20px sans-serif;color:#fff;background:#2e7d3a;border:3px solid #fff;border-radius:12px;cursor:pointer}`;
  document.head.appendChild(css);
  const box = document.createElement("div");
  box.id = "nameBox";
  box.innerHTML = `<form><div>What is your name?</div><input maxlength="${MAX}" autocomplete="off" placeholder="Player"><button type="submit">OK</button></form>`;
  document.body.appendChild(box);
  const input = box.querySelector("input");
  function ask() { input.value = data.name; box.style.display = "flex"; input.focus(); }
  box.querySelector("form").onsubmit = ev => {
    ev.preventDefault();
    data.name = clean(input.value) || "Player";
    save(); input.blur(); box.style.display = "none";
  };
  // lo que se escribe aqui no debe mover al personaje ni activar atajos
  for (const t of ["keydown", "keyup"]) input.addEventListener(t, ev => ev.stopPropagation());
  // la primera vez (despues de elegir PC o movil) se pide el nombre
  const first = setInterval(() => {
    if (data.name) return clearInterval(first);
    const busy = [...document.querySelectorAll(".tOver")].some(e => getComputedStyle(e).display !== "none");
    if (state === "menu" && !busy && box.style.display !== "flex") ask();
  }, 300);

  // ---------- progreso ----------
  function record() {   // al terminar una partida
    data.best = Math.max(data.best || 0, best);
    const M = MISSIONS[mission];
    if (M && missionWon) {
      const old = data.missions[mission];
      data.missions[mission] = { time: old ? Math.min(old.time, Math.floor(playTime)) : Math.floor(playTime), kills: old ? Math.max(old.kills, kills) : kills };
    }
    save();
  }
  function saveChars() { data.char = selected; data.char2 = selected2; save(); }
  return { get name() { return data.name; }, get best() { return data.best; }, done: id => data.missions[id], clean, ask, record, saveChars };
})();
