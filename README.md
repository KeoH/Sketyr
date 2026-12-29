# Sketyr

Quick sketching, silhouette exploration, profile studies, and character ideation studio on an **infinite canvas**, part of **KeoH Game Suite** (`dev.sketyr.studio`).

See the full specification in [`../docs/sketyr-prd-and-architecture.md`](../docs/sketyr-prd-and-architecture.md).

## Features (v0.1.0)

- **Infinite canvas and WebGL2 rendering**: sparse `512×512` premultiplied RGBA8 tile storage, frustum culling, infinite camera (`pan`, `zoom`, `rotation`, `flipX`), default warm paper (`#e8e4da`) with procedural grain, and adaptive grid.
- **Brush engine (`crates/sketyr-core`)**: 8 built-in presets (black graphite pencil by default), *lazy mouse* stabilizer, dual input (tablet pressure/tilt or mouse velocity fallback), deterministic *scatter*, world-space paper grain, parametric editor, and JSON import/export.
- **Symmetry and ideation**: free / 2-point linear symmetry and `2..16` radial symmetry with kaleidoscope mode, *Lasso Fill* (add / `Alt` subtract), quick bilinear transform with gizmo, Silhouette Test (`V`), horizontal guides, and `N`-head proportion rulers (5/6/7/8).
- **Layers and references**: flat layer stack with `Alpha Lock`, `Clipping Mask`, `Normal`/`Multiply`/`Screen`/`Overlay` blend modes, *Merge Down*, non-destructive *Blue Pencil* tint, floating PureRef-style references (drag & drop PNG/JPG/WebP), Zen Mode (`Tab`), and quick cursor popover.
- **`.sketyr` format and export**: ZIP container with `project.json`, `tiles/`, `references/`, and `preview.png` (safety guards and atomic `.tmp` → `rename` writes), 60 s auto-save and recovery, unsaved changes prompt on close, *Export Frames*, composite PNG, per-layer cutout PNGs, and clipboard copy (Wayland/X11).
- **Linux / GameSuite integration**: frameless obsidian `#0d1017` shell with the suite's standard menubar and SVG icons with tooltips, `StartupWMClass=dev.sketyr.studio`, scalable SVG icon + hicolor PNGs, `application/x-sketyr` MIME association with direct CLI/desktop file opening, and CI + `release-please` (`.deb`, `.rpm`, `.AppImage` + `SHA256SUMS.txt`).

## Commands

```bash
make install      # Install JS/TS dependencies (including local wasm-pack)
make icons        # Generate PNG/ICO/SVG icons with Pillow
make build-wasm   # Compile crates/sketyr-wasm -> src/wasm-pkg/
make web          # Run only the web app on http://localhost:1480
make dev          # Launch the Tauri desktop app (:1480)
make check        # cargo check --workspace
make test         # cargo test --workspace + Vitest (coverage)
make build        # Build WASM + Angular production bundle
make build-tauri  # Build WASM (release) + native Tauri binary
make bundle       # Package Linux installers (.deb, .rpm, .AppImage)
```
