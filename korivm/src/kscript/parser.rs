//! Módulo `parser`: convierte tokens de K-Script / .koko v2.0 en un AST `Rima`.
//!
//! Recursión descendente, sin llaves, alineado con `ast.rs` v2.0 y `lexer.rs`.
//! El parser rellena `VerbRef.canonical_id` y `SubjectRef.canonical_id`
//! consultando `KScriptDictionary` en tiempo de parseo.

use crate::kscript::ast::*;
use crate::kscript::dictionary::KScriptDictionary;
use crate::kscript::lexer::{Lexer, SpannedToken, Token};
use crate::kscript::nav_ast::{NavContent, NavNode, NavPosition};
use crate::kscript::ui_ast::{
    AirScale, KokoUiSection, ResponsiveMutation, UiContent, UiContentItem, UiGlyphLayout,
    UiGlyphOrientation, UiModifier, WindRoseSlot,
};
use crate::kscript::ui_tokens::{
    parse_ui_align, parse_ui_bool, parse_ui_grid_spec, parse_ui_typography_scale,
    resolve_vibe_tokens,
};
use std::fmt;

// ============================================================================
// ERRORES
// ============================================================================

#[derive(Debug, Clone, PartialEq)]
pub struct ParseError {
    pub message: String,
    pub span: Span,
}

impl fmt::Display for ParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "Error de parseo en línea {}, col {}: {}",
            self.span.line, self.span.col, self.message
        )
    }
}

impl std::error::Error for ParseError {}

impl ParseError {
    fn new(message: impl Into<String>, span: Span) -> Self {
        Self {
            message: message.into(),
            span,
        }
    }
}

// ============================================================================
// PARSER
// ============================================================================

pub struct Parser {
    tokens: Vec<SpannedToken>,
    pos: usize,
}

impl Parser {
    pub fn new(tokens: Vec<SpannedToken>) -> Self {
        Self { tokens, pos: 0 }
    }

    /// Punto de entrada: string → Rima.
    pub fn parse(input: &str) -> Result<Rima, ParseError> {
        let mut lexer = Lexer::new(input);
        let tokens = lexer
            .tokenize()
            .map_err(|e| ParseError::new(e.message, e.span))?;
        let mut p = Self::new(tokens);
        let mut rima = p.parse_program()?;
        rima.signed_payload = Some(strip_firma_from_koko_source(input));
        Ok(rima)
    }

    // ---- Programa completo ----

    fn parse_program(&mut self) -> Result<Rima, ParseError> {
        self.skip_newlines();

        let mut name = "unnamed".to_string();
        let mut version = FileVersion::Unknown;

        if self.check_keyword("RIMA") {
            self.advance();
            self.expect(&Token::Colon)?;
            name = self.expect_identifier()?;
            version = FileVersion::KokoV20;
            self.skip_newlines();
        }

        let mut statements = Vec::new();
        loop {
            self.skip_newlines();
            if self.check_eof() {
                break;
            }
            statements.push(self.parse_statement()?);
        }

        if version == FileVersion::Unknown {
            let has_v2 = statements.iter().any(|s| is_v2_kind(&s.node));
            version = if has_v2 {
                FileVersion::KokoV20
            } else {
                FileVersion::KScriptV11
            };
        }

        Ok(Rima {
            name,
            statements,
            version,
            signed_payload: None,
        })
    }

    // ---- Dispatcher ----

    fn parse_statement(&mut self) -> Result<Statement, ParseError> {
        let start = self.current_span();

        if let Some(ident) = self.peek_identifier() {
            match ident.to_uppercase().as_str() {
                "VERSION" | "AUTOR" | "HASH" => return self.parse_header_field(start),
                "FIRMA" => return self.parse_firma(start),
                "MANIFIESTO" => return self.parse_manifiesto(start),
                "INDICE" => return self.parse_indice(start),
                "HISTORIAL" => return self.parse_historial(start),
                "SEED" => return self.parse_standalone_seed(start),
                "TELEMETRIA" | "TELEMETRÍA" => return self.parse_telemetria(start),
                "RECURSOS" => return self.parse_recursos(start),
                "COMPOSICION" => return self.parse_composicion(start),
                "MODULOS" => return self.parse_modulos(start),
                "MODULO" => return self.parse_standalone_modulo(start),
                "LLAMAR" => return self.parse_module_call(start),
                "INVARIANT" => return self.parse_invariant(start),
                "FRECUENCIAS" => return self.parse_frequencies(start),
                "TOPOLOGICOS" => return self.parse_topology(start),
                "REFERENCIA" => return self.parse_referencia(start),
                "SNAPSHOT" => return self.parse_snapshot(start),
                "CAUSAL" => return self.parse_causal_node(start),
                "ORDEN" => return self.parse_causal_order(start),
                "RESONANCIA" => return self.parse_resonance(start),
                "TRAYECTORIA" => return self.parse_trajectory(start),
                "ARMONICOS" => return self.parse_harmonics(start),
                "RESIDUO" => return self.parse_residue(start),
                "NODO" => return self.parse_nodo(start),
                "PESOS" => return self.parse_weights(start),
                "UI" if self
                    .tokens
                    .get(self.pos + 1)
                    .is_some_and(|st| matches!(st.0, Token::Colon)) =>
                {
                    return self.parse_ui_section(start);
                }
                _ => {}
            }
        }
        if self.peek_wind_rose_slot().is_some()
            || (self.check(&Token::GlyphMap) && self.peek_wind_rose_slot_at(1).is_some())
        {
            return self.parse_standalone_wind_rose_section(start);
        }
        self.parse_kscript(start)
    }

    // ---- Capa 0 ----

