# Especificación Formal `.koko` / K-Script v3.0

**Versión del Estándar:** `3.0.0`  
**Formato de Archivo:** `.koko` (MIME recomendado: `application/koko` / `text/plain; charset=utf-8`)  
**Motor de Referencia:** `korivm` (Rust + WebAssembly) & `KScriptV2` (TypeScript)

---

## 1. Filosofía y Modelo de Ejecución

Un archivo `.koko` (denominado **Rima**) unifica tres paradigmas tradicionalmente separados en un único contenedor legible por humanos, ejecutable y verificable criptográficamente:

1. **Documento Semántico + Aplicación Dual:**  
   Un `.koko` puede actuar simultáneamente como archivo de contenido (imagen, audio, modelo 3D, composición multicapa o sistema de diseño) y como aplicación modular interactiva (`MODULO:` / `LAYOUT`).
2. **Atractor Hiperbólico 8D (Bola de Poincaré):**  
   Todo archivo `.koko` evoluciona sobre un vector de estado de 8 dimensiones:
   $$x = [c, \tau, \rho, \chi, \eta, \varepsilon, \omega, \upsilon] \in \mathbb{R}^8$$
   - `x[0]` (`Conceptual`, $c$): densidad semántica proposicional.
   - `x[1]` (`Temporal`, $\tau$): velocidad evolutiva / flujo temporal.
   - `x[2]` (`Espacial`, $\rho$): dispersión geométrica / profundidad.
   - `x[3]` (`Causal`, $\chi$): acoplamiento e impacto causal.
   - `x[4]` (`Etica`, $\eta$): coherencia ética constitucional ($\eta \ge 0.85$ por defecto).
   - `x[5]` (`Energetica`, $\varepsilon$): carga o presupuesto entrópico.
   - `x[6]` (`Resonancia`, $\omega$): sintonía armónica normalizada (escala Solfeggio $174\text{--}963\text{ Hz}$).
   - `x[7]` (`Incertidumbre`, $\upsilon$): entropía residual / modulación orgánica.
3. **Arquitectura Ontológica en 5 Capas (Capas 0–4):**
   - **Capa 0 (Identidad, Gobierno y Estructura):** `RIMA`, `VERSION`, `AUTOR`, `MANIFIESTO`, `FIRMA`, `INVARIANT`, `FRECUENCIAS`, `COMPOSICION`, `MODULOS`.
   - **Capa 1 (Topología y Design System):** `TOPOLOGICOS`, `REFERENCIA`, `SNAPSHOT`.
   - **Capa 2 (Grafo Causal):** `CAUSAL`, `ORDEN`.
   - **Capa 3 (Dinámica y Resonancia):** `RESONANCIA`, `TRAYECTORIA`, `ARMONICOS`.
   - **Capa 4 (Residuo Interferencial / Multimedia):** `RESIDUO` (datos binarios Base64 o comprimidos `gzip+base64`) + `PESOS`.
4. **Lazy Loading y Sandbox:**  
   Los bloques `MODULO:` permiten posponer la decodificación/montaje de recursos pesados (`Lazy[true]`) y aislar su ejecución (`Sandbox[true]`) sin acceso al contexto global de la Rima padre.

---

## 2. Gramática Formal (EBNF)

La gramática de K-Script / `.koko` es libre de llaves `{}` en su sintaxis v2/v3, sensible a saltos de línea entre sentencias y basada en corchetes `[...]` y separadores `|`. Los comentarios de línea usan `// ...` o `# ...`.

