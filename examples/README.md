# Galería Pública de Ejemplos `.koko` (v2.0 / v3.0)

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
| `master_brand.koko` | Sistema de Diseño Maestro con tokens visuales (`Paleta`, `Fuente`, `Boton_Pastilla`, `Fondo_Glass`) | `MANIFIESTO (design-system)`, `TOPOLOGICOS` exportables | ~880 B |
| `child_app.koko` | Aplicación hija que hereda selectivamente `Boton_Pastilla` desde `master_brand.koko` preservando su identidad local | `MANIFIESTO (app)`, `TOPOLOGICOS`, `REFERENCIA` (`Importar["Boton_Pastilla"]`) | ~702 B |
| `integration_demo.koko` | Pipeline completo de 10 verbos K-Script v1.1 acoplado a invariantes constitucionales 8D | `INVARIANT`, `RESONANCIA`, Pipeline (`>>`) con 10 verbos | ~412 B |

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

### 3. Referencia Formal
Consultá [`/docs/SPEC_v3.0.md`](../docs/SPEC_v3.0.md) para la gramática EBNF completa, tabla de Magic Bytes, compresión transparente `gzip+base64`, firma post-cuántica ML-DSA-44 y reglas de extensibilidad.
