//! Módulo `ast`: Árbol de Sintaxis Abstracta de K-Script y `.koko` v2.0.
//!
//! Este módulo define el CONTRATO entre el parser y el evaluador.
//! El parser produce `Rima` (el árbol). El evaluador consume `Rima`.
//!
//! Diseño:
//! - Independiente de `dictionary.rs` (no lo importa).
//! - Los `canonical_id` se rellenan en el parser usando `KScriptDictionary`.
//! - Soporta gramática K-Script v1.1 (commands, pipelines, layouts) y
//!   `.koko` v2.0 (5 capas ontológicas: cabecera, topológicos, causal,
//!   resonancia, residuo).
//! - Cada nodo puede llevar `Span` para mensajes de error precisos.

use crate::kscript::nav_ast::NavNode;
use crate::kscript::ui_ast::KokoUiSection;
use std::fmt;

/// Posición en el archivo fuente para mensajes de error.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Span {
    pub line: u32,
    pub col: u32,
    pub offset: u32,
    pub len: u32,
}

impl Span {
    pub fn new(line: u32, col: u32, offset: u32, len: u32) -> Self {
        Self {
            line,
            col,
            offset,
            len,
        }
    }

    /// Span "vacío" (para nodos sintéticos generados en tests).
    pub fn zero() -> Self {
        Self {
            line: 0,
            col: 0,
            offset: 0,
            len: 0,
        }
    }
}

impl Default for Span {
    fn default() -> Self {
        Self::zero()
    }
}

/// Nodo con su posición en fuente.
#[derive(Debug, Clone, PartialEq)]
pub struct Spanned<T> {
    pub node: T,
    pub span: Span,
}

impl<T> Spanned<T> {
    pub fn new(node: T, span: Span) -> Self {
        Self { node, span }
    }

    pub fn synthetic(node: T) -> Self {
        Self {
            node,
            span: Span::zero(),
        }
    }
}

// ============================================================================
// REFERENCIAS A VERBO Y SUJETO (resueltas contra el diccionario)
// ============================================================================

/// Referencia a un verbo del diccionario.
/// - `raw_name`: lo que apareció en el fuente (para errores y round-trip).
/// - `canonical_id`: Some(id) si coincide con un verbo canónico o alias.
#[derive(Debug, Clone, PartialEq)]
pub struct VerbRef {
    pub raw_name: String,
    pub canonical_id: Option<usize>,
}

impl VerbRef {
    pub fn new(raw_name: impl Into<String>, canonical_id: Option<usize>) -> Self {
        Self {
            raw_name: raw_name.into(),
            canonical_id,
        }
    }

    pub fn is_known(&self) -> bool {
        self.canonical_id.is_some()
    }
}

/// Referencia a un sujeto del diccionario.
#[derive(Debug, Clone, PartialEq)]
pub struct SubjectRef {
    pub raw_name: String,
    pub canonical_id: Option<usize>,
}

impl SubjectRef {
    pub fn new(raw_name: impl Into<String>, canonical_id: Option<usize>) -> Self {
        Self {
            raw_name: raw_name.into(),
            canonical_id,
        }
    }

    pub fn is_known(&self) -> bool {
        self.canonical_id.is_some()
    }
}

// ============================================================================
// VALORES Y PARÁMETROS
// ============================================================================

/// Un valor literal o calculado dentro de un parámetro.
#[derive(Debug, Clone, PartialEq)]
pub enum Parametro {
    /// Número flotante: 0.5, 3.14, -1
    Number(f64),
    /// Número entero: 42 (guardado como i64 para no perder precisión)
    Integer(i64),
    /// Cadena literal: "MiCaptura" o 'texto'
    String(String),
    /// Identificador sin comillas: Nombre_Objeto
    Identifier(String),
    /// Frecuencia en Hz: 528Hz
    Hertz(f64),
    /// Referencia a resultado previo o variable: @last, @result
    Reference(String),
    /// Array: [1, 2, 3] o [a, b, c]
    Array(Vec<Parametro>),
    /// Par clave-valor dentro de un parámetro: Parametros[Tipo: binario]
    KeyValue(Box<NamedParam>),
    /// Expresión binaria (reservado para futuro: `a + b`)
    BinaryOp {
        op: BinaryOperator,
        left: Box<Parametro>,
        right: Box<Parametro>,
    },
    /// Datos binarios / Base64 de Capa 4 (Residuo Interferencial)
    ResiduoData(ResiduoData),
}

/// Datos multimedia/binarios decodificados desde Capa 4 (`RESIDUO`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResiduoData {
    pub mime_type: String,
    pub base64: String,
    pub bytes: Vec<u8>,
}

/// Decodifica una cadena Base64 estándar o URL-safe (ignorando espacios/saltos de línea).
pub fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut vals: Vec<u8> = Vec::with_capacity(input.len());
    let mut pad_count = 0usize;

    for b in input.bytes() {
        if matches!(b, b' ' | b'\n' | b'\r' | b'\t') {
            continue;
        }
        if b == b'=' {
            pad_count += 1;
            continue;
        }
        if pad_count > 0 {
            return Err("carácter Base64 después de padding '='".to_string());
        }
        let v = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            _ => return Err(format!("carácter Base64 inválido: 0x{:02x}", b)),
        };
        vals.push(v);
    }

    if vals.len() % 4 == 1 {
        return Err("longitud Base64 inválida".to_string());
    }

    let mut out = Vec::with_capacity((vals.len() * 3) / 4);
    let mut i = 0;
    while i + 4 <= vals.len() {
        let n = ((vals[i] as u32) << 18)
            | ((vals[i + 1] as u32) << 12)
            | ((vals[i + 2] as u32) << 6)
            | (vals[i + 3] as u32);
        out.push(((n >> 16) & 0xFF) as u8);
        out.push(((n >> 8) & 0xFF) as u8);
        out.push((n & 0xFF) as u8);
        i += 4;
    }

    match vals.len() - i {
        2 => {
            let n = ((vals[i] as u32) << 18) | ((vals[i + 1] as u32) << 12);
            out.push(((n >> 16) & 0xFF) as u8);
        }
        3 => {
            let n = ((vals[i] as u32) << 18)
                | ((vals[i + 1] as u32) << 12)
                | ((vals[i + 2] as u32) << 6);
            out.push(((n >> 16) & 0xFF) as u8);
            out.push(((n >> 8) & 0xFF) as u8);
        }
        _ => {}
    }

    Ok(out)
}