```ebnf
Program         = { Newline } , [ RimaHeader ] , { Statement , { Newline } } , EOF ;
RimaHeader      = "RIMA" , ":" , Identifier , { Newline } ;

Statement       = Capa0Stmt
                | Capa1Stmt
                | Capa2Stmt
                | Capa3Stmt
                | Capa4Stmt
                | WeightsStmt
                | KScriptStmt ;

(* ======================== CAPA 0 ======================== *)
Capa0Stmt       = HeaderField
                | FirmaStmt
                | ManifiestoStmt
                | ComposicionStmt
                | ModulosStmt
                | StandaloneModulo
                | InvariantStmt
                | FrequenciesStmt ;

HeaderField     = ( "VERSION" | "AUTOR" | "HASH" ) , ":" , Param , [ ";" ] ;

FirmaStmt       = "FIRMA" , ":" , ( FirmaFields | Param ) , [ ";" ] ;
FirmaFields     = FirmaField , { "|" , FirmaField } ;
FirmaField      = FirmaKey , "[" , ( String | Identifier | Number | Integer ) , "]" ;
FirmaKey        = "Algoritmo" | "Hash" | "Sello" | "PublicKey" ;

ManifiestoStmt  = "MANIFIESTO" , ":" , ManifiestoField , { "|" , ManifiestoField } , [ ";" ] ;
ManifiestoField = ManifiestoKey , "[" , ( String | Identifier | Number | Integer ) , "]" ;
ManifiestoKey   = "Tipo" | "Descripcion" | "Icono" | "Formato" | "Codificacion" ;

ComposicionStmt = "COMPOSICION" , ":" , { Newline } , { CapaDecl } , [ ";" ] ;
CapaDecl        = "CAPA" , ":" , CapaField , { "|" , CapaField } , [ ";" ] , { Newline } ;
CapaField       = CapaKey , "[" , Param , "]" ;
CapaKey         = "Nombre" | "Z" | "Modo" | "Opacidad" | "Recurso" ;

ModulosStmt     = "MODULOS" , ":" , { Newline } , { ModuloDecl } , [ ";" ] ;
StandaloneModulo= "MODULO" , ":" , ModuloField , { "|" , ModuloField } , [ ";" ] ;
ModuloDecl      = "MODULO" , ":" , ModuloField , { "|" , ModuloField } , [ ";" ] , { Newline } ;
ModuloField     = ModuloKey , "[" , Param , "]" ;
ModuloKey       = "Nombre" | "Tipo" | "Lazy" | "Sandbox" | "Z" | "Modo" | "Recurso" ;

InvariantStmt   = "INVARIANT" , ":" , Identifier , RelOp , Number , [ ";" ] ;
RelOp           = ">=" | "<=" | ">" | "<" | "==" | "!=" ;

FrequenciesStmt = "FRECUENCIAS" , ":" , Number , { "|" , Number } , [ ";" ] ;

(* ======================== CAPA 1 ======================== *)
Capa1Stmt       = TopologyStmt | ReferenciaStmt | SnapshotStmt ;

TopologyStmt    = "TOPOLOGICOS" , ":" , TopologyItem , { "|" , TopologyItem } , [ ";" ] ;
TopologyItem    = Identifier , "[" , Param , "]" ;

ReferenciaStmt  = "REFERENCIA" , ":" , RefField , { "|" , RefField } , [ ";" ] ;
RefField        = RefKey , "[" , [ ParamList ] , "]" ;
RefKey          = "Archivo" | "Importar" | "Snapshot" ;

SnapshotStmt    = "SNAPSHOT" , [ ":" , ( SnapshotFields | String | Identifier ) ] , [ ";" ] ;
SnapshotFields  = SnapshotField , { "|" , SnapshotField } ;
SnapshotField   = SnapshotKey , "[" , [ ParamList ] , "]" ;
SnapshotKey     = "Etiqueta" | "Estado" | "Topologicos" ;

(* ======================== CAPA 2 ======================== *)
Capa2Stmt       = CausalStmt | OrderStmt ;
CausalStmt      = "CAUSAL" , ":" , Identifier , "[" , [ CausalArg , { "," , CausalArg } ] , "]" , [ ";" ] ;
CausalArg       = ( "Depende" | "Depende_De" ) , ":" , Identifier , { "|" , Identifier }
                | Identifier , ":" , Param ;
OrderStmt       = "ORDEN" , ":" , Identifier , { "|" , Identifier } , [ ";" ] ;

(* ======================== CAPA 3 ======================== *)
Capa3Stmt       = ResonanceStmt | TrajectoryStmt | HarmonicsStmt ;
ResonanceStmt   = "RESONANCIA" , ":" , [ "Vector" ] , "[" , Vec8 , "]" , [ ";" ] ;
TrajectoryStmt  = "TRAYECTORIA" , ":" , TrajPoint , { "|" , TrajPoint } , [ ";" ] ;
TrajPoint       = Number , "[" , Vec8 , "]" ;
HarmonicsStmt   = "ARMONICOS" , ":" , HarmonicItem , { "|" , HarmonicItem } , [ ";" ] ;
HarmonicItem    = Number , "[" , Identifier , "]" ;
Vec8            = Number , 7 * ( [ "," ] , Number ) ;

(* ======================== CAPA 4 & PESOS ======================== *)
Capa4Stmt       = "RESIDUO" , ":" , ResidueParam , { "|" , ResidueParam } , [ ";" ] ;
ResidueParam    = Identifier , "[" , Param , "]" ;

WeightsStmt     = "PESOS" , ":" , WeightField , { "|" , WeightField } , [ ";" ] ;
WeightField     = ( "Topologicos" | "Causales" | "Resonancia" | "Interferencia" ) , "[" , Number , "]" ;

(* ======================== K-SCRIPT v1.1 ======================== *)
KScriptStmt     = LayoutExpr | LayoutMap | Pipeline | Command ;
Pipeline        = Command , { ">>" , { Newline } , Command } ;
Command         = Identifier , ":" , Identifier , [ "[" , [ ParamList ] , "]" ]
                , { Modifier } , [ TimeQual ] , [ CondQual ] , [ ";" ] ;
Modifier        = "~" , Identifier , [ ":" , ( Integer | Identifier ) ] ;
TimeQual        = "@" , ( "now" | "after" , ":" , Number | "at" , ":" , String | Identifier ) ;
CondQual        = "?" , Identifier ;
LayoutExpr      = ( "•|" | "•-" ) , [ [ ":" ] , Integer , [ ":" ] ] , Command , { "|" , Command } ;
LayoutMap       = "🗺️" , "[" , LayoutSection , { "/" , LayoutSection } , "]" ;
LayoutSection   = "[" , LayoutSection , { "/" , LayoutSection } , "]" | Identifier ;

(* ======================== LÉXICO ======================== *)
ParamList       = Param , { "," , Param } ;
Param           = Number | Integer | String | Hertz | Reference | KeyValue | Array | Identifier ;
KeyValue        = Identifier , ":" , Param ;
Array           = "[" , [ ParamList ] , "]" ;
Reference       = "@" , Identifier ;
Hertz           = Number , "Hz" ;
String          = '"' , { AnyChar - '"' } , '"' | "'" , { AnyChar - "'" } , "'" ;
Identifier      = Letter , { Letter | Digit | "_" | "-" } ;
Integer         = [ "-" ] , Digit , { Digit } ;
Number          = [ "-" ] , Digit , { Digit } , [ "." , Digit , { Digit } ] ;
```

