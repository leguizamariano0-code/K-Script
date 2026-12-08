// Módulo `indexV2`: Barrel del pipeline K-Script / .koko v2.0.
// Se expone desde `src/kscript/index.ts` bajo el namespace `kScriptV2` para no
// colisionar con los exports v1.1 (`Statement`, `KScriptProgram`, `CommandNode`, etc.).
//
// Uso:
//   import { kScriptV2 } from './kscript';
//   const rima = kScriptV2.parse(src);
//   const result = kScriptV2.evaluate(rima);

// ---- AST v2.0 (contrato de datos) ----
export type {
  Span,
  Spanned,
  VerbRef,
  SubjectRef,
  NamedParam,
  Parametro,
  ResiduoData,
  BinaryOperator,
  Modificador,
  Tiempo,
  Condicion,
  Command,
  LayoutCell,
  LayoutExpr,
  LayoutSection,
  LayoutMap,
  RelationalOp,
  InvariantExpr,
  FirmaBlock,
  Manifiesto,
  CapaItem,
  ModuloItem,
  TopologyItem,
  ReferenciaBlock,
  ReferenciaResult,
  SnapshotBlock,
  CausalNode,
  TrajectoryPoint,
  HarmonicEntry,
  WeightsBlock,
  Vector8,
  StatementKind,
  Statement,
  FileVersion,
  Rima,
  RimaStats,
} from './ast';

export {
  createSpan,
  spanZero,
  spanned,
  synthetic,
  createVerbRef,
  createSubjectRef,
  isVerbKnown,
  isSubjectKnown,
  formatRelationalOp,
  validateWeightsSum,
  createRima,
  iterCommands,
  rimaStats,
  decodeBase64,
  encodeBase64,
  stripFirmaFromKokoSource,
  sniffImageMime,
  sniffAudioMime,
  sniff3dMime,
  matchesMagicBytes,
  parseResiduoData,
} from './ast';

// ---- Diccionario v2.0 ----
export {
  DOMAIN_BASE_VECTORS_V2,
  KSCRIPT_VERBS,
  KSCRIPT_VERB_ALIASES,
  KSCRIPT_SUBJECTS,
  domainBaseVector,
  findVerb,
  resolveCanonicalId,
  findSubject,
  resolveSubjectId,
  getCoreVerbs,
  suggestVerb,
  suggestSubject,
} from './dictionary';

// ---- Lexer v2.0 ----
export type {
  Token,
  Token as TokenV2,
  SpannedToken,
  SpannedToken as SpannedTokenV2,
} from './lexerV2';
export {
  Lexer,
  Lexer as LexerV2,
  LexError,
  tokenize,
  tokenize as tokenizeV2,
  tokenKindName,
} from './lexerV2';

// ---- Parser v2.0 ----
export { ParserV2, ParseError, parse, parse as parseV2 } from './parserV2';

// ---- Evaluator v2.0 ----
export type {
  Value,
  EvalErrorDetail,
  ExecutionContext,
  EvaluationResult,
  SnapshotRecord,
  EvaluateOptions,
  LayoutTree,
  CompressionStats,
} from './evaluatorV2';

export {
  Evaluator,
  EvalError,
  evaluate,
  evaluate as evaluateV2,
  rollback,
  registerDesignSystem,
  getBuiltinDesignSystems,
  createContext,
  normalizeSolfeggio,
  valueKindName,
} from './evaluatorV2';

// ---- Bridge WASM (Rust korivm + fallback TS) ----
export type {
  KoriEngineKind,
  WasmEngineStats,
  WasmEvaluationMeta,
} from './wasmBridge';

export {
  initWasmEngine,
  evaluateKokoWasm,
  evaluateKokoWasmWithMeta,
  getWasmEngineStats,
} from './wasmBridge';