    fn parse_header_field(&mut self, start: Span) -> Result<Statement, ParseError> {
        let key = self.expect_identifier()?;
        self.expect(&Token::Colon)?;
        let value = self.parse_param()?;
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(
            StatementKind::HeaderField { key, value },
            start,
        ))
    }

    fn parse_firma(&mut self, start: Span) -> Result<Statement, ParseError> {
        let key = self.expect_identifier()?;
        self.expect(&Token::Colon)?;

        // Soportar FIRMA estructurada v2 (`Algoritmo["ML-DSA-44"] | Hash["..."] | Sello["..."]`)
        // y mantener compatibilidad legacy (`FIRMA: ML-DSA-65-TEST`).
        let is_structured = matches!(self.peek_token(), Token::Identifier(_))
            && self
                .tokens
                .get(self.pos + 1)
                .is_some_and(|st| matches!(st.0, Token::OpenBracket));

        if !is_structured {
            let value = self.parse_param()?;
            self.consume_optional(&Token::Semicolon);
            return Ok(Spanned::new(
                StatementKind::HeaderField { key, value },
                start,
            ));
        }

        let mut firma = FirmaBlock::default();
        loop {
            let field_key = self.expect_identifier()?;
            self.expect(&Token::OpenBracket)?;
            let param = self.parse_param()?;
            self.expect(&Token::CloseBracket)?;

            let val_str = match param {
                Parametro::String(s) | Parametro::Identifier(s) => s,
                Parametro::Integer(i) => i.to_string(),
                Parametro::Number(n) => n.to_string(),
                _ => {
                    return Err(self.err_at_current(format!(
                        "valor inválido para campo '{}' en FIRMA",
                        field_key
                    )))
                }
            };

            match field_key.to_lowercase().as_str() {
                "algoritmo" | "algorithm" | "alg" => firma.algoritmo = val_str,
                "hash" | "digest" | "blake3" => firma.hash = Some(val_str),
                "sello" | "firma" | "signature" | "sig" => firma.sello = Some(val_str),
                "publickey" | "public_key" | "clavepublica" | "clave_publica" | "pk" => {
                    firma.public_key = Some(val_str)
                }
                _ => {}
            }

            if !self.consume_optional(&Token::Bar) {
                break;
            }
        }
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::Firma(firma), start))
    }

    fn parse_manifiesto(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("MANIFIESTO")?;
        self.expect(&Token::Colon)?;

        let mut manifiesto = Manifiesto::default();
        loop {
            let key = self.expect_identifier()?;
            self.expect(&Token::OpenBracket)?;
            let param = self.parse_param()?;
            self.expect(&Token::CloseBracket)?;

            let val_str = match param {
                Parametro::String(s) | Parametro::Identifier(s) => s,
                Parametro::Integer(i) => i.to_string(),
                Parametro::Number(n) => n.to_string(),
                _ => {
                    return Err(self.err_at_current(format!(
                        "valor inválido para campo '{}' en MANIFIESTO",
                        key
                    )))
                }
            };

            match key.to_lowercase().as_str() {
                "tipo" | "type" => manifiesto.tipo = Some(val_str),
                "descripcion" | "descripción" | "description" => {
                    manifiesto.descripcion = Some(val_str)
                }
                "icono" | "icon" => manifiesto.icono = Some(val_str),
                "formato" | "format" | "mime" => manifiesto.formato = Some(val_str),
                "codificacion" | "codificación" | "encoding" => {
                    manifiesto.codificacion = Some(val_str)
                }
                _ => {}
            }

            if !self.consume_optional(&Token::Bar) {
                break;
            }
        }
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::Manifiesto(manifiesto), start))
    }

    fn parse_indice(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("INDICE")?;
        self.expect(&Token::Colon)?;
        self.skip_newlines();

        let mut modules = Vec::new();
        loop {
            self.skip_newlines();
            let is_entry = self
                .peek_identifier()
                .is_some_and(|s| s.eq_ignore_ascii_case("modulo"))
                && self
                    .tokens
                    .get(self.pos + 1)
                    .is_some_and(|st| matches!(st.0, Token::OpenBracket));
            if !is_entry {
                break;
            }

            self.expect_keyword("modulo")?;
            self.expect(&Token::OpenBracket)?;
            let name = match self.peek_token().clone() {
                Token::String(s) | Token::Identifier(s) => {
                    self.advance();
                    s.trim().to_string()
                }
                other => {
                    return Err(self.err_at_current(format!(
                        "se esperaba nombre de módulo en INDICE, se encontró {}",
                        other.kind_name()
                    )))
                }
            };
            self.expect(&Token::CloseBracket)?;
            self.expect(&Token::Equals)?;

            let hash = self.parse_indice_hash()?;
            let mut size_bytes: u64 = 0;
            let mut deps: Vec<String> = Vec::new();
            let mut capacidades: Vec<String> = Vec::new();
            let mut puede_llamar: Vec<String> = Vec::new();
            let mut no_puede_llamar: Vec<String> = Vec::new();
            let mut descripcion: Option<String> = None;

            while self.consume_optional(&Token::Bar) {
                let meta_key = self.expect_identifier()?.to_lowercase();
                match meta_key.as_str() {
                    "size" | "tamano" | "tamaño" | "bytes" => {
                        size_bytes = self.parse_indice_size()?;
                    }
                    "deps" | "dependencias" | "dependencies" => {
                        self.consume_optional(&Token::Colon);
                        self.expect(&Token::OpenBracket)?;
                        while !self.check(&Token::CloseBracket) {
                            let dep = match self.peek_token().clone() {
                                Token::String(s) | Token::Identifier(s) => {
                                    self.advance();
                                    s.trim().to_string()
                                }
                                other => {
                                    return Err(self.err_at_current(format!(
                                        "se esperaba dependencia en INDICE, se encontró {}",
                                        other.kind_name()
                                    )))
                                }
                            };
                            if !dep.is_empty() {
                                deps.push(dep);
                            }
                            if !self.consume_optional(&Token::Comma) {
                                break;
                            }
                        }
                        self.expect(&Token::CloseBracket)?;
                    }
                    "capacidades" | "capabilities" => {
                        self.consume_optional(&Token::Colon);
                        capacidades = self.parse_capability_list()?;
                    }
                    "puede_llamar" | "puedellamar" | "can_call" => {
                        self.consume_optional(&Token::Colon);
                        puede_llamar = self.parse_capability_list()?;
                    }
                    "no_puede_llamar" | "nopuedellamar" | "cannot_call" => {
                        self.consume_optional(&Token::Colon);
                        no_puede_llamar = self.parse_capability_list()?;
                    }
                    "descripcion" | "descripción" | "description" => {
                        self.consume_optional(&Token::Colon);
                        if self.check(&Token::OpenBracket) {
                            let val = self.parse_seed_bracket_value()?;
                            let trimmed = val.trim();
                            if !trimmed.is_empty() {
                                descripcion = Some(trimmed.to_string());
                            }
                        } else if let Token::String(s) = self.peek_token().clone() {
                            self.advance();
                            let trimmed = s.trim();
                            if !trimmed.is_empty() {
                                descripcion = Some(trimmed.to_string());
                            }
                        }
                    }
                    _ => {
                        self.consume_optional(&Token::Colon);
                        if self.consume_optional(&Token::OpenBracket) {
                            while !self.check(&Token::CloseBracket) && !self.check_eof() {
                                self.advance();
                            }
                            self.expect(&Token::CloseBracket)?;
                        } else if !self.check(&Token::Bar)
                            && !self.check(&Token::Semicolon)
                            && !self.check(&Token::Newline)
                            && !self.check_eof()
                        {
                            self.advance();
                        }
                    }
                }
            }

            self.consume_optional(&Token::Semicolon);
            modules.push(ModuleEntry {
                name,
                hash,
                size_bytes,
                deps,
                capacidades,
                puede_llamar,
                no_puede_llamar,
                descripcion,
            });
        }

        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(
            StatementKind::Index(IndexBlock { modules }),
            start,
        ))
    }

    fn parse_indice_hash(&mut self) -> Result<String, ParseError> {
        if let Token::String(s) = self.peek_token().clone() {
            self.advance();
            let trimmed = s.trim().to_string();
            if trimmed.is_empty() {
                return Err(self.err_at_current("hash vacío en INDICE"));
            }
            return Ok(trimmed);
        }

        let mut parts = String::new();
        while !self.check(&Token::Bar)
            && !self.check(&Token::Semicolon)
            && !self.check(&Token::Newline)
            && !self.check_eof()
        {
            match self.peek_token().clone() {
                Token::Identifier(s) => {
                    parts.push_str(&s);
                    self.advance();
                }
                Token::Integer(i) => {
                    let span_len = self.current_span().len as usize;
                    let s = if i >= 0 && span_len > 0 {
                        format!("{:0>width$}", i, width = span_len)
                    } else {
                        i.to_string()
                    };
                    parts.push_str(&s);
                    self.advance();
                }
                Token::Colon => {
                    parts.push(':');
                    self.advance();
                }
                other => {
                    return Err(self.err_at_current(format!(
                        "token inválido '{}' en hash de INDICE",
                        other.kind_name()
                    )))
                }
            }
        }
        let trimmed = parts.trim().to_string();
        if trimmed.is_empty() {
            return Err(self.err_at_current("se esperaba hash en INDICE"));
        }
        Ok(trimmed)
    }

    fn parse_indice_size(&mut self) -> Result<u64, ParseError> {
        let has_colon = self.consume_optional(&Token::Colon);
        let has_bracket = !has_colon && self.consume_optional(&Token::OpenBracket);
        if !has_colon && !has_bracket {
            return Err(self.err_at_current("se esperaba ':' o '[' después de size en INDICE"));
        }

        let raw = match self.peek_token().clone() {
            Token::String(s) | Token::Identifier(s) => {
                self.advance();
                s
            }
            Token::Integer(i) => {
                self.advance();
                if let Some(unit) = self.peek_identifier().map(|s| s.to_string()) {
                    self.advance();
                    format!("{}{}", i, unit)
                } else {
                    format!("{}B", i)
                }
            }
            Token::Number(n) => {
                self.advance();
                if let Some(unit) = self.peek_identifier().map(|s| s.to_string()) {
                    self.advance();
                    format!("{}{}", n, unit)
                } else {
                    return Err(self.err_at_current("size numérico requiere unidad en INDICE"));
                }
            }
            other => {
                return Err(self.err_at_current(format!(
                    "se esperaba tamaño en INDICE, se encontró {}",
                    other.kind_name()
                )))
            }
        };

        if has_bracket {
            self.expect(&Token::CloseBracket)?;
        }

        if let Some(bytes) = parse_memory_budget_bytes(&raw) {
            return Ok(bytes);
        }
        if let Ok(plain) = raw.trim().parse::<u64>() {
            return Ok(plain);
        }
        Err(self.err_at_current(format!("tamaño inválido en INDICE: '{}'", raw)))
    }

    fn parse_historial(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("HISTORIAL")?;
        self.expect(&Token::Colon)?;

        let mut seeds = Vec::new();
        let mut seed_entries = Vec::new();
        let is_labeled_bracket = self
            .peek_identifier()
            .is_some_and(|s| s.eq_ignore_ascii_case("seeds") || s.eq_ignore_ascii_case("seed"))
            && self
                .tokens
                .get(self.pos + 1)
                .is_some_and(|st| matches!(st.0, Token::OpenBracket));
        let is_inline_seed = self
            .peek_identifier()
            .is_some_and(|s| s.eq_ignore_ascii_case("seed"))
            && self
                .tokens
                .get(self.pos + 1)
                .is_some_and(|st| matches!(st.0, Token::Colon));

        if self.consume_optional(&Token::OpenBracket) {
            while !self.check(&Token::CloseBracket) {
                let seed = self.expect_seed_label()?;
                seeds.push(seed);
                if !self.consume_optional(&Token::Comma) {
                    break;
                }
            }
            self.expect(&Token::CloseBracket)?;
        } else if is_labeled_bracket {
            loop {
                self.expect_identifier()?;
                self.expect(&Token::OpenBracket)?;
                while !self.check(&Token::CloseBracket) {
                    let seed = self.expect_seed_label()?;
                    seeds.push(seed);
                    if !self.consume_optional(&Token::Comma) {
                        break;
                    }
                }
                self.expect(&Token::CloseBracket)?;
                if !self.consume_optional(&Token::Bar) {
                    break;
                }
            }
        } else if !is_inline_seed
            && !self.check(&Token::Semicolon)
            && !self.check(&Token::Newline)
            && !self.check_eof()
        {
            loop {
                let seed = self.expect_seed_label()?;
                seeds.push(seed);
                if !self.consume_optional(&Token::Bar) && !self.consume_optional(&Token::Comma) {
                    break;
                }
            }
        }

        self.consume_optional(&Token::Semicolon);

        while self.has_seed_block_ahead() {
            self.skip_newlines();
            self.expect_keyword("SEED")?;
            self.expect(&Token::Colon)?;
            let seed = self.parse_seed_fields()?;
            self.consume_optional(&Token::Semicolon);
            let label = seed
                .id
                .clone()
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| {
                    if !seed.changelog.is_empty() {
                        seed.changelog.clone()
                    } else {
                        seed.after_root.clone()
                    }
                });
            if !label.is_empty() {
                seeds.push(label);
            }
            seed_entries.push(seed);
        }

        Ok(Spanned::new(
            StatementKind::Historial(HistorialBlock {
                seeds,
                seed_entries,
            }),
            start,
        ))
    }

    fn parse_standalone_seed(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("SEED")?;
        self.expect(&Token::Colon)?;
        let seed = self.parse_seed_fields()?;
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::Seed(seed), start))
    }

    fn has_seed_block_ahead(&self) -> bool {
        let mut idx = self.pos;
        while let Some((tok, _)) = self.tokens.get(idx) {
            if matches!(tok, Token::Newline | Token::Comment(_)) {
                idx += 1;
                continue;
            }
            if let Token::Identifier(s) = tok {
                if s.eq_ignore_ascii_case("seed") {
                    return self
                        .tokens
                        .get(idx + 1)
                        .is_some_and(|(next, _)| matches!(next, Token::Colon));
                }
            }
            return false;
        }
        false
    }

    fn is_seed_field_keyword(ident: &str, allow_firma: bool) -> bool {
        match ident.to_lowercase().as_str() {
            "id" | "nombre" | "name" | "target" | "before_root" | "beforeroot" | "before"
            | "after_root" | "afterroot" | "after" | "changelog" | "descripcion"
            | "descripción" | "description" | "mensaje" | "resumen" | "summary" | "cambio"
            | "change" => true,
            "firma" => allow_firma,
            _ => false,
        }
    }

    fn has_seed_field_ahead(&self, allow_firma: bool) -> bool {
        let mut idx = self.pos;
        while let Some((tok, _)) = self.tokens.get(idx) {
            if matches!(tok, Token::Newline | Token::Comment(_)) {
                idx += 1;
                continue;
            }
            if let Token::Identifier(s) = tok {
                if Self::is_seed_field_keyword(s, allow_firma) {
                    return self.tokens.get(idx + 1).is_some_and(|(next, _)| {
                        matches!(next, Token::OpenBracket | Token::Colon)
                    });
                }
            }
            return false;
        }
        false
    }

    fn is_seed_change_field_keyword(ident: &str) -> bool {
        matches!(
            ident.to_lowercase().as_str(),
            "modulo"
                | "module"
                | "nombre"
                | "name"
                | "hash_old"
                | "hashold"
                | "old"
                | "anterior"
                | "hash_new"
                | "hashnew"
                | "new"
                | "nuevo"
                | "patch"
                | "recurso"
                | "resource"
                | "src"
        )
    }

    fn has_seed_change_field_ahead(&self, offset: usize) -> bool {
        let mut idx = offset;
        while let Some((tok, _)) = self.tokens.get(idx) {
            if matches!(tok, Token::Newline | Token::Comment(_)) {
                idx += 1;
                continue;
            }
            if let Token::Identifier(s) = tok {
                if Self::is_seed_change_field_keyword(s) {
                    return self
                        .tokens
                        .get(idx + 1)
                        .is_some_and(|(next, _)| matches!(next, Token::OpenBracket));
                }
            }
            return false;
        }
        false
    }

    fn is_seed_firma_field_keyword(ident: &str) -> bool {
        matches!(
            ident.to_lowercase().as_str(),
            "algoritmo"
                | "algorithm"
                | "alg"
                | "hash"
                | "digest"
                | "blake3"
                | "sello"
                | "firma"
                | "signature"
                | "sig"
                | "publickey"
                | "public_key"
                | "clavepublica"
                | "clave_publica"
                | "pk"
        )
    }

    fn has_seed_firma_field_ahead(&self, offset: usize) -> bool {
        let mut idx = offset;
        while let Some((tok, _)) = self.tokens.get(idx) {
            if matches!(tok, Token::Newline | Token::Comment(_)) {
                idx += 1;
                continue;
            }
            if let Token::Identifier(s) = tok {
                if Self::is_seed_firma_field_keyword(s) {
                    return self
                        .tokens
                        .get(idx + 1)
                        .is_some_and(|(next, _)| matches!(next, Token::OpenBracket));
                }
            }
            return false;
        }
        false
    }

    fn parse_seed_bracket_value(&mut self) -> Result<String, ParseError> {
        self.expect(&Token::OpenBracket)?;
        if let Token::String(s) = self.peek_token().clone() {
            self.advance();
            self.expect(&Token::CloseBracket)?;
            return Ok(s);
        }

        let mut parts = String::new();
        while !self.check(&Token::CloseBracket) && !self.check_eof() {
            match self.peek_token().clone() {
                Token::Identifier(s) | Token::String(s) => {
                    parts.push_str(&s);
                    self.advance();
                }
                Token::Integer(i) => {
                    let span_len = self.current_span().len as usize;
                    let s = if i >= 0 && span_len > 0 {
                        format!("{:0>width$}", i, width = span_len)
                    } else {
                        i.to_string()
                    };
                    parts.push_str(&s);
                    self.advance();
                }
                Token::Number(n) => {
                    parts.push_str(&n.to_string());
                    self.advance();
                }
                Token::Colon => {
                    parts.push(':');
                    self.advance();
                }
                Token::Minus => {
                    parts.push('-');
                    self.advance();
                }
                Token::Dot => {
                    parts.push('.');
                    self.advance();
                }
                Token::Slash => {
                    parts.push('/');
                    self.advance();
                }
                other => {
                    return Err(self.err_at_current(format!(
                        "token inválido '{}' en campo de SEED",
                        other.kind_name()
                    )));
                }
            }
        }
        self.expect(&Token::CloseBracket)?;
        Ok(parts.trim().to_string())
    }

    fn parse_seed_change(&mut self) -> Result<SeedChange, ParseError> {
        let has_colon = self.consume_optional(&Token::Colon);
        let has_outer_bracket = !has_colon && self.consume_optional(&Token::OpenBracket);
        self.skip_newlines();

        let mut change = SeedChange::default();
        loop {
            let key = self.expect_identifier()?;
            let val = self.parse_seed_bracket_value()?;
            match key.to_lowercase().as_str() {
                "modulo" | "module" | "nombre" | "name" => change.module = val,
                "hash_old" | "hashold" | "old" | "anterior" => change.hash_old = val,
                "hash_new" | "hashnew" | "new" | "nuevo" => change.hash_new = val,
                "patch" | "recurso" | "resource" | "src" => change.patch = val,
                _ => {}
            }

            if self.check(&Token::Bar) && self.has_seed_change_field_ahead(self.pos + 1) {
                self.advance();
                self.skip_newlines();
                continue;
            }
            if self.has_seed_change_field_ahead(self.pos) {
                self.skip_newlines();
                continue;
            }
            break;
        }

        if has_outer_bracket {
            self.expect(&Token::CloseBracket)?;
        }
        Ok(change)
    }

    fn parse_seed_firma(&mut self) -> Result<FirmaBlock, ParseError> {
        let has_colon = self.consume_optional(&Token::Colon);
        let has_outer_bracket = !has_colon && self.consume_optional(&Token::OpenBracket);
        self.skip_newlines();

        let mut firma = FirmaBlock::default();
        loop {
            let field_key = self.expect_identifier()?;
            let val_str = self.parse_seed_bracket_value()?;
            match field_key.to_lowercase().as_str() {
                "algoritmo" | "algorithm" | "alg" => firma.algoritmo = val_str,
                "hash" | "digest" | "blake3" => firma.hash = Some(val_str),
                "sello" | "firma" | "signature" | "sig" => firma.sello = Some(val_str),
                "publickey" | "public_key" | "clavepublica" | "clave_publica" | "pk" => {
                    firma.public_key = Some(val_str);
                }
                _ => {}
            }

            if self.check(&Token::Bar) && self.has_seed_firma_field_ahead(self.pos + 1) {
                self.advance();
                self.skip_newlines();
                continue;
            }
            if self.has_seed_firma_field_ahead(self.pos) {
                self.skip_newlines();
                continue;
            }
            break;
        }

        if has_outer_bracket {
            self.expect(&Token::CloseBracket)?;
        }
        Ok(firma)
    }

    fn parse_seed_fields(&mut self) -> Result<Seed, ParseError> {
        self.skip_newlines();
        let mut seed = Seed::default();

        while self.has_seed_field_ahead(seed.firma.is_none()) {
            let key = self.expect_identifier()?;
            match key.to_lowercase().as_str() {
                "id" | "nombre" | "name" => {
                    seed.id = Some(self.parse_seed_bracket_value()?);
                }
                "target" => {
                    seed.target = self.parse_seed_bracket_value()?;
                }
                "before_root" | "beforeroot" | "before" => {
                    seed.before_root = self.parse_seed_bracket_value()?;
                }
                "after_root" | "afterroot" | "after" => {
                    seed.after_root = self.parse_seed_bracket_value()?;
                }
                "changelog" | "descripcion" | "descripción" | "description" | "mensaje" => {
                    seed.changelog = self.parse_seed_bracket_value()?;
                }
                "resumen" | "summary" => {
                    let val = self.parse_seed_bracket_value()?;
                    let trimmed = val.trim();
                    if !trimmed.is_empty() {
                        seed.resumen = Some(trimmed.to_string());
                    }
                }
                "cambio" | "change" => {
                    seed.changes.push(self.parse_seed_change()?);
                }
                "firma" => {
                    seed.firma = Some(self.parse_seed_firma()?);
                }
                _ => break,
            }

            if self.check(&Token::Semicolon) {
                break;
            }
            if self.consume_optional(&Token::Bar) {
                self.skip_newlines();
                continue;
            }
            if self.has_seed_field_ahead(seed.firma.is_none()) {
                self.skip_newlines();
                continue;
            }
            break;
        }

        Ok(seed)
    }

    fn expect_seed_label(&mut self) -> Result<String, ParseError> {
        match self.peek_token().clone() {
            Token::String(s) | Token::Identifier(s) => {
                self.advance();
                Ok(s.trim().to_string())
            }
            Token::Integer(i) => {
                self.advance();
                Ok(i.to_string())
            }
            other => Err(self.err_at_current(format!(
                "se esperaba seed en HISTORIAL, se encontró {}",
                other.kind_name()
            ))),
        }
    }

    fn is_telemetria_field_keyword(ident: &str) -> bool {
        matches!(
            ident.to_lowercase().as_str(),
            "proposito"
                | "propósito"
                | "purpose"
                | "destinos"
                | "destino"
                | "datos_permitidos"
                | "datospermitidos"
                | "dato_permitido"
                | "datopermitido"
                | "dato"
                | "datos_prohibidos"
                | "datosprohibidos"
                | "prohibidos"
                | "frecuencia"
                | "frequency"
                | "retencion"
                | "retención"
                | "retention"
                | "consentimiento"
                | "consent"
        )
    }

    fn has_telemetria_field_ahead(&self) -> bool {
        let mut idx = self.pos;
        while let Some((tok, _)) = self.tokens.get(idx) {
            if matches!(tok, Token::Newline | Token::Comment(_)) {
                idx += 1;
                continue;
            }
            if let Token::Identifier(s) = tok {
                if Self::is_telemetria_field_keyword(s) {
                    return self.tokens.get(idx + 1).is_some_and(|(next, _)| {
                        matches!(next, Token::OpenBracket | Token::Colon)
                    });
                }
            }
            return false;
        }
        false
    }

    fn is_telemetria_destino_field(ident: &str) -> bool {
        matches!(
            ident.to_lowercase().as_str(),
            "url" | "endpoint" | "destino" | "protocolo" | "protocol" | "firma" | "hash" | "sello"
        )
    }

    fn has_telemetria_destino_field_ahead(&self, offset: usize) -> bool {
        let mut idx = offset;
        while let Some((tok, _)) = self.tokens.get(idx) {
            if matches!(tok, Token::Newline | Token::Comment(_)) {
                idx += 1;
                continue;
            }
            if let Token::Identifier(s) = tok {
                if Self::is_telemetria_destino_field(s) {
                    return self
                        .tokens
                        .get(idx + 1)
                        .is_some_and(|(next, _)| matches!(next, Token::OpenBracket));
                }
            }
            return false;
        }
        false
    }

    fn is_telemetria_dato_field(ident: &str) -> bool {
        matches!(
            ident.to_lowercase().as_str(),
            "nombre" | "name" | "dato" | "tipo" | "type" | "rango" | "range"
        )
    }

    fn has_telemetria_dato_field_ahead(&self, offset: usize) -> bool {
        let mut idx = offset;
        while let Some((tok, _)) = self.tokens.get(idx) {
            if matches!(tok, Token::Newline | Token::Comment(_)) {
                idx += 1;
                continue;
            }
            if let Token::Identifier(s) = tok {
                if Self::is_telemetria_dato_field(s) {
                    return self
                        .tokens
                        .get(idx + 1)
                        .is_some_and(|(next, _)| matches!(next, Token::OpenBracket));
                }
            }
            return false;
        }
        false
    }

    fn parse_telemetria_scalar_value(&mut self) -> Result<String, ParseError> {
        if self.check(&Token::OpenBracket) {
            return self.parse_seed_bracket_value();
        }
        if self.consume_optional(&Token::Colon) {
            self.skip_newlines();
            if self.check(&Token::OpenBracket) {
                return self.parse_seed_bracket_value();
            }
            match self.peek_token().clone() {
                Token::String(s) | Token::Identifier(s) => {
                    self.advance();
                    return Ok(s.trim().to_string());
                }
                Token::Hertz(hz) => {
                    self.advance();
                    return Ok(format!("{}Hz", hz));
                }
                Token::Integer(i) => {
                    self.advance();
                    if let Some(unit) = self.peek_identifier().map(|s| s.to_string()) {
                        self.advance();
                        return Ok(format!("{}{}", i, unit));
                    }
                    return Ok(i.to_string());
                }
                other => {
                    return Err(self.err_at_current(format!(
                        "valor inválido '{}' en campo de TELEMETRIA",
                        other.kind_name()
                    )));
                }
            }
        }
        Err(self.err_at_current("se esperaba '[' o ':' en campo de TELEMETRIA"))
    }

    fn parse_telemetria_string_list(&mut self) -> Result<Vec<String>, ParseError> {
        self.consume_optional(&Token::Colon);
        self.skip_newlines();
        let mut items = Vec::new();
        if self.consume_optional(&Token::OpenBracket) {
            while !self.check(&Token::CloseBracket) && !self.check_eof() {
                let s = self.expect_seed_label()?;
                if !s.is_empty() {
                    items.push(s);
                }
                if !self.consume_optional(&Token::Comma) {
                    break;
                }
            }
            self.expect(&Token::CloseBracket)?;
        } else {
            let s = self.expect_seed_label()?;
            if !s.is_empty() {
                items.push(s);
            }
        }
        Ok(items)
    }

    fn parse_telemetria_single_destino(&mut self) -> Result<TelemetriaDestino, ParseError> {
        let mut dest = TelemetriaDestino::default();
        loop {
            let key = self.expect_identifier()?;
            let val = self.parse_seed_bracket_value()?;
            match key.to_lowercase().as_str() {
                "url" | "endpoint" | "destino" => dest.url = val,
                "protocolo" | "protocol" => dest.protocolo = val,
                "firma" | "hash" | "sello" => dest.firma = Some(val),
                _ => {}
            }

            if self.check(&Token::Bar) && self.has_telemetria_destino_field_ahead(self.pos + 1) {
                self.advance();
                self.skip_newlines();
                continue;
            }
            if self.has_telemetria_destino_field_ahead(self.pos) {
                self.skip_newlines();
                continue;
            }
            break;
        }
        Ok(dest)
    }

    fn parse_telemetria_single_dato(&mut self) -> Result<DatoPermitido, ParseError> {
        let mut dato = DatoPermitido::default();
        loop {
            let key = self.expect_identifier()?;
            let val = self.parse_seed_bracket_value()?;
            match key.to_lowercase().as_str() {
                "nombre" | "name" | "dato" => dato.nombre = val,
                "tipo" | "type" => dato.tipo = val,
                "rango" | "range" => dato.rango = Some(val),
                _ => {}
            }

            if self.check(&Token::Bar) && self.has_telemetria_dato_field_ahead(self.pos + 1) {
                self.advance();
                self.skip_newlines();
                continue;
            }
            if self.has_telemetria_dato_field_ahead(self.pos) {
                self.skip_newlines();
                continue;
            }
            break;
        }
        Ok(dato)
    }

    fn has_subblock_keyword(&self, offset: usize, keyword: &str) -> bool {
        let mut idx = offset;
        while let Some((tok, _)) = self.tokens.get(idx) {
            if matches!(tok, Token::Newline | Token::Comment(_)) {
                idx += 1;
                continue;
            }
            if let Token::Identifier(s) = tok {
                if s.eq_ignore_ascii_case(keyword) {
                    return self.tokens.get(idx + 1).is_some_and(|(next, _)| {
                        matches!(next, Token::Colon | Token::OpenBracket)
                    });
                }
            }
            return false;
        }
        false
    }

    fn parse_telemetria(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_identifier()?;
        self.expect(&Token::Colon)?;
        self.skip_newlines();

        let mut block = TelemetriaBlock::default();

        while self.has_telemetria_field_ahead() {
            let key = self.expect_identifier()?;
            match key.to_lowercase().as_str() {
                "proposito" | "propósito" | "purpose" => {
                    block.proposito = self.parse_telemetria_scalar_value()?;
                }
                "frecuencia" | "frequency" => {
                    block.frecuencia = self.parse_telemetria_scalar_value()?;
                }
                "retencion" | "retención" | "retention" => {
                    block.retencion = self.parse_telemetria_scalar_value()?;
                }
                "consentimiento" | "consent" => {
                    block.consentimiento = self.parse_telemetria_scalar_value()?;
                }
                "datos_prohibidos" | "datosprohibidos" | "prohibidos" => {
                    let list = self.parse_telemetria_string_list()?;
                    block.datos_prohibidos.extend(list);
                }
                "destinos" | "destino" => {
                    let has_colon = self.consume_optional(&Token::Colon);
                    let has_outer_bracket =
                        !has_colon && self.consume_optional(&Token::OpenBracket);
                    self.skip_newlines();
                    loop {
                        if self.has_subblock_keyword(self.pos, "destino") {
                            self.expect_identifier()?;
                            if !self.consume_optional(&Token::Colon) {
                                self.consume_optional(&Token::OpenBracket);
                            }
                            self.skip_newlines();
                            let d = self.parse_telemetria_single_destino()?;
                            block.destinos.push(d);
                        } else if self.has_telemetria_destino_field_ahead(self.pos) {
                            let d = self.parse_telemetria_single_destino()?;
                            block.destinos.push(d);
                        } else {
                            break;
                        }

                        if self.check(&Token::Bar)
                            && (self.has_subblock_keyword(self.pos + 1, "destino")
                                || self.has_telemetria_destino_field_ahead(self.pos + 1))
                        {
                            self.advance();
                            self.skip_newlines();
                            continue;
                        }
                        if self.check(&Token::Comma) {
                            self.advance();
                            self.skip_newlines();
                            continue;
                        }
                        if self.has_subblock_keyword(self.pos, "destino") {
                            self.skip_newlines();
                            continue;
                        }
                        break;
                    }
                    if has_outer_bracket {
                        self.expect(&Token::CloseBracket)?;
                    }
                }
                "datos_permitidos" | "datospermitidos" | "dato_permitido" | "datopermitido"
                | "dato" => {
                    let has_colon = self.consume_optional(&Token::Colon);
                    let has_outer_bracket =
                        !has_colon && self.consume_optional(&Token::OpenBracket);
                    self.skip_newlines();
                    loop {
                        if self.has_subblock_keyword(self.pos, "dato")
                            || self.has_subblock_keyword(self.pos, "dato_permitido")
                        {
                            self.expect_identifier()?;
                            if !self.consume_optional(&Token::Colon) {
                                self.consume_optional(&Token::OpenBracket);
                            }
                            self.skip_newlines();
                            let dp = self.parse_telemetria_single_dato()?;
                            block.datos_permitidos.push(dp);
                        } else if self.has_telemetria_dato_field_ahead(self.pos) {
                            let dp = self.parse_telemetria_single_dato()?;
                            block.datos_permitidos.push(dp);
                        } else {
                            break;
                        }

                        if self.check(&Token::Bar)
                            && (self.has_subblock_keyword(self.pos + 1, "dato")
                                || self.has_subblock_keyword(self.pos + 1, "dato_permitido")
                                || self.has_telemetria_dato_field_ahead(self.pos + 1))
                        {
                            self.advance();
                            self.skip_newlines();
                            continue;
                        }
                        if self.check(&Token::Comma) {
                            self.advance();
                            self.skip_newlines();
                            continue;
                        }
                        if self.has_subblock_keyword(self.pos, "dato")
                            || self.has_subblock_keyword(self.pos, "dato_permitido")
                        {
                            self.skip_newlines();
                            continue;
                        }
                        break;
                    }
                    if has_outer_bracket {
                        self.expect(&Token::CloseBracket)?;
                    }
                }
                _ => break,
            }

            if self.check(&Token::Semicolon) {
                break;
            }
            if self.consume_optional(&Token::Bar) {
                self.skip_newlines();
                continue;
            }
            if self.has_telemetria_field_ahead() {
                self.skip_newlines();
                continue;
            }
            break;
        }

        self.consume_optional(&Token::Semicolon);
        block.whitelist = build_telemetria_whitelist(
            &block.destinos,
            &block.datos_permitidos,
            &block.datos_prohibidos,
        );
        Ok(Spanned::new(StatementKind::Telemetria(block), start))
    }

    fn parse_recursos(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("RECURSOS")?;
        self.expect(&Token::Colon)?;

        let mut recursos = RecursosBlock::default();
        loop {
            let key = self.expect_identifier()?;
            self.expect(&Token::OpenBracket)?;
            let param = self.parse_param()?;
            let raw_val = match param {
                Parametro::String(s) | Parametro::Identifier(s) => s,
                Parametro::Integer(i) => {
                    if let Some(unit) = self.peek_identifier().map(|s| s.to_string()) {
                        self.advance();
                        format!("{}{}", i, unit)
                    } else {
                        i.to_string()
                    }
                }
                Parametro::Number(n) => {
                    if let Some(unit) = self.peek_identifier().map(|s| s.to_string()) {
                        self.advance();
                        format!("{}{}", n, unit)
                    } else {
                        n.to_string()
                    }
                }
                _ => {
                    return Err(self.err_at_current(format!(
                        "valor inválido para campo '{}' en RECURSOS",
                        key
                    )))
                }
            };
            self.expect(&Token::CloseBracket)?;
            let val_str = raw_val.trim().to_string();

            match key.to_lowercase().as_str() {
                "memoria_max" | "memoriamax" | "memoria" | "memory_max" | "memory" => {
                    if parse_memory_budget_bytes(&val_str).is_none() {
                        return Err(self.err_at_current(format!(
                            "unidad de memoria inválida en RECURSOS ({}): '{}'",
                            key, val_str
                        )));
                    }
                    recursos.memoria_max = Some(val_str);
                }
                "gpu_max" | "gpumax" | "gpu" | "vram_max" | "vram" => {
                    if parse_memory_budget_bytes(&val_str).is_none() {
                        return Err(self.err_at_current(format!(
                            "unidad de GPU inválida en RECURSOS ({}): '{}'",
                            key, val_str
                        )));
                    }
                    recursos.gpu_max = Some(val_str);
                }
                "cpu_max" | "cpumax" | "cpu" => {
                    if parse_cpu_percent(&val_str).is_none() {
                        return Err(self.err_at_current(format!(
                            "porcentaje de CPU inválido en RECURSOS ({}): '{}'",
                            key, val_str
                        )));
                    }
                    recursos.cpu_max = Some(val_str);
                }
                _ => {}
            }

            if !self.consume_optional(&Token::Bar) {
                break;
            }
        }
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::Recursos(recursos), start))
    }

    fn parse_composicion(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("COMPOSICION")?;
        self.expect(&Token::Colon)?;
        self.skip_newlines();

        let mut capas = Vec::new();
        loop {
            self.skip_newlines();
            if !self
                .peek_identifier()
                .map(|s| s.eq_ignore_ascii_case("CAPA"))
                .unwrap_or(false)
            {
                break;
            }
            self.expect_keyword("CAPA")?;
            self.expect(&Token::Colon)?;

            let mut nombre = "Capa".to_string();
            let mut z = 0;
            let mut modo = "normal".to_string();
            let mut opacidad = 1.0;
            let mut recurso = "".to_string();

            loop {
                let field_key = self.expect_identifier()?;
                self.expect(&Token::OpenBracket)?;
                let param = self.parse_param()?;
                self.expect(&Token::CloseBracket)?;

                let val_str = match &param {
                    Parametro::String(s) | Parametro::Identifier(s) => s.clone(),
                    Parametro::Integer(i) => i.to_string(),
                    Parametro::Number(n) => n.to_string(),
                    _ => "".to_string(),
                };

                match field_key.to_lowercase().as_str() {
                    "nombre" | "name" => nombre = val_str,
                    "z" | "zindex" | "depth" => {
                        if let Parametro::Integer(i) = param {
                            z = i as i32;
                        } else if let Ok(i) = val_str.parse::<i32>() {
                            z = i;
                        }
                    }
                    "modo" | "blend" | "blendmode" => modo = val_str,
                    "opacidad" | "opacity" => {
                        if let Parametro::Number(n) = param {
                            opacidad = n;
                        } else if let Parametro::Integer(i) = param {
                            opacidad = i as f64;
                        } else if let Ok(n) = val_str.parse::<f64>() {
                            opacidad = n;
                        }
                    }
                    "recurso" | "resource" | "src" | "imagen" | "audio" | "modelo" => {
                        recurso = val_str
                    }
                    _ => {}
                }

                if !self.consume_optional(&Token::Bar) {
                    break;
                }
            }
            self.consume_optional(&Token::Semicolon);
            self.skip_newlines();

            capas.push(CapaItem {
                nombre,
                z,
                modo,
                opacidad,
                recurso,
            });
        }
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::Composicion(capas), start))
    }

    fn is_modulo_field_keyword(key: &str) -> bool {
        matches!(
            key.to_lowercase().as_str(),
            "nombre"
                | "name"
                | "tipo"
                | "type"
                | "lazy"
                | "sandbox"
                | "z"
                | "zindex"
                | "depth"
                | "modo"
                | "blend"
                | "blendmode"
                | "recurso"
                | "resource"
                | "src"
                | "imagen"
                | "audio"
                | "modelo"
                | "capacidades"
                | "capabilities"
                | "puede_llamar"
                | "puedellamar"
                | "can_call"
                | "no_puede_llamar"
                | "nopuedellamar"
                | "cannot_call"
                | "descripcion"
                | "descripción"
                | "description"
        )
    }

    fn has_modulo_field_ahead(&self) -> bool {
        let mut idx = self.pos;
        while let Some((tok, _)) = self.tokens.get(idx) {
            if matches!(tok, Token::Newline) {
                idx += 1;
                continue;
            }
            if let Token::Identifier(s) = tok {
                if Self::is_modulo_field_keyword(s) {
                    return self.tokens.get(idx + 1).is_some_and(|(next, _)| {
                        matches!(next, Token::OpenBracket | Token::Colon)
                    });
                }
            }
            return false;
        }
        false
    }

    fn parse_capability_token_str(&mut self) -> Result<String, ParseError> {
        if let Token::String(s) = self.peek_token().clone() {
            self.advance();
            let trimmed = s.trim().to_string();
            if trimmed.is_empty() {
                return Err(self.err_at_current("entrada vacía en lista de capacidades"));
            }
            return Ok(trimmed);
        }
        let mut buf = String::new();
        while !self.check(&Token::Comma)
            && !self.check(&Token::OpenBracket)
            && !self.check(&Token::CloseBracket)
            && !self.check(&Token::Bar)
            && !self.check(&Token::Semicolon)
            && !self.check(&Token::Newline)
            && !self.check_eof()
        {
            match self.peek_token().clone() {
                Token::Identifier(s) => {
                    buf.push_str(&s);
                    self.advance();
                }
                Token::Integer(i) => {
                    buf.push_str(&i.to_string());
                    self.advance();
                }
                Token::Colon => {
                    buf.push(':');
                    self.advance();
                }
                Token::Dot => {
                    buf.push('.');
                    self.advance();
                }
                Token::Minus => {
                    buf.push('-');
                    self.advance();
                }
                Token::Slash => {
                    buf.push('/');
                    self.advance();
                }
                other => {
                    return Err(self.err_at_current(format!(
                        "token inesperado {} en capacidad o llamada",
                        other.kind_name()
                    )));
                }
            }
        }
        let trimmed = buf.trim().to_string();
        if trimmed.is_empty() {
            return Err(self.err_at_current("se esperaba capacidad o llamada"));
        }
        Ok(trimmed)
    }

    fn parse_capability_list(&mut self) -> Result<Vec<String>, ParseError> {
        self.expect(&Token::OpenBracket)?;
        let mut items = Vec::new();
        while !self.check(&Token::CloseBracket) {
            items.push(self.parse_capability_token_str()?);
            if !self.consume_optional(&Token::Comma) {
                break;
            }
        }
        self.expect(&Token::CloseBracket)?;
        Ok(items)
    }

    fn parse_modulo_fields(&mut self) -> Result<ModuloItem, ParseError> {
        let mut nombre = "Modulo".to_string();
        let mut tipo = "app".to_string();
        let mut lazy = true;
        let mut sandbox = true;
        let mut z = 0i32;
        let mut recurso = String::new();
        let mut modo: Option<String> = None;
        let mut capacidades: Vec<String> = Vec::new();
        let mut puede_llamar: Vec<String> = Vec::new();
        let mut no_puede_llamar: Vec<String> = Vec::new();
        let mut descripcion: Option<String> = None;

        // Soportar forma multilínea/nominal: `MODULO: confirmacion_transaccion`
        let is_bare_name = matches!(self.peek_token(), Token::Identifier(_) | Token::String(_))
            && !self
                .tokens
                .get(self.pos + 1)
                .is_some_and(|(t, _)| matches!(t, Token::OpenBracket | Token::Colon));

        if is_bare_name {
            match self.peek_token().clone() {
                Token::Identifier(s) | Token::String(s) => {
                    nombre = s.trim().to_string();
                    self.advance();
                }
                _ => {}
            }
            let _ = self.consume_optional(&Token::Bar);
            if self.has_modulo_field_ahead() {
                self.skip_newlines();
            } else {
                let hash = Some(compute_module_hash(&recurso));
                return Ok(ModuloItem {
                    nombre,
                    tipo,
                    lazy,
                    sandbox,
                    z,
                    recurso,
                    modo,
                    activo: !lazy,
                    hash,
                    capacidades,
                    puede_llamar,
                    no_puede_llamar,
                    restringido: false,
                    descripcion,
                });
            }
        }

        loop {
            let field_key = self.expect_identifier()?;
            let key_lower = field_key.to_lowercase();

            if matches!(
                key_lower.as_str(),
                "capacidades"
                    | "capabilities"
                    | "puede_llamar"
                    | "puedellamar"
                    | "can_call"
                    | "no_puede_llamar"
                    | "nopuedellamar"
                    | "cannot_call"
            ) {
                self.consume_optional(&Token::Colon);
                let list = self.parse_capability_list()?;
                match key_lower.as_str() {
                    "capacidades" | "capabilities" => capacidades = list,
                    "puede_llamar" | "puedellamar" | "can_call" => puede_llamar = list,
                    "no_puede_llamar" | "nopuedellamar" | "cannot_call" => {
                        no_puede_llamar = list;
                    }
                    _ => {}
                }
            } else {
                self.expect(&Token::OpenBracket)?;
                let param = self.parse_param()?;
                self.expect(&Token::CloseBracket)?;

                let val_str = match &param {
                    Parametro::String(s) | Parametro::Identifier(s) => s.clone(),
                    Parametro::Integer(i) => i.to_string(),
                    Parametro::Number(n) => n.to_string(),
                    _ => String::new(),
                };
                let lower = val_str.trim().to_lowercase();

                match key_lower.as_str() {
                    "nombre" | "name" => nombre = val_str,
                    "tipo" | "type" => tipo = val_str,
                    "lazy" => {
                        if matches!(lower.as_str(), "false" | "0" | "no") {
                            lazy = false;
                        } else if matches!(lower.as_str(), "true" | "1" | "si") {
                            lazy = true;
                        }
                    }
                    "sandbox" => {
                        if matches!(lower.as_str(), "false" | "0" | "no") {
                            sandbox = false;
                        } else if matches!(lower.as_str(), "true" | "1" | "si") {
                            sandbox = true;
                        }
                    }
                    "z" | "zindex" | "depth" => {
                        if let Parametro::Integer(i) = param {
                            z = i as i32;
                        } else if let Ok(i) = val_str.parse::<i32>() {
                            z = i;
                        }
                    }
                    "modo" | "blend" | "blendmode" => modo = Some(val_str),
                    "recurso" | "resource" | "src" | "imagen" | "audio" | "modelo" => {
                        recurso = val_str;
                    }
                    "descripcion" | "descripción" | "description" => {
                        let trimmed = val_str.trim();
                        if !trimmed.is_empty() {
                            descripcion = Some(trimmed.to_string());
                        }
                    }
                    _ => {}
                }
            }

            if self.consume_optional(&Token::Bar) {
                self.skip_newlines();
                continue;
            }
            if self.has_modulo_field_ahead() {
                self.skip_newlines();
                continue;
            }
            break;
        }

        let restringido =
            !capacidades.is_empty() || !puede_llamar.is_empty() || !no_puede_llamar.is_empty();
        let hash = Some(compute_module_hash(&recurso));
        Ok(ModuloItem {
            nombre,
            tipo,
            lazy,
            sandbox,
            z,
            recurso,
            modo,
            activo: !lazy,
            hash,
            capacidades,
            puede_llamar,
            no_puede_llamar,
            restringido,
            descripcion,
        })
    }

    fn parse_modulos(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("MODULOS")?;
        self.expect(&Token::Colon)?;
        self.skip_newlines();

        let mut modulos = Vec::new();
        loop {
            self.skip_newlines();
            if !self
                .peek_identifier()
                .map(|s| s.eq_ignore_ascii_case("MODULO"))
                .unwrap_or(false)
            {
                break;
            }
            self.expect_keyword("MODULO")?;
            self.expect(&Token::Colon)?;
            modulos.push(self.parse_modulo_fields()?);
            self.consume_optional(&Token::Semicolon);
            self.skip_newlines();
        }
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::Modulos(modulos), start))
    }

    fn parse_standalone_modulo(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("MODULO")?;
        self.expect(&Token::Colon)?;
        let modulo = self.parse_modulo_fields()?;
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::Modulos(vec![modulo]), start))
    }

    fn parse_module_call(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("LLAMAR")?;
        self.expect(&Token::Colon)?;

        let mut module = String::new();
        let mut action = String::new();
        let mut required_capability: Option<String> = None;

        let is_bracketed = self
            .tokens
            .get(self.pos + 1)
            .is_some_and(|(t, _)| matches!(t, Token::OpenBracket));

        if is_bracketed {
            loop {
                let key = self.expect_identifier()?.to_lowercase();
                self.expect(&Token::OpenBracket)?;
                let val = self.parse_capability_token_str()?;
                self.expect(&Token::CloseBracket)?;
                match key.as_str() {
                    "modulo" | "module" | "origen" => module = val,
                    "accion" | "acción" | "action" | "destino" => action = val,
                    "capacidad" | "capability" => required_capability = Some(val),
                    _ => {}
                }
                if !self.consume_optional(&Token::Bar) {
                    break;
                }
            }
        } else {
            module = match self.peek_token().clone() {
                Token::String(s) | Token::Identifier(s) => {
                    self.advance();
                    s.trim().to_string()
                }
                other => {
                    return Err(self.err_at_current(format!(
                        "se esperaba módulo en LLAMAR, se encontró {}",
                        other.kind_name()
                    )));
                }
            };
            self.expect(&Token::Arrow)?;
            action = self.parse_capability_token_str()?;
            if self.consume_optional(&Token::Bar) {
                let cap_or_key = self.parse_capability_token_str()?;
                if self.consume_optional(&Token::OpenBracket) {
                    let cap = self.parse_capability_token_str()?;
                    self.expect(&Token::CloseBracket)?;
                    required_capability = Some(cap);
                } else {
                    required_capability = Some(cap_or_key);
                }
            }
        }

        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(
            StatementKind::ModuleCall(ModuleCallExpr {
                module,
                action,
                required_capability,
            }),
            start,
        ))
    }

    fn parse_invariant(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("INVARIANT")?;
        self.expect(&Token::Colon)?;
        let subject = self.expect_identifier()?;
        let op = self.expect_relational_op()?;
        let value = self.expect_number()?;
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(
            StatementKind::Invariant(InvariantExpr { subject, op, value }),
            start,
        ))
    }

    fn parse_frequencies(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("FRECUENCIAS")?;
        self.expect(&Token::Colon)?;
        let mut freqs = vec![self.expect_number()?];
        while self.consume_optional(&Token::Bar) {
            freqs.push(self.expect_number()?);
        }
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::Frequencies(freqs), start))
    }

    // ---- Capa 1 ----

    fn parse_topology(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("TOPOLOGICOS")?;
        self.expect(&Token::Colon)?;
        let mut items = vec![self.parse_topology_item()?];
        while self.consume_optional(&Token::Bar) {
            items.push(self.parse_topology_item()?);
        }
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::Topology(items), start))
    }

    fn parse_topology_item(&mut self) -> Result<TopologyItem, ParseError> {
        let key = self.expect_identifier()?;
        self.expect(&Token::OpenBracket)?;
        let value = self.parse_param()?;
        self.expect(&Token::CloseBracket)?;
        Ok(TopologyItem { key, value })
    }

    fn extract_param_strings(params: &[Parametro], out: &mut Vec<String>) {
        for p in params {
            match p {
                Parametro::String(s) | Parametro::Identifier(s) => {
                    if !s.trim().is_empty() {
                        out.push(s.clone());
                    }
                }
                Parametro::Array(items) => Self::extract_param_strings(items, out),
                Parametro::Integer(i) => out.push(i.to_string()),
                Parametro::Number(n) => out.push(n.to_string()),
                _ => {}
            }
        }
    }

    fn parse_referencia(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("REFERENCIA")?;
        self.expect(&Token::Colon)?;

        let mut archivo = String::new();
        let mut importar = Vec::new();
        let mut snapshot: Option<String> = None;

        loop {
            let field_key = self.expect_identifier()?;
            self.expect(&Token::OpenBracket)?;
            let mut items = Vec::new();
            if !self.check(&Token::CloseBracket) {
                loop {
                    items.push(self.parse_param()?);
                    if !self.consume_optional(&Token::Comma) {
                        break;
                    }
                }
            }
            self.expect(&Token::CloseBracket)?;

            let mut vals = Vec::new();
            Self::extract_param_strings(&items, &mut vals);
            match field_key.to_lowercase().as_str() {
                "archivo" | "file" | "master" | "src" | "fuente" => {
                    if let Some(first) = vals.into_iter().next() {
                        archivo = first;
                    }
                }
                "importar" | "import" | "tokens" | "incluir" => {
                    importar.extend(vals);
                }
                "snapshot" | "respaldo" => {
                    snapshot = Some(
                        vals.into_iter()
                            .next()
                            .unwrap_or_else(|| "true".to_string()),
                    );
                }
                _ => {}
            }

            if !self.consume_optional(&Token::Bar) {
                break;
            }
        }

        if archivo.is_empty() {
            return Err(self.err_at_current("REFERENCIA requiere el campo Archivo[\"...\"]"));
        }

        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(
            StatementKind::Referencia(ReferenciaBlock {
                archivo,
                importar,
                snapshot,
            }),
            start,
        ))
    }

    fn parse_snapshot(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("SNAPSHOT")?;
        let mut snapshot = SnapshotBlock::default();

        if self.consume_optional(&Token::Colon) {
            let is_structured = matches!(self.peek_token(), Token::Identifier(_))
                && self
                    .tokens
                    .get(self.pos + 1)
                    .is_some_and(|st| matches!(st.0, Token::OpenBracket));

            if is_structured {
                loop {
                    let field_key = self.expect_identifier()?;
                    self.expect(&Token::OpenBracket)?;
                    let mut items = Vec::new();
                    if !self.check(&Token::CloseBracket) {
                        loop {
                            items.push(self.parse_param()?);
                            if !self.consume_optional(&Token::Comma) {
                                break;
                            }
                        }
                    }
                    self.expect(&Token::CloseBracket)?;

                    match field_key.to_lowercase().as_str() {
                        "etiqueta" | "label" | "nombre" => {
                            if let Some(Parametro::String(s) | Parametro::Identifier(s)) =
                                items.first()
                            {
                                snapshot.label = Some(s.clone());
                            }
                        }
                        "estado" | "state" | "vector" => {
                            let nums: Vec<f64> = items
                                .iter()
                                .filter_map(|p| match p {
                                    Parametro::Number(n) => Some(*n),
                                    Parametro::Integer(i) => Some(*i as f64),
                                    _ => None,
                                })
                                .collect();
                            if let Ok(arr) = nums.try_into() {
                                snapshot.state = Some(arr);
                            }
                        }
                        "topologicos" | "topology" => {
                            for item in items {
                                if let Parametro::KeyValue(kv) = item {
                                    snapshot.topology.push(TopologyItem {
                                        key: kv.key,
                                        value: kv.value,
                                    });
                                }
                            }
                        }
                        _ => {}
                    }

                    if !self.consume_optional(&Token::Bar) {
                        break;
                    }
                }
            } else if !self.check(&Token::Semicolon)
                && !self.check(&Token::Newline)
                && !self.check_eof()
            {
                if let Ok(Parametro::String(s) | Parametro::Identifier(s)) = self.parse_param() {
                    snapshot.label = Some(s);
                }
            }
        }

        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::Snapshot(snapshot), start))
    }

    // ---- Capa 2 ----

    fn parse_causal_node(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("CAUSAL")?;
        self.expect(&Token::Colon)?;
        let id = self.expect_identifier()?;
        self.expect(&Token::OpenBracket)?;

        let mut depends_on = Vec::new();
        let mut operator: Option<String> = None;
        let mut params = Vec::new();

        if !self.check(&Token::CloseBracket) {
            loop {
                let key = self.expect_identifier()?;
                self.expect(&Token::Colon)?;

                // Detectar lista de dependencias: Depende:NODO_00 | NODO_01
                let value = if key.eq_ignore_ascii_case("Depende")
                    || key.eq_ignore_ascii_case("Depende_De")
                {
                    let mut deps = vec![self.expect_identifier()?];
                    while self.consume_optional(&Token::Bar) {
                        deps.push(self.expect_identifier()?);
                    }
                    depends_on = deps;
                    Parametro::Identifier(String::new()) // placeholder, no se usa
                } else {
                    self.parse_param()?
                };

                if key.eq_ignore_ascii_case("Operador") {
                    if let Parametro::Identifier(ref op) = value {
                        operator = Some(op.clone());
                    } else if let Parametro::String(ref op) = value {
                        operator = Some(op.clone());
                    }
                } else if !key.eq_ignore_ascii_case("Depende")
                    && !key.eq_ignore_ascii_case("Depende_De")
                {
                    params.push(NamedParam { key, value });
                }

                if !self.consume_optional(&Token::Comma) {
                    break;
                }
            }
        }
        self.expect(&Token::CloseBracket)?;
        self.consume_optional(&Token::Semicolon);

        Ok(Spanned::new(
            StatementKind::CausalNode(CausalNode {
                id,
                depends_on,
                operator,
                params,
            }),
            start,
        ))
    }

    fn parse_causal_order(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("ORDEN")?;
        self.expect(&Token::Colon)?;
        let mut ids = vec![self.expect_identifier()?];
        while self.consume_optional(&Token::Bar) {
            ids.push(self.expect_identifier()?);
        }
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::CausalOrder(ids), start))
    }

    // ---- Capa 3 ----

    fn parse_resonance(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("RESONANCIA")?;
        self.expect(&Token::Colon)?;
        // Aceptar tanto "RESONANCIA: Vector[...]" como "RESONANCIA: [...]"
        if self.check_keyword("Vector") {
            self.advance();
        }
        self.expect(&Token::OpenBracket)?;
        let mut vals = Vec::with_capacity(8);
        for _ in 0..8 {
            vals.push(self.expect_number()?);
            self.consume_optional(&Token::Comma);
        }
        self.expect(&Token::CloseBracket)?;
        self.consume_optional(&Token::Semicolon);
        let vec8: [f64; 8] = vals
            .try_into()
            .map_err(|_| self.err_at_current("Resonance requiere 8 valores"))?;
        Ok(Spanned::new(StatementKind::Resonance(vec8), start))
    }

    fn parse_trajectory(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("TRAYECTORIA")?;
        self.expect(&Token::Colon)?;
        let mut points = vec![self.parse_trajectory_point()?];
        while self.consume_optional(&Token::Bar) {
            points.push(self.parse_trajectory_point()?);
        }
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::Trajectory(points), start))
    }

    fn parse_trajectory_point(&mut self) -> Result<TrajectoryPoint, ParseError> {
        // Sintaxis MVP: <t> [ v0, v1, ..., v7 ]  (sin prefijo "t" para evitar Token::Dot)
        let t = self.expect_number()?;
        self.expect(&Token::OpenBracket)?;
        let mut vals = Vec::with_capacity(8);
        for _ in 0..8 {
            vals.push(self.expect_number()?);
            self.consume_optional(&Token::Comma);
        }
        self.expect(&Token::CloseBracket)?;
        let vector: [f64; 8] = vals
            .try_into()
            .map_err(|_| self.err_at_current("trajectory point requiere 8 valores"))?;
        Ok(TrajectoryPoint { t, vector })
    }

    fn parse_harmonics(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("ARMONICOS")?;
        self.expect(&Token::Colon)?;
        let mut entries = vec![self.parse_harmonic_entry()?];
        while self.consume_optional(&Token::Bar) {
            entries.push(self.parse_harmonic_entry()?);
        }
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::Harmonics(entries), start))
    }

    fn parse_harmonic_entry(&mut self) -> Result<HarmonicEntry, ParseError> {
        let freq_hz = self.expect_number()?;
        self.expect(&Token::OpenBracket)?;
        let label = self.expect_identifier()?;
        self.expect(&Token::CloseBracket)?;
        Ok(HarmonicEntry { freq_hz, label })
    }

    // ---- Capa 4 ----

    fn parse_residue(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("RESIDUO")?;
        self.expect(&Token::Colon)?;
        let mut params = vec![self.parse_named_param_bracket()?];
        while self.consume_optional(&Token::Bar) {
            params.push(self.parse_named_param_bracket()?);
        }
        self.consume_optional(&Token::Semicolon);
        Ok(Spanned::new(StatementKind::Residue(params), start))
    }

    fn parse_named_param_bracket(&mut self) -> Result<NamedParam, ParseError> {
        let key = self.expect_identifier()?;
        self.expect(&Token::OpenBracket)?;
        let raw_value = self.parse_param()?;
        self.expect(&Token::CloseBracket)?;

        let value = match raw_value {
            Parametro::String(ref s) => {
                let kl = key.to_lowercase();
                let is_media_key = matches!(
                    kl.as_str(),
                    "imagen"
                        | "image"
                        | "foto"
                        | "audio"
                        | "sonido"
                        | "musica"
                        | "modelo"
                        | "mesh"
                        | "base64"
                        | "binario"
                        | "media"
                        | "data"
                        | "archivo"
                        | "payload"
                );
                if is_media_key || s.trim_start().starts_with("data:") {
                    let hint = if matches!(kl.as_str(), "imagen" | "image" | "foto") {
                        Some("image")
                    } else {
                        None
                    };
                    if let Some(rd) = parse_residuo_data(s, hint) {
                        Parametro::ResiduoData(rd)
                    } else {
                        raw_value
                    }
                } else {
                    raw_value
                }
            }
            other => other,
        };

        Ok(NamedParam { key, value })
    }

    // ---- Pesos ----

    fn parse_weights(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("PESOS")?;
        self.expect(&Token::Colon)?;

        let mut topologicos = 0.0;
        let mut causales = 0.0;
        let mut resonancia = 0.0;
        let mut interferencia = 0.0;

        loop {
            let key = self.expect_identifier()?;
            self.expect(&Token::OpenBracket)?;
            let val = self.expect_number()?;
            self.expect(&Token::CloseBracket)?;
            match key.to_lowercase().as_str() {
                "topologicos" => topologicos = val,
                "causales" => causales = val,
                "resonancia" => resonancia = val,
                "interferencia" => interferencia = val,
                _ => {
                    return Err(
                        self.err_at_current(format!("clave de pesos desconocida: '{}'", key))
                    )
                }
            }
            if !self.consume_optional(&Token::Bar) {
                break;
            }
        }
        self.consume_optional(&Token::Semicolon);

        let wb = WeightsBlock {
            topologicos,
            causales,
            resonancia,
            interferencia,
        };
        Ok(Spanned::new(StatementKind::Weights(wb), start))
    }

    // ---- K-Script (commands, pipelines, layouts) ----

    fn parse_kscript(&mut self, start: Span) -> Result<Statement, ParseError> {
        if self.check(&Token::GlyphVertical) || self.check(&Token::GlyphHorizontal) {
            return self.parse_layout(start);
        }
        if self.check(&Token::GlyphMap) {
            return self.parse_layout_map(start);
        }
        self.parse_command_or_pipeline(start)
    }

    fn parse_command_or_pipeline(&mut self, start: Span) -> Result<Statement, ParseError> {
        let first = self.parse_command()?;
        if !self.check(&Token::Pipe) {
            return Ok(first);
        }
        let mut stmts = vec![first];
        while self.check(&Token::Pipe) {
            self.advance();
            self.skip_newlines();
            stmts.push(self.parse_command()?);
        }
        Ok(Spanned::new(StatementKind::Pipeline(stmts), start))
    }

    fn parse_command(&mut self) -> Result<Statement, ParseError> {
        let start = self.current_span();
        let verb_name = self.expect_identifier()?;
        let verb_id = KScriptDictionary::resolve_canonical_id(&verb_name);

        self.expect(&Token::Colon)?;
        let subject_name = self.expect_identifier()?;
        let subject_id = KScriptDictionary::SUBJECTS
            .iter()
            .position(|s| s.name.eq_ignore_ascii_case(&subject_name));

        let params = if self.check(&Token::OpenBracket) {
            self.parse_params()?
        } else {
            Vec::new()
        };

        let mut modifiers = Vec::new();
        let mut time = None;
        let mut condition = None;
        loop {
            if self.check(&Token::Modifier(String::new())) {
                modifiers.push(self.parse_modifier()?);
            } else if self.check(&Token::Reference(String::new())) && time.is_none() {
                time = Some(self.parse_time()?);
            } else if self.check(&Token::Conditional(String::new())) && condition.is_none() {
                condition = Some(self.parse_condition()?);
            } else {
                break;
            }
        }
        self.consume_optional(&Token::Semicolon);

        Ok(Spanned::new(
            StatementKind::Command(Command {
                verb: VerbRef::new(verb_name, verb_id),
                subject: SubjectRef::new(subject_name, subject_id),
                params,
                modifiers,
                time,
                condition,
            }),
            start,
        ))
    }

    fn parse_params(&mut self) -> Result<Vec<Parametro>, ParseError> {
        self.expect(&Token::OpenBracket)?;
        let mut params = Vec::new();
        if !self.check(&Token::CloseBracket) {
            loop {
                params.push(self.parse_param()?);
                if !self.consume_optional(&Token::Comma) {
                    break;
                }
            }
        }
        self.expect(&Token::CloseBracket)?;
        Ok(params)
    }

    fn parse_param(&mut self) -> Result<Parametro, ParseError> {
        match self.peek_token().clone() {
            Token::Integer(i) => {
                self.advance();
                Ok(Parametro::Integer(i))
            }
            Token::Number(n) => {
                self.advance();
                Ok(Parametro::Number(n))
            }
            Token::String(s) => {
                self.advance();
                Ok(Parametro::String(s))
            }
            Token::Hertz(hz) => {
                self.advance();
                Ok(Parametro::Hertz(hz))
            }
            Token::Reference(r) => {
                self.advance();
                Ok(Parametro::Reference(r))
            }
            Token::Identifier(name) => {
                self.advance();
                if self.check(&Token::Colon) {
                    self.advance();
                    let value = self.parse_param()?;
                    Ok(Parametro::KeyValue(Box::new(NamedParam {
                        key: name,
                        value,
                    })))
                } else {
                    Ok(Parametro::Identifier(name))
                }
            }
            Token::OpenBracket => {
                self.advance();
                let mut items = Vec::new();
                if !self.check(&Token::CloseBracket) {
                    loop {
                        items.push(self.parse_param()?);
                        if !self.consume_optional(&Token::Comma) {
                            break;
                        }
                    }
                }
                self.expect(&Token::CloseBracket)?;
                Ok(Parametro::Array(items))
            }
            other => Err(self.err_at_current(format!(
                "se esperaba parámetro, se encontró {}",
                other.kind_name()
            ))),
        }
    }

    fn parse_modifier(&mut self) -> Result<Modificador, ParseError> {
        if let Token::Modifier(name) = self.peek_token().clone() {
            self.advance();
            Ok(match name.as_str() {
                "pulso" => Modificador::Pulse,
                "aire" => {
                    self.expect(&Token::Colon)?;
                    let v = self.expect_integer()? as u8;
                    Modificador::Air(v)
                }
                "curva" => {
                    self.expect(&Token::Colon)?;
                    Modificador::Curve(self.expect_identifier()?)
                }
                "hover" => {
                    self.expect(&Token::Colon)?;
                    Modificador::Hover(self.expect_identifier()?)
                }
                "esencia" => Modificador::Esence(String::new()),
                other => Modificador::Custom {
                    key: other.to_string(),
                    value: None,
                },
            })
        } else {
            Err(self.err_at_current("se esperaba modificador"))
        }
    }

    fn parse_time(&mut self) -> Result<Tiempo, ParseError> {
        if let Token::Reference(name) = self.peek_token().clone() {
            self.advance();
            Ok(match name.as_str() {
                "now" => Tiempo::Now,
                "after" => {
                    self.expect(&Token::Colon)?;
                    Tiempo::Delayed(self.expect_number()?)
                }
                "at" => {
                    self.expect(&Token::Colon)?;
                    Tiempo::Scheduled {
                        when: self.expect_string()?,
                    }
                }
                other => Tiempo::Custom(other.to_string()),
            })
        } else {
            Err(self.err_at_current("se esperaba tiempo (@)"))
        }
    }

    fn parse_condition(&mut self) -> Result<Condicion, ParseError> {
        if let Token::Conditional(name) = self.peek_token().clone() {
            self.advance();
            Ok(match name.as_str() {
                "bateria_baja" => Condicion::BatteryLow,
                other => Condicion::Custom(other.to_string()),
            })
        } else {
            Err(self.err_at_current("se esperaba condición (?)"))
        }
    }

    fn parse_layout(&mut self, start: Span) -> Result<Statement, ParseError> {
        // •| o •- o •|N
        let glyph = self.peek_token().clone();
        self.advance();
        let mut n_cols: Option<u8> = None;
        if self.consume_optional(&Token::Colon) {
            if self.check(&Token::Integer(0)) {
                n_cols = Some(self.expect_integer()? as u8);
                self.consume_optional(&Token::Colon);
            }
        } else if self.check(&Token::Integer(0)) {
            n_cols = Some(self.expect_integer()? as u8);
            self.consume_optional(&Token::Colon);
        }
        // Celdas separadas por Bar
        let mut cells = vec![self.parse_layout_cell()?];
        while self.consume_optional(&Token::Bar) {
            cells.push(self.parse_layout_cell()?);
        }
        let expr = match (glyph, n_cols) {
            (Token::GlyphVertical, Some(n)) => LayoutExpr::WithColumns { n, cells },
            (Token::GlyphVertical, None) => LayoutExpr::Vertical(cells),
            (Token::GlyphHorizontal, _) => LayoutExpr::Horizontal(cells),
            _ => return Err(self.err_at_current("glifo de layout inválido")),
        };
        Ok(Spanned::new(StatementKind::Layout(expr), start))
    }

    fn parse_layout_cell(&mut self) -> Result<LayoutCell, ParseError> {
        let content = self.parse_command()?;
        Ok(LayoutCell {
            content: Box::new(content),
            weight: None,
        })
    }

    fn parse_layout_map(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect(&Token::GlyphMap)?;
        self.expect(&Token::OpenBracket)?;
        let mut sections = vec![self.parse_layout_section()?];
        while self.consume_optional(&Token::Slash) {
            sections.push(self.parse_layout_section()?);
        }
        self.expect(&Token::CloseBracket)?;
        Ok(Spanned::new(
            StatementKind::LayoutMap(LayoutMap { sections }),
            start,
        ))
    }

    fn parse_layout_section(&mut self) -> Result<LayoutSection, ParseError> {
        if self.check(&Token::OpenBracket) {
            self.advance();
            let mut children = vec![self.parse_layout_section()?];
            while self.consume_optional(&Token::Slash) {
                children.push(self.parse_layout_section()?);
            }
            self.expect(&Token::CloseBracket)?;
            Ok(LayoutSection {
                name: "(grupo)".into(),
                children,
                is_leaf: false,
            })
        } else {
            let name = self.expect_identifier()?;
            Ok(LayoutSection {
                name,
                children: Vec::new(),
                is_leaf: true,
            })
        }
    }

    // ---- UI / K-CSS (Fase A: Rosa de los Vientos + Aire + Ui:) ----

    fn token_to_wind_rose_slot(tok: &Token) -> Option<WindRoseSlot> {
        match tok {
            Token::WindRoseNorth => Some(WindRoseSlot::North),
            Token::WindRoseNorthSub => Some(WindRoseSlot::NorthSub),
            Token::WindRoseWest => Some(WindRoseSlot::West),
            Token::WindRoseWestTotal => Some(WindRoseSlot::WestTotal),
            Token::WindRoseCenter => Some(WindRoseSlot::Center),
            Token::WindRoseEast => Some(WindRoseSlot::East),
            Token::WindRoseSouth => Some(WindRoseSlot::South),
            _ => None,
        }
    }

    fn peek_wind_rose_slot(&self) -> Option<WindRoseSlot> {
        Self::token_to_wind_rose_slot(self.peek_token())
    }

    fn peek_wind_rose_slot_at(&self, offset: usize) -> Option<WindRoseSlot> {
        self.tokens
            .get(self.pos + offset)
            .and_then(|(t, _)| Self::token_to_wind_rose_slot(t))
    }

    fn parse_ui_section(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("UI")?;
        self.expect(&Token::Colon)?;
        let name = self.expect_identifier()?;
        let mut section = KokoUiSection {
            name,
            ..KokoUiSection::default()
        };

        if self.check(&Token::OpenBracket) {
            section.window_controls = Some(self.parse_ui_header_bracket_tag()?);
        }
        self.consume_optional(&Token::Semicolon);

        loop {
            self.skip_newlines();
            if self.check_eof() {
                break;
            }
            if self.check(&Token::GlyphMap) {
                if self.peek_wind_rose_slot_at(1).is_some() {
                    self.parse_ui_map_wind_rose_line(&mut section)?;
                } else {
                    self.parse_ui_map_bracket_line(&mut section)?;
                }
            } else if self.peek_wind_rose_slot().is_some() {
                self.parse_ui_wind_rose_line(&mut section)?;
            } else if self.check(&Token::GlyphVertical) || self.check(&Token::GlyphHorizontal) {
                let gl = self.parse_ui_glyph_layout_line()?;
                Self::apply_modifiers_to_section(&mut section, &gl.modifiers, false);
                section.glyph_layouts.push(gl);
            } else if self.check(&Token::Modifier(String::new())) {
                let mods = self.parse_ui_modifiers()?;
                Self::apply_modifiers_to_section(&mut section, &mods, true);
                self.consume_optional(&Token::Semicolon);
            } else {
                break;
            }
        }

        Ok(Spanned::new(
            StatementKind::UiSection(Box::new(section)),
            start,
        ))
    }

    fn parse_standalone_wind_rose_section(&mut self, start: Span) -> Result<Statement, ParseError> {
        let mut section = KokoUiSection {
            name: "default".to_string(),
            ..KokoUiSection::default()
        };
        if self.check(&Token::GlyphMap) {
            self.parse_ui_map_wind_rose_line(&mut section)?;
        } else {
            self.parse_ui_wind_rose_line(&mut section)?;
        }
        Ok(Spanned::new(
            StatementKind::UiSection(Box::new(section)),
            start,
        ))
    }

    fn parse_ui_header_bracket_tag(&mut self) -> Result<String, ParseError> {
        self.expect(&Token::OpenBracket)?;
        let mut parts = Vec::new();
        while !self.check(&Token::CloseBracket) {
            if self.check(&Token::Newline) || self.check_eof() {
                return Err(self.err_at_current("corchete de cabecera UI sin cierre ']'"));
            }
            let part = match self.peek_token().clone() {
                Token::AirDash(n) => "-".repeat(n as usize),
                Token::Minus => "-".to_string(),
                Token::WindowSquare => "▢".to_string(),
                Token::Identifier(s) | Token::String(s) => s,
                Token::Integer(i) => i.to_string(),
                Token::Number(n) => n.to_string(),
                other => other.kind_name().trim_matches('\'').to_string(),
            };
            parts.push(part);
            self.advance();
        }
        self.expect(&Token::CloseBracket)?;
        Ok(parts.join(" "))
    }

    fn parse_ui_map_wind_rose_line(
        &mut self,
        section: &mut KokoUiSection,
    ) -> Result<(), ParseError> {
        self.expect(&Token::GlyphMap)?;
        while let Some(slot) = self.peek_wind_rose_slot() {
            self.advance();
            section.wind_rose.ensure_slot_declared(slot);
        }
        let mods = self.parse_ui_modifiers()?;
        Self::apply_modifiers_to_section(section, &mods, true);
        self.consume_optional(&Token::Semicolon);
        Ok(())
    }

    fn parse_ui_map_bracket_line(&mut self, section: &mut KokoUiSection) -> Result<(), ParseError> {
        self.expect(&Token::GlyphMap)?;
        self.expect(&Token::OpenBracket)?;
        let mut secs = vec![self.parse_ui_map_section_node(section)?];
        while self.consume_optional(&Token::Slash) {
            secs.push(self.parse_ui_map_section_node(section)?);
        }
        self.expect(&Token::CloseBracket)?;
        let mods = self.parse_ui_modifiers()?;
        Self::apply_modifiers_to_section(section, &mods, true);
        self.consume_optional(&Token::Semicolon);
        section.map_sections.extend(secs);
        Ok(())
    }

    fn parse_ui_map_section_node(
        &mut self,
        section: &mut KokoUiSection,
    ) -> Result<LayoutSection, ParseError> {
        if self.check(&Token::OpenBracket) {
            self.advance();
            let mut children = vec![self.parse_ui_map_section_node(section)?];
            while self.consume_optional(&Token::Slash) {
                children.push(self.parse_ui_map_section_node(section)?);
            }
            self.expect(&Token::CloseBracket)?;
            Ok(LayoutSection {
                name: "(grupo)".into(),
                children,
                is_leaf: false,
            })
        } else {
            let name = self.expect_identifier()?;
            let mods = self.parse_ui_modifiers()?;
            Self::apply_modifiers_to_section(section, &mods, false);
            Ok(LayoutSection {
                name,
                children: Vec::new(),
                is_leaf: true,
            })
        }
    }

    fn parse_ui_wind_rose_line(&mut self, section: &mut KokoUiSection) -> Result<(), ParseError> {
        let Some(slot) = self.peek_wind_rose_slot() else {
            return Err(self.err_at_current("se esperaba glifo de Rosa de los Vientos"));
        };
        self.advance();

        if self.consume_optional(&Token::Colon) {
            let content = self.parse_ui_content_until(false)?;
            Self::apply_modifiers_to_section(section, &content.modifiers, false);
            section.wind_rose.set_slot(slot, content);
            self.consume_optional(&Token::Semicolon);
        } else if self.consume_optional(&Token::Gt) {
            let mut cond_words = Vec::new();
            while !self.check(&Token::Gt) {
                if self.check(&Token::Newline) || self.check_eof() {
                    return Err(self.err_at_current("se esperaba '>' en mutación responsiva de UI"));
                }
                match self.peek_token().clone() {
                    Token::Identifier(s) | Token::String(s) => {
                        cond_words.push(s);
                        self.advance();
                    }
                    Token::Integer(i) => {
                        cond_words.push(i.to_string());
                        self.advance();
                    }
                    other => {
                        return Err(self.err_at_current(format!(
                            "token inesperado '{}' en condición responsiva",
                            other.kind_name()
                        )))
                    }
                }
            }
            self.expect(&Token::Gt)?;
            let target_slot = self.peek_wind_rose_slot().ok_or_else(|| {
                self.err_at_current("se esperaba slot destino de Rosa de los Vientos tras '>'")
            })?;
            self.advance();
            let modifiers = self.parse_ui_modifiers()?;
            Self::apply_modifiers_to_section(section, &modifiers, true);
            section.wind_rose.ensure_slot_declared(slot);
            section.wind_rose.ensure_slot_declared(target_slot);
            section.responsive.push(ResponsiveMutation {
                source_slot: slot,
                condition: cond_words.join(" "),
                target_slot,
                modifiers,
            });
            self.consume_optional(&Token::Semicolon);
        } else {
            section.wind_rose.ensure_slot_declared(slot);
            while let Some(next_slot) = self.peek_wind_rose_slot() {
                self.advance();
                section.wind_rose.ensure_slot_declared(next_slot);
            }
            let mods = self.parse_ui_modifiers()?;
            Self::apply_modifiers_to_section(section, &mods, true);
            self.consume_optional(&Token::Semicolon);
        }
        Ok(())
    }

    fn parse_ui_content_until(
        &mut self,
        stop_at_close_bracket: bool,
    ) -> Result<UiContent, ParseError> {
        let mut items: Vec<UiContentItem> = Vec::new();
        let mut modifiers: Vec<UiModifier> = Vec::new();
        let mut pending_words: Vec<String> = Vec::new();
        let mut raw_parts: Vec<String> = Vec::new();

        let flush_words = |words: &mut Vec<String>, out: &mut Vec<UiContentItem>| {
            if !words.is_empty() {
                out.push(UiContentItem::Text(words.join(" ")));
                words.clear();
            }
        };

        loop {
            if self.check(&Token::Newline) || self.check(&Token::Semicolon) || self.check_eof() {
                break;
            }
            if stop_at_close_bracket && self.check(&Token::CloseBracket) {
                break;
            }

            if let Some(slot) = self.peek_wind_rose_slot() {
                flush_words(&mut pending_words, &mut items);
                self.advance();
                items.push(UiContentItem::SlotRef(slot));
                raw_parts.push(slot.symbol().to_string());
                continue;
            }

            match self.peek_token().clone() {
                Token::AirDash(dashes) => {
                    flush_words(&mut pending_words, &mut items);
                    self.advance();
                    items.push(UiContentItem::Air {
                        scale: AirScale::from_dashes(dashes),
                        dashes,
                    });
                    raw_parts.push("-".repeat(dashes as usize));
                }
                Token::Minus => {
                    flush_words(&mut pending_words, &mut items);
                    self.advance();
                    items.push(UiContentItem::Air {
                        scale: AirScale::Zero,
                        dashes: 1,
                    });
                    raw_parts.push("-".to_string());
                }
                Token::Identifier(w) | Token::String(w) => {
                    raw_parts.push(w.clone());
                    pending_words.push(w);
                    self.advance();
                }
                Token::Integer(i) => {
                    let s = i.to_string();
                    raw_parts.push(s.clone());
                    pending_words.push(s);
                    self.advance();
                }
                Token::Number(n) => {
                    let s = n.to_string();
                    raw_parts.push(s.clone());
                    pending_words.push(s);
                    self.advance();
                }
                Token::OpenParen => {
                    let options = self.parse_ui_paren_options()?;
                    let label = pending_words.join(" ");
                    pending_words.clear();
                    raw_parts.push(format!("{}({})", label, options.join(", ")));
                    items.push(UiContentItem::Widget {
                        label,
                        options,
                        modifiers: Vec::new(),
                    });
                }
                Token::OpenBracket => {
                    flush_words(&mut pending_words, &mut items);
                    self.advance();
                    let inner = self.parse_ui_content_until(true)?;
                    self.expect(&Token::CloseBracket)?;
                    raw_parts.push(format!("[{}]", inner.raw));
                    modifiers.extend(inner.modifiers);
                    items.push(UiContentItem::Group(inner.items));
                }
                Token::Modifier(_) => {
                    flush_words(&mut pending_words, &mut items);
                    let m = self.parse_ui_modifier()?;
                    raw_parts.push(format!("~{}", m.key));
                    modifiers.push(m);
                }
                Token::Bar | Token::Slash | Token::Comma | Token::Colon => {
                    flush_words(&mut pending_words, &mut items);
                    self.advance();
                }
                other => {
                    return Err(self.err_at_current(format!(
                        "token inesperado {} dentro de contenido UI",
                        other.kind_name()
                    )));
                }
            }
        }

        flush_words(&mut pending_words, &mut items);
        Ok(UiContent {
            raw: raw_parts.join(" "),
            items,
            modifiers,
        })
    }

    fn parse_ui_paren_options(&mut self) -> Result<Vec<String>, ParseError> {
        self.expect(&Token::OpenParen)?;
        let mut options = Vec::new();
        let mut current = Vec::new();
        while !self.check(&Token::CloseParen) {
            if self.check(&Token::Newline) || self.check_eof() {
                return Err(self.err_at_current("paréntesis '(' sin cierre ')' en item UI"));
            }
            if self.consume_optional(&Token::Comma) {
                if !current.is_empty() {
                    options.push(current.join(" "));
                    current.clear();
                }
                continue;
            }
            match self.peek_token().clone() {
                Token::Identifier(s) | Token::String(s) => {
                    current.push(s);
                    self.advance();
                }
                Token::Integer(i) => {
                    current.push(i.to_string());
                    self.advance();
                }
                Token::Number(n) => {
                    current.push(n.to_string());
                    self.advance();
                }
                other => {
                    return Err(self.err_at_current(format!(
                        "token inesperado {} dentro de opciones '(...)'",
                        other.kind_name()
                    )));
                }
            }
        }
        if !current.is_empty() {
            options.push(current.join(" "));
        }
        self.expect(&Token::CloseParen)?;
        Ok(options)
    }

    fn parse_ui_glyph_layout_line(&mut self) -> Result<UiGlyphLayout, ParseError> {
        let orientation = if self.check(&Token::GlyphVertical) {
            self.advance();
            UiGlyphOrientation::Vertical
        } else if self.check(&Token::GlyphHorizontal) {
            self.advance();
            UiGlyphOrientation::Horizontal
        } else {
            return Err(self.err_at_current("se esperaba glifo de layout '•|' o '•-'"));
        };

        let mut columns: Option<u8> = None;
        if self.consume_optional(&Token::Colon) {
            if self.check(&Token::Integer(0)) {
                columns = Some(self.expect_integer()? as u8);
                self.consume_optional(&Token::Colon);
            }
        } else if self.check(&Token::Integer(0)) {
            columns = Some(self.expect_integer()? as u8);
            self.consume_optional(&Token::Colon);
        }

        let mut items: Vec<UiContentItem> = Vec::new();
        let mut modifiers: Vec<UiModifier> = Vec::new();

        loop {
            let mut label_words: Vec<String> = Vec::new();
            let mut options: Vec<String> = Vec::new();
            let mut has_paren = false;
            let mut item_mods: Vec<UiModifier> = Vec::new();

            loop {
                if self.check(&Token::Bar)
                    || self.check(&Token::Newline)
                    || self.check(&Token::Semicolon)
                    || self.check_eof()
                {
                    break;
                }
                match self.peek_token().clone() {
                    Token::Identifier(w) | Token::String(w) => {
                        label_words.push(w);
                        self.advance();
                    }
                    Token::Integer(i) => {
                        label_words.push(i.to_string());
                        self.advance();
                    }
                    Token::Number(n) => {
                        label_words.push(n.to_string());
                        self.advance();
                    }
                    Token::OpenParen => {
                        options = self.parse_ui_paren_options()?;
                        has_paren = true;
                    }
                    Token::AirDash(dashes) => {
                        if !label_words.is_empty() || has_paren {
                            items.push(UiContentItem::Widget {
                                label: label_words.join(" "),
                                options: std::mem::take(&mut options),
                                modifiers: std::mem::take(&mut item_mods),
                            });
                            label_words.clear();
                            has_paren = false;
                        }
                        self.advance();
                        items.push(UiContentItem::Air {
                            scale: AirScale::from_dashes(dashes),
                            dashes,
                        });
                    }
                    Token::Modifier(_) => {
                        let m = self.parse_ui_modifier()?;
                        item_mods.push(m.clone());
                        modifiers.push(m);
                    }
                    other => {
                        return Err(self.err_at_current(format!(
                            "token inesperado {} en barra de layout UI",
                            other.kind_name()
                        )));
                    }
                }
            }

            if !label_words.is_empty() || has_paren {
                items.push(UiContentItem::Widget {
                    label: label_words.join(" "),
                    options,
                    modifiers: item_mods,
                });
            }

            if !self.consume_optional(&Token::Bar) {
                break;
            }
        }
        self.consume_optional(&Token::Semicolon);

        Ok(UiGlyphLayout {
            orientation,
            columns,
            items,
            modifiers,
        })
    }

    fn parse_ui_modifiers(&mut self) -> Result<Vec<UiModifier>, ParseError> {
        let mut mods = Vec::new();
        while self.check(&Token::Modifier(String::new())) {
            mods.push(self.parse_ui_modifier()?);
        }
        Ok(mods)
    }

    fn parse_ui_modifier(&mut self) -> Result<UiModifier, ParseError> {
        let Token::Modifier(key) = self.peek_token().clone() else {
            return Err(self.err_at_current("se esperaba modificador (~)"));
        };
        self.advance();

        let mut value: Option<String> = None;
        let mut numeric_value: Option<i64> = None;

        if self.consume_optional(&Token::Colon) {
            match self.peek_token().clone() {
                Token::Integer(i) => {
                    self.advance();
                    value = Some(i.to_string());
                    numeric_value = Some(i);
                }
                Token::Number(n) => {
                    self.advance();
                    value = Some(n.to_string());
                }
                Token::String(s) => {
                    self.advance();
                    value = Some(s);
                }
                Token::Identifier(first) => {
                    let mut val = first;
                    let mut last_end = self.current_span().offset + self.current_span().len;
                    self.advance();

                    while !self.check_eof() {
                        let dash_span = self.current_span();
                        let is_single_dash =
                            matches!(self.peek_token(), Token::AirDash(1) | Token::Minus)
                                && dash_span.offset == last_end;
                        if !is_single_dash {
                            break;
                        }
                        self.advance();
                        val.push('-');
                        last_end = dash_span.offset + dash_span.len;
                        let part_span = self.current_span();
                        if let (true, Token::Identifier(part)) =
                            (part_span.offset == last_end, self.peek_token().clone())
                        {
                            self.advance();
                            val.push_str(&part);
                            last_end = part_span.offset + part_span.len;
                        }
                    }
                    value = Some(val);
                }
                Token::OpenBracket => {
                    value = Some(self.parse_ui_modifier_bracket(&key)?);
                }
                other => {
                    return Err(self.err_at_current(format!(
                        "valor inesperado {} después de '~{}:'",
                        other.kind_name(),
                        key
                    )));
                }
            }
        }

        Ok(UiModifier {
            key,
            value,
            numeric_value,
        })
    }

    fn parse_ui_modifier_bracket(&mut self, key: &str) -> Result<String, ParseError> {
        let open_span = self.current_span();
        self.expect(&Token::OpenBracket)?;
        let mut depth: usize = 1;
        let mut inner = String::new();
        let mut last_end = open_span.offset + open_span.len;

        while depth > 0 {
            if self.check(&Token::Newline) || self.check_eof() {
                return Err(self.err_at_current(format!(
                    "corchete '[' sin cierre ']' en modificador '~{}:'",
                    key
                )));
            }
            let span = self.current_span();
            match self.peek_token().clone() {
                Token::OpenBracket => {
                    depth += 1;
                    inner.push('[');
                    self.advance();
                    last_end = span.offset + span.len;
                }
                Token::CloseBracket => {
                    depth -= 1;
                    self.advance();
                    if depth > 0 {
                        inner.push(']');
                        last_end = span.offset + span.len;
                    }
                }
                Token::Identifier(s) | Token::String(s) => {
                    if span.offset > last_end && !inner.is_empty() && !inner.ends_with('[') {
                        inner.push(' ');
                    }
                    inner.push_str(&s);
                    self.advance();
                    last_end = span.offset + span.len;
                }
                Token::Integer(i) => {
                    if span.offset > last_end && !inner.is_empty() && !inner.ends_with('[') {
                        inner.push(' ');
                    }
                    inner.push_str(&i.to_string());
                    self.advance();
                    last_end = span.offset + span.len;
                }
                Token::Number(n) => {
                    if span.offset > last_end && !inner.is_empty() && !inner.ends_with('[') {
                        inner.push(' ');
                    }
                    inner.push_str(&n.to_string());
                    self.advance();
                    last_end = span.offset + span.len;
                }
                Token::AirDash(dashes) => {
                    inner.push_str(&"-".repeat(dashes as usize));
                    self.advance();
                    last_end = span.offset + span.len;
                }
                Token::Minus => {
                    inner.push('-');
                    self.advance();
                    last_end = span.offset + span.len;
                }
                Token::Comma => {
                    inner.push(',');
                    self.advance();
                    last_end = span.offset + span.len;
                }
                Token::Arrow => {
                    inner.push_str("->");
                    self.advance();
                    last_end = span.offset + span.len;
                }
                Token::Plus => {
                    inner.push('+');
                    self.advance();
                    last_end = span.offset + span.len;
                }
                Token::Slash => {
                    inner.push('/');
                    self.advance();
                    last_end = span.offset + span.len;
                }
                Token::Colon => {
                    inner.push(':');
                    self.advance();
                    last_end = span.offset + span.len;
                }
                other => {
                    return Err(self.err_at_current(format!(
                        "token inesperado {} dentro de '[...]' en modificador '~{}:'",
                        other.kind_name(),
                        key
                    )));
                }
            }
        }
        Ok(format!("[{}]", inner.trim()))
    }

    fn apply_modifiers_to_section(
        section: &mut KokoUiSection,
        mods: &[UiModifier],
        push_to_section: bool,
    ) {
        for m in mods {
            if let Some(vibe) = resolve_vibe_tokens(&m.key) {
                section.vibe = Some(vibe);
            } else if let (true, Some(n)) = (m.key.eq_ignore_ascii_case("aire"), m.numeric_value) {
                let u = u8::try_from(n.clamp(0, 255)).unwrap_or(u8::MAX);
                section.air_scale = Some(AirScale::Explicit(u));
            } else if let (true, Some(align)) = (
                m.key.eq_ignore_ascii_case("alinear"),
                m.value.as_deref().and_then(parse_ui_align),
            ) {
                section.align = Some(align);
            } else if let (true, Some(scale)) = (
                m.key.eq_ignore_ascii_case("tipo"),
                m.value.as_deref().and_then(parse_ui_typography_scale),
            ) {
                section.typography_scale = Some(scale);
            } else if let (true, Some(grid)) = (
                m.key.eq_ignore_ascii_case("grid"),
                m.value.as_deref().and_then(parse_ui_grid_spec),
            ) {
                section.grid = Some(grid);
            } else if m.key.eq_ignore_ascii_case("foco") {
                section.focus = Some(m.value.clone().unwrap_or_else(|| "activo".to_string()));
            } else if m.key.eq_ignore_ascii_case("activo") {
                let is_active = m.value.as_deref().and_then(parse_ui_bool).unwrap_or(true);
                section.active = Some(is_active);
            }
            if push_to_section {
                section.modifiers.push(m.clone());
            }
        }
    }

    // ---- Helpers de navegación ----

    fn peek_token(&self) -> &Token {
        &self.tokens[self.pos].0
    }

    fn current_span(&self) -> Span {
        self.tokens[self.pos].1
    }

    fn advance(&mut self) {
        if self.pos < self.tokens.len() - 1 {
            self.pos += 1;
        }
    }

    fn check(&self, expected: &Token) -> bool {
        std::mem::discriminant(self.peek_token()) == std::mem::discriminant(expected)
    }

    fn check_keyword(&self, kw: &str) -> bool {
        matches!(self.peek_token(), Token::Identifier(s) if s.eq_ignore_ascii_case(kw))
    }

    fn check_eof(&self) -> bool {
        matches!(self.peek_token(), Token::EOF)
    }

    fn peek_identifier(&self) -> Option<&str> {
        if let Token::Identifier(s) = self.peek_token() {
            Some(s)
        } else {
            None
        }
    }

    fn expect(&mut self, expected: &Token) -> Result<(), ParseError> {
        if self.check(expected) {
            self.advance();
            Ok(())
        } else {
            Err(self.err_at_current(format!(
                "se esperaba {}, se encontró {}",
                expected.kind_name(),
                self.peek_token().kind_name()
            )))
        }
    }

    fn expect_keyword(&mut self, kw: &str) -> Result<(), ParseError> {
        if self.check_keyword(kw) {
            self.advance();
            Ok(())
        } else {
            Err(self.err_at_current(format!("se esperaba '{}'", kw)))
        }
    }

    fn expect_identifier(&mut self) -> Result<String, ParseError> {
        match self.peek_token().clone() {
            Token::Identifier(s) => {
                self.advance();
                Ok(s)
            }
            other => Err(self.err_at_current(format!(
                "se esperaba identificador, se encontró {}",
                other.kind_name()
            ))),
        }
    }

    fn expect_number(&mut self) -> Result<f64, ParseError> {
        match self.peek_token().clone() {
            Token::Number(n) => {
                self.advance();
                Ok(n)
            }
            Token::Integer(i) => {
                self.advance();
                Ok(i as f64)
            }
            other => Err(self.err_at_current(format!(
                "se esperaba número, se encontró {}",
                other.kind_name()
            ))),
        }
    }

    fn expect_integer(&mut self) -> Result<i64, ParseError> {
        match self.peek_token().clone() {
            Token::Integer(i) => {
                self.advance();
                Ok(i)
            }
            Token::Number(n) => {
                self.advance();
                Ok(n as i64)
            }
            other => Err(self.err_at_current(format!(
                "se esperaba entero, se encontró {}",
                other.kind_name()
            ))),
        }
    }

    fn expect_string(&mut self) -> Result<String, ParseError> {
        match self.peek_token().clone() {
            Token::String(s) => {
                self.advance();
                Ok(s)
            }
            other => Err(self.err_at_current(format!(
                "se esperaba string, se encontró {}",
                other.kind_name()
            ))),
        }
    }

    fn expect_relational_op(&mut self) -> Result<RelationalOp, ParseError> {
        let op = match self.peek_token() {
            Token::Gte => RelationalOp::Gte,
            Token::Lte => RelationalOp::Lte,
            Token::Gt => RelationalOp::Gt,
            Token::Lt => RelationalOp::Lt,
            Token::Eq => RelationalOp::Eq,
            Token::Neq => RelationalOp::Neq,
            other => {
                return Err(self.err_at_current(format!(
                    "se esperaba operador relacional, se encontró {}",
                    other.kind_name()
                )))
            }
        };
        self.advance();
        Ok(op)
    }

    fn consume_optional(&mut self, expected: &Token) -> bool {
        if self.check(expected) {
            self.advance();
            true
        } else {
            false
        }
    }

    fn skip_newlines(&mut self) {
        while self.check(&Token::Newline) || self.check(&Token::Comment(String::new())) {
            self.advance();
        }
    }

    // ---- Navegación Fractal (v3.2.a) ----

    fn parse_signed_number(&mut self) -> Result<f64, ParseError> {
        let sign = if self.consume_optional(&Token::Minus) {
            -1.0
        } else {
            1.0
        };
        let n = self.expect_number()?;
        Ok(sign * n)
    }

    fn is_nodo_top_level_boundary(&self) -> bool {
        if let Some(ident) = self.peek_identifier() {
            let up = ident.to_uppercase();
            if matches!(
                up.as_str(),
                "RIMA"
                    | "VERSION"
                    | "AUTOR"
                    | "HASH"
                    | "FIRMA"
                    | "MANIFIESTO"
                    | "INDICE"
                    | "HISTORIAL"
                    | "SEED"
                    | "TELEMETRIA"
                    | "TELEMETRÍA"
                    | "RECURSOS"
                    | "COMPOSICION"
                    | "MODULOS"
                    | "MODULO"
                    | "LLAMAR"
                    | "INVARIANT"
                    | "FRECUENCIAS"
                    | "TOPOLOGICOS"
                    | "REFERENCIA"
                    | "SNAPSHOT"
                    | "CAUSAL"
                    | "ORDEN"
                    | "RESONANCIA"
                    | "TRAYECTORIA"
                    | "ARMONICOS"
                    | "RESIDUO"
                    | "NODO"
                    | "PESOS"
            ) {
                return true;
            }
            if up == "UI"
                && self
                    .tokens
                    .get(self.pos + 1)
                    .is_some_and(|st| matches!(st.0, Token::Colon))
            {
                return true;
            }
        }
        self.peek_wind_rose_slot().is_some()
            || (self.check(&Token::GlyphMap) && self.peek_wind_rose_slot_at(1).is_some())
    }

    fn parse_nodo_string_or_ident(&mut self) -> Result<String, ParseError> {
        match self.peek_token().clone() {
            Token::String(s) => {
                self.advance();
                Ok(s)
            }
            Token::Identifier(s) => {
                self.advance();
                Ok(s)
            }
            other => Err(self.err_at_current(format!(
                "se esperaba string o identificador en NODO, se encontró {}",
                other.kind_name()
            ))),
        }
    }

    fn parse_nodo_position(&mut self) -> Result<NavPosition, ParseError> {
        if self.check(&Token::Colon) {
            self.advance();
        }
        self.expect(&Token::OpenBracket)?;
        let x = self.parse_signed_number()?;
        self.expect(&Token::Comma)?;
        let y = self.parse_signed_number()?;
        let zoom = if self.consume_optional(&Token::Comma) {
            self.parse_signed_number()?
        } else {
            0.0
        };
        self.expect(&Token::CloseBracket)?;
        Ok(NavPosition { x, y, zoom })
    }

    fn parse_nodo_content(&mut self) -> Result<NavContent, ParseError> {
        if self.check(&Token::Colon) {
            self.advance();
        }
        let kind = self.expect_identifier()?;
        match kind.to_lowercase().as_str() {
            "texto" | "text" => {
                self.expect(&Token::OpenBracket)?;
                let val = self.expect_string()?;
                self.expect(&Token::CloseBracket)?;
                Ok(NavContent::Texto(val))
            }
            "residuo" => {
                self.expect(&Token::OpenBracket)?;
                let val = self.parse_nodo_string_or_ident()?;
                self.expect(&Token::CloseBracket)?;
                Ok(NavContent::Residuo(val))
            }
            "modulo" | "módulo" => {
                self.expect(&Token::OpenBracket)?;
                let val = self.parse_nodo_string_or_ident()?;
                self.expect(&Token::CloseBracket)?;
                Ok(NavContent::Modulo(val))
            }
            "vacio" | "vacío" | "empty" => {
                if self.consume_optional(&Token::OpenBracket) {
                    self.expect(&Token::CloseBracket)?;
                }
                Ok(NavContent::Vacio)
            }
            other => Err(self.err_at_current(format!(
                "tipo de Contenido inválido en NODO: '{}' (esperado Texto, Residuo, Modulo o Vacio)",
                other
            ))),
        }
    }

    fn parse_nodo(&mut self, start: Span) -> Result<Statement, ParseError> {
        self.expect_keyword("NODO")?;
        self.expect(&Token::Colon)?;
        let id = self.parse_nodo_string_or_ident()?;
        let mut node = NavNode::new(id);

        loop {
            while self.check(&Token::Newline)
                || self.check(&Token::Bar)
                || matches!(self.peek_token(), Token::Comment(_))
            {
                self.advance();
            }

            if self.consume_optional(&Token::Semicolon) {
                break;
            }
            if self.check_eof() || self.is_nodo_top_level_boundary() {
                break;
            }

            let field = self.expect_identifier()?;
            match field.to_lowercase().as_str() {
                "padre" | "parent" => {
                    if self.check(&Token::Colon) {
                        self.advance();
                        let val = self.parse_nodo_string_or_ident()?;
                        if !val.trim().is_empty() {
                            node.padre = Some(val);
                        }
                    } else {
                        self.expect(&Token::OpenBracket)?;
                        let val = self.parse_nodo_string_or_ident()?;
                        self.expect(&Token::CloseBracket)?;
                        if !val.trim().is_empty() {
                            node.padre = Some(val);
                        }
                    }
                }
                "posicion" | "posición" | "position" => {
                    node.posicion = self.parse_nodo_position()?;
                }
                "icono" | "icon" => {
                    if self.check(&Token::Colon) {
                        self.advance();
                        node.icono = Some(self.parse_nodo_string_or_ident()?);
                    } else {
                        self.expect(&Token::OpenBracket)?;
                        node.icono = Some(self.parse_nodo_string_or_ident()?);
                        self.expect(&Token::CloseBracket)?;
                    }
                }
                "descripcion" | "descripción" | "description" => {
                    if self.check(&Token::Colon) {
                        self.advance();
                        node.descripcion = Some(self.expect_string()?);
                    } else {
                        self.expect(&Token::OpenBracket)?;
                        node.descripcion = Some(self.expect_string()?);
                        self.expect(&Token::CloseBracket)?;
                    }
                }
                "contenido" | "content" => {
                    node.contenido = Some(self.parse_nodo_content()?);
                }
                "hijos" | "children" => {
                    if self.check(&Token::Colon) {
                        self.advance();
                    }
                    self.expect(&Token::OpenBracket)?;
                    while !self.check(&Token::CloseBracket) && !self.check_eof() {
                        let child_id = self.parse_nodo_string_or_ident()?;
                        if !node.hijos.contains(&child_id) {
                            node.hijos.push(child_id);
                        }
                        if !self.consume_optional(&Token::Comma) {
                            break;
                        }
                    }
                    self.expect(&Token::CloseBracket)?;
                }
                "editable" => {
                    let raw = if self.check(&Token::Colon) {
                        self.advance();
                        self.parse_nodo_string_or_ident()?
                    } else {
                        self.expect(&Token::OpenBracket)?;
                        let v = self.parse_nodo_string_or_ident()?;
                        self.expect(&Token::CloseBracket)?;
                        v
                    };
                    node.editable = match raw.to_lowercase().as_str() {
                        "true" | "si" | "sí" | "1" => true,
                        "false" | "no" | "0" => false,
                        _ => {
                            return Err(self.err_at_current(format!(
                                "valor inválido para Editable en NODO: '{}' (esperado true o false)",
                                raw
                            )));
                        }
                    };
                }
                other => {
                    return Err(self.err_at_current(format!(
                        "campo desconocido en NODO '{}': '{}'",
                        node.id, other
                    )));
                }
            }
        }

        Ok(Spanned::new(StatementKind::Nodo(node), start))
    }

    fn err_at_current(&self, msg: impl Into<String>) -> ParseError {
        ParseError::new(msg, self.current_span())
    }
}

