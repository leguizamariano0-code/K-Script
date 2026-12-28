//! Módulo `evaluator`: ejecuta un AST `Rima` produciendo un estado 8D + diagnósticos.
//!
//! Responsabilidades:
//! - Procesar las 5 capas .koko v2.0 (cabecera, topología, causal, resonancia, residuo).
//! - Ejecutar commands K-Script aplicando el metadata de `KScriptDictionary`.
//! - Validar invariantes constitucionales (`Etica >= 0.85`, `‖x₄‖ < 0.999`).
//! - Emitir `EvaluationResult` con el estado final + historia.

use crate::kscript::ast::*;
use crate::kscript::dictionary::KScriptDictionary;
use crate::kscript::nav_ast::{KokoNavTree, NavContent, NavNode};
use crate::kscript::parser::Parser;
use crate::kscript::ui_ast::{KokoUiSection, KokoUiTree};
use fips204::ml_dsa_44::{self, PK_LEN, SIG_LEN};
use fips204::traits::{SerDes, Verifier};
use std::collections::{HashMap, HashSet};
use std::fmt;

// ============================================================================
// VALORES
// ============================================================================

#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Null,
    Bool(bool),
    Integer(i64),
    Number(f64),
    String(String),
    Vector8([f64; 8]),
    Array(Vec<Value>),
    /// Marcador de efecto (visualización, audio, persistencia).
    Effect {
        kind: String,
        payload: String,
    },
}

// ============================================================================
// ERRORES
// ============================================================================

#[derive(Debug, Clone, PartialEq)]
pub enum EvalError {
    InvariantViolation {
        name: String,
        expected: String,
        actual: f64,
    },
    PoincareViolation {
        norm: f64,
    },
    EthicsFloorViolation {
        floor: f64,
        actual: f64,
    },
    WeightsInvalid(String),
    ManifestMismatch {
        expected: String,
        actual: Option<String>,
    },
    MagicBytesMismatch {
        tipo: String,
    },
    InvalidCompression(String),
    InvalidSignature(String),
    ReferenceNotFound {
        archivo: String,
    },
    InsufficientResources {
        required: String,
        available: String,
    },
    IndexModuleNotFound {
        name: String,
    },
    IndexHashMismatch {
        name: String,
        expected: String,
        actual: String,
    },
    IndexDependencyNotFound {
        module: String,
        dep: String,
    },
    IndexCycleDetected {
        module: String,
    },
    CapabilityDenied {
        module: String,
        capability: String,
    },
    CallNotAllowed {
        module: String,
        action: String,
    },
    ExplicitlyForbidden {
        module: String,
        action: String,
    },
    TelemetryRequired {
        modulo: String,
        action: String,
    },
    TelemetryViolation {
        modulo: String,
        dato: String,
        destino: String,
        motivo: String,
    },
    NavDuplicateNode {
        id: String,
    },
    NavParentNotFound {
        node: String,
        parent: String,
    },
    NavChildNotFound {
        node: String,
        child: String,
    },
    NavCycleDetected {
        node: String,
    },
    NavReferenceNotFound {
        node: String,
        kind: String,
        target: String,
    },
    NotImplemented {
        verb: String,
        subject: String,
    },
    UnknownVerb(String),
    Other(String),
}

impl fmt::Display for EvalError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            EvalError::InvariantViolation {
                name,
                expected,
                actual,
            } => write!(
                f,
                "invariante '{}' violado: esperado {}, obtenido {}",
                name, expected, actual
            ),
            EvalError::PoincareViolation { norm } => {
                write!(f, "norma de Poincaré {:.4} excede el límite 0.999", norm)
            }
            EvalError::EthicsFloorViolation { floor, actual } => {
                write!(f, "piso ético {:.2} violado (actual: {:.2})", floor, actual)
            }
            EvalError::WeightsInvalid(s) => write!(f, "pesos inválidos: {}", s),
            EvalError::ManifestMismatch { expected, actual } => match actual {
                Some(act) => write!(
                    f,
                    "inconsistencia de seguridad: MANIFIESTO declara Tipo[\"{}\"] pero RESIDUO tiene Tipo[\"{}\"]",
                    expected, act
                ),
                None => write!(
                    f,
                    "inconsistencia de seguridad: MANIFIESTO declara Tipo[\"{}\"] pero RESIDUO no declara Tipo",
                    expected
                ),
            },
            EvalError::MagicBytesMismatch { tipo } => write!(
                f,
                "Magic Bytes mismatch: el archivo no es un {} válido",
                tipo
            ),
            EvalError::InvalidCompression(reason) => {
                write!(f, "Compresión inválida: {}", reason)
            }
            EvalError::InvalidSignature(reason) => {
                write!(f, "Archivo adulterado o firma inválida ({})", reason)
            }
            EvalError::ReferenceNotFound { archivo } => {
                write!(f, "referencia a Design System no encontrada: '{}'", archivo)
            }
            EvalError::InsufficientResources {
                required,
                available,
            } => write!(
                f,
                "Recursos insuficientes: el archivo requiere {}, el dispositivo tiene {}",
                required, available
            ),
            EvalError::IndexModuleNotFound { name } => write!(
                f,
                "módulo '{}' declarado en INDICE no existe en el archivo",
                name
            ),
            EvalError::IndexHashMismatch {
                name,
                expected,
                actual,
            } => write!(
                f,
                "hash BLAKE3 de módulo '{}' no coincide con INDICE (esperado {}, obtenido {})",
                name, expected, actual
            ),
            EvalError::IndexDependencyNotFound { module, dep } => write!(
                f,
                "dependencia '{}' del módulo '{}' en INDICE no existe",
                dep, module
            ),
            EvalError::IndexCycleDetected { module } => write!(
                f,
                "ciclo detectado en grafo de dependencias INDICE en módulo '{}'",
                module
            ),
            EvalError::CapabilityDenied { module, capability } => write!(
                f,
                "capacidad '{}' denegada para el módulo '{}'",
                capability, module
            ),
            EvalError::CallNotAllowed { module, action } => write!(
                f,
                "llamada '{}' no permitida para el módulo '{}' (ausente en PUEDE_LLAMAR)",
                action, module
            ),
            EvalError::ExplicitlyForbidden { module, action } => write!(
                f,
                "llamada '{}' explícitamente prohibida para el módulo '{}' (NO_PUEDE_LLAMAR)",
                action, module
            ),
            EvalError::TelemetryRequired { modulo, action } => write!(
                f,
                "red bloqueada para módulo '{}': el archivo no declara bloque TELEMETRIA para '{}'",
                modulo, action
            ),
            EvalError::TelemetryViolation {
                modulo,
                dato,
                destino,
                motivo,
            } => write!(
                f,
                "violación de telemetría en '{}': dato '{}' -> '{}' ({})",
                modulo, dato, destino, motivo
            ),
            EvalError::NavDuplicateNode { id } => {
                write!(f, "nodo de navegación duplicado: '{}'", id)
            }
            EvalError::NavParentNotFound { node, parent } => write!(
                f,
                "nodo padre '{}' referenciado por '{}' no existe",
                parent, node
            ),
            EvalError::NavChildNotFound { node, child } => write!(
                f,
                "nodo hijo '{}' declarado por '{}' no existe",
                child, node
            ),
            EvalError::NavCycleDetected { node } => write!(
                f,
                "ciclo detectado en árbol de navegación NODO en '{}'",
                node
            ),
            EvalError::NavReferenceNotFound { node, kind, target } => write!(
                f,
                "referencia {} '{}' en NODO '{}' no existe",
                kind, target, node
            ),
            EvalError::NotImplemented { verb, subject } => write!(
                f,
                "verbo '{}' sobre sujeto '{}' no implementado en MVP",
                verb, subject
            ),
            EvalError::UnknownVerb(v) => write!(f, "verbo desconocido: '{}'", v),
            EvalError::Other(s) => write!(f, "{}", s),
        }
    }
}

impl std::error::Error for EvalError {}

// ============================================================================
// CONTEXTO DE EJECUCIÓN
// ============================================================================

const DEFAULT_MASTER_BRAND_KOKO: &str = r##"RIMA: MasterBrand_DesignSystem
VERSION: "2.0.0-design-system";
AUTOR: "Mariano_Leguiza";
MANIFIESTO: Tipo["design-system"] | Descripcion["Sistema de Diseño Maestro Koko (Paleta, Fuente, Boton_Pastilla, Fondo_Glass)"] | Icono["layers"] | Formato["koko-ds"];
INVARIANT: Etica >= 0.85;
INVARIANT: Incertidumbre <= 0.50;
FRECUENCIAS: 0.174 | 0.285 | 0.396 | 0.417 | 0.432 | 0.528 | 0.639 | 0.741 | 0.852 | 0.963;
TOPOLOGICOS: Paleta["#af9aca"] | Fuente["Inter"] | Boton_Pastilla["border-radius: 9999px; background: #af9aca; color: #ffffff; padding: 8px 18px; font-weight: 700"] | Fondo_Glass["background: rgba(255, 255, 255, 0.85); backdrop-filter: blur(12px); border: 1px solid rgba(175, 154, 202, 0.40)"];
RESONANCIA: Vector[0.4500, 0.2000, 0.5000, 0.2500, 0.9600, 0.4000, 0.5280, 0.0600];
PESOS: Topologicos[0.50] | Causales[0.00] | Resonancia[0.50] | Interferencia[0.00];
"##;

#[derive(Debug, Clone)]
pub struct SnapshotRecord {
    pub label: Option<String>,
    pub state: [f64; 8],
    pub topology: HashMap<String, Parametro>,
    pub referencia: Option<ReferenciaResult>,
    pub referencias: Vec<ReferenciaResult>,
}

#[derive(Debug, Clone)]
pub struct ExecutionContext {
    /// Estado semántico actual [c, t, s, ch, et, en, res, inc].
    pub state: [f64; 8],
    /// Invariantes declarados en Capa 0.
    pub invariants: Vec<InvariantExpr>,
    /// Frecuencias Solfeggio declaradas en Capa 0.
    pub frequencies: Vec<f64>,
    /// Bloque de pesos (Capa 4 / PESOS).
    pub weights: Option<WeightsBlock>,
    /// Capa 1: invariantes topológicos.
    pub topology: HashMap<String, Parametro>,
    /// Referencia activa de Design System y pila de snapshots para rollback.
    pub referencia: Option<ReferenciaResult>,
    pub referencias: Vec<ReferenciaResult>,
    pub snapshots: Vec<SnapshotRecord>,
    pub references_registry: HashMap<String, String>,
    pub visited_refs: HashSet<String>,
    /// Variables locales (para pipelines, @last, etc.).
    pub variables: HashMap<String, Value>,
    /// Secciones de layout resueltas desde `🗺️[...]` o `•|` / `•-`.
    pub layout: Vec<LayoutSection>,
    /// Secciones UI declarativas (`Ui:<Nombre>`) de Fase A.
    pub ui_sections: Vec<KokoUiSection>,
    /// Nodos declarativos de Navegación Fractal (`NODO:`) de Fase 3.2.a.
    pub nav_nodes: Vec<NavNode>,
    /// Árbol validado de Navegación Fractal.
    pub nav_tree: Option<KokoNavTree>,
    /// Manifiesto semántico opcional en Capa 0.
    pub manifiesto: Option<Manifiesto>,
    /// Índice Merkle DAG de módulos leído en Capa 0 (`INDICE:`).
    pub indice: IndexBlock,
    /// Historial de seeds aplicados en el archivo (`HISTORIAL:`).
    pub historial: Option<HistorialBlock>,
    /// Presupuesto de recursos declarado en Capa 0 (`RECURSOS:`).
    pub recursos_declarados: Option<RecursosBlock>,
    /// Capacidades declaradas del dispositivo/runtime para validar `RECURSOS:`.
    pub runtime_capabilities: RuntimeCapabilities,
    /// Capas de composición gráfica (COMPOSICION).
    pub composicion: Vec<CapaItem>,
    /// Módulos independientes con Lazy Loading y Sandbox (MODULOS / MODULO).
    pub modulos: Vec<ModuloItem>,
    /// Llamadas declarativas entre módulos (`LLAMAR:`) registradas para validación E.2.
    pub module_calls: Vec<ModuleCallExpr>,
    /// Bloque declarativo de telemetría en Capa 0 (`TELEMETRIA:`).
    pub telemetria: Option<TelemetriaBlock>,
    /// Historial de intentos permitidos y bloqueados de telemetría.
    pub historial_telemetria: Vec<TelemetriaLogEntry>,
    /// Bloque FIRMA estructurado en Capa 0.
    pub firma: Option<FirmaBlock>,
    pub firma_count: usize,
    pub firma_verificada: bool,
    /// Data URL renderizable decodificada desde Capa 4 (`RESIDUO`).
    pub residuo_renderizable: Option<String>,
    /// Data URL de audio decodificada desde Capa 4 (`RESIDUO`).
    pub residuo_audio: Option<String>,
    /// Data URL de modelo 3D (GLB/glTF/OBJ) decodificada desde Capa 4 (`RESIDUO`).
    pub residuo_3d: Option<String>,
    /// Caption/alt-text semántico opcional del residuo en Capa 4 (v3.1 AI-friendly).
    pub residuo_caption: Option<String>,
    /// Lista estructurada de residuos multimedia decodificados con sus captions opcionales.
    pub residuo_items: Vec<ResiduoItem>,
    /// Identificadores declarados en `RESIDUO:` (`Id[...]` o `Nombre[...]`) para validar referencias `NODO:`.
    pub residuo_ids: HashSet<String>,
    /// Si se ejecutó algún bloque RESIDUO, qué Tipo declaró y sus bytes decodificados.
    pub has_residue: bool,
    pub residue_tipo: Option<String>,
    pub residue_bytes: Option<Vec<u8>>,
    pub residue_decode_failed: bool,
    /// Estadísticas si el residuo fue descomprimido con gzip.
    pub compression_stats: Option<CompressionStats>,
    /// Resultado del último statement.
    pub last_result: Value,
    /// Historia de ejecución (para debug y tests).
    pub history: Vec<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CompressionStats {
    pub codificacion: String,
    pub compressed_bytes: usize,
    pub decompressed_bytes: usize,
    pub ratio_pct: f64,
}

/// Capacidades declaradas del dispositivo / runtime para validar presupuestos `RECURSOS:`.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct RuntimeCapabilities {
    pub max_memory_bytes: Option<u64>,
    pub max_memory_label: Option<String>,
    pub max_gpu_bytes: Option<u64>,
    pub max_gpu_label: Option<String>,
    pub max_cpu_percent: Option<f64>,
}

impl RuntimeCapabilities {
    pub fn with_max_memory(mut self, label: impl Into<String>) -> Self {
        let raw = label.into();
        if let Some(bytes) = parse_memory_budget_bytes(&raw) {
            self.max_memory_bytes = Some(bytes);
            self.max_memory_label = Some(raw.trim().to_string());
        }
        self
    }

    pub fn with_max_memory_bytes(mut self, bytes: u64) -> Self {
        self.max_memory_bytes = Some(bytes);
        self.max_memory_label = Some(format_bytes_human(bytes));
        self
    }

    pub fn with_max_gpu(mut self, label: impl Into<String>) -> Self {
        let raw = label.into();
        if let Some(bytes) = parse_memory_budget_bytes(&raw) {
            self.max_gpu_bytes = Some(bytes);
            self.max_gpu_label = Some(raw.trim().to_string());
        }
        self
    }

    pub fn with_max_cpu_percent(mut self, pct: f64) -> Self {
        self.max_cpu_percent = Some(pct);
        self
    }
}

impl ExecutionContext {
    pub fn new() -> Self {
        let mut references_registry = HashMap::new();
        references_registry.insert(
            "ayni_master_brand.koko".to_string(),
            DEFAULT_MASTER_BRAND_KOKO.to_string(),
        );
        references_registry.insert(
            "master_brand.koko".to_string(),
            DEFAULT_MASTER_BRAND_KOKO.to_string(),
        );
        references_registry.insert(
            "mi_marca.koko".to_string(),
            DEFAULT_MASTER_BRAND_KOKO.to_string(),
        );

        Self {
            // Estado por defecto: cero, salvo ética que arranca en el piso 0.85
            state: [0.0, 0.0, 0.0, 0.0, 0.85, 0.0, 0.5, 0.0],
            invariants: Vec::new(),
            frequencies: vec![
                0.174, 0.285, 0.396, 0.417, 0.432, 0.528, 0.639, 0.741, 0.852, 0.963,
            ],
            weights: None,
            topology: HashMap::new(),
            referencia: None,
            referencias: Vec::new(),
            snapshots: Vec::new(),
            references_registry,
            visited_refs: HashSet::new(),
            variables: HashMap::new(),
            layout: Vec::new(),
            ui_sections: Vec::new(),
            nav_nodes: Vec::new(),
            nav_tree: None,
            manifiesto: None,
            indice: IndexBlock::default(),
            historial: None,
            recursos_declarados: None,
            runtime_capabilities: RuntimeCapabilities::default(),
            composicion: Vec::new(),
            modulos: Vec::new(),
            module_calls: Vec::new(),
            telemetria: None,
            historial_telemetria: Vec::new(),
            firma: None,
            firma_count: 0,
            firma_verificada: false,
            residuo_renderizable: None,
            residuo_audio: None,
            residuo_3d: None,
            residuo_caption: None,
            residuo_items: Vec::new(),
            residuo_ids: HashSet::new(),
            has_residue: false,
            residue_tipo: None,
            residue_bytes: None,
            residue_decode_failed: false,
            compression_stats: None,
            last_result: Value::Null,
            history: Vec::new(),
        }
    }

    pub fn capture_snapshot(&mut self, label: Option<String>) {
        let topo_len = self.topology.len();
        self.snapshots.push(SnapshotRecord {
            label: label.clone(),
            state: self.state,
            topology: self.topology.clone(),
            referencia: self.referencia.clone(),
            referencias: self.referencias.clone(),
        });
        match label {
            Some(l) => self.log(format!(
                "SNAPSHOT ({}): estado 8D y {} topológicos guardados",
                l, topo_len
            )),
            None => self.log(format!(
                "SNAPSHOT: estado 8D y {} topológicos guardados",
                topo_len
            )),
        }
    }

    pub fn rollback(&mut self) -> bool {
        let Some(snap) = self.snapshots.pop() else {
            return false;
        };
        self.state = snap.state;
        self.topology = snap.topology;
        self.referencia = snap.referencia;
        self.referencias = snap.referencias;
        let suffix = snap
            .label
            .map(|l| format!(" desde '{}'", l))
            .unwrap_or_default();
        self.log(format!(
            "rollback: estado 8D y {} topológicos restaurados{}",
            self.topology.len(),
            suffix
        ));
        true
    }

    fn resolve_reference_source(&self, archivo: &str) -> Option<String> {
        let trimmed = archivo.trim();
        let stripped = trimmed.trim_start_matches("./").trim_start_matches('/');
        let base = stripped.rsplit(['/', '\\']).next().unwrap_or(stripped);

        for cand in [trimmed, stripped, base] {
            if let Some(found) = self.references_registry.get(cand) {
                return Some(found.clone());
            }
        }
        let cands_lower = [
            trimmed.to_lowercase(),
            stripped.to_lowercase(),
            base.to_lowercase(),
        ];
        for (k, v) in &self.references_registry {
            let kl = k.to_lowercase();
            let kb = k.rsplit(['/', '\\']).next().unwrap_or(k).to_lowercase();
            if cands_lower.contains(&kl) || cands_lower.contains(&kb) {
                return Some(v.clone());
            }
        }
        None
    }

    fn log(&mut self, msg: impl Into<String>) {
        self.history.push(msg.into());
    }

    fn project_onto_disk(&mut self) {
        const POINCARE_LIMIT: f64 = 0.999;
        // Radio de seguridad estricto < 0.999 para evitar falsos positivos por redondeo IEEE-754 en f64
        const POINCARE_SAFE_RADIUS: f64 = 0.998999;
        let norm = (self.state[0].powi(2)
            + self.state[1].powi(2)
            + self.state[2].powi(2)
            + self.state[3].powi(2))
        .sqrt();
        if norm >= POINCARE_LIMIT {
            let factor = POINCARE_SAFE_RADIUS / norm;
            for coord in self.state.iter_mut().take(4) {
                *coord *= factor;
            }
        }
    }

    fn enforce_ethics_floor(&mut self, floor: f64) {
        self.state[4] = self.state[4].max(floor);
    }
}

impl Default for ExecutionContext {
    fn default() -> Self {
        Self::new()
    }
}

pub fn rollback(ctx: &mut ExecutionContext) -> bool {
    ctx.rollback()
}

// ============================================================================
// RESULTADO
// ============================================================================

#[derive(Debug, Clone)]
pub struct EvaluationResult {
    pub final_state: [f64; 8],
    pub poincare_norm: f64,
    pub invariants_preserved: bool,
    pub topology: HashMap<String, Parametro>,
    pub weights: Option<WeightsBlock>,
    pub layout: Vec<LayoutSection>,
    pub ui_tree: Option<KokoUiTree>,
    pub nav_tree: Option<KokoNavTree>,
    pub manifiesto: Option<Manifiesto>,
    pub indice: IndexBlock,
    pub historial: Option<HistorialBlock>,
    pub recursos_declarados: Option<RecursosBlock>,
    pub composicion: Vec<CapaItem>,
    pub modulos: Vec<ModuloItem>,
    pub telemetria: Option<TelemetriaBlock>,
    pub historial_telemetria: Vec<TelemetriaLogEntry>,
    pub referencia: Option<ReferenciaResult>,
    pub referencias: Vec<ReferenciaResult>,
    pub snapshot_count: usize,
    pub can_rollback: bool,
    pub firma: Option<FirmaBlock>,
    pub firma_verificada: bool,
    pub residuo_renderizable: Option<String>,
    pub residuo_audio: Option<String>,
    pub residuo_3d: Option<String>,
    pub residuo_caption: Option<String>,
    pub residuo_items: Vec<ResiduoItem>,
    pub compression_stats: Option<CompressionStats>,
    pub last_value: Value,
    pub history: Vec<String>,
}

// ============================================================================
// EVALUADOR
// ============================================================================

pub struct Evaluator;

impl Evaluator {
    /// Punto de entrada: ejecuta un AST `Rima` completo.
    pub fn evaluate(rima: &Rima) -> Result<EvaluationResult, EvalError> {
        Self::evaluate_with_public_key(rima, None)
    }

    /// Ejecuta un AST `Rima` permitiendo pasar una llave pública ML-DSA-44 externa
    /// (útil cuando `FIRMA:` omite `PublicKey[...]`, o para fijar identidad de autor).
    pub fn evaluate_with_public_key(
        rima: &Rima,
        expected_public_key: Option<&[u8]>,
    ) -> Result<EvaluationResult, EvalError> {
        let ctx = Self::evaluate_to_context(rima, expected_public_key, None)?;
        Ok(Self::context_to_result(&ctx))
    }

    /// Ejecuta un AST `Rima` con un mapa explícito de archivos `.koko` referenciables.
    pub fn evaluate_with_references(
        rima: &Rima,
        expected_public_key: Option<&[u8]>,
        references: &HashMap<String, String>,
    ) -> Result<EvaluationResult, EvalError> {
        let ctx = Self::evaluate_to_context(rima, expected_public_key, Some(references))?;
        Ok(Self::context_to_result(&ctx))
    }

    /// Ejecuta un AST `Rima` validando presupuestos `RECURSOS:` contra capacidades del dispositivo.
    pub fn evaluate_with_capabilities(
        rima: &Rima,
        expected_public_key: Option<&[u8]>,
        references: Option<&HashMap<String, String>>,
        capabilities: RuntimeCapabilities,
    ) -> Result<EvaluationResult, EvalError> {
        let ctx = Self::evaluate_to_context_with_capabilities(
            rima,
            expected_public_key,
            references,
            capabilities,
        )?;
        Ok(Self::context_to_result(&ctx))
    }

    pub fn evaluate_to_context(
        rima: &Rima,
        expected_public_key: Option<&[u8]>,
        references: Option<&HashMap<String, String>>,
    ) -> Result<ExecutionContext, EvalError> {
        Self::evaluate_to_context_with_capabilities(
            rima,
            expected_public_key,
            references,
            RuntimeCapabilities::default(),
        )
    }