/// Codifica bytes en Base64 estándar con padding `=`.
pub fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    let mut i = 0;
    while i + 3 <= input.len() {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8) | (input[i + 2] as u32);
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 6) & 0x3F) as usize] as char);
        out.push(TABLE[(n & 0x3F) as usize] as char);
        i += 3;
    }
    let rem = input.len() - i;
    if rem == 1 {
        let n = (input[i] as u32) << 16;
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push('=');
        out.push('=');
    } else if rem == 2 {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8);
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 6) & 0x3F) as usize] as char);
        out.push('=');
    }
    out
}

/// Verifica si la codificación declarada en `MANIFIESTO` utiliza compresión gzip.
pub fn is_gzip_codificacion(codificacion: Option<&str>) -> bool {
    let Some(raw) = codificacion else {
        return false;
    };
    let norm = raw.trim().to_lowercase();
    norm == "gzip" || norm == "gzip+base64" || norm == "gzip-base64"
}

/// Comprime bytes usando gzip estándar (pure-Rust miniz_oxide backend).
pub fn compress_gzip(input: &[u8]) -> Result<Vec<u8>, String> {
    use std::io::Write;
    let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
    encoder
        .write_all(input)
        .map_err(|e| format!("error comprimiendo gzip: {}", e))?;
    encoder
        .finish()
        .map_err(|e| format!("error finalizando gzip: {}", e))
}

/// Descomprime bytes gzip estándar a su payload binario original.
pub fn decompress_gzip(input: &[u8]) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let mut decoder = flate2::read::GzDecoder::new(input);
    let mut out = Vec::new();
    decoder
        .read_to_end(&mut out)
        .map_err(|e| format!("flujo gzip corrupto o inválido: {}", e))?;
    Ok(out)
}

/// Extrae el contenido canónico sin la línea/bloque `FIRMA:` para hash BLAKE3 y firma ML-DSA-44.
/// Garantiza paridad bit-a-bit entre Rust y TypeScript independientemente de CRLF/LF o espacios finales.
pub fn strip_firma_from_koko_source(source: &str) -> String {
    let normalized = source.replace("\r\n", "\n").replace('\r', "\n");
    let mut kept_lines: Vec<&str> = Vec::new();
    let mut in_double = false;
    let mut in_single = false;

    for line in normalized.split('\n') {
        let mut is_firma_line = false;
        if !in_double && !in_single {
            let trimmed = line.trim_start();
            if let Some(prefix) = trimmed.get(..5) {
                if prefix.eq_ignore_ascii_case("FIRMA") {
                    let rest = trimmed[5..].trim_start();
                    if rest.starts_with(':') {
                        is_firma_line = true;
                    }
                }
            }
        }

        // Actualizar tracking de strings multiline con escapes
        let mut escaped = false;
        for ch in line.chars() {
            if escaped {
                escaped = false;
                continue;
            }
            if ch == '\\' && (in_double || in_single) {
                escaped = true;
                continue;
            }
            if ch == '"' && !in_single {
                in_double = !in_double;
            } else if ch == '\'' && !in_double {
                in_single = !in_single;
            }
        }

        if !is_firma_line {
            kept_lines.push(line);
        }
    }

    kept_lines.join("\n").trim().to_string()
}

/// Detecta MIME type de imagen a partir de magic bytes (PNG, JPEG, GIF, WebP, AVIF, BMP, SVG).
pub fn sniff_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some("image/png");
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("image/jpeg");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("image/gif");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.len() >= 12 && bytes[0..4] == [0x00, 0x00, 0x00, 0x1C] && &bytes[4..12] == b"ftypavif"
    {
        return Some("image/avif");
    }
    if bytes.starts_with(b"BM") {
        return Some("image/bmp");
    }
    let trimmed = std::str::from_utf8(bytes)
        .ok()
        .map(|s| s.trim_start())
        .unwrap_or("");
    if trimmed.starts_with("<svg") || (trimmed.starts_with("<?xml") && trimmed.contains("<svg")) {
        return Some("image/svg+xml");
    }
    None
}

/// Detecta MIME type de audio a partir de magic bytes (RIFF/WAV, OggS/Opus, OggS, ID3/FFFB MP3, ADTS AAC).
pub fn sniff_audio_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x52, 0x49, 0x46, 0x46])
        && !(bytes.len() >= 12 && &bytes[8..12] == b"WEBP")
    {
        return Some("audio/wav");
    }
    if bytes.starts_with(&[0x4F, 0x67, 0x67, 0x53, 0x00, 0x02]) {
        return Some("audio/opus");
    }
    if bytes.starts_with(&[0x4F, 0x67, 0x67, 0x53]) {
        return Some("audio/ogg");
    }
    if bytes.starts_with(&[0x49, 0x44, 0x33])
        || (bytes.len() >= 2 && bytes[0] == 0xFF && matches!(bytes[1], 0xFB | 0xF3 | 0xF2 | 0xFA))
    {
        return Some("audio/mpeg");
    }
    if bytes.len() >= 2 && bytes[0] == 0xFF && matches!(bytes[1], 0xF1 | 0xF9) {
        return Some("audio/aac");
    }
    None
}