fn is_v2_kind(kind: &StatementKind) -> bool {
    matches!(
        kind,
        StatementKind::HeaderField { .. }
            | StatementKind::Firma(_)
            | StatementKind::Manifiesto(_)
            | StatementKind::Index(_)
            | StatementKind::Historial(_)
            | StatementKind::Seed(_)
            | StatementKind::Telemetria(_)
            | StatementKind::Recursos(_)
            | StatementKind::Composicion(_)
            | StatementKind::Modulos(_)
            | StatementKind::Invariant(_)
            | StatementKind::Frequencies(_)
            | StatementKind::Topology(_)
            | StatementKind::Referencia(_)
            | StatementKind::Snapshot(_)
            | StatementKind::CausalNode(_)
            | StatementKind::CausalOrder(_)
            | StatementKind::Resonance(_)
            | StatementKind::Trajectory(_)
            | StatementKind::Harmonics(_)
            | StatementKind::Residue(_)
            | StatementKind::Weights(_)
            | StatementKind::UiSection(_)
            | StatementKind::Nodo(_)
    )
}

// ============================================================================
// TESTS
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_ok(src: &str) -> Rima {
        Parser::parse(src).expect("parse debe tener éxito")
    }

    #[test]
    fn test_simple_command() {
        let rima = parse_ok("Armonizar: Suelo_Biotico[528Hz]");
        assert_eq!(rima.statements.len(), 1);
        if let StatementKind::Command(c) = &rima.statements[0].node {
            assert_eq!(c.verb.raw_name, "Armonizar");
            assert!(c.verb.canonical_id.is_some()); // alias resuelto a Modular (59)
            assert_eq!(c.subject.raw_name, "Suelo_Biotico");
            assert_eq!(c.params.len(), 1);
            assert!(matches!(c.params[0], Parametro::Hertz(hz) if (hz - 528.0).abs() < 1e-9));
        } else {
            panic!("se esperaba Command");
        }
    }

    #[test]
    fn test_pipeline() {
        let rima = parse_ok("Ver: Camara >> Guardar: Archivo");
        assert_eq!(rima.statements.len(), 1);
        if let StatementKind::Pipeline(stmts) = &rima.statements[0].node {
            assert_eq!(stmts.len(), 2);
        } else {
            panic!("se esperaba Pipeline");
        }
    }

    #[test]
    fn test_koko_v2_header() {
        let src = r#"RIMA: HelloWorld_v2
VERSION: "2.0.0-hello"
AUTOR: Mariano_Leguiza
INVARIANT: Etica >= 0.85"#;
        let rima = parse_ok(src);
        assert_eq!(rima.name, "HelloWorld_v2");
        assert_eq!(rima.version, FileVersion::KokoV20);
        assert_eq!(rima.statements.len(), 3);
        assert!(matches!(
            rima.statements[0].node,
            StatementKind::HeaderField { .. }
        ));
        assert!(matches!(
            rima.statements[1].node,
            StatementKind::HeaderField { .. }
        ));
        assert!(matches!(
            rima.statements[2].node,
            StatementKind::Invariant(_)
        ));
    }

    #[test]
    fn test_frequencies() {
        let rima = parse_ok(
            "FRECUENCIAS: 0.174 | 0.285 | 0.396 | 0.417 | 0.432 | 0.528 | 0.639 | 0.741 | 0.852 | 0.963",
        );
        if let StatementKind::Frequencies(freqs) = &rima.statements[0].node {
            assert_eq!(freqs.len(), 10);
            assert!((freqs[5] - 0.528).abs() < 1e-9);
        } else {
            panic!("se esperaba Frequencies");
        }
    }

    #[test]
    fn test_topology() {
        //Nota: los colores hex (#...) deben ir entre comillas porque `#` sin comillas inicia comentario en lexer.rs
        let rima = parse_ok(
            r##"TOPOLOGICOS: Nombre["Hello"] | Genero[Visualizador] | Paleta["#af9aca"]"##,
        );
        if let StatementKind::Topology(items) = &rima.statements[0].node {
            assert_eq!(items.len(), 3);
            assert_eq!(items[0].key, "Nombre");
            assert_eq!(items[1].key, "Genero");
            assert_eq!(items[2].key, "Paleta");
        } else {
            panic!("se esperaba Topology");
        }
    }

    #[test]
    fn test_resonance() {
        let rima = parse_ok("RESONANCIA: Vector[0.4, 0.15, 0.5, 0.2, 0.95, 0.1, 0.528, 0.08]");
        if let StatementKind::Resonance(v) = &rima.statements[0].node {
            assert!((v[0] - 0.4).abs() < 1e-9);
            assert!((v[4] - 0.95).abs() < 1e-9);
        } else {
            panic!("se esperaba Resonance");
        }
    }

    #[test]
    fn test_trajectory_without_t_prefix() {
        let rima = parse_ok(
            "TRAYECTORIA: 0.0[0.3, 0.1, 0.4, 0.2, 0.7, 0.1, 0.4, 0.2] | 0.5[0.5, 0.3, 0.5, 0.3, 0.85, 0.15, 0.5, 0.15]",
        );
        if let StatementKind::Trajectory(pts) = &rima.statements[0].node {
            assert_eq!(pts.len(), 2);
            assert!((pts[0].t - 0.0).abs() < 1e-9);
            assert!((pts[1].t - 0.5).abs() < 1e-9);
        } else {
            panic!("se esperaba Trajectory");
        }
    }

    #[test]
    fn test_weights_valid() {
        let rima = parse_ok(
            "PESOS: Topologicos[0.30] | Causales[0.00] | Resonancia[0.70] | Interferencia[0.00]",
        );
        if let StatementKind::Weights(w) = &rima.statements[0].node {
            assert!((w.topologicos - 0.30).abs() < 1e-9);
            assert!(w.validate_sum().is_ok());
        } else {
            panic!("se esperaba Weights");
        }
    }

    #[test]
    fn test_weights_sum_parses_but_does_not_validate() {
        let rima = parse_ok(
            "PESOS: Topologicos[0.5] | Causales[0.5] | Resonancia[0.5] | Interferencia[0.5]",
        );
        if let StatementKind::Weights(w) = &rima.statements[0].node {
            assert!(w.validate_sum().is_err());
        } else {
            panic!("se esperaba Weights");
        }
    }

    #[test]
    fn test_causal_order() {
        let rima = parse_ok("ORDEN: NODO_00_Semilla | NODO_01_Camara | NODO_02_Luz");
        if let StatementKind::CausalOrder(ids) = &rima.statements[0].node {
            assert_eq!(ids.len(), 3);
            assert_eq!(ids[0], "NODO_00_Semilla");
        } else {
            panic!("se esperaba CausalOrder");
        }
    }

    #[test]
    fn test_command_with_modifier_and_time() {
        let rima = parse_ok("Sentir: Clima_termica ~pulso @now");
        if let StatementKind::Command(c) = &rima.statements[0].node {
            assert_eq!(c.modifiers.len(), 1);
            assert!(matches!(c.modifiers[0], Modificador::Pulse));
            assert!(matches!(c.time, Some(Tiempo::Now)));
        } else {
            panic!("se esperaba Command");
        }
    }

    #[test]
    fn test_unknown_verb_still_parses() {
        let rima = parse_ok("InventadoXYZ: Suelo_Biotico");
        if let StatementKind::Command(c) = &rima.statements[0].node {
            assert!(!c.verb.is_known());
            assert_eq!(c.verb.raw_name, "InventadoXYZ");
        } else {
            panic!("se esperaba Command");
        }
    }

    #[test]
    fn test_residue_image_and_large_base64() {
        // 1x1 PNG transparente en Base64
        let tiny_png_b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
        let src = format!(
            "RIMA: MediaTest\nRESIDUO: Tipo[\"image\"] | Imagen[\"data:image/png;base64,{}\"]",
            tiny_png_b64
        );
        let rima = parse_ok(&src);
        if let StatementKind::Residue(params) = &rima.statements[0].node {
            assert_eq!(params.len(), 2);
            match &params[1].value {
                Parametro::ResiduoData(rd) => {
                    assert_eq!(rd.mime_type, "image/png");
                    assert_eq!(&rd.bytes[0..4], &[0x89, b'P', b'N', b'G']);
                }
                other => panic!("se esperaba ResiduoData, obtenido {:?}", other),
            }
        } else {
            panic!("se esperaba Residue");
        }

        // Validar que strings Base64 > 64KB (128KB) no explotan en lexer/parser
        let big_b64 = "AAAA".repeat(32_768); // 131,072 chars (> 64KB)
        let big_src = format!("RESIDUO: Imagen[\"{}\"]", big_b64);
        let big_rima = parse_ok(&big_src);
        if let StatementKind::Residue(params) = &big_rima.statements[0].node {
            match &params[0].value {
                Parametro::ResiduoData(rd) => assert_eq!(rd.bytes.len(), 98_304),
                other => panic!("se esperaba ResiduoData >64KB, obtenido {:?}", other),
            }
        } else {
            panic!("se esperaba Residue");
        }
    }

    proptest::proptest! {
        #[test]
        fn fuzz_parser_never_panics_on_arbitrary_utf8(ref input in ".*") {
            let _ = Parser::parse(input);
        }

        #[test]
        fn fuzz_parser_and_evaluator_structured_soup(
            ref input in "[a-zA-Z0-9_:\\[\\]/|\\s\\.\\-@?~#\"']{0,120}"
        ) {
            if let Ok(rima) = Parser::parse(input) {
                let _ = crate::kscript::evaluator::Evaluator::evaluate(&rima);
            }
        }
    }

    #[test]
    fn test_modulos_block_and_standalone() {
        let src = r#"
RIMA: TestModulos
MODULOS:
    MODULO: Nombre["Mapa_3D"] | Tipo["3d"] | Lazy[true] | Sandbox[true] | Z[0] | Recurso["map.glb"];
    MODULO: Nombre["LoginUI"] | Tipo["app"] | Lazy[false] | Sandbox[true] | Z[1];
"#;
        let rima = parse_ok(src);
        assert_eq!(rima.version, FileVersion::KokoV20);
        if let StatementKind::Modulos(mods) = &rima.statements[0].node {
            assert_eq!(mods.len(), 2);
            assert_eq!(mods[0].nombre, "Mapa_3D");
            assert_eq!(mods[0].tipo, "3d");
            assert!(mods[0].lazy);
            assert!(mods[0].sandbox);
            assert!(!mods[0].activo);
            assert_eq!(mods[1].nombre, "LoginUI");
            assert!(!mods[1].lazy);
            assert!(mods[1].activo);
        } else {
            panic!("se esperaba Modulos");
        }

        let standalone = parse_ok(
            r#"MODULO: Nombre["Solo"] | Tipo["image"] | Lazy[true] | Sandbox[false] | Z[-2] | Recurso["bg.png"];"#,
        );
        assert_eq!(standalone.version, FileVersion::KokoV20);
        if let StatementKind::Modulos(mods) = &standalone.statements[0].node {
            assert_eq!(mods.len(), 1);
            assert_eq!(mods[0].z, -2);
            assert!(!mods[0].sandbox);
        } else {
            panic!("se esperaba Modulos");
        }
    }

    #[test]
    fn test_referencia_and_snapshot_parsing() {
        let src = r#"
RIMA: DesignSystemChild
SNAPSHOT: "pre_brand";
REFERENCIA: Archivo["mi_marca.koko"] | Importar["Paleta", "Boton_Pastilla", "Fondo_Glass"];
REFERENCIA: Archivo["tokens_base.koko"];
"#;
        let rima = parse_ok(src);
        assert_eq!(rima.version, FileVersion::KokoV20);
        assert_eq!(rima.statements.len(), 3);

        if let StatementKind::Snapshot(snap) = &rima.statements[0].node {
            assert_eq!(snap.label.as_deref(), Some("pre_brand"));
        } else {
            panic!("se esperaba Snapshot");
        }

        if let StatementKind::Referencia(r) = &rima.statements[1].node {
            assert_eq!(r.archivo, "mi_marca.koko");
            assert_eq!(
                r.importar,
                vec![
                    "Paleta".to_string(),
                    "Boton_Pastilla".to_string(),
                    "Fondo_Glass".to_string()
                ]
            );
        } else {
            panic!("se esperaba Referencia granular");
        }

        if let StatementKind::Referencia(r) = &rima.statements[2].node {
            assert_eq!(r.archivo, "tokens_base.koko");
            assert!(r.importar.is_empty());
        } else {
            panic!("se esperaba Referencia sin Importar");
        }
    }

    #[test]
    fn test_ui_phase_a_wind_rose_air_and_toolbar() {
        use crate::kscript::ui_ast::{AirScale, UiContentItem, UiGlyphOrientation, WindRoseSlot};

        // 1. Ui:General con Rosa de los Vientos y modificadores
        let general = parse_ok("Ui:General\n🗺️[^] [^S] [<|T] [□] [|>] [v] ~aire:12 ~curva:8");
        assert_eq!(general.version, FileVersion::KokoV20);
        if let StatementKind::UiSection(sec) = &general.statements[0].node {
            assert_eq!(sec.name, "General");
            assert_eq!(
                sec.wind_rose.declared_slots,
                vec![
                    WindRoseSlot::North,
                    WindRoseSlot::NorthSub,
                    WindRoseSlot::WestTotal,
                    WindRoseSlot::Center,
                    WindRoseSlot::East,
                    WindRoseSlot::South,
                ]
            );
            assert!(sec.wind_rose.west.is_none());
            assert_eq!(sec.air_scale, Some(AirScale::Explicit(12)));
            assert_eq!(sec.modifiers.len(), 2);
            assert_eq!(sec.modifiers[1].key, "curva");
            assert_eq!(sec.modifiers[1].numeric_value, Some(8));
        } else {
            panic!("se esperaba UiSection");
        }

        // 2. Ui:Header con aire por guiones (-, --)
        let header = parse_ok(
            "Ui:Header\n[^]: -Back to start--Nombre de app--Remix-Share-Publish-Bug-Ajustes-",
        );
        if let StatementKind::UiSection(sec) = &header.statements[0].node {
            let north = sec.wind_rose.north.as_ref().expect("debe tener slot north");
            assert_eq!(
                north.labels(),
                vec![
                    "Back to start",
                    "Nombre de app",
                    "Remix",
                    "Share",
                    "Publish",
                    "Bug",
                    "Ajustes",
                ]
            );
            assert_eq!(north.air_dashes(), vec![1, 2, 2, 1, 1, 1, 1, 1]);
            assert_eq!(
                north.items[2],
                UiContentItem::Air {
                    scale: AirScale::Two,
                    dashes: 2,
                }
            );
        } else {
            panic!("se esperaba UiSection Header");
        }

        // 3. Ui:BarraHerramientas con •|2: y widgets
        let toolbar = parse_ok(
            "Ui:BarraHerramientas\n•|2: Mover(Mesas) | Selección(Lazo, Varita) | Pincel(Lápiz, Aerógrafo) | Borrador ~hover:iluminar",
        );
        if let StatementKind::UiSection(sec) = &toolbar.statements[0].node {
            assert_eq!(sec.name, "BarraHerramientas");
            assert_eq!(sec.glyph_layouts.len(), 1);
            let gl = &sec.glyph_layouts[0];
            assert_eq!(gl.orientation, UiGlyphOrientation::Vertical);
            assert_eq!(gl.columns, Some(2));
            assert_eq!(gl.items.len(), 4);
            assert_eq!(gl.modifiers.len(), 1);
            assert_eq!(gl.modifiers[0].key, "hover");
            assert_eq!(gl.modifiers[0].value.as_deref(), Some("iluminar"));
        } else {
            panic!("se esperaba UiSection BarraHerramientas");
        }
    }

    #[test]
    fn test_ui_phase_b_vibes_and_critical_modifiers() {
        use crate::kscript::ui_tokens::{UiAlign, UiGridSpec, UiTypographyScale};

        let src = r#"
RIMA: AyniPhaseB
Ui:VibeAmatista
~Amatista ~alinear:centro ~tipo:h1 ~grid:[3x3] ~foco:activo ~activo:true

Ui:VibeCosmica
~Cósmica ~alinear:space-between ~tipo:display ~grid:auto-fit

Ui:VibeBosque
~Bosque ~alinear:izquierda ~tipo:cuerpo ~activo:false

Ui:VibeFenix
~Fénix ~alinear:space-around ~tipo:caption
"#;
        let rima = parse_ok(src);
        assert_eq!(rima.statements.len(), 4);

        if let StatementKind::UiSection(s0) = &rima.statements[0].node {
            let vibe = s0.vibe.as_ref().expect("debe resolver ~Amatista");
            assert_eq!(vibe.bg, "#1d1d1b");
            assert_eq!(vibe.primary, "#af9aca");
            assert_eq!(vibe.accent, "#e94e5a");
            assert_eq!(vibe.text, "#e3e0d2");
            assert_eq!(vibe.radius, 8);
            assert_eq!(vibe.blur, 12);
            assert_eq!(vibe.typography, "Inter");
            assert_eq!(s0.align, Some(UiAlign::Centro));
            assert_eq!(s0.typography_scale, Some(UiTypographyScale::H1));
            assert_eq!(
                s0.grid,
                Some(UiGridSpec::Matrix {
                    columns: 3,
                    rows: 3
                })
            );
            assert_eq!(s0.focus.as_deref(), Some("activo"));
            assert_eq!(s0.active, Some(true));
        } else {
            panic!("se esperaba UiSection VibeAmatista");
        }

        if let StatementKind::UiSection(s1) = &rima.statements[1].node {
            let vibe = s1.vibe.as_ref().expect("debe resolver ~Cósmica");
            assert_eq!(vibe.bg, "#0a0a0f");
            assert_eq!(vibe.primary, "#b8b8d4");
            assert_eq!(s1.align, Some(UiAlign::SpaceBetween));
            assert_eq!(s1.typography_scale, Some(UiTypographyScale::Display));
            assert_eq!(s1.grid, Some(UiGridSpec::AutoFit));
        } else {
            panic!("se esperaba UiSection VibeCosmica");
        }

        if let StatementKind::UiSection(s2) = &rima.statements[2].node {
            let vibe = s2.vibe.as_ref().expect("debe resolver ~Bosque");
            assert_eq!(vibe.bg, "#1a2e1a");
            assert_eq!(vibe.typography, "IBM Plex Mono");
            assert_eq!(s2.align, Some(UiAlign::Izquierda));
            assert_eq!(s2.typography_scale, Some(UiTypographyScale::Cuerpo));
            assert_eq!(s2.active, Some(false));
        } else {
            panic!("se esperaba UiSection VibeBosque");
        }

        if let StatementKind::UiSection(s3) = &rima.statements[3].node {
            let vibe = s3.vibe.as_ref().expect("debe resolver ~Fénix");
            assert_eq!(vibe.bg, "#2e1a1a");
            assert_eq!(vibe.primary, "#f59e0b");
            assert_eq!(vibe.text, "#fef3c7");
            assert_eq!(vibe.typography, "Playfair Display");
            assert_eq!(s3.align, Some(UiAlign::SpaceAround));
            assert_eq!(s3.typography_scale, Some(UiTypographyScale::Caption));
        } else {
            panic!("se esperaba UiSection VibeFenix");
        }
    }

    #[test]
    fn test_parse_recursos_block_and_units() {
        let src = r#"
RIMA: RecursosParserTest
RECURSOS: Memoria_Max["128MB"] | GPU_Max["64MB"] | CPU_Max["50%"];
"#;
        let rima = parse_ok(src);
        assert_eq!(rima.version, FileVersion::KokoV20);
        assert_eq!(rima.statements.len(), 1);
        if let StatementKind::Recursos(rec) = &rima.statements[0].node {
            assert_eq!(rec.memoria_max.as_deref(), Some("128MB"));
            assert_eq!(rec.gpu_max.as_deref(), Some("64MB"));
            assert_eq!(rec.cpu_max.as_deref(), Some("50%"));
        } else {
            panic!("se esperaba StatementKind::Recursos");
        }

        assert_eq!(parse_memory_budget_bytes("512KB"), Some(512 * 1024));
        assert_eq!(parse_memory_budget_bytes("128MB"), Some(128 * 1024 * 1024));
        assert_eq!(parse_cpu_percent("50%"), Some(50.0));
        assert_eq!(format_bytes_human(512 * 1024), "512KB");

        let bad_unit = "RIMA: BadMem\nRECURSOS: Memoria_Max[\"128\"]\n";
        assert!(Parser::parse(bad_unit).is_err());
    }

    #[test]
    fn test_parse_indice_and_historial_without_decoding_modules() {
        let src = r#"
RIMA: IndiceParserTest
MANIFIESTO: Tipo["modulos"];
INDICE:
    modulo[Fondo] = blake3:00abcd1234 | size:2KB | deps:[];
    modulo[Escena] = "blake3:deadbeef" | size:4KB | deps:[Fondo, Luz];
HISTORIAL: Seeds["seed_alpha", "seed_beta"];
MODULOS:
    MODULO: Nombre["Fondo"] | Tipo["image"] | Lazy[false] | Sandbox[false] | Z[0] | Recurso["raw:not_base64_payload!"];
"#;
        let rima = parse_ok(src);
        assert_eq!(rima.version, FileVersion::KokoV20);

        let idx = rima
            .statements
            .iter()
            .find_map(|s| match &s.node {
                StatementKind::Index(i) => Some(i),
                _ => None,
            })
            .expect("debe parsear StatementKind::Index");
        assert_eq!(idx.modules.len(), 2);
        assert_eq!(idx.modules[0].name, "Fondo");
        assert_eq!(idx.modules[0].hash, "blake3:00abcd1234");
        assert_eq!(idx.modules[0].size_bytes, 2 * 1024);
        assert!(idx.modules[0].deps.is_empty());
        assert_eq!(idx.modules[1].name, "Escena");
        assert_eq!(idx.modules[1].hash, "blake3:deadbeef");
        assert_eq!(idx.modules[1].size_bytes, 4 * 1024);
        assert_eq!(idx.modules[1].deps, vec!["Fondo", "Luz"]);

        let hist = rima
            .statements
            .iter()
            .find_map(|s| match &s.node {
                StatementKind::Historial(h) => Some(h),
                _ => None,
            })
            .expect("debe parsear StatementKind::Historial");
        assert_eq!(hist.seeds, vec!["seed_alpha", "seed_beta"]);

        let mods = rima
            .statements
            .iter()
            .find_map(|s| match &s.node {
                StatementKind::Modulos(ms) => Some(ms),
                _ => None,
            })
            .expect("debe parsear StatementKind::Modulos");
        assert_eq!(mods.len(), 1);
        assert_eq!(
            mods[0].hash.as_deref(),
            Some(compute_module_hash("raw:not_base64_payload!").as_str())
        );
    }

    #[test]
    fn test_parse_modulo_capabilities_inline_and_multiline() {
        let src = r#"
RIMA: CapabilitiesParserTest
MODULOS:
    MODULO: panel_dibujo
      CAPACIDADES: [canvas_compartido:write, paleta:read]
      PUEDE_LLAMAR: [canvas_compartido.pintar_pixel, paleta.leer]
      NO_PUEDE_LLAMAR: [red.fetch];
    MODULO: Nombre["lector"] | Tipo["app"] | Lazy[false] | Sandbox[true] | Z[1] | Recurso["ok"] | CAPACIDADES: [datos:read] | PUEDE_LLAMAR: [datos.ver];
LLAMAR: panel_dibujo -> canvas_compartido.pintar_pixel | Capacidad[canvas_compartido:write];
"#;
        let rima = parse_ok(src);
        let mods = rima
            .statements
            .iter()
            .find_map(|s| match &s.node {
                StatementKind::Modulos(ms) => Some(ms),
                _ => None,
            })
            .expect("debe parsear StatementKind::Modulos");
        assert_eq!(mods.len(), 2);
        assert_eq!(mods[0].nombre, "panel_dibujo");
        assert!(mods[0].restringido);
        assert_eq!(
            mods[0].capacidades,
            vec!["canvas_compartido:write", "paleta:read"]
        );
        assert_eq!(
            mods[0].puede_llamar,
            vec!["canvas_compartido.pintar_pixel", "paleta.leer"]
        );
        assert_eq!(mods[0].no_puede_llamar, vec!["red.fetch"]);

        assert_eq!(mods[1].nombre, "lector");
        assert!(mods[1].restringido);
        assert_eq!(mods[1].capacidades, vec!["datos:read"]);
        assert_eq!(mods[1].puede_llamar, vec!["datos.ver"]);

        let call = rima
            .statements
            .iter()
            .find_map(|s| match &s.node {
                StatementKind::ModuleCall(c) => Some(c),
                _ => None,
            })
            .expect("debe parsear StatementKind::ModuleCall");
        assert_eq!(call.module, "panel_dibujo");
        assert_eq!(call.action, "canvas_compartido.pintar_pixel");
        assert_eq!(
            call.required_capability.as_deref(),
            Some("canvas_compartido:write")
        );
    }

    #[test]
    fn test_parse_seeds_and_historial_entries() {
        let src = include_str!("../../../examples/seeds_test.koko");
        let rima = parse_ok(src);
        let hist = rima
            .statements
            .iter()
            .find_map(|s| match &s.node {
                StatementKind::Historial(h) => Some(h),
                _ => None,
            })
            .expect("debe parsear HISTORIAL con SEEDs anidados");

        assert_eq!(hist.seeds, vec!["seed_01_fix_hud", "seed_02_malla_lod"]);
        assert_eq!(hist.seed_entries.len(), 2);
        assert_eq!(hist.seed_entries[0].changes.len(), 1);
        assert_eq!(hist.seed_entries[0].changes[0].module, "HUD_Panel");
        assert!(hist.seed_entries[0].firma.is_some());
        assert_eq!(hist.seed_entries[1].changes[0].module, "Malla_Cubo");

        let standalone = r#"
RIMA: StandaloneSeed
SEED:
    Id["seed_solo"] |
    Target["blake3:0000000000000000000000000000000000000000000000000000000000000000"] |
    Before_Root["blake3:0000000000000000000000000000000000000000000000000000000000000000"] |
    After_Root["blake3:1111111111111111111111111111111111111111111111111111111111111111"] |
    Cambio: Modulo["HUD"] | Hash_Old["blake3:aa"] | Hash_New["blake3:bb"] | Patch["ui:v2"] |
    Changelog["Standalone patch"];
"#;
        let standalone_rima = parse_ok(standalone);
        let seed_stmt = standalone_rima
            .statements
            .iter()
            .find_map(|s| match &s.node {
                StatementKind::Seed(seed) => Some(seed),
                _ => None,
            })
            .expect("debe parsear StatementKind::Seed standalone");
        assert_eq!(seed_stmt.id.as_deref(), Some("seed_solo"));
        assert_eq!(seed_stmt.changes.len(), 1);
        assert_eq!(seed_stmt.changes[0].patch, "ui:v2");
    }

    #[test]
    fn test_parse_telemetria_block_and_whitelist() {
        let src = include_str!("../../../examples/telemetria_test.koko");
        let rima = parse_ok(src);
        let tel = rima
            .statements
            .iter()
            .find_map(|s| match &s.node {
                StatementKind::Telemetria(t) => Some(t),
                _ => None,
            })
            .expect("debe parsear StatementKind::Telemetria");

        assert!(tel.proposito.contains("telemetria vehicular F1"));
        assert_eq!(tel.destinos.len(), 2);
        assert_eq!(
            tel.destinos[0].url,
            "https://telemetry.f1-pitwall.org/v2/ingest"
        );
        assert_eq!(tel.destinos[0].protocolo, "HTTPS");
        assert!(tel.destinos[0].firma.is_some());
        assert_eq!(tel.destinos[1].protocolo, "WSS");

        assert_eq!(tel.datos_permitidos.len(), 3);
        assert_eq!(tel.datos_permitidos[0].nombre, "velocidad");
        assert_eq!(tel.datos_permitidos[0].rango.as_deref(), Some("0..380"));
        assert_eq!(
            tel.datos_prohibidos,
            vec!["gps_casa", "audio_cabina", "id_usuario"]
        );
        assert_eq!(tel.frecuencia, "10Hz");
        assert_eq!(tel.retencion, "90 días");
        assert_eq!(tel.consentimiento, "Revocable");
        // 3 datos permitidos x 2 destinos = 6 entradas en whitelist
        assert_eq!(tel.whitelist.len(), 6);
        assert!(tel
            .whitelist
            .iter()
            .all(|w| !tel.datos_prohibidos.contains(&w.dato)));
    }
}