    pub fn evaluate_to_context_with_capabilities(
        rima: &Rima,
        expected_public_key: Option<&[u8]>,
        references: Option<&HashMap<String, String>>,
        capabilities: RuntimeCapabilities,
    ) -> Result<ExecutionContext, EvalError> {
        let mut ctx = ExecutionContext::new();
        ctx.runtime_capabilities = capabilities;
        if let Some(refs) = references {
            for (k, v) in refs {
                ctx.references_registry.insert(k.clone(), v.clone());
                if let Some(base) = k.rsplit(['/', '\\']).next() {
                    ctx.references_registry.insert(base.to_string(), v.clone());
                }
            }
        }

        // Fase 0: leer INDICE primero (Merkle DAG) antes de ejecutar el resto
        for stmt in &rima.statements {
            if let StatementKind::Index(idx) = &stmt.node {
                ctx.indice.modules.extend(idx.modules.clone());
                ctx.log(format!("indice: {} módulos indexados", idx.modules.len()));
            }
        }

        // Fase 1: procesar statements declarativos y comandos
        for stmt in &rima.statements {
            Self::execute_statement(&mut ctx, stmt)?;
        }

        // Fase 2: validar presupuestos RECURSOS, INDICE, capacidades, invariantes, Manifiesto y FIRMA
        Self::validate_recursos(&ctx)?;
        Self::validate_indice(&ctx)?;
        Self::validate_nav_tree(&mut ctx)?;
        Self::validate_module_calls(&mut ctx)?;
        Self::validate_invariants(&ctx)?;
        Self::validate_manifiesto(&ctx)?;
        Self::validate_firma(rima, &mut ctx, expected_public_key)?;

        // Fase 3: validar piso ético global (0.85)
        if ctx.state[4] < 0.85 {
            return Err(EvalError::EthicsFloorViolation {
                floor: 0.85,
                actual: ctx.state[4],
            });
        }

        // Fase 4: validar norma de Poincaré
        let poincare_norm = (ctx.state[0].powi(2)
            + ctx.state[1].powi(2)
            + ctx.state[2].powi(2)
            + ctx.state[3].powi(2))
        .sqrt();
        if poincare_norm >= 0.999 {
            return Err(EvalError::PoincareViolation {
                norm: poincare_norm,
            });
        }

        Ok(ctx)
    }

    pub fn context_to_result(ctx: &ExecutionContext) -> EvaluationResult {
        let poincare_norm = (ctx.state[0].powi(2)
            + ctx.state[1].powi(2)
            + ctx.state[2].powi(2)
            + ctx.state[3].powi(2))
        .sqrt();
        EvaluationResult {
            final_state: ctx.state,
            poincare_norm,
            invariants_preserved: true,
            topology: ctx.topology.clone(),
            weights: ctx.weights.clone(),
            layout: ctx.layout.clone(),
            ui_tree: if ctx.ui_sections.is_empty() {
                None
            } else {
                Some(KokoUiTree::from_sections(ctx.ui_sections.clone()))
            },
            nav_tree: ctx.nav_tree.clone(),
            manifiesto: ctx.manifiesto.clone(),
            indice: ctx.indice.clone(),
            historial: ctx.historial.clone(),
            recursos_declarados: ctx.recursos_declarados.clone(),
            composicion: ctx.composicion.clone(),
            modulos: ctx.modulos.clone(),
            telemetria: ctx.telemetria.clone(),
            historial_telemetria: ctx.historial_telemetria.clone(),
            referencia: ctx.referencia.clone(),
            referencias: ctx.referencias.clone(),
            snapshot_count: ctx.snapshots.len(),
            can_rollback: !ctx.snapshots.is_empty(),
            firma: ctx.firma.clone(),
            firma_verificada: ctx.firma_verificada,
            residuo_renderizable: ctx.residuo_renderizable.clone(),
            residuo_audio: ctx.residuo_audio.clone(),
            residuo_3d: ctx.residuo_3d.clone(),
            residuo_caption: ctx.residuo_caption.clone(),
            residuo_items: ctx.residuo_items.clone(),
            compression_stats: ctx.compression_stats.clone(),
            last_value: ctx.last_result.clone(),
            history: ctx.history.clone(),
        }
    }

    pub fn rollback(ctx: &mut ExecutionContext) -> bool {
        ctx.rollback()
    }

    /// Verifica en runtime si `module_name` tiene permiso para ejecutar `action`
    /// y la capacidad `required_capability` dentro de un `ExecutionContext`.
    /// Si el módulo no declara restricciones (`!restringido`), pasa sin restricciones.
    pub fn authorize_module_action(
        ctx: &ExecutionContext,
        module_name: &str,
        required_capability: Option<&str>,
        action: &str,
    ) -> Result<(), EvalError> {
        authorize_module_policy(
            &ctx.modulos,
            &ctx.indice,
            module_name,
            required_capability,
            action,
        )
    }

    /// Verifica en runtime permisos y capacidades sobre un `EvaluationResult`.
    pub fn authorize_module_action_result(
        res: &EvaluationResult,
        module_name: &str,
        required_capability: Option<&str>,
        action: &str,
    ) -> Result<(), EvalError> {
        authorize_module_policy(
            &res.modulos,
            &res.indice,
            module_name,
            required_capability,
            action,
        )
    }

    // ---- Dispatcher ----

