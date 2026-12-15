//! Módulo `ui_tokens`: Tokens de Vibes y modificadores críticos de Ayni (Fase B).

/// Nombres canónicos de las 4 Vibes oficiales de Ayni.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum VibeName {
    Amatista,
    Cosmica,
    Bosque,
    Fenix,
}

/// Objeto de tokens visuales asociado a una Vibe (`~Amatista`, `~Cósmica`, `~Bosque`, `~Fénix`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VibeTokens {
    pub name: String,
    pub bg: String,
    pub primary: String,
    pub accent: String,
    pub text: String,
    pub radius: u16,
    pub blur: u16,
    pub typography: String,
}

impl VibeTokens {
    pub fn preset(vibe: VibeName) -> Self {
        match vibe {
            VibeName::Amatista => Self {
                name: "Amatista".to_string(),
                bg: "#1d1d1b".to_string(),
                primary: "#af9aca".to_string(),
                accent: "#e94e5a".to_string(),
                text: "#e3e0d2".to_string(),
                radius: 8,
                blur: 12,
                typography: "Inter".to_string(),
            },
            VibeName::Cosmica => Self {
                name: "Cósmica".to_string(),
                bg: "#0a0a0f".to_string(),
                primary: "#b8b8d4".to_string(),
                accent: "#ffffff".to_string(),
                text: "#e3e0d2".to_string(),
                radius: 12,
                blur: 16,
                typography: "Inter".to_string(),
            },
            VibeName::Bosque => Self {
                name: "Bosque".to_string(),
                bg: "#1a2e1a".to_string(),
                primary: "#7fa87f".to_string(),
                accent: "#a8d5a8".to_string(),
                text: "#e3e0d2".to_string(),
                radius: 4,
                blur: 8,
                typography: "IBM Plex Mono".to_string(),
            },
            VibeName::Fenix => Self {
                name: "Fénix".to_string(),
                bg: "#2e1a1a".to_string(),
                primary: "#f59e0b".to_string(),
                accent: "#e94e5a".to_string(),
                text: "#fef3c7".to_string(),
                radius: 16,
                blur: 12,
                typography: "Playfair Display".to_string(),
            },
        }
    }
}

/// Resuelve el nombre de una Vibe (`~Amatista`, `~Cósmica`, `~Bosque`, `~Fénix`, con o sin tilde).
pub fn resolve_vibe_tokens(key: &str) -> Option<VibeTokens> {
    let normalized = key.trim().to_lowercase();
    match normalized.as_str() {
        "amatista" => Some(VibeTokens::preset(VibeName::Amatista)),
        "cósmica" | "cosmica" => Some(VibeTokens::preset(VibeName::Cosmica)),
        "bosque" => Some(VibeTokens::preset(VibeName::Bosque)),
        "fénix" | "fenix" => Some(VibeTokens::preset(VibeName::Fenix)),
        _ => None,
    }
}

/// Devuelve los 4 presets oficiales de Vibes de Ayni.
pub fn all_vibe_tokens() -> [VibeTokens; 4] {
    [
        VibeTokens::preset(VibeName::Amatista),
        VibeTokens::preset(VibeName::Cosmica),
        VibeTokens::preset(VibeName::Bosque),
        VibeTokens::preset(VibeName::Fenix),
    ]
}

/// Modificador crítico `~alinear:...`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UiAlign {
    Centro,
    Izquierda,
    Derecha,
    SpaceBetween,
    SpaceAround,
}

impl UiAlign {
    pub fn as_str(self) -> &'static str {
        match self {
            UiAlign::Centro => "Centro",
            UiAlign::Izquierda => "Izquierda",
            UiAlign::Derecha => "Derecha",
            UiAlign::SpaceBetween => "SpaceBetween",
            UiAlign::SpaceAround => "SpaceAround",
        }
    }
}

pub fn parse_ui_align(value: &str) -> Option<UiAlign> {
    match value.trim().to_lowercase().as_str() {
        "centro" | "center" => Some(UiAlign::Centro),
        "izquierda" | "left" | "start" => Some(UiAlign::Izquierda),
        "derecha" | "right" | "end" => Some(UiAlign::Derecha),
        "space-between" | "space_between" | "between" => Some(UiAlign::SpaceBetween),
        "space-around" | "space_around" | "around" => Some(UiAlign::SpaceAround),
        _ => None,
    }
}

/// Escala tipográfica declarativa `~tipo:...`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UiTypographyScale {
    H1,
    H2,
    H3,
    Display,
    Cuerpo,
    Caption,
}

