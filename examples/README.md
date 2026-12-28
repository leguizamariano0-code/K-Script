# Galería Pública de Ejemplos `.koko` (v3.0)

> *"La función se declara, la forma se hereda."*

### Familia Kokomari
- 🍃 **`.koko`**: Contenedores autónomos declarativos.
- 🌿 **K-Script**: El lenguaje y compilador 8D determinista.
- 🌱 **Ayni**: Sistema de diseño por intención y reciprocidad visual (`@k-script/ayni`).
- 💧 **Kori AI**: Núcleo de computación neuromórfica y simulación biótica.
- 😈 **Kokomari**: Motor evolutivo de enjambre y prueba de resiliencia del sistema.

Esta carpeta contiene la colección oficial de archivos `.koko` de referencia para probar, inspeccionar y demostrar cada capacidad del motor **Kori Neural OS (`korivm` + `KScriptV2`)** y **K-Script Studio**.

> Todos los ejemplos listados aquí se mantienen sincronizados con `public/examples/` para que estén disponibles directamente en la PWA y mediante el parámetro de URL `?file=<archivo>.koko`.

---

## Catálogo de Ejemplos

| Archivo | Propósito Principal | Bloques / Capas Clave | Tamaño aprox. |
| :--- | :--- | :--- | :--- |
| `hello_image.koko` | Imagen real PNG embebida en Capa 4 | `RIMA`, `INVARIANT`, `FRECUENCIAS`, `TOPOLOGICOS`, `RESONANCIA`, `RESIDUO (image/png)`, `PESOS` | ~656 B |
| `hello_audio.koko` | Audio real WAV (Sinfonía Solfeggio 528 Hz, 2 s) con validación de cabecera RIFF | `MANIFIESTO (audio/wav)`, `RESONANCIA`, `RESIDUO (audio/wav)` | ~43 KB |
| `hello_3d.koko` | Modelo 3D real GLB (Cubo Cuántico Kori PBR) validado por Magic Bytes `glTF` | `MANIFIESTO (3d/glb)`, `TOPOLOGICOS`, `RESIDUO (model/gltf-binary)` | ~2.7 KB |
| `hello_composicion.koko` | Suite gráfica multicapa combinando fondo PNG 2D (`Z[-1]`), cubo GLB 3D (`Z[0]`) y HUD (`Z[1]`, `screen`) | `MANIFIESTO (composicion)`, `COMPOSICION`, `CAPA` (Z-Index, `Modo`, `Opacidad`) | ~3.2 KB |
| `hello_modules.koko` | Mini sistema operativo modular con **Lazy Loading** (`Lazy[true]`) y aislamiento **Sandbox** (`Sandbox[true]`) | `MANIFIESTO (modulos)`, `MODULOS`, `MODULO` (`image`, `3d`, `app`) | ~3.2 KB |
| `ayni_master_brand.koko` | Sistema de Diseño Maestro **Ayni** (`@k-script/ayni`) con tokens de marca y bloques **Sintonía** (`Ui:`) | `MANIFIESTO (design-system)`, `TOPOLOGICOS`, `Ui:` (Rosa de los Vientos) | ~1.0 KB |
| `recursos.koko` | Declaración explícita de presupuesto de recursos en Capa 0 (RAM, VRAM y CPU máxima) validada por el runtime | `MANIFIESTO`, `RECURSOS` (`Memoria_Max`, `GPU_Max`, `CPU_Max`), `Ui:` | ~820 B |
| `merkle_tree.koko` | Índice Merkle DAG en Capa 0 (`INDICE:`) con hashes BLAKE3 verificables y linaje `HISTORIAL:` sobre 3 módulos | `MANIFIESTO`, `INDICE` (BLAKE3, `size`, `deps`), `HISTORIAL`, `MODULOS` | ~1.2 KB |
| `banking_secure.koko` | Flujo bancario con seguridad basada en capacidades (`CAPACIDADES`, `PUEDE_LLAMAR`, `NO_PUEDE_LLAMAR`) | `MANIFIESTO`, `INDICE`, `MODULOS`, `CAPACIDADES`, `LLAMAR` | ~1.9 KB |
| `sandbox_test.koko` | Aislamiento físico con **Web Workers reales** (`Sandbox[true]`): ejecución paralela sin bloqueo y supervivencia ante crashes | `MANIFIESTO`, `MODULOS`, `MODULO` (`Sandbox[false]`, `Sandbox[true]`, `worker:crash`) | ~900 B |
| `seeds_test.koko` | Delta updates incrementales (**Fase E.4**) con 2 `SEED:` firmados **ML-DSA-44** y verificación de raíces Merkle BLAKE3 (`R0 -> R1 -> R2`) | `MANIFIESTO`, `INDICE`, `HISTORIAL`, `SEED` (`Target`, `Before_Root`, `After_Root`, `Cambio`, `Firma`), `MODULOS` | ~13 KB |
| `telemetria_test.koko` | Telemetría declarativa (**Fase E.5**) con whitelist de destinos, tipos/rangos, datos prohibidos y consentimiento revocable | `MANIFIESTO`, `TELEMETRIA` (`PROPOSITO`, `DESTINOS`, `DATOS_PERMITIDOS`, `DATOS_PROHIBIDOS`, `FRECUENCIA`, `RETENCION`, `CONSENTIMIENTO`), `MODULOS`, `LLAMAR` | ~1.5 KB |
| `ayni_hello_app.koko` | Aplicación **Ayni** con UI declarativa completa (**Fase C.a**), tema `~Amatista` y diseño de Rosa de los Vientos | `MANIFIESTO`, `Ui:` (Rosa de los Vientos, `~aire`, `~curva`, `~tipo`), `TOPOLOGICOS`, `RESONANCIA` | ~1.1 KB |
| `ayni_reproductor.koko` | Aplicación **Ayni** con componente semántico **Reproductor de Audio** y tema `~Amatista` (**Fase C.b**) | `MANIFIESTO`, `Ui:Reproductor` (`~componente:Reproductor`, `~Amatista`), `TOPOLOGICOS` | ~850 B |
| `ayni_galeria.koko` | Aplicación **Ayni** con componente semántico **Galería de Imágenes** y tema `~Cósmica` (**Fase C.b**) | `MANIFIESTO`, `Ui:Galeria` (`~componente:Galeria`, `~Cósmica`), `TOPOLOGICOS` | ~850 B |
| `ayni_sinesthesia.koko` | Aplicación **Ayni** con **Sinestesia 8D → CSS** en tiempo real (**Fase C.c**), modulando temperatura, glitch, escala y ritmo | `MANIFIESTO`, `Ui:` (`~componente:Reproductor`, `~componente:Chat`), `RESONANCIA` (Estado 8D) | ~900 B |
| `master_brand.koko` | Sistema de Diseño Maestro clásico (alias de compatibilidad para `child_app.koko`) | `MANIFIESTO (design-system)`, `TOPOLOGICOS` exportables | ~880 B |
| `child_app.koko` | Aplicación hija que hereda selectivamente `Boton_Pastilla` desde `master_brand.koko` preservando su identidad local | `MANIFIESTO (app)`, `TOPOLOGICOS`, `REFERENCIA` (`Importar["Boton_Pastilla"]`) | ~702 B |
| `integration_demo.koko` | Pipeline completo de 10 verbos K-Script v1.1 acoplado a invariantes constitucionales 8D | `INVARIANT`, `RESONANCIA`, Pipeline (`>>`) con 10 verbos | ~412 B |
| `fractal_history.koko` | Árbol de navegación fractal (**v3.2**) sobre la historia de Buenos Aires con jerarquía de 4 nodos e imagen embebida | `MANIFIESTO`, `RESIDUO (image/png)`, `NODO` (`Posicion`, `Icono`, `Descripcion`, `Contenido`, `Editable`) | ~2.0 KB |
| `fractal_history_rich.koko` | Ejemplo completo de **Navegación Fractal v3.2** con 6 nodos (raíz + 5 descendientes), texto de 3 párrafos, imagen PNG y audio WAV de 2 s | `MANIFIESTO`, `RESIDUO` (PNG + WAV), `NODO` (`Editable: true/false`, `Texto`, `Residuo`) | ~46 KB |

