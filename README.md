# Sketyr

Estudio de boceto rápido, exploración de siluetas, perfiles y diseño conceptual de personajes sobre **lienzo infinito**, parte de **KeoH Game Suite** (`dev.sketyr.studio`).

Consulta la especificación completa en [`../docs/sketyr-prd-and-architecture.md`](../docs/sketyr-prd-and-architecture.md).

## Características (v0.1.0)

- **Lienzo infinito y renderizado WebGL2**: almacenamiento disperso por tiles `512×512` RGBA8 premultiplicados, frustum culling, cámara infinita (`pan`, `zoom`, `rotation`, `flipX`), papel cálido por defecto (`#e8e4da`) con grano procedural y rejilla adaptativa.
- **Motor de pinceles (`crates/sketyr-core`)**: 8 presets de fábrica (lápiz grafito negro por defecto), estabilizador *lazy mouse*, entrada dual (presión/inclinación de tableta o fallback por velocidad para ratón), *scatter* determinista, grano en coordenadas de mundo, editor paramétrico e importación/exportación JSON.
- **Simetría e ideación**: simetría lineal libre / 2 puntos y radial `2..16` con kaleidoscopio, *Lasso Fill* (añadir / `Alt` restar), transformación rápida bilineal con gizmo, Test de silueta (`V`), guías horizontales y regla de `N` cabezas (5/6/7/8).
- **Capas y referencias**: pila plana con `Alpha Lock`, `Clipping Mask`, modos `Normal`/`Multiply`/`Screen`/`Overlay`, *Merge Down*, tinte no destructivo *Blue Pencil*, referencias flotantes estilo PureRef (drag & drop PNG/JPG/WebP), Modo Zen (`Tab`) y popover rápido bajo el cursor.
- **Formato `.sketyr` y exportación**: contenedor ZIP con `project.json`, `tiles/`, `references/` y `preview.png` (guardas de seguridad y escritura atómica `.tmp` → `rename`), auto-guardado y recuperación cada 60 s, aviso de cambios sin guardar al cerrar, *Export Frames*, PNG compuesto, PNG por capas separadas (*cutouts*) y portapapeles (Wayland/X11).
- **Integración Linux / GameSuite**: frameless obsidian `#0d1017` con barra de menús estándar de la suite e iconos SVG con tooltips, `StartupWMClass=dev.sketyr.studio`, icono SVG escalable + hicolor PNG, MIME `application/x-sketyr` con apertura directa desde CLI/escritorio, y CI + `release-please` (`.deb`, `.rpm`, `.AppImage` + `SHA256SUMS.txt`).

## Comandos

```bash
make install      # Instala dependencias JS/TS (incluye wasm-pack local)
make icons        # Genera iconos PNG/ICO/SVG con Pillow
make build-wasm   # Compila crates/sketyr-wasm -> src/wasm-pkg/
make web          # Arranca solo la app web en http://localhost:1480
make dev          # Arranca la app de escritorio Tauri (:1480)
make check        # cargo check --workspace
make test         # cargo test --workspace + Vitest (cobertura)
make build        # Compila WASM + build de producción Angular
make build-tauri  # Compila WASM (release) + binario nativo Tauri
make bundle       # Empaqueta instaladores Linux (.deb, .rpm, .AppImage)
```
