# K-Script (`.koko`)

> *"La función se declara, la forma se hereda."*

### Familia Kokomari
- 🍃 **`.koko`**: Contenedores autónomos declarativos.
- 🌿 **K-Script**: El lenguaje y compilador 8D determinista.
- 🌱 **Ayni**: Sistema de diseño por intención y reciprocidad visual (`@k-script/ayni`).
- 💧 **Kori AI**: Núcleo de computación neuromórfica y simulación biótica.
- 😈 **Kokomari**: Motor evolutivo de enjambre y prueba de resiliencia del sistema.

K-Script is a declarative language for building self-contained apps. An entire app is a single `.koko` text file that parses, evaluates under constitutional invariants, renders reactively, and round-trips bit-perfect through a formal compiler.

- **Live Demo:** [Open K-Script Studio v3.0](https://k-script.vercel.app)
- **Repository:** `https://github.com/leguizamariano0-code/k-script`

## The `.koko` file

```koko
RIMA: HelloWorld_v2

VERSION: "2.0.0-hello";
AUTOR: "Mariano_Leguiza";

INVARIANT: Etica >= 0.85;
INVARIANT: Incertidumbre <= 0.50;

FRECUENCIAS: 0.174 | 0.285 | 0.396 | 0.417 | 0.432 | 0.528 | 0.639 | 0.741 | 0.852 | 0.963;

TOPOLOGICOS: Nombre["Hello World Fractal"] | Genero[Visualizador_Reactivo] | Paleta["#af9aca"] | Complejidad[0.65];

RESONANCIA: Vector[0.4000, 0.1500, 0.5000, 0.2000, 0.9500, 0.1000, 0.5280, 0.0800];

PESOS: Topologicos[0.30] | Causales[0.00] | Resonancia[0.70] | Interferencia[0.00];
```

Ten declarative lines. One interactive fractal app with audio pitch detection and `.koko` export/import round-trip.

## Architecture

```
.koko (text)
   │
   ▼  Lexer      (Rust + TypeScript, parity-tested)
tokens
   │
   ▼  Parser
Rima (AST)
   │
   ▼  Evaluator  (8D semantic state + constitutional invariants)
EvaluationResult
   │
   ▼  Renderer   (Canvas / Web Audio / round-trip export)
Interactive UI
```

Two independent implementations (Rust in `korivm/src/kscript/` and TypeScript in `src/kscript/`) verified for behavioral parity across **118+ automated tests**.

## Ayni: el sistema de diseño por intención

**Ayni** (`@k-script/ayni` / **K-Ayni**) is the intent-based design system of K-Script — named after the Quechua principle of sacred reciprocity. Together with **Sintonía** (the declarative UI block syntax, written as `Ui:` in the parser for backward compatibility), Ayni bridges human design intent and deterministic machine execution under a simple rule: *function is declared, form is inherited*.

| Layer | Name | Role |
| :--- | :--- | :--- |
| **Language** | **K-Script** | Declarative semantic language (73 canonical dictionary verbs; `Sintonizar` = verb 68) |
| **Format** | **`.koko`** | Self-contained, cryptographically verifiable (`BLAKE3` + `ML-DSA-44`) source & artifact format |
| **Design System** | **Ayni** *(syntax: **Sintonía** / `Ui:`)* | Intent-based spatial layout (Wind Rose `[^] [^S] [<|] [<|T] [□] [|>] [v]`, dash air `-` `--` `---`, design tokens) |
| **Kernel** | **Kori** (`korivm`) | Dual Rust/WASM + TypeScript execution engine enforcing the 8D Poincaré state and constitutional ethics |

```koko
// Bloque Sintonía (keyword técnico `Ui:` por retrocompatibilidad)
Ui:General
🗺️[^] [^S] [<|T] [□] [|>] [v] ~aire:12 ~curva:8

Ui:Header
[^]: -Back to start--Nombre de app--Remix-Share-Publish-Bug-Ajustes-
```

Read the full philosophy, Quechua etymology, 8D/Solfeggio mapping, and examples in [`docs/AYNI_MANIFESTO.md`](docs/AYNI_MANIFESTO.md) (see also [`examples/ayni_master_brand.koko`](examples/ayni_master_brand.koko)).

## Why 8D?

Every `.koko` program evaluates onto an 8-dimensional semantic state:

| Dimension | Meaning | Range |
|---|---|---|
| Conceptual | What is being expressed | `[-1, 1]` |
| Temporal | When / pacing | `[-1, 1]` |
| Spatial | Scale / geometry | `[-1, 1]` |
| Causal | Cause-effect asymmetry | `[-1, 1]` |
| **Ethics** | **Constitutional floor (`>= 0.85`)** | `[0, 1]` |
| Energetic | Density / compute cost | `[0, 1]` |
| Resonance | Harmonic frequency (Solfeggio) | `[0, 1]` |
| Uncertainty | Epistemic dispersion | `[0, 1]` |

The first four dimensions live inside a hyperbolic Poincaré ball (`||x|| < 0.999`). The last four enforce constitutional bounds at evaluation time.

## Constitutional invariants

Every `.koko` file declares invariants checked by the evaluator:

```koko
INVARIANT: Etica >= 0.85;           // ethics floor
INVARIANT: Incertidumbre <= 0.50;   // uncertainty ceiling
```

If any declared invariant or reconstruction weight constraint fails, evaluation **fails closed** rather than mutating into an invalid state.

## Supported media codecs

Embedded assets in Layer 4 (`RESIDUO:`) are validated against their real binary **Magic Bytes** and MIME type (rejecting spoofed files). `MANIFIESTO: ... | Formato["..."]` accepts modern and classic codecs:

| Category | Codec / Format | `Formato` | MIME Type | Magic Bytes |
| :--- | :--- | :--- | :--- | :--- |
| Image | AVIF | `avif` | `image/avif` | `00 00 00 1C 66 74 79 70 61 76 69 66` (`ftypavif`) |
| Image | WebP | `webp` | `image/webp` | `52 49 46 46` + 4-byte size + `57 45 42 50` (`RIFF....WEBP`) |
| Image | PNG | `png` | `image/png` | `89 50 4E 47 0D 0A 1A 0A` |
| Image | JPEG | `jpeg` / `jpg` | `image/jpeg` | `FF D8 FF` |
| Image | GIF | `gif` | `image/gif` | `GIF87a` / `GIF89a` |
| Image | BMP | `bmp` | `image/bmp` | `42 4D` (`BM`) |
| Image | SVG | `svg` | `image/svg+xml` | `<svg` / `<?xml...<svg` |
| Audio | Opus | `opus` | `audio/opus` | `4F 67 67 53 00 02` (`OggS` + BOS header) |
| Audio | AAC (ADTS) | `aac` | `audio/aac` | `FF F1` / `FF F9` |
| Audio | WAV | `wav` | `audio/wav` | `52 49 46 46` (`RIFF`, non-WebP) |
| Audio | Ogg | `ogg` | `audio/ogg` | `4F 67 67 53` (`OggS`) |
| Audio | MP3 | `mp3` | `audio/mpeg` | `ID3` / `FF FB` / `FF F3` / `FF F2` / `FF FA` |
| 3D | GLB | `glb` | `model/gltf-binary` | `67 6C 54 46` (`glTF`) |
| 3D | glTF JSON | `gltf` | `model/gltf+json` | UTF-8 JSON with `"asset"` |
| 3D | Wavefront OBJ | `obj` | `model/obj` | `v ` / `f ` geometry lines (or legacy `Obj\0`) |

## Test counts

| Suite | Count | Status |
|---|---|---|
| Rust (`dictionary` + `ast` + `lexer` + `parser` + `evaluator`) | 56 | ✅ |
| TypeScript v2.0 (`lexer` + `parser` + `evaluator` + `cutover`) | 49 | ✅ |
| TypeScript v2.0 Hello World round-trip (`state8D <-> .koko`) | 13 | ✅ |
| **Total Rust ↔ TS parity coverage** | **118** | ✅ |

GitHub Actions CI validates the Rust workspace across 3 OS targets × 2 toolchains (`stable`, `beta`).

## Quick start

```bash
# Rust compiler & VM tests
cd korivm
cargo test --all-targets
cargo test --doc

# TypeScript pipeline & Hello World Studio
git clone https://github.com/leguizamariano0-code/k-script.git
cd k-script
npm install
npm run dev
```

Open `http://localhost:3000` to launch the Hello World `.koko` v2.0 Studio directly.

Run the TypeScript parity and round-trip suites:

```bash
npm run build
npm run lint
npx tsx tests/kscript_v2_roundtrip_hello_world.test.ts
npx tsx tests/kscript_v2_lexer_test.ts
npx tsx tests/kscript_v2_parser_test.ts
npx tsx tests/kscript_v2_evaluator_test.ts
npx tsx tests/kscript_v2_cutover_test.ts
```

## Status

- ✅ Compiler complete in Rust and TypeScript (`lexer`, `parser`, `evaluator`, AST, dictionary)
- ✅ 20 canonical core verbs implemented (of 73 dictionary verbs)
- ✅ Cryptographic primitives: ML-DSA-44 (FIPS 204), Blake3, bidirectional cross-checks
- ✅ Byzantine resilience tests: 100-node simulation, 6 attacks, Trimmed Karcher consensus
- ✅ End-to-end `.koko` v2.0 Hello World demo with bit-perfect round-trip
- 🚧 Remaining 53 non-core dictionary verbs (stubs)
- 🚧 Standalone WASM packaging and ESP32 target
- 🚧 Semantic distillation pipeline

## Fractal Navigation (v3.2)

K-Script v3.2 introduces spatial, hierarchical knowledge trees directly inside `.koko` containers using the `NODO:` block.

### 1. The `NODO:` Block
Declare nodes with optional parent links, spatial coordinates `(x, y, zoom)`, emoji/path icon, accessible description, linked content (`Texto`, `Residuo`, `Modulo`, or `Vacio`), and an `Editable` flag:

```koko
NODO: Historia_Argentina
    Posicion: [0.0, 0.0, 0.0]
    Icono: "🧭"
    Descripcion: "Árbol de conocimiento fractal"
    Editable: false
;

NODO: Buenos_Aires | Padre: Historia_Argentina | Posicion: [0.0, -0.45, 1.0] | Icono: "🏛️" | Contenido: Texto["Fundación y barrios históricos"] | Editable: true;
```

The Rust and TypeScript evaluators validate parent/child existence, reject cycles, verify `Residuo`/`Modulo` references, and automatically assign `hijos` to parent nodes.

### 2. SVG Rendering & Automatic Radial Layout
`AyniFractalNav` renders the tree as accessible, scalable SVG graphics. When a node omits `Posicion` (or keeps `[0, 0, 0]`), a deterministic radial layout places the root at `(0, 0)` and distributes each hierarchy level on concentric circles (`R1 = 150`, `R2 = 100`, `R3 = 70`). Normalized explicit positions are scaled cleanly to avoid overlap.

### 3. Interaction (Zoom, Click, Hover, Keyboard)
- **Zoom (`0.3`–`5.0`, default `1.0`):** mouse wheel centered on cursor, two-finger touch pinch, and `−` / `+` / `Reset` controls with smooth 200ms transitions. Visibility scales by level: `< 0.5` root only, `[0.5, 1.5)` root + children, `[1.5, 3.0)` + grandchildren, `>= 3.0` full tree. Zoom persists in `localStorage` under `ayni-nav-zoom-{kokoName}`.
- **Click & Hover:** click selects a node (`aria-current="true"`, accent border) and opens `AyniNodeContentPanel` (`Texto`, `Residuo`, or `Modulo`). Hover shows `AyniNavTooltip` next to the cursor (or as a fixed high-contrast panel beneath the SVG in **Modo accesible**).
- **Keyboard:** `Tab` / `Shift+Tab` traverses nodes in BFS order, `Enter` / `Space` activates, `Escape` clears selection, and arrow keys navigate hierarchy (`ArrowRight` first child, `ArrowLeft` parent, `ArrowDown` / `ArrowUp` siblings).

### 4. Editing Nodes (`Editable: true`)
Double-clicking a node with `Editable: true` opens `AyniNodeEditor` to edit `Icono`, `Descripcion`, `Posicion (x, y, zoom)`, and `Contenido`. Nodes with `Editable: false` remain read-only. Editable nodes show a pencil indicator (`✎`) on hover (and always in **Modo accesible**).

### 5. Exporting the Modified Tree
Click **Exportar árbol modificado** in K-Script Studio to serialize the updated `KokoNavTree` back into `{original_name}_edited.koko`, preserving `MANIFIESTO`, `INVARIANT`, `RESIDUO`, `MODULOS`, and other top-level blocks with full parse/evaluate round-trip parity.

Try `examples/fractal_history_rich.koko` (root + 5 descendant nodes, multi-paragraph text, embedded PNG image, and 2s WAV audio).

## License

MIT
