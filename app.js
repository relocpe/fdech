(() => {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const bootOverlay = document.getElementById("boot-overlay");
  const bootBar = document.getElementById("boot-bar");
  const bootStatus = document.getElementById("boot-status");
  const bootLog = document.getElementById("boot-log");
  const vmBadge = document.getElementById("vm-badge");
  const strip = document.getElementById("strip");
  const clockEl = document.getElementById("clock");
  const launcher = document.getElementById("launcher");
  const launcherInput = document.getElementById("launcher-input");
  const launcherList = document.getElementById("launcher-list");
  const toastsEl = document.getElementById("toasts");

  let emulator = null;
  let vmReady = false;
  let bootStart = performance.now();
  let bootBuffer = "";
  let currentWs = 0;
  let focusedCol = 0;
  let nextWinId = 10;

  // Real xterm instances mapped by serial port (0 = ttyS0, 1 = ttyS1)
  const terms = {};
  const fitAddons = {};
  const pendingBytes = { 0: [], 1: [] };

  const workspaces = [
    [
      { id: 1, kind: "term", serial: 0, title: "ttyS0 — bash (ФДЕЧ)" },
      { id: 2, kind: "info", title: "О системе ФДЕЧ" },
    ],
    [
      { id: 3, kind: "term", serial: 1, title: "ttyS1 — bash (второй порт)" },
    ],
    [],
  ];

  function updateClock() {
    const d = new Date();
    clockEl.textContent = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  updateClock();
  setInterval(updateClock, 15000);

  function notify(title, text) {
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = "<strong>" + title + "</strong>" + text;
    toastsEl.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  function sendToLinux(cmd, serial = 0) {
    if (!emulator) return;
    if (serial === 1 && typeof emulator.serial1_send === "function") {
      emulator.serial1_send(cmd);
    } else {
      emulator.serial0_send(cmd);
    }
  }

  function ensureTerm(serial) {
    if (terms[serial]) return terms[serial];
    const TerminalCtor = window.Terminal;
    const FitCtor = window.FitAddon && window.FitAddon.FitAddon;
    const term = new TerminalCtor({
      cursorBlink: !reducedMotion,
      fontFamily: '"JetBrains Mono", "IBM Plex Mono", "DejaVu Sans Mono", monospace',
      fontSize: 13,
      lineHeight: 1.32,
      theme: {
        background: "#0F171F",
        foreground: "#E7E1D4",
        cursor: "#EABA48",
        cursorAccent: "#0F171F",
        selectionBackground: "rgba(234, 186, 72, 0.28)",
        black: "#0F171F",
        red: "#E7A08C",
        green: "#A7C98A",
        yellow: "#EABA48",
        blue: "#7EA6C9",
        magenta: "#C4A4C9",
        cyan: "#82C2BE",
        white: "#E7E1D4",
        brightBlack: "#55687A",
        brightYellow: "#F3CE6E",
        brightWhite: "#FFFFFF",
      },
    });
    const fit = FitCtor ? new FitCtor() : null;
    if (fit) term.loadAddon(fit);
    term.onData((data) => sendToLinux(data, serial));
    terms[serial] = term;
    fitAddons[serial] = fit;
    return term;
  }

  function fitVisibleTerms() {
    Object.keys(fitAddons).forEach((k) => {
      const fit = fitAddons[k];
      const term = terms[k];
      if (fit && term && term.element && term.element.isConnected) {
        try { fit.fit(); } catch (_) {}
      }
    });
  }

  function renderStrip() {
    const cols = workspaces[currentWs];
    strip.innerHTML = "";
    if (!cols.length) {
      const empty = document.createElement("div");
      empty.style.margin = "auto";
      empty.style.color = "#9AABBA";
      empty.style.fontSize = "13px";
      empty.textContent = "Пустой стол. Нажмите Alt+Enter или «Программы», чтобы открыть терминал.";
      strip.appendChild(empty);
      return;
    }
    if (focusedCol >= cols.length) focusedCol = cols.length - 1;
    if (focusedCol < 0) focusedCol = 0;

    cols.forEach((w, idx) => {
      const sec = document.createElement("section");
      sec.className = "col" + (w.kind === "info" ? " narrow" : "") + (idx === focusedCol ? " focused" : "");
      sec.dataset.idx = String(idx);
      sec.addEventListener("mousedown", () => setFocus(idx, false));

      const head = document.createElement("div");
      head.className = "col-head";
      head.innerHTML = '<span class="col-title">' + w.title + '</span>';
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "col-close";
      closeBtn.setAttribute("aria-label", "Закрыть " + w.title);
      closeBtn.textContent = "×";
      closeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        closeCol(idx);
      });
      head.appendChild(closeBtn);
      sec.appendChild(head);

      const body = document.createElement("div");
      body.className = "col-body";

      if (w.kind === "term") {
        const wrap = document.createElement("div");
        wrap.className = "term-wrap";
        body.appendChild(wrap);
        sec.appendChild(body);
        strip.appendChild(sec);

        const term = ensureTerm(w.serial);
        if (!term.element) {
          term.open(wrap);
          if (pendingBytes[w.serial].length) {
            term.write(new Uint8Array(pendingBytes[w.serial]));
            pendingBytes[w.serial] = [];
          }
        } else {
          wrap.appendChild(term.element);
        }
        if (idx === focusedCol && vmReady) {
          setTimeout(() => term.focus(), 20);
        }
      } else {
        body.className = "col-body info-body";
        body.innerHTML = [
          '<div class="info-head">',
          '  <img src="./assets/logo.png" alt="ФДЕЧ" />',
          '  <div><h2>ФДЕЧ</h2><p>Arch Linux 32 · v86 WebAssembly</p></div>',
          '</div>',
          '<div class="sec-label">Команды в живой Linux (клик выполнит в ttyS0)</div>',
          '<div class="cmd-grid">',
          '  <button class="cmd-btn" type="button" data-cmd="fastfetch"><code>fastfetch</code><span>логотип и система</span></button>',
          '  <button class="cmd-btn" type="button" data-cmd="cat /etc/os-release"><code>cat /etc/os-release</code><span>паспорт ОС</span></button>',
          '  <button class="cmd-btn" type="button" data-cmd="pacman -Q | head -n 15"><code>pacman -Q | head -n 15</code><span>пакеты Arch</span></button>',
          '  <button class="cmd-btn" type="button" data-cmd="uname -a"><code>uname -a</code><span>ядро Linux</span></button>',
          '  <button class="cmd-btn" type="button" data-cmd="sudo pacman -Syu"><code>sudo pacman -Syu</code><span>легенда чата</span></button>',
          '  <button class="cmd-btn" type="button" data-cmd="panic"><code>panic</code><span>пасхалка</span></button>',
          '</div>',
          '<div class="sec-label">Клавиши Niri-оболочки</div>',
          '<dl class="kv">',
          '  <dt>Alt + ← / →</dt><dd>фокус и прокрутка колонок</dd>',
          '  <dt>Alt + ↑ / ↓</dt><dd>переключить рабочий стол</dd>',
          '  <dt>Alt + D</dt><dd>лаунчер программ (fuzzel)</dd>',
          '  <dt>Alt + Enter</dt><dd>открыть терминал</dd>',
          '  <dt>Alt + Q</dt><dd>закрыть колонку</dd>',
          '</dl>',
        ].join("\n");
        body.querySelectorAll(".cmd-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            const cmd = btn.getAttribute("data-cmd");
            // Focus ttyS0 if on workspace 0
            currentWs = 0;
            updateWsButtons();
            if (!workspaces[0].some((x) => x.kind === "term" && x.serial === 0)) {
              workspaces[0].unshift({ id: nextWinId++, kind: "term", serial: 0, title: "ttyS0 — bash (ФДЕЧ)" });
            }
            focusedCol = workspaces[0].findIndex((x) => x.kind === "term" && x.serial === 0);
            renderStrip();
            sendToLinux(cmd + "\n", 0);
            notify("ttyS0", "Отправлено: " + cmd);
          });
        });
        sec.appendChild(body);
        strip.appendChild(sec);
      }
    });

    requestAnimationFrame(() => {
      fitVisibleTerms();
      scrollToFocused();
    });
  }

  function scrollToFocused() {
    const el = strip.querySelector('.col[data-idx="' + focusedCol + '"]');
    if (!el) return;
    strip.scrollTo({ left: Math.max(0, el.offsetLeft - 12), behavior: reducedMotion ? "auto" : "smooth" });
  }

  function setFocus(idx, scroll = true) {
    const cols = workspaces[currentWs];
    if (!cols.length) return;
    focusedCol = Math.max(0, Math.min(cols.length - 1, idx));
    strip.querySelectorAll(".col").forEach((el, i) => {
      el.classList.toggle("focused", i === focusedCol);
    });
    if (scroll) scrollToFocused();
    const w = cols[focusedCol];
    if (w && w.kind === "term" && terms[w.serial]) {
      terms[w.serial].focus();
    }
  }

  function closeCol(idx) {
    const cols = workspaces[currentWs];
    if (!cols.length) return;
    const removed = cols[idx];
    if (removed && removed.kind === "term" && currentWs === 0 && removed.serial === 0 && cols.length === 1) {
      notify("ФДЕЧ", "Основной терминал ttyS0 остался открытым.");
      return;
    }
    cols.splice(idx, 1);
    focusedCol = Math.max(0, Math.min(focusedCol, cols.length - 1));
    renderStrip();
  }

  function openTerminal() {
    const cols = workspaces[currentWs];
    const has0 = cols.some((w) => w.kind === "term" && w.serial === 0);
    const serial = has0 ? 1 : 0;
    const existing = cols.findIndex((w) => w.kind === "term" && w.serial === serial);
    if (existing >= 0) {
      setFocus(existing);
      return;
    }
    cols.push({
      id: nextWinId++,
      kind: "term",
      serial,
      title: serial === 0 ? "ttyS0 — bash (ФДЕЧ)" : "ttyS1 — bash (второй порт)",
    });
    focusedCol = cols.length - 1;
    renderStrip();
    notify("Терминал", "Открыт порт ttyS" + serial);
  }

  function openInfo() {
    const cols = workspaces[currentWs];
    const existing = cols.findIndex((w) => w.kind === "info");
    if (existing >= 0) { setFocus(existing); return; }
    cols.push({ id: nextWinId++, kind: "info", title: "О системе ФДЕЧ" });
    focusedCol = cols.length - 1;
    renderStrip();
  }

  function updateWsButtons() {
    document.querySelectorAll(".ws-btn").forEach((b) => {
      const idx = Number(b.getAttribute("data-ws"));
      const on = idx === currentWs;
      b.classList.toggle("active", on);
      b.setAttribute("aria-current", on ? "true" : "false");
    });
  }

  function switchWs(idx) {
    currentWs = Math.max(0, Math.min(workspaces.length - 1, idx));
    focusedCol = 0;
    updateWsButtons();
    renderStrip();
  }

  // Launcher (fuzzel style)
  const LAUNCHER_ITEMS = [
    { name: "Терминал (ttyS0 / ttyS1)", desc: "настоящий bash", run: () => openTerminal() },
    { name: "fastfetch", desc: "выполнить в ttyS0", run: () => sendToLinux("fastfetch\n", 0) },
    { name: "sudo pacman -Syu", desc: "легенда судо пакмана", run: () => sendToLinux("sudo pacman -Syu\n", 0) },
    { name: "pacman -Q", desc: "список установленных пакетов", run: () => sendToLinux("pacman -Q | head -n 20\n", 0) },
    { name: "panic", desc: "шуточная паника ядра", run: () => sendToLinux("panic\n", 0) },
    { name: "О системе ФДЕЧ", desc: "справка и команды", run: () => openInfo() },
    { name: "Перезагрузить VM", desc: "холодный рестарт Linux", run: () => startVM() },
  ];

  let launcherSel = 0;
  function renderLauncher(filter = "") {
    const q = filter.trim().toLowerCase();
    const list = LAUNCHER_ITEMS.filter((it) => !q || it.name.toLowerCase().includes(q) || it.desc.toLowerCase().includes(q));
    if (launcherSel >= list.length) launcherSel = 0;
    launcherList.innerHTML = "";
    list.forEach((it, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "launcher-item" + (i === launcherSel ? " sel" : "");
      btn.innerHTML = "<span>" + it.name + "</span><span>" + it.desc + "</span>";
      btn.addEventListener("click", () => {
        closeLauncher();
        it.run();
      });
      launcherList.appendChild(btn);
    });
    return list;
  }

  function openLauncher() {
    launcher.classList.remove("hidden");
    launcherInput.value = "";
    launcherSel = 0;
    renderLauncher("");
    launcherInput.focus();
  }
  function closeLauncher() {
    launcher.classList.add("hidden");
    const w = workspaces[currentWs][focusedCol];
    if (w && w.kind === "term" && terms[w.serial]) terms[w.serial].focus();
  }

  launcherInput.addEventListener("input", () => { launcherSel = 0; renderLauncher(launcherInput.value); });
  launcherInput.addEventListener("keydown", (e) => {
    const list = renderLauncher(launcherInput.value);
    if (e.key === "Escape") { e.preventDefault(); closeLauncher(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); launcherSel = Math.min(list.length - 1, launcherSel + 1); renderLauncher(launcherInput.value); }
    else if (e.key === "ArrowUp") { e.preventDefault(); launcherSel = Math.max(0, launcherSel - 1); renderLauncher(launcherInput.value); }
    else if (e.key === "Enter" && list[launcherSel]) { e.preventDefault(); const fn = list[launcherSel].run; closeLauncher(); fn(); }
  });
  launcher.addEventListener("mousedown", (e) => { if (e.target === launcher) closeLauncher(); });

  // Global keyboard shortcuts (Niri-like)
  window.addEventListener("keydown", (e) => {
    if (!e.altKey) return;
    if (e.key === "ArrowRight") { e.preventDefault(); setFocus(focusedCol + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); setFocus(focusedCol - 1); }
    else if (e.key === "ArrowDown") { e.preventDefault(); switchWs(currentWs + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); switchWs(currentWs - 1); }
    else if (e.key === "Enter") { e.preventDefault(); openTerminal(); }
    else if (e.key === "d" || e.key === "D" || e.key === "в" || e.key === "В") {
      e.preventDefault();
      if (launcher.classList.contains("hidden")) openLauncher(); else closeLauncher();
    }
    else if (e.key === "q" || e.key === "Q" || e.key === "й" || e.key === "Й") {
      e.preventDefault();
      closeCol(focusedCol);
    }
  });

  // UI buttons
  document.querySelectorAll(".ws-btn").forEach((b) => {
    b.addEventListener("click", () => switchWs(Number(b.getAttribute("data-ws"))));
  });
  document.getElementById("brand-btn").addEventListener("click", openLauncher);
  document.getElementById("launcher-btn").addEventListener("click", openLauncher);
  document.getElementById("new-term-btn").addEventListener("click", openTerminal);
  document.getElementById("reboot-btn").addEventListener("click", () => startVM());
  document.getElementById("nav-left").addEventListener("click", () => setFocus(focusedCol - 1));
  document.getElementById("nav-right").addEventListener("click", () => setFocus(focusedCol + 1));
  document.getElementById("nav-launcher").addEventListener("click", openLauncher);
  document.getElementById("nav-close").addEventListener("click", () => closeCol(focusedCol));
  window.addEventListener("resize", () => fitVisibleTerms());

  function markReady() {
    if (vmReady) return;
    vmReady = true;
    const sec = ((performance.now() - bootStart) / 1000).toFixed(1);
    bootBar.style.width = "100%";
    bootStatus.textContent = "Система загружена за " + sec + " с";
    vmBadge.textContent = "linux 6.12-lts · ttyS0 · " + sec + "s";
    vmBadge.classList.add("ready");
    window.__FDECH_READY = { bootSeconds: Number(sec) };
    setTimeout(() => {
      bootOverlay.classList.add("hidden");
      fitVisibleTerms();
      if (terms[0]) terms[0].focus();
      notify("ФДЕЧ загружен", "Реальный Arch Linux 32 готов (" + sec + " с). Попробуйте fastfetch.");
    }, reducedMotion ? 50 : 350);
  }

  function startVM() {
    if (emulator && typeof emulator.destroy === "function") {
      try { emulator.destroy(); } catch (_) {}
    }
    vmReady = false;
    bootStart = performance.now();
    bootBuffer = "";
    bootLog.textContent = "";
    bootBar.style.width = "18%";
    bootStatus.textContent = "Загрузка v86.wasm, ядра vmlinuz и initramfs…";
    bootOverlay.classList.remove("hidden");
    vmBadge.textContent = "v86 · загрузка ядра…";
    vmBadge.classList.remove("ready");
    if (terms[0]) terms[0].reset();
    if (terms[1]) terms[1].reset();

    const V86Ctor = window.V86 || window.V86Starter;
    if (!V86Ctor) {
      bootStatus.textContent = "Ошибка: не загрузился libv86.js";
      return;
    }

    emulator = new V86Ctor({
      wasm_path: "./v86/v86.wasm",
      memory_size: 256 * 1024 * 1024,
      vga_memory_size: 2 * 1024 * 1024,
      bios: { url: "./v86/seabios.bin" },
      vga_bios: { url: "./v86/vgabios.bin" },
      bzimage: { url: "./os/vmlinuz" },
      initrd: { url: "./os/initramfs.img" },
      cmdline: "console=ttyS0,115200n8 rw loglevel=4",
      filesystem: {
        baseurl: "./os/flat/",
        basefs: "./os/fs.json",
      },
      autostart: true,
    });
    window.__FDECH_VM = emulator;

    const decoder = new TextDecoder("utf-8");
    emulator.add_listener("emulator-ready", () => {
      bootBar.style.width = "42%";
      bootStatus.textContent = "Ядро Linux стартовало, монтируем 9p rootfs…";
    });

    emulator.add_listener("serial0-output-byte", (byte) => {
      if (terms[0] && terms[0].element) {
        terms[0].write(new Uint8Array([byte]));
      } else {
        pendingBytes[0].push(byte);
      }
      if (!vmReady) {
        const ch = decoder.decode(new Uint8Array([byte]), { stream: true });
        bootBuffer += ch;
        const clean = bootBuffer.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "");
        bootLog.textContent = clean.slice(-900);
        bootLog.scrollTop = bootLog.scrollHeight;
        if (clean.includes("9p") || clean.includes("virtio")) bootBar.style.width = "72%";
        if (clean.includes("fdech@fdech") || clean.includes("i use arch btw")) {
          markReady();
        }
      }
    });

    emulator.add_listener("serial1-output-byte", (byte) => {
      if (terms[1] && terms[1].element) {
        terms[1].write(new Uint8Array([byte]));
      } else {
        pendingBytes[1].push(byte);
      }
    });
  }

  renderStrip();
  startVM();
})();
