//! Bindings WebAssembly (`wasm-bindgen`) para Kori VM.
//!
//! Expone un punto de entrada mínimo (`eval_koko`) que parsea y evalúa
//! programas K-Script / `.koko` v2.0 y devuelve el resultado en JSON.

use crate::kscript::ast::{
    decode_base64, CapaItem, FileVersion, FirmaBlock, LayoutSection, Manifiesto, ModuloItem,
    Parametro, ReferenciaResult, WeightsBlock,
};
use crate::kscript::evaluator::{CompressionStats, EvaluationResult, Value};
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
    let manifiesto_json = match &res.manifiesto {
        Some(m) => manifiesto_to_json(m),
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
\"weights\":{},\"layout\":[{}],\"manifiesto\":{},\"firma\":{},\"firmaVerificada\":{},\"composicion\":[{}],\"modulos\":[{}],\"referencia\":{},\"referencias\":[{}],\"snapshotCount\":{},\"canRollback\":{},\"residuo_renderizable\":{},\"residuo_audio\":{},\"residuo_3d\":{},\"compressionStats\":{},\"lastValue\":{},\"history\":[{}]}}",
        json_string(name),
        json_string(version_str),
        state_json,
        json_number(&res.poincare_norm),
        res.invariants_preserved,
        topology_json,
        weights_json,
        layout_json,
        manifiesto_json,
        firma_json,
        res.firma_verificada,
        composicion_json,
        modulos_json,
        referencia_json,
        referencias_json,
        res.snapshot_count,
        res.can_rollback,
        residuo_json,
        residuo_audio_json,
        residuo_3d_json,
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

fn modulo_item_to_json(m: &ModuloItem) -> String {
    let estado = if m.activo { "activo" } else { "dormido_lazy" };
    format!(
        "{{\"nombre\":{},\"tipo\":{},\"lazy\":{},\"sandbox\":{},\"z\":{},\"recurso\":{},\"modo\":{},\"activo\":{},\"estado\":{}}}",
        json_string(&m.nombre),
        json_string(&m.tipo),
        m.lazy,
        m.sandbox,
        m.z,
        json_string(&m.recurso),
        opt_json_string(&m.modo),
        m.activo,
        json_string(estado),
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
}