/// Detecta MIME type de modelos 3D a partir de magic bytes (GLB "glTF", glTF JSON, Wavefront OBJ "v "/"f " o firma legacy "Obj\0").
pub fn sniff_3d_mime(bytes: &[u8]) -> Option<&'static str> {
    // glTF binario (.glb): 67 6C 54 46 ("glTF")
    if bytes.starts_with(&[0x67, 0x6C, 0x54, 0x46]) {
        return Some("model/gltf-binary");
    }
    // Firma sintética legacy para OBJ binario ("Obj\0")
    if bytes.starts_with(&[0x4F, 0x62, 0x6A, 0x00]) {
        return Some("model/obj");
    }
    // Inspectar primeros bytes como texto UTF-8 para glTF JSON o Wavefront OBJ ("v " / "f ")
    let sample_len = bytes.len().min(4096);
    if let Ok(text) = std::str::from_utf8(&bytes[..sample_len]) {
        let trimmed = text.trim_start();
        if trimmed.starts_with('{')
            && trimmed.contains("\"asset\"")
            && (trimmed.contains("\"scenes\"")
                || trimmed.contains("\"nodes\"")
                || trimmed.contains("\"meshes\"")
                || trimmed.contains("\"buffers\""))
        {
            return Some("model/gltf+json");
        }
        let has_obj_geo = text.lines().any(|raw_line| {
            let line = raw_line.trim_start();
            if let Some(rest) = line.strip_prefix("v ") {
                let r = rest.trim_start();
                r.starts_with(|c: char| c.is_ascii_digit() || c == '-' || c == '+')
            } else if let Some(rest) = line.strip_prefix("f ") {
                let r = rest.trim_start();
                r.starts_with(|c: char| c.is_ascii_digit())
            } else {
                false
            }
        });
        if has_obj_geo {
            return Some("model/obj");
        }
    }
    None
}

/// Verifica que los primeros bytes (Magic Bytes) coincidan con el `Tipo` o `Formato` del Manifiesto.
/// Retorna `Some(true)` si coincide, `Some(false)` si hay mismatch, o `None` si el tipo
/// no exige firma binaria específica.
pub fn matches_magic_bytes(tipo: &str, bytes: &[u8]) -> Option<bool> {
    let t = tipo.trim().to_lowercase();
    match t.as_str() {
        "avif" | "image/avif" => Some(
            bytes.len() >= 12
                && bytes[0..4] == [0x00, 0x00, 0x00, 0x1C]
                && &bytes[4..12] == b"ftypavif",
        ),
        "webp" | "image/webp" => {
            Some(bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP")
        }
        "opus" | "audio/opus" => Some(bytes.starts_with(&[0x4F, 0x67, 0x67, 0x53, 0x00, 0x02])),
        "aac" | "audio/aac" => {
            Some(bytes.len() >= 2 && bytes[0] == 0xFF && matches!(bytes[1], 0xF1 | 0xF9))
        }
        _ if t == "image" || t.starts_with("image/") => {
            let is_png = bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]);
            let is_jpg = bytes.starts_with(&[0xFF, 0xD8, 0xFF]);
            let is_gif = bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a");
            let is_webp = bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP";
            let is_avif = bytes.len() >= 12
                && bytes[0..4] == [0x00, 0x00, 0x00, 0x1C]
                && &bytes[4..12] == b"ftypavif";
            let is_bmp = bytes.starts_with(b"BM");
            Some(is_png || is_jpg || is_gif || is_webp || is_avif || is_bmp)
        }
        _ if t == "audio" || t.starts_with("audio/") => Some(sniff_audio_mime(bytes).is_some()),
        _ if t == "3d" || t.starts_with("model/") => Some(sniff_3d_mime(bytes).is_some()),
        _ => None,
    }
}

/// Intenta interpretar un string o Data URL (`data:<mime>;base64,...`) como `ResiduoData`.
pub fn parse_residuo_data(raw: &str, hint_mime: Option<&str>) -> Option<ResiduoData> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    let (parsed_mime, raw_b64) = if let Some(rest) = trimmed.strip_prefix("data:") {
        let (meta, payload) = rest.split_once(";base64,")?;
        (Some(meta.trim()), payload)
    } else {
        (None, trimmed)
    };

    let clean_b64: String = raw_b64
        .chars()
        .filter(|c| !c.is_ascii_whitespace())
        .collect();
    if clean_b64.is_empty() {
        return None;
    }

    let bytes = decode_base64(&clean_b64).ok()?;
    if bytes.is_empty() {
        return None;
    }

    let resolved_mime = if let Some(m) = parsed_mime.filter(|s| !s.is_empty()) {
        m.to_string()
    } else if let Some(h) = hint_mime.filter(|s| s.contains('/')) {
        h.to_string()
    } else if let Some(sniffed) = sniff_image_mime(&bytes) {
        sniffed.to_string()
    } else if let Some(sniffed_audio) = sniff_audio_mime(&bytes) {
        sniffed_audio.to_string()
    } else if let Some(sniffed_3d) = sniff_3d_mime(&bytes) {
        sniffed_3d.to_string()
    } else if hint_mime.is_some_and(|s| s.eq_ignore_ascii_case("audio")) {
        "audio/wav".to_string()
    } else if hint_mime.is_some_and(|s| s.eq_ignore_ascii_case("3d")) {
        "model/gltf-binary".to_string()
    } else if hint_mime.is_some_and(|s| s.eq_ignore_ascii_case("image")) {
        "image/png".to_string()
    } else {
        "application/octet-stream".to_string()
    };

    Some(ResiduoData {
        mime_type: resolved_mime,
        base64: clean_b64,
        bytes,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BinaryOperator {
    Add,      // +
    Subtract, // -
    Concat,   // ||
}

/// Parámetro con nombre: `key: value`.
#[derive(Debug, Clone, PartialEq)]
pub struct NamedParam {
    pub key: String,
    pub value: Parametro,
}

// ============================================================================
// MODIFICADORES
// ============================================================================

/// Modificador que se aplica a un comando.
#[derive(Debug, Clone, PartialEq)]
pub enum Modificador {
    /// ~pulso — emisión pulsante
    Pulse,
    /// (texto) — tooltip al pasar el mouse
    Tooltip(String),
    /// ~hover:flotar — efecto al hover
    Hover(String),
    /// ~aire:12 — espaciado
    Air(u8),
    /// ~curva:organica — tipo de curva
    Curve(String),
    /// ~esencia — invoca esencia semántica (de un tema)
    Esence(String),
    /// ~modificador:valor — custom
    Custom { key: String, value: Option<String> },
}

// ============================================================================
// TIEMPO Y CONDICIÓN (@time, ?condition)
// ============================================================================

/// Calificador temporal.
#[derive(Debug, Clone, PartialEq)]
pub enum Tiempo {
    Now,                        // @now
    Delayed(f64),               // @after:0.5
    Scheduled { when: String }, // @at:"2026-01-01"
    Custom(String),
}

/// Condición de ejecución.
#[derive(Debug, Clone, PartialEq)]
pub enum Condicion {
    BatteryLow,                                     // ?bateria_baja
    SensorAbove { sensor: String, threshold: f64 }, // ?temperatura>30
    Custom(String),
}

// ============================================================================
// COMANDOS Y STATEMENTS
// ============================================================================

/// Comando básico: `Verbo: Sujeto[params] modifiers @time ?cond`
#[derive(Debug, Clone, PartialEq)]
pub struct Command {
    pub verb: VerbRef,
    pub subject: SubjectRef,
    pub params: Vec<Parametro>,
    pub modifiers: Vec<Modificador>,
    pub time: Option<Tiempo>,
    pub condition: Option<Condicion>,
}

/// Celda dentro de un layout.
#[derive(Debug, Clone, PartialEq)]
pub struct LayoutCell {
    pub content: Box<Statement>,
    pub weight: Option<f64>,
}

/// Tipo de layout.
#[derive(Debug, Clone, PartialEq)]
pub enum LayoutExpr {
    /// `•|` — vertical
    Vertical(Vec<LayoutCell>),
    /// `•-` — horizontal
    Horizontal(Vec<LayoutCell>),
    /// `•|N` — vertical con N columnas
    WithColumns { n: u8, cells: Vec<LayoutCell> },
}

/// Sección dentro de un mapa de layout (`🗺️[...]`).
#[derive(Debug, Clone, PartialEq)]
pub struct LayoutSection {
    pub name: String,
    pub children: Vec<LayoutSection>,
    pub is_leaf: bool,
}

/// Mapa de layout completo (`🗺️[Header / Body / Footer]`).
#[derive(Debug, Clone, PartialEq)]
pub struct LayoutMap {
    pub sections: Vec<LayoutSection>,
}

// ============================================================================
// KOKO v2.0 — CAPAS ONTOLÓGICAS
// ============================================================================

/// Operador relacional en invariantes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RelationalOp {
    Gte, // >=
    Lte, // <=
    Gt,  // >
    Lt,  // <
    Eq,  // ==
    Neq, // !=
}

impl fmt::Display for RelationalOp {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let s = match self {
            RelationalOp::Gte => ">=",
            RelationalOp::Lte => "<=",
            RelationalOp::Gt => ">",
            RelationalOp::Lt => "<",
            RelationalOp::Eq => "==",
            RelationalOp::Neq => "!=",
        };
        write!(f, "{}", s)
    }
}