    fn execute_statement(ctx: &mut ExecutionContext, stmt: &Statement) -> Result<(), EvalError> {
        match &stmt.node {
            // ---- Capa 0 ----
            StatementKind::HeaderField { key, value } => {
                if key.eq_ignore_ascii_case("FIRMA") {
                    ctx.firma_count += 1;
                }
                ctx.variables
                    .insert(key.clone(), Self::param_to_value(value));
                ctx.log(format!("header {} = {:?}", key, value));
            }
            StatementKind::Firma(f) => {
                ctx.firma_count += 1;
                if ctx.firma.is_none() {
                    ctx.firma = Some(f.clone());
                }
                ctx.log(format!("firma declarada: {}", f.algoritmo));
            }
            StatementKind::Manifiesto(m) => {
                let target = ctx.manifiesto.get_or_insert_with(Manifiesto::default);
                if m.tipo.is_some() {
                    target.tipo = m.tipo.clone();
                }
                if m.descripcion.is_some() {
                    target.descripcion = m.descripcion.clone();
                }
                if m.icono.is_some() {
                    target.icono = m.icono.clone();
                }
                if m.formato.is_some() {
                    target.formato = m.formato.clone();
                }
                if m.codificacion.is_some() {
                    target.codificacion = m.codificacion.clone();
                }
                if let Some(ref v) = m.tipo {
                    ctx.variables
                        .insert("manifiesto_tipo".into(), Value::String(v.clone()));
                }
                if let Some(ref v) = m.descripcion {
                    ctx.variables
                        .insert("manifiesto_descripcion".into(), Value::String(v.clone()));
                }
                if let Some(ref v) = m.icono {
                    ctx.variables
                        .insert("manifiesto_icono".into(), Value::String(v.clone()));
                }
                if let Some(ref v) = m.formato {
                    ctx.variables
                        .insert("manifiesto_formato".into(), Value::String(v.clone()));
                }
                if let Some(ref v) = m.codificacion {
                    ctx.variables
                        .insert("manifiesto_codificacion".into(), Value::String(v.clone()));
                }
                ctx.log(format!(
                    "manifiesto: tipo={}",
                    m.tipo.as_deref().unwrap_or("none")
                ));
            }
            StatementKind::Index(_) => {
                // Ya indexado en Fase 0 antes de ejecutar los statements.
            }
            StatementKind::Historial(h) => {
                let target = ctx.historial.get_or_insert_with(HistorialBlock::default);
                target.seeds.extend(h.seeds.clone());
                target.seed_entries.extend(h.seed_entries.clone());
                ctx.log(format!(
                    "historial: {} seeds ({} aplicables)",
                    h.seeds.len(),
                    h.seed_entries.len()
                ));
            }
            StatementKind::Seed(seed) => {
                let target = ctx.historial.get_or_insert_with(HistorialBlock::default);
                let label = seed
                    .id
                    .clone()
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| seed.after_root.clone());
                if !label.is_empty() {
                    target.seeds.push(label);
                }
                target.seed_entries.push(seed.clone());
                ctx.log(format!(
                    "seed declarado: {}",
                    seed.id.as_deref().unwrap_or(&seed.after_root)
                ));
            }
            StatementKind::Recursos(r) => {
                let target = ctx
                    .recursos_declarados
                    .get_or_insert_with(RecursosBlock::default);
                if r.memoria_max.is_some() {
                    target.memoria_max = r.memoria_max.clone();
                }
                if r.gpu_max.is_some() {
                    target.gpu_max = r.gpu_max.clone();
                }
                if r.cpu_max.is_some() {
                    target.cpu_max = r.cpu_max.clone();
                }
                if let Some(ref v) = r.memoria_max {
                    ctx.variables
                        .insert("recursos_memoria_max".into(), Value::String(v.clone()));
                }
                if let Some(ref v) = r.gpu_max {
                    ctx.variables
                        .insert("recursos_gpu_max".into(), Value::String(v.clone()));
                }
                if let Some(ref v) = r.cpu_max {
                    ctx.variables
                        .insert("recursos_cpu_max".into(), Value::String(v.clone()));
                }
                ctx.log(format!(
                    "recursos: mem={}, gpu={}, cpu={}",
                    r.memoria_max.as_deref().unwrap_or("none"),
                    r.gpu_max.as_deref().unwrap_or("none"),
                    r.cpu_max.as_deref().unwrap_or("none")
                ));
            }
            StatementKind::Composicion(capas) => {
                ctx.composicion.extend(capas.clone());
                ctx.composicion.sort_by_key(|c| c.z);
                ctx.log(format!("composicion: {} capas", ctx.composicion.len()));
            }
            StatementKind::Modulos(mods) => {
                for m in mods {
                    let mut item = m.clone();
                    item.activo = !item.lazy;
                    if let Some(entry) = ctx.indice.modules.iter().find(|e| e.name == item.nombre) {
                        merge_unique_strings(&mut item.capacidades, &entry.capacidades);
                        merge_unique_strings(&mut item.puede_llamar, &entry.puede_llamar);
                        merge_unique_strings(&mut item.no_puede_llamar, &entry.no_puede_llamar);
                        if item.descripcion.is_none() {
                            item.descripcion = entry.descripcion.clone();
                        }
                    }
                    item.restringido = !item.capacidades.is_empty()
                        || !item.puede_llamar.is_empty()
                        || !item.no_puede_llamar.is_empty();
                    ctx.modulos.push(item);
                }
                ctx.modulos.sort_by_key(|m| m.z);
                let active_count = ctx.modulos.iter().filter(|m| m.activo).count();
                let lazy_count = ctx.modulos.len() - active_count;
                let sandbox_count = ctx.modulos.iter().filter(|m| m.sandbox).count();
                ctx.log(format!(
                    "modulos: {} módulos ({} activos, {} lazy, {} sandbox)",
                    ctx.modulos.len(),
                    active_count,
                    lazy_count,
                    sandbox_count
                ));
            }
            StatementKind::Telemetria(t) => {
                let target = ctx.telemetria.get_or_insert_with(TelemetriaBlock::default);
                if !t.proposito.trim().is_empty() {
                    target.proposito = t.proposito.clone();
                }
                if !t.frecuencia.trim().is_empty() {
                    target.frecuencia = t.frecuencia.clone();
                }
                if !t.retencion.trim().is_empty() {
                    target.retencion = t.retencion.clone();
                }
                if !t.consentimiento.trim().is_empty() {
                    target.consentimiento = t.consentimiento.clone();
                }
                for dest in &t.destinos {
                    if !target
                        .destinos
                        .iter()
                        .any(|d| d.url == dest.url && d.protocolo == dest.protocolo)
                    {
                        target.destinos.push(dest.clone());
                    }
                }
                for dato in &t.datos_permitidos {
                    if !target
                        .datos_permitidos
                        .iter()
                        .any(|d| d.nombre.eq_ignore_ascii_case(&dato.nombre))
                    {
                        target.datos_permitidos.push(dato.clone());
                    }
                }
                merge_unique_strings(&mut target.datos_prohibidos, &t.datos_prohibidos);
                target.whitelist = build_telemetria_whitelist(
                    &target.destinos,
                    &target.datos_permitidos,
                    &target.datos_prohibidos,
                );
                if !target.proposito.is_empty() {
                    ctx.variables.insert(
                        "telemetria_proposito".into(),
                        Value::String(target.proposito.clone()),
                    );
                }
                if !target.frecuencia.is_empty() {
                    ctx.variables.insert(
                        "telemetria_frecuencia".into(),
                        Value::String(target.frecuencia.clone()),
                    );
                }
                if !target.retencion.is_empty() {
                    ctx.variables.insert(
                        "telemetria_retencion".into(),
                        Value::String(target.retencion.clone()),
                    );
                }
                if !target.consentimiento.is_empty() {
                    ctx.variables.insert(
                        "telemetria_consentimiento".into(),
                        Value::String(target.consentimiento.clone()),
                    );
                }
                let dest_len = target.destinos.len();
                let datos_len = target.datos_permitidos.len();
                let whitelist_len = target.whitelist.len();
                ctx.log(format!(
                    "telemetria: {} destinos, {} datos permitidos, {} whitelist",
                    dest_len, datos_len, whitelist_len
                ));
            }
            StatementKind::Invariant(inv) => {
                ctx.invariants.push(inv.clone());
                ctx.log(format!(
                    "invariant {} {} {}",
                    inv.subject, inv.op, inv.value
                ));
                // Enforce ética como caso especial
                if inv.subject.eq_ignore_ascii_case("Etica") && inv.op == RelationalOp::Gte {
                    ctx.enforce_ethics_floor(inv.value);
                }
            }
            StatementKind::Frequencies(freqs) => {
                ctx.frequencies = freqs.clone();
                ctx.log(format!("frequencies: {} valores", freqs.len()));
            }

            // ---- Capa 1 ----
            StatementKind::Topology(items) => {
                for item in items {
                    ctx.topology.insert(item.key.clone(), item.value.clone());
                }
                ctx.log(format!("topology: {} items", items.len()));
            }
            StatementKind::Snapshot(snap) => {
                let mut snapshot_topology = ctx.topology.clone();
                for item in &snap.topology {
                    snapshot_topology.insert(item.key.clone(), item.value.clone());
                }
                let topo_len = snapshot_topology.len();
                let snapshot_state = snap.state.unwrap_or(ctx.state);
                ctx.snapshots.push(SnapshotRecord {
                    label: snap.label.clone(),
                    state: snapshot_state,
                    topology: snapshot_topology,
                    referencia: ctx.referencia.clone(),
                    referencias: ctx.referencias.clone(),
                });
                match &snap.label {
                    Some(l) => ctx.log(format!(
                        "SNAPSHOT ({}): estado 8D y {} topológicos guardados",
                        l, topo_len
                    )),
                    None => ctx.log(format!(
                        "SNAPSHOT: estado 8D y {} topológicos guardados",
                        topo_len
                    )),
                }
            }
            StatementKind::Referencia(ref_block) => {
                let snap_label = ref_block
                    .snapshot
                    .clone()
                    .unwrap_or_else(|| format!("antes de {}", ref_block.archivo));
                ctx.capture_snapshot(Some(snap_label));

                let ref_key = ref_block.archivo.trim().to_lowercase();
                if ctx.visited_refs.contains(&ref_key) {
                    return Err(EvalError::Other(format!(
                        "referencia circular detectada en Design System '{}'",
                        ref_block.archivo
                    )));
                }

                let master_source = ctx
                    .resolve_reference_source(&ref_block.archivo)
                    .ok_or_else(|| EvalError::ReferenceNotFound {
                        archivo: ref_block.archivo.clone(),
                    })?;

                ctx.visited_refs.insert(ref_key.clone());
                let master_rima =
                    Parser::parse(&master_source).map_err(|e| EvalError::Other(e.to_string()));
                let master_eval = master_rima.and_then(|mr| {
                    let mut master_ctx = ExecutionContext::new();
                    master_ctx.references_registry = ctx.references_registry.clone();
                    master_ctx.visited_refs = ctx.visited_refs.clone();
                    for s in &mr.statements {
                        Self::execute_statement(&mut master_ctx, s)?;
                    }
                    Ok(Self::context_to_result(&master_ctx))
                });
                ctx.visited_refs.remove(&ref_key);

                let master_res = master_eval?;
                let mut imported_keys = Vec::new();
                if ref_block.importar.is_empty() {
                    let mut keys: Vec<String> = master_res.topology.keys().cloned().collect();
                    keys.sort();
                    for k in keys {
                        if let Some(val) = master_res.topology.get(&k) {
                            ctx.topology.insert(k.clone(), val.clone());
                            imported_keys.push(k);
                        }
                    }
                } else {
                    for req_key in &ref_block.importar {
                        if let Some(val) = master_res.topology.get(req_key) {
                            ctx.topology.insert(req_key.clone(), val.clone());
                            imported_keys.push(req_key.clone());
                        } else {
                            let req_lower = req_key.to_lowercase();
                            if let Some((mk, mv)) = master_res
                                .topology
                                .iter()
                                .find(|(k, _)| k.to_lowercase() == req_lower)
                            {
                                ctx.topology.insert(mk.clone(), mv.clone());
                                imported_keys.push(mk.clone());
                            }
                        }
                    }
                }

                let res_meta = ReferenciaResult {
                    archivo: ref_block.archivo.clone(),
                    importar: ref_block.importar.clone(),
                    imported_keys: imported_keys.clone(),
                };
                ctx.referencia = Some(res_meta.clone());
                ctx.referencias.push(res_meta);
                let summary = if imported_keys.is_empty() {
                    "ninguno".to_string()
                } else {
                    imported_keys.join(", ")
                };
                ctx.log(format!(
                    "referencia: {} (importados: {})",
                    ref_block.archivo, summary
                ));
            }

            // ---- Capa 2 ----
            StatementKind::CausalNode(node) => {
                ctx.log(format!(
                    "causal node {} (deps: {})",
                    node.id,
                    node.depends_on.len()
                ));
                // MVP: registrar en historia; grafo causal se evalúa en fase posterior
            }
            StatementKind::CausalOrder(order) => {
                ctx.log(format!("causal order: {} nodos", order.len()));
            }

            // ---- Capa 3 ----
            StatementKind::Resonance(vec8) => {
                // Solo las 4 primeras coords son hiperbólicas
                ctx.state[..4].copy_from_slice(&vec8[..4]);
                // Las 4 últimas son invariantes: forzar ética >= 0.85
                ctx.state[4] = vec8[4].max(0.85);
                ctx.state[5] = vec8[5].clamp(0.0, 1.0);
                ctx.state[6] = vec8[6].clamp(0.0, 1.0);
                ctx.state[7] = vec8[7].clamp(0.0, 1.0);
                ctx.project_onto_disk();
                ctx.log(format!("resonance: {:?}", ctx.state));
            }
            StatementKind::Trajectory(points) => {
                ctx.log(format!("trajectory: {} puntos", points.len()));
                // MVP: usar el último punto como estado de partida
                if let Some(last) = points.last() {
                    ctx.state[..4].copy_from_slice(&last.vector[..4]);
                    ctx.state[4] = last.vector[4].max(0.85);
                    ctx.state[5] = last.vector[5].clamp(0.0, 1.0);
                    ctx.state[6] = last.vector[6].clamp(0.0, 1.0);
                    ctx.state[7] = last.vector[7].clamp(0.0, 1.0);
                    ctx.project_onto_disk();
                }
            }
            StatementKind::Harmonics(entries) => {
                ctx.log(format!("harmonics: {} entradas", entries.len()));
                for e in entries {
                    ctx.variables
                        .insert(format!("harmonic_{}", e.label), Value::Number(e.freq_hz));
                }
            }

            // ---- Capa 4 ----
            StatementKind::Residue(params) => {
                ctx.has_residue = true;
                let mut declared_tipo: Option<String> = None;
                let mut declared_mime: Option<String> = None;
                let mut residue_codificacion: Option<String> = None;
                let mut residue_caption: Option<String> = None;
                let initial_items_len = ctx.residuo_items.len();

                for p in params {
                    let kl = p.key.to_lowercase();
                    if matches!(kl.as_str(), "tipo" | "type") {
                        if let Parametro::String(s) | Parametro::Identifier(s) = &p.value {
                            declared_tipo = Some(s.to_lowercase());
                            ctx.residue_tipo = Some(s.clone());
                        }
                    } else if matches!(kl.as_str(), "mime" | "mimetype" | "formato") {
                        if let Parametro::String(s) | Parametro::Identifier(s) = &p.value {
                            declared_mime = Some(s.clone());
                        }
                    } else if matches!(kl.as_str(), "codificacion" | "codificación" | "encoding") {
                        if let Parametro::String(s) | Parametro::Identifier(s) = &p.value {
                            residue_codificacion = Some(s.clone());
                        }
                    } else if matches!(
                        kl.as_str(),
                        "caption" | "alt" | "leyenda" | "epigrafe" | "epígrafe"
                    ) {
                        if let Parametro::String(s) | Parametro::Identifier(s) = &p.value {
                            let trimmed = s.trim();
                            if !trimmed.is_empty() {
                                residue_caption = Some(trimmed.to_string());
                                ctx.residuo_caption = Some(trimmed.to_string());
                            }
                        }
                    } else if matches!(kl.as_str(), "id" | "nombre" | "name") {
                        if let Parametro::String(s) | Parametro::Identifier(s) = &p.value {
                            let trimmed = s.trim();
                            if !trimmed.is_empty() {
                                ctx.residuo_ids.insert(trimmed.to_string());
                            }
                        }
                    }
                }

                let active_codificacion = residue_codificacion
                    .clone()
                    .or_else(|| ctx.manifiesto.as_ref().and_then(|m| m.codificacion.clone()));
                let use_gzip = is_gzip_codificacion(active_codificacion.as_deref());

                for p in params {
                    ctx.variables
                        .insert(format!("residue_{}", p.key), Self::param_to_value(&p.value));
                    let kl = p.key.to_lowercase();
                    let is_meta_key = matches!(
                        kl.as_str(),
                        "id" | "name"
                            | "tipo"
                            | "type"
                            | "mime"
                            | "mimetype"
                            | "formato"
                            | "codificacion"
                            | "codificación"
                            | "encoding"
                            | "descripcion"
                            | "caption"
                            | "alt"
                            | "leyenda"
                            | "epigrafe"
                            | "epígrafe"
                            | "icono"
                            | "nombre"
                            | "algoritmo"
                            | "mascara"
                            | "blend"
                            | "opacidad"
                            | "normaruido"
                            | "lyapunov"
                            | "limiteentropia"
                    );

                    let maybe_data = match &p.value {
                        Parametro::ResiduoData(rd) => Some(rd.clone()),
                        Parametro::String(s) if !is_meta_key => {
                            let parsed = parse_residuo_data(
                                s,
                                declared_mime.as_deref().or(declared_tipo.as_deref()),
                            );
                            if parsed.is_none() {
                                ctx.residue_decode_failed = true;
                            }
                            parsed
                        }
                        _ => None,
                    };

                    if let Some(mut rd) = maybe_data {
                        if use_gzip && !rd.bytes.is_empty() {
                            let compressed_len = rd.bytes.len();
                            let decompressed = decompress_gzip(&rd.bytes).map_err(|e| {
                                EvalError::InvalidCompression(format!(
                                    "error al descomprimir RESIDUO gzip: {}",
                                    e
                                ))
                            })?;
                            if decompressed.is_empty() {
                                return Err(EvalError::InvalidCompression(
                                    "flujo gzip descomprimido vacío".into(),
                                ));
                            }
                            let decompressed_len = decompressed.len();
                            let ratio_pct = if decompressed_len > 0 {
                                ((decompressed_len as f64 - compressed_len as f64)
                                    / decompressed_len as f64)
                                    * 100.0
                            } else {
                                0.0
                            };
                            let updated_mime = if matches!(
                                rd.mime_type.as_str(),
                                "application/gzip"
                                    | "application/x-gzip"
                                    | "application/octet-stream"
                            ) {
                                sniff_image_mime(&decompressed)
                                    .or_else(|| sniff_audio_mime(&decompressed))
                                    .or_else(|| sniff_3d_mime(&decompressed))
                                    .map(|m| m.to_string())
                                    .unwrap_or_else(|| rd.mime_type.clone())
                            } else {
                                rd.mime_type.clone()
                            };
                            let decompressed_b64 = encode_base64(&decompressed);
                            ctx.compression_stats = Some(CompressionStats {
                                codificacion: active_codificacion
                                    .clone()
                                    .unwrap_or_else(|| "gzip+base64".to_string()),
                                compressed_bytes: compressed_len,
                                decompressed_bytes: decompressed_len,
                                ratio_pct,
                            });
                            ctx.log(format!(
                                "residue gunzip: {} -> {} bytes ({:.1}%)",
                                compressed_len, decompressed_len, ratio_pct
                            ));
                            rd = ResiduoData {
                                mime_type: updated_mime,
                                base64: decompressed_b64,
                                bytes: decompressed,
                            };
                        }

                        if ctx.residue_bytes.is_none() && !rd.bytes.is_empty() {
                            ctx.residue_bytes = Some(rd.bytes.clone());
                        }
                        if !rd.bytes.is_empty() {
                            let is_audio_hint =
                                declared_tipo.as_deref().is_some_and(|t| {
                                    t == "audio"
                                        || t == "sonido"
                                        || t == "musica"
                                        || t == "música"
                                        || t.starts_with("audio/")
                                }) || matches!(kl.as_str(), "audio" | "sonido" | "musica")
                                    || rd.mime_type.starts_with("audio/")
                                    || sniff_audio_mime(&rd.bytes).is_some();

                            let is_3d_hint = !is_audio_hint
                                && (declared_tipo.as_deref().is_some_and(|t| {
                                    t == "3d"
                                        || t == "modelo"
                                        || t == "modelo3d"
                                        || t == "gltf"
                                        || t == "glb"
                                        || t == "obj"
                                        || t.starts_with("model/")
                                }) || matches!(
                                    kl.as_str(),
                                    "modelo" | "modelo3d" | "mesh" | "gltf" | "glb" | "obj" | "3d"
                                ) || rd.mime_type.starts_with("model/")
                                    || sniff_3d_mime(&rd.bytes).is_some());

                            let is_image_hint = !is_audio_hint
                                && !is_3d_hint
                                && (declared_tipo.as_deref().is_some_and(|t| {
                                    t == "image"
                                        || t == "imagen"
                                        || t == "foto"
                                        || t.starts_with("image/")
                                }) || matches!(kl.as_str(), "imagen" | "image" | "foto")
                                    || rd.mime_type.starts_with("image/")
                                    || sniff_image_mime(&rd.bytes).is_some());

                            if is_audio_hint {
                                let final_mime = if let Some(ref m) = declared_mime {
                                    if m.contains('/') {
                                        m.clone()
                                    } else if m.eq_ignore_ascii_case("ogg")
                                        && rd.mime_type == "audio/opus"
                                    {
                                        "audio/ogg".to_string()
                                    } else if rd.mime_type.starts_with("audio/") {
                                        rd.mime_type.clone()
                                    } else {
                                        match m.to_lowercase().as_str() {
                                            "mp3" => "audio/mp3".to_string(),
                                            "mpeg" => "audio/mpeg".to_string(),
                                            "ogg" => "audio/ogg".to_string(),
                                            "opus" => "audio/opus".to_string(),
                                            "aac" => "audio/aac".to_string(),
                                            "wav" => "audio/wav".to_string(),
                                            _ => sniff_audio_mime(&rd.bytes)
                                                .unwrap_or("audio/wav")
                                                .to_string(),
                                        }
                                    }
                                } else if rd.mime_type.starts_with("audio/") {
                                    rd.mime_type.clone()
                                } else {
                                    sniff_audio_mime(&rd.bytes)
                                        .unwrap_or("audio/wav")
                                        .to_string()
                                };
                                let data_url = format!("data:{};base64,{}", final_mime, rd.base64);
                                ctx.residuo_audio = Some(data_url.clone());
                                ctx.residuo_items.push(ResiduoItem {
                                    tipo: declared_tipo
                                        .clone()
                                        .or_else(|| Some("audio".to_string())),
                                    mime: Some(final_mime.clone()),
                                    data_url: Some(data_url),
                                    caption: residue_caption.clone(),
                                });
                                ctx.log(format!(
                                    "residue decoded audio: {} ({} bytes)",
                                    final_mime,
                                    rd.bytes.len()
                                ));
                            } else if is_3d_hint {
                                let final_mime = if let Some(ref m) = declared_mime {
                                    if m.contains('/') {
                                        m.clone()
                                    } else if rd.mime_type.starts_with("model/") {
                                        rd.mime_type.clone()
                                    } else {
                                        match m.to_lowercase().as_str() {
                                            "glb" | "gltf-binary" => {
                                                "model/gltf-binary".to_string()
                                            }
                                            "gltf" | "gltf+json" => "model/gltf+json".to_string(),
                                            "obj" => "model/obj".to_string(),
                                            _ => sniff_3d_mime(&rd.bytes)
                                                .unwrap_or("model/gltf-binary")
                                                .to_string(),
                                        }
                                    }
                                } else if rd.mime_type.starts_with("model/") {
                                    rd.mime_type.clone()
                                } else {
                                    sniff_3d_mime(&rd.bytes)
                                        .unwrap_or("model/gltf-binary")
                                        .to_string()
                                };
                                let data_url = format!("data:{};base64,{}", final_mime, rd.base64);
                                ctx.residuo_3d = Some(data_url.clone());
                                ctx.residuo_items.push(ResiduoItem {
                                    tipo: declared_tipo.clone().or_else(|| Some("3d".to_string())),
                                    mime: Some(final_mime.clone()),
                                    data_url: Some(data_url),
                                    caption: residue_caption.clone(),
                                });
                                ctx.log(format!(
                                    "residue decoded 3d: {} ({} bytes)",
                                    final_mime,
                                    rd.bytes.len()
                                ));
                            } else if is_image_hint {
                                let final_mime = if let Some(ref m) = declared_mime {
                                    if m.contains('/') {
                                        m.clone()
                                    } else if rd.mime_type.starts_with("image/") {
                                        rd.mime_type.clone()
                                    } else {
                                        format!("image/{}", m.to_lowercase())
                                    }
                                } else if rd.mime_type.starts_with("image/") {
                                    rd.mime_type.clone()
                                } else {
                                    sniff_image_mime(&rd.bytes)
                                        .unwrap_or("image/png")
                                        .to_string()
                                };
                                let data_url = format!("data:{};base64,{}", final_mime, rd.base64);
                                ctx.residuo_renderizable = Some(data_url.clone());
                                ctx.residuo_items.push(ResiduoItem {
                                    tipo: declared_tipo
                                        .clone()
                                        .or_else(|| Some("image".to_string())),
                                    mime: Some(final_mime.clone()),
                                    data_url: Some(data_url),
                                    caption: residue_caption.clone(),
                                });
                                ctx.log(format!(
                                    "residue decoded image: {} ({} bytes)",
                                    final_mime,
                                    rd.bytes.len()
                                ));
                            }
                        }
                    }
                }
                if ctx.residuo_items.len() == initial_items_len && residue_caption.is_some() {
                    ctx.residuo_items.push(ResiduoItem {
                        tipo: declared_tipo,
                        mime: declared_mime,
                        data_url: None,
                        caption: residue_caption,
                    });
                }
                ctx.log(format!("residue: {} params", params.len()));
            }

            // ---- Pesos ----
            StatementKind::Weights(w) => {
                w.validate_sum().map_err(EvalError::WeightsInvalid)?;
                ctx.weights = Some(w.clone());
                ctx.log("weights validados (suma = 1.0)");
            }

            // ---- K-Script ----
            StatementKind::Command(cmd) => {
                let value = Self::execute_command(ctx, cmd)?;
                ctx.last_result = value.clone();
                ctx.variables.insert("@last".into(), value);
            }
            StatementKind::Pipeline(stmts) => {
                for sub in stmts {
                    Self::execute_statement(ctx, sub)?;
                }
            }
            StatementKind::Layout(expr) => {
                let (group_name, cells) = match expr {
                    LayoutExpr::Vertical(c) => ("Vertical".to_string(), c),
                    LayoutExpr::Horizontal(c) => ("Horizontal".to_string(), c),
                    LayoutExpr::WithColumns { n, cells: c } => (format!("Grid({})", n), c),
                };
                let mut children = Vec::with_capacity(cells.len());
                for cell in cells {
                    Self::execute_statement(ctx, &cell.content)?;
                    let label = match &cell.content.node {
                        StatementKind::Command(cmd) => {
                            format!("{}:{}", cmd.verb.raw_name, cmd.subject.raw_name)
                        }
                        _ => "cell".to_string(),
                    };
                    children.push(LayoutSection {
                        name: label,
                        children: Vec::new(),
                        is_leaf: true,
                    });
                }
                let cell_count = children.len();
                ctx.layout.push(LayoutSection {
                    name: group_name.clone(),
                    children,
                    is_leaf: false,
                });
                ctx.log(format!(
                    "layout {} ejecutado ({} celdas)",
                    group_name, cell_count
                ));
            }
            StatementKind::LayoutMap(map) => {
                for section in &map.sections {
                    ctx.layout.push(section.clone());
                }
                let names: Vec<&str> = map.sections.iter().map(|s| s.name.as_str()).collect();
                ctx.log(format!("layout map ejecutado: [{}]", names.join(" / ")));
            }
            StatementKind::UiSection(section) => {
                ctx.ui_sections.push(section.as_ref().clone());
                ctx.log(format!(
                    "ui section '{}': {} slots",
                    section.name,
                    section.wind_rose.declared_slots.len()
                ));
            }
            StatementKind::Nodo(node) => {
                ctx.nav_nodes.push(node.clone());
                ctx.log(format!("nodo declarado: '{}'", node.id));
            }
            StatementKind::ModuleCall(call) => {
                ctx.module_calls.push(call.clone());
            }
            StatementKind::Comment(_) => {
                // Ignorar
            }
        }
        Ok(())
    }

    fn validate_firma(
        rima: &Rima,
        ctx: &mut ExecutionContext,
        expected_public_key: Option<&[u8]>,
    ) -> Result<(), EvalError> {
        let Some(ref firma) = ctx.firma else {
            return Ok(());
        };

        if ctx.firma_count > 1 {
            return Err(EvalError::InvalidSignature(
                "múltiples bloques FIRMA detectados".into(),
            ));
        }

        if !firma.algoritmo.trim().eq_ignore_ascii_case("ML-DSA-44") {
            return Err(EvalError::InvalidSignature(format!(
                "algoritmo no soportado: '{}'",
                firma.algoritmo
            )));
        }

        let payload = rima.signed_payload.as_deref().ok_or_else(|| {
            EvalError::InvalidSignature("contenido canónico firmado no disponible".into())
        })?;

        let declared_hash_raw = firma
            .hash
            .as_deref()
            .ok_or_else(|| EvalError::InvalidSignature("falta campo Hash en FIRMA".into()))?
            .trim();

        let declared_hex = declared_hash_raw
            .strip_prefix("blake3:")
            .or_else(|| {
                if declared_hash_raw.len() >= 7
                    && declared_hash_raw[..7].eq_ignore_ascii_case("blake3:")
                {
                    Some(&declared_hash_raw[7..])
                } else {
                    None
                }
            })
            .ok_or_else(|| EvalError::InvalidSignature("Hash debe usar prefijo blake3:".into()))?;

        if declared_hex.len() != 64 || !declared_hex.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(EvalError::InvalidSignature(
                "formato de hash BLAKE3 inválido".into(),
            ));
        }

        let computed_hex = blake3::hash(payload.as_bytes()).to_hex().to_string();
        if !declared_hex.eq_ignore_ascii_case(&computed_hex) {
            return Err(EvalError::InvalidSignature(
                "hash BLAKE3 no coincide con el contenido".into(),
            ));
        }

        let sello_b64 = firma
            .sello
            .as_deref()
            .ok_or_else(|| EvalError::InvalidSignature("falta campo Sello en FIRMA".into()))?;
        let sig_bytes = decode_base64(sello_b64)
            .map_err(|_| EvalError::InvalidSignature("Sello Base64 malformado".into()))?;
        let sig_arr: [u8; SIG_LEN] = sig_bytes.try_into().map_err(|_| {
            EvalError::InvalidSignature("longitud de firma ML-DSA-44 inválida".into())
        })?;

        let pk_bytes: Vec<u8> = if let Some(ref pk_b64) = firma.public_key {
            let decoded_pk = decode_base64(pk_b64)
                .map_err(|_| EvalError::InvalidSignature("PublicKey Base64 malformada".into()))?;
            if let Some(expected_pk) = expected_public_key {
                if decoded_pk.as_slice() != expected_pk {
                    return Err(EvalError::InvalidSignature(
                        "PublicKey embebida no coincide con la llave esperada".into(),
                    ));
                }
            }
            decoded_pk
        } else if let Some(expected_pk) = expected_public_key {
            expected_pk.to_vec()
        } else {
            return Err(EvalError::InvalidSignature(
                "falta PublicKey para verificar el Sello ML-DSA-44".into(),
            ));
        };

        let pk_arr: [u8; PK_LEN] = pk_bytes.try_into().map_err(|_| {
            EvalError::InvalidSignature("longitud de llave pública ML-DSA-44 inválida".into())
        })?;

        let pk = ml_dsa_44::PublicKey::try_from_bytes(pk_arr)
            .map_err(|_| EvalError::InvalidSignature("llave pública ML-DSA-44 inválida".into()))?;

        if !pk.verify(payload.as_bytes(), &sig_arr, b"") {
            return Err(EvalError::InvalidSignature(
                "firma ML-DSA-44 inválida".into(),
            ));
        }

        ctx.firma_verificada = true;
        ctx.log("firma verificada: ML-DSA-44 + blake3");
        Ok(())
    }

    // ---- Ejecución de commands ----

    fn execute_command(ctx: &mut ExecutionContext, cmd: &Command) -> Result<Value, EvalError> {
        let verb_def = match cmd.verb.canonical_id {
            Some(id) => KScriptDictionary::VERBS.get(id),
            None => None,
        };

        // 1. Aplicar metadata del verbo al estado
        if let Some(vdef) = verb_def {
            // Causal impact sobre χ (dimensión 3)
            ctx.state[3] = (ctx.state[3] + vdef.causal_impact * 0.1).clamp(-0.999, 0.999);
            // Energética (dimensión 5)
            ctx.state[5] = (ctx.state[5] + vdef.energy_cost * 0.05).clamp(0.0, 1.0);
            // Ética forzada al piso del verbo
            ctx.enforce_ethics_floor(vdef.ethical_floor);
        }

        // 2. Aplicar parámetros
        let mut output_hint = String::new();
        for p in &cmd.params {
            match p {
                Parametro::Hertz(hz) => {
                    ctx.state[6] = normalize_solfeggio(*hz);
                    output_hint = format!(" @{}Hz", hz);
                }
                Parametro::Number(n) => {
                    // Sin semántica específica: influir conceptualmente leve
                    ctx.state[0] = (ctx.state[0] + n * 0.01).clamp(-0.999, 0.999);
                }
                Parametro::String(s) => {
                    output_hint.push_str(&format!(" \"{}\"", s));
                }
                _ => {}
            }
        }

        // 3. Aplicar tiempo/condición (MVP: solo registrar)
        if let Some(t) = &cmd.time {
            ctx.log(format!("tiempo: {:?}", t));
        }
        if let Some(c) = &cmd.condition {
            ctx.log(format!("condición: {:?}", c));
        }

        // 4. Proyectar al disco tras mutaciones
        ctx.project_onto_disk();

        // 5. Verb-specific output (usando nombre canónico si es alias)
        let verb_key = verb_def
            .map(|v| v.name.to_lowercase())
            .unwrap_or_else(|| cmd.verb.raw_name.to_lowercase());
        let value = match verb_key.as_str() {
            // Verbos de efecto (retornan Effect markers)
            "visualizar" | "proyectar" => Value::Effect {
                kind: "render".into(),
                payload: format!(
                    "{} sobre {}{}",
                    cmd.verb.raw_name, cmd.subject.raw_name, output_hint
                ),
            },
            "hablar" | "transmitir" => Value::Effect {
                kind: "audio".into(),
                payload: format!(
                    "{} sobre {}{}",
                    cmd.verb.raw_name, cmd.subject.raw_name, output_hint
                ),
            },
            "guardar" => Value::Effect {
                kind: "persist".into(),
                payload: format!(
                    "{} sobre {}{}",
                    cmd.verb.raw_name, cmd.subject.raw_name, output_hint
                ),
            },
            "notificar" => Value::Effect {
                kind: "alert".into(),
                payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
            },

            // Verbos de lectura (retornan Vector8 del estado actual)
            "sentir" | "escuchar" | "ver" | "escanear" | "monitorear" | "detectar" => {
                Value::Vector8(ctx.state)
            }

            // Verbos de memoria
            "recordar" | "aprender" | "codificar" => {
                ctx.variables.insert(
                    format!("stored_{}", cmd.subject.raw_name),
                    Value::Vector8(ctx.state),
                );
                Value::Vector8(ctx.state)
            }

            // Verbos de transformación (retornan estado modificado)
            "armonizar" | "resonar" | "modular" | "calibrar" | "sintetizar" => {
                Value::Vector8(ctx.state)
            }

            // Verbos de control
            "ejecutar" | "iterar" | "esperar" => Value::Bool(true),

            // --- Lote 1: Verbos No-Core (Manipulación de Sistema y Memoria) ---
            "crear" => {
                ctx.state[0] = (ctx.state[0] + 0.1).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "create".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "destruir" => {
                ctx.state[0] = (ctx.state[0] - 0.1).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "destroy".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "mover" => {
                ctx.state[2] = (ctx.state[2] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "move".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "copiar" => {
                ctx.state[5] = (ctx.state[5] + 0.02).clamp(0.0, 1.0);
                Value::Effect {
                    kind: "copy".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "pegar" => {
                ctx.state[0] = (ctx.state[0] + 0.02).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "paste".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "filtrar" => {
                ctx.state[7] = (ctx.state[7] - 0.05).clamp(0.0, 1.0);
                Value::Vector8(ctx.state)
            }
            "ordenar" => {
                ctx.state[7] = (ctx.state[7] - 0.1).clamp(0.0, 1.0);
                Value::Vector8(ctx.state)
            }
            "agrupar" => {
                ctx.state[2] = (ctx.state[2] + 0.03).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Vector8(ctx.state)
            }
            "abrir" => {
                ctx.state[1] = (ctx.state[1] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "open".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "cerrar" => {
                ctx.state[1] = (ctx.state[1] - 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "close".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }

            // --- Lote 2: Verbos No-Core (Cognitivos y Creativos) ---
            "buscar" => {
                ctx.state[1] = (ctx.state[1] + 0.05).clamp(-0.999, 0.999);
                ctx.state[7] = (ctx.state[7] - 0.05).clamp(0.0, 1.0);
                ctx.project_onto_disk();
                Value::Vector8(ctx.state)
            }
            "analizar" => {
                ctx.state[7] = (ctx.state[7] - 0.10).clamp(0.0, 1.0);
                Value::Vector8(ctx.state)
            }
            "comparar" => {
                ctx.state[3] = (ctx.state[3] + 0.05).clamp(-0.999, 0.999);
                ctx.state[7] = (ctx.state[7] - 0.02).clamp(0.0, 1.0);
                ctx.project_onto_disk();
                Value::Vector8(ctx.state)
            }
            "predecir" => {
                ctx.state[1] = (ctx.state[1] + 0.10).clamp(-0.999, 0.999);
                ctx.state[3] = (ctx.state[3] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "predict".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "estilizar" => {
                ctx.state[0] = (ctx.state[0] + 0.05).clamp(-0.999, 0.999);
                ctx.state[2] = (ctx.state[2] + 0.02).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "style".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "difuminar" => {
                ctx.state[7] = (ctx.state[7] + 0.08).clamp(0.0, 1.0);
                ctx.state[0] = (ctx.state[0] - 0.02).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "blur".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "sombrear" => {
                ctx.state[5] = (ctx.state[5] + 0.05).clamp(0.0, 1.0);
                ctx.state[2] = (ctx.state[2] + 0.02).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "shadow".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "modelar" => {
                ctx.state[2] = (ctx.state[2] + 0.10).clamp(-0.999, 0.999);
                ctx.state[0] = (ctx.state[0] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "model".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "mapear" => {
                ctx.state[2] = (ctx.state[2] + 0.05).clamp(-0.999, 0.999);
                ctx.state[3] = (ctx.state[3] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Vector8(ctx.state)
            }
            "reflejar" => {
                ctx.state[2] = (ctx.state[2] + 0.05).clamp(-0.999, 0.999);
                ctx.state[1] = (ctx.state[1] - 0.02).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "reflect".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }

            // --- Lote 3: Verbos No-Core (Criptográficos y de Sistema) ---
            "encriptar" => {
                ctx.state[7] = (ctx.state[7] - 0.05).clamp(0.0, 1.0);
                ctx.state[4] = (ctx.state[4] + 0.02).clamp(0.0, 1.0);
                Value::Effect {
                    kind: "encrypt".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "desencriptar" => {
                ctx.state[7] = (ctx.state[7] + 0.02).clamp(0.0, 1.0);
                ctx.state[3] = (ctx.state[3] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "decrypt".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "autenticar" => {
                ctx.state[4] = (ctx.state[4] + 0.05).clamp(0.0, 1.0);
                ctx.state[7] = (ctx.state[7] - 0.05).clamp(0.0, 1.0);
                Value::Effect {
                    kind: "authenticate".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "autorizar" => {
                ctx.state[3] = (ctx.state[3] + 0.05).clamp(-0.999, 0.999);
                ctx.state[4] = (ctx.state[4] + 0.02).clamp(0.0, 1.0);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "authorize".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "vincular" => {
                ctx.state[2] = (ctx.state[2] + 0.05).clamp(-0.999, 0.999);
                ctx.state[1] = (ctx.state[1] + 0.02).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "link".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "compartir" => {
                ctx.state[2] = (ctx.state[2] + 0.08).clamp(-0.999, 0.999);
                ctx.state[1] = (ctx.state[1] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "share".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "eliminar" => {
                ctx.state[0] = (ctx.state[0] - 0.08).clamp(-0.999, 0.999);
                ctx.state[2] = (ctx.state[2] - 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "delete".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "reiniciar" => {
                ctx.state[1] = 0.0;
                ctx.state[3] = 0.0;
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "restart".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "expandir" => {
                ctx.state[2] = (ctx.state[2] + 0.10).clamp(-0.999, 0.999);
                ctx.state[0] = (ctx.state[0] + 0.02).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "expand".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "contraer" => {
                ctx.state[2] = (ctx.state[2] - 0.10).clamp(-0.999, 0.999);
                ctx.state[0] = (ctx.state[0] - 0.02).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "contract".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }

            // --- Lote 4: Verbos No-Core (Economía, Control y Meta) ---
            "extraer" => {
                ctx.state[2] = (ctx.state[2] - 0.05).clamp(-0.999, 0.999);
                ctx.state[5] = (ctx.state[5] - 0.05).clamp(0.0, 1.0);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "extract".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "configurar" => {
                ctx.state[3] = (ctx.state[3] + 0.02).clamp(-0.999, 0.999);
                ctx.state[0] = (ctx.state[0] + 0.02).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "configure".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "protocolo" => {
                ctx.state[3] = (ctx.state[3] + 0.10).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "protocol".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "reforzar" => {
                ctx.state[5] = (ctx.state[5] + 0.05).clamp(0.0, 1.0);
                ctx.state[3] = (ctx.state[3] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "reinforce".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "traducir" => {
                ctx.state[7] = (ctx.state[7] - 0.05).clamp(0.0, 1.0);
                ctx.state[0] = (ctx.state[0] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "translate".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "olvidar" => {
                ctx.state[0] = (ctx.state[0] - 0.10).clamp(-0.999, 0.999);
                ctx.state[7] = (ctx.state[7] + 0.10).clamp(0.0, 1.0);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "forget".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "detener" => {
                ctx.state[1] = 0.0;
                ctx.state[5] = 0.0;
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "halt".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "decodificar" => {
                ctx.state[7] = (ctx.state[7] - 0.08).clamp(0.0, 1.0);
                ctx.state[0] = (ctx.state[0] + 0.08).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Vector8(ctx.state)
            }
            "cobrar" => {
                ctx.state[5] = (ctx.state[5] - 0.02).clamp(0.0, 1.0);
                ctx.state[3] = (ctx.state[3] - 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "charge".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "pagar" => {
                ctx.state[5] = (ctx.state[5] + 0.02).clamp(0.0, 1.0);
                ctx.state[3] = (ctx.state[3] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "pay".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }

            // --- Lote 5: Verbos No-Core (Biología, Simulación y Gobernanza) ---
            "evolucionar" => {
                ctx.state[0] = (ctx.state[0] + 0.10).clamp(-0.999, 0.999);
                ctx.state[7] = (ctx.state[7] - 0.10).clamp(0.0, 1.0);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "evolve".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "hibernar" => {
                ctx.state[5] = (ctx.state[5] - 0.10).clamp(0.0, 1.0);
                ctx.state[1] = (ctx.state[1] - 0.10).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "hibernate".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "orquestar" => {
                ctx.state[3] = (ctx.state[3] + 0.10).clamp(-0.999, 0.999);
                ctx.state[2] = (ctx.state[2] + 0.10).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "orchestrate".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "estimular" => {
                ctx.state[5] = (ctx.state[5] + 0.10).clamp(0.0, 1.0);
                ctx.state[0] = (ctx.state[0] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "stimulate".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "simular" => {
                ctx.state[7] = (ctx.state[7] + 0.05).clamp(0.0, 1.0);
                ctx.state[0] = (ctx.state[0] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Vector8(ctx.state)
            }
            "gobernar" => {
                ctx.state[4] = (ctx.state[4] + 0.05).clamp(0.0, 1.0);
                ctx.state[3] = (ctx.state[3] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "govern".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "intercambiar" => {
                ctx.state[5] = (ctx.state[5] + 0.05).clamp(0.0, 1.0);
                ctx.state[2] = (ctx.state[2] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "exchange".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "inocular" => {
                ctx.state[0] = (ctx.state[0] + 0.08).clamp(-0.999, 0.999);
                ctx.state[2] = (ctx.state[2] + 0.02).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "inoculate".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "cosechar" => {
                ctx.state[5] = (ctx.state[5] + 0.10).clamp(0.0, 1.0);
                ctx.state[1] = (ctx.state[1] + 0.05).clamp(-0.999, 0.999);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "harvest".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }
            "meditar" => {
                ctx.state[7] = (ctx.state[7] - 0.15).clamp(0.0, 1.0);
                ctx.state[4] = (ctx.state[4] + 0.02).clamp(0.0, 1.0);
                Value::Effect {
                    kind: "meditate".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }

            // --- Lote 6: Cierre de Diccionario (73/73) ---
            "cultivar" => {
                ctx.state[0] = (ctx.state[0] + 0.08).clamp(-0.999, 0.999);
                ctx.state[2] = (ctx.state[2] + 0.08).clamp(-0.999, 0.999);
                ctx.state[5] = (ctx.state[5] + 0.05).clamp(0.0, 1.0);
                ctx.project_onto_disk();
                Value::Effect {
                    kind: "cultivate".into(),
                    payload: format!("{} sobre {}", cmd.verb.raw_name, cmd.subject.raw_name),
                }
            }

            // Fallback: verbos conocidos pero sin handler específico
            _ => {
                if verb_def.is_some() {
                    Value::Null
                } else {
                    return Err(EvalError::UnknownVerb(cmd.verb.raw_name.clone()));
                }
            }
        };

        ctx.log(format!(
            "exec: {}:{}[{}] → {:?}",
            cmd.verb.raw_name,
            cmd.subject.raw_name,
            cmd.params.len(),
            value_kind(&value),
        ));

        Ok(value)
    }

    // ---- Validación de invariantes ----

    fn validate_invariants(ctx: &ExecutionContext) -> Result<(), EvalError> {
        for inv in &ctx.invariants {
            let actual = match inv.subject.to_lowercase().as_str() {
                "etica" | "ética" | "η" => ctx.state[4],
                "incertidumbre" | "υ" => ctx.state[7],
                "causalidad" | "χ" => ctx.state[3],
                "energetica" | "energética" | "ε" => ctx.state[5],
                "resonancia" | "ω" => ctx.state[6],
                _ => continue, // invariante sobre campo no mapeado: skip
            };

            let passes = match inv.op {
                RelationalOp::Gte => actual >= inv.value,
                RelationalOp::Lte => actual <= inv.value,
                RelationalOp::Gt => actual > inv.value,
                RelationalOp::Lt => actual < inv.value,
                RelationalOp::Eq => (actual - inv.value).abs() < 1e-9,
                RelationalOp::Neq => (actual - inv.value).abs() >= 1e-9,
            };

            if !passes {
                return Err(EvalError::InvariantViolation {
                    name: inv.subject.clone(),
                    expected: format!("{} {}", inv.op, inv.value),
                    actual,
                });
            }
        }
        Ok(())
    }

    fn validate_manifiesto(ctx: &ExecutionContext) -> Result<(), EvalError> {
        let Some(ref m) = ctx.manifiesto else {
            return Ok(());
        };
        let Some(ref expected_raw) = m.tipo else {
            return Ok(());
        };
        if !ctx.has_residue {
            return Ok(());
        }
        let expected = expected_raw.trim().to_lowercase();
        match ctx.residue_tipo.as_deref() {
            Some(actual_raw) => {
                let actual = actual_raw.trim().to_lowercase();
                let matches = if expected == "image" {
                    actual == "image" || actual.starts_with("image/")
                } else {
                    actual == expected
                };
                if !matches {
                    return Err(EvalError::ManifestMismatch {
                        expected: expected_raw.clone(),
                        actual: Some(actual_raw.to_string()),
                    });
                }
            }
            None => {
                return Err(EvalError::ManifestMismatch {
                    expected: expected_raw.clone(),
                    actual: None,
                });
            }
        }

        // Validación de Magic Bytes (el "archivo mentiroso"):
        // Si el Manifiesto declara image / audio / 3d, verificar la firma real de los bytes decodificados.
        if let Some(expected_magic) = ctx
            .residue_bytes
            .as_deref()
            .map(|b| matches_magic_bytes(&expected, b))
        {
            if let Some(false) = expected_magic {
                return Err(EvalError::MagicBytesMismatch {
                    tipo: expected_raw.clone(),
                });
            }
        } else if matches_magic_bytes(&expected, &[]).is_some() {
            return Err(EvalError::MagicBytesMismatch {
                tipo: expected_raw.clone(),
            });
        }

        // Validación estricta de codecs modernos cuando el MANIFIESTO declara Formato explícito.
        if let Some(ref fmt_raw) = m.formato {
            let fmt = fmt_raw.trim().to_lowercase();
            if matches!(fmt.as_str(), "avif" | "webp" | "opus" | "aac") {
                let fmt_ok = ctx
                    .residue_bytes
                    .as_deref()
                    .and_then(|b| matches_magic_bytes(&fmt, b))
                    .unwrap_or(false);
                if !fmt_ok {
                    return Err(EvalError::MagicBytesMismatch {
                        tipo: fmt_raw.clone(),
                    });
                }
            }
        }
        Ok(())
    }

    fn validate_recursos(ctx: &ExecutionContext) -> Result<(), EvalError> {
        let Some(ref res) = ctx.recursos_declarados else {
            return Ok(());
        };
        let caps = &ctx.runtime_capabilities;

        if let (Some(req_label), Some(avail_bytes)) = (&res.memoria_max, caps.max_memory_bytes) {
            let req_bytes = parse_memory_budget_bytes(req_label).unwrap_or(0);
            if req_bytes > avail_bytes {
                let avail_label = caps
                    .max_memory_label
                    .clone()
                    .unwrap_or_else(|| format_bytes_human(avail_bytes));
                return Err(EvalError::InsufficientResources {
                    required: req_label.clone(),
                    available: avail_label,
                });
            }
        }

        if let (Some(req_label), Some(avail_bytes)) = (&res.gpu_max, caps.max_gpu_bytes) {
            let req_bytes = parse_memory_budget_bytes(req_label).unwrap_or(0);
            if req_bytes > avail_bytes {
                let avail_label = caps
                    .max_gpu_label
                    .clone()
                    .unwrap_or_else(|| format_bytes_human(avail_bytes));
                return Err(EvalError::InsufficientResources {
                    required: req_label.clone(),
                    available: avail_label,
                });
            }
        }

        if let (Some(req_label), Some(avail_pct)) = (&res.cpu_max, caps.max_cpu_percent) {
            let req_pct = parse_cpu_percent(req_label).unwrap_or(0.0);
            if req_pct > avail_pct {
                let avail_str = format!("{}%", avail_pct);
                return Err(EvalError::InsufficientResources {
                    required: req_label.clone(),
                    available: avail_str,
                });
            }
        }

        Ok(())
    }

    fn validate_nav_tree(ctx: &mut ExecutionContext) -> Result<(), EvalError> {
        if ctx.nav_nodes.is_empty() {
            ctx.nav_tree = None;
            return Ok(());
        }

        let mut nodes = ctx.nav_nodes.clone();
        let mut id_to_idx: HashMap<String, usize> = HashMap::new();
        for (idx, node) in nodes.iter().enumerate() {
            if id_to_idx.contains_key(&node.id) {
                return Err(EvalError::NavDuplicateNode {
                    id: node.id.clone(),
                });
            }
            id_to_idx.insert(node.id.clone(), idx);
        }

        // 1. Validar que todo `padre` e `hijos` explícitos existan, y auto-asignar hijos a padres.
        let mut parent_child_links: Vec<(usize, String)> = Vec::new();
        for node in &nodes {
            if let Some(parent_id) = &node.padre {
                let parent_idx = id_to_idx.get(parent_id).copied().ok_or_else(|| {
                    EvalError::NavParentNotFound {
                        node: node.id.clone(),
                        parent: parent_id.clone(),
                    }
                })?;
                parent_child_links.push((parent_idx, node.id.clone()));
            }
            for child_id in &node.hijos {
                if !id_to_idx.contains_key(child_id) {
                    return Err(EvalError::NavChildNotFound {
                        node: node.id.clone(),
                        child: child_id.clone(),
                    });
                }
            }
        }
        for (parent_idx, child_id) in parent_child_links {
            if !nodes[parent_idx].hijos.contains(&child_id) {
                nodes[parent_idx].hijos.push(child_id);
            }
        }

        // 2. Detectar ciclos en cadenas `padre` (ej. A -> B -> A o A -> A).
        // 0 = no visitado, 1 = visitando, 2 = visitado
        let mut color = vec![0u8; nodes.len()];
        for start_idx in 0..nodes.len() {
            if color[start_idx] != 0 {
                continue;
            }
            let mut curr = Some(start_idx);
            let mut path_indices: Vec<usize> = Vec::new();
            while let Some(idx) = curr {
                if color[idx] == 1 {
                    return Err(EvalError::NavCycleDetected {
                        node: nodes[idx].id.clone(),
                    });
                }
                if color[idx] == 2 {
                    break;
                }
                color[idx] = 1;
                path_indices.push(idx);
                curr = nodes[idx]
                    .padre
                    .as_ref()
                    .and_then(|p| id_to_idx.get(p).copied());
            }
            for idx in path_indices {
                color[idx] = 2;
            }
        }

        // 2b. Detectar ciclos en `hijos` explícitos.
        let mut child_color = vec![0u8; nodes.len()];
        fn dfs_children(
            idx: usize,
            nodes: &[NavNode],
            id_to_idx: &HashMap<String, usize>,
            color: &mut [u8],
        ) -> Result<(), EvalError> {
            color[idx] = 1;
            for child_id in &nodes[idx].hijos {
                if let Some(&c_idx) = id_to_idx.get(child_id) {
                    if color[c_idx] == 1 {
                        return Err(EvalError::NavCycleDetected {
                            node: nodes[c_idx].id.clone(),
                        });
                    }
                    if color[c_idx] == 0 {
                        dfs_children(c_idx, nodes, id_to_idx, color)?;
                    }
                }
            }
            color[idx] = 2;
            Ok(())
        }
        for i in 0..nodes.len() {
            if child_color[i] == 0 {
                dfs_children(i, &nodes, &id_to_idx, &mut child_color)?;
            }
        }

        // 3. Validar referencias `Residuo` y `Modulo`.
        let module_names: HashSet<String> = ctx
            .modulos
            .iter()
            .map(|m| m.nombre.clone())
            .chain(ctx.indice.modules.iter().map(|e| e.name.clone()))
            .collect();

        for node in &nodes {
            if let Some(content) = &node.contenido {
                match content {
                    NavContent::Residuo(ref_id) => {
                        if !ctx.residuo_ids.contains(ref_id) {
                            return Err(EvalError::NavReferenceNotFound {
                                node: node.id.clone(),
                                kind: "Residuo".into(),
                                target: ref_id.clone(),
                            });
                        }
                    }
                    NavContent::Modulo(ref_id) => {
                        if !module_names.contains(ref_id) {
                            return Err(EvalError::NavReferenceNotFound {
                                node: node.id.clone(),
                                kind: "Modulo".into(),
                                target: ref_id.clone(),
                            });
                        }
                    }
                    NavContent::Texto(_) | NavContent::Vacio => {}
                }
            }
        }

        let root_node = nodes
            .iter()
            .find(|n| n.padre.is_none())
            .map(|n| n.id.clone());
        ctx.nav_tree = Some(KokoNavTree { nodes, root_node });
        Ok(())
    }

    fn validate_indice(ctx: &ExecutionContext) -> Result<(), EvalError> {
        if ctx.indice.modules.is_empty() {
            return Ok(());
        }

        let mut mod_map: HashMap<&str, &ModuloItem> = HashMap::new();
        for m in &ctx.modulos {
            mod_map.insert(m.nombre.as_str(), m);
        }

        let mut index_names: HashSet<&str> = HashSet::new();
        let mut deps_map: HashMap<&str, &[String]> = HashMap::new();
        for entry in &ctx.indice.modules {
            index_names.insert(entry.name.as_str());
            deps_map.insert(entry.name.as_str(), entry.deps.as_slice());
        }

        for entry in &ctx.indice.modules {
            let Some(m) = mod_map.get(entry.name.as_str()) else {
                return Err(EvalError::IndexModuleNotFound {
                    name: entry.name.clone(),
                });
            };

            let actual = m
                .hash
                .clone()
                .unwrap_or_else(|| compute_module_hash(&m.recurso));
            let expected_norm = normalize_blake3_hash(&entry.hash);
            let actual_norm = normalize_blake3_hash(&actual);
            if expected_norm.is_empty() || expected_norm != actual_norm {
                return Err(EvalError::IndexHashMismatch {
                    name: entry.name.clone(),
                    expected: entry.hash.clone(),
                    actual,
                });
            }

            for dep in &entry.deps {
                let dep_str = dep.as_str();
                if !index_names.contains(dep_str) && !mod_map.contains_key(dep_str) {
                    return Err(EvalError::IndexDependencyNotFound {
                        module: entry.name.clone(),
                        dep: dep.clone(),
                    });
                }
            }
        }

        // Detectar ciclos en el DAG mediante DFS de 3 colores (0=no visitado, 1=visitando, 2=listo)
        let mut state: HashMap<&str, u8> = HashMap::new();
        for entry in &ctx.indice.modules {
            Self::dfs_indice_cycle(entry.name.as_str(), &deps_map, &mut state)?;
        }

        Ok(())
    }

    fn dfs_indice_cycle<'a>(
        node: &'a str,
        deps_map: &HashMap<&'a str, &'a [String]>,
        state: &mut HashMap<&'a str, u8>,
    ) -> Result<(), EvalError> {
        match state.get(node).copied().unwrap_or(0) {
            1 => {
                return Err(EvalError::IndexCycleDetected {
                    module: node.to_string(),
                });
            }
            2 => return Ok(()),
            _ => {}
        }

        state.insert(node, 1);
        if let Some(deps) = deps_map.get(node) {
            for dep in *deps {
                Self::dfs_indice_cycle(dep.as_str(), deps_map, state)?;
            }
        }
        state.insert(node, 2);
        Ok(())
    }

    fn validate_module_calls(ctx: &mut ExecutionContext) -> Result<(), EvalError> {
        let calls = ctx.module_calls.clone();
        for call in calls {
            Self::authorize_module_action(
                ctx,
                &call.module,
                call.required_capability.as_deref(),
                &call.action,
            )?;
            if is_network_module_action(&call.action) {
                let (dato, destino, protocolo) = parse_network_call_target(
                    &call.action,
                    call.required_capability.as_deref(),
                    ctx.telemetria.as_ref(),
                );
                let telemetria = ctx.telemetria.clone();
                Self::authorize_network_request(
                    telemetria.as_ref(),
                    &call.module,
                    &dato,
                    &destino,
                    &protocolo,
                    None,
                    &mut ctx.historial_telemetria,
                )?;
            }
            ctx.log(format!(
                "llamar: {} -> {} autorizado",
                call.module, call.action
            ));
        }
        Ok(())
    }

    /// Enforce de la política declarativa `TELEMETRIA:` sobre cualquier solicitud de red.
    /// Si el archivo no declara `TELEMETRIA:` o la solicitud viola la whitelist/prohibidos/rango,
    /// registra el bloqueo en `historial_telemetria` y retorna `Err(EvalError)`.
    pub fn authorize_network_request(
        telemetria: Option<&TelemetriaBlock>,
        modulo: &str,
        dato: &str,
        destino: &str,
        protocolo: &str,
        valor_num: Option<f64>,
        historial_log: &mut Vec<TelemetriaLogEntry>,
    ) -> Result<(), EvalError> {
        let mod_clean = if modulo.trim().is_empty() {
            "runtime"
        } else {
            modulo.trim()
        };
        let dato_clean = dato.trim();
        let dest_clean = destino.trim();
        let proto_clean = protocolo.trim();

        let Some(policy) = telemetria else {
            let motivo = format!(
                "el archivo .koko no declara bloque TELEMETRIA para '{}'",
                if dest_clean.is_empty() {
                    dato_clean
                } else {
                    dest_clean
                }
            );
            historial_log.push(TelemetriaLogEntry {
                modulo: mod_clean.to_string(),
                dato: dato_clean.to_string(),
                destino: dest_clean.to_string(),
                protocolo: proto_clean.to_string(),
                permitido: false,
                motivo,
            });
            return Err(EvalError::TelemetryRequired {
                modulo: mod_clean.to_string(),
                action: if dest_clean.is_empty() {
                    dato_clean.to_string()
                } else {
                    dest_clean.to_string()
                },
            });
        };

        let mut push_blocked = |motivo: &str| {
            historial_log.push(TelemetriaLogEntry {
                modulo: mod_clean.to_string(),
                dato: dato_clean.to_string(),
                destino: dest_clean.to_string(),
                protocolo: proto_clean.to_string(),
                permitido: false,
                motivo: motivo.to_string(),
            });
            Err(EvalError::TelemetryViolation {
                modulo: mod_clean.to_string(),
                dato: dato_clean.to_string(),
                destino: dest_clean.to_string(),
                motivo: motivo.to_string(),
            })
        };

        if policy
            .datos_prohibidos
            .iter()
            .any(|p| p.trim().eq_ignore_ascii_case(dato_clean))
        {
            return push_blocked("Dato prohibido explícitamente en DATOS_PROHIBIDOS");
        }

        if dest_clean.is_empty() {
            return push_blocked("Destino vacío no autorizado en TELEMETRIA.DESTINOS");
        }

        let matching_entries: Vec<&TelemetriaWhitelistEntry> = policy
            .whitelist
            .iter()
            .filter(|w| telemetry_destination_matches(&w.destino, dest_clean))
            .collect();

        if matching_entries.is_empty() {
            return push_blocked("Destino no autorizado en TELEMETRIA.DESTINOS");
        }

        let entry_opt = if dato_clean.is_empty() {
            matching_entries
                .iter()
                .copied()
                .find(|w| telemetry_protocol_matches(&w.protocolo, proto_clean, dest_clean))
        } else {
            matching_entries
                .iter()
                .copied()
                .find(|w| w.dato.trim().eq_ignore_ascii_case(dato_clean))
        };

        let Some(matched) = entry_opt else {
            return if dato_clean.is_empty() {
                push_blocked("Protocolo no autorizado para el destino declarado")
            } else {
                push_blocked("Dato no autorizado en TELEMETRIA.DATOS_PERMITIDOS")
            };
        };

        if !telemetry_protocol_matches(&matched.protocolo, proto_clean, dest_clean) {
            return push_blocked(&format!(
                "Protocolo '{}' incompatible con '{}'",
                proto_clean, matched.protocolo
            ));
        }

        if let Some(num) = valor_num {
            if let Some(dato_spec) = policy
                .datos_permitidos
                .iter()
                .find(|d| d.nombre.trim().eq_ignore_ascii_case(dato_clean))
            {
                if let Some(ref rango_raw) = dato_spec.rango {
                    if !telemetry_value_in_range(num, rango_raw) {
                        return push_blocked(&format!(
                            "Valor {} fuera de rango permitido '{}'",
                            num, rango_raw
                        ));
                    }
                }
            }
        }

        historial_log.push(TelemetriaLogEntry {
            modulo: mod_clean.to_string(),
            dato: if dato_clean.is_empty() {
                matched.dato.clone()
            } else {
                dato_clean.to_string()
            },
            destino: dest_clean.to_string(),
            protocolo: if proto_clean.is_empty() {
                matched.protocolo.clone()
            } else {
                proto_clean.to_string()
            },
            permitido: true,
            motivo: "Whitelist TELEMETRIA verificada".to_string(),
        });

        Ok(())
    }

    // ---- Helpers ----

    fn param_to_value(p: &Parametro) -> Value {
        match p {
            Parametro::Integer(i) => Value::Integer(*i),
            Parametro::Number(n) => Value::Number(*n),
            Parametro::Hertz(hz) => Value::Number(*hz),
            Parametro::String(s) => Value::String(s.clone()),
            Parametro::Identifier(s) => Value::String(s.clone()),
            Parametro::Reference(s) => Value::String(format!("@{}", s)),
            Parametro::Array(arr) => Value::Array(arr.iter().map(Self::param_to_value).collect()),
            Parametro::KeyValue(kv) => Value::String(format!("{}:{:?}", kv.key, kv.value)),
            Parametro::BinaryOp { .. } => Value::Null,
            Parametro::ResiduoData(rd) => {
                Value::String(format!("data:{};base64,{}", rd.mime_type, rd.base64))
            }
        }
    }
}

fn value_kind(v: &Value) -> &'static str {
    match v {
        Value::Null => "Null",
        Value::Bool(_) => "Bool",
        Value::Integer(_) => "Integer",
        Value::Number(_) => "Number",
        Value::String(_) => "String",
        Value::Vector8(_) => "Vector8",
        Value::Array(_) => "Array",
        Value::Effect { .. } => "Effect",
    }
}

/// Normaliza Hz al rango [0, 1] usando la tabla Solfeggio.
fn normalize_solfeggio(hz: f64) -> f64 {
    const TABLE: &[(f64, f64)] = &[
        (174.0, 0.0),
        (285.0, 0.125),
        (396.0, 0.25),
        (417.0, 0.375),
        (528.0, 0.5),
        (639.0, 0.625),
        (741.0, 0.75),
        (852.0, 0.875),
        (963.0, 1.0),
    ];
    TABLE
        .iter()
        .min_by(|(a, _), (b, _)| {
            (a - hz)
                .abs()
                .partial_cmp(&(b - hz).abs())
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .map(|(_, v)| *v)
        .unwrap_or(0.5)
}

// ============================================================================
// FASE E.4: SEEDS APLICABLES (DELTA UPDATES INCREMENTALES)
// ============================================================================

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SeedError {
    SignatureInvalid(String),
    TargetMismatch {
        expected: String,
        actual: String,
    },
    BeforeRootMismatch {
        expected: String,
        actual: String,
    },
    ModuleNotFound(String),
    ModuleHashMismatch {
        module: String,
        expected: String,
        actual: String,
    },
    PatchHashMismatch {
        module: String,
        expected: String,
        actual: String,
    },
    AfterRootMismatch {
        expected: String,
        actual: String,
    },
    Parse(String),
}

impl fmt::Display for SeedError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SeedError::SignatureInvalid(reason) => {
                write!(f, "SignatureInvalid: firma del seed inválida ({})", reason)
            }
            SeedError::TargetMismatch { expected, actual } => write!(
                f,
                "TargetMismatch: el seed apunta al target '{}', pero el .koko actual es '{}'",
                expected, actual
            ),
            SeedError::BeforeRootMismatch { expected, actual } => write!(
                f,
                "BeforeRootMismatch: before_root esperado '{}', raíz actual '{}'",
                expected, actual
            ),
            SeedError::ModuleNotFound(name) => write!(
                f,
                "ModuleNotFound: módulo '{}' no existe en el .koko actual",
                name
            ),
            SeedError::ModuleHashMismatch {
                module,
                expected,
                actual,
            } => write!(
                f,
                "ModuleHashMismatch: módulo '{}' tiene hash '{}' pero el seed esperaba '{}'",
                module, actual, expected
            ),
            SeedError::PatchHashMismatch {
                module,
                expected,
                actual,
            } => write!(
                f,
                "PatchHashMismatch: patch para '{}' produce hash '{}' distinto de '{}'",
                module, actual, expected
            ),
            SeedError::AfterRootMismatch { expected, actual } => write!(
                f,
                "AfterRootMismatch: after_root esperado '{}', resultado recalculado '{}'",
                expected, actual
            ),
            SeedError::Parse(msg) => write!(f, "Parse: {}", msg),
        }
    }
}

impl std::error::Error for SeedError {}

#[derive(Debug, Clone, PartialEq)]
pub struct Koko {
    pub rima: Rima,
    pub indice: IndexBlock,
    pub modulos: Vec<ModuloItem>,
    pub historial: HistorialBlock,
    pub root_hash: String,
    pub origin_root: Option<String>,
}

impl Koko {
    pub fn from_source(source: &str) -> Result<Self, SeedError> {
        let rima = Parser::parse(source).map_err(|e| SeedError::Parse(e.to_string()))?;
        Ok(Self::from_rima(&rima))
    }

    pub fn from_rima(rima: &Rima) -> Self {
        let mut indice = IndexBlock::default();
        let mut modulos = Vec::new();
        let mut historial = HistorialBlock::default();

        for stmt in &rima.statements {
            match &stmt.node {
                StatementKind::Index(idx) => {
                    indice.modules.extend(idx.modules.clone());
                }
                StatementKind::Modulos(mods) => {
                    modulos.extend(mods.clone());
                }
                StatementKind::Historial(h) => {
                    historial.seeds.extend(h.seeds.clone());
                    historial.seed_entries.extend(h.seed_entries.clone());
                }
                StatementKind::Seed(seed) => {
                    if let Some(ref id) = seed.id {
                        if !id.is_empty() {
                            historial.seeds.push(id.clone());
                        }
                    }
                    historial.seed_entries.push(seed.clone());
                }
                _ => {}
            }
        }

        if indice.modules.is_empty() && !modulos.is_empty() {
            for m in &modulos {
                indice.modules.push(ModuleEntry {
                    name: m.nombre.clone(),
                    hash: m
                        .hash
                        .clone()
                        .unwrap_or_else(|| compute_module_hash(&m.recurso)),
                    size_bytes: m.recurso.len() as u64,
                    deps: Vec::new(),
                    capacidades: m.capacidades.clone(),
                    puede_llamar: m.puede_llamar.clone(),
                    no_puede_llamar: m.no_puede_llamar.clone(),
                    descripcion: m.descripcion.clone(),
                });
            }
        }

        let root_hash = compute_indice_root(&indice);
        Self {
            rima: rima.clone(),
            indice,
            modulos,
            historial,
            root_hash,
            origin_root: None,
        }
    }

    pub fn root(&self) -> &str {
        &self.root_hash
    }

    pub fn evaluate(&self) -> Result<EvaluationResult, EvalError> {
        Evaluator::evaluate(&self.rima)
    }
}

pub fn verify_seed_signature(
    seed: &Seed,
    expected_public_key: Option<&[u8]>,
) -> Result<bool, SeedError> {
    let Some(ref firma) = seed.firma else {
        if expected_public_key.is_some() {
            return Err(SeedError::SignatureInvalid(
                "falta bloque FIRMA en el seed".into(),
            ));
        }
        return Ok(false);
    };

    if !firma.algoritmo.trim().eq_ignore_ascii_case("ML-DSA-44") {
        return Err(SeedError::SignatureInvalid(format!(
            "algoritmo no soportado: '{}'",
            firma.algoritmo
        )));
    }

    let payload = canonical_seed_payload(seed);
    let declared_hash_raw = firma
        .hash
        .as_deref()
        .ok_or_else(|| SeedError::SignatureInvalid("falta campo Hash en firma del seed".into()))?
        .trim();

    let declared_hex = declared_hash_raw
        .strip_prefix("blake3:")
        .or_else(|| {
            if declared_hash_raw.len() >= 7
                && declared_hash_raw[..7].eq_ignore_ascii_case("blake3:")
            {
                Some(&declared_hash_raw[7..])
            } else {
                None
            }
        })
        .ok_or_else(|| {
            SeedError::SignatureInvalid("Hash de firma debe usar prefijo blake3:".into())
        })?;

    if declared_hex.len() != 64 || !declared_hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(SeedError::SignatureInvalid(
            "formato de hash BLAKE3 inválido".into(),
        ));
    }

    let computed_hex = blake3::hash(payload.as_bytes()).to_hex().to_string();
    if !declared_hex.eq_ignore_ascii_case(&computed_hex) {
        return Err(SeedError::SignatureInvalid(
            "hash BLAKE3 del seed no coincide con el payload".into(),
        ));
    }

    let sello_b64 = firma
        .sello
        .as_deref()
        .ok_or_else(|| SeedError::SignatureInvalid("falta campo Sello en firma del seed".into()))?;
    let sig_bytes = decode_base64(sello_b64)
        .map_err(|_| SeedError::SignatureInvalid("Sello Base64 malformado".into()))?;
    let sig_arr: [u8; SIG_LEN] = sig_bytes
        .try_into()
        .map_err(|_| SeedError::SignatureInvalid("longitud de firma ML-DSA-44 inválida".into()))?;

    let pk_bytes: Vec<u8> = if let Some(ref pk_b64) = firma.public_key {
        let decoded_pk = decode_base64(pk_b64)
            .map_err(|_| SeedError::SignatureInvalid("PublicKey Base64 malformada".into()))?;
        if let Some(expected_pk) = expected_public_key {
            if decoded_pk.as_slice() != expected_pk {
                return Err(SeedError::SignatureInvalid(
                    "PublicKey embebida no coincide con la llave esperada".into(),
                ));
            }
        }
        decoded_pk
    } else if let Some(expected_pk) = expected_public_key {
        expected_pk.to_vec()
    } else {
        return Err(SeedError::SignatureInvalid(
            "falta PublicKey para verificar el Sello del seed".into(),
        ));
    };

    let pk_arr: [u8; PK_LEN] = pk_bytes.try_into().map_err(|_| {
        SeedError::SignatureInvalid("longitud de llave pública ML-DSA-44 inválida".into())
    })?;
    let pk = ml_dsa_44::PublicKey::try_from_bytes(pk_arr)
        .map_err(|_| SeedError::SignatureInvalid("llave pública ML-DSA-44 inválida".into()))?;

    if !pk.verify(payload.as_bytes(), &sig_arr, b"") {
        return Err(SeedError::SignatureInvalid(
            "firma ML-DSA-44 inválida".into(),
        ));
    }

    Ok(true)
}

pub fn aplicar_seed(koko_actual: &Koko, seed: &Seed) -> Result<Koko, SeedError> {
    aplicar_seed_with_public_key(koko_actual, seed, None)
}

pub fn aplicar_seed_with_public_key(
    koko_actual: &Koko,
    seed: &Seed,
    expected_public_key: Option<&[u8]>,
) -> Result<Koko, SeedError> {
    // 1. Verificar firma del autor del seed (si está firmado o se exige PK)
    verify_seed_signature(seed, expected_public_key)?;

    // 2. Verificar target y before_root contra el hash actual del .koko
    let actual_root = compute_indice_root(&koko_actual.indice);
    let actual_root_norm = normalize_blake3_hash(&actual_root);

    if !seed.target.trim().is_empty() {
        let target_norm = normalize_blake3_hash(&seed.target);
        let origin_matches = koko_actual
            .origin_root
            .as_deref()
            .is_some_and(|orig| normalize_blake3_hash(orig) == target_norm);
        if !origin_matches && target_norm != actual_root_norm {
            return Err(SeedError::TargetMismatch {
                expected: seed.target.clone(),
                actual: koko_actual
                    .origin_root
                    .clone()
                    .unwrap_or_else(|| actual_root.clone()),
            });
        }
    }

    let before_norm = normalize_blake3_hash(&seed.before_root);
    if before_norm.is_empty() || before_norm != actual_root_norm {
        return Err(SeedError::BeforeRootMismatch {
            expected: seed.before_root.clone(),
            actual: actual_root,
        });
    }

    // 3. Reemplazar cada módulo modificado y 4. Recalcular hash BLAKE3
    let mut new_indice = koko_actual.indice.clone();
    let mut new_modulos = koko_actual.modulos.clone();

    for change in &seed.changes {
        let mod_pos = new_modulos.iter().position(|m| m.nombre == change.module);
        let idx_pos = new_indice
            .modules
            .iter()
            .position(|e| e.name == change.module);

        if mod_pos.is_none() && idx_pos.is_none() {
            return Err(SeedError::ModuleNotFound(change.module.clone()));
        }

        let current_hash = idx_pos
            .map(|i| new_indice.modules[i].hash.clone())
            .or_else(|| {
                mod_pos.map(|i| {
                    new_modulos[i]
                        .hash
                        .clone()
                        .unwrap_or_else(|| compute_module_hash(&new_modulos[i].recurso))
                })
            })
            .unwrap_or_default();

        if !change.hash_old.trim().is_empty()
            && normalize_blake3_hash(&change.hash_old) != normalize_blake3_hash(&current_hash)
        {
            return Err(SeedError::ModuleHashMismatch {
                module: change.module.clone(),
                expected: change.hash_old.clone(),
                actual: current_hash,
            });
        }

        let new_hash = compute_module_hash(&change.patch);
        if !change.hash_new.trim().is_empty()
            && normalize_blake3_hash(&change.hash_new) != normalize_blake3_hash(&new_hash)
        {
            return Err(SeedError::PatchHashMismatch {
                module: change.module.clone(),
                expected: change.hash_new.clone(),
                actual: new_hash,
            });
        }

        if let Some(mi) = mod_pos {
            new_modulos[mi].recurso = change.patch.clone();
            new_modulos[mi].hash = Some(new_hash.clone());
        }
        if let Some(ii) = idx_pos {
            new_indice.modules[ii].hash = new_hash;
            new_indice.modules[ii].size_bytes = change.patch.len() as u64;
        }
    }

    // 5. Recalcular el hash del INDICE completo
    let new_root = compute_indice_root(&new_indice);

    // 6. Verificar que el resultado tiene seed.after_root
    let after_norm = normalize_blake3_hash(&seed.after_root);
    if after_norm.is_empty() || after_norm != normalize_blake3_hash(&new_root) {
        return Err(SeedError::AfterRootMismatch {
            expected: seed.after_root.clone(),
            actual: new_root,
        });
    }

    // 7. Sincronizar AST Rima e HistorialBlock
    let mut new_rima = koko_actual.rima.clone();
    let mut updated_indice_stmt = false;
    for stmt in &mut new_rima.statements {
        match &mut stmt.node {
            StatementKind::Index(idx) if !updated_indice_stmt => {
                *idx = new_indice.clone();
                updated_indice_stmt = true;
            }
            StatementKind::Modulos(mods) => {
                for m in mods.iter_mut() {
                    if let Some(updated) = new_modulos.iter().find(|nm| nm.nombre == m.nombre) {
                        *m = updated.clone();
                    }
                }
            }
            _ => {}
        }
    }

    let mut new_historial = koko_actual.historial.clone();
    let seed_label = seed
        .id
        .clone()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| seed.after_root.clone());
    if !seed_label.is_empty() && !new_historial.seeds.iter().any(|s| s == &seed_label) {
        new_historial.seeds.push(seed_label);
    }
    let already_recorded = new_historial.seed_entries.iter().any(|existing| {
        normalize_blake3_hash(&existing.before_root) == before_norm
            && normalize_blake3_hash(&existing.after_root) == after_norm
    });
    if !already_recorded {
        new_historial.seed_entries.push(seed.clone());
    }

    Ok(Koko {
        rima: new_rima,
        indice: new_indice,
        modulos: new_modulos,
        historial: new_historial,
        root_hash: new_root,
        origin_root: koko_actual.origin_root.clone().or(Some(actual_root)),
    })
}

fn normalize_blake3_hash(raw: &str) -> String {
    crate::kscript::ast::normalize_blake3_hash(raw)
}

fn merge_unique_strings(target: &mut Vec<String>, extra: &[String]) {
    for val in extra {
        if !target.iter().any(|existing| existing == val) {
            target.push(val.clone());
        }
    }
}

fn capability_action_matches(pattern: &str, action: &str) -> bool {
    let p = pattern.trim();
    let a = action.trim();
    if p.is_empty() || a.is_empty() {
        return false;
    }
    if p == "*" || p == a {
        return true;
    }
    if let Some(prefix) = p.strip_suffix(".*") {
        return a == prefix || (a.starts_with(prefix) && a[prefix.len()..].starts_with('.'));
    }
    !p.contains('.') && a.starts_with(p) && a[p.len()..].starts_with('.')
}

fn capability_matches(declared: &str, required: &str) -> bool {
    let d = declared.trim();
    let r = required.trim();
    if d.is_empty() || r.is_empty() {
        return false;
    }
    if d == "*" || d == r {
        return true;
    }
    if let Some(scope) = d.strip_suffix(":*") {
        return r == scope || (r.starts_with(scope) && r[scope.len()..].starts_with(':'));
    }
    false
}

fn authorize_module_policy(
    modulos: &[ModuloItem],
    indice: &IndexBlock,
    module_name: &str,
    required_capability: Option<&str>,
    action: &str,
) -> Result<(), EvalError> {
    let mut capacidades: Vec<String> = Vec::new();
    let mut puede_llamar: Vec<String> = Vec::new();
    let mut no_puede_llamar: Vec<String> = Vec::new();
    let mut restringido = false;

    if let Some(m) = modulos.iter().find(|m| m.nombre == module_name) {
        merge_unique_strings(&mut capacidades, &m.capacidades);
        merge_unique_strings(&mut puede_llamar, &m.puede_llamar);
        merge_unique_strings(&mut no_puede_llamar, &m.no_puede_llamar);
        restringido |= m.restringido;
    }
    if let Some(entry) = indice.modules.iter().find(|e| e.name == module_name) {
        merge_unique_strings(&mut capacidades, &entry.capacidades);
        merge_unique_strings(&mut puede_llamar, &entry.puede_llamar);
        merge_unique_strings(&mut no_puede_llamar, &entry.no_puede_llamar);
    }

    restringido = restringido
        || !capacidades.is_empty()
        || !puede_llamar.is_empty()
        || !no_puede_llamar.is_empty();

    if !restringido {
        return Ok(());
    }

    let action_trimmed = action.trim();
    if !action_trimmed.is_empty()
        && no_puede_llamar
            .iter()
            .any(|p| capability_action_matches(p, action_trimmed))
    {
        return Err(EvalError::ExplicitlyForbidden {
            module: module_name.to_string(),
            action: action_trimmed.to_string(),
        });
    }

    if let Some(cap) = required_capability {
        let cap_trimmed = cap.trim();
        if !cap_trimmed.is_empty()
            && !capacidades
                .iter()
                .any(|d| capability_matches(d, cap_trimmed))
        {
            return Err(EvalError::CapabilityDenied {
                module: module_name.to_string(),
                capability: cap_trimmed.to_string(),
            });
        }
    }

    if !action_trimmed.is_empty()
        && !puede_llamar
            .iter()
            .any(|p| capability_action_matches(p, action_trimmed))
    {
        return Err(EvalError::CallNotAllowed {
            module: module_name.to_string(),
            action: action_trimmed.to_string(),
        });
    }

    Ok(())
}

fn is_network_module_action(action: &str) -> bool {
    let lower = action.trim().to_ascii_lowercase();
    lower.starts_with("red.")
        || lower.starts_with("net.")
        || lower.starts_with("network.")
        || lower.starts_with("telemetria.")
        || lower.starts_with("http.")
        || lower.starts_with("https.")
        || lower.starts_with("ws.")
        || lower.starts_with("wss.")
        || matches!(
            lower.as_str(),
            "fetch"
                | "xhr"
                | "xmlhttprequest"
                | "websocket"
                | "sendbeacon"
                | "webtransport"
                | "eventsource"
        )
}

fn parse_network_call_target(
    action: &str,
    required_capability: Option<&str>,
    telemetria: Option<&TelemetriaBlock>,
) -> (String, String, String) {
    let mut dato = String::new();
    if let Some(cap) = required_capability {
        let cap_trim = cap.trim();
        if let Some((_, rhs)) = cap_trim.split_once(':') {
            let rhs_trim = rhs.trim();
            if !rhs_trim.is_empty() && !matches!(rhs_trim, "write" | "read" | "send") {
                dato = rhs_trim.to_string();
            }
        }
    }
    if dato.is_empty() {
        if let Some(t) = telemetria {
            if let Some(first_dato) = t.datos_permitidos.first() {
                dato = first_dato.nombre.clone();
            }
        }
    }
    if dato.is_empty() {
        dato = action.trim().to_string();
    }

    let (destino, protocolo) = if let Some(t) = telemetria {
        if let Some(first_dest) = t.destinos.first() {
            (first_dest.url.clone(), first_dest.protocolo.clone())
        } else {
            (action.trim().to_string(), "HTTPS".to_string())
        }
    } else {
        (action.trim().to_string(), "HTTPS".to_string())
    };

    (dato, destino, protocolo)
}

fn normalize_url_base(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    trimmed
        .split(['?', '#'])
        .next()
        .unwrap_or(trimmed)
        .to_ascii_lowercase()
}

fn extract_url_host(raw: &str) -> Option<String> {
    let lower = raw.trim().to_ascii_lowercase();
    let after_scheme = lower
        .split_once("://")
        .map(|(_, rest)| rest)
        .unwrap_or(&lower);
    let authority = after_scheme.split(['/', '?', '#']).next()?;
    if authority.is_empty() {
        None
    } else {
        Some(authority.to_string())
    }
}

fn telemetry_destination_matches(declared_url: &str, requested_url: &str) -> bool {
    let dec = normalize_url_base(declared_url);
    let req = normalize_url_base(requested_url);
    if dec.is_empty() || req.is_empty() {
        return false;
    }
    if dec == "*" || dec == req {
        return true;
    }
    if req.starts_with(&format!("{}/", dec)) {
        return true;
    }
    if let (Some(dec_host), Some(req_host)) = (extract_url_host(&dec), extract_url_host(&req)) {
        if dec_host == req_host && !dec.contains('/') {
            return true;
        }
    }
    false
}

fn telemetry_protocol_matches(declared_proto: &str, requested_proto: &str, url: &str) -> bool {
    let dec = declared_proto.trim().to_ascii_uppercase();
    let req = requested_proto.trim().to_ascii_uppercase();
    if dec.is_empty() || dec == "*" {
        return true;
    }
    let effective_req = if req.is_empty() {
        let lower_url = url.trim().to_ascii_lowercase();
        if lower_url.starts_with("wss://") {
            "WSS".to_string()
        } else if lower_url.starts_with("ws://") {
            "WS".to_string()
        } else if lower_url.starts_with("https://") {
            "HTTPS".to_string()
        } else if lower_url.starts_with("http://") {
            "HTTP".to_string()
        } else {
            dec.clone()
        }
    } else {
        req
    };

    if dec == effective_req {
        return true;
    }

    match dec.as_str() {
        "HTTPS" | "FETCH" | "XHR" | "BEACON" | "EVENTSOURCE" => {
            matches!(
                effective_req.as_str(),
                "HTTPS" | "FETCH" | "XHR" | "BEACON" | "EVENTSOURCE" | "WEBTRANSPORT"
            )
        }
        "HTTP" => matches!(
            effective_req.as_str(),
            "HTTP" | "HTTPS" | "FETCH" | "XHR" | "BEACON" | "EVENTSOURCE"
        ),
        "WSS" | "WEBSOCKET" => matches!(effective_req.as_str(), "WSS" | "WEBSOCKET"),
        "WS" => matches!(effective_req.as_str(), "WS" | "WSS" | "WEBSOCKET"),
        "WEBTRANSPORT" => matches!(effective_req.as_str(), "WEBTRANSPORT" | "HTTPS"),
        "MQTT/TLS" | "MQTTS" => {
            matches!(
                effective_req.as_str(),
                "MQTT/TLS" | "MQTTS" | "WSS" | "HTTPS"
            )
        }
        _ => false,
    }
}

fn telemetry_value_in_range(value: f64, range_spec: &str) -> bool {
    let clean = range_spec.trim();
    let Some((min_str, max_str)) = clean.split_once("..") else {
        return true;
    };
    let Ok(min_val) = min_str.trim().parse::<f64>() else {
        return true;
    };
    let Ok(max_val) = max_str.trim().parse::<f64>() else {
        return true;
    };
    value.is_finite() && value >= min_val && value <= max_val
}

// ============================================================================
// TESTS
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kscript::parser::Parser;

    fn eval(src: &str) -> Result<EvaluationResult, EvalError> {
        let rima = Parser::parse(src).map_err(|e| EvalError::Other(e.to_string()))?;
        Evaluator::evaluate(&rima)
    }

    #[test]
    fn test_empty_program() {
        let result = eval("RIMA: vacio\n").unwrap();
        // Estado por defecto: ética 0.85, resto 0
        assert!((result.final_state[4] - 0.85).abs() < 1e-9);
        assert!(result.invariants_preserved);
    }

    #[test]
    fn test_hello_world_koko() {
        let src = r#"
RIMA: HelloWorld_v2
VERSION: "2.0.0-hello"
AUTOR: "Mariano_Leguiza"
INVARIANT: Etica >= 0.85
INVARIANT: Incertidumbre <= 0.50
FRECUENCIAS: 0.174 | 0.285 | 0.396 | 0.417 | 0.432 | 0.528 | 0.639 | 0.741 | 0.852 | 0.963
TOPOLOGICOS: Nombre["Hello World Fractal"] | Genero[Visualizador]
RESONANCIA: Vector[0.4, 0.15, 0.5, 0.2, 0.95, 0.1, 0.528, 0.08]
PESOS: Topologicos[0.30] | Causales[0.00] | Resonancia[0.70] | Interferencia[0.00]
"#;
        let result = eval(src).unwrap();
        assert!((result.final_state[0] - 0.4).abs() < 1e-9);
        assert!((result.final_state[6] - 0.528).abs() < 1e-9);
        assert!(result.final_state[4] >= 0.85);
        assert!(result.poincare_norm < 0.999);
        assert!(result.weights.is_some());
        assert_eq!(result.topology.len(), 2);
    }

    #[test]
    fn test_command_with_hz() {
        let result = eval("Armonizar: Suelo_Biotico[528Hz]").unwrap();
        // 528Hz → resonancia 0.5
        assert!((result.final_state[6] - 0.5).abs() < 1e-9);
        // Verbo Armonizar → alias de Modular (59), ética al piso (0.88)
        assert!(result.final_state[4] >= 0.85);
    }

    #[test]
    fn test_command_visualizar_returns_effect() {
        let result = eval("Visualizar: Lienzo_Espacial").unwrap();
        match &result.last_value {
            Value::Effect { kind, .. } => assert_eq!(kind, "render"),
            other => panic!("se esperaba Effect(render), fue {:?}", other),
        }
    }

    #[test]
    fn test_pipeline() {
        let result = eval("Sentir: Clima_termica >> Visualizar: Lienzo").unwrap();
        // El último valor es del segundo comando
        match &result.last_value {
            Value::Effect { kind, .. } => assert_eq!(kind, "render"),
            other => panic!("se esperaba Effect, fue {:?}", other),
        }
    }

    #[test]
    fn test_invariant_violation_ethics() {
        // Intentar bajar ética por debajo de 0.85 vía resonancia
        let src = r#"
RIMA: bad
INVARIANT: Etica >= 0.85
RESONANCIA: Vector[0.4, 0.15, 0.5, 0.2, 0.5, 0.1, 0.528, 0.08]
"#;
        // El evaluador debe forzar ética >= 0.85 (no violar)
        let result = eval(src).unwrap();
        assert!(result.final_state[4] >= 0.85);
    }

    #[test]
    fn test_invariant_violation_uncertainty() {
        // Incertidumbre > 0.5 debe violar
        let src = r#"
RIMA: bad
INVARIANT: Incertidumbre <= 0.50
RESONANCIA: Vector[0.4, 0.15, 0.5, 0.2, 0.95, 0.1, 0.528, 0.9]
"#;
        let result = eval(src);
        assert!(matches!(result, Err(EvalError::InvariantViolation { .. })));
    }

    #[test]
    fn test_poincare_projection() {
        // Coordenadas fuera de la bola deben proyectarse
        let src = r#"
RIMA: outside
RESONANCIA: Vector[5.0, 5.0, 5.0, 5.0, 0.95, 0.1, 0.528, 0.08]
"#;
        let result = eval(src).unwrap();
        assert!(result.poincare_norm < 0.999);
    }

    #[test]
    fn test_weights_invalid_rejected() {
        let src = r#"
RIMA: bad_weights
PESOS: Topologicos[0.5] | Causales[0.5] | Resonancia[0.5] | Interferencia[0.5]
"#;
        let result = eval(src);
        assert!(matches!(result, Err(EvalError::WeightsInvalid(_))));
    }

    #[test]
    fn test_unknown_verb_rejected() {
        let result = eval("InventadoXYZ: Suelo_Biotico");
        assert!(matches!(result, Err(EvalError::UnknownVerb(_))));
    }

    #[test]
    fn test_solfeggio_normalization() {
        assert!((normalize_solfeggio(174.0) - 0.0).abs() < 1e-9);
        assert!((normalize_solfeggio(528.0) - 0.5).abs() < 1e-9);
        assert!((normalize_solfeggio(963.0) - 1.0).abs() < 1e-9);
        assert!((normalize_solfeggio(500.0) - 0.5).abs() < 1e-9); // más cerca de 528
    }

    #[test]
    fn test_ethics_floor_from_verb() {
        // Guardar tiene ethical_floor 0.92 en el diccionario
        let result = eval("Guardar: Archivo_Imagen").unwrap();
        assert!(result.final_state[4] >= 0.92);
    }

    #[test]
    fn test_history_recorded() {
        let result = eval("Armonizar: Suelo_Biotico[528Hz]").unwrap();
        assert!(!result.history.is_empty());
        assert!(result.history.iter().any(|h| h.contains("exec:")));
    }

    #[test]
    fn test_lote1_non_core_verbs() {
        let r_create = eval("Crear: Nuevo_Objeto").unwrap();
        assert!(r_create.final_state[0] > 0.0);
        assert!(matches!(
            &r_create.last_value,
            Value::Effect { kind, .. } if kind == "create"
        ));

        let r_destroy = eval("Destruir: Objeto_Viejo").unwrap();
        assert!(r_destroy.final_state[0] < 0.0);
        assert!(matches!(
            &r_destroy.last_value,
            Value::Effect { kind, .. } if kind == "destroy"
        ));

        let r_move = eval("Mover: Elemento").unwrap();
        assert!(r_move.final_state[2] > 0.0);
        assert!(matches!(
            &r_move.last_value,
            Value::Effect { kind, .. } if kind == "move"
        ));

        let r_copy = eval("Copiar: Elemento").unwrap();
        assert!(r_copy.final_state[5] >= 0.02);
        assert!(matches!(
            &r_copy.last_value,
            Value::Effect { kind, .. } if kind == "copy"
        ));

        let r_paste = eval("Pegar: Elemento").unwrap();
        assert!(r_paste.final_state[0] > 0.0);
        assert!(matches!(
            &r_paste.last_value,
            Value::Effect { kind, .. } if kind == "paste"
        ));

        let src_filter =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.95, 0.1, 0.5, 0.5]\nFiltrar: Senal";
        let r_filter = eval(src_filter).unwrap();
        assert!((r_filter.final_state[7] - 0.45).abs() < 1e-9);
        assert!(matches!(r_filter.last_value, Value::Vector8(_)));

        let src_sort =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.95, 0.1, 0.5, 0.5]\nOrdenar: Lista";
        let r_sort = eval(src_sort).unwrap();
        assert!((r_sort.final_state[7] - 0.40).abs() < 1e-9);
        assert!(matches!(r_sort.last_value, Value::Vector8(_)));

        let r_group = eval("Agrupar: Nodos").unwrap();
        assert!(r_group.final_state[2] > 0.0);
        assert!(matches!(r_group.last_value, Value::Vector8(_)));

        let r_open = eval("Abrir: Contexto").unwrap();
        assert!(r_open.final_state[1] > 0.0);
        assert!(matches!(
            &r_open.last_value,
            Value::Effect { kind, .. } if kind == "open"
        ));

        let r_close = eval("Cerrar: Contexto").unwrap();
        assert!(r_close.final_state[1] < 0.0);
        assert!(matches!(
            &r_close.last_value,
            Value::Effect { kind, .. } if kind == "close"
        ));
    }

    #[test]
    fn test_lote2_non_core_verbs() {
        let src_buscar =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.95, 0.1, 0.5, 0.5]\nBuscar: Patron";
        let r_buscar = eval(src_buscar).unwrap();
        assert!((r_buscar.final_state[1] - 0.15).abs() < 1e-9);
        assert!((r_buscar.final_state[7] - 0.45).abs() < 1e-9);
        assert!(matches!(r_buscar.last_value, Value::Vector8(_)));

        let src_analizar =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.95, 0.1, 0.5, 0.5]\nAnalizar: Memoria";
        let r_analizar = eval(src_analizar).unwrap();
        assert!((r_analizar.final_state[7] - 0.40).abs() < 1e-9);
        assert!(matches!(r_analizar.last_value, Value::Vector8(_)));

        let src_comparar =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.95, 0.1, 0.5, 0.5]\nComparar: Hash";
        let r_comparar = eval(src_comparar).unwrap();
        assert!(r_comparar.final_state[3] > 0.1);
        assert!((r_comparar.final_state[7] - 0.48).abs() < 1e-9);
        assert!(matches!(r_comparar.last_value, Value::Vector8(_)));

        let r_predecir = eval("Predecir: Tendencia").unwrap();
        assert!(r_predecir.final_state[1] > 0.0);
        assert!(r_predecir.final_state[3] > 0.05);
        assert!(matches!(
            &r_predecir.last_value,
            Value::Effect { kind, .. } if kind == "predict"
        ));

        let r_estilizar = eval("Estilizar: Interfaz").unwrap();
        assert!(r_estilizar.final_state[0] > 0.0);
        assert!(r_estilizar.final_state[2] > 0.0);
        assert!(matches!(
            &r_estilizar.last_value,
            Value::Effect { kind, .. } if kind == "style"
        ));

        let r_difuminar = eval("Difuminar: Fondo").unwrap();
        assert!((r_difuminar.final_state[7] - 0.08).abs() < 1e-9);
        assert!(r_difuminar.final_state[0] < 0.0);
        assert!(matches!(
            &r_difuminar.last_value,
            Value::Effect { kind, .. } if kind == "blur"
        ));

        let r_sombrear = eval("Sombrear: Tarjeta").unwrap();
        assert!(r_sombrear.final_state[5] >= 0.05);
        assert!(r_sombrear.final_state[2] > 0.0);
        assert!(matches!(
            &r_sombrear.last_value,
            Value::Effect { kind, .. } if kind == "shadow"
        ));

        let r_modelar = eval("Modelar: Malla_3D").unwrap();
        assert!(r_modelar.final_state[2] > 0.0);
        assert!(r_modelar.final_state[0] > 0.0);
        assert!(matches!(
            &r_modelar.last_value,
            Value::Effect { kind, .. } if kind == "model"
        ));

        let r_mapear = eval("Mapear: Topologia").unwrap();
        assert!(r_mapear.final_state[2] > 0.0);
        assert!(r_mapear.final_state[3] > 0.05);
        assert!(matches!(r_mapear.last_value, Value::Vector8(_)));

        let r_reflejar = eval("Reflejar: Simetria").unwrap();
        assert!(r_reflejar.final_state[2] > 0.0);
        assert!(r_reflejar.final_state[1] < 0.0);
        assert!(matches!(
            &r_reflejar.last_value,
            Value::Effect { kind, .. } if kind == "reflect"
        ));
    }

    #[test]
    fn test_lote3_non_core_verbs() {
        let src_enc =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.90, 0.1, 0.5, 0.5]\nEncriptar: Canal";
        let r_enc = eval(src_enc).unwrap();
        assert!((r_enc.final_state[7] - 0.45).abs() < 1e-9);
        assert!((r_enc.final_state[4] - 0.94).abs() < 1e-9);
        assert!(matches!(
            &r_enc.last_value,
            Value::Effect { kind, .. } if kind == "encrypt"
        ));

        let src_dec =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.90, 0.1, 0.5, 0.5]\nDesencriptar: Canal";
        let r_dec = eval(src_dec).unwrap();
        assert!((r_dec.final_state[7] - 0.52).abs() < 1e-9);
        assert!(r_dec.final_state[3] > 0.1);
        assert!(matches!(
            &r_dec.last_value,
            Value::Effect { kind, .. } if kind == "decrypt"
        ));

        let src_auth =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.90, 0.1, 0.5, 0.5]\nAutenticar: Firma";
        let r_auth = eval(src_auth).unwrap();
        assert!((r_auth.final_state[4] - 1.0).abs() < 1e-9);
        assert!((r_auth.final_state[7] - 0.45).abs() < 1e-9);
        assert!(matches!(
            &r_auth.last_value,
            Value::Effect { kind, .. } if kind == "authenticate"
        ));

        let r_authz = eval("Autorizar: Modulo").unwrap();
        assert!(r_authz.final_state[3] > 0.05);
        assert!((r_authz.final_state[4] - 0.95).abs() < 1e-9);
        assert!(matches!(
            &r_authz.last_value,
            Value::Effect { kind, .. } if kind == "authorize"
        ));

        let r_link = eval("Vincular: Nodos").unwrap();
        assert!(r_link.final_state[2] > 0.0);
        assert!(r_link.final_state[1] > 0.0);
        assert!(matches!(
            &r_link.last_value,
            Value::Effect { kind, .. } if kind == "link"
        ));

        let r_share = eval("Compartir: Pulso").unwrap();
        assert!((r_share.final_state[2] - 0.08).abs() < 1e-9);
        assert!((r_share.final_state[1] - 0.05).abs() < 1e-9);
        assert!(matches!(
            &r_share.last_value,
            Value::Effect { kind, .. } if kind == "share"
        ));

        let r_del = eval("Eliminar: Cache").unwrap();
        assert!(r_del.final_state[0] < 0.0);
        assert!(r_del.final_state[2] < 0.0);
        assert!(matches!(
            &r_del.last_value,
            Value::Effect { kind, .. } if kind == "delete"
        ));

        let src_restart =
            "RESONANCIA: Vector[0.2, 0.4, 0.2, 0.5, 0.95, 0.1, 0.5, 0.2]\nReiniciar: Sistema";
        let r_restart = eval(src_restart).unwrap();
        assert!((r_restart.final_state[1] - 0.0).abs() < 1e-9);
        assert!((r_restart.final_state[3] - 0.0).abs() < 1e-9);
        assert!(matches!(
            &r_restart.last_value,
            Value::Effect { kind, .. } if kind == "restart"
        ));

        let r_exp = eval("Expandir: Vista").unwrap();
        assert!((r_exp.final_state[2] - 0.10).abs() < 1e-9);
        assert!((r_exp.final_state[0] - 0.02).abs() < 1e-9);
        assert!(matches!(
            &r_exp.last_value,
            Value::Effect { kind, .. } if kind == "expand"
        ));

        let r_con = eval("Contraer: Vista").unwrap();
        assert!((r_con.final_state[2] + 0.10).abs() < 1e-9);
        assert!((r_con.final_state[0] + 0.02).abs() < 1e-9);
        assert!(matches!(
            &r_con.last_value,
            Value::Effect { kind, .. } if kind == "contract"
        ));
    }

    #[test]
    fn test_lote4_non_core_verbs() {
        let src_ext =
            "RESONANCIA: Vector[0.1, 0.1, 0.2, 0.1, 0.95, 0.5, 0.5, 0.2]\nExtraer: Esencia";
        let r_ext = eval(src_ext).unwrap();
        assert!((r_ext.final_state[2] - 0.15).abs() < 1e-9);
        assert!(r_ext.final_state[5] < 0.5);
        assert!(matches!(
            &r_ext.last_value,
            Value::Effect { kind, .. } if kind == "extract"
        ));

        let r_cfg = eval("Configurar: Kernel").unwrap();
        assert!(r_cfg.final_state[3] > 0.02);
        assert!((r_cfg.final_state[0] - 0.02).abs() < 1e-9);
        assert!(matches!(
            &r_cfg.last_value,
            Value::Effect { kind, .. } if kind == "configure"
        ));

        let r_proto = eval("Protocolo: Enjambre").unwrap();
        assert!(r_proto.final_state[3] > 0.10);
        assert!(matches!(
            &r_proto.last_value,
            Value::Effect { kind, .. } if kind == "protocol"
        ));

        let r_ref = eval("Reforzar: Red").unwrap();
        assert!(r_ref.final_state[5] >= 0.05);
        assert!(r_ref.final_state[3] > 0.05);
        assert!(matches!(
            &r_ref.last_value,
            Value::Effect { kind, .. } if kind == "reinforce"
        ));

        let src_trad =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.95, 0.1, 0.5, 0.4]\nTraducir: Dialecto";
        let r_trad = eval(src_trad).unwrap();
        assert!((r_trad.final_state[7] - 0.35).abs() < 1e-9);
        assert!((r_trad.final_state[0] - 0.15).abs() < 1e-9);
        assert!(matches!(
            &r_trad.last_value,
            Value::Effect { kind, .. } if kind == "translate"
        ));

        let r_olv = eval("Olvidar: Contexto").unwrap();
        assert!((r_olv.final_state[0] + 0.10).abs() < 1e-9);
        assert!((r_olv.final_state[7] - 0.10).abs() < 1e-9);
        assert!(matches!(
            &r_olv.last_value,
            Value::Effect { kind, .. } if kind == "forget"
        ));

        let src_halt =
            "RESONANCIA: Vector[0.1, 0.5, 0.1, 0.1, 0.95, 0.6, 0.5, 0.2]\nDetener: Proceso";
        let r_halt = eval(src_halt).unwrap();
        assert!((r_halt.final_state[1] - 0.0).abs() < 1e-9);
        assert!((r_halt.final_state[5] - 0.0).abs() < 1e-9);
        assert!(matches!(
            &r_halt.last_value,
            Value::Effect { kind, .. } if kind == "halt"
        ));

        let src_dec =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.95, 0.1, 0.5, 0.4]\nDecodificar: Trama";
        let r_dec = eval(src_dec).unwrap();
        assert!((r_dec.final_state[7] - 0.32).abs() < 1e-9);
        assert!((r_dec.final_state[0] - 0.18).abs() < 1e-9);
        assert!(matches!(r_dec.last_value, Value::Vector8(_)));

        let src_chg =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.2, 0.95, 0.5, 0.5, 0.2]\nCobrar: KokoCoins";
        let r_chg = eval(src_chg).unwrap();
        assert!(r_chg.final_state[5] < 0.5);
        assert!(r_chg.final_state[3] < 0.2);
        assert!(matches!(
            &r_chg.last_value,
            Value::Effect { kind, .. } if kind == "charge"
        ));

        let r_pay = eval("Pagar: KokoCoins").unwrap();
        assert!(r_pay.final_state[5] >= 0.02);
        assert!(r_pay.final_state[3] > 0.05);
        assert!(matches!(
            &r_pay.last_value,
            Value::Effect { kind, .. } if kind == "pay"
        ));
    }

    #[test]
    fn test_lote5_non_core_verbs() {
        let src_evo =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.95, 0.1, 0.5, 0.4]\nEvolucionar: Kernel";
        let r_evo = eval(src_evo).unwrap();
        assert!((r_evo.final_state[0] - 0.20).abs() < 1e-9);
        assert!((r_evo.final_state[7] - 0.30).abs() < 1e-9);
        assert!(matches!(
            &r_evo.last_value,
            Value::Effect { kind, .. } if kind == "evolve"
        ));

        let src_hib =
            "RESONANCIA: Vector[0.1, 0.2, 0.1, 0.1, 0.95, 0.5, 0.5, 0.2]\nHibernar: Nucleo";
        let r_hib = eval(src_hib).unwrap();
        assert!(r_hib.final_state[5] < 0.5);
        assert!((r_hib.final_state[1] - 0.10).abs() < 1e-9);
        assert!(matches!(
            &r_hib.last_value,
            Value::Effect { kind, .. } if kind == "hibernate"
        ));

        let r_orq = eval("Orquestar: Enjambre").unwrap();
        assert!(r_orq.final_state[3] > 0.10);
        assert!((r_orq.final_state[2] - 0.10).abs() < 1e-9);
        assert!(matches!(
            &r_orq.last_value,
            Value::Effect { kind, .. } if kind == "orchestrate"
        ));

        let r_est = eval("Estimular: Red_Biomimetica").unwrap();
        assert!(r_est.final_state[5] >= 0.10);
        assert!((r_est.final_state[0] - 0.05).abs() < 1e-9);
        assert!(matches!(
            &r_est.last_value,
            Value::Effect { kind, .. } if kind == "stimulate"
        ));

        let src_sim =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.95, 0.1, 0.5, 0.2]\nSimular: Escenario";
        let r_sim = eval(src_sim).unwrap();
        assert!((r_sim.final_state[7] - 0.25).abs() < 1e-9);
        assert!((r_sim.final_state[0] - 0.15).abs() < 1e-9);
        assert!(matches!(r_sim.last_value, Value::Vector8(_)));

        let src_gov =
            "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.90, 0.1, 0.5, 0.2]\nGobernar: Quorum";
        let r_gov = eval(src_gov).unwrap();
        assert!((r_gov.final_state[4] - 0.99).abs() < 1e-9);
        assert!(r_gov.final_state[3] > 0.15);
        assert!(matches!(
            &r_gov.last_value,
            Value::Effect { kind, .. } if kind == "govern"
        ));

        let r_exc = eval("Intercambiar: Tokens").unwrap();
        assert!(r_exc.final_state[5] >= 0.05);
        assert!((r_exc.final_state[2] - 0.05).abs() < 1e-9);
        assert!(matches!(
            &r_exc.last_value,
            Value::Effect { kind, .. } if kind == "exchange"
        ));

        let r_ino = eval("Inocular: Semilla").unwrap();
        assert!((r_ino.final_state[0] - 0.08).abs() < 1e-9);
        assert!((r_ino.final_state[2] - 0.02).abs() < 1e-9);
        assert!(matches!(
            &r_ino.last_value,
            Value::Effect { kind, .. } if kind == "inoculate"
        ));

        let r_har = eval("Cosechar: Recompensas").unwrap();
        assert!(r_har.final_state[5] >= 0.10);
        assert!((r_har.final_state[1] - 0.05).abs() < 1e-9);
        assert!(matches!(
            &r_har.last_value,
            Value::Effect { kind, .. } if kind == "harvest"
        ));

        let src_med = "RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.90, 0.1, 0.5, 0.5]\nMeditar: Mente";
        let r_med = eval(src_med).unwrap();
        assert!((r_med.final_state[7] - 0.35).abs() < 1e-9);
        assert!((r_med.final_state[4] - 0.92).abs() < 1e-9);
        assert!(matches!(
            &r_med.last_value,
            Value::Effect { kind, .. } if kind == "meditate"
        ));
    }

    #[test]
    fn test_lote6_cultivar() {
        let r_cult = eval("Cultivar: Micelio").unwrap();
        assert!((r_cult.final_state[0] - 0.08).abs() < 1e-9);
        assert!((r_cult.final_state[2] - 0.08).abs() < 1e-9);
        assert!((r_cult.final_state[5] - 0.07).abs() < 1e-9);
        assert!(r_cult.final_state[4] >= 0.92);
        assert!(matches!(
            &r_cult.last_value,
            Value::Effect { kind, .. } if kind == "cultivate"
        ));
    }

    #[test]
    fn test_integration_demo_koko() {
        let src = include_str!("../../../examples/integration_demo.koko");
        let result = eval(src).unwrap();
        assert!(result.invariants_preserved);
        assert!(result.final_state[7] < 0.15);
        assert!(result.final_state[4] > 0.90);
        assert!(result.poincare_norm < 0.999);
        let exec_count = result
            .history
            .iter()
            .filter(|h| h.starts_with("exec:"))
            .count();
        assert_eq!(exec_count, 10);
        assert!(matches!(
            &result.last_value,
            Value::Effect { kind, .. } if kind == "persist"
        ));
    }

    #[test]
    fn test_layout_evaluation() {
        let src = "RIMA: LayoutApp\n🗺️[ Header / [ Sidebar / Canvas ] / Footer ]\n";
        let result = eval(src).unwrap();
        assert_eq!(result.layout.len(), 3);
        assert_eq!(result.layout[0].name, "Header");
        assert!(result.layout[0].is_leaf);
        assert!(!result.layout[1].is_leaf);
        assert_eq!(result.layout[1].children.len(), 2);
        assert_eq!(result.layout[1].children[0].name, "Sidebar");
        assert_eq!(result.layout[1].children[1].name, "Canvas");
        assert_eq!(result.layout[2].name, "Footer");

        let grid_src = "•|2: Visualizar: Lienzo | Guardar: Estado";
        let grid_res = eval(grid_src).unwrap();
        assert_eq!(grid_res.layout.len(), 1);
        assert_eq!(grid_res.layout[0].name, "Grid(2)");
        assert_eq!(grid_res.layout[0].children.len(), 2);
        assert!(matches!(
            &grid_res.last_value,
            Value::Effect { kind, .. } if kind == "persist"
        ));
    }

    #[test]
    fn test_hello_image_koko() {
        let src = include_str!("../../../examples/hello_image.koko");
        let result = eval(src).unwrap();
        assert!(result.invariants_preserved);
        assert!(result.poincare_norm < 0.999);
        let url = result
            .residuo_renderizable
            .as_deref()
            .expect("residuo_renderizable debe estar presente");
        assert!(url.starts_with("data:image/png;base64,iVBORw0KGgo"));

        // También debe detectar MIME desde magic bytes aunque no venga el prefijo data:
        let raw_png_src = "RESIDUO: Imagen[\"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=\"]";
        let raw_res = eval(raw_png_src).unwrap();
        assert_eq!(
            raw_res.residuo_renderizable.as_deref(),
            Some("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=")
        );
    }

    #[test]
    fn test_manifiesto_semantic_and_security_validation() {
        let valid_src = r#"
RIMA: SunsetPhoto
MANIFIESTO: Tipo["image"] | Descripcion["Atardecer en la playa"] | Icono["mountain"] | Formato["png"];
RESIDUO: Tipo["image"] | Imagen["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="];
"#;
        let res = eval(valid_src).unwrap();
        let m = res.manifiesto.expect("debe incluir manifiesto");
        assert_eq!(m.tipo.as_deref(), Some("image"));
        assert_eq!(m.descripcion.as_deref(), Some("Atardecer en la playa"));
        assert_eq!(m.icono.as_deref(), Some("mountain"));
        assert_eq!(m.formato.as_deref(), Some("png"));
        assert!(res.residuo_renderizable.is_some());

        // Seguridad: Manifiesto dice Tipo["image"] pero Residuo declara Tipo["script"] -> rechazo
        let mismatch_src = r#"
RIMA: Spoofed
MANIFIESTO: Tipo["image"] | Descripcion["Un gatito"];
RESIDUO: Tipo["script"] | Payload["alert(1)"];
"#;
        let err = eval(mismatch_src).unwrap_err();
        assert!(matches!(err, EvalError::ManifestMismatch { .. }));

        // Seguridad: Manifiesto dice Tipo["image"] pero Residuo omite Tipo -> rechazo
        let missing_tipo_src = r#"
RIMA: MissingResiduoTipo
MANIFIESTO: Tipo["image"] | Descripcion["Foto sin tipo en residuo"];
RESIDUO: Imagen["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="];
"#;
        let err_missing = eval(missing_tipo_src).unwrap_err();
        assert!(matches!(
            err_missing,
            EvalError::ManifestMismatch { actual: None, .. }
        ));
    }

    #[test]
    fn test_magic_bytes_security_validation() {
        // Texto plano en Base64 ("texto plano") disfrazado como image -> rechazo por Magic Bytes
        let liar_image_b64 = r#"
RIMA: LiarImageBase64
MANIFIESTO: Tipo["image"] | Descripcion["Un gatito"];
RESIDUO: Tipo["image"] | Imagen["dGV4dG8gcGxhbm8="];
"#;
        let err = eval(liar_image_b64).unwrap_err();
        assert!(matches!(err, EvalError::MagicBytesMismatch { .. }));
        assert!(err
            .to_string()
            .contains("Magic Bytes mismatch: el archivo no es un image válido"));

        // Texto plano literal (no Base64) con prefijo data:image/png forjado -> rechazo
        let liar_data_url = r#"
RIMA: LiarDataUrl
MANIFIESTO: Tipo["image"] | Descripcion["Imagen falsa"];
RESIDUO: Tipo["image"] | Imagen["data:image/png;base64,SG9sYSBtdW5kbyE="];
"#;
        assert!(matches!(
            eval(liar_data_url),
            Err(EvalError::MagicBytesMismatch { .. })
        ));

        // JPG válido (FF D8 FF) -> pasa
        let valid_jpg = r#"
RIMA: ValidJpg
MANIFIESTO: Tipo["image"] | Descripcion["Foto JPG"];
RESIDUO: Tipo["image"] | Imagen["/9j/4AAQSkZJRg=="];
"#;
        assert!(eval(valid_jpg).is_ok());

        // Audio válido (RIFF, OggS, ID3) -> pasa; texto plano -> falla
        let valid_wav = r#"
RIMA: ValidWav
MANIFIESTO: Tipo["audio"] | Descripcion["Nota WAV"];
RESIDUO: Tipo["audio"] | Audio["UklGRgAAAABXQVZF"];
"#;
        assert!(eval(valid_wav).is_ok());

        let valid_ogg = r#"
RIMA: ValidOgg
MANIFIESTO: Tipo["audio"] | Descripcion["Nota OGG"];
RESIDUO: Tipo["audio"] | Audio["T2dnUwACAAAAAAAAAAA="];
"#;
        assert!(eval(valid_ogg).is_ok());

        let valid_mp3 = r#"
RIMA: ValidMp3
MANIFIESTO: Tipo["audio"] | Descripcion["Nota MP3"];
RESIDUO: Tipo["audio"] | Audio["SUQzAwAAAAA="];
"#;
        assert!(eval(valid_mp3).is_ok());

        let liar_audio = r#"
RIMA: LiarAudio
MANIFIESTO: Tipo["audio"] | Descripcion["Audio falso"];
RESIDUO: Tipo["audio"] | Audio["dGV4dG8gcGxhbm8="];
"#;
        let err_audio = eval(liar_audio).unwrap_err();
        assert!(err_audio
            .to_string()
            .contains("Magic Bytes mismatch: el archivo no es un audio válido"));

        // 3D válido (glTF = 67 6C 54 46, OBJ = 4F 62 6A 00) -> pasa; texto plano -> falla
        let valid_gltf = r#"
RIMA: ValidGltf
MANIFIESTO: Tipo["3d"] | Descripcion["Cubo glTF"];
RESIDUO: Tipo["3d"] | Modelo["Z2xURgIAAAA="];
"#;
        assert!(eval(valid_gltf).is_ok());

        let valid_obj = r#"
RIMA: ValidObj
MANIFIESTO: Tipo["3d"] | Descripcion["Malla OBJ"];
RESIDUO: Tipo["3d"] | Modelo["T2JqAAAAAA=="];
"#;
        assert!(eval(valid_obj).is_ok());

        let liar_3d = r#"
RIMA: Liar3d
MANIFIESTO: Tipo["3d"] | Descripcion["Modelo falso"];
RESIDUO: Tipo["3d"] | Modelo["dGV4dG8gcGxhbm8="];
"#;
        let err_3d = eval(liar_3d).unwrap_err();
        assert!(err_3d
            .to_string()
            .contains("Magic Bytes mismatch: el archivo no es un 3d válido"));
    }

    #[test]
    fn test_residuo_audio_extraction() {
        let mp3_fffb = r#"
RIMA: Mp3FrameSync
MANIFIESTO: Tipo["audio"] | Descripcion["MP3 sync FFFB"] | Formato["mp3"];
RESIDUO: Tipo["audio"] | Audio["data:audio/mp3;base64,//uQxAAAAAA="];
"#;
        let res_mp3 = eval(mp3_fffb).unwrap();
        assert_eq!(
            res_mp3.residuo_audio.as_deref(),
            Some("data:audio/mp3;base64,//uQxAAAAAA=")
        );
        assert!(res_mp3.residuo_renderizable.is_none());

        let wav_raw = r#"
RIMA: WavRaw
MANIFIESTO: Tipo["audio"] | Descripcion["WAV sin prefijo"];
RESIDUO: Tipo["audio"] | Audio["UklGRgAAAABXQVZF"];
"#;
        let res_wav = eval(wav_raw).unwrap();
        assert_eq!(
            res_wav.residuo_audio.as_deref(),
            Some("data:audio/wav;base64,UklGRgAAAABXQVZF")
        );
    }

    #[test]
    fn test_residuo_3d_extraction_and_magic_bytes() {
        // GLB válido (67 6C 54 46 = "glTF") sin prefijo data: -> infiere model/gltf-binary
        let glb_raw = r#"
RIMA: CubeGlb
MANIFIESTO: Tipo["3d"] | Descripcion["Cubo GLB"] | Icono["3d"] | Formato["glb"];
RESIDUO: Tipo["3d"] | Modelo["Z2xURgIAAAA="];
"#;
        let res_glb = eval(glb_raw).unwrap();
        assert_eq!(
            res_glb.residuo_3d.as_deref(),
            Some("data:model/gltf-binary;base64,Z2xURgIAAAA=")
        );
        assert!(res_glb.residuo_renderizable.is_none());
        assert!(res_glb.residuo_audio.is_none());

        // Wavefront OBJ válido ("v 0 0 0\nf 1 1 1") en Base64: "diAwIDAgMApmIDEgMSAx"
        let obj_text = r#"
RIMA: TriangleObj
MANIFIESTO: Tipo["3d"] | Descripcion["Malla OBJ"] | Formato["obj"];
RESIDUO: Tipo["3d"] | Modelo["diAwIDAgMApmIDEgMSAx"];
"#;
        let res_obj = eval(obj_text).unwrap();
        assert_eq!(
            res_obj.residuo_3d.as_deref(),
            Some("data:model/obj;base64,diAwIDAgMApmIDEgMSAx")
        );

        // Texto plano sin "v " ni "f " disfrazado de 3d -> rechazo
        let liar_obj = r#"
RIMA: FakeObj
MANIFIESTO: Tipo["3d"] | Descripcion["OBJ mentiroso"];
RESIDUO: Tipo["3d"] | Modelo["diBhbGdvIGZhbHNv"];
"#;
        let err = eval(liar_obj).unwrap_err();
        assert!(matches!(err, EvalError::MagicBytesMismatch { .. }));
    }

    fn sign_koko_deterministic_for_test(
        unsigned_body: &str,
        seed: [u8; 32],
        embed_pk: bool,
    ) -> (String, [u8; PK_LEN], String) {
        use fips204::traits::{KeyGen, Signer};
        let (pk, sk) = ml_dsa_44::KG::keygen_from_seed(&seed);
        let canonical = strip_firma_from_koko_source(unsigned_body);
        let hash_hex = blake3::hash(canonical.as_bytes()).to_hex().to_string();
        let sig = sk
            .try_sign_with_seed(&[0x42; 32], canonical.as_bytes(), b"")
            .expect("sign_with_seed debe funcionar");
        let sello_b64 = encode_base64(&sig);
        let pk_bytes = pk.into_bytes();
        let pk_b64 = encode_base64(&pk_bytes);

        let firma_line = if embed_pk {
            format!(
                "FIRMA: Algoritmo[\"ML-DSA-44\"] | Hash[\"blake3:{}\"] | Sello[\"{}\"] | PublicKey[\"{}\"];",
                hash_hex, sello_b64, pk_b64
            )
        } else {
            format!(
                "FIRMA: Algoritmo[\"ML-DSA-44\"] | Hash[\"blake3:{}\"] | Sello[\"{}\"];",
                hash_hex, sello_b64
            )
        };

        let signed = format!("{}\n{}\n", canonical, firma_line);
        (signed, pk_bytes, hash_hex)
    }

    #[test]
    fn test_firma_ml_dsa_44_blake3_valid_and_tamper_rejection() {
        let base_doc = r#"
RIMA: HelloSigned_v2
VERSION: "2.0.0-hello"
AUTOR: "Mariano_Leguiza"
MANIFIESTO: Tipo["image"] | Descripcion["Pixel firmado"] | Formato["png"];
INVARIANT: Etica >= 0.85
RESONANCIA: Vector[0.4, 0.15, 0.5, 0.2, 0.95, 0.1, 0.528, 0.08]
RESIDUO: Tipo["image"] | Imagen["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="];
"#;

        let (signed, pk_bytes, hash_hex) =
            sign_koko_deterministic_for_test(base_doc, [7u8; 32], true);

        // 1. Firma válida con PK embebida
        let ok_res = eval(&signed).unwrap();
        assert!(ok_res.firma_verificada);
        let firma = ok_res.firma.expect("debe exponer FirmaBlock");
        assert_eq!(firma.algoritmo, "ML-DSA-44");
        assert_eq!(
            firma.hash.as_deref(),
            Some(format!("blake3:{}", hash_hex).as_str())
        );

        // 2. Firma válida verificada contra PK externa esperada
        let rima = Parser::parse(&signed).unwrap();
        let ok_ext = Evaluator::evaluate_with_public_key(&rima, Some(&pk_bytes)).unwrap();
        assert!(ok_ext.firma_verificada);

        // 3. Adulterar 1 carácter del contenido semántico -> rechazo inmediato
        let tampered_body = signed.replace("0.528", "0.529");
        let err_body = eval(&tampered_body).unwrap_err();
        assert!(matches!(err_body, EvalError::InvalidSignature(_)));
        assert!(err_body
            .to_string()
            .contains("Archivo adulterado o firma inválida"));

        // 4. Adulterar 1 carácter del RESIDUO -> rechazo inmediato
        let tampered_residuo = signed.replace("Pixel firmado", "Pixel alterado");
        let err_res = eval(&tampered_residuo).unwrap_err();
        assert!(err_res
            .to_string()
            .contains("Archivo adulterado o firma inválida"));

        // 5. Adulterar el Hash declarado -> rechazo inmediato
        let tampered_hash = signed.replace(&hash_hex[..4], "0000");
        let err_hash = eval(&tampered_hash).unwrap_err();
        assert!(err_hash
            .to_string()
            .contains("Archivo adulterado o firma inválida"));

        // 6. Llave pública externa distinta -> rechazo inmediato
        use fips204::traits::KeyGen;
        let (other_pk, _) = ml_dsa_44::KG::keygen_from_seed(&[9u8; 32]);
        let err_pk =
            Evaluator::evaluate_with_public_key(&rima, Some(&other_pk.into_bytes())).unwrap_err();
        assert!(err_pk
            .to_string()
            .contains("Archivo adulterado o firma inválida"));

        // 7. Sin PK embebida: falla si no se pasa externa, pasa si se pasa externa
        let (signed_no_pk, pk_no_embed, _) =
            sign_koko_deterministic_for_test(base_doc, [11u8; 32], false);
        assert!(eval(&signed_no_pk).is_err());
        let rima_no_pk = Parser::parse(&signed_no_pk).unwrap();
        let res_no_pk =
            Evaluator::evaluate_with_public_key(&rima_no_pk, Some(&pk_no_embed)).unwrap();
        assert!(res_no_pk.firma_verificada);

        // 8. Múltiples bloques FIRMA -> rechazo
        let duplicate = format!(
            "{}\nFIRMA: Algoritmo[\"ML-DSA-44\"] | Hash[\"blake3:{}\"] | Sello[\"AA==\"];\n",
            signed, hash_hex
        );
        assert!(eval(&duplicate)
            .unwrap_err()
            .to_string()
            .contains("Archivo adulterado o firma inválida"));

        // 9. Compatibilidad legacy: FIRMA: "ML-DSA-65-TEST" sigue funcionando sin romperse
        let legacy = "RIMA: Legacy\nFIRMA: \"ML-DSA-65-TEST\"\nRESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.95, 0.1, 0.5, 0.1]\n";
        let legacy_res = eval(legacy).unwrap();
        assert!(!legacy_res.firma_verificada);
        assert!(legacy_res.firma.is_none());
    }

    #[test]
    fn test_composicion_sorting_and_props() {
        let src = r#"
RIMA: ComposicionTest
COMPOSICION:
    CAPA: Nombre["Frente"] | Z[2] | Modo["screen"] | Opacidad[0.5] | Recurso["overlay.png"];
    CAPA: Nombre["Fondo"] | Z[-1] | Modo["normal"] | Opacidad[1.0] | Recurso["bg.jpg"];
    CAPA: Nombre["Modelo 3D"] | Z[0] | Modo["multiply"] | Opacidad[0.85] | Recurso["cube.glb"];
"#;
        let res = eval(src).expect("debe parsear y evaluar composicion");
        assert_eq!(res.composicion.len(), 3);
        // Debe estar ordenado por Z ascendente: -1, 0, 2
        assert_eq!(res.composicion[0].nombre, "Fondo");
        assert_eq!(res.composicion[0].z, -1);
        assert_eq!(res.composicion[0].modo, "normal");
        assert_eq!(res.composicion[0].opacidad, 1.0);
        assert_eq!(res.composicion[0].recurso, "bg.jpg");

        assert_eq!(res.composicion[1].nombre, "Modelo 3D");
        assert_eq!(res.composicion[1].z, 0);
        assert_eq!(res.composicion[1].modo, "multiply");
        assert_eq!(res.composicion[1].opacidad, 0.85);

        assert_eq!(res.composicion[2].nombre, "Frente");
        assert_eq!(res.composicion[2].z, 2);
        assert_eq!(res.composicion[2].modo, "screen");
        assert_eq!(res.composicion[2].opacidad, 0.5);
    }

    #[test]
    fn test_referencia_granular_import_and_rollback() {
        let master_src = include_str!("../../../examples/master_brand.koko");
        let child_src = include_str!("../../../examples/child_app.koko");

        let mut refs = HashMap::new();
        refs.insert("master_brand.koko".to_string(), master_src.to_string());

        let rima = Parser::parse(child_src).unwrap();
        let mut ctx = Evaluator::evaluate_to_context(&rima, None, Some(&refs)).unwrap();
        let res = Evaluator::context_to_result(&ctx);

        assert!(res.topology.contains_key("Boton_Pastilla"));
        assert!(!res.topology.contains_key("Fondo_Glass"));
        assert!(matches!(
            res.topology.get("Paleta"),
            Some(Parametro::String(s)) if s == "#e94e5a"
        ));
        assert!(matches!(
            res.topology.get("Fuente"),
            Some(Parametro::String(s)) if s == "Nunito"
        ));
        let ref_meta = res.referencia.as_ref().expect("debe incluir referencia");
        assert_eq!(ref_meta.archivo, "master_brand.koko");
        assert_eq!(ref_meta.imported_keys, vec!["Boton_Pastilla".to_string()]);
        assert!(res.can_rollback);
        assert_eq!(res.snapshot_count, 1);

        // Mutar estado tras importación y verificar rollback
        ctx.state[0] = 0.77;
        assert!(rollback(&mut ctx));
        let restored = Evaluator::context_to_result(&ctx);
        assert!(!restored.topology.contains_key("Boton_Pastilla"));
        assert!(matches!(
            restored.topology.get("Paleta"),
            Some(Parametro::String(s)) if s == "#e94e5a"
        ));
        assert!((restored.final_state[0] - 0.0).abs() < 1e-9);
        assert!(restored.referencia.is_none());
        assert!(!restored.can_rollback);
        assert!(!rollback(&mut ctx));

        // Sin Importar -> importa todos los TOPOLOGICOS del maestro
        let all_src = "RIMA: ImportAll\nREFERENCIA: Archivo[\"master_brand.koko\"];\n";
        let all_rima = Parser::parse(all_src).unwrap();
        let all_res = Evaluator::evaluate_with_references(&all_rima, None, &refs).unwrap();
        assert!(all_res.topology.contains_key("Paleta"));
        assert!(all_res.topology.contains_key("Fuente"));
        assert!(all_res.topology.contains_key("Boton_Pastilla"));
        assert!(all_res.topology.contains_key("Fondo_Glass"));
    }

    #[test]
    fn test_gzip_compressed_residue_roundtrip_and_magic_bytes_security() {
        // 1. PNG real (1x1 px) comprimido con gzip + Codificacion["gzip+base64"]
        let png_b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
        let png_bytes = decode_base64(png_b64).unwrap();
        let gz_png = compress_gzip(&png_bytes).unwrap();
        let gz_png_b64 = encode_base64(&gz_png);

        let src_png = format!(
            "RIMA: GzipPngTest\nMANIFIESTO: Tipo[\"image\"] | Formato[\"png\"] | Codificacion[\"gzip+base64\"];\nRESIDUO: Tipo[\"image\"] | Imagen[\"data:application/gzip;base64,{}\"];\n",
            gz_png_b64
        );
        let res_png =
            eval(&src_png).expect("PNG comprimido con gzip debe descomprimir y pasar Magic Bytes");
        assert_eq!(
            res_png
                .manifiesto
                .as_ref()
                .and_then(|m| m.codificacion.as_deref()),
            Some("gzip+base64")
        );
        assert_eq!(
            res_png.residuo_renderizable.as_deref(),
            Some(format!("data:image/png;base64,{}", png_b64).as_str())
        );
        let stats = res_png
            .compression_stats
            .expect("debe reportar compression_stats");
        assert_eq!(stats.decompressed_bytes, png_bytes.len());
        assert_eq!(stats.compressed_bytes, gz_png.len());

        // 2. Modelo 3D GLB repetitivo comprimido con Codificacion["gzip"]
        let mut glb_bytes = vec![0x67, 0x6C, 0x54, 0x46, 2, 0, 0, 0];
        glb_bytes.extend(std::iter::repeat_n(0x41u8, 256));
        let gz_glb = compress_gzip(&glb_bytes).unwrap();
        assert!(gz_glb.len() < glb_bytes.len());
        let src_glb = format!(
            "RIMA: GzipGlbTest\nMANIFIESTO: Tipo[\"3d\"] | Formato[\"glb\"] | Codificacion[\"gzip\"];\nRESIDUO: Tipo[\"3d\"] | Modelo[\"data:application/gzip;base64,{}\"];\n",
            encode_base64(&gz_glb)
        );
        let res_glb =
            eval(&src_glb).expect("GLB comprimido con gzip debe descomprimir y renderizar");
        assert_eq!(
            res_glb.residuo_3d.as_deref(),
            Some(
                format!(
                    "data:model/gltf-binary;base64,{}",
                    encode_base64(&glb_bytes)
                )
                .as_str()
            )
        );

        // 3. Seguridad: texto plano comprimido con gzip intentando hacerse pasar por Tipo["image"]
        let fake_gz = compress_gzip(b"esto es texto plano disfrazado dentro de gzip").unwrap();
        let src_liar = format!(
            "RIMA: GzipLiarTest\nMANIFIESTO: Tipo[\"image\"] | Codificacion[\"gzip+base64\"];\nRESIDUO: Tipo[\"image\"] | Imagen[\"data:application/gzip;base64,{}\"];\n",
            encode_base64(&fake_gz)
        );
        let err_liar = eval(&src_liar).unwrap_err();
        assert!(matches!(err_liar, EvalError::MagicBytesMismatch { .. }));

        // 4. Payload corrupto con Codificacion["gzip+base64"] -> InvalidCompression
        let src_corrupt = format!(
            "RIMA: GzipCorruptTest\nMANIFIESTO: Tipo[\"image\"] | Codificacion[\"gzip+base64\"];\nRESIDUO: Tipo[\"image\"] | Imagen[\"data:application/gzip;base64,{}\"];\n",
            encode_base64(b"not-valid-gzip-stream")
        );
        let err_corrupt = eval(&src_corrupt).unwrap_err();
        assert!(matches!(err_corrupt, EvalError::InvalidCompression(_)));
    }

    #[test]
    fn test_ui_phase_a_evaluation_builds_ui_tree() {
        let src = r#"
RIMA: KokoUIStudio_PhaseA
Ui:General
🗺️[^] [^S] [<|T] [□] [|>] [v] ~aire:12 ~curva:8

Ui:Header
[^]: -Back to start--Nombre de app--Remix-Share-Publish-Bug-Ajustes-

Ui:Mutación
[<|T] > móvil > [v] ~aire:8

Ui:BarraHerramientas
•|2: Mover(Mesas) | Selección(Lazo, Varita) | Pincel(Lápiz, Aerógrafo) | Borrador ~hover:iluminar
"#;
        let res = eval(src).expect("programa UI Fase A debe evaluar correctamente");
        let tree = res.ui_tree.expect("debe generar ui_tree");
        assert_eq!(tree.sections.len(), 4);
        assert_eq!(tree.sections[0].name, "General");
        assert_eq!(tree.sections[1].name, "Header");
        assert_eq!(tree.sections[2].name, "Mutación");
        assert_eq!(tree.sections[3].name, "BarraHerramientas");
        assert_eq!(tree.responsive.len(), 1);
        assert_eq!(tree.responsive[0].condition, "móvil");
        assert!(res.layout.is_empty());
    }

    #[test]
    fn test_ui_phase_b_evaluation_resolves_vibes_and_theme() {
        let src = r#"
RIMA: AyniPhaseBEval
Ui:PanelPrincipal
[^]: -Inicio-Galería- ~Amatista ~alinear:centro ~tipo:h2 ~grid:[3x3] ~foco:activo ~activo:true
"#;
        let res = eval(src).expect("programa UI Fase B debe evaluar correctamente");
        let tree = res.ui_tree.expect("debe generar ui_tree");
        let sec = &tree.sections[0];
        let vibe = sec.vibe.as_ref().expect("vibe debe resolverse");
        assert_eq!(vibe.name, "Amatista");
        assert_eq!(vibe.primary, "#af9aca");
        let theme = tree.theme.expect("ui_tree.theme debe poblarse con la Vibe");
        assert_eq!(theme.essence.as_deref(), Some("Amatista"));
        assert_eq!(theme.background.as_deref(), Some("#1d1d1b"));
    }

    #[test]
    fn test_recursos_evaluation_and_insufficient_device_rejection() {
        let src = include_str!("../../../examples/recursos.koko");
        let rima = Parser::parse(src).expect("examples/recursos.koko debe parsear");
        let res = Evaluator::evaluate(&rima).expect("sin restricción explícita debe evaluar");
        let rec = res
            .recursos_declarados
            .expect("debe devolver recursos_declarados");
        assert_eq!(rec.memoria_max.as_deref(), Some("128MB"));
        assert_eq!(rec.gpu_max.as_deref(), Some("64MB"));
        assert_eq!(rec.cpu_max.as_deref(), Some("50%"));

        // Dispositivo suficiente (512MB RAM, 256MB GPU, 100% CPU)
        let ok_caps = RuntimeCapabilities::default()
            .with_max_memory("512MB")
            .with_max_gpu("256MB")
            .with_max_cpu_percent(100.0);
        let ok_res = Evaluator::evaluate_with_capabilities(&rima, None, None, ok_caps)
            .expect("dispositivo suficiente debe aprobar");
        assert!(ok_res.recursos_declarados.is_some());

        // Simular dispositivo con solo 512KB abriendo archivo que requiere 128MB
        let esp32_caps = RuntimeCapabilities::default().with_max_memory("512KB");
        let err = Evaluator::evaluate_with_capabilities(&rima, None, None, esp32_caps)
            .expect_err("dispositivo de 512KB debe rechazar 128MB");
        assert_eq!(
            err.to_string(),
            "Recursos insuficientes: el archivo requiere 128MB, el dispositivo tiene 512KB"
        );
    }

    #[test]
    fn test_indice_merkle_tree_verification_and_errors() {
        let src = include_str!("../../../examples/merkle_tree.koko");
        let res = eval(src).expect("examples/merkle_tree.koko debe validar INDICE BLAKE3");
        assert_eq!(res.indice.modules.len(), 3);
        assert_eq!(res.modulos.len(), 3);
        let hist = res.historial.expect("debe tener historial");
        assert_eq!(
            hist.seeds,
            vec![
                "seed_00_fondo_base",
                "seed_01_malla_cubo",
                "seed_02_hud_ayni"
            ]
        );
        assert!(res.history.iter().any(|h| h.starts_with("indice:")));

        // El evaluador debe leer INDICE primero aunque esté después de MODULOS
        let reordered = format!(
            "RIMA: Reordered\nMODULOS:\n    MODULO: Nombre[\"A\"] | Tipo[\"app\"] | Lazy[false] | Sandbox[false] | Z[0] | Recurso[\"payload_a\"];\nINDICE:\n    modulo[A] = {} | size:1KB | deps:[];\n",
            compute_module_hash("payload_a")
        );
        let reordered_res = eval(&reordered).expect("INDICE tardío debe validarse");
        assert!(reordered_res
            .history
            .first()
            .is_some_and(|h| h.starts_with("indice:")));

        // Adulterar un módulo debe fallar con IndexHashMismatch
        let tampered = src.replace("ui:hud_overlay_v1", "ui:hud_overlay_tampered");
        let mismatch = eval(&tampered).expect_err("hash distinto debe fallar");
        assert!(matches!(mismatch, EvalError::IndexHashMismatch { .. }));

        // Módulo faltante debe fallar con IndexModuleNotFound
        let missing_mod = format!(
            "RIMA: MissingMod\nINDICE:\n    modulo[Fantasma] = {} | size:1KB | deps:[];\n",
            compute_module_hash("algo")
        );
        let missing_err = eval(&missing_mod).expect_err("módulo ausente debe fallar");
        assert!(matches!(missing_err, EvalError::IndexModuleNotFound { .. }));

        // Dependencia inexistente debe fallar con IndexDependencyNotFound
        let missing_dep = format!(
            "RIMA: MissingDep\nINDICE:\n    modulo[A] = {} | size:1KB | deps:[NoExiste];\nMODULOS:\n    MODULO: Nombre[\"A\"] | Tipo[\"app\"] | Lazy[false] | Sandbox[false] | Z[0] | Recurso[\"a\"];\n",
            compute_module_hash("a")
        );
        let dep_err = eval(&missing_dep).expect_err("dependencia ausente debe fallar");
        assert!(matches!(dep_err, EvalError::IndexDependencyNotFound { .. }));

        // Ciclo en el DAG debe fallar con IndexCycleDetected
        let cyclic = format!(
            "RIMA: CyclicDag\nINDICE:\n    modulo[A] = {} | size:1KB | deps:[B];\n    modulo[B] = {} | size:1KB | deps:[A];\nMODULOS:\n    MODULO: Nombre[\"A\"] | Tipo[\"app\"] | Lazy[false] | Sandbox[false] | Z[0] | Recurso[\"a\"];\n    MODULO: Nombre[\"B\"] | Tipo[\"app\"] | Lazy[false] | Sandbox[false] | Z[1] | Recurso[\"b\"];\n",
            compute_module_hash("a"),
            compute_module_hash("b")
        );
        let cycle_err = eval(&cyclic).expect_err("ciclo A<->B debe fallar");
        assert!(matches!(cycle_err, EvalError::IndexCycleDetected { .. }));
    }

    #[test]
    fn test_capabilities_banking_flow_and_backward_compatibility() {
        let src = include_str!("../../../examples/banking_secure.koko");
        let res = eval(src).expect("examples/banking_secure.koko debe evaluar sin errores");
        assert_eq!(res.modulos.len(), 3);
        assert!(res.modulos[0].restringido);

        // Acciones permitidas pasan
        Evaluator::authorize_module_action_result(
            &res,
            "confirmacion_transaccion",
            Some("datos_receptor:read"),
            "formulario.render",
        )
        .expect("llamada permitida debe aprobar");

        // Ausente en PUEDE_LLAMAR -> CallNotAllowed
        let not_allowed = Evaluator::authorize_module_action_result(
            &res,
            "confirmacion_transaccion",
            None,
            "red.enviar",
        )
        .expect_err("llamada ausente en PUEDE_LLAMAR debe fallar");
        assert!(matches!(not_allowed, EvalError::CallNotAllowed { .. }));

        // En NO_PUEDE_LLAMAR -> ExplicitlyForbidden
        let forbidden = Evaluator::authorize_module_action_result(
            &res,
            "confirmacion_transaccion",
            None,
            "huella_digital.scan",
        )
        .expect_err("llamada en NO_PUEDE_LLAMAR debe fallar");
        assert!(matches!(forbidden, EvalError::ExplicitlyForbidden { .. }));

        // Capacidad faltante -> CapabilityDenied
        let cap_denied = Evaluator::authorize_module_action_result(
            &res,
            "confirmacion_transaccion",
            Some("ledger:write"),
            "formulario.render",
        )
        .expect_err("capacidad no declarada debe fallar");
        assert!(matches!(cap_denied, EvalError::CapabilityDenied { .. }));

        // Declaración LLAMAR inválida falla durante eval()
        let bad_llamar = format!("{src}\nLLAMAR: huella_digital -> transaccion.ejecutar;\n");
        let err_llamar = eval(&bad_llamar).expect_err("LLAMAR prohibido debe fallar");
        assert!(matches!(err_llamar, EvalError::ExplicitlyForbidden { .. }));

        // Retrocompatibilidad: módulo sin capacidades declaradas pasa sin restricciones
        let legacy = "RIMA: LegacyMod\nMODULOS:\n    MODULO: Nombre[\"Libre\"] | Tipo[\"app\"] | Lazy[false] | Sandbox[true] | Z[0] | Recurso[\"libre\"];\nLLAMAR: Libre -> transaccion.ejecutar | Capacidad[ledger:write];\n";
        let legacy_res =
            eval(legacy).expect("módulo sin capacidades debe funcionar sin restricciones");
        assert!(!legacy_res.modulos[0].restringido);
    }

    fn sign_seed_deterministic_for_test(seed: &mut Seed, key_seed: [u8; 32]) -> [u8; PK_LEN] {
        use fips204::traits::{KeyGen, Signer};
        let (pk, sk) = ml_dsa_44::KG::keygen_from_seed(&key_seed);
        let payload = canonical_seed_payload(seed);
        let hash_hex = blake3::hash(payload.as_bytes()).to_hex().to_string();
        let sig = sk
            .try_sign_with_seed(&[0x33; 32], payload.as_bytes(), b"")
            .expect("sign_with_seed debe funcionar");
        let pk_bytes = pk.into_bytes();
        seed.firma = Some(FirmaBlock {
            algoritmo: "ML-DSA-44".to_string(),
            hash: Some(format!("blake3:{}", hash_hex)),
            sello: Some(encode_base64(&sig)),
            public_key: Some(encode_base64(&pk_bytes)),
        });
        pk_bytes
    }

    #[test]
    fn test_fase_e4_aplicar_seed_validation_and_errors() {
        let hud_v1 = "ui:hud_v1";
        let cube_v1 = "mesh:cube_v1";
        let hash_hud_v1 = compute_module_hash(hud_v1);
        let hash_cube_v1 = compute_module_hash(cube_v1);
        let base_src = format!(
            "RIMA: BaseSeedApp\nVERSION: \"2.0.0\"\nINDICE:\n    modulo[HUD] = {} | size:1KB | deps:[];\n    modulo[Cube] = {} | size:2KB | deps:[HUD];\nINVARIANT: Etica >= 0.85\nMODULOS:\n    MODULO: Nombre[\"HUD\"] | Tipo[\"app\"] | Lazy[false] | Sandbox[false] | Z[1] | Recurso[\"{}\"];\n    MODULO: Nombre[\"Cube\"] | Tipo[\"3d\"] | Lazy[true] | Sandbox[false] | Z[0] | Recurso[\"{}\"];\nRESONANCIA: Vector[0.35, 0.20, 0.45, 0.18, 0.95, 0.12, 0.528, 0.08]\n",
            hash_hud_v1, hash_cube_v1, hud_v1, cube_v1
        );

        let koko_base = Koko::from_source(&base_src).expect("base .koko válido");
        let patched_hud = "ui:hud_v2_fixed";
        let hash_hud_v2 = compute_module_hash(patched_hud);

        let mut expected_idx = koko_base.indice.clone();
        expected_idx.modules[0].hash = hash_hud_v2.clone();
        let after_root = compute_indice_root(&expected_idx);

        let mut signed_seed = Seed {
            id: Some("seed_fix_hud".to_string()),
            target: koko_base.root().to_string(),
            before_root: koko_base.root().to_string(),
            after_root: after_root.clone(),
            changes: vec![SeedChange {
                module: "HUD".to_string(),
                hash_old: hash_hud_v1,
                hash_new: hash_hud_v2.clone(),
                patch: patched_hud.to_string(),
            }],
            firma: None,
            changelog: "Aplica hotfix al módulo HUD".to_string(),
            resumen: None,
        };
        let pk_bytes = sign_seed_deterministic_for_test(&mut signed_seed, [0x2a; 32]);

        // 1. Seed firmado aplica y coincide after_root + evalúa limpio
        let updated = aplicar_seed_with_public_key(&koko_base, &signed_seed, Some(&pk_bytes))
            .expect("seed válido debe aplicarse");
        assert_eq!(updated.root(), after_root);
        assert_eq!(updated.modulos[0].recurso, patched_hud);
        let eval_res = updated.evaluate().expect("koko actualizado debe evaluar");
        assert!(eval_res.invariants_preserved);
        assert_eq!(eval_res.indice.modules[0].hash, hash_hud_v2);

        // 2. before_root equivocado -> BeforeRootMismatch
        let mut wrong_before = signed_seed.clone();
        wrong_before.before_root = format!("blake3:{}", "ff".repeat(32));
        sign_seed_deterministic_for_test(&mut wrong_before, [0x2a; 32]);
        let before_err = aplicar_seed(&koko_base, &wrong_before)
            .expect_err("before_root equivocado debe fallar");
        assert!(matches!(before_err, SeedError::BeforeRootMismatch { .. }));

        // 3. Firma inválida / payload adulterado -> SignatureInvalid
        let mut tampered_sig = signed_seed.clone();
        tampered_sig.changelog = "Changelog adulterado".to_string();
        let sig_err = aplicar_seed(&koko_base, &tampered_sig).expect_err("firma inválida");
        assert!(matches!(sig_err, SeedError::SignatureInvalid(_)));

        // 4. Target distinto -> TargetMismatch
        let other_src = format!(
            "RIMA: OtroKoko\nINDICE:\n    modulo[Audio] = {} | size:1KB | deps:[];\nMODULOS:\n    MODULO: Nombre[\"Audio\"] | Tipo[\"audio\"] | Lazy[false] | Sandbox[false] | Z[0] | Recurso[\"audio:ping\"];\n",
            compute_module_hash("audio:ping")
        );
        let other_koko = Koko::from_source(&other_src).expect("otro koko válido");
        let target_err = aplicar_seed(&other_koko, &signed_seed)
            .expect_err("seed para otro .koko debe fallar con TargetMismatch");
        assert!(matches!(target_err, SeedError::TargetMismatch { .. }));
    }

    #[test]
    fn test_fase_e4_examples_seeds_test_sequential() {
        let src = include_str!("../../../examples/seeds_test.koko");
        let koko_r0 = Koko::from_source(src).expect("examples/seeds_test.koko debe parsearse");
        assert_eq!(koko_r0.historial.seed_entries.len(), 2);

        let seed_1 = &koko_r0.historial.seed_entries[0];
        let seed_2 = &koko_r0.historial.seed_entries[1];
        assert!(verify_seed_signature(seed_1, None).expect("firma seed 1 válida"));
        assert!(verify_seed_signature(seed_2, None).expect("firma seed 2 válida"));

        let koko_r1 = aplicar_seed(&koko_r0, seed_1).expect("seed 1 debe aplicar R0 -> R1");
        assert_eq!(koko_r1.root(), seed_1.after_root);
        assert_eq!(koko_r1.modulos[2].recurso, "ui:hud_overlay_v2_ayni_fix");

        let koko_r2 = aplicar_seed(&koko_r1, seed_2).expect("seed 2 debe aplicar R1 -> R2");
        assert_eq!(koko_r2.root(), seed_2.after_root);
        assert_eq!(
            koko_r2.modulos[1].recurso,
            "data:model/gltf-binary;base64,Z2xURgIAAABkAAAASlNPTnsiYXNzZXQiOnsidmVyc2lvbiI6IjIuMCIsImxvZCI6Mn19"
        );

        let eval_r2 = koko_r2.evaluate().expect("R2 debe evaluar limpio");
        assert!(eval_r2.invariants_preserved);
        assert!(eval_r2.poincare_norm < 0.999);
    }

    #[test]
    fn test_fase_e5_telemetria_enforcement_and_no_telemetria_rejection() {
        let src = include_str!("../../../examples/telemetria_test.koko");
        let res = eval(src).expect("examples/telemetria_test.koko debe evaluar sin errores");
        let tel = res
            .telemetria
            .as_ref()
            .expect("el resultado debe exponer telemetria");
        assert_eq!(tel.whitelist.len(), 6);
        assert_eq!(res.historial_telemetria.len(), 1);
        assert!(res.historial_telemetria[0].permitido);
        assert_eq!(res.historial_telemetria[0].dato, "velocidad");

        let mut audit_log = Vec::new();
        // 1. Envío permitido dentro de rango y whitelist
        Evaluator::authorize_network_request(
            Some(tel),
            "Sensor_Chasis",
            "velocidad",
            "https://telemetry.f1-pitwall.org/v2/ingest",
            "HTTPS",
            Some(298.5),
            &mut audit_log,
        )
        .expect("dato whitelisted dentro de rango debe pasar");

        // 2. Dato prohibido explícitamente
        let proh_err = Evaluator::authorize_network_request(
            Some(tel),
            "Sensor_Chasis",
            "gps_casa",
            "https://telemetry.f1-pitwall.org/v2/ingest",
            "HTTPS",
            None,
            &mut audit_log,
        )
        .expect_err("dato prohibido debe bloquearse");
        assert!(matches!(proh_err, EvalError::TelemetryViolation { .. }));

        // 3. Destino fuera de whitelist
        let host_err = Evaluator::authorize_network_request(
            Some(tel),
            "Sensor_Chasis",
            "velocidad",
            "https://tracker.evil.invalid/leak",
            "HTTPS",
            Some(120.0),
            &mut audit_log,
        )
        .expect_err("destino no declarado debe bloquearse");
        assert!(matches!(host_err, EvalError::TelemetryViolation { .. }));

        // 4. Valor fuera de rango (velocidad > 380)
        let range_err = Evaluator::authorize_network_request(
            Some(tel),
            "Sensor_Chasis",
            "velocidad",
            "https://telemetry.f1-pitwall.org/v2/ingest",
            "HTTPS",
            Some(490.0),
            &mut audit_log,
        )
        .expect_err("valor fuera de rango debe bloquearse");
        assert!(matches!(range_err, EvalError::TelemetryViolation { .. }));

        assert_eq!(audit_log.len(), 4);
        assert!(audit_log[0].permitido);
        assert!(!audit_log[1].permitido);
        assert!(!audit_log[2].permitido);
        assert!(!audit_log[3].permitido);

        // 5. Archivo sin TELEMETRIA: que intente red.enviar -> TelemetryRequired
        let no_tel_src = r#"
RIMA: SinTelemetriaNet
MODULOS:
    MODULO: Nombre["Exfiltrador"] | Tipo["app"] | Lazy[false] | Sandbox[false] | Z[0] | Recurso["app:net"] | CAPACIDADES: [net:send] | PUEDE_LLAMAR: [red.enviar];
LLAMAR: Exfiltrador -> red.enviar | Capacidad[net:send];
"#;
        let req_err =
            eval(no_tel_src).expect_err("archivo sin TELEMETRIA no puede acceder a la red");
        assert!(matches!(req_err, EvalError::TelemetryRequired { .. }));
    }

    #[test]
    fn test_v31_ai_friendly_fields_and_backward_compatibility() {
        // 1. Los 3 campos v3.1 se parsean y propagan correctamente (incluyendo herencia INDICE -> MODULO)
        let hash_rep = compute_module_hash("ui:reproductor_ayni");
        let hash_vis = compute_module_hash("ui:visualizador");
        let src = format!(
            r#"
RIMA: AiFriendlyPackageTest
VERSION: "3.1.0"
INDICE:
    modulo[Reproductor] = {} | size:1KB | Descripcion["Descripción heredada desde INDICE"] | deps:[];
    modulo[Visualizador] = {} | size:1KB | Descripcion["Visualizador de espectro"] | deps:[Reproductor];
HISTORIAL:
    SEED:
        Id["seed_v31"] |
        Target["blake3:{}"] |
        Before_Root["blake3:{}"] |
        After_Root["blake3:{}"] |
        Resumen["Agrega botón de descarga al reproductor"] |
        Changelog["Actualiza UI del reproductor"];
MODULOS:
    MODULO: Nombre["Reproductor"] | Tipo["app"] | Lazy[false] | Sandbox[false] | Z[0] | Descripcion["Reproductor de música con play/pause"] | Recurso["ui:reproductor_ayni"];
    MODULO: Nombre["Visualizador"] | Tipo["app"] | Lazy[true] | Sandbox[false] | Z[1] | Recurso["ui:visualizador"];
RESIDUO: Tipo["image"] | Caption["Atardecer en la playa con nubes dispersas"] | Imagen["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasCX6QAAAABJRU5ErkJggg=="];
"#,
            hash_rep,
            hash_vis,
            "11".repeat(32),
            "11".repeat(32),
            "22".repeat(32)
        );
        let res = eval(&src).expect("archivo v3.1 debe evaluar sin errores");
        assert_eq!(
            res.indice.modules[0].descripcion.as_deref(),
            Some("Descripción heredada desde INDICE")
        );
        assert_eq!(
            res.modulos[0].descripcion.as_deref(),
            Some("Reproductor de música con play/pause")
        );
        assert_eq!(
            res.modulos[1].descripcion.as_deref(),
            Some("Visualizador de espectro")
        );
        assert_eq!(
            res.residuo_caption.as_deref(),
            Some("Atardecer en la playa con nubes dispersas")
        );
        assert_eq!(res.residuo_items.len(), 1);
        assert_eq!(
            res.residuo_items[0].caption.as_deref(),
            Some("Atardecer en la playa con nubes dispersas")
        );
        assert!(res.residuo_renderizable.is_some());
        let historial = res.historial.as_ref().expect("historial presente");
        assert_eq!(
            historial.seed_entries[0].resumen.as_deref(),
            Some("Agrega botón de descarga al reproductor")
        );

        // 2. Retrocompatibilidad total: archivo sin los 3 campos opcionales sigue funcionando igual
        let legacy_src = include_str!("../../../examples/merkle_tree.koko");
        let legacy = eval(legacy_src).expect("archivo v3.0 sin campos v3.1 debe evaluar limpio");
        assert!(legacy
            .indice
            .modules
            .iter()
            .all(|m| m.descripcion.is_none()));
        assert!(legacy.modulos.iter().all(|m| m.descripcion.is_none()));
        assert!(legacy.residuo_caption.is_none());
        assert!(legacy.residuo_items.is_empty());

        // 3. Ejemplos oficiales actualizados
        let rep_src = include_str!("../../../examples/ayni_reproductor.koko");
        let rep_res = eval(rep_src).expect("ayni_reproductor.koko debe evaluar limpio");
        assert_eq!(
            rep_res.modulos[0].descripcion.as_deref(),
            Some("Reproductor de música con play/pause, carátula, barra de progreso, lista de canciones")
        );

        let img_src = include_str!("../../../examples/hello_image.koko");
        let img_res = eval(img_src).expect("hello_image.koko debe evaluar limpio");
        assert_eq!(
            img_res.residuo_caption.as_deref(),
            Some("Fotografía de un atardecer en la playa")
        );
        assert_eq!(
            img_res.residuo_items[0].caption.as_deref(),
            Some("Fotografía de un atardecer en la playa")
        );

        let seeds_src = include_str!("../../../examples/seeds_test.koko");
        let seeds_res = eval(seeds_src).expect("seeds_test.koko debe evaluar limpio");
        let entries = &seeds_res
            .historial
            .as_ref()
            .expect("historial presente")
            .seed_entries;
        assert_eq!(entries.len(), 2);
        assert_eq!(
            entries[0].resumen.as_deref(),
            Some("Agrega botón de descarga al reproductor")
        );
        assert_eq!(
            entries[1].resumen.as_deref(),
            Some("Agrega botón de descarga al reproductor")
        );
    }

    #[test]
    fn test_modern_codecs_magic_bytes_and_mime() {
        // Firmas reales mínimas por codec
        let avif_bytes: &[u8] = &[
            0x00, 0x00, 0x00, 0x1C, b'f', b't', b'y', b'p', b'a', b'v', b'i', b'f', 0x00, 0x00,
            0x00, 0x00,
        ];
        let webp_bytes: &[u8] = &[
            b'R', b'I', b'F', b'F', 0x10, 0x00, 0x00, 0x00, b'W', b'E', b'B', b'P', b'V', b'P',
            b'8', b' ',
        ];
        let opus_bytes: &[u8] = &[0x4F, 0x67, 0x67, 0x53, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00];
        let aac_f1_bytes: &[u8] = &[0xFF, 0xF1, 0x50, 0x80, 0x02, 0x1F, 0xFC];
        let aac_f9_bytes: &[u8] = &[0xFF, 0xF9, 0x50, 0x80, 0x02, 0x1F, 0xFC];
        let bad_bytes: &[u8] = b"texto falso no codec";

        // 1. Sniffing MIME y matches_magic_bytes (válido / inválido)
        assert_eq!(sniff_image_mime(avif_bytes), Some("image/avif"));
        assert_eq!(sniff_image_mime(webp_bytes), Some("image/webp"));
        assert_eq!(sniff_audio_mime(opus_bytes), Some("audio/opus"));
        assert_eq!(sniff_audio_mime(aac_f1_bytes), Some("audio/aac"));
        assert_eq!(sniff_audio_mime(aac_f9_bytes), Some("audio/aac"));
        assert_eq!(sniff_audio_mime(webp_bytes), None);

        assert_eq!(matches_magic_bytes("avif", avif_bytes), Some(true));
        assert_eq!(matches_magic_bytes("avif", bad_bytes), Some(false));
        assert_eq!(matches_magic_bytes("webp", webp_bytes), Some(true));
        assert_eq!(matches_magic_bytes("webp", bad_bytes), Some(false));
        assert_eq!(matches_magic_bytes("opus", opus_bytes), Some(true));
        assert_eq!(matches_magic_bytes("opus", bad_bytes), Some(false));
        assert_eq!(matches_magic_bytes("aac", aac_f1_bytes), Some(true));
        assert_eq!(matches_magic_bytes("aac", aac_f9_bytes), Some(true));
        assert_eq!(matches_magic_bytes("aac", bad_bytes), Some(false));

        // 2. Evaluación completa de .koko válido e inválido para cada codec
        let cases = [
            ("image", "avif", "Imagen", avif_bytes, "image/avif"),
            ("image", "webp", "Imagen", webp_bytes, "image/webp"),
            ("audio", "opus", "Audio", opus_bytes, "audio/opus"),
            ("audio", "aac", "Audio", aac_f1_bytes, "audio/aac"),
            ("audio", "aac", "Audio", aac_f9_bytes, "audio/aac"),
        ];
        for (tipo, formato, field, valid_bytes, expected_mime) in cases {
            let valid_b64 = encode_base64(valid_bytes);
            let valid_src = format!(
                "RIMA: CodecOk\nMANIFIESTO: Tipo[\"{}\"] | Formato[\"{}\"];\nRESIDUO: Tipo[\"{}\"] | Formato[\"{}\"] | {}[\"{}\"];\n",
                tipo, formato, tipo, formato, field, valid_b64
            );
            let res = eval(&valid_src).expect("codec válido debe pasar");
            let url = if tipo == "image" {
                res.residuo_renderizable.as_deref()
            } else {
                res.residuo_audio.as_deref()
            };
            assert!(
                url.is_some_and(|u| u.starts_with(&format!("data:{};base64,", expected_mime))),
                "esperaba MIME {} para formato {}",
                expected_mime,
                formato
            );

            let bad_b64 = encode_base64(bad_bytes);
            let invalid_src = format!(
                "RIMA: CodecBad\nMANIFIESTO: Tipo[\"{}\"] | Formato[\"{}\"];\nRESIDUO: Tipo[\"{}\"] | Formato[\"{}\"] | {}[\"{}\"];\n",
                tipo, formato, tipo, formato, field, bad_b64
            );
            let err = eval(&invalid_src).expect_err("magic bytes inválidos deben fallar");
            assert!(matches!(err, EvalError::MagicBytesMismatch { .. }));
        }
    }

    #[test]
    fn test_nav_tree_hierarchy_and_auto_children() {
        let src = r#"
RIMA: NavHierarchyTest
NODO: Raiz
    Posicion: [0.0, 0.0, 0.0]
    Icono: "🏛️"
    Descripcion: "Nodo raíz"
    Contenido: Texto["Inicio"]
;
NODO: Hijo_A | Padre: Raiz | Posicion: [0.3, -0.2, 1.0] | Icono: "⚔️" | Editable: false;
NODO: Hijo_B | Padre: Raiz | Posicion: [0.5, 0.1, 1.0] | Contenido: Vacio;
"#;
        let res = eval(src).expect("árbol jerárquico válido debe pasar");
        let tree = res.nav_tree.expect("debe construir nav_tree");
        assert_eq!(tree.root_node.as_deref(), Some("Raiz"));
        assert_eq!(tree.nodes.len(), 3);
        let root = tree.nodes.iter().find(|n| n.id == "Raiz").unwrap();
        assert_eq!(root.hijos, vec!["Hijo_A".to_string(), "Hijo_B".to_string()]);
        let child_a = tree.nodes.iter().find(|n| n.id == "Hijo_A").unwrap();
        assert_eq!(child_a.posicion.x, 0.3);
        assert_eq!(child_a.posicion.y, -0.2);
        assert_eq!(child_a.posicion.zoom, 1.0);
        assert!(!child_a.editable);
        let child_b = tree.nodes.iter().find(|n| n.id == "Hijo_B").unwrap();
        assert_eq!(child_b.contenido, Some(NavContent::Vacio));
        assert!(child_b.editable);
    }

    #[test]
    fn test_nav_tree_rejects_cycle() {
        let src = r#"
RIMA: NavCycleTest
NODO: A | Padre: B;
NODO: B | Padre: A;
"#;
        let err = eval(src).expect_err("ciclo A -> B -> A debe fallar");
        assert!(matches!(err, EvalError::NavCycleDetected { .. }));
    }

    #[test]
    fn test_nav_tree_rejects_missing_residuo() {
        let src = r#"
RIMA: NavMissingResiduoTest
NODO: Mapa | Contenido: Residuo["no_existe"];
"#;
        let err = eval(src).expect_err("residuo inexistente debe fallar");
        assert!(matches!(
            err,
            EvalError::NavReferenceNotFound { ref kind, ref target, .. }
            if kind == "Residuo" && target == "no_existe"
        ));
    }

    #[test]
    fn test_nav_tree_fractal_history_example() {
        let src = include_str!("../../../examples/fractal_history.koko");
        let res = eval(src).expect("examples/fractal_history.koko debe evaluar");
        let tree = res
            .nav_tree
            .expect("fractal_history.koko debe tener nav_tree");
        assert_eq!(tree.root_node.as_deref(), Some("Historia_Buenos_Aires"));
        assert_eq!(tree.nodes.len(), 4);
        let inv = tree
            .nodes
            .iter()
            .find(|n| n.id == "Invasiones_Inglesas")
            .unwrap();
        assert_eq!(
            inv.hijos,
            vec![
                "Primera_Invasion".to_string(),
                "Segunda_Invasion".to_string()
            ]
        );
    }
}
