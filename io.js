(() => {
  const encoder = new TextEncoder();
  const transports = new WeakMap();

  function transport(vm) {
    if (transports.has(vm)) return transports.get(vm);
    const t = { queue: [], timer: 0, disposed: false };
    transports.set(vm, t);
    return t;
  }

  function virtio(vm) {
    return vm && vm.v86 && vm.v86.cpu && vm.v86.cpu.devices.virtio_console;
  }

  function flush(vm, t) {
    if (t.disposed) return;
    const dev = virtio(vm);
    while (t.queue.length) {
      const data = t.queue[0];
      if (dev) {
        const q = dev.virtio.queues[0];
        if (!q || !q.has_request()) break;
      }
      t.queue.shift();
      vm.bus.send("virtio-console0-input-bytes", data);
      if (!dev) break;
    }
    if (t.queue.length && !t.timer) {
      t.timer = setTimeout(() => {
        t.timer = 0;
        wake(vm);
        flush(vm, t);
      }, 2);
    }
  }

  function wake(vm) {
    try {
      const cpu = vm.v86 && vm.v86.cpu;
      if (cpu && typeof cpu.stop_idling === "function") cpu.stop_idling();
    } catch (_) {}
  }

  function send(vm, text, port = 0) {
    if (!vm) return;
    const bytes = typeof text === "string" ? encoder.encode(text) : text;
    if (!bytes.length) return;
    if (port === 0) {
      const t = transport(vm);
      // One synchronous message per normal keystroke. Only large pastes are split.
      for (let i = 0; i < bytes.length; i += 1024) {
        t.queue.push(bytes.subarray(i, Math.min(i + 1024, bytes.length)));
      }
      wake(vm);
      flush(vm, t);
    } else {
      vm.serial_send_bytes(port, bytes);
      wake(vm);
    }
  }

  function listen(vm, port, fn) {
    if (port === 0) {
      vm.add_listener("virtio-console0-output-bytes", bytes => fn(bytes.slice()));
    } else {
      let chunks = [];
      let scheduled = false;
      vm.add_listener("serial" + port + "-output-byte", byte => {
        chunks.push(byte & 255);
        if (!scheduled) {
          scheduled = true;
          queueMicrotask(() => {
            const data = Uint8Array.from(chunks);
            chunks = [];
            scheduled = false;
            fn(data);
          });
        }
      });
    }
  }

  function attachRenderer(term) {
    let fallback = false;
    const canvas = () => {
      if (fallback) return;
      fallback = true;
      try {
        if (window.CanvasAddon) term.loadAddon(new window.CanvasAddon.CanvasAddon());
      } catch (_) {}
    };
    try {
      if (window.WebglAddon) {
        const gl = new window.WebglAddon.WebglAddon();
        gl.onContextLoss(() => {
          gl.dispose();
          canvas();
        });
        term.loadAddon(gl);
        return;
      }
    } catch (_) {}
    canvas();
  }

  function resize(vm, port, cols, rows) {
    if (!vm) return;
    if (port === 0) vm.bus.send("virtio-console0-resize", [cols, rows]);
  }

  function layout(element) {
    let current = "";
    const set = value => {
      if (!value || current === value) return;
      current = value;
      element.textContent = value;
      element.dataset.layout = value;
      element.setAttribute("aria-label", "Раскладка клавиатуры: " + value);
    };
    const detect = text => {
      if (!text) return;
      for (let i = text.length - 1; i >= 0; i--) {
        const c = text[i];
        if (/[а-яёА-ЯЁ]/.test(c)) { set("RU"); return; }
        if (/[a-zA-Z]/.test(c)) { set("EN"); return; }
      }
    };
    const refresh = async () => {
      try {
        if (navigator.keyboard && navigator.keyboard.getLayoutMap) {
          const map = await navigator.keyboard.getLayoutMap();
          detect(map.get("KeyA"));
        }
      } catch (_) {}
    };
    set((navigator.language || "").toLowerCase().startsWith("ru") ? "RU" : "EN");
    window.addEventListener("keydown", e => {
      if (e.isComposing) return;
      if (e.key && [...e.key].length === 1 && !(e.ctrlKey && e.altKey)) detect(e.key);
    }, true);
    window.addEventListener("beforeinput", e => detect(e.data), true);
    window.addEventListener("compositionend", e => detect(e.data), true);
    if (navigator.keyboard && navigator.keyboard.addEventListener) {
      navigator.keyboard.addEventListener("layoutchange", refresh);
    }
    refresh();
    element.title = "Раскладка определяется по браузеру. Переключение: сочетание клавиш вашей системы.";
    return { set, get: () => current };
  }

  function dispose(vm) {
    if (!vm || !transports.has(vm)) return;
    const t = transports.get(vm);
    t.disposed = true;
    clearTimeout(t.timer);
    t.queue.length = 0;
  }

  window.FdechIO = { send, listen, attachRenderer, resize, layout, dispose };
})();
