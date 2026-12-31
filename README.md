# ФДЕЧ

Arch Linux 32 в браузере через v86: Linux 6.12, 1 ГБ ОЗУ, Xorg 1280×720 и bspwm.

https://relocpe.github.io/fdech/

- Alt/Super + Enter — xterm
- Alt/Super + D — rofi
- Alt/Super + E — файлы
- Alt/Super + Q — закрыть окно
- Alt + Shift — английская / русская раскладка
- Alt/Super + Shift + R — перезагрузить конфигурацию рабочего стола

Конфиги: `/home/fdech/.config`. Копии лежат в `guest/`.
Изменения сохраняются в IndexedDB. В гостевой системе доступна сеть через WISP.

Локальный запуск:

```sh
python3 -m http.server 8000
```

Холодная загрузка без снимка и сохранённой сессии: `?fresh`.

Лицензия конфигураций — GPL-3.0, см. [LICENSE](LICENSE). Оформление основано на [end-4/dots-hyprland](https://github.com/end-4/dots-hyprland), [JaKooLit/Hyprland-Dots](https://github.com/JaKooLit/Hyprland-Dots) и рабочем столе flicko.
