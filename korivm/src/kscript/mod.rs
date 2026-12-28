//! Módulo `kscript`: compilador completo de K-Script y `.koko` v2.0.
//!
//! Orden interno de dependencias:
//! - `ast`         (sin dependencias)
//! - `dictionary`  (sin dependencias)
//! - `errors`      (re-exporta errores de lexer/parser/evaluator)
//! - `lexer`       (usa `ast::Span`)
//! - `parser`      (usa `ast`, `lexer`, `dictionary`)
//! - `evaluator`   (usa `ast`, `dictionary`)

pub mod ast;
pub mod dictionary;
pub mod errors;
pub mod evaluator;
pub mod lexer;
pub mod nav_ast;
pub mod parser;
pub mod ui_ast;
pub mod ui_tokens;

// Re-exports internos
pub use ast::{
    DatoPermitido, ResiduoItem, Rima, Seed, SeedChange, TelemetriaBlock, TelemetriaDestino,
    TelemetriaLogEntry, TelemetriaWhitelistEntry,
};
pub use dictionary::KScriptDictionary;
pub use errors::KScriptError;
pub use evaluator::{
    aplicar_seed, aplicar_seed_with_public_key, verify_seed_signature, Evaluator, Koko, SeedError,
};
pub use lexer::Lexer;
pub use nav_ast::{KokoNavTree, NavContent, NavNode, NavPosition};
pub use parser::Parser;
pub use ui_ast::{KokoUiSection, KokoUiTree};
pub use ui_tokens::{UiAlign, UiGridSpec, UiTypographyScale, VibeName, VibeTokens};
