//! Módulo `ui_ast`: Árbol de Sintaxis Abstracta para el sistema UI / K-CSS de `.koko` v2.0.
//!
//! Implementa la Fase A:
//! - Rosa de los Vientos (`WindRoseLayout`: `[^]`, `[^S]`, `[<|]`, `[<|T]`, `[□]`, `[|>]`, `[v]`)
//! - Escala de Aire (`AirScale`: `-`, `--`, `---`, `~aire:N`)
//! - Secciones `Ui:<Nombre>` (`KokoUiSection`) y árbol unificado (`KokoUiTree`)

use crate::kscript::ast::LayoutSection;
use crate::kscript::ui_tokens::{UiAlign, UiGridSpec, UiTypographyScale, VibeTokens};

/// Puntos cardinales de la Rosa de los Vientos Koko.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum WindRoseSlot {
    /// `[^]` — Norte (Header / Barra superior).
    North,
    /// `[^S]` — Norte secundario (Subheader / Ribbon).
    NorthSub,
    /// `[<|]` — Oeste (Sidebar colapsable).
    West,
    /// `[<|T]` — Oeste Total (Sidebar fija / dock principal).
    WestTotal,
    /// `[□]` — Centro (Lienzo / Área principal).
    Center,
    /// `[|>]` — Este (Inspector / Panel derecho).
    East,
    /// `[v]` — Sur (Barra de estado / Dock móvil).
    South,
}

impl WindRoseSlot {
    pub fn symbol(self) -> &'static str {
        match self {
            WindRoseSlot::North => "[^]",
            WindRoseSlot::NorthSub => "[^S]",
            WindRoseSlot::West => "[<|]",
            WindRoseSlot::WestTotal => "[<|T]",
            WindRoseSlot::Center => "[□]",
            WindRoseSlot::East => "[|>]",
            WindRoseSlot::South => "[v]",
        }
    }
}

/// Escala de aire semántico por guiones o valor explícito `~aire:N`.
///
/// Reglas de aire por guiones:
/// - `-` (1 guión)   -> `Zero` (pegado / sin aire adicional)
/// - `---` (3 guiones) -> `One` (1 unidad de aire)
/// - `--` (2 guiones) -> `Two` (2 unidades de aire / separación amplia)
/// - `~aire:N`       -> `Explicit(N)` (valor explícito en unidades/px)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AirScale {
    Zero,
    One,
    Two,
    Explicit(u8),
}

impl AirScale {
    /// Convierte el número de guiones consecutivos (`1`, `2`, `3`) en `AirScale`.
    pub fn from_dashes(dashes: u8) -> Self {
        match dashes {
            1 => AirScale::Zero,
            2 => AirScale::Two,
            3 => AirScale::One,
            other => AirScale::Explicit(other),
        }
    }

    /// Devuelve la cantidad de guiones equivalente o unidades explícitas.
    pub fn units(self) -> u8 {
        match self {
            AirScale::Zero => 0,
            AirScale::One => 1,
            AirScale::Two => 2,
            AirScale::Explicit(n) => n,
        }
    }
}

/// Modificador visual aplicado a una sección, slot o widget (`~aire:12`, `~curva:8`, `~hover:iluminar`, `~pulso`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UiModifier {
    pub key: String,
    pub value: Option<String>,
    pub numeric_value: Option<i64>,
}

/// Elemento individual dentro de un slot de Rosa de los Vientos o barra de herramientas.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UiContentItem {
    /// Separador de aire `-` (1), `--` (2), `---` (3).
    Air { scale: AirScale, dashes: u8 },
    /// Etiqueta o texto visible (puede agrupar varias palabras separadas por espacios).
    Text(String),
    /// Widget o herramienta con sub-opciones opcionales: `Seleccion(Lazo, Varita)` o `Borrador`.
    Widget {
        label: String,
        options: Vec<String>,
        modifiers: Vec<UiModifier>,
    },
    /// Referencia directa a otro slot cardinal dentro de una línea.
    SlotRef(WindRoseSlot),
    /// Grupo delimitado por corchetes `[ ... ]`.
    Group(Vec<UiContentItem>),
}

/// Contenido estructurado de un slot cardinal (`[^]: ...`, `[v]: ...`, etc.).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct UiContent {
    pub raw: String,
    pub items: Vec<UiContentItem>,
    pub modifiers: Vec<UiModifier>,
}

impl UiContent {
    pub fn empty() -> Self {
        Self::default()
    }

    /// Extrae únicamente las etiquetas de texto / widgets en orden de aparición.
    pub fn labels(&self) -> Vec<String> {
        let mut out = Vec::new();
        for item in &self.items {
            match item {
                UiContentItem::Text(t) => out.push(t.clone()),
                UiContentItem::Widget { label, .. } if !label.is_empty() => out.push(label.clone()),
                UiContentItem::Group(inner) => {
                    for sub in inner {
                        match sub {
                            UiContentItem::Text(t) => out.push(t.clone()),
                            UiContentItem::Widget { label, .. } if !label.is_empty() => {
                                out.push(label.clone());
                            }
                            _ => {}
                        }
                    }
                }
                _ => {}
            }
        }
        out
    }

    /// Extrae la secuencia de guiones de aire (`1`, `2`, `3`) en orden de aparición.
    pub fn air_dashes(&self) -> Vec<u8> {
        self.items
            .iter()
            .filter_map(|item| match item {
                UiContentItem::Air { dashes, .. } => Some(*dashes),
                _ => None,
            })
            .collect()
    }
}