---

## 3. Contenedor Multimedia, Compresión Gzip y Magic Bytes

### 3.1 Bloque `MANIFIESTO` y `RESIDUO`
El bloque `MANIFIESTO:` declara el contrato semántico de identidad del archivo:
- `Tipo[...]`: `"image"`, `"audio"`, `"3d"`, `"composicion"`, `"modulos"`, `"app"`, `"design-system"`.
- `Formato[...]`: extensión o subformato esperado (`"png"`, `"wav"`, `"mp3"`, `"ogg"`, `"glb"`, `"gltf"`, `"obj"`, `"koko-stack"`, `"koko-ds"`).
- `Codificacion[...]`: `"base64"` (por defecto) o `"gzip+base64"` / `"gzip"` / `"gzip-base64"`.

En Capa 4 (`RESIDUO:`):
- Admite claves de payload binario: `Imagen`, `Audio`, `Modelo`, `Mesh`, `Binario`, `Base64`, `Data`, `Payload`, o cualquier cadena Data URL `data:<mime>;base64,<payload>`.
- Si `MANIFIESTO` declara `Codificacion["gzip+base64"]` (o `gzip`), o si el payload comprimido comienza con la cabecera Gzip (`0x1F 0x8B`), el motor descomprime de forma transparente en memoria mediante `flate2` / `miniz_oxide` (Rust/WASM) o `pako` / `DecompressionStream` (TS) **antes** de verificar Magic Bytes y emitir `residuo_renderizable`, `residuo_audio` o `residuo_3d`.

### 3.2 Tabla Oficial de Magic Bytes (Verificación Anti-Spoofing)

Toda carga declarada como `image`, `audio` o `3d` debe pasar la verificación de cabecera binaria sobre los bytes reales (post-descompresión si aplica):