/// Invariante constitucional: `INVARIANT: Etica >= 0.85`
#[derive(Debug, Clone, PartialEq)]
pub struct InvariantExpr {
    pub subject: String,
    pub op: RelationalOp,
    pub value: f64,
}

/// Manifiesto semántico de identidad, accesibilidad y seguridad en Capa 0 (`MANIFIESTO`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Manifiesto {
    pub tipo: Option<String>,
    pub descripcion: Option<String>,
    pub icono: Option<String>,
    pub formato: Option<String>,
    pub codificacion: Option<String>,
}

/// Presupuesto declarado de recursos en Capa 0 (`RECURSOS:`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct RecursosBlock {
    pub memoria_max: Option<String>,
    pub gpu_max: Option<String>,
    pub cpu_max: Option<String>,
}

/// Parsea un presupuesto de memoria (`B`, `KB`, `MB`, `GB`, `TB`) a bytes (base 1024).
pub fn parse_memory_budget_bytes(raw: &str) -> Option<u64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let upper = trimmed.to_ascii_uppercase();
    let suffixes: &[(&str, u64)] = &[
        ("TIB", 1024u64.pow(4)),
        ("TB", 1024u64.pow(4)),
        ("GIB", 1024u64.pow(3)),
        ("GB", 1024u64.pow(3)),
        ("MIB", 1024u64.pow(2)),
        ("MB", 1024u64.pow(2)),
        ("KIB", 1024),
        ("KB", 1024),
        ("B", 1),
    ];
    for (suffix, mult) in suffixes {
        if let Some(prefix) = upper.strip_suffix(suffix) {
            let num_str = prefix.trim();
            if num_str.is_empty() {
                return None;
            }
            let val: f64 = num_str.parse().ok()?;
            if !val.is_finite() || val < 0.0 {
                return None;
            }
            let bytes = val * (*mult as f64);
            if !bytes.is_finite() || bytes > u64::MAX as f64 {
                return None;
            }
            return Some(bytes.round() as u64);
        }
    }
    None
}

/// Parsea un límite porcentual de CPU (ej. `"50%"`) en el rango `[0.0, 100.0]`.
pub fn parse_cpu_percent(raw: &str) -> Option<f64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let num_str = trimmed.strip_suffix('%').unwrap_or(trimmed).trim();
    if num_str.is_empty() {
        return None;
    }
    let val: f64 = num_str.parse().ok()?;
    if !val.is_finite() || !(0.0..=100.0).contains(&val) {
        return None;
    }
    Some(val)
}

/// Formatea un tamaño en bytes a etiqueta compacta (`"512KB"`, `"128MB"`, `"2GB"`).
pub fn format_bytes_human(bytes: u64) -> String {
    const TB: u64 = 1024 * 1024 * 1024 * 1024;
    const GB: u64 = 1024 * 1024 * 1024;
    const MB: u64 = 1024 * 1024;
    const KB: u64 = 1024;

    if bytes == 0 {
        return "0B".to_string();
    }
    for (unit, label) in [(TB, "TB"), (GB, "GB"), (MB, "MB"), (KB, "KB")] {
        if bytes >= unit {
            if bytes % unit == 0 {
                return format!("{}{}", bytes / unit, label);
            }
            let val = bytes as f64 / unit as f64;
            let formatted = format!("{:.1}", val);
            let trimmed = formatted.trim_end_matches('0').trim_end_matches('.');
            return format!("{}{}", trimmed, label);
        }
    }
    format!("{}B", bytes)
}

/// Sello criptográfico post-cuántico en Capa 0 (`FIRMA`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct FirmaBlock {
    pub algoritmo: String,
    pub hash: Option<String>,
    pub sello: Option<String>,
    pub public_key: Option<String>,
}