---

## Cómo Probar los Ejemplos

### 1. En K-Script Studio (Navegador / PWA Instalada)
- **Por parámetro de URL:** abrí la app con `/?file=hello_3d.koko`, `/?file=hello_composicion.koko`, `/?file=hello_modules.koko`, `/?file=child_app.koko`, etc.
- **Carga directa:** arrastrá o importá cualquier `.koko` en el Studio usando el botón **Abrir .koko** o haciendo doble clic desde el escritorio si instalaste la PWA (OS File Handling).

### 2. Mediante el Suite de Tests Automatizados (TypeScript + WASM)
```bash
npm run test:ts
```
El test dedicado `tests/kscript_v2_examples_gallery_test.ts` verifica que todos los archivos de `examples/` coincidan con `public/examples/`, se parseen sin errores y pasen tanto la evaluación de TypeScript (`kScriptV2`) como la del puente WASM (`evaluateKokoWasmWithMeta`).

### 3. Codecs Multimedia Soportados (Magic Bytes + MIME)
El campo `Formato` de `MANIFIESTO` y el validador de Magic Bytes en Rust/TypeScript soportan tanto codecs clásicos como modernos:

| Categoría | Formatos (`Formato`) | MIME Types | Magic Bytes clave |
| :--- | :--- | :--- | :--- |
| **Imagen** | `avif`, `webp`, `png`, `jpeg`/`jpg`, `gif`, `bmp`, `svg` | `image/avif`, `image/webp`, `image/png`, `image/jpeg`, `image/gif`, `image/bmp`, `image/svg+xml` | AVIF: `00 00 00 1C 66 74 79 70 61 76 69 66` · WebP: `RIFF....WEBP` |
| **Audio** | `opus`, `aac`, `wav`, `ogg`, `mp3` | `audio/opus`, `audio/aac`, `audio/wav`, `audio/ogg`, `audio/mpeg` | Opus: `4F 67 67 53 00 02` · AAC: `FF F1` / `FF F9` |
| **3D** | `glb`, `gltf`, `obj` | `model/gltf-binary`, `model/gltf+json`, `model/obj` | GLB: `67 6C 54 46` (`glTF`) |

### 4. Referencia Formal
Consultá [`/docs/SPEC_v3.0.md`](../docs/SPEC_v3.0.md) para la gramática EBNF completa, tabla de Magic Bytes, compresión transparente `gzip+base64`, firma post-cuántica ML-DSA-44 y reglas de extensibilidad.