| Categoría `Tipo` | Formato / MIME | Secuencia de Magic Bytes / Patrón | Offset | Validación en `korivm` |
| :--- | :--- | :--- | :--- | :--- |
| `image` | `image/png` | `89 50 4E 47 0D 0A 1A 0A` (`\x89PNG\r\n\x1a\n`) | `0` | `matches_magic_bytes` (estricto `89 50 4E 47`) |
| `image` | `image/jpeg` | `FF D8 FF` | `0` | `matches_magic_bytes` |
| `image` | `image/gif` | `47 49 46 38 37 61` (`GIF87a`) o `47 49 46 38 39 61` (`GIF89a`) | `0` | `matches_magic_bytes` |
| `image` | `image/webp` | `52 49 46 46 ?? ?? ?? ?? 57 45 42 50` (`RIFF....WEBP`) | `0..12` | `matches_magic_bytes` |
| `image` | `image/bmp` | `42 4D` (`BM`) | `0` | `matches_magic_bytes` |
| `image` *(sniff)* | `image/svg+xml` | `<svg` o `<?xml ... <svg` (UTF-8) | `0` | `sniff_image_mime` |
| `audio` | `audio/wav` | `52 49 46 46` (`RIFF`), excluyendo `WEBP` en bytes `8..12` | `0` | `sniff_audio_mime` |
| `audio` | `audio/ogg` | `4F 67 67 53` (`OggS`) | `0` | `sniff_audio_mime` |
| `audio` | `audio/mpeg` (MP3) | `49 44 33` (`ID3`) o frame sync `FF FB` / `FF F3` / `FF F2` / `FF FA` | `0` | `sniff_audio_mime` |
| `3d` | `model/gltf-binary` (GLB) | `67 6C 54 46` (`glTF`) | `0` | `sniff_3d_mime` |
| `3d` | `model/gltf+json` | Objeto JSON UTF-8 (primeros 4096 bytes) con `"asset"` y `"scenes"` \| `"nodes"` \| `"meshes"` \| `"buffers"` | `0..4096` | `sniff_3d_mime` |
| `3d` | `model/obj` (Wavefront) | Líneas con `v <num>` o `f <digit>` en UTF-8, o firma binaria legacy `4F 62 6A 00` (`Obj\0`) | `0..4096` | `sniff_3d_mime` |
| *(Transp.)* | `application/gzip` | `1F 8B` (RFC 1952) | `0` | `is_gzip_magic_bytes` -> `decompress_gzip` |

> Si los bytes no coinciden con el `Tipo` declarado, el evaluador aborta con `EvalError::MagicBytesMismatch` ("archivo mentiroso"). Si la declaración `MANIFIESTO: Tipo[...]` difiere del `RESIDUO: Tipo[...]`, aborta con `EvalError::ManifestMismatch`.

---

## 4. Composición Multicapa, Módulos y Design System

### 4.1 Composición Multicapa (`COMPOSICION:` / `CAPA:`)
Permite apilar múltiples recursos heterogéneos en un mismo lienzo:
- Ordenamiento estricto ascendente por `Z` (`i32`), de menor a mayor (fondo a primer plano).
- Propiedades por capa: `Nombre`, `Z`, `Modo` (`"normal"`, `"multiply"`, `"screen"`, `"overlay"`, `"darken"`, `"lighten"`, `"color-dodge"`, `"difference"`), `Opacidad` ($0.0 \dots 1.0$) y `Recurso` (Data URL, `layout_ui`, ID de nodo o referencia).

### 4.2 Sistema Operativo Modular (`MODULOS:` / `MODULO:`)
Cada módulo encapsula un sub-recurso ejecutable o visual con dos banderas de ciclo de vida y seguridad:
- `Lazy[true | false]`: si es `true`, inicia con `activo = false` hasta ser encendido bajo demanda por el usuario/runtime; si es `false`, inicia con `activo = true`.
- `Sandbox[true | false]`: si es `true`, el módulo se ejecuta en una instancia aislada sin acceso mutador al `ExecutionContext` global, a las variables `TOPOLOGICOS` padre ni a llaves privadas externas.

### 4.3 Design System Enlazado y Rollback (`REFERENCIA:` / `SNAPSHOT:`)
- **Importación Granular:** `REFERENCIA: Archivo["master_brand.koko"] | Importar["Paleta", "Boton_Pastilla"];` copia únicamente los tokens seleccionados desde el archivo maestro al contexto hijo. Si `Importar` se omite o está vacío, importa todo el mapa `TOPOLOGICOS` del maestro.
- **Snapshot Automático y Manual:** Antes de aplicar cada `REFERENCIA` (o explícitamente mediante `SNAPSHOT:`), el evaluador guarda un respaldo con el vector 8D y el estado completo de `TOPOLOGICOS`.
- **Rollback:** `Evaluator::rollback(&mut ctx)` (y `rollback(ctx)` en TS) restaura el último snapshot en pila LIFO, permitiendo deshacer cualquier importación de Design System de forma atómica.

---

## 5. Modelo de Seguridad Constitucional y Criptografía Post-Cuántica

