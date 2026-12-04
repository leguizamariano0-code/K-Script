//! Bindings WebAssembly (`wasm-bindgen`) para Kori VM.
//!
//! Expone un punto de entrada mínimo (`eval_koko`) que parsea y evalúa
//! programas K-Script / `.koko` v2.0 y devuelve el resultado en JSON.

use crate::kscript::ast::{FileVersion, LayoutSection, Parametro, WeightsBlock};
use crate::kscript::evaluator::{EvaluationResult, Value};
use crate::{Evaluator, Parser};
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

/// Evalúa código K-Script / `.koko` v2.0 y devuelve un JSON serializado.
#[wasm_bindgen]
pub fn eval_koko(source: &str) -> String {
    evaluate_koko_json(source)
}

/// Versión del runtime Kori VM compilado en WASM.
#[wasm_bindgen]
pub fn korivm_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// Función pura en Rust (testable en nativo y WASM) que ejecuta `Parser::parse`
/// + `Evaluator::evaluate` y serializa `EvaluationResult` (o error) a JSON.
pub fn evaluate_koko_json(source: &str) -> String {
    let rima = match Parser::parse(source) {
        Ok(r) => r,
        Err(e) => {
            return format!(
                "{{\"ok\":false,\"stage\":\"parse\",\"error\":{}}}",
                json_string(&e.to_string())
            );
        }
    };

    match Evaluator::evaluate(&rima) {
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
    let residuo_json = match &res.residuo_renderizable {
        Some(url) => json_string(url),
        None => "null".to_string(),
    };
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
\"weights\":{},\"layout\":[{}],\"residuo_renderizable\":{},\"lastValue\":{},\"history\":[{}]}}",
        json_string(name),
        json_string(version_str),
        state_json,
        json_number(&res.poincare_norm),
        res.invariants_preserved,
        topology_json,
        weights_json,
        layout_json,
        residuo_json,
        last_value_json,
        history_json,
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
}
