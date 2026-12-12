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
    music: false // browsers block autoplay; always starts off
  };
  function saveSettings() {
    try { localStorage.setItem(STORE, JSON.stringify({ lang: settings.lang, vfx: settings.vfx })); } catch (e) {}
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
    el.body.classList.toggle("vfx", settings.vfx);
    renderSettings();
  }

  function renderSettings() {
    const onoff = (b) => t(b ? UI.on : UI.off);
    el.settings.innerHTML = [
      ["lang", `${t(UI.language)} = ${settings.lang.toUpperCase()};`],
      ["vfx", `VFX = ${onoff(settings.vfx)};`],
      ["music", `${t(UI.music)} = ${onoff(settings.music)};`]
    ].map(([k, label]) => `<li><button type="button" class="setting" data-setting="${k}">${esc(label)}</button></li>`).join("");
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
    if (bootActive) { endBoot(); e.preventDefault(); return; }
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
    const b = e.target.closest("[data-setting]");
    if (!b) return;
    const k = b.dataset.setting;
    if (k === "lang") setLang(settings.lang === "en" ? "fr" : "en");
    if (k === "vfx") setVfx(!settings.vfx);
    if (k === "music") setMusic(!settings.music);
    const again = el.settings.querySelector(`[data-setting="${k}"]`);
    if (again) again.focus();
  });

  function setLang(l) { settings.lang = l; saveSettings(); renderChrome(); render(false); }
  function setVfx(v) {
    settings.vfx = v; saveSettings(); renderChrome();
    if (v) startNoise(); else stopNoise();
    buildWarp();
  }
  function setMusic(v) { settings.music = v; renderSettings(); v ? audioOn() : audioOff(); }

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
        ["MUSIC ON|OFF", en ? "ambient music" : "musique d'ambiance"],
        ["WHOAMI", en ? "who is Loupyboy?" : "qui est Loupyboy ?"],
        ["HIRE", en ? "work with me" : "travailler avec moi"],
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
    whoami() { go(find("about/whoami")); return true; },
    hire() { go(find("contracts/help")); return true; },
    contact() { go(find("contact")); return true; },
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
     and page titles; the SVG filter in index.html tears and curves the
     whole screen.
     ------------------------------------------------------------------ */
  const PG = window.PowerGlitch;
  function glitchOnce(target, strong) {
    if (!PG || !settings.vfx || !target) return;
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
    if (glitch && logoFx && settings.vfx) logoFx.startGlitch();
  }

  // --- CRT curvature + tearing (SVG filter, Chromium/Firefox desktop) ---
  const warp = {
    filter: $("#crtFilter"), map: $("#warpMap"), disp: $("#warpDisp"),
    band: $("#tearBand"), tear: $("#tearDisp"), frame: $(".frame")
  };
  const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);
  const warpOK = () => !isSafari && warp.filter && innerWidth > 820;
  const CURVE = 0.022; // fisheye strength

  function buildWarp() {
    const on = settings.vfx && warpOK();
    el.body.classList.toggle("warp", on);
    if (!on) return;
    const W = warp.frame.offsetWidth, H = warp.frame.offsetHeight;
    if (!W || !H) return;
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
    warp.filter.setAttribute("width", W);
    warp.filter.setAttribute("height", H);
    warp.map.setAttribute("href", cv.toDataURL());
    warp.map.setAttribute("width", W);
    warp.map.setAttribute("height", H);
    warp.disp.setAttribute("scale", scale);
    warp.band.setAttribute("width", W);
  }
  new ResizeObserver(() => buildWarp()).observe(warp.frame);

  function tear() {
    if (!el.body.classList.contains("warp") || document.hidden) return;
    const H = warp.frame.offsetHeight;
    let steps = 2 + ((Math.random() * 4) | 0);
    (function step() {
      if (steps-- <= 0) { warp.tear.setAttribute("scale", 0); return; }
      warp.band.setAttribute("y", Math.random() * H);
      warp.band.setAttribute("height", 3 + Math.random() * 40);
      warp.tear.setAttribute("scale", (Math.random() < 0.5 ? -1 : 1) * (12 + Math.random() * 46));
      setTimeout(step, 35 + Math.random() * 60);
    })();
  }

  function scheduleGlitch() {
    setTimeout(() => {
      if (settings.vfx && !document.hidden) {
        const roll = Math.random();
        if (roll < 0.45) drawLogo(true);
        else if (roll < 0.8) tear();
        else { drawLogo(true); tear(); el.crt.classList.add("jolt"); setTimeout(() => el.crt.classList.remove("jolt"), 200); }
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
  let portraitCells = null;
  const PCOLS = 48, PROWS = 37;

  function portraitData() {
    if (portraitCells) return portraitCells;
    if (!portraitImg.complete || !portraitImg.naturalWidth) return null;
    const c = document.createElement("canvas");
    c.width = PCOLS; c.height = PROWS;
    const g = c.getContext("2d");
    // cover-crop to the grid's aspect ratio
    const ar = PCOLS / (PROWS * 1.0), iw = portraitImg.naturalWidth, ih = portraitImg.naturalHeight;
    let sw = iw, sh = iw / ar; if (sh > ih) { sh = ih; sw = ih * ar; }
    g.drawImage(portraitImg, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, PCOLS, PROWS);
    const d = g.getImageData(0, 0, PCOLS, PROWS).data;
    const lum = [];
    for (let i = 0; i < PCOLS * PROWS; i++) lum.push(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
    // auto-levels: stretch the 5th–95th percentile to full range for a punchy look
    const sorted = lum.slice().sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.05)], hi = sorted[Math.floor(sorted.length * 0.95)];
    portraitCells = lum.map((l) => {
      const v = Math.min(1, Math.max(0, (l - lo) / Math.max(1, hi - lo)));
      return Math.round(Math.pow(v, 1.15) * 5) / 5; // 6 gray levels
    });
    return portraitCells;
  }

  function drawPortrait(cv, animate) {
    const cells = portraitData();
    if (!cells) { portraitImg.onload = () => { const c = $("#portrait"); if (c) drawPortrait(c, animate); }; return; }
    const g = cv.getContext("2d");
    const cw = cv.width / PCOLS, ch = cv.height / PROWS;
    const paintRow = (r) => {
      for (let c = 0; c < PCOLS; c++) {
        const v = cells[r * PCOLS + c];
        const base = Math.round(45 + v * 210);
        g.fillStyle = `rgb(${base},${base},${base + 3})`;
        g.fillRect(c * cw, r * ch, cw, ch);
        g.fillStyle = "rgba(0,0,0,.18)"; // faint grid, like character cells
        g.fillRect(c * cw + cw - 1, r * ch, 1, ch);
        g.fillRect(c * cw, r * ch + ch - 1, cw, 1);
      }
    };
    g.fillStyle = "#0d0c11"; g.fillRect(0, 0, cv.width, cv.height);
    if (!animate) { for (let r = 0; r < PROWS; r++) paintRow(r); return; }
    let r = 0;
    const tok = state.typeToken;
    (function step() {
      if (tok !== state.typeToken || !cv.isConnected) return;
      for (let k = 0; k < 2 && r < PROWS; k++, r++) paintRow(r);
      if (r < PROWS) requestAnimationFrame(step);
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
    (function frame(ts) {
      if (!cv.isConnected) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      g.clearRect(0, 0, W, H);
      g.strokeStyle = "rgba(217,216,224,.18)";
      g.lineWidth = 1;
      for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, (H * i) / 4); g.lineTo(W, (H * i) / 4); g.stroke(); }
      g.strokeStyle = "#f2f1f6";
      g.lineWidth = 2 * dpr;
      if (settings.vfx) { g.shadowColor = "rgba(255,255,255,.6)"; g.shadowBlur = 6 * dpr; }
      g.beginPath();
      const live = audio && settings.music;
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
      if (settings.vfx || live) scopeRAF = requestAnimationFrame(frame);
    })(performance.now());
  }

  /* ------------------------------------------------------------------
     Noise overlay
     ------------------------------------------------------------------ */
  const noiseCanvas = $("#noise");
  let noiseTimer = 0;
  function startNoise() {
    stopNoise();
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
     Sound: a small procedural ambient loop + UI blips (Web Audio)
     ------------------------------------------------------------------ */
  let audio = null;
  function audioInit() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    const master = ctx.createGain(); master.gain.value = 0;
    const analyser = ctx.createAnalyser(); analyser.fftSize = 512;
    master.connect(analyser); analyser.connect(ctx.destination);

    // drone
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 380; lp.Q.value = 4;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 220;
    lfo.connect(lfoGain); lfoGain.connect(lp.frequency); lfo.start();
    const droneGain = ctx.createGain(); droneGain.gain.value = 0.22;
    [55, 55.35, 82.4].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = i === 2 ? "triangle" : "sawtooth"; o.frequency.value = f;
      o.connect(lp); o.start();
    });
    lp.connect(droneGain); droneGain.connect(master);

    // echoing arpeggio
    const delay = ctx.createDelay(); delay.delayTime.value = 0.42;
    const fb = ctx.createGain(); fb.gain.value = 0.38;
    delay.connect(fb); fb.connect(delay); delay.connect(master);
    const notes = [220, 261.6, 293.7, 329.6, 392, 440, 523.3];
    let next = ctx.currentTime + 0.5;
    const sched = setInterval(() => {
      while (next < ctx.currentTime + 1) {
        if (Math.random() < 0.55) {
          const o = ctx.createOscillator(); o.type = "square";
          o.frequency.value = notes[(Math.random() * notes.length) | 0] * (Math.random() < 0.2 ? 2 : 1);
          const gn = ctx.createGain(); gn.gain.setValueAtTime(0.0001, next);
          gn.gain.exponentialRampToValueAtTime(0.035, next + 0.01);
          gn.gain.exponentialRampToValueAtTime(0.0001, next + 0.35);
          const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 1400;
          o.connect(f); f.connect(gn); gn.connect(master); gn.connect(delay);
          o.start(next); o.stop(next + 0.4);
        }
        next += 0.25;
      }
    }, 200);
    return { ctx, master, analyser, sched };
  }
  function audioOn() {
    if (!audio) audio = audioInit();
    if (!audio) return;
    audio.ctx.resume();
    audio.master.gain.cancelScheduledValues(audio.ctx.currentTime);
    audio.master.gain.setTargetAtTime(0.5, audio.ctx.currentTime, 0.6);
    const s = $("#scope"); if (s) startScope(s);
  }
  function audioOff() {
    if (!audio) return;
    audio.master.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.2);
    setTimeout(() => { if (!settings.music) audio.ctx.suspend(); }, 900);
  }
  function blip(freq = 880, vol = 0.02) {
    if (!audio || !settings.music) return;
    const ctx = audio.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "square"; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
    o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.06);
  }

  /* ------------------------------------------------------------------
     Red block cursor, snapped to the character grid (mouse only)
     ------------------------------------------------------------------ */
  const cursorEl = $("#cursor");
  const cell = { w: 8, h: 16 };
  function measureCell() {
    const probe = document.createElement("span");
    probe.textContent = "MMMMMMMMMM";
    probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre;font:inherit;line-height:1.45";
    document.body.appendChild(probe);
    const r = probe.getBoundingClientRect();
    cell.w = r.width / 10; cell.h = r.height;
    probe.remove();
    cursorEl.style.width = cell.w + "px";
    cursorEl.style.height = cell.h + "px";
  }
  if (matchMedia("(pointer: fine)").matches) {
    el.body.classList.add("gridcursor");
    measureCell();
    (document.fonts ? document.fonts.ready : Promise.resolve()).then(measureCell);
    addEventListener("resize", measureCell);
    let lastX = -1, lastY = -1;
    document.addEventListener("pointermove", (e) => {
      const x = Math.floor(e.clientX / cell.w) * cell.w;
      const y = Math.floor(e.clientY / cell.h) * cell.h;
      cursorEl.classList.remove("away");
      if (x === lastX && y === lastY) return;
      lastX = x; lastY = y;
      cursorEl.style.transform = `translate(${x}px, ${y}px)`;
      const t = e.target;
      cursorEl.classList.toggle("hover", !!(t.closest && t.closest("a, button, input, .entry")));
    }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => cursorEl.classList.add("away"));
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
     Boot sequence (once per session, VFX only, skippable)
     ------------------------------------------------------------------ */
  const bootEl = $("#boot"), bootText = $("#bootText");
  let bootActive = false, bootTimer = 0;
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
    if (booted || !settings.vfx) { bootEl.classList.add("hidden"); return; }
    try { sessionStorage.setItem("loupyos-booted", "1"); } catch (e) {}
    bootActive = true;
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
  function endBoot() {
    if (!bootActive) return;
    bootActive = false;
    clearTimeout(bootTimer);
    bootEl.classList.add("out");
    el.crt.classList.add("jolt");
    setTimeout(() => { bootEl.classList.add("hidden"); el.crt.classList.remove("jolt"); drawLogo(true); tear(); }, 360);
  }
  bootEl.addEventListener("click", endBoot);

  /* ------------------------------------------------------------------
     Start
     ------------------------------------------------------------------ */
  renderChrome();
  window.addEventListener("hashchange", onHash);
  renderLogo();
  initLogoGlitch();
  onHash();
  loaderStartFor(1600);
  var loaderReady = true;
  buildWarp();
  if (settings.vfx) startNoise();
  scheduleGlitch();
  startBoot();
})();