/// Capa individual dentro de una COMPOSICION:
/// CAPA: Nombre["Fondo"] | Z[-1] | Modo["multiply"] | Opacidad[1.0] | Recurso["..."]
#[derive(Debug, Clone, PartialEq)]
pub struct CapaItem {
    pub nombre: String,
    pub z: i32,
    pub modo: String,
    pub opacidad: f64,
    pub recurso: String,
}

/// Entrada individual de un módulo en el Merkle DAG (`INDICE:`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ModuleEntry {
    pub name: String,
    pub hash: String,
    pub size_bytes: u64,
    pub deps: Vec<String>,
    pub capacidades: Vec<String>,
    pub puede_llamar: Vec<String>,
    pub no_puede_llamar: Vec<String>,
    pub descripcion: Option<String>,
}

/// Índice Merkle DAG de módulos en Capa 0 (`INDICE:`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct IndexBlock {
    pub modules: Vec<ModuleEntry>,
}

/// Cambio individual dentro de un `SEED:` (diff entre dos hashes BLAKE3 de un módulo).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct SeedChange {
    pub module: String,
    pub hash_old: String,
    pub hash_new: String,
    pub patch: String,
}

/// Seed verificable y aplicable (delta update incremental firmado con ML-DSA-44).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Seed {
    pub id: Option<String>,
    pub target: String,
    pub before_root: String,
    pub after_root: String,
    pub changes: Vec<SeedChange>,
    pub firma: Option<FirmaBlock>,
    pub changelog: String,
    /// Resumen semántico opcional (v3.1 AI-friendly metadata). Fuera del payload firmado `SEED_V1`.
    pub resumen: Option<String>,
}

/// Entrada semántica de un residuo multimedia en Capa 4 (`RESIDUO:`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ResiduoItem {
    pub tipo: Option<String>,
    pub mime: Option<String>,
    pub data_url: Option<String>,
    pub caption: Option<String>,
}

/// Historial de seeds aplicados en la evolución del archivo (`HISTORIAL:`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct HistorialBlock {
    pub seeds: Vec<String>,
    pub seed_entries: Vec<Seed>,
}

/// Calcula el hash BLAKE3 canónico de un módulo a partir de su recurso sin decodificarlo.
pub fn compute_module_hash(recurso: &str) -> String {
    format!("blake3:{}", blake3::hash(recurso.as_bytes()).to_hex())
}

/// Normaliza un hash BLAKE3 devolviendo el hex en minúsculas sin prefijo `blake3:`.
pub fn normalize_blake3_hash(raw: &str) -> String {
    let trimmed = raw.trim().to_ascii_lowercase();
    trimmed
        .strip_prefix("blake3:")
        .unwrap_or(&trimmed)
        .to_string()
}

/// Normaliza un hash BLAKE3 garantizando el prefijo `blake3:` si no está vacío.
pub fn normalize_blake3_prefixed(raw: &str) -> String {
    let hex = normalize_blake3_hash(raw);
    if hex.is_empty() {
        String::new()
    } else {
        format!("blake3:{}", hex)
    }
}

/// Calcula el hash raíz BLAKE3 canónico de un `IndexBlock` completo (ordenado por nombre).
pub fn compute_indice_root(indice: &IndexBlock) -> String {
    let mut entries: Vec<&ModuleEntry> = indice.modules.iter().collect();
    entries.sort_by(|a, b| a.name.cmp(&b.name));
    let canonical = entries
        .into_iter()
        .map(|entry| {
            format!(
                "{}={}|deps:[{}]",
                entry.name,
                normalize_blake3_hash(&entry.hash),
                entry.deps.join(",")
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    format!("blake3:{}", blake3::hash(canonical.as_bytes()).to_hex())
}

/// Construye el payload canónico determinista de un `Seed` para firma y verificación ML-DSA-44.
/// Nota v3.1: `resumen` es metadato opcional de accesibilidad/IA y queda fuera de `SEED_V1`
/// para preservar retrocompatibilidad con firmas ML-DSA-44 existentes.
pub fn canonical_seed_payload(seed: &Seed) -> String {
    let mut lines = Vec::with_capacity(7 + seed.changes.len());
    lines.push("SEED_V1".to_string());
    lines.push(format!("id:{}", seed.id.as_deref().unwrap_or("")));
    lines.push(format!(
        "target:{}",
        normalize_blake3_prefixed(&seed.target)
    ));
    lines.push(format!(
        "before_root:{}",
        normalize_blake3_prefixed(&seed.before_root)
    ));
    lines.push(format!(
        "after_root:{}",
        normalize_blake3_prefixed(&seed.after_root)
    ));
    lines.push(format!("changelog:{}", seed.changelog));
    lines.push(format!("changes:{}", seed.changes.len()));
    for c in &seed.changes {
        lines.push(format!(
            "change:{}|{}|{}|{}",
            c.module,
            normalize_blake3_prefixed(&c.hash_old),
            normalize_blake3_prefixed(&c.hash_new),
            c.patch
        ));
    }
    lines.join("\n")
}

/// Llamada declarativa entre módulos sujeta a verificación de capacidades (`LLAMAR:`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ModuleCallExpr {
    pub module: String,
    pub action: String,
    pub required_capability: Option<String>,
}

/// Destino declarado para telemetría (`DESTINOS:`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct TelemetriaDestino {
    pub url: String,
    pub protocolo: String,
    pub firma: Option<String>,
}

/// Dato permitido declarado en un bloque `TELEMETRIA:` (`DATOS_PERMITIDOS:`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct DatoPermitido {
    pub nombre: String,
    pub tipo: String,
    pub rango: Option<String>,
}

/// Entrada generada de whitelist `(dato, destino)` para enforcement de red.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct TelemetriaWhitelistEntry {
    pub dato: String,
    pub destino: String,
    pub protocolo: String,
}

/// Bloque declarativo de telemetría en Capa 0 (`TELEMETRIA:`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct TelemetriaBlock {
    pub proposito: String,
    pub destinos: Vec<TelemetriaDestino>,
    pub datos_permitidos: Vec<DatoPermitido>,
    pub datos_prohibidos: Vec<String>,
    pub frecuencia: String,
    pub retencion: String,
    pub consentimiento: String,
    pub whitelist: Vec<TelemetriaWhitelistEntry>,
}

