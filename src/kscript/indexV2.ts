// Módulo `indexV2`: Barrel del pipeline K-Script / .koko v2.0 & v3.0 (Ayni / E.1-E.5).
// Se expone desde `src/kscript/index.ts` bajo el namespace `kScriptV2` para no
// colisionar con los exports v1.1 (`Statement`, `KScriptProgram`, `CommandNode`, etc.).

// ---- AST v2.0 / v3.0 (contrato de datos) ----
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
  ModuleEntry,
  IndexBlock,
  SeedChange,
  Seed,
  HistorialBlock,
  TelemetriaDestino,
  DatoPermitido,
  TelemetriaWhitelistEntry,
  TelemetriaBlock,
  TelemetriaLogEntry,
  RecursosBlock,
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
  computeModuleHash,
  normalizeBlake3Hash,
  normalizeBlake3Prefixed,
  computeIndiceRoot,
  parseMemoryBudgetBytes,
  parseCpuPercent,
  canonicalSeedPayload,
  formatBytesHuman,
  buildTelemetriaWhitelist,
} from './ast';

// ---- UI AST & Tokens Ayni (v3.0) ----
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

// ---- Evaluator v2.0 / v3.0 ----
export type {
  Value,
  EvalErrorDetail,
  ExecutionContext,
  EvaluationResult,
  SnapshotRecord,
  RuntimeCapabilities,
  WorkerExecutionStats,
  EvaluateOptions,
  LayoutTree,
  CompressionStats,
  NetworkTelemetryRequest,
  TelemetryEnforcementOptions,
  SeedErrorCode,
  Koko,
  CreateSeedOptions,
} from './evaluatorV2';

export {
  Evaluator,
  EvalError,
  evaluate,
  evaluate as evaluateV2,
  evaluateAsync,
  rollback,
  registerDesignSystem,
  getBuiltinDesignSystems,
  createContext,
  normalizeSolfeggio,
  valueKindName,
  authorizeModuleAction,
  normalizeTelemetryUrlBase,
  telemetryDestinationMatches,
  telemetryProtocolMatches,
  telemetryValueInRange,
  authorizeNetworkRequest,
  SeedError,
  createKokoFromSource,
  createKokoFromRima,
  verifySeedSignature,
  aplicarSeed,
  createSeed,
} from './evaluatorV2';

// ---- Telemetría / Interceptor de Red (E.5) ----
export type {
  NetworkApiKind,
  TelemetryGuardOptions,
  TelemetryGuardController,
  StudioTelemetrySessionSnapshot,
  ExtractedPayloadInfo,
} from './networkInterceptor';

export {
  extractTelemetryPayloadInfo,
  installTelemetryNetworkGuard,
  withTelemetryNetworkGuard,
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

// ---- Web Workers Reales (E.3) ----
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
  runHeavyCpuWorkload,
  compileWasmModule,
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