### 5.1 Garantías del Motor de Evaluación (`korivm` / `KScriptV2`)
1. **Canonización de Payload (`strip_firma_from_koko_source`):**  
   Normaliza saltos `\r\n`/`\r` a `\n`, excluye cualquier línea de nivel superior cuyo prefijo sea `FIRMA:` (respetando strings multilínea con escapes) y recorta espacios extremos. Garantiza paridad bit-a-bit entre Rust y TypeScript.
2. **Integridad Hash BLAKE3 + Firma ML-DSA-44 (NIST FIPS 204):**  
   El bloque `FIRMA: Algoritmo["ML-DSA-44"] | Hash["blake3:<hex64>"] | Sello["<b64>"] | PublicKey["<b64>"]` vincula el contenido canónico completo con una firma post-cuántica resistente a ataques cuánticos:
   - Cualquier alteración de un solo carácter en la Rima (incluyendo `RESIDUO`, `MANIFIESTO` o `INVARIANT`) invalida el digest BLAKE3 y la firma ML-DSA-44 (`EvalError::InvalidSignature`).
   - Se prohíben múltiples bloques `FIRMA:` para prevenir ataques de ambigüedad (`DuplicateSignature`).
3. **Invariantes Constitucionales e Hiperbólicos:**
   - **Piso Ético Global:** `ctx.state[4] >= 0.85` obligatorio al finalizar la evaluación (`EthicsFloorViolation`).
   - **Bola de Poincaré:** $\sqrt{c^2 + \tau^2 + \rho^2 + \chi^2} < 0.999$ obligatorio tras cada proyección (`PoincareViolation`).
   - **Invariantes Declarados:** Todo `INVARIANT: <Sujeto> <Op> <Valor>` se verifica al cierre (`InvariantViolation`).
4. **Aislamiento de Módulos (`Sandbox[true]`):**  
   Los módulos sandboxed operan sobre vistas de solo lectura de su recurso asignado y no pueden alterar invariantes ni sobrescribir tokens del host.

---

## 6. Reglas de Extensibilidad (Terceros)

La especificación `.koko` v3.0 es extensible hacia adelante sin romper compatibilidad con parsers existentes:

1. **Claves Desconocidas Tolerantes en `MANIFIESTO`, `CAPA`, `MODULO` y `TOPOLOGICOS`:**  
   Todo parser conforme debe ignorar de manera segura claves `Clave[Valor]` que no reconozca dentro de estos bloques, conservando el árbol sintáctico sin fallar. En `RESIDUO`, los parámetros personalizados quedan accesibles como `NamedParam` en el contexto.
2. **Nuevos `Tipo[...]` y MIME en `RESIDUO` / `MANIFIESTO`:**  
   - Para tipos multimedia que requieran validación binaria estricta (p. ej., `video`, `font`), toda extensión debe registrar un sniffer determinista en `matches_magic_bytes` y declarar el MIME oficial en `MANIFIESTO: Formato[...]`.
   - Para nuevos tipos de aplicación o componentes (ej. `Tipo["shader"]`, `Tipo["midi"]`), pueden encapsularse inmediatamente dentro de `MODULO: Tipo["shader"] | Lazy[true] | Sandbox[true] | Recurso["..."]`.
3. **Nuevas Codificaciones:**  
   El campo `Codificacion[...]` admite cadenas compuestas `<compresion>+<transporte>` (por ejemplo `"gzip+base64"` o futuros estándares como `"zstd+base64"`). Todo motor que no soporte una codificación declarada debe fallar explícitamente con `InvalidCompression` en lugar de intentar interpretar bytes corruptos.
4. **Orden de Capas y Nombres Reservados:**  
   Los campos reservados de primer nivel son: `RIMA`, `VERSION`, `AUTOR`, `HASH`, `FIRMA`, `MANIFIESTO`, `COMPOSICION`, `CAPA`, `MODULOS`, `MODULO`, `INVARIANT`, `FRECUENCIAS`, `TOPOLOGICOS`, `REFERENCIA`, `SNAPSHOT`, `CAUSAL`, `ORDEN`, `RESONANCIA`, `TRAYECTORIA`, `ARMONICOS`, `RESIDUO`, `PESOS`. Nuevas primitivas de nivel superior deben declararse en `MAYUSCULAS:` siguiendo la sintaxis `Clave[Valor] | Clave2[Valor2];`.
5. **Integración Nativa PWA / Sistema Operativo:**  
   Las aplicaciones compatibles deben registrar en su Web App Manifest el manejador `file_handlers` con `accept: { "application/koko": [".koko"] }` y soporte para `window.launchQueue` y parámetros de URL `?file=<ruta>`.