/// Entrada de auditoría del tráfico de telemetría en tiempo de ejecución (`historial_telemetria`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct TelemetriaLogEntry {
    pub modulo: String,
    pub dato: String,
    pub destino: String,
    pub protocolo: String,
    pub permitido: bool,
    pub motivo: String,
}

/// Construye la whitelist `(dato, destino, protocolo)` excluyendo cualquier dato prohibido.
pub fn build_telemetria_whitelist(
    destinos: &[TelemetriaDestino],
    datos_permitidos: &[DatoPermitido],
    datos_prohibidos: &[String],
) -> Vec<TelemetriaWhitelistEntry> {
    let mut whitelist = Vec::new();
    for dato in datos_permitidos {
        let dato_name = dato.nombre.trim();
        if dato_name.is_empty() {
            continue;
        }
        let is_prohibited = datos_prohibidos
            .iter()
            .any(|p| p.trim().eq_ignore_ascii_case(dato_name));
        if is_prohibited {
            continue;
        }
        for dest in destinos {
            let url = dest.url.trim();
            if url.is_empty() {
                continue;
            }
            whitelist.push(TelemetriaWhitelistEntry {
                dato: dato_name.to_string(),
                destino: url.to_string(),
                protocolo: dest.protocolo.trim().to_string(),
            });
        }
    }
    whitelist
}

/// Módulo independiente con soporte Lazy Loading, Sandbox y Capabilities (E.2):
/// MODULO: Nombre["Mapa_3D"] | Tipo["3d"] | Lazy[true] | Sandbox[true] | Z[0] | Recurso["..."]
#[derive(Debug, Clone, PartialEq)]
pub struct ModuloItem {
    pub nombre: String,
    pub tipo: String,
    pub lazy: bool,
    pub sandbox: bool,
    pub z: i32,
    pub recurso: String,
    pub modo: Option<String>,
    pub activo: bool,
    pub hash: Option<String>,
    pub capacidades: Vec<String>,
    pub puede_llamar: Vec<String>,
    pub no_puede_llamar: Vec<String>,
    pub restringido: bool,
    pub descripcion: Option<String>,
}

/// Item topológico de la Capa 1: `Nombre[Hello World]`
#[derive(Debug, Clone, PartialEq)]
pub struct TopologyItem {
    pub key: String,
    pub value: Parametro,
}

/// Bloque de referencia a un Design System maestro en Capa 1 (`REFERENCIA:`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ReferenciaBlock {
    pub archivo: String,
    pub importar: Vec<String>,
    pub snapshot: Option<String>,
}

/// Resultado de una referencia de Design System evaluada.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ReferenciaResult {
    pub archivo: String,
    pub importar: Vec<String>,
    pub imported_keys: Vec<String>,
}

/// Bloque de snapshot explícito de estado 8D y TOPOLOGICOS (`SNAPSHOT:`).
#[derive(Debug, Clone, PartialEq, Default)]
pub struct SnapshotBlock {
    pub label: Option<String>,
    pub state: Option<[f64; 8]>,
    pub topology: Vec<TopologyItem>,
}

/// Nodo del grafo causal (Capa 2).
#[derive(Debug, Clone, PartialEq)]
pub struct CausalNode {
    pub id: String,
    pub depends_on: Vec<String>,
    pub operator: Option<String>,
    pub params: Vec<NamedParam>,
}

/// Punto de trayectoria emocional (Capa 3): `t0.5[vec8]`
#[derive(Debug, Clone, PartialEq)]
pub struct TrajectoryPoint {
    pub t: f64,
    pub vector: [f64; 8],
}

/// Entrada armónica (Capa 3): `528[Reparacion]`
#[derive(Debug, Clone, PartialEq)]
pub struct HarmonicEntry {
    pub freq_hz: f64,
    pub label: String,
}

/// Bloque de pesos de reconstrucción.
#[derive(Debug, Clone, PartialEq)]
pub struct WeightsBlock {
    pub topologicos: f64,
    pub causales: f64,
    pub resonancia: f64,
    pub interferencia: f64,
}

impl WeightsBlock {
    /// Valida que los 4 pesos sumen ~1.0 (± 1e-6).
    pub fn validate_sum(&self) -> Result<(), String> {
        let sum = self.topologicos + self.causales + self.resonancia + self.interferencia;
        if (sum - 1.0).abs() > 1e-6 {
            return Err(format!(
                "PESOS_RECONSTRUCCION deben sumar 1.0 (suma actual: {:.6})",
                sum
            ));
        }
        Ok(())
    }
}

// ============================================================================
// STATEMENT (nodo unificado del AST)
// ============================================================================

/// Un statement de K-Script o de `.koko` v2.0.
#[derive(Debug, Clone, PartialEq)]
pub enum StatementKind {
    // ---- K-Script v1.1 ----
    /// Comando básico con verbo y sujeto.
    Command(Command),
    /// Pipeline: `A >> B >> C`
    Pipeline(Vec<Statement>),
    /// Layout vertical/horizontal: `•|` o `•-`
    Layout(LayoutExpr),
    /// Mapa visual: `🗺️[...]`
    LayoutMap(LayoutMap),
    /// Comentario (`// ...` o `# ...`).
    Comment(String),

    // ---- Koko v2.0 — Capa 0 ----
    /// `VERSION: "2.0.0"` / `AUTOR: ...` / `HASH: ...` / `FIRMA: ...`
    HeaderField { key: String, value: Parametro },
    /// `FIRMA: Algoritmo["ML-DSA-44"] | Hash["blake3:..."] | Sello["..."]`
    Firma(FirmaBlock),
    /// `MANIFIESTO: Tipo["image"] | Descripcion["..."] | Icono["..."] | Formato["png"]`
    Manifiesto(Manifiesto),
    /// `INDICE: modulo[nombre] = hash | size:NKB | deps:[a,b,c]`
    Index(IndexBlock),
    /// `HISTORIAL: Seed1 | Seed2 | ...` o bloques `SEED:`
    Historial(HistorialBlock),
    /// `SEED: Target[...] | Before_Root[...] | After_Root[...] | ...`
    Seed(Seed),
    /// `TELEMETRIA: Proposito[...] | Destinos: ... | Datos_Permitidos: ...`
    Telemetria(TelemetriaBlock),
    /// `RECURSOS: Memoria_Max["128MB"] | GPU_Max["64MB"] | CPU_Max["50%"]`
    Recursos(RecursosBlock),
    /// `COMPOSICION: CAPA: Nombre["..."] | Z[0] | Modo["normal"] | Opacidad[1.0] | Recurso["..."]`
    Composicion(Vec<CapaItem>),
    /// `MODULOS: MODULO: Nombre["..."] | Tipo["3d"] | Lazy[true] | Sandbox[true] | Z[0] | Recurso["..."]`
    Modulos(Vec<ModuloItem>),
    /// `LLAMAR: modulo -> accion` (verificación declarativa de capacidades entre módulos)
    ModuleCall(ModuleCallExpr),
    /// `INVARIANT: Etica >= 0.85`
    Invariant(InvariantExpr),
    /// `FRECUENCIAS: 174 | 285 | ...`
    Frequencies(Vec<f64>),

