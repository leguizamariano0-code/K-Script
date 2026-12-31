//! Bindings WebAssembly (`wasm-bindgen`) para Kori VM.
//!
//! Expone un punto de entrada mínimo (`eval_koko`) que parsea y evalúa
//! programas K-Script / `.koko` v2.0 y devuelve el resultado en JSON.

use crate::kscript::ast::{
    decode_base64, CapaItem, DatoPermitido, FileVersion, FirmaBlock, HistorialBlock, IndexBlock,
    LayoutSection, Manifiesto, ModuleEntry, ModuloItem, Parametro, RecursosBlock, ReferenciaResult,
    ResiduoItem, Seed, SeedChange, TelemetriaBlock, TelemetriaDestino, TelemetriaLogEntry,
    TelemetriaWhitelistEntry, WeightsBlock,
};
use crate::kscript::evaluator::{CompressionStats, EvaluationResult, RuntimeCapabilities, Value};
use crate::kscript::nav_ast::{KokoNavTree, NavContent, NavNode};
use crate::kscript::ui_ast::{
    AirScale, KokoTheme, KokoUiSection, KokoUiTree, ResponsiveMutation, UiContent, UiContentItem,
    UiGlyphLayout, UiGlyphOrientation, UiModifier, UiReference, WindRoseLayout, WindRoseSlot,
};
use crate::kscript::ui_tokens::{UiGridSpec, VibeTokens};
use crate::{Evaluator, Parser};
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

/// Evalúa código K-Script / `.koko` v2.0 y devuelve un JSON serializado.
#[wasm_bindgen]
pub fn eval_koko(source: &str) -> String {
    evaluate_koko_json(source)
}

/// Evalúa código `.koko` v2.0 exigiendo opcionalmente una llave pública ML-DSA-44 en Base64.
#[wasm_bindgen]
pub fn eval_koko_with_pk(source: &str, pk_b64: &str) -> String {
    let trimmed = pk_b64.trim();
    if trimmed.is_empty() {
        return evaluate_koko_json(source);
    }
    match decode_base64(trimmed) {
        Ok(pk_bytes) => evaluate_koko_json_with_pk(source, Some(&pk_bytes)),
        Err(_) => "{\"ok\":false,\"stage\":\"eval\",\"error\":\"Archivo adulterado o firma inválida (PublicKey Base64 inválida)\"}".to_string(),
    }
}

/// Versión del runtime Kori VM compilado en WASM.
#[wasm_bindgen]
pub fn korivm_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// Función pura en Rust (testable en nativo y WASM) que ejecuta `Parser::parse`
/// + `Evaluator::evaluate` y serializa `EvaluationResult` (o error) a JSON.
pub fn evaluate_koko_json(source: &str) -> String {
    evaluate_koko_json_with_pk(source, None)
}

pub fn evaluate_koko_json_with_pk(source: &str, expected_pk: Option<&[u8]>) -> String {
    let rima = match Parser::parse(source) {
        Ok(r) => r,
        Err(e) => {
            return format!(
                "{{\"ok\":false,\"stage\":\"parse\",\"error\":{}}}",
                json_string(&e.to_string())
            );
        }
    };

    match Evaluator::evaluate_with_public_key(&rima, expected_pk) {
        Ok(res) => result_to_json(&rima.name, rima.version, &res),
        Err(e) => format!(
            "{{\"ok\":false,\"stage\":\"eval\",\"error\":{}}}",
            json_string(&e.to_string())
        ),
    }
}

pub fn evaluate_koko_json_with_capabilities(
    source: &str,
    expected_pk: Option<&[u8]>,
    capabilities: RuntimeCapabilities,
) -> String {
    let rima = match Parser::parse(source) {
        Ok(r) => r,
        Err(e) => {
            return format!(
                "{{\"ok\":false,\"stage\":\"parse\",\"error\":{}}}",
                json_string(&e.to_string())
            );
        }
    };

    match Evaluator::evaluate_with_capabilities(&rima, expected_pk, None, capabilities) {
        Ok(res) => result_to_json(&rima.name, rima.version, &res),
        Err(e) => format!(
            "{{\"ok\":false,\"stage\":\"eval\",\"error\":{}}}",
            json_string(&e.to_string())
        ),
    }
}