/// Layout espacial completo según la Rosa de los Vientos.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct WindRoseLayout {
    pub north: Option<UiContent>,
    pub north_sub: Option<UiContent>,
    pub west: Option<UiContent>,
    pub west_total: Option<UiContent>,
    pub center: Option<UiContent>,
    pub east: Option<UiContent>,
    pub south: Option<UiContent>,
    pub declared_slots: Vec<WindRoseSlot>,
}

impl WindRoseLayout {
    pub fn get_slot(&self, slot: WindRoseSlot) -> Option<&UiContent> {
        match slot {
            WindRoseSlot::North => self.north.as_ref(),
            WindRoseSlot::NorthSub => self.north_sub.as_ref(),
            WindRoseSlot::West => self.west.as_ref(),
            WindRoseSlot::WestTotal => self.west_total.as_ref(),
            WindRoseSlot::Center => self.center.as_ref(),
            WindRoseSlot::East => self.east.as_ref(),
            WindRoseSlot::South => self.south.as_ref(),
        }
    }

    pub fn set_slot(&mut self, slot: WindRoseSlot, content: UiContent) {
        if !self.declared_slots.contains(&slot) {
            self.declared_slots.push(slot);
        }
        match slot {
            WindRoseSlot::North => self.north = Some(content),
            WindRoseSlot::NorthSub => self.north_sub = Some(content),
            WindRoseSlot::West => self.west = Some(content),
            WindRoseSlot::WestTotal => self.west_total = Some(content),
            WindRoseSlot::Center => self.center = Some(content),
            WindRoseSlot::East => self.east = Some(content),
            WindRoseSlot::South => self.south = Some(content),
        }
    }

    pub fn ensure_slot_declared(&mut self, slot: WindRoseSlot) {
        if !self.declared_slots.contains(&slot) {
            self.declared_slots.push(slot);
        }
        if self.get_slot(slot).is_none() {
            self.set_slot(slot, UiContent::empty());
        }
    }
}

/// Orientación de un glifo de layout (`•|` o `•-`) dentro de un bloque `Ui:`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UiGlyphOrientation {
    Vertical,
    Horizontal,
}

/// Declaración `•|2: ...` o `•-: ...` dentro de una sección UI.
#[derive(Debug, Clone, PartialEq)]
pub struct UiGlyphLayout {
    pub orientation: UiGlyphOrientation,
    pub columns: Option<u8>,
    pub items: Vec<UiContentItem>,
    pub modifiers: Vec<UiModifier>,
}

/// Tema visual (estructura base reservada para Fase B).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct KokoTheme {
    pub essence: Option<String>,
    pub background: Option<String>,
    pub primary: Option<String>,
    pub accent: Option<String>,
    pub tokens: Vec<(String, String)>,
}

/// Mutación responsiva de anclaje cardinal: `[<|T] > móvil > [v] ~aire:8`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResponsiveMutation {
    pub source_slot: WindRoseSlot,
    pub condition: String,
    pub target_slot: WindRoseSlot,
    pub modifiers: Vec<UiModifier>,
}

/// Referencia cruzada de UI entre secciones o archivos maestros.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UiReference {
    pub target: String,
    pub section: Option<String>,
}

/// Sección declarativa `Ui:<Nombre>` (bloque Sintonía) dentro de un `.koko`.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct KokoUiSection {
    pub name: String,
    pub window_controls: Option<String>,
    pub wind_rose: WindRoseLayout,
    pub air_scale: Option<AirScale>,
    pub vibe: Option<VibeTokens>,
    pub align: Option<UiAlign>,
    pub typography_scale: Option<UiTypographyScale>,
    pub grid: Option<UiGridSpec>,
    pub focus: Option<String>,
    pub active: Option<bool>,
    pub modifiers: Vec<UiModifier>,
    pub glyph_layouts: Vec<UiGlyphLayout>,
    pub map_sections: Vec<LayoutSection>,
    pub responsive: Vec<ResponsiveMutation>,
    pub children: Vec<KokoUiSection>,
}

/// Árbol completo de UI extraído de los bloques Sintonía (`Ui:`) de una `Rima`.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct KokoUiTree {
    pub sections: Vec<KokoUiSection>,
    pub theme: Option<KokoTheme>,
    pub responsive: Vec<ResponsiveMutation>,
    pub references: Vec<UiReference>,
}

impl KokoUiTree {
    pub fn from_sections(sections: Vec<KokoUiSection>) -> Self {
        let mut responsive = Vec::new();
        let mut theme: Option<KokoTheme> = None;
        for sec in &sections {
            responsive.extend(sec.responsive.clone());
            if let (None, Some(vibe)) = (&theme, &sec.vibe) {
                theme = Some(KokoTheme {
                    essence: Some(vibe.name.clone()),
                    background: Some(vibe.bg.clone()),
                    primary: Some(vibe.primary.clone()),
                    accent: Some(vibe.accent.clone()),
                    tokens: vec![
                        ("text".to_string(), vibe.text.clone()),
                        ("radius".to_string(), vibe.radius.to_string()),
                        ("blur".to_string(), vibe.blur.to_string()),
                        ("typography".to_string(), vibe.typography.clone()),
                    ],
                });
            }
        }
        Self {
            sections,
            theme,
            responsive,
            references: Vec::new(),
        }
    }
}
