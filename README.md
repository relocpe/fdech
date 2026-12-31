# ФДЕЧ

Arch Linux 32 in the browser via v86: Linux 6.12, 1 GB RAM, Xorg at 1280×720 and bspwm.

https://relocpe.github.io/fdech/

- Alt/Super + Enter: xterm
- Alt/Super + D: rofi
- Alt/Super + E: files
- Alt/Super + Q: close window
- Alt + Shift: English / Russian layout
- Alt/Super + Shift + R: reload the desktop configuration

Configs: `/home/fdech/.config`. Copies are in `guest/`.
Changes are saved to IndexedDB. The guest has network access over WISP.

Run locally:

```sh
python3 -m http.server 8000
```

Cold boot without the snapshot and the saved session: `?fresh`.

The configs are licensed under GPL-3.0, see [LICENSE](LICENSE). The look is based on [end-4/dots-hyprland](https://github.com/end-4/dots-hyprland), [JaKooLit/Hyprland-Dots](https://github.com/JaKooLit/Hyprland-Dots) and the flicko desktop.
