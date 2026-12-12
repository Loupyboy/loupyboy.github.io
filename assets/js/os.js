/* =====================================================================
   LoupyOS 1.3 — the tiny fake operating system behind loupyboy.github.io
   ---------------------------------------------------------------------
   Content lives in fs.js. This file renders it and runs the "OS":
   menu, file views, command line, settings, CRT effects and sound.
   ===================================================================== */
(function () {
  "use strict";

  const FS = window.LOUPY_FS;
  const $ = (s, r = document) => r.querySelector(s);
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------------------------------------------
     Settings (kept in localStorage — hence "Uses CACHE & COOKIES")
     ------------------------------------------------------------------ */
  const STORE = "loupyos";
  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; } })();
  const settings = {
    lang: saved.lang || ((navigator.language || "en").toLowerCase().startsWith("fr") ? "fr" : "en"),
    vfx: saved.vfx !== undefined ? saved.vfx : !reduceMotion,
    music: saved.music !== undefined ? saved.music : true, // starts after the first click/key if the browser blocks autoplay
    noise: saved.noise !== undefined ? saved.noise : true,
    // individual effects (all under the VFX master switch)
    fx: Object.assign({ gpu: true, skull: true, curve: true, tear: true, glitch: true, bloom: true, hbloom: true, flare: true, static: true, scan: true, chroma: true, flicker: true, vignette: true }, saved.fx || {})
  };
  function saveSettings() {
    try { localStorage.setItem(STORE, JSON.stringify({ lang: settings.lang, vfx: settings.vfx, music: settings.music, noise: settings.noise, fx: settings.fx })); } catch (e) {}
  }

  const t = (v) => (v && typeof v === "object" ? (v[settings.lang] ?? v.en) : v);

  const UI = {
    tagline: {
      en: ["MAKING GAMES", "MUSIC", "GRAPHIC DESIGN", "TRANSLATION", "WEB DESIGN", "VIRTUAL REALITY CONTENT", "3D ASSETS", "STORIES"],
      fr: ["JEUX VIDÉO", "MUSIQUE", "GRAPHISME", "TRADUCTION", "WEB DESIGN", "RÉALITÉ VIRTUELLE", "ASSETS 3D", "HISTOIRES"]
    },
    // where each tagline item leads (same order as above)
    taglineRoutes: ["skills/games", "skills/music", "skills/graphic", "skills/translation", "skills/web", "skills/3d", "skills/3d", "skills/stories"],
    settings: { en: "< SETTINGS >", fr: "< RÉGLAGES >" },
    language: { en: "Language", fr: "Langue" },
    music: { en: "Music", fr: "Musique" },
    noise: { en: "Noise", fr: "Bruit" },
    autoNote: { en: "off to keep it smooth", fr: "coupé pour rester fluide" },
    fxNames: {
      gpu: { en: "GPU", fr: "GPU" }, skull: { en: "Skull", fr: "Crâne" }, curve: { en: "Curve", fr: "Courbure" }, tear: { en: "Tearing", fr: "Déchirure" }, glitch: { en: "Glitch", fr: "Glitch" },
      bloom: { en: "Bloom", fr: "Bloom" }, hbloom: { en: "H-Bloom", fr: "Bloom H" }, flare: { en: "Flare", fr: "Reflet" },
      static: { en: "Static", fr: "Statique" }, scan: { en: "Scanlines", fr: "Balayage" }, chroma: { en: "Chroma", fr: "Chroma" },
      flicker: { en: "Flicker", fr: "Scintill." }, vignette: { en: "Vignette", fr: "Vignette" }
    },
    on: { en: "ON", fr: "ON" },
    off: { en: "OFF", fr: "OFF" },
    cookies: { en: "Uses CACHE & COOKIES", fr: "Utilise CACHE & COOKIES" },
    hint: { en: "↑↓ SELECT · ENTER OPEN · ESC BACK · TYPE HELP", fr: "↑↓ CHOISIR · ENTRÉE OUVRIR · ÉCHAP RETOUR · TAPEZ HELP" },
    files: { en: "FILES", fr: "FICHIERS" },
    back: { en: "BACK", fr: "RETOUR" },
    open: { en: "OPEN LINK", fr: "OUVRIR LE LIEN" },
    rootIntro: {
      en: "LoupyOS 1.3 — all directories.\nType HELP in the command line for commands.",
      fr: "LoupyOS 1.3 — tous les dossiers.\nTapez HELP dans la ligne de commande."
    },
    settingsHint: {
      en: "Click a setting\nto change it.",
      fr: "Cliquez sur un réglage\npour le modifier."
    }
  };

  /* ------------------------------------------------------------------
     File system helpers
     ------------------------------------------------------------------ */
  (function link(node, parent) {
    node.parent = parent || null;
    node.route = parent ? (parent.route ? parent.route + "/" : "") + node.id : "";
    (node.children || []).forEach((c) => link(c, node));
  })(FS, null);

  const isDir = (n) => n.ext === "DIR";
  const dosName = (n) => (n.id || "").toUpperCase().replace(/[^A-Z0-9_]/g, "_") + (isDir(n) || !n.parent ? "" : "." + n.ext);
  const dosPath = (n) => {
    const parts = [];
    for (let p = n; p && p.parent; p = p.parent) parts.unshift(dosName(p));
    return "C:\\LOUPY\\" + parts.join("\\");
  };
  function find(route) {
    const ids = route.split("/").filter(Boolean);
    let n = FS;
    for (const id of ids) {
      const next = (n.children || []).find((c) => c.id === id);
      if (!next) return null;
      n = next;
    }
    return n;
  }
  const norm = (s) => String(s).toLowerCase().replace(/\.(txt|lnk|dir|exe)$/, "").replace(/[^a-z0-9]/g, "");
  function lookup(name, dir) {
    const k = norm(name);
    return (dir.children || []).find((c) => norm(c.id) === k || norm(t(c.name)) === k || norm(c.name && c.name.en || "") === k || norm(c.name && c.name.fr || "") === k);
  }

  /* ------------------------------------------------------------------
     State
     ------------------------------------------------------------------ */
  const state = {
    node: null,
    view: "node",       // "node" | "console"
    log: [],
    focus: "menu",      // keyboard focus: "menu" | "files"
    cursor: { menu: 0, files: 0 },
    keyboard: false,
    typeToken: 0
  };

  const el = {
    body: document.body,
    crt: $("#crt"),
    menu: $("#menu"),
    content: $("#content"),
    settings: $("#settings"),
    settingsTitle: $("#settingsTitle"),
    marquee: $("#marquee"),
    hint: $("#hint"),
    cookie: $("#cookieNote"),
    form: $("#prompt"),
    cmd: $("#cmd"),
    year: $("#year")
  };
  el.year.textContent = new Date().getFullYear();

  /* ------------------------------------------------------------------
     Rendering
     ------------------------------------------------------------------ */
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function entryHTML(node, opts = {}) {
    const label = opts.label || t(node.name);
    const ext = opts.ext || node.ext;
    const href = "#/" + (opts.route !== undefined ? opts.route : node.route);
    const cls = "entry" + (opts.active ? " active" : "");
    return `<li><a class="${cls}" href="${href}"><span class="label">${esc(label)}</span><span class="leader" aria-hidden="true"></span><span class="ext">${esc(ext)}</span></a></li>`;
  }

  function renderChrome() {
    document.documentElement.lang = settings.lang;
    const words = t(UI.tagline);
    const copy = (hidden) => words.map((w, i) =>
      `<a href="#/${UI.taglineRoutes[i]}"${hidden ? ' tabindex="-1" aria-hidden="true"' : ""}>${esc(w)}</a><span aria-hidden="true">-</span>`).join("");
    el.marquee.innerHTML = copy(false) + copy(true);
    el.settingsTitle.textContent = t(UI.settings);
    el.hint.textContent = t(UI.hint);
    el.cookie.textContent = t(UI.cookies);
    el.cmd.placeholder = "_";
    renderSettings();
    startMarquee();
  }

  function renderSettings() {
    const onoff = (b) => t(b ? UI.on : UI.off);
    const rows = [
      ["lang", `${t(UI.language)} = ${settings.lang.toUpperCase()};`],
      ["music", `${t(UI.music)} = ${onoff(settings.music)};`],
      ["noise", `${t(UI.noise)} = ${onoff(settings.noise)};`],
      ["vfx", `VFX = ${onoff(settings.vfx)};`]
    ].map(([k, label]) => `<li><button type="button" class="setting" data-setting="${k}">${esc(label)}</button></li>`);
    Object.keys(settings.fx).forEach((k) => rows.push(
      `<li><button type="button" class="setting sub${settings.vfx ? "" : " off"}" data-fx="${k}">${esc(t(UI.fxNames[k]))} = ${onoff(settings.fx[k])};${autoOff.has(k) ? " *" : ""}</button></li>`));
    if (autoOff.size) rows.push(`<li class="auto-note">* ${esc(t(UI.autoNote))}</li>`);
    el.settings.innerHTML = rows.join("");
  }

  function renderMenu() {
    const top = state.node && (function () { let n = state.node; while (n.parent && n.parent !== FS) n = n.parent; return n; })();
    el.menu.innerHTML = FS.children.map((c) => entryHTML(c, { active: c === top })).join("");
  }

  function renderContent(animate = true) {
    const n = state.node;
    const c = el.content;
    state.typeToken++;

    if (state.view === "console") {
      c.innerHTML = `<p class="path">${esc(dosPath(currentDir()))}&gt;</p><div class="console">${state.log.map((l) => `<div class="${l.cls || ""}">${l.html ? l.text : esc(l.text)}</div>`).join("")}</div>`;
      c.scrollTop = c.scrollHeight;
      return;
    }

    let html = `<p class="path">${esc(dosPath(n))}</p>`;

    if (isDir(n) || n === FS) {
      const list = [];
      if (n !== FS) list.push(entryHTML(n.parent, { label: "..\\", ext: "", route: n.parent.route }));
      (n.children || []).forEach((ch) => list.push(entryHTML(ch)));
      const intro = n === FS ? t(UI.rootIntro) : t(n.intro || "");
      const files = `<div class="files"><h2>${t(UI.files)}</h2><ul class="list">${list.join("")}</ul></div>`;
      if (n.view === "about") {
        html += `<div class="about-grid">
          <div class="bracket">${esc(intro)}</div>
          ${files}
          <div class="portrait"><canvas id="portrait" width="576" height="444" aria-label="Pixel portrait of Loup Dauty" role="img"></canvas></div>
          <div class="scope" aria-hidden="true"><canvas id="scope"></canvas></div>
        </div>`;
      } else {
        html += (intro ? `<div class="bracket">${esc(intro)}</div>` : "") + files;
      }
    } else {
      html += `<article class="doc">`;
      html += `<h2>${esc(t(n.name))}.${n.ext}</h2>`;
      if (n.intro) html += `<div class="bracket">${esc(t(n.intro))}</div>`;
      html += `<div class="body">${t(n.body) || ""}${n.testimonials ? testimonialsHTML(n) : ""}</div>`;
      if (n.ext === "LNK") {
        html += `<p><a class="lnk-open" href="${esc(n.href)}" target="_blank" rel="noopener">[ ${t(UI.open)} ]</a> <span class="tools">${esc(n.href.replace(/^https?:\/\//, ""))}</span></p>`;
      }
      html += `</article>`;
      html += `<ul class="list back">${entryHTML(n.parent, { label: "..\\ " + t(UI.back), ext: "", route: n.parent.route })}</ul>`;
    }

    c.innerHTML = html;
    c.scrollTop = 0;

    if (animate && settings.vfx) {
      c.classList.remove("glitch");
      void c.offsetWidth;
      c.classList.add("glitch");
      const target = c.querySelector(".doc .body") || c.querySelector(".bracket");
      if (target) typeReveal(target, state.typeToken);
      glitchOnce(c.querySelector(".doc h2") || c.querySelector(".path"), true);
    }

    if ($("#portrait")) drawPortrait($("#portrait"), animate && settings.vfx);
    if ($("#scope")) startScope($("#scope"));
    alignGrid();
  }

  // feedback entries are plain text (escaped), so quotes can be pasted as-is
  function testimonialsHTML(n) {
    if (!n.testimonials.length) return `<p class="tools">${esc(t(n.empty) || "")}</p>`;
    return n.testimonials.map((q) =>
      `<figure class="quote"><blockquote>« ${esc(t(q.text))} »</blockquote><figcaption>— ${esc(q.author || "")}${q.role ? ", " + esc(t(q.role)) : ""}</figcaption></figure>`).join("");
  }

  function render(animate = true) {
    renderMenu();
    renderContent(animate);
    state.cursor.files = 0;
    syncCursor();
  }

  /* ------------------------------------------------------------------
     Tagline: scrolls one character cell at a time, so it stays on the
     grid; pauses while hovered or focused
     ------------------------------------------------------------------ */
  let mqTimer = 0, mqOffset = 0;
  function startMarquee() {
    clearInterval(mqTimer);
    const m = el.marquee, wrap = m.parentElement.parentElement;
    let paused = false;
    wrap.onmouseenter = () => (paused = true);
    wrap.onmouseleave = () => (paused = false);
    wrap.onfocusin = () => (paused = true);
    wrap.onfocusout = () => (paused = false);
    mqTimer = setInterval(() => {
      if (paused || document.hidden) return;
      const half = Math.round(m.scrollWidth / 2 / cell.w) * cell.w;
      mqOffset += cell.w;
      if (mqOffset >= half) mqOffset -= half;
      m.style.transform = `translateX(${-mqOffset.toFixed(2)}px)`;
    }, reduceMotion ? 400 : 140);
  }

  /* ------------------------------------------------------------------
     Typewriter reveal (VFX only)
     ------------------------------------------------------------------ */
  function typeReveal(root, token) {
    const nodes = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) nodes.push({ n: walker.currentNode, full: walker.currentNode.nodeValue });
    const total = nodes.reduce((a, b) => a + b.full.length, 0);
    if (!total) return;
    nodes.forEach((x) => (x.n.nodeValue = ""));
    root.classList.add("typing");
    const perFrame = Math.max(3, Math.ceil(total / 40)); // ~0.7s whatever the length
    let i = 0, shown = 0;
    (function step() {
      if (token !== state.typeToken) { nodes.forEach((x) => (x.n.nodeValue = x.full)); root.classList.remove("typing"); return; }
      let budget = perFrame;
      while (budget > 0 && i < nodes.length) {
        const x = nodes[i];
        const take = Math.min(budget, x.full.length - shown);
        shown += take; budget -= take;
        x.n.nodeValue = x.full.slice(0, shown);
        if (shown >= x.full.length) { i++; shown = 0; }
      }
      if (i < nodes.length) requestAnimationFrame(step);
      else root.classList.remove("typing");
    })();
  }

  /* ------------------------------------------------------------------
     Navigation
     ------------------------------------------------------------------ */
  function currentDir() {
    const n = state.node || FS;
    return isDir(n) || n === FS ? n : n.parent;
  }

  function go(node) {
    location.hash = "#/" + node.route;
  }

  function onHash() {
    const route = decodeURIComponent(location.hash.replace(/^#\/?/, ""));
    let n = route ? find(route) : null;
    if (!n) n = location.hash === "#/" ? FS : FS.children[0];
    const changed = n !== state.node || state.view !== "node";
    state.node = n;
    state.view = "node";
    if (changed) { blip(); render(true); if (typeof loaderStartFor === "function" && loaderReady) loaderStartFor(450); }
  }

  /* ------------------------------------------------------------------
     Keyboard cursor
     ------------------------------------------------------------------ */
  const menuEntries = () => [...el.menu.querySelectorAll(".entry")];
  const fileEntries = () => [...el.content.querySelectorAll(".entry, .lnk-open")];

  function syncCursor() {
    document.querySelectorAll(".entry.cursor, .lnk-open.cursor").forEach((e) => e.classList.remove("cursor"));
    if (!state.keyboard) return;
    const list = state.focus === "menu" ? menuEntries() : fileEntries();
    if (!list.length) return;
    const i = Math.max(0, Math.min(state.cursor[state.focus], list.length - 1));
    state.cursor[state.focus] = i;
    list[i].classList.add("cursor");
    list[i].scrollIntoView({ block: "nearest" });
  }

  function moveCursor(d) {
    const list = state.focus === "menu" ? menuEntries() : fileEntries();
    if (!list.length) return;
    state.cursor[state.focus] = (state.cursor[state.focus] + d + list.length) % list.length;
    blip(1200, 0.012);
    syncCursor();
  }

  function activateCursor() {
    const list = state.focus === "menu" ? menuEntries() : fileEntries();
    const target = list[state.cursor[state.focus]];
    if (!target) return;
    if (state.focus === "menu") {
      state.focus = "files";
      state.cursor.files = 0;
    }
    target.click();
  }

  function goBack() {
    if (state.view === "console") { state.view = "node"; render(false); return; }
    const n = state.node;
    if (state.focus === "files" && n && n.parent && n.parent !== FS) { go(n.parent); return; }
    state.focus = "menu";
    syncCursor();
  }

  document.addEventListener("keydown", (e) => {
    if (bootActive) { skipBoot(); e.preventDefault(); return; }
    const inCmd = e.target === el.cmd;
    if (inCmd) {
      if (e.key === "Escape") { el.cmd.blur(); e.preventDefault(); }
      else if (e.key === "ArrowUp" || e.key === "ArrowDown") { historyStep(e.key === "ArrowUp" ? -1 : 1); e.preventDefault(); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const nav = { ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, Enter: 1, Escape: 1, Backspace: 1 };
    if (nav[k] && e.target.closest && e.target.closest("input, textarea")) return;
    if (k === "ArrowUp" || k === "ArrowDown") {
      if (!state.keyboard) { state.keyboard = true; syncCursor(); }
      else moveCursor(k === "ArrowUp" ? -1 : 1);
      e.preventDefault();
    } else if (k === "ArrowRight") {
      if (fileEntries().length) { state.keyboard = true; state.focus = "files"; syncCursor(); }
      e.preventDefault();
    } else if (k === "ArrowLeft" || k === "Escape" || k === "Backspace") {
      state.keyboard = true;
      goBack();
      e.preventDefault();
    } else if (k === "Enter" && state.keyboard && document.activeElement === document.body || k === "Enter" && state.keyboard && e.target === el.content) {
      activateCursor();
      e.preventDefault();
    } else if (k.length === 1 && k !== " ") {
      el.cmd.focus(); // let the character land in the command line
    }
  });

  document.addEventListener("mousemove", () => {
    if (state.keyboard) { state.keyboard = false; syncCursor(); }
  });

  el.menu.addEventListener("click", (e) => {
    const a = e.target.closest(".entry");
    if (!a) return;
    state.focus = "menu";
    state.cursor.menu = menuEntries().indexOf(a);
    // clicking the menu item of the current page re-renders it
    if (a.getAttribute("href") === location.hash) { e.preventDefault(); onHashForce(); }
  });
  el.content.addEventListener("click", (e) => {
    const a = e.target.closest(".entry");
    if (a) state.focus = "files";
    if (a && a.getAttribute("href") === location.hash) { e.preventDefault(); onHashForce(); }
  });
  function onHashForce() { state.view = "node"; render(true); }

  el.settings.addEventListener("click", (e) => {
    const fxb = e.target.closest("[data-fx]");
    if (fxb) { setFx(fxb.dataset.fx, !settings.fx[fxb.dataset.fx]); const a = el.settings.querySelector(`[data-fx="${fxb.dataset.fx}"]`); if (a) a.focus(); return; }
    const b = e.target.closest("[data-setting]");
    if (!b) return;
    const k = b.dataset.setting;
    if (k === "noise") setNoise(!settings.noise);
    if (k === "lang") setLang(settings.lang === "en" ? "fr" : "en");
    if (k === "vfx") setVfx(!settings.vfx);
    if (k === "music") setMusic(!settings.music);
    const again = el.settings.querySelector(`[data-setting="${k}"]`);
    if (again) again.focus();
  });

  function setLang(l) { settings.lang = l; saveSettings(); renderChrome(); render(false); }
  function setVfx(v) {
    settings.vfx = v; saveSettings(); renderChrome();
    buildFx();
  }
  function setMusic(v) { settings.music = v; saveSettings(); renderSettings(); audioOn(); }
  function setNoise(v) { settings.noise = v; saveSettings(); renderSettings(); audioOn(); }
  function setFx(k, v) { settings.fx[k] = v; autoOff.delete(k); if (v) autoGuard.userOn.add(k); saveSettings(); renderSettings(); buildFx(); }

  /* ------------------------------------------------------------------
     Command line
     ------------------------------------------------------------------ */
  const history = [];
  let histIdx = 0;
  function historyStep(d) {
    if (!history.length) return;
    histIdx = Math.max(0, Math.min(history.length, histIdx + d));
    el.cmd.value = history[histIdx] || "";
  }

  function print(text, cls, html) { state.log.push({ text, cls, html }); if (state.log.length > 200) state.log.shift(); }
  function showConsole() { state.view = "console"; renderMenu(); renderContent(false); }

  const COMMANDS = {
    help() {
      const en = settings.lang === "en";
      print(en ? "Available commands:" : "Commandes disponibles :", "dim");
      [
        ["DIR / LS", en ? "list files" : "lister les fichiers"],
        ["CD <dir>", en ? "open a directory (CD .. to go up)" : "ouvrir un dossier (CD .. pour remonter)"],
        ["TYPE <file>", en ? "read a file" : "lire un fichier"],
        ["CLS", en ? "clear the screen" : "effacer l'écran"],
        ["LANG EN|FR", en ? "change language" : "changer de langue"],
        ["VFX ON|OFF", en ? "CRT effects" : "effets CRT"],
        ["MUSIC ON|OFF", en ? "background music" : "musique de fond"],
        ["NOISE ON|OFF", en ? "room noise" : "bruit de fond"],
        ["FX <name> ON|OFF", en ? "one effect (curve, bloom...)" : "un effet (curve, bloom...)"],
        ["WHOAMI", en ? "who is Loupyboy?" : "qui est Loupyboy ?"],
        ["HIRE", en ? "work with me" : "travailler avec moi"],
        ["FPS", en ? "frame rate and renderer" : "images/s et moteur de rendu"],
        ["VER / DATE / REBOOT", ""]
      ].forEach(([c, d]) => print(c.padEnd(22, " ") + d));
    },
    dir() {
      const d = currentDir();
      print(" " + (settings.lang === "en" ? "Directory of " : "Répertoire de ") + dosPath(d), "dim");
      print("");
      (d.children || []).forEach((c) => print(`<a href="#/${c.route}">${esc(dosName(c))}</a>${" ".repeat(Math.max(1, 17 - dosName(c).length))}${c.ext === "DIR" ? "&lt;DIR&gt;" : c.ext.padStart(5, " ")}   ${esc(t(c.name))}`, "", true));
      print(`        ${(d.children || []).length} file(s)`, "dim");
    },
    ls() { COMMANDS.dir(); },
    cd(arg) {
      const d = currentDir();
      if (!arg) { print(dosPath(d)); return; }
      if (arg === ".." ) { go(d.parent || FS); return true; }
      if (arg === "\\" || arg === "/" || arg === "~") { go(FS); return true; }
      const target = arg.split(/[\\/]/).filter(Boolean).reduce((n, part) => n && (part === ".." ? n.parent || FS : lookup(part, n)), d);
      if (target && isDir(target)) { go(target); return true; }
      print(settings.lang === "en" ? "Invalid directory" : "Répertoire non valide", "err");
    },
    type(arg) {
      const target = arg && arg.split(/[\\/]/).filter(Boolean).reduce((n, part) => n && (part === ".." ? n.parent || FS : lookup(part, n)), currentDir());
      if (target && !isDir(target)) { go(target); return true; }
      if (target) { go(target); return true; }
      print(settings.lang === "en" ? "File not found" : "Fichier introuvable", "err");
    },
    cat(a) { return COMMANDS.type(a); },
    open(a) { return COMMANDS.type(a); },
    cls() { state.log = []; state.view = "node"; render(false); return true; },
    clear() { return COMMANDS.cls(); },
    lang(a) {
      a = (a || "").toLowerCase();
      if (a === "en" || a === "fr") { setLang(a); print("Language = " + a.toUpperCase() + ";"); }
      else print("LANG EN | LANG FR", "err");
    },
    vfx(a) { a = (a || "").toLowerCase(); if (a === "on" || a === "off") { setVfx(a === "on"); print("VFX = " + a.toUpperCase() + ";"); } else print("VFX ON | VFX OFF", "err"); },
    music(a) { a = (a || "").toLowerCase(); if (a === "on" || a === "off") { setMusic(a === "on"); print("Music = " + a.toUpperCase() + ";"); } else print("MUSIC ON | MUSIC OFF", "err"); },
    noise(a) { a = (a || "").toLowerCase(); if (a === "on" || a === "off") { setNoise(a === "on"); print("Noise = " + a.toUpperCase() + ";"); } else print("NOISE ON | NOISE OFF", "err"); },
    fx(a) {
      const [k, v] = (a || "").toLowerCase().split(/\s+/);
      const key = Object.keys(settings.fx).find((x) => x === k || norm(t(UI.fxNames[x])) === norm(k || ""));
      if (key && (v === "on" || v === "off")) { setFx(key, v === "on"); print(`${t(UI.fxNames[key])} = ${v.toUpperCase()};`); }
      else print("FX <" + Object.keys(settings.fx).join("|").toUpperCase() + "> ON|OFF", "err");
    },
    whoami() { go(find("about/whoami")); return true; },
    hire() { go(find("contracts/help")); return true; },
    contact() { go(find("contact")); return true; },
    fps() {
      const r = el.body.classList.contains("gpu") ? "GPU (" + LoupyGPU.kind + ")" : settings.vfx ? "CSS/SVG" : "plain";
      print((settings.lang === "en" ? "Renderer: " : "Rendu : ") + r + "   " + Math.round(el.body.classList.contains("gpu") ? Math.min(lastFps, LoupyGPU.stats.fps) : lastFps) + " fps" + (el.body.classList.contains("gpu") ? " (capped at 30)" : "") + (el.body.classList.contains("gpu") ? "   page redraw " + LoupyGPU.stats.rasterMs.toFixed(1) + " ms" : ""));
    },
    ver() { print("LoupyOS [Version 1.3]  (c) Loupyboy / RPST 2010-" + new Date().getFullYear()); },
    date() { print(new Date().toString()); },
    time() { return COMMANDS.date(); },
    reboot() { try { sessionStorage.removeItem("loupyos-booted"); } catch (e) {} location.reload(); return true; },
    echo(a) { print(a || ""); },
    sudo() { print(settings.lang === "en" ? "Nice try." : "Bien essayé.", "err"); },
    exit() { print(settings.lang === "en" ? "There is no exit. Only more directories." : "Il n'y a pas de sortie. Seulement d'autres dossiers.", "dim"); },
    explore() {
      print("EXPLORE.EXE", "dim");
      print(settings.lang === "en" ? "Module not installed yet. Something is being built down here..." : "Module pas encore installé. Quelque chose se construit ici...");
    },
    play() { COMMANDS.explore(); },
    game() { COMMANDS.explore(); }
  };

  function run(line) {
    const raw = line.trim();
    if (!raw) return;
    history.push(raw); histIdx = history.length;
    print(dosPath(currentDir()) + "> " + raw, "in");
    const [cmd, ...rest] = raw.split(/\s+/);
    const arg = rest.join(" ");
    const fn = COMMANDS[cmd.toLowerCase().replace(/\.exe$/, "")];
    let navigated = false;
    if (fn) navigated = fn(arg) === true;
    else {
      // typing a file or directory name opens it, DOS style
      const hit = lookup(raw, currentDir()) || lookup(raw, FS);
      if (hit) { go(hit); navigated = true; }
      else print(settings.lang === "en" ? "Bad command or file name" : "Commande ou nom de fichier incorrect", "err");
    }
    if (!navigated) showConsole();
  }

  el.form.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = el.cmd.value;
    el.cmd.value = "";
    blip(660, 0.02);
    run(v);
  });

  /* ------------------------------------------------------------------
     Logo: the ASCII-art title from the Unity mockup.
     Each digit is one character cell's brightness (0 = empty, 9 = white),
     sampled straight from the mockup so the shading matches it.
     ------------------------------------------------------------------ */
  const LOGO_ART = [
    "0355320000000357777775322467532257642357888888642246864224686424688888875300247888886422357532235753",
    "2456320000023575422467532467532357643368643346864246864224686424686433468543477533357643357642235753",
    "3465420000023585422467543577432358643468643356864246865335686424686433468643477532357753357643246854",
    "3575420000024585422567543577432468643569999999653035699999974334699999986433578643357753235788888642",
    "3575420000024685423577534687433469643569653000000000356975300034697533569753478643357854000358753000",
    "4686420000025785433587534687433479743579753000000000247975300034797533579753479743357864000357753000",
    "4688888888533578999974302479999997433479742000000000247974200034799999997430347999999642000357853000"
  ];
  const logoImg = $("#logo");
  let logoFx = null;

  function renderLogo() {
    const CW = 16, CH = 32; // one character cell, rendered large then scaled by CSS
    const cols = LOGO_ART[0].length, rows = LOGO_ART.length;
    const pad = 14;
    const cv = document.createElement("canvas");
    cv.width = cols * CW + pad * 2; cv.height = rows * CH + pad * 2;
    const g = cv.getContext("2d");
    // dot-matrix texture: each cell is a character drawn with fine dots
    const dots = document.createElement("canvas");
    dots.width = 4; dots.height = 4;
    const dg = dots.getContext("2d");
    dg.fillStyle = "rgba(0,0,0,.42)";
    dg.fillRect(3, 0, 1, 4); dg.fillRect(0, 3, 4, 1); dg.fillRect(1, 1, 1, 1);
    g.save();
    g.translate(pad, pad);
    g.shadowColor = "rgba(255,255,255,.5)";
    g.shadowBlur = 6;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const v = +LOGO_ART[r][c];
      if (!v) continue;
      const l = Math.round(40 + 215 * Math.pow(v / 9, 1.4)); // contrast curve: dim shading, bright strokes
      g.fillStyle = `rgb(${l},${l},${Math.min(255, l + 6)})`;
      g.fillRect(c * CW, r * CH, CW, CH - 2);
    }
    g.shadowBlur = 0;
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = g.createPattern(dots, "repeat");
    g.fillRect(0, 0, cols * CW, rows * CH);
    g.restore();
    logoImg.src = cv.toDataURL("image/png");
  }

  /* ------------------------------------------------------------------
     Glitches: PowerGlitch (github.com/7PH/powerglitch) slices the logo
     and page titles; the SVG filter on the frame curves the whole screen.
     ------------------------------------------------------------------ */
  const PG = window.PowerGlitch;
  function glitchOnce(target, strong) {
    if (!fxOn("glitch") || !target) return;
    if (window.LoupyGPU && LoupyGPU.active) { LoupyGPU.glitch(target.getBoundingClientRect(), strong); return; }
    if (!PG) return;
    const fx = PG.glitch(target, {
      playMode: "manual",
      createContainers: true,
      timing: { duration: strong ? 380 : 260, iterations: 1 },
      glitchTimeSpan: { start: 0, end: 1 },
      shake: { velocity: 12, amplitudeX: 0.03, amplitudeY: 0.05 },
      slice: { count: strong ? 7 : 4, velocity: 18, minHeight: 0.03, maxHeight: 0.2, hueRotate: true, cssFilters: "" }
    });
    fx.startGlitch();
    return fx;
  }

  function initLogoGlitch() {
    if (!PG) return;
    logoFx = PG.glitch(logoImg, {
      playMode: "manual",
      timing: { duration: 300, iterations: 1 },
      glitchTimeSpan: { start: 0, end: 1 },
      shake: { velocity: 15, amplitudeX: 0.02, amplitudeY: 0.06 },
      slice: { count: 6, velocity: 20, minHeight: 0.04, maxHeight: 0.22, hueRotate: true, cssFilters: "" }
    });
    logoFx.containers.forEach((c) => c.querySelectorAll("[data-islayer]").forEach((n) => n.removeAttribute("id")));
  }
  function drawLogo(glitch) {
    if (!glitch || !fxOn("glitch")) return;
    if (window.LoupyGPU && LoupyGPU.active) { LoupyGPU.glitch(logoImg.getBoundingClientRect(), false); return; }
    if (logoFx) logoFx.startGlitch();
  }

  // --- CRT filter chain (SVG, Chromium/Firefox desktop): bloom, horizontal bloom, then curve ---
  const warp = { filter: $("#crtFilter"), frame: $(".frame") };
  const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);
  const svgOK = () => !isSafari && !!warp.filter && innerWidth > 820;
  const CURVE = 0.022; // fisheye strength
  const fxOn = (k) => settings.vfx && settings.fx[k];

  function warpMap(W, H) {
    const N = 256, cv = document.createElement("canvas");
    cv.width = N; cv.height = N;
    const g = cv.getContext("2d"), img = g.createImageData(N, N);
    const scale = Math.ceil(2 * CURVE * Math.max(W, H)) + 2; // covers the largest shift (corners)
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const nx = (x + 0.5) / N * 2 - 1, ny = (y + 0.5) / N * 2 - 1;
      const r2 = nx * nx + ny * ny;
      const dx = nx * CURVE * r2 * (W / 2), dy = ny * CURVE * r2 * (H / 2);
      const i = (y * N + x) * 4;
      img.data[i] = Math.round(128 + (dx / scale) * 255);
      img.data[i + 1] = Math.round(128 + (dy / scale) * 255);
      img.data[i + 2] = 128; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return { href: cv.toDataURL(), scale };
  }

  // where a point of the page appears once the curve filter is applied
  // (inverse of the displacement map, solved in a few iterations)
  const curved = () => (el.body.classList.contains("warp") || el.body.classList.contains("gpu")) && fxOn("curve");
  function curvePoint(sx, sy) {
    if (!curved()) return [sx, sy];
    const r = warp.frame.getBoundingClientRect(), W = r.width, H = r.height;
    let px = sx, py = sy;
    for (let i = 0; i < 10; i++) {
      const nx = ((px - r.left) / W) * 2 - 1, ny = ((py - r.top) / H) * 2 - 1, r2 = nx * nx + ny * ny;
      px = sx - nx * CURVE * r2 * (W / 2);
      py = sy - ny * CURVE * r2 * (H / 2);
    }
    return [px, py];
  }

  // the page point a screen point is showing once the curve is applied
  // (what the displacement map samples there)
  function sourcePoint(sx, sy) {
    if (!curved()) return [sx, sy];
    const r = warp.frame.getBoundingClientRect(), W = r.width, H = r.height;
    const nx = ((sx - r.left) / W) * 2 - 1, ny = ((sy - r.top) / H) * 2 - 1, r2 = nx * nx + ny * ny;
    return [sx + nx * CURVE * r2 * (W / 2), sy + ny * CURVE * r2 * (H / 2)];
  }

  function buildFx() {
    const b = el.body.classList;
    b.toggle("vfx", settings.vfx);
    Object.keys(settings.fx).forEach((k) => b.toggle("fx-" + k, fxOn(k)));
    // GPU renderer: every effect in one shader pass on a canvas over the page
    const gpuOn = !!(window.LoupyGPU && LoupyGPU.ok && settings.vfx && settings.fx.gpu && innerWidth > 820);
    b.toggle("gpu", gpuOn);
    if (window.LoupyGPU) LoupyGPU.configure(gpuOn, { tear: fxOn("tear"), skull: fxOn("skull"), curve: fxOn("curve"), bloom: fxOn("bloom"), hbloom: fxOn("hbloom"), chroma: fxOn("chroma"), static: fxOn("static"), scan: fxOn("scan"), flare: fxOn("flare"), flicker: fxOn("flicker"), vignette: fxOn("vignette") });
    if (gpuOn) { b.remove("warp"); warp.frame.style.filter = "none"; return; }
    const W = warp.frame.offsetWidth, H = warp.frame.offsetHeight;
    const useSvg = settings.vfx && svgOK() && W && H && (fxOn("curve") || fxOn("bloom") || fxOn("hbloom"));
    b.toggle("warp", !!useSvg);
    const parts = [];
    if (useSvg) {
      let src = "SourceGraphic", p = "";
      // only the bright parts (text, lines, highlights) glow: threshold, blur, then screen on top
      const bright = (inp, out) => `<feComponentTransfer in="${inp}" result="${out}"><feFuncR type="linear" slope="2.2" intercept="-1.1"/><feFuncG type="linear" slope="2.2" intercept="-1.1"/><feFuncB type="linear" slope="2.2" intercept="-1.1"/></feComponentTransfer>`;
      const gain = (inp, out, k) => `<feComponentTransfer in="${inp}" result="${out}"><feFuncR type="linear" slope="${k}"/><feFuncG type="linear" slope="${k}"/><feFuncB type="linear" slope="${k}"/></feComponentTransfer>`;
      if (fxOn("bloom") || fxOn("hbloom")) p += bright(src, "hi");
      if (fxOn("bloom")) {
        p += `<feGaussianBlur in="hi" stdDeviation="4" result="b1"/>${gain("b1", "b2", 0.8)}<feBlend in="${src}" in2="b2" mode="screen" result="bloomed"/>`;
        src = "bloomed";
      }
      if (fxOn("hbloom")) {
        p += `<feGaussianBlur in="hi" stdDeviation="60 1" result="h1"/>${gain("h1", "h2", 0.9)}<feBlend in="${src}" in2="h2" mode="screen" result="hbloomed"/>`;
        src = "hbloomed";
      }
      // the curve goes last: one displacement pass bends the page and its glow together
      if (fxOn("curve")) {
        const m = warpMap(W, H);
        p += `<feImage href="${m.href}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none" result="warpMap"/>
<feDisplacementMap in="${src}" in2="warpMap" scale="${m.scale}" xChannelSelector="R" yChannelSelector="G" result="curved"/>`;
        src = "curved";
      }

      warp.filter.setAttribute("x", 0); warp.filter.setAttribute("y", 0);
      warp.filter.setAttribute("width", W); warp.filter.setAttribute("height", H);
      warp.filter.innerHTML = p;
      parts.push("url(#crtFilter)");
    } else {
      if (fxOn("bloom")) parts.push("drop-shadow(0 0 5px rgba(255,255,255,.35))"); // cheap fallback
    }
    warp.frame.style.filter = parts.length ? parts.join(" ") : "none";
  }
  const buildWarp = buildFx;
  new ResizeObserver(() => buildFx()).observe(warp.frame);

  function scheduleGlitch() {
    setTimeout(() => {
      if (settings.vfx && !document.hidden) {
        const roll = Math.random();
        if (roll < 0.8) drawLogo(true);
        else { drawLogo(true); if (fxOn("glitch")) { el.crt.classList.add("jolt"); setTimeout(() => el.crt.classList.remove("jolt"), 200); } }
      }
      scheduleGlitch();
    }, 2200 + Math.random() * 5000);
  }

  /* ------------------------------------------------------------------
     Portrait: any image, re-drawn as a grid of gray blocks.
     Swap assets/img/portrait.png for a real photo and it will be
     pixelated the same way.
     ------------------------------------------------------------------ */
  const portraitImg = new Image();
  portraitImg.src = "assets/img/portrait.png";
  let portraitCache = { key: "", cells: null };

  // brightness grid at the requested size: one cell = one character cell
  function portraitData(cols, rows) {
    const key = cols + "x" + rows;
    if (portraitCache.key === key) return portraitCache.cells;
    if (!portraitImg.complete || !portraitImg.naturalWidth) return null;
    const c = document.createElement("canvas");
    c.width = cols; c.height = rows;
    const g = c.getContext("2d");
    // cover-crop to the on-screen aspect ratio (cells are taller than wide)
    const ar = (cols * cell.w) / (rows * cell.h), iw = portraitImg.naturalWidth, ih = portraitImg.naturalHeight;
    let sw = iw, sh = iw / ar; if (sh > ih) { sh = ih; sw = ih * ar; }
    g.drawImage(portraitImg, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, cols, rows);
    const d = g.getImageData(0, 0, cols, rows).data;
    const lum = [];
    for (let i = 0; i < cols * rows; i++) lum.push(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
    // auto-levels: stretch the 5th–95th percentile to full range for a punchy look
    const sorted = lum.slice().sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.05)], hi = sorted[Math.floor(sorted.length * 0.95)];
    const cells = lum.map((l) => {
      const v = Math.min(1, Math.max(0, (l - lo) / Math.max(1, hi - lo)));
      return Math.round(Math.pow(v, 1.15) * 5) / 5; // 6 gray levels
    });
    portraitCache = { key, cells };
    return cells;
  }

  function drawPortrait(cv, animate) {
    // size the canvas to whole character cells that fit the frame
    const box = cv.parentElement;
    const cols = Math.max(8, Math.floor(box.clientWidth / cell.w));
    const rows = Math.max(6, Math.round((cols * cell.w) / 1.29 / cell.h));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(cell.w * dpr * 100) / 100, ch = cell.h * dpr;
    cv.width = Math.round(cols * cw); cv.height = Math.round(rows * ch);
    cv.style.width = cols * cell.w + "px";
    cv.style.height = rows * cell.h + "px";
    const cells = portraitData(cols, rows);
    if (!cells) { portraitImg.onload = () => { const c = $("#portrait"); if (c) { drawPortrait(c, animate); alignGrid(); } }; return; }
    const g = cv.getContext("2d");
    const paintRow = (r) => {
      for (let c = 0; c < cols; c++) {
        const v = cells[r * cols + c];
        const base = Math.round(45 + v * 210);
        g.fillStyle = `rgb(${base},${base},${base + 3})`;
        g.fillRect(c * cw, r * ch, cw + 0.5, ch);
        g.fillStyle = "rgba(0,0,0,.2)"; // faint grid, like character cells
        g.fillRect(c * cw + cw - dpr, r * ch, dpr, ch);
        g.fillRect(c * cw, r * ch + ch - dpr, cw, dpr);
      }
    };
    g.fillStyle = "#08070b"; g.fillRect(0, 0, cv.width, cv.height);
    if (!animate) { for (let r = 0; r < rows; r++) paintRow(r); if (window.LoupyGPU) LoupyGPU.dirty(); return; }
    let r = 0;
    const tok = state.typeToken;
    (function step() {
      if (tok !== state.typeToken || !cv.isConnected) return;
      for (let k = 0; k < 2 && r < rows; k++, r++) paintRow(r);
      if (window.LoupyGPU) LoupyGPU.dirtyCanvas(cv);
      if (r < rows) requestAnimationFrame(step);
    })();
  }

  /* ------------------------------------------------------------------
     Small scope box: a live waveform (real audio when music is on)
     ------------------------------------------------------------------ */
  let scopeRAF = 0;
  function startScope(cv) {
    cancelAnimationFrame(scopeRAF);
    const g = cv.getContext("2d");
    const buf = new Uint8Array(256);
    let lastDraw = 0;
    (function frame(ts) {
      if (!cv.isConnected) return;
      // ~20 fps is plenty for the little scope, and every redraw inside the
      // CRT frame makes the browser re-run the frame's filter
      if (ts - lastDraw < 50) { scopeRAF = requestAnimationFrame(frame); return; }
      lastDraw = ts;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      g.clearRect(0, 0, W, H);
      g.strokeStyle = "rgba(217,216,224,.18)";
      g.lineWidth = 1;
      for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, (H * i) / 4); g.lineTo(W, (H * i) / 4); g.stroke(); }
      g.strokeStyle = "#ffffff";
      g.lineWidth = 2 * dpr;
      if (settings.vfx) { g.shadowColor = "rgba(255,255,255,.6)"; g.shadowBlur = 6 * dpr; }
      g.beginPath();
      const live = audio && (settings.music || settings.noise);
      if (live) audio.analyser.getByteTimeDomainData(buf);
      const N = 96;
      for (let i = 0; i <= N; i++) {
        const x = (i / N) * W;
        let y;
        if (live) y = (buf[Math.floor((i / N) * 255)] / 255) * H;
        else {
          const s = ts / 1000;
          y = H / 2 + Math.sin(i * 0.22 + s * 2.2) * H * 0.18 + Math.sin(i * 0.71 - s * 3.1) * H * 0.06 + (settings.vfx ? (Math.random() - 0.5) * H * 0.03 : 0);
        }
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
      g.shadowBlur = 0;
      if (window.LoupyGPU) LoupyGPU.dirtyCanvas(cv);
      if (settings.vfx || live) scopeRAF = requestAnimationFrame(frame);
    })(performance.now());
  }

  /* ------------------------------------------------------------------
     Noise overlay
     ------------------------------------------------------------------ */
  const noiseCanvas = $("#noise"); // legacy canvas noise, replaced by the .static overlay
  let noiseTimer = 0;
  function startNoise() {
    stopNoise();
    if (!noiseCanvas) return;
    const w = 200, h = 120;
    noiseCanvas.width = w; noiseCanvas.height = h;
    const g = noiseCanvas.getContext("2d");
    const img = g.createImageData(w, h);
    const tick = () => {
      if (!document.hidden) {
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) { const v = (Math.random() * 255) | 0; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
        g.putImageData(img, 0, 0);
      }
    };
    tick();
    noiseTimer = setInterval(tick, 66);
  }
  function stopNoise() { clearInterval(noiseTimer); }

  /* ------------------------------------------------------------------
     Sound (Howler.js): three layers, like a real terminal room
       ambience/noise.ogg  looping room/server noise
       bgm/bgm.ogg         looping background music
       sfx/welcome.ogg     one-shot chime on the intro
     The files are placeholders: drop new .ogg files at the same paths.
     ------------------------------------------------------------------ */
  const H = window.Howl ? {
    noise: new Howl({ src: ["assets/audio/ambience/noise.ogg"], loop: true, volume: 0.35, preload: true }),
    bgm: new Howl({ src: ["assets/audio/bgm/bgm.ogg"], loop: true, volume: 0.5, preload: true }),
    welcome: new Howl({ src: ["assets/audio/sfx/welcome.ogg"], volume: 0.7, preload: true })
  } : null;
  let audio = null; // { analyser } for the scope box
  function audioGraph() {
    if (audio || !window.Howler || !Howler.ctx || !Howler.masterGain) return audio;
    const analyser = Howler.ctx.createAnalyser();
    analyser.fftSize = 512;
    Howler.masterGain.connect(analyser);
    audio = { ctx: Howler.ctx, analyser };
    return audio;
  }
  function fadeIn(h, vol) {
    if (!h) return;
    if (!h.playing()) { h.volume(0); h.play(); }
    h.fade(h.volume(), vol, 1200);
  }
  function fadeOut(h, still) {
    if (!h || !h.playing()) return;
    h.fade(h.volume(), 0, 500);
    h.once("fade", () => { if (!still()) h.pause(); });
  }
  // start or stop each layer to match the Music and Noise settings
  function audioOn() {
    if (!H) return;
    settings.noise ? fadeIn(H.noise, 0.35) : fadeOut(H.noise, () => settings.noise);
    settings.music ? fadeIn(H.bgm, 0.5) : fadeOut(H.bgm, () => settings.music);
    audioGraph();
    const s = $("#scope"); if (s) startScope(s);
  }
  function audioOff() { if (H) { fadeOut(H.noise, () => settings.noise); fadeOut(H.bgm, () => settings.music); } }
  function playWelcome() { if (H && settings.music) H.welcome.play(); }
  function blip(freq = 880, vol = 0.02) {
    if (!settings.music || !audioGraph() || audio.ctx.state !== "running") return;
    const ctx = audio.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "square"; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
    o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.06);
  }
  // browsers only allow sound after a first click or key press
  const unlock = () => { audioOn(); removeEventListener("pointerdown", unlock); removeEventListener("keydown", unlock); };
  addEventListener("pointerdown", unlock);
  addEventListener("keydown", unlock);

  /* ------------------------------------------------------------------
     Flare: the glare drifts slowly after the mouse
     ------------------------------------------------------------------ */
  const flare = $("#flare");
  // offsets are in % of the screen; the layer is moved with transform only
  const fl = { x: 8, y: -8, tx: 8, ty: -8, running: false };
  // the shader's flare centre, in px (same place the CSS flare layer puts it)
  function gpuFlare() { if (window.LoupyGPU) LoupyGPU.flare(innerWidth * (0.5 + fl.x / 100), innerHeight * (0.5 + fl.y / 100)); }
  function flareStep() {
    fl.x += (fl.tx - fl.x) * 0.06; fl.y += (fl.ty - fl.y) * 0.06;
    flare.style.setProperty("--fx", (fl.x / 2).toFixed(2) + "%");
    flare.style.setProperty("--fy", (fl.y / 2).toFixed(2) + "%");
    gpuFlare();
    if (Math.abs(fl.tx - fl.x) + Math.abs(fl.ty - fl.y) > 0.05 && fxOn("flare")) requestAnimationFrame(flareStep);
    else fl.running = false;
  }
  addEventListener("pointermove", (e) => {
    fl.tx = -15 + (e.clientX / innerWidth) * 30; fl.ty = -20 + (e.clientY / innerHeight) * 25;
    if (!fl.running && fxOn("flare")) { fl.running = true; requestAnimationFrame(flareStep); }
  }, { passive: true });

  /* ------------------------------------------------------------------
     The character grid. Everything (text, logo, portrait, cursor) snaps
     to one grid of monospace cells, whose origin is the first character
     of the content pane.
     ------------------------------------------------------------------ */
  const cursorEl = $("#cursor");
  const cell = { w: 8, h: 18 };
  const grid = { x: 0, y: 0 };
  function measureCell() {
    const fs = parseFloat(getComputedStyle(el.body).fontSize) || 14;
    cell.h = Math.round(fs * 1.45);
    document.documentElement.style.setProperty("--lh", cell.h + "px");
    const probe = document.createElement("span");
    probe.textContent = "M".repeat(40);
    probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre;font:inherit";
    el.body.appendChild(probe);
    cell.w = probe.getBoundingClientRect().width / 40;
    probe.remove();
    cursorEl.style.width = cell.w + "px";
    cursorEl.style.height = cell.h + "px";
  }

  const mod = (a, n) => ((a % n) + n) % n;
  // nudge an element (with a transform) so its top-left lands on the grid
  function snap(node, axis = "xy") {
    if (!node) return;
    node.style.translate = "none";
    const r = node.getBoundingClientRect();
    let dx = axis.includes("x") ? mod(grid.x - r.left, cell.w) : 0;
    let dy = axis.includes("y") ? mod(grid.y - r.top, cell.h) : 0;
    if (dx > cell.w / 2) dx -= cell.w;
    if (dy > cell.h / 2) dy -= cell.h;
    node.style.translate = `${dx.toFixed(2)}px ${dy.toFixed(2)}px`;
  }

  function sizeLogo() {
    // one logo cell = one character cell, scaled by a whole number to fill the box
    const box = logoImg.closest(".logo-cell");
    const cols = LOGO_ART[0].length, rows = LOGO_ART.length;
    const k = Math.max(1, Math.min(Math.floor((box.clientWidth - 2 * cell.w) / (cols * cell.w)), Math.floor((box.clientHeight - cell.h) / (rows * cell.h))));
    logoImg.style.width = cols * cell.w * k + "px";
    logoImg.style.height = rows * cell.h * k + "px";
    logoFx && logoFx.containers.forEach((c) => c.querySelectorAll("img").forEach((i) => { i.style.width = logoImg.style.width; i.style.height = logoImg.style.height; }));
  }

  function alignGrid() {
    if (innerWidth <= 820) return; // the stacked phone layout scrolls freely
    const c = el.content, cs = getComputedStyle(c), r = c.getBoundingClientRect();
    grid.x = r.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth || 0);
    grid.y = r.top + parseFloat(cs.paddingTop);
    sizeLogo();
    [el.menu, el.settings, $(".logo-cell > div"), $(".side-top .loader-wrap"), $(".foot-left .ft"), $(".prompt .pl")].forEach((n) => snap(n));
    snap($(".tagline .mq-wrap"));
    snap($(".side-title span"));
    snap($("#hint"));
    const pc = $("#portrait"); if (pc) snap(pc.parentElement);
    const sc = $(".scope"); if (sc) snap(sc);
  }
  addEventListener("resize", () => { measureCell(); alignGrid(); });

  /* With the GPU curve on, the page is drawn bent but the browser still
     hit-tests the flat page. So the frame ignores the pointer, and clicks,
     hover and the wheel go to whatever is drawn under the pointer. */
  const gpuCurve = () => el.body.classList.contains("gpu") && fxOn("curve");
  // hit-testing the curved screen forces a style pass, so reuse the last answer
  // for the same point within one frame
  let pickMemo = { x: NaN, y: NaN, at: 0, t: null };
  function pickAt(x, y) {
    const now = performance.now();
    if (x === pickMemo.x && y === pickMemo.y && now - pickMemo.at < 16 && (!pickMemo.t || pickMemo.t.isConnected)) return pickMemo.t;
    const [sx, sy] = sourcePoint(x, y);
    warp.frame.style.pointerEvents = "auto";
    const t = document.elementFromPoint(sx, sy);
    warp.frame.style.pointerEvents = "";
    const r = t && warp.frame.contains(t) ? t : null;
    pickMemo = { x, y, at: now, t: r };
    return r;
  }
  const HOV = "a, button, .entry, .setting, .lnk-open";
  let hovEl = null;
  function setHover(t) {
    const h = t && t.closest(HOV);
    if (h === hovEl) return;
    if (hovEl) hovEl.classList.remove("hov");
    hovEl = h;
    if (hovEl) hovEl.classList.add("hov");
  }
  // hover on the curved screen: at most once per frame, however fast the mouse reports
  let hovXY = null, hovRAF = 0;
  document.addEventListener("pointermove", (e) => {
    hovXY = [e.clientX, e.clientY];
    if (hovRAF) return;
    hovRAF = requestAnimationFrame(() => { hovRAF = 0; if (gpuCurve()) setHover(pickAt(hovXY[0], hovXY[1])); else if (hovEl) setHover(null); });
  }, { passive: true });
  document.addEventListener("click", (e) => {
    if (!gpuCurve() || !e.isTrusted || warp.frame.contains(e.target)) return;
    const t = pickAt(e.clientX, e.clientY);
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    if (t.matches("input, textarea")) { t.focus(); return; }
    (t.closest("a, button, label, .entry, .setting, .lnk-open") || t).click();
  }, true);
  document.addEventListener("wheel", (e) => {
    if (!gpuCurve()) return;
    let t = pickAt(e.clientX, e.clientY);
    while (t && t !== warp.frame) {
      const oy = getComputedStyle(t).overflowY;
      if ((oy === "auto" || oy === "scroll") && t.scrollHeight > t.clientHeight) { t.scrollBy({ top: e.deltaY, left: e.deltaX }); e.preventDefault(); return; }
      t = t.parentElement;
    }
  }, { passive: false });

  if (matchMedia("(pointer: fine)").matches) {
    el.body.classList.add("gridcursor");
    let lastX = -1, lastY = -1;
    document.addEventListener("pointermove", (e) => {
      // the pointer is on the curved picture: find the character it is over
      // in the flat page, snap to that cell, then draw it where the curve shows it
      const [sx, sy] = sourcePoint(e.clientX, e.clientY);
      const x = grid.x + Math.floor((sx - grid.x) / cell.w) * cell.w;
      const y = grid.y + Math.floor((sy - grid.y) / cell.h) * cell.h;
      cursorEl.classList.remove("away");
      if (x === lastX && y === lastY) return;
      lastX = x; lastY = y;
      const t0 = gpuCurve() ? pickAt(e.clientX, e.clientY) || e.target : e.target;
      // GPU view: the shader draws the cursor itself, bent with the page
      if (window.LoupyGPU && LoupyGPU.active) LoupyGPU.cursor(x, y, cell.w, cell.h, true, !!(t0.closest && t0.closest("a, button, input, .entry")));
      const [wx, wy] = curvePoint(x, y);
      cursorEl.style.transform = `translate(${wx.toFixed(1)}px, ${wy.toFixed(1)}px)`;
      const t = t0;
      cursorEl.classList.toggle("hover", !!(t.closest && t.closest("a, button, input, .entry")));
    }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => { cursorEl.classList.add("away"); if (window.LoupyGPU) LoupyGPU.cursor(0, 0, 0, 0, false, false); });
  }

  /* ------------------------------------------------------------------
     ASCII loader in the top-right cell: spins while something loads,
     then shows a "ready" disk.
     ------------------------------------------------------------------ */
  const loaderEl = $("#loader"), loaderStatus = $("#loaderStatus");
  // 8 needle positions on a little spinning disk: [row, col, char]
  const NEEDLE = [[1, 4, "|"], [1, 5, "/"], [2, 5, "-"], [3, 5, "\\"], [3, 4, "|"], [3, 3, "/"], [2, 3, "-"], [1, 3, "\\"]];
  const DISK = ["  .---.  ", " /     \\ ", "|   o   |", " \\     / ", "  '---'  "];
  const DISK_OK = ["  .---.  ", " / \\ / \\ ", "|  OK!  |", " \\ / \\ / ", "  '---'  "];
  let loaderTimer = 0, loaderFrame = 0, loaderEnd = 0, loaderStart = 0;
  function diskFrame(i) {
    const rows = DISK.map((r) => r.split(""));
    const [r, c, ch] = NEEDLE[i % NEEDLE.length];
    rows[r][c + 1] = ch;
    return rows.map((r) => r.join("")).join("\n");
  }
  function bar(p) {
    const n = 10, f = Math.round(p * n);
    return "[" + "#".repeat(f) + ".".repeat(n - f) + "] " + String(Math.round(p * 100)).padStart(3, " ") + "%";
  }
  function loaderStartFor(ms) {
    clearInterval(loaderTimer);
    if (window.LoupySkull && fxOn("skull")) {
      const sk = $("#skull"), r = el.content.getBoundingClientRect();
      Object.assign(sk.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
      LoupySkull.flash(Math.min(ms * 0.6, 380)); // short, sharp flash
    }
    loaderStart = performance.now();
    loaderEnd = loaderStart + ms;
    loaderEl.classList.remove("ok");
    const tick = () => {
      const now = performance.now();
      const p = Math.min(1, (now - loaderStart) / Math.max(1, loaderEnd - loaderStart));
      loaderEl.textContent = diskFrame(loaderFrame++);
      loaderStatus.textContent = bar(p);
      if (p >= 1 && pageLoaded) loaderDone();
    };
    tick();
    loaderTimer = setInterval(tick, 90);
  }
  function loaderDone() {
    clearInterval(loaderTimer);
    loaderEl.classList.add("ok");
    loaderEl.textContent = DISK_OK.join("\n");
    loaderStatus.textContent = settings.lang === "fr" ? "PRÊT." : "READY.";
  }
  let pageLoaded = document.readyState === "complete";
  addEventListener("load", () => { pageLoaded = true; });

  /* ------------------------------------------------------------------
     Intro (RPST logo) + boot sequence: once per session, skippable
     ------------------------------------------------------------------ */
  const bootEl = $("#boot"), bootText = $("#bootText"), introEl = $("#intro");
  let bootActive = false, bootTimer = 0, phase = "";
  const BOOT = [
    "LoupyOS BIOS v1.3    (c) RPST 2010-" + new Date().getFullYear(),
    "",
    "CPU .............. CREATIVE GENERALIST",
    "Memory test ...... 640K OK",
    "Detecting drives . A:\\GAMES  B:\\MUSIC  C:\\LOUPY",
    "",
    "Loading LOUPY.SYS ........ OK",
    "Loading CRT.DRV .......... OK",
    "Loading IDEAS.DAT ........ OK",
    "Mounting C:\\LOUPY ........ OK",
    "",
    "C:\\> LOUPYBOY.EXE"
  ];
  function startBoot() {
    let booted = false;
    try { booted = sessionStorage.getItem("loupyos-booted"); } catch (e) {}
    if (booted || !settings.vfx) {
      bootEl.classList.add("hidden");
      audioOn(); // plays now, or on the first click
      return;
    }
    try { sessionStorage.setItem("loupyos-booted", "1"); } catch (e) {}
    bootActive = true;
    phase = "intro";
    playWelcome();
    bootTimer = setTimeout(startBootText, 3900); // one loop of the RPST gif
  }
  function startBootText() {
    if (!bootActive) return;
    clearTimeout(bootTimer);
    phase = "text";
    introEl.classList.add("gone");
    setTimeout(audioOn, 300);
    let line = 0, ch = 0, out = "";
    const tick = () => {
      if (!bootActive) return;
      const L = BOOT[line];
      if (L === undefined) { bootTimer = setTimeout(endBoot, 420); return; }
      ch += 4;
      if (ch >= L.length) { out += L + "\n"; line++; ch = 0; bootText.textContent = out + "_"; bootTimer = setTimeout(tick, L ? 70 : 40); }
      else { bootText.textContent = out + L.slice(0, ch) + "_"; bootTimer = setTimeout(tick, 16); }
    };
    tick();
  }
  function skipBoot() { if (phase === "intro") startBootText(); else endBoot(); }
  function endBoot() {
    if (!bootActive) return;
    bootActive = false;
    clearTimeout(bootTimer);
    bootEl.classList.add("out");
    el.crt.classList.add("jolt");
    audioOn();
    setTimeout(() => { bootEl.classList.add("hidden"); el.crt.classList.remove("jolt"); drawLogo(true); if (window.LoupyGPU && LoupyGPU.active && fxOn("tear")) LoupyGPU.burst(true); alignGrid(); }, 360);
  }
  bootEl.addEventListener("click", skipBoot);

  /* ------------------------------------------------------------------
     Auto quality: if the page runs below ~28 fps for a few seconds, switch
     off the heaviest effects one at a time (for this visit only; they are
     marked with * in Settings and can be switched back on)
     ------------------------------------------------------------------ */
  var autoOff = new Set();
  var lastFps = 0;
  var autoGuard = { userOn: new Set() };
  (function () {
    const HEAVY = ["hbloom", "bloom", "curve"];
    let frames = 0, start = 0, slow = 0;
    function tick(t) {
      if (!start) start = t;
      frames++;
      if (t - start >= 2500) {
        const fps = (frames * 1000) / (t - start);
        lastFps = fps;
        frames = 0; start = t;
        if (!document.hidden && !bootActive && settings.vfx && fps < 28) slow++; else slow = 0;
        if (slow >= 2) {
          slow = 0;
          const k = HEAVY.find((x) => settings.fx[x] && !autoGuard.userOn.has(x) && !autoOff.has(x));
          if (k) { settings.fx[k] = false; autoOff.add(k); renderSettings(); buildFx(); }
        }
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  })();
  // auto-disabled effects are not saved: restore them for the next visit
  const saveSettingsRaw = saveSettings;
  saveSettings = function () {
    const back = [...autoOff];
    back.forEach((k) => (settings.fx[k] = true));
    saveSettingsRaw();
    back.forEach((k) => (settings.fx[k] = false));
  };

  /* ------------------------------------------------------------------
     Start
     ------------------------------------------------------------------ */
  renderChrome();
  window.addEventListener("hashchange", onHash);
  if (window.LoupySkull) LoupySkull.attach($("#skull"));
  measureCell();
  renderLogo();
  initLogoGlitch();
  onHash();
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => { measureCell(); render(false); });
  loaderStartFor(1600);
  var loaderReady = true;
  buildFx();
  if (window.LoupyGPU) {
    LoupyGPU.init({ canvas: $("#gpuView"), root: el.crt, frame: warp.frame, skull: $("#skull"), statics: ["assets/img/ui/static1.png", "assets/img/ui/static2.png"], skip: [".static", ".scanlines", ".glow", ".flare", "#skull", "#cursor", "#gpuView"].map((q) => $(q)).filter(Boolean) })
      .then((ok) => { if (ok) { gpuFlare(); buildFx(); } })
      .catch((e) => console.warn("GPU renderer unavailable:", e));
  }
  scheduleGlitch();
  startBoot();
})();