impl UiTypographyScale {
    pub fn as_str(self) -> &'static str {
        match self {
            UiTypographyScale::H1 => "H1",
            UiTypographyScale::H2 => "H2",
            UiTypographyScale::H3 => "H3",
            UiTypographyScale::Display => "Display",
            UiTypographyScale::Cuerpo => "Cuerpo",
            UiTypographyScale::Caption => "Caption",
        }
    }
}

pub fn parse_ui_typography_scale(value: &str) -> Option<UiTypographyScale> {
    match value.trim().to_lowercase().as_str() {
        "h1" => Some(UiTypographyScale::H1),
        "h2" => Some(UiTypographyScale::H2),
        "h3" => Some(UiTypographyScale::H3),
        "display" => Some(UiTypographyScale::Display),
        "cuerpo" | "body" => Some(UiTypographyScale::Cuerpo),
        "caption" => Some(UiTypographyScale::Caption),
        _ => None,
    }
}

/// Especificación declarativa de grilla `~grid:[NxM]` o `~grid:auto-fit`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UiGridSpec {
    Matrix { columns: u16, rows: u16 },
    AutoFit,
}

pub fn parse_ui_grid_spec(value: &str) -> Option<UiGridSpec> {
    let stripped = value
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim()
        .to_lowercase();

    if stripped == "auto-fit" || stripped == "autofit" || stripped == "auto_fit" {
        return Some(UiGridSpec::AutoFit);
    }

    let compact: String = stripped.chars().filter(|c| !c.is_whitespace()).collect();
    let (lhs, rhs) = compact.split_once('x')?;
    let columns = lhs.parse::<u16>().ok()?;
    let rows = rhs.parse::<u16>().ok()?;
    if columns == 0 || rows == 0 {
        return None;
    }
    Some(UiGridSpec::Matrix { columns, rows })
}

pub fn parse_ui_bool(value: &str) -> Option<bool> {
    match value.trim().to_lowercase().as_str() {
        "true" | "activo" | "si" | "sí" | "1" => Some(true),
        "false" | "inactivo" | "no" | "0" => Some(false),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_all_four_vibes_resolve_with_exact_tokens() {
        let amatista = resolve_vibe_tokens("Amatista").unwrap();
        assert_eq!(amatista.bg, "#1d1d1b");
        assert_eq!(amatista.primary, "#af9aca");
        assert_eq!(amatista.accent, "#e94e5a");
        assert_eq!(amatista.text, "#e3e0d2");
        assert_eq!(amatista.radius, 8);
        assert_eq!(amatista.blur, 12);
        assert_eq!(amatista.typography, "Inter");

        let cosmica = resolve_vibe_tokens("Cósmica").unwrap();
        assert_eq!(cosmica, resolve_vibe_tokens("cosmica").unwrap());
        assert_eq!(cosmica.bg, "#0a0a0f");
        assert_eq!(cosmica.primary, "#b8b8d4");
        assert_eq!(cosmica.accent, "#ffffff");
        assert_eq!(cosmica.radius, 12);
        assert_eq!(cosmica.blur, 16);

        let bosque = resolve_vibe_tokens("Bosque").unwrap();
        assert_eq!(bosque.bg, "#1a2e1a");
        assert_eq!(bosque.primary, "#7fa87f");
        assert_eq!(bosque.accent, "#a8d5a8");
        assert_eq!(bosque.radius, 4);
        assert_eq!(bosque.blur, 8);
        assert_eq!(bosque.typography, "IBM Plex Mono");

        let fenix = resolve_vibe_tokens("Fénix").unwrap();
        assert_eq!(fenix, resolve_vibe_tokens("fenix").unwrap());
        assert_eq!(fenix.bg, "#2e1a1a");
        assert_eq!(fenix.primary, "#f59e0b");
        assert_eq!(fenix.accent, "#e94e5a");
        assert_eq!(fenix.text, "#fef3c7");
        assert_eq!(fenix.radius, 16);
        assert_eq!(fenix.blur, 12);
        assert_eq!(fenix.typography, "Playfair Display");
    }

    #[test]
    fn test_critical_modifiers_parse() {
        assert_eq!(parse_ui_align("centro"), Some(UiAlign::Centro));
        assert_eq!(parse_ui_align("space-between"), Some(UiAlign::SpaceBetween));
        assert_eq!(parse_ui_typography_scale("h1"), Some(UiTypographyScale::H1));
        assert_eq!(
            parse_ui_typography_scale("display"),
            Some(UiTypographyScale::Display)
        );
        assert_eq!(
            parse_ui_grid_spec("[3x3]"),
            Some(UiGridSpec::Matrix {
                columns: 3,
                rows: 3
            })
        );
        assert_eq!(parse_ui_grid_spec("auto-fit"), Some(UiGridSpec::AutoFit));
        assert_eq!(parse_ui_bool("true"), Some(true));
        assert_eq!(parse_ui_bool("false"), Some(false));
    }
}
