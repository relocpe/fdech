# ФДЕЧ

Настоящий 32-битный Arch Linux (`archlinux32`, ядро `linux-lts 6.12.13-1.1-lts`), запускающийся прямо в браузере через эмулятор x86 WebAssembly ([v86](https://github.com/copy/v86)), внутри плиточной веб-оболочки в стиле Niri.

**Демо:** https://relocpe.github.io/fdech/

## Что внутри
- Реальное ядро Linux 6.12 LTS (`i686`) + минимальный `initramfs` с модулями `virtio_pci` и `9p`.
- 9p-файловая система `archlinux32`: настоящие `bash`, `coreutils`, `pacman`, `fastfetch`, `procps-ng`, `grep`, `sed`, `findutils`, `nano`, `less`, `busybox`.
- Брендинг «ФДЕЧ» (`/etc/os-release`, hostname `fdech`, кастомный `fastfetch`, пасхалки `sudo pacman -Syu` и `panic`).
- Веб-оболочка в стиле Niri: горизонтальная лента колонок, верхняя панель, лаунчер (`Alt+D`), уведомления и живой терминал `xterm.js` на `ttyS0`/`ttyS1`.

## Клавиши
- `Alt + ← / →` — фокус и прокрутка колонок
- `Alt + ↑ / ↓` — переключение рабочих столов
- `Alt + D` — лаунчер
- `Alt + Enter` — открыть терминал
- `Alt + Q` — закрыть колонку

## Локальный запуск
```bash
python3 -m http.server 8080
```
Открыть `http://localhost:8080/`.
