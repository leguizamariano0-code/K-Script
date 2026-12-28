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
  ResiduoItem,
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
  ModuleEntry,
  IndexBlock,
  SeedChange,
  Seed,
  HistorialBlock,
  RecursosBlock,
  CapaItem,
  ModuloItem,
  ModuleCallExpr,
  TopologyItem,
  ReferenciaBlock,
  ReferenciaResult,
  SnapshotBlock,
  CausalNode,
  TrajectoryPoint,
  HarmonicEntry,
  WeightsBlock,
  Vector8,
  TelemetriaDestino,
  DatoPermitido,
  TelemetriaWhitelistEntry,
  TelemetriaBlock,
  TelemetriaLogEntry,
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
  parseMemoryBudgetBytes,
  parseCpuPercent,
  formatBytesHuman,
  computeModuleHash,
  normalizeBlake3Hash,
  normalizeBlake3Prefixed,
  computeIndiceRoot,
  canonicalSeedPayload,
  buildTelemetriaWhitelist,
} from './ast';

// ---- UI AST v2.0 (Fase A: Rosa de los Vientos + Aire + Ui:) ----
export type {
  WindRoseSlot,
  AirScale,
  UiModifier,
  UiContentItem,
  UiContent,
  WindRoseLayout,
  UiGlyphOrientation,
  UiGlyphLayout,
  KokoTheme,
  ResponsiveMutation,
  UiReference,
  KokoUiSection,
  KokoUiTree,
} from './uiAst';

export {
  windRoseSlotSymbol,
  airScaleFromDashes,
  airScaleUnits,
  createEmptyUiContent,
  extractUiContentLabels,
  extractUiContentAirDashes,
  createEmptyWindRoseLayout,
  getWindRoseSlot,
  setWindRoseSlot,
  ensureWindRoseSlotDeclared,
  createEmptyUiSection,
  buildUiTreeFromSections,
} from './uiAst';

// ---- Navigation AST v3.2.a (Fractal Navigation: NODO:) ----
export type {
  NavPosition,
  NavContent,
  NavNode,
  KokoNavTree,
} from './navAst';

export {
  createDefaultNavPosition,
  createEmptyNavNode,
  cloneNavNode,
} from './navAst';

// ---- UI Tokens v2.0 (Fase B: Vibes + Modificadores críticos Ayni) ----
export type {
  VibeName,
  VibeTokens,
  UiAlign,
  UiTypographyScale,
  UiGridSpec,
} from './uiTokens';

export {
  presetVibeTokens,
  resolveVibeTokens,
  parseUiAlign,
  parseUiTypographyScale,
  parseUiGridSpec,
  parseUiBool,
} from './uiTokens';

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
  RuntimeCapabilities,
  LayoutTree,
  CompressionStats,
  WorkerExecutionStats,
  SeedErrorCode,
  Koko,
  CreateSeedOptions,
  NetworkTelemetryRequest,
  TelemetryEnforcementOptions,
} from './evaluatorV2';

export {
  Evaluator,
  EvalError,
  SeedError,
  evaluate,
  evaluate as evaluateV2,
  evaluateAsync,
  evaluateAsync as evaluateV2Async,
  rollback,
  authorizeModuleAction,
  authorizeNetworkRequest,
  normalizeTelemetryUrlBase,
  telemetryDestinationMatches,
  telemetryProtocolMatches,
  telemetryValueInRange,
  registerDesignSystem,
  getBuiltinDesignSystems,
  createContext,
  normalizeSolfeggio,
  valueKindName,
  createKokoFromSource,
  createKokoFromRima,
  verifySeedSignature,
  aplicarSeed,
  createSeed,
} from './evaluatorV2';

// ---- Runtime de Web Workers Reales (Fase E.3) ----
export type {
  WorkerStatus,
  WorkerInitialState,
  WorkerPartialEvaluation,
  WorkerMessagePayload,
  WorkerMessageResponse,
  WorkerErrorReport,
  SpawnWorkerOptions,
  WorkerMetrics,
} from './workerRuntime';

export {
  IsolatedWorkerCrashError,
  compileWasmModule,
  runHeavyCpuWorkload,
  spawnModuleWorker,
  sendToWorker,
  killWorker,
  killAllWorkers,
  getWorkerMetrics,
  getActiveWorkerIds,
} from './workerRuntime';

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
  getCompiledWasmModule,
  hasV3WasmSupport,
} from './wasmBridge';

// ---- Interceptor de Red Declarativo (Fase E.5.b) ----
export type {
  NetworkApiKind,
  TelemetryGuardOptions,
  TelemetryGuardController,
  StudioTelemetrySessionSnapshot,
  ExtractedPayloadInfo,
} from './networkInterceptor';

export {
  installTelemetryNetworkGuard,
  withTelemetryNetworkGuard,
  extractTelemetryPayloadInfo,
  getStudioTelemetrySnapshot,
  subscribeTelemetrySession,
  recordStudioTelemetryEntry,
  activateStudioTelemetrySession,
  applyStudioTelemetryConsent,
  revokeAllStudioTelemetryPermissions,
  deactivateStudioTelemetryGuard,
  getRecentTelemetryTraffic,
  probeTelemetryRequestThroughGuard,
} from './networkInterceptor';