fn result_to_json(name: &str, version: FileVersion, res: &EvaluationResult) -> String {
    let version_str = match version {
        FileVersion::KScriptV11 => "KScriptV11",
        FileVersion::KokoV20 => "KokoV20",
        FileVersion::Mixed => "Mixed",
        FileVersion::Unknown => "Unknown",
    };

    let state_json = res
        .final_state
        .iter()
        .map(json_number)
        .collect::<Vec<_>>()
        .join(",");

    let topology_json = topology_to_json(&res.topology);
    let weights_json = match &res.weights {
        Some(w) => weights_to_json(w),
        None => "null".to_string(),
    };
    let layout_json = layout_sections_to_json(&res.layout);
    let ui_tree_json = match &res.ui_tree {
        Some(tree) => ui_tree_to_json(tree),
        None => "null".to_string(),
    };
    let nav_tree_json = match &res.nav_tree {
        Some(tree) => nav_tree_to_json(tree),
        None => "null".to_string(),
    };
    let manifiesto_json = match &res.manifiesto {
        Some(m) => manifiesto_to_json(m),
        None => "null".to_string(),
    };
    let indice_json = indice_to_json(&res.indice);
    let historial_json = match &res.historial {
        Some(h) => historial_to_json(h),
        None => "null".to_string(),
    };
    let recursos_json = match &res.recursos_declarados {
        Some(r) => recursos_to_json(r),
        None => "null".to_string(),
    };
    let firma_json = match &res.firma {
        Some(f) => firma_to_json(f),
        None => "null".to_string(),
    };
    let residuo_json = match &res.residuo_renderizable {
        Some(url) => json_string(url),
        None => "null".to_string(),
    };
    let residuo_audio_json = match &res.residuo_audio {
        Some(url) => json_string(url),
        None => "null".to_string(),
    };
    let residuo_3d_json = match &res.residuo_3d {
        Some(url) => json_string(url),
        None => "null".to_string(),
    };
    let residuo_caption_json = opt_json_string(&res.residuo_caption);
    let residuo_items_json = res
        .residuo_items
        .iter()
        .map(residuo_item_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let compression_stats_json = match &res.compression_stats {
        Some(cs) => compression_stats_to_json(cs),
        None => "null".to_string(),
    };
    let composicion_json = res
        .composicion
        .iter()
        .map(capa_item_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let modulos_json = res
        .modulos
        .iter()
        .map(modulo_item_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let telemetria_json = match &res.telemetria {
        Some(t) => telemetria_to_json(t),
        None => "null".to_string(),
    };
    let historial_telemetria_json = res
        .historial_telemetria
        .iter()
        .map(telemetria_log_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let referencia_json = match &res.referencia {
        Some(r) => referencia_to_json(r),
        None => "null".to_string(),
    };
    let referencias_json = res
        .referencias
        .iter()
        .map(referencia_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let last_value_json = value_to_json(&res.last_value);
    let history_json = res
        .history
        .iter()
        .map(|h| json_string(h))
        .collect::<Vec<_>>()
        .join(",");

    format!(
        "{{\"ok\":true,\"rimaName\":{},\"version\":{},\"finalState\":[{}],\
\"poincareNorm\":{},\"invariantsPreserved\":{},\"topology\":{},\
\"weights\":{},\"layout\":[{}],\"uiTree\":{},\"nav_tree\":{},\"manifiesto\":{},\
\"indice\":{},\"historial\":{},\
\"recursos_declarados\":{},\"firma\":{},\"firmaVerificada\":{},\
\"composicion\":[{}],\"modulos\":[{}],\"telemetria\":{},\"historial_telemetria\":[{}],\
\"referencia\":{},\"referencias\":[{}],\
\"snapshotCount\":{},\"canRollback\":{},\"residuo_renderizable\":{},\
\"residuo_audio\":{},\"residuo_3d\":{},\"residuo_caption\":{},\"residuo_items\":[{}],\"compressionStats\":{},\
\"lastValue\":{},\"history\":[{}]}}",
        json_string(name),
        json_string(version_str),
        state_json,
        json_number(&res.poincare_norm),
        res.invariants_preserved,
        topology_json,
        weights_json,
        layout_json,
        ui_tree_json,
        nav_tree_json,
        manifiesto_json,
        indice_json,
        historial_json,
        recursos_json,
        firma_json,
        res.firma_verificada,
        composicion_json,
        modulos_json,
        telemetria_json,
        historial_telemetria_json,
        referencia_json,
        referencias_json,
        res.snapshot_count,
        res.can_rollback,
        residuo_json,
        residuo_audio_json,
        residuo_3d_json,
        residuo_caption_json,
        residuo_items_json,
        compression_stats_json,
        last_value_json,
        history_json,
    )
}

fn opt_json_string(opt: &Option<String>) -> String {
    match opt {
        Some(s) => json_string(s),
        None => "null".to_string(),
    }
}

fn manifiesto_to_json(m: &Manifiesto) -> String {
    format!(
        "{{\"tipo\":{},\"descripcion\":{},\"icono\":{},\"formato\":{},\"codificacion\":{}}}",
        opt_json_string(&m.tipo),
        opt_json_string(&m.descripcion),
        opt_json_string(&m.icono),
        opt_json_string(&m.formato),
        opt_json_string(&m.codificacion),
    )
}

fn recursos_to_json(r: &RecursosBlock) -> String {
    format!(
        "{{\"memoriaMax\":{},\"gpuMax\":{},\"cpuMax\":{}}}",
        opt_json_string(&r.memoria_max),
        opt_json_string(&r.gpu_max),
        opt_json_string(&r.cpu_max),
    )
}

fn residuo_item_to_json(item: &ResiduoItem) -> String {
    format!(
        "{{\"tipo\":{},\"mime\":{},\"data_url\":{},\"caption\":{}}}",
        opt_json_string(&item.tipo),
        opt_json_string(&item.mime),
        opt_json_string(&item.data_url),
        opt_json_string(&item.caption),
    )
}

fn compression_stats_to_json(cs: &CompressionStats) -> String {
    format!(
        "{{\"codificacion\":{},\"compressedBytes\":{},\"decompressedBytes\":{},\"ratioPct\":{}}}",
        json_string(&cs.codificacion),
        cs.compressed_bytes,
        cs.decompressed_bytes,
        json_number(&cs.ratio_pct),
    )
}

fn firma_to_json(f: &FirmaBlock) -> String {
    format!(
        "{{\"algoritmo\":{},\"hash\":{},\"sello\":{},\"publicKey\":{}}}",
        json_string(&f.algoritmo),
        opt_json_string(&f.hash),
        opt_json_string(&f.sello),
        opt_json_string(&f.public_key),
    )
}

fn capa_item_to_json(c: &CapaItem) -> String {
    format!(
        "{{\"nombre\":{},\"z\":{},\"modo\":{},\"opacidad\":{},\"recurso\":{}}}",
        json_string(&c.nombre),
        c.z,
        json_string(&c.modo),
        c.opacidad,
        json_string(&c.recurso),
    )
}

fn string_slice_to_json_items(items: &[String]) -> String {
    items
        .iter()
        .map(|s| json_string(s))
        .collect::<Vec<_>>()
        .join(",")
}

fn module_entry_to_json(entry: &ModuleEntry) -> String {
    let deps = string_slice_to_json_items(&entry.deps);
    let caps = string_slice_to_json_items(&entry.capacidades);
    let allow = string_slice_to_json_items(&entry.puede_llamar);
    let deny = string_slice_to_json_items(&entry.no_puede_llamar);
    format!(
        "{{\"name\":{},\"hash\":{},\"size_bytes\":{},\"deps\":[{}],\"capacidades\":[{}],\"puede_llamar\":[{}],\"no_puede_llamar\":[{}],\"descripcion\":{}}}",
        json_string(&entry.name),
        json_string(&entry.hash),
        entry.size_bytes,
        deps,
        caps,
        allow,
        deny,
        opt_json_string(&entry.descripcion),
    )
}

fn indice_to_json(idx: &IndexBlock) -> String {
    let modules = idx
        .modules
        .iter()
        .map(module_entry_to_json)
        .collect::<Vec<_>>()
        .join(",");
    format!("{{\"modules\":[{}]}}", modules)
}

fn seed_change_to_json(c: &SeedChange) -> String {
    format!(
        "{{\"module\":{},\"hash_old\":{},\"hash_new\":{},\"patch\":{}}}",
        json_string(&c.module),
        json_string(&c.hash_old),
        json_string(&c.hash_new),
        json_string(&c.patch),
    )
}

fn seed_to_json(s: &Seed) -> String {
    let changes = s
        .changes
        .iter()
        .map(seed_change_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let firma_json = match &s.firma {
        Some(f) => firma_to_json(f),
        None => "null".to_string(),
    };
    format!(
        "{{\"id\":{},\"target\":{},\"before_root\":{},\"after_root\":{},\"changes\":[{}],\"firma\":{},\"changelog\":{},\"resumen\":{}}}",
        opt_json_string(&s.id),
        json_string(&s.target),
        json_string(&s.before_root),
        json_string(&s.after_root),
        changes,
        firma_json,
        json_string(&s.changelog),
        opt_json_string(&s.resumen),
    )
}

fn historial_to_json(h: &HistorialBlock) -> String {
    let seeds = h
        .seeds
        .iter()
        .map(|s| json_string(s))
        .collect::<Vec<_>>()
        .join(",");
    if h.seed_entries.is_empty() {
        format!("{{\"seeds\":[{}]}}", seeds)
    } else {
        let entries = h
            .seed_entries
            .iter()
            .map(seed_to_json)
            .collect::<Vec<_>>()
            .join(",");
        format!("{{\"seeds\":[{}],\"seedEntries\":[{}]}}", seeds, entries)
    }
}

fn modulo_item_to_json(m: &ModuloItem) -> String {
    let estado = if m.activo { "activo" } else { "dormido_lazy" };
    let caps = string_slice_to_json_items(&m.capacidades);
    let allow = string_slice_to_json_items(&m.puede_llamar);
    let deny = string_slice_to_json_items(&m.no_puede_llamar);
    format!(
        "{{\"nombre\":{},\"tipo\":{},\"lazy\":{},\"sandbox\":{},\"z\":{},\"recurso\":{},\"modo\":{},\"activo\":{},\"estado\":{},\"hash\":{},\"capacidades\":[{}],\"puede_llamar\":[{}],\"no_puede_llamar\":[{}],\"restringido\":{},\"descripcion\":{}}}",
        json_string(&m.nombre),
        json_string(&m.tipo),
        m.lazy,
        m.sandbox,
        m.z,
        json_string(&m.recurso),
        opt_json_string(&m.modo),
        m.activo,
        json_string(estado),
        opt_json_string(&m.hash),
        caps,
        allow,
        deny,
        m.restringido,
        opt_json_string(&m.descripcion),
    )
}

fn telemetria_destino_to_json(d: &TelemetriaDestino) -> String {
    format!(
        "{{\"url\":{},\"protocolo\":{},\"firma\":{}}}",
        json_string(&d.url),
        json_string(&d.protocolo),
        opt_json_string(&d.firma),
    )
}

fn telemetria_dato_to_json(d: &DatoPermitido) -> String {
    format!(
        "{{\"nombre\":{},\"tipo\":{},\"rango\":{}}}",
        json_string(&d.nombre),
        json_string(&d.tipo),
        opt_json_string(&d.rango),
    )
}

fn telemetria_whitelist_to_json(w: &TelemetriaWhitelistEntry) -> String {
    format!(
        "{{\"dato\":{},\"destino\":{},\"protocolo\":{}}}",
        json_string(&w.dato),
        json_string(&w.destino),
        json_string(&w.protocolo),
    )
}

fn telemetria_to_json(t: &TelemetriaBlock) -> String {
    let destinos = t
        .destinos
        .iter()
        .map(telemetria_destino_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let datos_permitidos = t
        .datos_permitidos
        .iter()
        .map(telemetria_dato_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let datos_prohibidos = string_slice_to_json_items(&t.datos_prohibidos);
    let whitelist = t
        .whitelist
        .iter()
        .map(telemetria_whitelist_to_json)
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "{{\"proposito\":{},\"destinos\":[{}],\"datos_permitidos\":[{}],\"datos_prohibidos\":[{}],\"frecuencia\":{},\"retencion\":{},\"consentimiento\":{},\"whitelist\":[{}]}}",
        json_string(&t.proposito),
        destinos,
        datos_permitidos,
        datos_prohibidos,
        json_string(&t.frecuencia),
        json_string(&t.retencion),
        json_string(&t.consentimiento),
        whitelist,
    )
}

fn telemetria_log_to_json(entry: &TelemetriaLogEntry) -> String {
    format!(
        "{{\"modulo\":{},\"dato\":{},\"destino\":{},\"protocolo\":{},\"permitido\":{},\"motivo\":{}}}",
        json_string(&entry.modulo),
        json_string(&entry.dato),
        json_string(&entry.destino),
        json_string(&entry.protocolo),
        entry.permitido,
        json_string(&entry.motivo),
    )
}

fn referencia_to_json(r: &ReferenciaResult) -> String {
    let imp = r
        .importar
        .iter()
        .map(|s| json_string(s))
        .collect::<Vec<_>>()
        .join(",");
    let keys = r
        .imported_keys
        .iter()
        .map(|s| json_string(s))
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "{{\"archivo\":{},\"importar\":[{}],\"importedKeys\":[{}]}}",
        json_string(&r.archivo),
        imp,
        keys
    )
}

fn topology_to_json(topology: &HashMap<String, Parametro>) -> String {
    let mut keys: Vec<&String> = topology.keys().collect();
    keys.sort();
    let entries = keys
        .into_iter()
        .map(|k| format!("{}:{}", json_string(k), param_to_json(&topology[k])))
        .collect::<Vec<_>>()
        .join(",");
    format!("{{{}}}", entries)
}

fn weights_to_json(w: &WeightsBlock) -> String {
    format!(
        "{{\"topologicos\":{},\"causales\":{},\"resonancia\":{},\"interferencia\":{}}}",
        json_number(&w.topologicos),
        json_number(&w.causales),
        json_number(&w.resonancia),
        json_number(&w.interferencia),
    )
}

fn layout_sections_to_json(sections: &[LayoutSection]) -> String {
    sections
        .iter()
        .map(layout_section_to_json)
        .collect::<Vec<_>>()
        .join(",")
}

fn layout_section_to_json(sec: &LayoutSection) -> String {
    format!(
        "{{\"name\":{},\"isLeaf\":{},\"children\":[{}]}}",
        json_string(&sec.name),
        sec.is_leaf,
        layout_sections_to_json(&sec.children),
    )
}

fn wind_rose_slot_name(slot: WindRoseSlot) -> &'static str {
    match slot {
        WindRoseSlot::North => "North",
        WindRoseSlot::NorthSub => "NorthSub",
        WindRoseSlot::West => "West",
        WindRoseSlot::WestTotal => "WestTotal",
        WindRoseSlot::Center => "Center",
        WindRoseSlot::East => "East",
        WindRoseSlot::South => "South",
    }
}

fn air_scale_to_json(scale: AirScale) -> String {
    match scale {
        AirScale::Zero => "{\"kind\":\"Zero\"}".to_string(),
        AirScale::One => "{\"kind\":\"One\"}".to_string(),
        AirScale::Two => "{\"kind\":\"Two\"}".to_string(),
        AirScale::Explicit(v) => format!("{{\"kind\":\"Explicit\",\"value\":{}}}", v),
    }
}

fn ui_modifier_to_json(m: &UiModifier) -> String {
    let val = opt_json_string(&m.value);
    let num = match m.numeric_value {
        Some(n) => n.to_string(),
        None => "null".to_string(),
    };
    format!(
        "{{\"key\":{},\"value\":{},\"numericValue\":{}}}",
        json_string(&m.key),
        val,
        num
    )
}

fn ui_content_item_to_json(item: &UiContentItem) -> String {
    match item {
        UiContentItem::Air { scale, dashes } => format!(
            "{{\"kind\":\"Air\",\"scale\":{},\"dashes\":{}}}",
            air_scale_to_json(*scale),
            dashes
        ),
        UiContentItem::Text(t) => format!("{{\"kind\":\"Text\",\"text\":{}}}", json_string(t)),
        UiContentItem::Widget {
            label,
            options,
            modifiers,
        } => {
            let opts = options
                .iter()
                .map(|o| json_string(o))
                .collect::<Vec<_>>()
                .join(",");
            let mods = modifiers
                .iter()
                .map(ui_modifier_to_json)
                .collect::<Vec<_>>()
                .join(",");
            format!(
                "{{\"kind\":\"Widget\",\"label\":{},\"options\":[{}],\"modifiers\":[{}]}}",
                json_string(label),
                opts,
                mods
            )
        }
        UiContentItem::SlotRef(s) => {
            format!(
                "{{\"kind\":\"SlotRef\",\"slot\":{}}}",
                json_string(wind_rose_slot_name(*s))
            )
        }
        UiContentItem::Group(inner) => {
            let items = inner
                .iter()
                .map(ui_content_item_to_json)
                .collect::<Vec<_>>()
                .join(",");
            format!("{{\"kind\":\"Group\",\"items\":[{}]}}", items)
        }
    }
}

fn ui_content_to_json(c: &UiContent) -> String {
    let items = c
        .items
        .iter()
        .map(ui_content_item_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let mods = c
        .modifiers
        .iter()
        .map(ui_modifier_to_json)
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "{{\"raw\":{},\"items\":[{}],\"modifiers\":[{}]}}",
        json_string(&c.raw),
        items,
        mods
    )
}

fn opt_ui_content_to_json(c: &Option<UiContent>) -> String {
    match c {
        Some(v) => ui_content_to_json(v),
        None => "null".to_string(),
    }
}

fn wind_rose_to_json(wr: &WindRoseLayout) -> String {
    let declared = wr
        .declared_slots
        .iter()
        .map(|s| json_string(wind_rose_slot_name(*s)))
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "{{\"north\":{},\"northSub\":{},\"west\":{},\"westTotal\":{},\"center\":{},\"east\":{},\"south\":{},\"declaredSlots\":[{}]}}",
        opt_ui_content_to_json(&wr.north),
        opt_ui_content_to_json(&wr.north_sub),
        opt_ui_content_to_json(&wr.west),
        opt_ui_content_to_json(&wr.west_total),
        opt_ui_content_to_json(&wr.center),
        opt_ui_content_to_json(&wr.east),
        opt_ui_content_to_json(&wr.south),
        declared
    )
}

fn ui_glyph_layout_to_json(gl: &UiGlyphLayout) -> String {
    let ori = match gl.orientation {
        UiGlyphOrientation::Vertical => "Vertical",
        UiGlyphOrientation::Horizontal => "Horizontal",
    };
    let cols = match gl.columns {
        Some(n) => n.to_string(),
        None => "null".to_string(),
    };
    let items = gl
        .items
        .iter()
        .map(ui_content_item_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let mods = gl
        .modifiers
        .iter()
        .map(ui_modifier_to_json)
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "{{\"orientation\":{},\"columns\":{},\"items\":[{}],\"modifiers\":[{}]}}",
        json_string(ori),
        cols,
        items,
        mods
    )
}

fn responsive_mutation_to_json(r: &ResponsiveMutation) -> String {
    let mods = r
        .modifiers
        .iter()
        .map(ui_modifier_to_json)
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "{{\"sourceSlot\":{},\"condition\":{},\"targetSlot\":{},\"modifiers\":[{}]}}",
        json_string(wind_rose_slot_name(r.source_slot)),
        json_string(&r.condition),
        json_string(wind_rose_slot_name(r.target_slot)),
        mods
    )
}

fn vibe_tokens_to_json(v: &VibeTokens) -> String {
    format!(
        "{{\"name\":{},\"bg\":{},\"primary\":{},\"accent\":{},\"text\":{},\"radius\":{},\"blur\":{},\"typography\":{}}}",
        json_string(&v.name),
        json_string(&v.bg),
        json_string(&v.primary),
        json_string(&v.accent),
        json_string(&v.text),
        v.radius,
        v.blur,
        json_string(&v.typography)
    )
}

fn ui_grid_spec_to_json(g: UiGridSpec) -> String {
    match g {
        UiGridSpec::Matrix { columns, rows } => {
            format!(
                "{{\"kind\":\"Matrix\",\"columns\":{},\"rows\":{}}}",
                columns, rows
            )
        }
        UiGridSpec::AutoFit => "{\"kind\":\"AutoFit\"}".to_string(),
    }
}

fn ui_section_to_json(sec: &KokoUiSection) -> String {
    let air_json = match sec.air_scale {
        Some(s) => air_scale_to_json(s),
        None => "null".to_string(),
    };
    let vibe_json = match &sec.vibe {
        Some(v) => vibe_tokens_to_json(v),
        None => "null".to_string(),
    };
    let align_json = match sec.align {
        Some(a) => json_string(a.as_str()),
        None => "null".to_string(),
    };
    let tipo_json = match sec.typography_scale {
        Some(t) => json_string(t.as_str()),
        None => "null".to_string(),
    };
    let grid_json = match sec.grid {
        Some(g) => ui_grid_spec_to_json(g),
        None => "null".to_string(),
    };
    let focus_json = opt_json_string(&sec.focus);
    let active_json = match sec.active {
        Some(b) => b.to_string(),
        None => "null".to_string(),
    };
    let mods = sec
        .modifiers
        .iter()
        .map(ui_modifier_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let glyphs = sec
        .glyph_layouts
        .iter()
        .map(ui_glyph_layout_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let maps = layout_sections_to_json(&sec.map_sections);
    let resp = sec
        .responsive
        .iter()
        .map(responsive_mutation_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let children = sec
        .children
        .iter()
        .map(ui_section_to_json)
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "{{\"name\":{},\"windowControls\":{},\"windRose\":{},\"airScale\":{},\"vibe\":{},\"align\":{},\"typographyScale\":{},\"grid\":{},\"focus\":{},\"active\":{},\"modifiers\":[{}],\"glyphLayouts\":[{}],\"mapSections\":[{}],\"responsive\":[{}],\"children\":[{}]}}",
        json_string(&sec.name),
        opt_json_string(&sec.window_controls),
        wind_rose_to_json(&sec.wind_rose),
        air_json,
        vibe_json,
        align_json,
        tipo_json,
        grid_json,
        focus_json,
        active_json,
        mods,
        glyphs,
        maps,
        resp,
        children
    )
}

fn koko_theme_to_json(t: &KokoTheme) -> String {
    let tokens = t
        .tokens
        .iter()
        .map(|(k, v)| format!("[{},{}]", json_string(k), json_string(v)))
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "{{\"essence\":{},\"background\":{},\"primary\":{},\"accent\":{},\"tokens\":[{}]}}",
        opt_json_string(&t.essence),
        opt_json_string(&t.background),
        opt_json_string(&t.primary),
        opt_json_string(&t.accent),
        tokens
    )
}

fn ui_reference_to_json(r: &UiReference) -> String {
    format!(
        "{{\"target\":{},\"section\":{}}}",
        json_string(&r.target),
        opt_json_string(&r.section)
    )
}

fn ui_tree_to_json(tree: &KokoUiTree) -> String {
    let sections = tree
        .sections
        .iter()
        .map(ui_section_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let theme = match &tree.theme {
        Some(t) => koko_theme_to_json(t),
        None => "null".to_string(),
    };
    let resp = tree
        .responsive
        .iter()
        .map(responsive_mutation_to_json)
        .collect::<Vec<_>>()
        .join(",");
    let refs = tree
        .references
        .iter()
        .map(ui_reference_to_json)
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "{{\"sections\":[{}],\"theme\":{},\"responsive\":[{}],\"references\":[{}]}}",
        sections, theme, resp, refs
    )
}

fn nav_content_to_json(content: &NavContent) -> String {
    match content {
        NavContent::Texto(v) => format!("{{\"kind\":\"Texto\",\"value\":{}}}", json_string(v)),
        NavContent::Residuo(id) => format!("{{\"kind\":\"Residuo\",\"id\":{}}}", json_string(id)),
        NavContent::Modulo(id) => format!("{{\"kind\":\"Modulo\",\"id\":{}}}", json_string(id)),
        NavContent::Vacio => "{\"kind\":\"Vacio\"}".to_string(),
    }
}

fn nav_node_to_json(node: &NavNode) -> String {
    let contenido = match &node.contenido {
        Some(c) => nav_content_to_json(c),
        None => "null".to_string(),
    };
    let hijos = node
        .hijos
        .iter()
        .map(|h| json_string(h))
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "{{\"id\":{},\"padre\":{},\"posicion\":{{\"x\":{},\"y\":{},\"zoom\":{}}},\"icono\":{},\"descripcion\":{},\"contenido\":{},\"hijos\":[{}],\"editable\":{}}}",
        json_string(&node.id),
        opt_json_string(&node.padre),
        json_number(&node.posicion.x),
        json_number(&node.posicion.y),
        json_number(&node.posicion.zoom),
        opt_json_string(&node.icono),
        opt_json_string(&node.descripcion),
        contenido,
        hijos,
        node.editable
    )
}

fn nav_tree_to_json(tree: &KokoNavTree) -> String {
    let nodes = tree
        .nodes
        .iter()
        .map(nav_node_to_json)
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "{{\"nodes\":[{}],\"root_node\":{}}}",
        nodes,
        opt_json_string(&tree.root_node)
    )
}

fn value_to_json(val: &Value) -> String {
    match val {
        Value::Null => "{\"kind\":\"Null\"}".to_string(),
        Value::Bool(b) => format!("{{\"kind\":\"Bool\",\"value\":{}}}", b),
        Value::Integer(i) => format!("{{\"kind\":\"Integer\",\"value\":{}}}", i),
        Value::Number(n) => format!("{{\"kind\":\"Number\",\"value\":{}}}", json_number(n)),
        Value::String(s) => format!("{{\"kind\":\"String\",\"value\":{}}}", json_string(s)),
        Value::Vector8(v) => {
            let items = v.iter().map(json_number).collect::<Vec<_>>().join(",");
            format!("{{\"kind\":\"Vector8\",\"value\":[{}]}}", items)
        }
        Value::Array(arr) => {
            let items = arr.iter().map(value_to_json).collect::<Vec<_>>().join(",");
            format!("{{\"kind\":\"Array\",\"value\":[{}]}}", items)
        }
        Value::Effect { kind, payload } => format!(
            "{{\"kind\":\"Effect\",\"effectType\":{},\"payload\":{}}}",
            json_string(kind),
            json_string(payload),
        ),
    }
}

fn param_to_json(param: &Parametro) -> String {
    match param {
        Parametro::Number(n) | Parametro::Hertz(n) => json_number(n),
        Parametro::Integer(i) => i.to_string(),
        Parametro::String(s) | Parametro::Identifier(s) => json_string(s),
        Parametro::Reference(r) => json_string(&format!("@{}", r)),
        Parametro::Array(items) => {
            let body = items
                .iter()
                .map(param_to_json)
                .collect::<Vec<_>>()
                .join(",");
            format!("[{}]", body)
        }
        Parametro::KeyValue(kv) => {
            format!("{{{}:{}}}", json_string(&kv.key), param_to_json(&kv.value))
        }
        Parametro::BinaryOp { .. } => "null".to_string(),
        Parametro::ResiduoData(rd) => {
            json_string(&format!("data:{};base64,{}", rd.mime_type, rd.base64))
        }
    }
}

fn json_number(n: &f64) -> String {
    if n.is_finite() {
        format!("{}", n)
    } else {
        "null".to_string()
    }
}

fn json_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_wasm_eval_koko_success() {
        let src = r#"
RIMA: WasmSmoke
INVARIANT: Etica >= 0.85
RESONANCIA: Vector[0.1, 0.1, 0.1, 0.1, 0.90, 0.1, 0.5, 0.2]
Cultivar: Micelio
🗺️[ Header / [ Sidebar / Body ] / Footer ]
"#;
        let json = evaluate_koko_json(src);
        assert!(json.contains("\"ok\":true"));
        assert!(json.contains("\"rimaName\":\"WasmSmoke\""));
        assert!(json.contains("\"version\":\"KokoV20\""));
        assert!(json.contains("\"invariantsPreserved\":true"));
        assert!(json.contains("\"effectType\":\"cultivate\""));
        assert!(json.contains("\"name\":\"Sidebar\""));
    }

    #[test]
    fn test_wasm_eval_koko_parse_and_eval_errors() {
        let parse_err = evaluate_koko_json("RIMA:");
        assert!(parse_err.contains("\"ok\":false"));
        assert!(parse_err.contains("\"stage\":\"parse\""));

        let eval_err = evaluate_koko_json("InventadoXYZ: Suelo_Biotico");
        assert!(eval_err.contains("\"ok\":false"));
        assert!(eval_err.contains("\"stage\":\"eval\""));
    }

    #[test]
    fn test_wasm_json_string_escaping() {
        let escaped = json_string("hola \"mundo\"\n\\test");
        assert_eq!(escaped, "\"hola \\\"mundo\\\"\\n\\\\test\"");
    }

    #[test]
    fn test_wasm_eval_hello_image_residuo() {
        let src = include_str!("../../examples/hello_image.koko");
        let json = evaluate_koko_json(src);
        assert!(json.contains("\"ok\":true"));
        assert!(json.contains("\"rimaName\":\"HelloImage_Capa4\""));
        assert!(json.contains("\"residuo_renderizable\":\"data:image/png;base64,iVBORw0KGgo"));
    }

    #[test]
    fn test_wasm_eval_manifiesto_and_mismatch() {
        let src = r#"
RIMA: ManifiestoWasm
MANIFIESTO: Tipo["image"] | Descripcion["Cielo azul"] | Icono["mountain"] | Formato["png"];
RESIDUO: Tipo["image"] | Imagen["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="];
"#;
        let json = evaluate_koko_json(src);
        assert!(json.contains("\"ok\":true"));
        assert!(json.contains("\"manifiesto\":{\"tipo\":\"image\",\"descripcion\":\"Cielo azul\",\"icono\":\"mountain\",\"formato\":\"png\",\"codificacion\":null}"));

        let spoofed = r#"
RIMA: SpoofWasm
MANIFIESTO: Tipo["image"] | Descripcion["Gatito"];
RESIDUO: Tipo["script"] | Codigo["bad()"];
"#;
        let err_json = evaluate_koko_json(spoofed);
        assert!(err_json.contains("\"ok\":false"));
        assert!(err_json.contains("\"stage\":\"eval\""));

        let liar = r#"
RIMA: LiarMagicWasm
MANIFIESTO: Tipo["image"] | Descripcion["Gatito"];
RESIDUO: Tipo["image"] | Imagen["dGV4dG8gcGxhbm8="];
"#;
        let liar_json = evaluate_koko_json(liar);
        assert!(liar_json.contains("\"ok\":false"));
        assert!(liar_json.contains("\"stage\":\"eval\""));
        assert!(liar_json.contains("Magic Bytes mismatch: el archivo no es un image válido"));

        let audio_src = r#"
RIMA: AudioWasm
MANIFIESTO: Tipo["audio"] | Descripcion["Solfeggio WAV"] | Icono["audio"] | Formato["wav"];
RESIDUO: Tipo["audio"] | Audio["data:audio/wav;base64,UklGRgAAAABXQVZF"];
"#;
        let audio_json = evaluate_koko_json(audio_src);
        assert!(audio_json.contains("\"ok\":true"));
        assert!(audio_json.contains("\"residuo_audio\":\"data:audio/wav;base64,UklGRgAAAABXQVZF\""));

        let model_src = r#"
RIMA: Model3dWasm
MANIFIESTO: Tipo["3d"] | Descripcion["Cubo GLB"] | Icono["3d"] | Formato["glb"];
RESIDUO: Tipo["3d"] | Modelo["Z2xURgIAAAA="];
"#;
        let model_json = evaluate_koko_json(model_src);
        assert!(model_json.contains("\"ok\":true"));
        assert!(
            model_json.contains("\"residuo_3d\":\"data:model/gltf-binary;base64,Z2xURgIAAAA=\"")
        );
    }

    #[test]
    fn test_wasm_eval_firma_ml_dsa_44_and_tamper() {
        use fips204::ml_dsa_44;
        use fips204::traits::{KeyGen, SerDes, Signer};

        let body = "RIMA: WasmSigned\nAUTOR: \"Mariano\"\nRESONANCIA: Vector[0.4, 0.15, 0.5, 0.2, 0.95, 0.1, 0.528, 0.08]";
        let (pk, sk) = ml_dsa_44::KG::keygen_from_seed(&[3u8; 32]);
        let hash_hex = blake3::hash(body.as_bytes()).to_hex().to_string();
        let sig = sk
            .try_sign_with_seed(&[5u8; 32], body.as_bytes(), b"")
            .unwrap();
        let pk_bytes = pk.into_bytes();

        let signed = format!(
            "{}\nFIRMA: Algoritmo[\"ML-DSA-44\"] | Hash[\"blake3:{}\"] | Sello[\"{}\"] | PublicKey[\"{}\"];\n",
            body,
            hash_hex,
            crate::kscript::ast::encode_base64(&sig),
            crate::kscript::ast::encode_base64(&pk_bytes),
        );

        let ok_json = evaluate_koko_json(&signed);
        assert!(ok_json.contains("\"ok\":true"));
        assert!(ok_json.contains("\"firmaVerificada\":true"));
        assert!(ok_json.contains("\"algoritmo\":\"ML-DSA-44\""));

        let ok_pk_json = evaluate_koko_json_with_pk(&signed, Some(&pk_bytes));
        assert!(ok_pk_json.contains("\"ok\":true"));
        assert!(ok_pk_json.contains("\"firmaVerificada\":true"));

        let tampered = signed.replace("0.528", "0.529");
        let err_json = evaluate_koko_json(&tampered);
        assert!(err_json.contains("\"ok\":false"));
        assert!(err_json.contains("\"stage\":\"eval\""));
        assert!(err_json.contains("Archivo adulterado o firma inválida"));
    }

    #[test]
    fn test_wasm_eval_composicion() {
        let src = r#"
RIMA: ComposicionWasm
COMPOSICION:
    CAPA: Nombre["Front"] | Z[10] | Modo["screen"] | Opacidad[0.8] | Recurso["ui.png"];
    CAPA: Nombre["Back"] | Z[-5] | Modo["normal"] | Opacidad[1.0] | Recurso["sky.jpg"];
"#;
        let json = evaluate_koko_json(src);
        assert!(json.contains("\"ok\":true"));
        assert!(json.contains("\"composicion\":[{\"nombre\":\"Back\",\"z\":-5,\"modo\":\"normal\",\"opacidad\":1,\"recurso\":\"sky.jpg\"},{\"nombre\":\"Front\",\"z\":10,\"modo\":\"screen\",\"opacidad\":0.8,\"recurso\":\"ui.png\"}]"));
    }

    #[test]
    fn test_wasm_eval_modulos() {
        let src = r#"
RIMA: ModulosWasm
MODULOS:
    MODULO: Nombre["HUD"] | Tipo["app"] | Lazy[false] | Sandbox[true] | Z[2] | Recurso["layout_ui"];
    MODULO: Nombre["Mapa3D"] | Tipo["3d"] | Lazy[true] | Sandbox[true] | Z[0] | Recurso["map.glb"];
"#;
        let json = evaluate_koko_json(src);
        assert!(json.contains("\"ok\":true"));
        assert!(json.contains(
            "\"nombre\":\"Mapa3D\",\"tipo\":\"3d\",\"lazy\":true,\"sandbox\":true,\"z\":0"
        ));
        assert!(json.contains("\"activo\":false,\"estado\":\"dormido_lazy\""));
        assert!(json.contains(
            "\"nombre\":\"HUD\",\"tipo\":\"app\",\"lazy\":false,\"sandbox\":true,\"z\":2"
        ));
        assert!(json.contains("\"activo\":true,\"estado\":\"activo\""));
    }

    #[test]
    fn test_wasm_eval_referencia_and_snapshot_meta() {
        let src = include_str!("../../examples/child_app.koko");
        let json = evaluate_koko_json(src);
        assert!(json.contains("\"ok\":true"));
        assert!(json.contains(
            "\"referencia\":{\"archivo\":\"master_brand.koko\",\"importar\":[\"Boton_Pastilla\"],\"importedKeys\":[\"Boton_Pastilla\"]}"
        ));
        assert!(json.contains("\"snapshotCount\":1"));
        assert!(json.contains("\"canRollback\":true"));
        assert!(json.contains("\"Boton_Pastilla\""));
    }

    #[test]
    fn test_wasm_eval_gzip_manifiesto() {
        let wav_bytes = b"RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00";
        let gz = crate::kscript::ast::compress_gzip(wav_bytes).unwrap();
        let src = format!(
            "RIMA: GzipWavWasm\nMANIFIESTO: Tipo[\"audio\"] | Formato[\"wav\"] | Codificacion[\"gzip+base64\"];\nRESIDUO: Tipo[\"audio\"] | Audio[\"data:application/gzip;base64,{}\"];\n",
            crate::kscript::ast::encode_base64(&gz)
        );
        let json = evaluate_koko_json(&src);
        assert!(json.contains("\"ok\":true"));
        assert!(json.contains("\"codificacion\":\"gzip+base64\""));
        assert!(json.contains("\"compressionStats\":{"));
        assert!(json.contains(&format!(
            "\"residuo_audio\":\"data:audio/wav;base64,{}\"",
            crate::kscript::ast::encode_base64(wav_bytes)
        )));
    }

    #[test]
    fn test_wasm_eval_ui_phase_a_tree() {
        let src = "RIMA: UiWasmPhaseA\nUi:General\n🗺️[^] [^S] [<|T] [□] [|>] [v] ~aire:12 ~curva:8\n[^]: -Back to start--Nombre de app-\n";
        let json = evaluate_koko_json(src);
        assert!(json.contains("\"ok\":true"));
        assert!(json.contains("\"uiTree\":{\"sections\":[{\"name\":\"General\""));
        assert!(json.contains("\"airScale\":{\"kind\":\"Explicit\",\"value\":12}"));
        assert!(json.contains("\"Back to start\""));
        assert!(json.contains("\"Nombre de app\""));
    }

    #[test]
    fn test_wasm_eval_ui_phase_b_vibes_and_modifiers() {
        let src = "RIMA: UiWasmPhaseB\nUi:Panel\n[^]: -Guardar-Cancelar- ~Amatista ~alinear:centro ~tipo:h1 ~grid:[3x3] ~foco:activo ~activo:true\n";
        let json = evaluate_koko_json(src);
        assert!(json.contains("\"ok\":true"));
        assert!(json.contains("\"vibe\":{\"name\":\"Amatista\",\"bg\":\"#1d1d1b\""));
        assert!(json.contains("\"align\":\"Centro\""));
        assert!(json.contains("\"typographyScale\":\"H1\""));
        assert!(json.contains("\"grid\":{\"kind\":\"Matrix\",\"columns\":3,\"rows\":3}"));
        assert!(json.contains("\"focus\":\"activo\""));
        assert!(json.contains("\"active\":true"));
    }

    #[test]
    fn test_wasm_eval_recursos_and_capabilities() {
        let src = include_str!("../../examples/recursos.koko");
        let json = evaluate_koko_json(src);
        assert!(json.contains("\"ok\":true"));
        assert!(json.contains(
            "\"recursos_declarados\":{\"memoriaMax\":\"128MB\",\"gpuMax\":\"64MB\",\"cpuMax\":\"50%\"}"
        ));

        let esp32 = RuntimeCapabilities::default().with_max_memory("512KB");
        let err_json = evaluate_koko_json_with_capabilities(src, None, esp32);
        assert!(err_json.contains("\"ok\":false"));
        assert!(err_json.contains("\"stage\":\"eval\""));
        assert!(err_json.contains(
            "Recursos insuficientes: el archivo requiere 128MB, el dispositivo tiene 512KB"
        ));
    }

    #[test]
    fn test_wasm_eval_indice_and_historial() {
        let src = include_str!("../../examples/merkle_tree.koko");
        let json = evaluate_koko_json(src);
        assert!(json.contains("\"ok\":true"));
        assert!(json.contains("\"indice\":{\"modules\":[{\"name\":\"Fondo_Base\""));
        assert!(json.contains("\"historial\":{\"seeds\":[\"seed_00_fondo_base\""));
        assert!(json.contains(
            "\"hash\":\"blake3:50e4913b226b12de1e6c4a8f7c3fea855926cf9ae0ddfc0441435da4c5a94658\""
        ));
    }

    #[test]
    fn test_wasm_eval_banking_secure_capabilities() {
        let src = include_str!("../../examples/banking_secure.koko");
        let json = evaluate_koko_json(src);
        assert!(json.contains("\"ok\":true"));
        assert!(json.contains("\"capacidades\":[\"datos_receptor:read\"]"));
        assert!(json.contains("\"puede_llamar\":[\"formulario.render\",\"validar_datos\"]"));
        assert!(
            json.contains("\"no_puede_llamar\":[\"huella_digital.scan\",\"transaccion.ejecutar\"]")
        );
        assert!(json.contains("\"restringido\":true"));
    }

    #[test]
    fn test_wasm_eval_v31_ai_friendly_fields() {
        let rep_src = include_str!("../../examples/ayni_reproductor.koko");
        let rep_json = evaluate_koko_json(rep_src);
        assert!(rep_json.contains("\"ok\":true"));
        assert!(rep_json.contains(
            "\"descripcion\":\"Reproductor de música con play/pause, carátula, barra de progreso, lista de canciones\""
        ));

        let img_src = include_str!("../../examples/hello_image.koko");
        let img_json = evaluate_koko_json(img_src);
        assert!(img_json.contains("\"ok\":true"));
        assert!(img_json.contains("\"residuo_caption\":\"Fotografía de un atardecer en la playa\""));
        assert!(img_json.contains("\"residuo_items\":[{\"tipo\":\"image\""));
        assert!(img_json.contains("\"caption\":\"Fotografía de un atardecer en la playa\""));

        let seeds_src = include_str!("../../examples/seeds_test.koko");
        let seeds_json = evaluate_koko_json(seeds_src);
        assert!(seeds_json.contains("\"ok\":true"));
        assert!(seeds_json.contains("\"resumen\":\"Corrige layout del HUD\""));
        assert!(seeds_json.contains("\"resumen\":\"Sube el cubo a LOD2\""));
    }

    #[test]
    fn test_wasm_eval_nav_tree_fractal_history() {
        let src = include_str!("../../examples/fractal_history.koko");
        let json = evaluate_koko_json(src);
        assert!(json.contains("\"ok\":true"));
        assert!(json.contains("\"nav_tree\":{\"nodes\":["));
        assert!(json.contains("\"root_node\":\"Historia_Buenos_Aires\""));
        assert!(json.contains("\"id\":\"Primera_Invasion\""));
        assert!(json.contains("\"kind\":\"Residuo\",\"id\":\"mapa_primera_invasion\""));
    }
}
