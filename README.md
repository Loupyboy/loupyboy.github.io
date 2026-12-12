# loupyboy.github.io

Portfolio of Loupyboy (Loup Dauty), running on **LoupyOS 1.3**, a tiny fake
MS-DOS-style operating system in plain HTML/CSS/JS. No build step: GitHub Pages
serves the files as they are.

[[ACCESS]](https://loupyboy.github.io)

## Files

| Path | What it is |
| --- | --- |
| `index.html` | Page skeleton (frame, panels, prompt) |
| `assets/js/fs.js` | **All the content.** A virtual file system: every DIR/TXT/LNK is a page |
| `assets/js/os.js` | The "OS": menu, routing, command line, settings, CRT effects, sound |
| `assets/js/gpu.js` | GPU renderer: draws the page to a canvas and runs every CRT effect (including the cursor, skull and screen tearing) in one shader at 30 fps (WebGPU, WebGL2 fallback). Toggle with Settings > GPU; `?gpu=webgl` forces WebGL2 |
| `assets/css/os.css` | Look & feel, plus the mobile layout |
| `assets/img/portrait.png` | Portrait source, pixelated at runtime (swap in any photo) |
| `assets/img/rpst.gif` | RPST logo shown on the intro |
| `assets/audio/` | Sounds & soundtrack |
| `assets/vendor/` | PowerGlitch (MIT) and Howler.js (MIT) |

## Editing content

Open `assets/js/fs.js` and add or edit a node. The menu, the URL (`#/skills/music`),
the `DIR`/`CD`/`TYPE` commands and keyboard navigation pick it up automatically.
Every text has an `en` and a `fr` version. Lines tagged `EDIT ME` are draft copy.

## Controls

- Mouse, or arrow keys + Enter, Esc to go back
- Type anywhere to use the command line (`HELP` lists the commands)
- Settings: Language EN/FR, VFX on/off (CRT effects), Music on/off (soundtrack by Kami Sensei)

## Local preview

```sh
python3 -m http.server
```

## Extra infos

- Prototyped in Unity 2022, then rebuilt in WebGPU
- Custom shaders
- Custom soundtrack
- Inspired by SUPERHOT and Pony Island