    // ---- Koko v2.0 — Capa 1 ----
    /// `TOPOLOGICOS: Nombre[...] | Genero[...] | ...`
    Topology(Vec<TopologyItem>),
    /// `REFERENCIA: Archivo["mi_marca.koko"] | Importar["Paleta", "Boton_Pastilla"]`
    Referencia(ReferenciaBlock),
    /// `SNAPSHOT: ...`
    Snapshot(SnapshotBlock),

    // ---- Koko v2.0 — Capa 2 ----
    /// `CAUSAL: NODO_00_Semilla[...]`
    CausalNode(CausalNode),
    /// `ORDEN: NODO_00 | NODO_01 | ...`
    CausalOrder(Vec<String>),

    // ---- Koko v2.0 — Capa 3 ----
    /// `RESONANCIA: Vector[8 floats]`
    Resonance([f64; 8]),
    /// `TRAYECTORIA: t0.0[...] | t0.5[...] | ...`
    Trajectory(Vec<TrajectoryPoint>),
    /// `ARMONICOS: 432[...] | 528[...] | ...`
    Harmonics(Vec<HarmonicEntry>),

    // ---- Koko v2.0 — Capa 4 ----
    /// `RESIDUO: Mascara[...] | Algoritmo[...] | ...`
    Residue(Vec<NamedParam>),

    // ---- Koko v2.0 — Pesos ----
    /// `PESOS: Topologicos[0.30] | Causales[0.0] | ...`
    Weights(WeightsBlock),

    // ---- Koko v2.0 — UI / K-CSS (Fase A) ----
    /// `Ui:<Nombre>` con Rosa de los Vientos, Aire por guiones y layouts visuales.
    UiSection(Box<KokoUiSection>),

    // ---- Koko v3.2 — Navegación Fractal (Fase 3.2.a) ----
    /// `NODO: <Id> | Padre: ... | Posicion: [x, y, zoom] | ...`
    Nodo(NavNode),
}

/// Un statement con su span.
pub type Statement = Spanned<StatementKind>;

// ============================================================================
// RIMA — RAÍZ DEL AST
// ============================================================================

/// Archivo `.koko` o script K-Script completo.
#[derive(Debug, Clone, PartialEq)]
pub struct Rima {
    pub name: String,
    pub statements: Vec<Statement>,
    /// Versión detectada: K-Script v1.1, .koko v2.0, o mixto.
    pub version: FileVersion,
    /// Contenido canónico sin la línea `FIRMA:` (usado para verificar integridad BLAKE3 + ML-DSA-44).
    pub signed_payload: Option<String>,
}

/// Versión del archivo fuente.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileVersion {
    KScriptV11,
    KokoV20,
    Mixed,
    Unknown,
}

impl Rima {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            statements: Vec::new(),
            version: FileVersion::Unknown,
            signed_payload: None,
        }
    }

    /// Itera sobre todos los commands del archivo (incluyendo nested en pipelines).
    pub fn iter_commands(&self) -> Box<dyn Iterator<Item = &Command> + '_> {
        Box::new(self.statements.iter().flat_map(iter_commands_in))
    }

    /// Cuenta cuántos verbos conocidos y desconocidos hay.
    pub fn stats(&self) -> RimaStats {
        let mut stats = RimaStats::default();
        for cmd in self.iter_commands() {
            if cmd.verb.is_known() {
                stats.known_verbs += 1;
            } else {
                stats.unknown_verbs.push(cmd.verb.raw_name.clone());
            }
            if !cmd.subject.is_known() {
                stats.unknown_subjects.push(cmd.subject.raw_name.clone());
            }
        }
        stats
    }
}

fn iter_commands_in<'a>(s: &'a Statement) -> Box<dyn Iterator<Item = &'a Command> + 'a> {
    match &s.node {
        StatementKind::Command(c) => Box::new(std::iter::once(c)),
        StatementKind::Pipeline(stmts) => Box::new(stmts.iter().flat_map(iter_commands_in)),
        StatementKind::Layout(LayoutExpr::Vertical(cells))
        | StatementKind::Layout(LayoutExpr::Horizontal(cells))
        | StatementKind::Layout(LayoutExpr::WithColumns { cells, .. }) => {
            Box::new(cells.iter().flat_map(|c| iter_commands_in(&c.content)))
        }
        _ => Box::new(std::iter::empty()),
    }
}

/// Estadísticas de un archivo.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct RimaStats {
    pub known_verbs: usize,
    pub unknown_verbs: Vec<String>,
    pub unknown_subjects: Vec<String>,
}

