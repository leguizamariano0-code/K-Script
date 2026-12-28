//! Módulo `nav_ast`: Árbol de Sintaxis Abstracta para Navegación Fractal (v3.2.a).
//!
//! Define el bloque `NODO:` que declara un árbol de conocimiento jerárquico
//! con posición espacial `(x, y, zoom)`, icono, descripción accesible,
//! contenido asociado y flag de edición.

/// Árbol de nodos navegables espacialmente (`EvaluationResult.nav_tree`).
#[derive(Debug, Clone, PartialEq, Default)]
pub struct KokoNavTree {
    pub nodes: Vec<NavNode>,
    pub root_node: Option<String>,
}

/// Nodo individual dentro de un árbol de navegación fractal (`NODO:`).
#[derive(Debug, Clone, PartialEq)]
pub struct NavNode {
    pub id: String,
    pub padre: Option<String>,
    pub posicion: NavPosition,
    pub icono: Option<String>,
    pub descripcion: Option<String>,
    pub contenido: Option<NavContent>,
    pub hijos: Vec<String>,
    pub editable: bool,
}

impl NavNode {
    pub fn new(id: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            padre: None,
            posicion: NavPosition::default(),
            icono: None,
            descripcion: None,
            contenido: None,
            hijos: Vec::new(),
            editable: true,
        }
    }
}

/// Coordenadas espaciales y nivel de zoom de un nodo (`[x, y, zoom]`).
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct NavPosition {
    pub x: f64,
    pub y: f64,
    pub zoom: f64,
}

/// Contenido asociado a un nodo navegable.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NavContent {
    Texto(String),
    Residuo(String),
    Modulo(String),
    Vacio,
}