// ============================================================================
// TESTS
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;

    fn vref(name: &str, id: Option<usize>) -> VerbRef {
        VerbRef::new(name, id)
    }

    fn sref(name: &str, id: Option<usize>) -> SubjectRef {
        SubjectRef::new(name, id)
    }

    fn cmd(verb: &str, vid: Option<usize>, subj: &str, sid: Option<usize>) -> Statement {
        Spanned::synthetic(StatementKind::Command(Command {
            verb: vref(verb, vid),
            subject: sref(subj, sid),
            params: Vec::new(),
            modifiers: Vec::new(),
            time: None,
            condition: None,
        }))
    }

    #[test]
    fn test_simple_command() {
        let stmt = cmd("Armonizar", Some(59), "Suelo_Biotico", Some(0));
        if let StatementKind::Command(c) = &stmt.node {
            assert_eq!(c.verb.raw_name, "Armonizar");
            assert_eq!(c.verb.canonical_id, Some(59));
            assert!(c.verb.is_known());
            assert_eq!(c.subject.raw_name, "Suelo_Biotico");
        } else {
            panic!("Se esperaba Command");
        }
    }

    #[test]
    fn test_command_with_hz_param() {
        let stmt = Spanned::synthetic(StatementKind::Command(Command {
            verb: vref("Armonizar", Some(59)),
            subject: sref("Suelo_Biotico", Some(0)),
            params: vec![Parametro::Hertz(528.0)],
            modifiers: vec![Modificador::Pulse],
            time: Some(Tiempo::Now),
            condition: None,
        }));
        if let StatementKind::Command(c) = &stmt.node {
            assert_eq!(c.params.len(), 1);
            assert!(matches!(c.params[0], Parametro::Hertz(hz) if (hz - 528.0).abs() < 1e-9));
            assert!(matches!(c.modifiers[0], Modificador::Pulse));
            assert!(matches!(c.time, Some(Tiempo::Now)));
        }
    }

    #[test]
    fn test_pipeline() {
        let s1 = cmd("Ver", Some(32), "Camara_Esencia", None);
        let s2 = cmd("Guardar", Some(11), "Archivo_Imagen", None);
        let pipeline = Spanned::synthetic(StatementKind::Pipeline(vec![s1, s2]));
        if let StatementKind::Pipeline(stmts) = &pipeline.node {
            assert_eq!(stmts.len(), 2);
        } else {
            panic!("Se esperaba Pipeline");
        }
    }

    #[test]
    fn test_koko_v2_full() {
        let mut rima = Rima::new("HelloWorld_v2");
        rima.version = FileVersion::KokoV20;

        // Capa 0
        rima.statements
            .push(Spanned::synthetic(StatementKind::HeaderField {
                key: "VERSION".into(),
                value: Parametro::String("2.0.0-hello".into()),
            }));
        rima.statements
            .push(Spanned::synthetic(StatementKind::Invariant(
                InvariantExpr {
                    subject: "Etica".into(),
                    op: RelationalOp::Gte,
                    value: 0.85,
                },
            )));
        rima.statements
            .push(Spanned::synthetic(StatementKind::Frequencies(vec![
                0.174, 0.285, 0.396, 0.417, 0.432, 0.528, 0.639, 0.741, 0.852, 0.963,
            ])));

        // Capa 1
        rima.statements
            .push(Spanned::synthetic(StatementKind::Topology(vec![
                TopologyItem {
                    key: "Nombre".into(),
                    value: Parametro::String("Hello".into()),
                },
                TopologyItem {
                    key: "Genero".into(),
                    value: Parametro::Identifier("Visualizador".into()),
                },
            ])));

        // Capa 3
        rima.statements
            .push(Spanned::synthetic(StatementKind::Resonance([
                0.4, 0.15, 0.5, 0.2, 0.95, 0.1, 0.528, 0.08,
            ])));

        // Pesos
        let weights = WeightsBlock {
            topologicos: 0.30,
            causales: 0.0,
            resonancia: 0.70,
            interferencia: 0.0,
        };
        assert!(weights.validate_sum().is_ok());
        rima.statements
            .push(Spanned::synthetic(StatementKind::Weights(weights)));

        // Verificaciones
        assert_eq!(rima.name, "HelloWorld_v2");
        assert_eq!(rima.version, FileVersion::KokoV20);
        assert_eq!(rima.statements.len(), 6);
    }

    #[test]
    fn test_weights_validation_fails() {
        let weights = WeightsBlock {
            topologicos: 0.5,
            causales: 0.5,
            resonancia: 0.5,
            interferencia: 0.5, // suma 2.0 → error
        };
        assert!(weights.validate_sum().is_err());
    }

    #[test]
    fn test_rima_stats_with_unknown_verb() {
        let mut rima = Rima::new("test");
        rima.statements
            .push(cmd("Armonizar", Some(59), "Suelo_Biotico", Some(0)));
        rima.statements
            .push(cmd("InventadoXYZ", None, "Suelo_Biotico", Some(0)));
        let stats = rima.stats();
        assert_eq!(stats.known_verbs, 1);
        assert_eq!(stats.unknown_verbs.len(), 1);
        assert_eq!(stats.unknown_verbs[0], "InventadoXYZ");
    }

    #[test]
    fn test_iter_commands_through_pipeline() {
        let mut rima = Rima::new("test");
        let s1 = cmd("Sentir", Some(33), "Clima", None);
        let s2 = cmd("Visualizar", Some(40), "Lienzo", None);
        rima.statements
            .push(Spanned::synthetic(StatementKind::Pipeline(vec![s1, s2])));
        let cmds: Vec<&Command> = rima.iter_commands().collect();
        assert_eq!(cmds.len(), 2);
    }

    #[test]
    fn test_causal_node() {
        let node = CausalNode {
            id: "NODO_00_Semilla".into(),
            depends_on: vec![],
            operator: Some("Instanciar".into()),
            params: vec![NamedParam {
                key: "Escena".into(),
                value: Parametro::String("nave".into()),
            }],
        };
        let stmt = Spanned::synthetic(StatementKind::CausalNode(node));
        if let StatementKind::CausalNode(n) = &stmt.node {
            assert_eq!(n.id, "NODO_00_Semilla");
            assert_eq!(n.operator.as_deref(), Some("Instanciar"));
        }
    }

    #[test]
    fn test_trajectory_point() {
        let tp = TrajectoryPoint {
            t: 0.5,
            vector: [0.3, 0.1, 0.4, 0.2, 0.7, 0.1, 0.4, 0.2],
        };
        let stmt = Spanned::synthetic(StatementKind::Trajectory(vec![tp.clone()]));
        if let StatementKind::Trajectory(pts) = &stmt.node {
            assert_eq!(pts.len(), 1);
            assert!((pts[0].t - 0.5).abs() < 1e-9);
            assert!((pts[0].vector[4] - 0.7).abs() < 1e-9);
        }
    }

    #[test]
    fn test_span_zero() {
        let s = Span::zero();
        assert_eq!(s.line, 0);
        assert_eq!(s.col, 0);
    }
}
