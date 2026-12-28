// Módulo `parserV2`: convierte tokens de K-Script / .koko v2.0 en un AST `Rima`.
// Port directo de `korivm/src/kscript/parser.rs` a TypeScript estricto.
//
// Recursión descendente, sin llaves, alineado con `src/kscript/ast.ts` y `lexerV2.ts`.
// Rellena `VerbRef.canonicalId` y `SubjectRef.canonicalId` consultando `dictionary.ts`.

import { Lexer, LexError, SpannedToken, Token, tokenKindName } from './lexerV2';
import {
  spanned,
  createVerbRef,
  createSubjectRef,
  parseResiduoData,
  parseMemoryBudgetBytes,
  parseCpuPercent,
  computeModuleHash,
  stripFirmaFromKokoSource,
  type Span,
  type Statement,
  type StatementKind,
  type Command,
  type Parametro,
  type Modificador,
  type Tiempo,
  type Condicion,
  type LayoutExpr,
  type LayoutCell,
  type LayoutMap,
  type LayoutSection,
  type InvariantExpr,
  type FirmaBlock,
  type CapaItem,
  type ModuloItem,
  type ModuleCallExpr,
  type Manifiesto,
  type ModuleEntry,
  type IndexBlock,
  type HistorialBlock,
  type Seed,
  type SeedChange,
  type TelemetriaBlock,
  type TelemetriaDestino,
  type DatoPermitido,
  buildTelemetriaWhitelist,
  type RecursosBlock,
  type RelationalOp,
  type TopologyItem,
  type ReferenciaBlock,
  type SnapshotBlock,
  type CausalNode,
  type TrajectoryPoint,
  type HarmonicEntry,
  type WeightsBlock,
  type Vector8,
  type Rima,
  type FileVersion,
  type NamedParam,
} from './ast';
import {
  createEmptyNavNode,
  type NavContent,
  type NavPosition,
} from './navAst';
import {
  airScaleFromDashes,
  createEmptyUiSection,
  ensureWindRoseSlotDeclared,
  setWindRoseSlot,
  windRoseSlotSymbol,
  type AirScale,
  type KokoUiSection,
  type UiContent,
  type UiContentItem,
  type UiGlyphLayout,
  type UiGlyphOrientation,
  type UiModifier,
  type WindRoseSlot,
} from './uiAst';
import {
  parseUiAlign,
  parseUiBool,
  parseUiGridSpec,
  parseUiTypographyScale,
  resolveVibeTokens,
} from './uiTokens';
import { resolveCanonicalId, resolveSubjectId } from './dictionary';

// ============================================================================
// ERRORES
// ============================================================================

export class ParseError extends Error {
  public readonly rawMessage: string;
  public readonly span: Span;

  constructor(message: string, span: Span) {
    super(`Error de parseo en línea ${span.line}, col ${span.col}: ${message}`);
    this.name = 'ParseError';
    this.rawMessage = message;
    this.span = span;
  }
}

// ============================================================================
// PARSER
// ============================================================================

export class ParserV2 {
  private tokens: SpannedToken[];
  private pos: number = 0;

  constructor(tokens: SpannedToken[]) {
    this.tokens = tokens;
  }

  /// Punto de entrada: string -> Rima.
  public static parse(input: string): Rima {
    let tokens: SpannedToken[];
    try {
      tokens = new Lexer(input).tokenize();
    } catch (e) {
      if (e instanceof LexError) {
        throw new ParseError(e.rawMessage, e.span);
      }
      throw e;
    }
    const rima = new ParserV2(tokens).parseProgram();
    rima.signedPayload = stripFirmaFromKokoSource(input);
    return rima;
  }

  // ---- Programa completo ----

  private parseProgram(): Rima {
    this.skipNewlines();

    let name = 'unnamed';
    let version: FileVersion = 'Unknown';

    if (this.checkKeyword('RIMA')) {
      this.advance();
      this.expect('colon');
      name = this.expectIdentifier();
      version = 'KokoV20';
      this.skipNewlines();
    }

    const statements: Statement[] = [];
    while (true) {
      this.skipNewlines();
      if (this.checkEof()) break;
      statements.push(this.parseStatement());
    }

    if (version === 'Unknown') {
      const hasV2 = statements.some((s) => isV2Kind(s.node));
      version = hasV2 ? 'KokoV20' : 'KScriptV11';
    }

    return { name, statements, version };
  }

  // ---- Dispatcher ----

  private parseStatement(): Statement {
    const start = this.currentSpan();
    const ident = this.peekIdentifier();
    if (ident !== null) {
      switch (ident.toUpperCase()) {
        case 'VERSION':
        case 'AUTOR':
        case 'HASH':
          return this.parseHeaderField(start);
        case 'FIRMA':
          return this.parseFirma(start);
        case 'MANIFIESTO':
          return this.parseManifiesto(start);
        case 'INDICE':
          return this.parseIndice(start);
        case 'HISTORIAL':
          return this.parseHistorial(start);
        case 'SEED':
          return this.parseStandaloneSeed(start);
        case 'TELEMETRIA':
        case 'TELEMETRÍA':
          return this.parseTelemetria(start);
        case 'RECURSOS':
          return this.parseRecursos(start);
        case 'COMPOSICION':
          return this.parseComposicion(start);
        case 'MODULOS':
          return this.parseModulos(start);
        case 'MODULO':
          return this.parseStandaloneModulo(start);
        case 'LLAMAR':
          return this.parseModuleCall(start);
        case 'CAPA':
          return this.parseStandaloneCapa(start);
        case 'INVARIANT':
          return this.parseInvariant(start);
        case 'FRECUENCIAS':
          return this.parseFrequencies(start);
        case 'TOPOLOGICOS':
          return this.parseTopology(start);
        case 'REFERENCIA':
          return this.parseReferencia(start);
        case 'SNAPSHOT':
          return this.parseSnapshot(start);
        case 'CAUSAL':
          return this.parseCausalNode(start);
        case 'ORDEN':
          return this.parseCausalOrder(start);
        case 'RESONANCIA':
          return this.parseResonance(start);
        case 'TRAYECTORIA':
          return this.parseTrajectory(start);
        case 'ARMONICOS':
          return this.parseHarmonics(start);
        case 'RESIDUO':
          return this.parseResidue(start);
        case 'NODO':
          return this.parseNodo(start);
        case 'PESOS':
          return this.parseWeights(start);
        case 'UI':
          if (this.tokens[this.pos + 1]?.token.type === 'colon') {
            return this.parseUiSection(start);
          }
          break;
        default:
          break;
      }
    }
    if (
      this.peekWindRoseSlot() !== null ||
      (this.check('glyphMap') && this.peekWindRoseSlotAt(1) !== null)
    ) {
      return this.parseStandaloneWindRoseSection(start);
    }
    return this.parseKScript(start);
  }

  // ---- Capa 0 ----

  private parseHeaderField(start: Span): Statement {
    const key = this.expectIdentifier();
    this.expect('colon');
    const value = this.parseParam();
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'HeaderField', key, value }, start);
  }

  private parseFirma(start: Span): Statement {
    const key = this.expectIdentifier();
    this.expect('colon');

    // Soportar FIRMA estructurada v2 (`Algoritmo["ML-DSA-44"] | Hash["..."] | Sello["..."]`)
    // y mantener compatibilidad legacy (`FIRMA: ML-DSA-65-TEST`).
    const isStructured =
      this.peekToken().type === 'identifier' &&
      this.tokens[this.pos + 1]?.token.type === 'openBracket';

    if (!isStructured) {
      const value = this.parseParam();
      this.consumeOptional('semicolon');
      return spanned<StatementKind>({ kind: 'HeaderField', key, value }, start);
    }

    const firma: FirmaBlock = { algoritmo: '' };
    while (true) {
      const fieldKey = this.expectIdentifier();
      this.expect('openBracket');
      const param = this.parseParam();
      this.expect('closeBracket');

      let valStr: string;
      if (param.kind === 'String' || param.kind === 'Identifier') {
        valStr = param.value;
      } else if (param.kind === 'Integer' || param.kind === 'Number') {
        valStr = String(param.value);
      } else {
        throw this.errAtCurrent(`valor inválido para campo '${fieldKey}' en FIRMA`);
      }

      switch (fieldKey.toLowerCase()) {
        case 'algoritmo':
        case 'algorithm':
        case 'alg':
          firma.algoritmo = valStr;
          break;
        case 'hash':
        case 'digest':
        case 'blake3':
          firma.hash = valStr;
          break;
        case 'sello':
        case 'firma':
        case 'signature':
        case 'sig':
          firma.sello = valStr;
          break;
        case 'publickey':
        case 'public_key':
        case 'clavepublica':
        case 'clave_publica':
        case 'pk':
          firma.publicKey = valStr;
          break;
        default:
          break;
      }

      if (!this.consumeOptional('bar')) break;
    }
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'Firma', firma }, start);
  }

  private parseManifiesto(start: Span): Statement {
    this.expectKeyword('MANIFIESTO');
    this.expect('colon');

    const manifiesto: Manifiesto = {};
    while (true) {
      const key = this.expectIdentifier();
      this.expect('openBracket');
      const param = this.parseParam();
      this.expect('closeBracket');

      let valStr: string;
      if (param.kind === 'String' || param.kind === 'Identifier') {
        valStr = param.value;
      } else if (param.kind === 'Integer' || param.kind === 'Number') {
        valStr = String(param.value);
      } else {
        throw this.errAtCurrent(`valor inválido para campo '${key}' en MANIFIESTO`);
      }

      switch (key.toLowerCase()) {
        case 'tipo':
        case 'type':
          manifiesto.tipo = valStr;
          break;
        case 'descripcion':
        case 'descripción':
        case 'description':
          manifiesto.descripcion = valStr;
          break;
        case 'icono':
        case 'icon':
          manifiesto.icono = valStr;
          break;
        case 'formato':
        case 'format':
        case 'mime':
          manifiesto.formato = valStr;
          break;
        case 'codificacion':
        case 'codificación':
        case 'encoding':
          manifiesto.codificacion = valStr;
          break;
        default:
          break;
      }

      if (!this.consumeOptional('bar')) break;
    }
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'Manifiesto', manifiesto }, start);
  }

  private parseIndice(start: Span): Statement {
    this.expectKeyword('INDICE');
    this.expect('colon');
    this.skipNewlines();

    const modules: ModuleEntry[] = [];
    while (true) {
      this.skipNewlines();
      const isEntry =
        this.peekIdentifier()?.toLowerCase() === 'modulo' &&
        this.tokens[this.pos + 1]?.token.type === 'openBracket';
      if (!isEntry) break;

      this.expectKeyword('modulo');
      this.expect('openBracket');
      const nameTok = this.peekToken();
      let name: string;
      if (nameTok.type === 'string' || nameTok.type === 'identifier') {
        this.advance();
        name = nameTok.value.trim();
      } else {
        throw this.errAtCurrent(
          `se esperaba nombre de módulo en INDICE, se encontró ${tokenKindName(nameTok)}`
        );
      }
      this.expect('closeBracket');
      this.expect('equals');

      const hash = this.parseIndiceHash();
      let sizeBytes = 0;
      const deps: string[] = [];
      let capacidades: string[] = [];
      let puedeLlamar: string[] = [];
      let noPuedeLlamar: string[] = [];
      let descripcion: string | undefined;

      while (this.consumeOptional('bar')) {
        const metaKey = this.expectIdentifier().toLowerCase();
        switch (metaKey) {
          case 'size':
          case 'tamano':
          case 'tamaño':
          case 'bytes':
            sizeBytes = this.parseIndiceSize();
            break;
          case 'deps':
          case 'dependencias':
          case 'dependencies': {
            this.consumeOptional('colon');
            this.expect('openBracket');
            while (!this.check('closeBracket')) {
              const depTok = this.peekToken();
              if (depTok.type === 'string' || depTok.type === 'identifier') {
                this.advance();
                const dep = depTok.value.trim();
                if (dep) deps.push(dep);
              } else {
                throw this.errAtCurrent(
                  `se esperaba dependencia en INDICE, se encontró ${tokenKindName(depTok)}`
                );
              }
              if (!this.consumeOptional('comma')) break;
            }
            this.expect('closeBracket');
            break;
          }
          case 'capacidades':
          case 'capabilities':
            this.consumeOptional('colon');
            capacidades = this.parseCapabilityList();
            break;
          case 'puede_llamar':
          case 'puedellamar':
          case 'can_call':
            this.consumeOptional('colon');
            puedeLlamar = this.parseCapabilityList();
            break;
          case 'no_puede_llamar':
          case 'nopuedellamar':
          case 'cannot_call':
            this.consumeOptional('colon');
            noPuedeLlamar = this.parseCapabilityList();
            break;
          case 'descripcion':
          case 'descripción':
          case 'description': {
            this.consumeOptional('colon');
            if (this.check('openBracket')) {
              const val = this.parseSeedBracketValue().trim();
              if (val) descripcion = val;
            } else {
              const tok = this.peekToken();
              if (tok.type === 'string') {
                this.advance();
                const val = tok.value.trim();
                if (val) descripcion = val;
              }
            }
            break;
          }
          default:
            this.consumeOptional('colon');
            if (this.consumeOptional('openBracket')) {
              while (!this.check('closeBracket') && !this.checkEof()) {
                this.advance();
              }
              this.expect('closeBracket');
            } else if (
              !this.check('bar') &&
              !this.check('semicolon') &&
              !this.check('newline') &&
              !this.checkEof()
            ) {
              this.advance();
            }
            break;
        }
      }

      this.consumeOptional('semicolon');
      modules.push({
        name,
        hash,
        size_bytes: sizeBytes,
        deps,
        capacidades,
        puede_llamar: puedeLlamar,
        no_puede_llamar: noPuedeLlamar,
        ...(descripcion !== undefined ? { descripcion } : {}),
      });
    }

    this.consumeOptional('semicolon');
    const index: IndexBlock = { modules };
    return spanned<StatementKind>({ kind: 'Index', index }, start);
  }

  private parseIndiceHash(): string {
    const tok = this.peekToken();
    if (tok.type === 'string') {
      this.advance();
      const trimmed = tok.value.trim();
      if (!trimmed) throw this.errAtCurrent('hash vacío en INDICE');
      return trimmed;
    }

    let parts = '';
    while (
      !this.check('bar') &&
      !this.check('semicolon') &&
      !this.check('newline') &&
      !this.checkEof()
    ) {
      const cur = this.peekToken();
      if (cur.type === 'identifier') {
        parts += cur.value;
        this.advance();
      } else if (cur.type === 'integer') {
        const spanLen = this.currentSpan().len;
        const s =
          cur.value >= 0 && spanLen > 0
            ? String(cur.value).padStart(spanLen, '0')
            : String(cur.value);
        parts += s;
        this.advance();
      } else if (cur.type === 'colon') {
        parts += ':';
        this.advance();
      } else {
        throw this.errAtCurrent(`token inválido '${tokenKindName(cur)}' en hash de INDICE`);
      }
    }
    const trimmed = parts.trim();
    if (!trimmed) throw this.errAtCurrent('se esperaba hash en INDICE');
    return trimmed;
  }

  private parseIndiceSize(): number {
    const hasColon = this.consumeOptional('colon');
    const hasBracket = !hasColon && this.consumeOptional('openBracket');
    if (!hasColon && !hasBracket) {
      throw this.errAtCurrent("se esperaba ':' o '[' después de size en INDICE");
    }

    let raw: string;
    const cur = this.peekToken();
    if (cur.type === 'string' || cur.type === 'identifier') {
      this.advance();
      raw = cur.value;
    } else if (cur.type === 'integer') {
      this.advance();
      const unit = this.peekIdentifier();
      if (unit !== null) {
        this.advance();
        raw = `${cur.value}${unit}`;
      } else {
        raw = `${cur.value}B`;
      }
    } else if (cur.type === 'number') {
      this.advance();
      const unit = this.peekIdentifier();
      if (unit !== null) {
        this.advance();
        raw = `${cur.value}${unit}`;
      } else {
        throw this.errAtCurrent('size numérico requiere unidad en INDICE');
      }
    } else {
      throw this.errAtCurrent(`se esperaba tamaño en INDICE, se encontró ${tokenKindName(cur)}`);
    }

    if (hasBracket) {
      this.expect('closeBracket');
    }

    const parsed = parseMemoryBudgetBytes(raw);
    if (parsed !== null) return parsed;
    if (/^\d+$/.test(raw.trim())) return Number(raw.trim());
    throw this.errAtCurrent(`tamaño inválido en INDICE: '${raw}'`);
  }

  private parseHistorial(start: Span): Statement {
    this.expectKeyword('HISTORIAL');
    this.expect('colon');

    const seeds: string[] = [];
    const seedEntries: Seed[] = [];
    const nextIdent = this.peekIdentifier()?.toLowerCase();
    const isLabeledBracket =
      (nextIdent === 'seeds' || nextIdent === 'seed') &&
      this.tokens[this.pos + 1]?.token.type === 'openBracket';
    const isInlineSeed =
      nextIdent === 'seed' && this.tokens[this.pos + 1]?.token.type === 'colon';

    if (this.consumeOptional('openBracket')) {
      while (!this.check('closeBracket')) {
        seeds.push(this.expectSeedLabel());
        if (!this.consumeOptional('comma')) break;
      }
      this.expect('closeBracket');
    } else if (isLabeledBracket) {
      while (true) {
        this.expectIdentifier();
        this.expect('openBracket');
        while (!this.check('closeBracket')) {
          seeds.push(this.expectSeedLabel());
          if (!this.consumeOptional('comma')) break;
        }
        this.expect('closeBracket');
        if (!this.consumeOptional('bar')) break;
      }
    } else if (
      !isInlineSeed &&
      !this.check('semicolon') &&
      !this.check('newline') &&
      !this.checkEof()
    ) {
      while (true) {
        seeds.push(this.expectSeedLabel());
        if (!this.consumeOptional('bar') && !this.consumeOptional('comma')) break;
      }
    }

    this.consumeOptional('semicolon');

    while (this.hasSeedBlockAhead()) {
      this.skipNewlines();
      this.expectKeyword('SEED');
      this.expect('colon');
      const seed = this.parseSeedFields();
      this.consumeOptional('semicolon');
      const label =
        seed.id && seed.id.length > 0
          ? seed.id
          : seed.changelog.length > 0
            ? seed.changelog
            : seed.after_root;
      if (label.length > 0) {
        seeds.push(label);
      }
      seedEntries.push(seed);
    }

    const historial: HistorialBlock =
      seedEntries.length > 0 ? { seeds, seedEntries } : { seeds };
    return spanned<StatementKind>({ kind: 'Historial', historial }, start);
  }

  private parseStandaloneSeed(start: Span): Statement {
    this.expectKeyword('SEED');
    this.expect('colon');
    const seed = this.parseSeedFields();
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'Seed', seed }, start);
  }

  private hasSeedBlockAhead(): boolean {
    let idx = this.pos;
    while (idx < this.tokens.length) {
      const tok = this.tokens[idx].token;
      if (tok.type === 'newline' || tok.type === 'comment') {
        idx += 1;
        continue;
      }
      if (tok.type === 'identifier' && tok.value.toUpperCase() === 'SEED') {
        return this.tokens[idx + 1]?.token.type === 'colon';
      }
      return false;
    }
    return false;
  }

  private isSeedFieldKeyword(ident: string, allowFirma: boolean): boolean {
    switch (ident.toLowerCase()) {
      case 'id':
      case 'nombre':
      case 'name':
      case 'target':
      case 'before_root':
      case 'beforeroot':
      case 'before':
      case 'after_root':
      case 'afterroot':
      case 'after':
      case 'changelog':
      case 'descripcion':
      case 'descripción':
      case 'description':
      case 'mensaje':
      case 'resumen':
      case 'summary':
      case 'cambio':
      case 'change':
        return true;
      case 'firma':
        return allowFirma;
      default:
        return false;
    }
  }

  private hasSeedFieldAhead(allowFirma: boolean): boolean {
    let idx = this.pos;
    while (idx < this.tokens.length) {
      const tok = this.tokens[idx].token;
      if (tok.type === 'newline' || tok.type === 'comment') {
        idx += 1;
        continue;
      }
      if (tok.type === 'identifier' && this.isSeedFieldKeyword(tok.value, allowFirma)) {
        const next = this.tokens[idx + 1]?.token.type;
        return next === 'openBracket' || next === 'colon';
      }
      return false;
    }
    return false;
  }

  private isSeedChangeFieldKeyword(ident: string): boolean {
    switch (ident.toLowerCase()) {
      case 'modulo':
      case 'module':
      case 'nombre':
      case 'name':
      case 'hash_old':
      case 'hashold':
      case 'old':
      case 'anterior':
      case 'hash_new':
      case 'hashnew':
      case 'new':
      case 'nuevo':
      case 'patch':
      case 'recurso':
      case 'resource':
      case 'src':
        return true;
      default:
        return false;
    }
  }

  private hasSeedChangeFieldAhead(offset: number): boolean {
    let idx = offset;
    while (idx < this.tokens.length) {
      const tok = this.tokens[idx].token;
      if (tok.type === 'newline' || tok.type === 'comment') {
        idx += 1;
        continue;
      }
      if (tok.type === 'identifier' && this.isSeedChangeFieldKeyword(tok.value)) {
        return this.tokens[idx + 1]?.token.type === 'openBracket';
      }
      return false;
    }
    return false;
  }

  private isSeedFirmaFieldKeyword(ident: string): boolean {
    switch (ident.toLowerCase()) {
      case 'algoritmo':
      case 'algorithm':
      case 'alg':
      case 'hash':
      case 'digest':
      case 'blake3':
      case 'sello':
      case 'firma':
      case 'signature':
      case 'sig':
      case 'publickey':
      case 'public_key':
      case 'clavepublica':
      case 'clave_publica':
      case 'pk':
        return true;
      default:
        return false;
    }
  }

  private hasSeedFirmaFieldAhead(offset: number): boolean {
    let idx = offset;
    while (idx < this.tokens.length) {
      const tok = this.tokens[idx].token;
      if (tok.type === 'newline' || tok.type === 'comment') {
        idx += 1;
        continue;
      }
      if (tok.type === 'identifier' && this.isSeedFirmaFieldKeyword(tok.value)) {
        return this.tokens[idx + 1]?.token.type === 'openBracket';
      }
      return false;
    }
    return false;
  }

  private parseSeedBracketValue(): string {
    this.expect('openBracket');
    const first = this.peekToken();
    if (first.type === 'string') {
      this.advance();
      this.expect('closeBracket');
      return first.value;
    }

    let parts = '';
    while (!this.check('closeBracket') && !this.checkEof()) {
      const cur = this.peekToken();
      if (cur.type === 'identifier' || cur.type === 'string') {
        parts += cur.value;
        this.advance();
      } else if (cur.type === 'integer') {
        const spanLen = this.currentSpan().len;
        const raw =
          cur.value >= 0 && spanLen > 0
            ? String(cur.value).padStart(spanLen, '0')
            : String(cur.value);
        parts += raw;
        this.advance();
      } else if (cur.type === 'number') {
        parts += String(cur.value);
        this.advance();
      } else if (cur.type === 'colon') {
        parts += ':';
        this.advance();
      } else if (cur.type === 'minus') {
        parts += '-';
        this.advance();
      } else if (cur.type === 'dot') {
        parts += '.';
        this.advance();
      } else if (cur.type === 'slash') {
        parts += '/';
        this.advance();
      } else {
        throw this.errAtCurrent(`token inválido '${tokenKindName(cur)}' en campo de SEED`);
      }
    }
    this.expect('closeBracket');
    return parts.trim();
  }

  private parseSeedChange(): SeedChange {
    const hasColon = this.consumeOptional('colon');
    const hasOuterBracket = !hasColon && this.consumeOptional('openBracket');
    this.skipNewlines();

    const change: SeedChange = {
      module: '',
      hash_old: '',
      hash_new: '',
      patch: '',
    };

    while (true) {
      const key = this.expectIdentifier().toLowerCase();
      const val = this.parseSeedBracketValue();
      switch (key) {
        case 'modulo':
        case 'module':
        case 'nombre':
        case 'name':
          change.module = val;
          break;
        case 'hash_old':
        case 'hashold':
        case 'old':
        case 'anterior':
          change.hash_old = val;
          break;
        case 'hash_new':
        case 'hashnew':
        case 'new':
        case 'nuevo':
          change.hash_new = val;
          break;
        case 'patch':
        case 'recurso':
        case 'resource':
        case 'src':
          change.patch = val;
          break;
        default:
          break;
      }

      if (this.check('bar') && this.hasSeedChangeFieldAhead(this.pos + 1)) {
        this.advance();
        this.skipNewlines();
        continue;
      }
      if (this.hasSeedChangeFieldAhead(this.pos)) {
        this.skipNewlines();
        continue;
      }
      break;
    }

    if (hasOuterBracket) {
      this.expect('closeBracket');
    }
    return change;
  }

  private parseSeedFirma(): FirmaBlock {
    const hasColon = this.consumeOptional('colon');
    const hasOuterBracket = !hasColon && this.consumeOptional('openBracket');
    this.skipNewlines();

    const firma: FirmaBlock = { algoritmo: '' };
    while (true) {
      const key = this.expectIdentifier().toLowerCase();
      const val = this.parseSeedBracketValue();
      switch (key) {
        case 'algoritmo':
        case 'algorithm':
        case 'alg':
          firma.algoritmo = val;
          break;
        case 'hash':
        case 'digest':
        case 'blake3':
          firma.hash = val;
          break;
        case 'sello':
        case 'firma':
        case 'signature':
        case 'sig':
          firma.sello = val;
          break;
        case 'publickey':
        case 'public_key':
        case 'clavepublica':
        case 'clave_publica':
        case 'pk':
          firma.publicKey = val;
          break;
        default:
          break;
      }

      if (this.check('bar') && this.hasSeedFirmaFieldAhead(this.pos + 1)) {
        this.advance();
        this.skipNewlines();
        continue;
      }
      if (this.hasSeedFirmaFieldAhead(this.pos)) {
        this.skipNewlines();
        continue;
      }
      break;
    }

    if (hasOuterBracket) {
      this.expect('closeBracket');
    }
    return firma;
  }

  private parseSeedFields(): Seed {
    this.skipNewlines();
    const seed: Seed = {
      target: '',
      before_root: '',
      after_root: '',
      changes: [],
      changelog: '',
    };

    while (this.hasSeedFieldAhead(seed.firma === undefined)) {
      const key = this.expectIdentifier().toLowerCase();
      switch (key) {
        case 'id':
        case 'nombre':
        case 'name':
          seed.id = this.parseSeedBracketValue();
          break;
        case 'target':
          seed.target = this.parseSeedBracketValue();
          break;
        case 'before_root':
        case 'beforeroot':
        case 'before':
          seed.before_root = this.parseSeedBracketValue();
          break;
        case 'after_root':
        case 'afterroot':
        case 'after':
          seed.after_root = this.parseSeedBracketValue();
          break;
        case 'changelog':
        case 'descripcion':
        case 'descripción':
        case 'description':
        case 'mensaje':
          seed.changelog = this.parseSeedBracketValue();
          break;
        case 'resumen':
        case 'summary': {
          const val = this.parseSeedBracketValue().trim();
          if (val) seed.resumen = val;
          break;
        }
        case 'cambio':
        case 'change':
          seed.changes.push(this.parseSeedChange());
          break;
        case 'firma':
          seed.firma = this.parseSeedFirma();
          break;
        default:
          return seed;
      }

      if (this.check('semicolon')) {
        break;
      }
      if (this.consumeOptional('bar')) {
        this.skipNewlines();
        continue;
      }
      if (this.hasSeedFieldAhead(seed.firma === undefined)) {
        this.skipNewlines();
        continue;
      }
      break;
    }

    return seed;
  }

  private expectSeedLabel(): string {
    const cur = this.peekToken();
    if (cur.type === 'string' || cur.type === 'identifier') {
      this.advance();
      return cur.value.trim();
    }
    if (cur.type === 'integer') {
      this.advance();
      return String(cur.value);
    }
    throw this.errAtCurrent(`se esperaba seed en HISTORIAL, se encontró ${tokenKindName(cur)}`);
  }

  private isTelemetriaFieldKeyword(ident: string): boolean {
    switch (ident.toLowerCase()) {
      case 'proposito':
      case 'propósito':
      case 'purpose':
      case 'destinos':
      case 'destino':
      case 'datos_permitidos':
      case 'datospermitidos':
      case 'dato_permitido':
      case 'datopermitido':
      case 'dato':
      case 'datos_prohibidos':
      case 'datosprohibidos':
      case 'prohibidos':
      case 'frecuencia':
      case 'frequency':
      case 'retencion':
      case 'retención':
      case 'retention':
      case 'consentimiento':
      case 'consent':
        return true;
      default:
        return false;
    }
  }

  private hasTelemetriaFieldAhead(): boolean {
    let idx = this.pos;
    while (idx < this.tokens.length) {
      const tok = this.tokens[idx].token;
      if (tok.type === 'newline' || tok.type === 'comment') {
        idx += 1;
        continue;
      }
      if (tok.type === 'identifier' && this.isTelemetriaFieldKeyword(tok.value)) {
        const next = this.tokens[idx + 1]?.token.type;
        return next === 'openBracket' || next === 'colon';
      }
      return false;
    }
    return false;
  }

  private isTelemetriaDestinoField(ident: string): boolean {
    switch (ident.toLowerCase()) {
      case 'url':
      case 'endpoint':
      case 'destino':
      case 'protocolo':
      case 'protocol':
      case 'firma':
      case 'hash':
      case 'sello':
        return true;
      default:
        return false;
    }
  }

  private hasTelemetriaDestinoFieldAhead(offset: number): boolean {
    let idx = offset;
    while (idx < this.tokens.length) {
      const tok = this.tokens[idx].token;
      if (tok.type === 'newline' || tok.type === 'comment') {
        idx += 1;
        continue;
      }
      if (tok.type === 'identifier' && this.isTelemetriaDestinoField(tok.value)) {
        return this.tokens[idx + 1]?.token.type === 'openBracket';
      }
      return false;
    }
    return false;
  }

  private isTelemetriaDatoField(ident: string): boolean {
    switch (ident.toLowerCase()) {
      case 'nombre':
      case 'name':
      case 'dato':
      case 'tipo':
      case 'type':
      case 'rango':
      case 'range':
        return true;
      default:
        return false;
    }
  }

  private hasTelemetriaDatoFieldAhead(offset: number): boolean {
    let idx = offset;
    while (idx < this.tokens.length) {
      const tok = this.tokens[idx].token;
      if (tok.type === 'newline' || tok.type === 'comment') {
        idx += 1;
        continue;
      }
      if (tok.type === 'identifier' && this.isTelemetriaDatoField(tok.value)) {
        return this.tokens[idx + 1]?.token.type === 'openBracket';
      }
      return false;
    }
    return false;
  }

  private parseTelemetriaScalarValue(): string {
    if (this.check('openBracket')) {
      return this.parseSeedBracketValue();
    }
    if (this.consumeOptional('colon')) {
      this.skipNewlines();
      if (this.check('openBracket')) {
        return this.parseSeedBracketValue();
      }
      const cur = this.peekToken();
      if (cur.type === 'string' || cur.type === 'identifier') {
        this.advance();
        return cur.value.trim();
      }
      if (cur.type === 'hertz') {
        this.advance();
        return `${cur.value}Hz`;
      }
      if (cur.type === 'integer') {
        this.advance();
        const unit = this.peekIdentifier();
        if (unit !== null) {
          this.advance();
          return `${cur.value}${unit}`;
        }
        return String(cur.value);
      }
      throw this.errAtCurrent(`valor inválido '${tokenKindName(cur)}' en campo de TELEMETRIA`);
    }
    throw this.errAtCurrent("se esperaba '[' o ':' en campo de TELEMETRIA");
  }

  private parseTelemetriaStringList(): string[] {
    this.consumeOptional('colon');
    this.skipNewlines();
    const items: string[] = [];
    if (this.consumeOptional('openBracket')) {
      while (!this.check('closeBracket') && !this.checkEof()) {
        const s = this.expectSeedLabel();
        if (s.length > 0) items.push(s);
        if (!this.consumeOptional('comma')) break;
      }
      this.expect('closeBracket');
    } else {
      const s = this.expectSeedLabel();
      if (s.length > 0) items.push(s);
    }
    return items;
  }

  private parseTelemetriaSingleDestino(): TelemetriaDestino {
    const dest: TelemetriaDestino = { url: '', protocolo: '' };
    while (true) {
      const key = this.expectIdentifier().toLowerCase();
      const val = this.parseSeedBracketValue();
      switch (key) {
        case 'url':
        case 'endpoint':
        case 'destino':
          dest.url = val;
          break;
        case 'protocolo':
        case 'protocol':
          dest.protocolo = val;
          break;
        case 'firma':
        case 'hash':
        case 'sello':
          dest.firma = val;
          break;
        default:
          break;
      }

      if (this.check('bar') && this.hasTelemetriaDestinoFieldAhead(this.pos + 1)) {
        this.advance();
        this.skipNewlines();
        continue;
      }
      if (this.hasTelemetriaDestinoFieldAhead(this.pos)) {
        this.skipNewlines();
        continue;
      }
      break;
    }
    return dest;
  }

  private parseTelemetriaSingleDato(): DatoPermitido {
    const dato: DatoPermitido = { nombre: '', tipo: '' };
    while (true) {
      const key = this.expectIdentifier().toLowerCase();
      const val = this.parseSeedBracketValue();
      switch (key) {
        case 'nombre':
        case 'name':
        case 'dato':
          dato.nombre = val;
          break;
        case 'tipo':
        case 'type':
          dato.tipo = val;
          break;
        case 'rango':
        case 'range':
          dato.rango = val;
          break;
        default:
          break;
      }

      if (this.check('bar') && this.hasTelemetriaDatoFieldAhead(this.pos + 1)) {
        this.advance();
        this.skipNewlines();
        continue;
      }
      if (this.hasTelemetriaDatoFieldAhead(this.pos)) {
        this.skipNewlines();
        continue;
      }
      break;
    }
    return dato;
  }

  private hasSubblockKeyword(offset: number, keyword: string): boolean {
    let idx = offset;
    const upper = keyword.toUpperCase();
    while (idx < this.tokens.length) {
      const tok = this.tokens[idx].token;
      if (tok.type === 'newline' || tok.type === 'comment') {
        idx += 1;
        continue;
      }
      if (tok.type === 'identifier' && tok.value.toUpperCase() === upper) {
        const next = this.tokens[idx + 1]?.token.type;
        return next === 'colon' || next === 'openBracket';
      }
      return false;
    }
    return false;
  }

  private parseTelemetria(start: Span): Statement {
    this.expectIdentifier();
    this.expect('colon');
    this.skipNewlines();

    const block: TelemetriaBlock = {
      proposito: '',
      destinos: [],
      datos_permitidos: [],
      datos_prohibidos: [],
      frecuencia: '',
      retencion: '',
      consentimiento: '',
      whitelist: [],
    };

    while (this.hasTelemetriaFieldAhead()) {
      const key = this.expectIdentifier().toLowerCase();
      switch (key) {
        case 'proposito':
        case 'propósito':
        case 'purpose':
          block.proposito = this.parseTelemetriaScalarValue();
          break;
        case 'frecuencia':
        case 'frequency':
          block.frecuencia = this.parseTelemetriaScalarValue();
          break;
        case 'retencion':
        case 'retención':
        case 'retention':
          block.retencion = this.parseTelemetriaScalarValue();
          break;
        case 'consentimiento':
        case 'consent':
          block.consentimiento = this.parseTelemetriaScalarValue();
          break;
        case 'datos_prohibidos':
        case 'datosprohibidos':
        case 'prohibidos':
          block.datos_prohibidos.push(...this.parseTelemetriaStringList());
          break;
        case 'destinos':
        case 'destino': {
          const hasColon = this.consumeOptional('colon');
          const hasOuterBracket = !hasColon && this.consumeOptional('openBracket');
          this.skipNewlines();
          while (true) {
            if (this.hasSubblockKeyword(this.pos, 'destino')) {
              this.expectIdentifier();
              if (!this.consumeOptional('colon')) {
                this.consumeOptional('openBracket');
              }
              this.skipNewlines();
              block.destinos.push(this.parseTelemetriaSingleDestino());
            } else if (this.hasTelemetriaDestinoFieldAhead(this.pos)) {
              block.destinos.push(this.parseTelemetriaSingleDestino());
            } else {
              break;
            }

            if (
              this.check('bar') &&
              (this.hasSubblockKeyword(this.pos + 1, 'destino') ||
                this.hasTelemetriaDestinoFieldAhead(this.pos + 1))
            ) {
              this.advance();
              this.skipNewlines();
              continue;
            }
            if (this.check('comma')) {
              this.advance();
              this.skipNewlines();
              continue;
            }
            if (this.hasSubblockKeyword(this.pos, 'destino')) {
              this.skipNewlines();
              continue;
            }
            break;
          }
          if (hasOuterBracket) {
            this.expect('closeBracket');
          }
          break;
        }
        case 'datos_permitidos':
        case 'datospermitidos':
        case 'dato_permitido':
        case 'datopermitido':
        case 'dato': {
          const hasColon = this.consumeOptional('colon');
          const hasOuterBracket = !hasColon && this.consumeOptional('openBracket');
          this.skipNewlines();
          while (true) {
            if (
              this.hasSubblockKeyword(this.pos, 'dato') ||
              this.hasSubblockKeyword(this.pos, 'dato_permitido')
            ) {
              this.expectIdentifier();
              if (!this.consumeOptional('colon')) {
                this.consumeOptional('openBracket');
              }
              this.skipNewlines();
              block.datos_permitidos.push(this.parseTelemetriaSingleDato());
            } else if (this.hasTelemetriaDatoFieldAhead(this.pos)) {
              block.datos_permitidos.push(this.parseTelemetriaSingleDato());
            } else {
              break;
            }

            if (
              this.check('bar') &&
              (this.hasSubblockKeyword(this.pos + 1, 'dato') ||
                this.hasSubblockKeyword(this.pos + 1, 'dato_permitido') ||
                this.hasTelemetriaDatoFieldAhead(this.pos + 1))
            ) {
              this.advance();
              this.skipNewlines();
              continue;
            }
            if (this.check('comma')) {
              this.advance();
              this.skipNewlines();
              continue;
            }
            if (
              this.hasSubblockKeyword(this.pos, 'dato') ||
              this.hasSubblockKeyword(this.pos, 'dato_permitido')
            ) {
              this.skipNewlines();
              continue;
            }
            break;
          }
          if (hasOuterBracket) {
            this.expect('closeBracket');
          }
          break;
        }
        default:
          break;
      }

      if (this.check('semicolon')) break;
      if (this.consumeOptional('bar')) {
        this.skipNewlines();
        continue;
      }
      if (this.hasTelemetriaFieldAhead()) {
        this.skipNewlines();
        continue;
      }
      break;
    }

    this.consumeOptional('semicolon');
    block.whitelist = buildTelemetriaWhitelist(
      block.destinos,
      block.datos_permitidos,
      block.datos_prohibidos
    );
    return spanned<StatementKind>({ kind: 'Telemetria', telemetria: block }, start);
  }

  private parseRecursos(start: Span): Statement {
    this.expectKeyword('RECURSOS');
    this.expect('colon');

    const recursos: RecursosBlock = {};
    while (true) {
      const key = this.expectIdentifier();
      this.expect('openBracket');
      const param = this.parseParam();

      let rawVal: string;
      if (param.kind === 'String' || param.kind === 'Identifier') {
        rawVal = param.value;
      } else if (param.kind === 'Integer' || param.kind === 'Number') {
        const unit = this.peekIdentifier();
        if (unit !== null) {
          this.advance();
          rawVal = `${param.value}${unit}`;
        } else {
          rawVal = String(param.value);
        }
      } else {
        throw this.errAtCurrent(`valor inválido para campo '${key}' en RECURSOS`);
      }
      this.expect('closeBracket');
      const valStr = rawVal.trim();

      switch (key.toLowerCase()) {
        case 'memoria_max':
        case 'memoriamax':
        case 'memoria':
        case 'memory_max':
        case 'memory':
          if (parseMemoryBudgetBytes(valStr) === null) {
            throw this.errAtCurrent(`unidad de memoria inválida en RECURSOS (${key}): '${valStr}'`);
          }
          recursos.memoriaMax = valStr;
          break;
        case 'gpu_max':
        case 'gpumax':
        case 'gpu':
        case 'vram_max':
        case 'vram':
          if (parseMemoryBudgetBytes(valStr) === null) {
            throw this.errAtCurrent(`unidad de GPU inválida en RECURSOS (${key}): '${valStr}'`);
          }
          recursos.gpuMax = valStr;
          break;
        case 'cpu_max':
        case 'cpumax':
        case 'cpu':
          if (parseCpuPercent(valStr) === null) {
            throw this.errAtCurrent(
              `porcentaje de CPU inválido en RECURSOS (${key}): '${valStr}'`
            );
          }
          recursos.cpuMax = valStr;
          break;
        default:
          break;
      }

      if (!this.consumeOptional('bar')) break;
    }
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'Recursos', recursos }, start);
  }

  private parseComposicion(start: Span): Statement {
    this.expectKeyword('COMPOSICION');
    this.expect('colon');
    this.skipNewlines();

    const capas: CapaItem[] = [];
    while (true) {
      this.skipNewlines();
      if (this.peekIdentifier()?.toUpperCase() !== 'CAPA') {
        break;
      }
      this.expectKeyword('CAPA');
      this.expect('colon');

      let nombre = 'Capa';
      let z = 0;
      let modo = 'normal';
      let opacidad = 1.0;
      let recurso = '';

      while (true) {
        const fieldKey = this.expectIdentifier();
        this.expect('openBracket');
        const param = this.parseParam();
        this.expect('closeBracket');

        let valStr = '';
        if (param.kind === 'String' || param.kind === 'Identifier') {
          valStr = param.value;
        } else if (param.kind === 'Integer' || param.kind === 'Number') {
          valStr = String(param.value);
        }

        switch (fieldKey.toLowerCase()) {
          case 'nombre':
          case 'name':
            nombre = valStr;
            break;
          case 'z':
          case 'zindex':
          case 'depth':
            z = Number(valStr) || 0;
            break;
          case 'modo':
          case 'blend':
          case 'blendmode':
            modo = valStr;
            break;
          case 'opacidad':
          case 'opacity':
            opacidad = Number(valStr) || 1.0;
            break;
          case 'recurso':
          case 'resource':
          case 'src':
          case 'imagen':
          case 'audio':
          case 'modelo':
            recurso = valStr;
            break;
          default:
            break;
        }

        if (!this.consumeOptional('bar')) break;
      }
      this.consumeOptional('semicolon');
      this.skipNewlines();

      capas.push({ nombre, z, modo, opacidad, recurso });
    }
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'Composicion', capas }, start);
  }

  private static readonly MODULO_FIELD_KEYWORDS = new Set([
    'nombre',
    'name',
    'tipo',
    'type',
    'lazy',
    'sandbox',
    'z',
    'zindex',
    'depth',
    'modo',
    'blend',
    'blendmode',
    'recurso',
    'resource',
    'src',
    'imagen',
    'audio',
    'modelo',
    'capacidades',
    'capabilities',
    'puede_llamar',
    'puedellamar',
    'can_call',
    'no_puede_llamar',
    'nopuedellamar',
    'cannot_call',
    'descripcion',
    'descripción',
    'description',
  ]);

  private hasModuloFieldAhead(): boolean {
    let idx = this.pos;
    while (idx < this.tokens.length) {
      const tok = this.tokens[idx].token;
      if (tok.type === 'newline') {
        idx++;
        continue;
      }
      if (tok.type === 'identifier' && ParserV2.MODULO_FIELD_KEYWORDS.has(tok.value.toLowerCase())) {
        const next = this.tokens[idx + 1]?.token;
        return next?.type === 'openBracket' || next?.type === 'colon';
      }
      return false;
    }
    return false;
  }

  private parseCapabilityTokenStr(): string {
    const tok = this.peekToken();
    if (tok.type === 'string') {
      this.advance();
      const trimmed = tok.value.trim();
      if (!trimmed) throw this.errAtCurrent('entrada vacía en lista de capacidades');
      return trimmed;
    }

    let buf = '';
    while (
      !this.check('comma') &&
      !this.check('openBracket') &&
      !this.check('closeBracket') &&
      !this.check('bar') &&
      !this.check('semicolon') &&
      !this.check('newline') &&
      !this.checkEof()
    ) {
      const cur = this.peekToken();
      if (cur.type === 'identifier') {
        buf += cur.value;
        this.advance();
      } else if (cur.type === 'integer') {
        buf += String(cur.value);
        this.advance();
      } else if (cur.type === 'colon') {
        buf += ':';
        this.advance();
      } else if (cur.type === 'dot') {
        buf += '.';
        this.advance();
      } else if (cur.type === 'minus') {
        buf += '-';
        this.advance();
      } else if (cur.type === 'slash') {
        buf += '/';
        this.advance();
      } else {
        throw this.errAtCurrent(
          `token inesperado ${tokenKindName(cur)} en capacidad o llamada`
        );
      }
    }
    const trimmed = buf.trim();
    if (!trimmed) {
      throw this.errAtCurrent('se esperaba capacidad o llamada');
    }
    return trimmed;
  }

  private parseCapabilityList(): string[] {
    this.expect('openBracket');
    const items: string[] = [];
    while (!this.check('closeBracket')) {
      items.push(this.parseCapabilityTokenStr());
      if (!this.consumeOptional('comma')) break;
    }
    this.expect('closeBracket');
    return items;
  }

  private parseModuloFields(): ModuloItem {
    let nombre = 'Modulo';
    let tipo = 'app';
    let lazy = true;
    let sandbox = true;
    let z = 0;
    let recurso = '';
    let modo: string | undefined;
    let capacidades: string[] = [];
    let puedeLlamar: string[] = [];
    let noPuedeLlamar: string[] = [];
    let descripcion: string | undefined;

    const firstTok = this.peekToken();
    const nextTok = this.tokens[this.pos + 1]?.token;
    const isBareName =
      (firstTok.type === 'identifier' || firstTok.type === 'string') &&
      nextTok?.type !== 'openBracket' &&
      nextTok?.type !== 'colon';

    if (isBareName) {
      if (firstTok.type === 'identifier' || firstTok.type === 'string') {
        nombre = firstTok.value.trim();
        this.advance();
      }
      this.consumeOptional('bar');
      if (this.hasModuloFieldAhead()) {
        this.skipNewlines();
      } else {
        return {
          nombre,
          tipo,
          lazy,
          sandbox,
          z,
          recurso,
          ...(modo !== undefined ? { modo } : {}),
          hash: computeModuleHash(recurso),
          capacidades,
          puede_llamar: puedeLlamar,
          no_puede_llamar: noPuedeLlamar,
          restringido: false,
          ...(descripcion !== undefined ? { descripcion } : {}),
        };
      }
    }

    while (true) {
      const fieldKey = this.expectIdentifier();
      const keyLower = fieldKey.toLowerCase();

      if (
        keyLower === 'capacidades' ||
        keyLower === 'capabilities' ||
        keyLower === 'puede_llamar' ||
        keyLower === 'puedellamar' ||
        keyLower === 'can_call' ||
        keyLower === 'no_puede_llamar' ||
        keyLower === 'nopuedellamar' ||
        keyLower === 'cannot_call'
      ) {
        this.consumeOptional('colon');
        const list = this.parseCapabilityList();
        if (keyLower === 'capacidades' || keyLower === 'capabilities') {
          capacidades = list;
        } else if (keyLower === 'puede_llamar' || keyLower === 'puedellamar' || keyLower === 'can_call') {
          puedeLlamar = list;
        } else {
          noPuedeLlamar = list;
        }
      } else {
        this.expect('openBracket');
        const param = this.parseParam();
        this.expect('closeBracket');

        let valStr = '';
        if (param.kind === 'String' || param.kind === 'Identifier') {
          valStr = param.value;
        } else if (param.kind === 'Integer' || param.kind === 'Number') {
          valStr = String(param.value);
        }

        const lower = valStr.trim().toLowerCase();

        switch (keyLower) {
          case 'nombre':
          case 'name':
            nombre = valStr;
            break;
          case 'tipo':
          case 'type':
            tipo = valStr;
            break;
          case 'lazy':
            if (lower === 'false' || lower === '0' || lower === 'no') {
              lazy = false;
            } else if (lower === 'true' || lower === '1' || lower === 'si') {
              lazy = true;
            }
            break;
          case 'sandbox':
            if (lower === 'false' || lower === '0' || lower === 'no') {
              sandbox = false;
            } else if (lower === 'true' || lower === '1' || lower === 'si') {
              sandbox = true;
            }
            break;
          case 'z':
          case 'zindex':
          case 'depth': {
            const n = Number(valStr);
            z = Number.isFinite(n) ? Math.trunc(n) : 0;
            break;
          }
          case 'modo':
          case 'blend':
          case 'blendmode':
            modo = valStr;
            break;
          case 'recurso':
          case 'resource':
          case 'src':
          case 'imagen':
          case 'audio':
          case 'modelo':
            recurso = valStr;
            break;
          case 'descripcion':
          case 'descripción':
          case 'description': {
            const trimmed = valStr.trim();
            if (trimmed) descripcion = trimmed;
            break;
          }
          default:
            break;
        }
      }

      if (this.consumeOptional('bar')) {
        this.skipNewlines();
        continue;
      }
      if (this.hasModuloFieldAhead()) {
        this.skipNewlines();
        continue;
      }
      break;
    }

    const restringido =
      capacidades.length > 0 || puedeLlamar.length > 0 || noPuedeLlamar.length > 0;
    return {
      nombre,
      tipo,
      lazy,
      sandbox,
      z,
      recurso,
      ...(modo !== undefined ? { modo } : {}),
      hash: computeModuleHash(recurso),
      capacidades,
      puede_llamar: puedeLlamar,
      no_puede_llamar: noPuedeLlamar,
      restringido,
      ...(descripcion !== undefined ? { descripcion } : {}),
    };
  }

  private parseModulos(start: Span): Statement {
    this.expectKeyword('MODULOS');
    this.expect('colon');
    this.skipNewlines();

    const modulos: ModuloItem[] = [];
    while (true) {
      this.skipNewlines();
      const peekId = this.peekIdentifier()?.toUpperCase();
      if (peekId !== 'MODULO') {
        break;
      }
      this.expectKeyword('MODULO');
      this.expect('colon');
      modulos.push(this.parseModuloFields());
      this.consumeOptional('semicolon');
      this.skipNewlines();
    }
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'Modulos', modulos }, start);
  }

  private parseStandaloneModulo(start: Span): Statement {
    this.expectKeyword('MODULO');
    this.expect('colon');
    const modulo = this.parseModuloFields();
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'Modulos', modulos: [modulo] }, start);
  }

  private parseModuleCall(start: Span): Statement {
    this.expectKeyword('LLAMAR');
    this.expect('colon');

    let module = '';
    let action = '';
    let requiredCapability: string | undefined;

    const isBracketed = this.tokens[this.pos + 1]?.token.type === 'openBracket';
    if (isBracketed) {
      while (true) {
        const key = this.expectIdentifier().toLowerCase();
        this.expect('openBracket');
        const val = this.parseCapabilityTokenStr();
        this.expect('closeBracket');
        if (key === 'modulo' || key === 'module' || key === 'origen') {
          module = val;
        } else if (key === 'accion' || key === 'acción' || key === 'action' || key === 'destino') {
          action = val;
        } else if (key === 'capacidad' || key === 'capability') {
          requiredCapability = val;
        }
        if (!this.consumeOptional('bar')) break;
      }
    } else {
      const modTok = this.peekToken();
      if (modTok.type === 'string' || modTok.type === 'identifier') {
        module = modTok.value.trim();
        this.advance();
      } else {
        throw this.errAtCurrent(
          `se esperaba módulo en LLAMAR, se encontró ${tokenKindName(modTok)}`
        );
      }
      this.expect('arrow');
      action = this.parseCapabilityTokenStr();
      if (this.consumeOptional('bar')) {
        const capOrKey = this.parseCapabilityTokenStr();
        if (this.consumeOptional('openBracket')) {
          requiredCapability = this.parseCapabilityTokenStr();
          this.expect('closeBracket');
        } else {
          requiredCapability = capOrKey;
        }
      }
    }

    this.consumeOptional('semicolon');
    const call: ModuleCallExpr = {
      module,
      action,
      ...(requiredCapability !== undefined ? { requiredCapability } : {}),
    };
    return spanned<StatementKind>({ kind: 'ModuleCall', call }, start);
  }

  private parseStandaloneCapa(start: Span): Statement {
    this.expectKeyword('CAPA');
    this.expect('colon');

    let nombre = 'Capa';
    let z = 0;
    let modo = 'normal';
    let opacidad = 1.0;
    let recurso = '';

    while (true) {
      const fieldKey = this.expectIdentifier();
      this.expect('openBracket');
      const param = this.parseParam();
      this.expect('closeBracket');

      let valStr = '';
      if (param.kind === 'String' || param.kind === 'Identifier') {
        valStr = param.value;
      } else if (param.kind === 'Integer' || param.kind === 'Number') {
        valStr = String(param.value);
      }

      switch (fieldKey.toLowerCase()) {
        case 'nombre':
        case 'name':
          nombre = valStr;
          break;
        case 'z':
        case 'zindex':
        case 'depth':
          z = Number(valStr) || 0;
          break;
        case 'modo':
        case 'blend':
        case 'blendmode':
          modo = valStr;
          break;
        case 'opacidad':
        case 'opacity':
          opacidad = Number(valStr) || 1.0;
          break;
        case 'recurso':
        case 'resource':
        case 'src':
        case 'imagen':
        case 'audio':
        case 'modelo':
          recurso = valStr;
          break;
        default:
          break;
      }

      if (!this.consumeOptional('bar')) break;
    }
    this.consumeOptional('semicolon');
    return spanned<StatementKind>(
      { kind: 'Composicion', capas: [{ nombre, z, modo, opacidad, recurso }] },
      start
    );
  }

  private parseInvariant(start: Span): Statement {
    this.expectKeyword('INVARIANT');
    this.expect('colon');
    const subject = this.expectIdentifier();
    const op = this.expectRelationalOp();
    const value = this.expectNumber();
    this.consumeOptional('semicolon');
    const invariant: InvariantExpr = { subject, op, value };
    return spanned<StatementKind>({ kind: 'Invariant', invariant }, start);
  }

  private parseFrequencies(start: Span): Statement {
    this.expectKeyword('FRECUENCIAS');
    this.expect('colon');
    const frequencies: number[] = [this.expectNumber()];
    while (this.consumeOptional('bar')) {
      frequencies.push(this.expectNumber());
    }
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'Frequencies', frequencies }, start);
  }

  // ---- Capa 1 ----

  private parseTopology(start: Span): Statement {
    this.expectKeyword('TOPOLOGICOS');
    this.expect('colon');
    const items: TopologyItem[] = [this.parseTopologyItem()];
    while (this.consumeOptional('bar')) {
      items.push(this.parseTopologyItem());
    }
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'Topology', items }, start);
  }

  private parseTopologyItem(): TopologyItem {
    const key = this.expectIdentifier();
    this.expect('openBracket');
    const value = this.parseParam();
    this.expect('closeBracket');
    return { key, value };
  }

  private parseReferencia(start: Span): Statement {
    this.expectKeyword('REFERENCIA');
    this.expect('colon');

    let archivo = '';
    const importar: string[] = [];
    let snapshot: string | undefined;

    while (true) {
      const fieldKey = this.expectIdentifier();
      this.expect('openBracket');
      const items: Parametro[] = [];
      if (!this.check('closeBracket')) {
        while (true) {
          items.push(this.parseParam());
          if (!this.consumeOptional('comma')) break;
        }
      }
      this.expect('closeBracket');

      const extractStrings = (params: Parametro[]): string[] => {
        const out: string[] = [];
        for (const p of params) {
          if (p.kind === 'String' || p.kind === 'Identifier') {
            if (p.value.trim().length > 0) out.push(p.value);
          } else if (p.kind === 'Array') {
            out.push(...extractStrings(p.value));
          } else if (p.kind === 'Integer' || p.kind === 'Number') {
            out.push(String(p.value));
          }
        }
        return out;
      };

      const kl = fieldKey.toLowerCase();
      if (kl === 'archivo' || kl === 'file' || kl === 'master' || kl === 'src' || kl === 'fuente') {
        const vals = extractStrings(items);
        if (vals.length > 0) {
          archivo = vals[0];
        }
      } else if (kl === 'importar' || kl === 'import' || kl === 'tokens' || kl === 'incluir') {
        importar.push(...extractStrings(items));
      } else if (kl === 'snapshot' || kl === 'respaldo') {
        const vals = extractStrings(items);
        snapshot = vals[0] ?? 'true';
      }

      if (!this.consumeOptional('bar')) break;
    }

    if (!archivo) {
      throw this.errAtCurrent(`REFERENCIA requiere el campo Archivo["..."]`);
    }

    this.consumeOptional('semicolon');
    const referencia: ReferenciaBlock = {
      archivo,
      importar,
      ...(snapshot !== undefined ? { snapshot } : {}),
    };
    return spanned<StatementKind>({ kind: 'Referencia', referencia }, start);
  }

  private parseSnapshot(start: Span): Statement {
    this.expectKeyword('SNAPSHOT');
    const snapshot: SnapshotBlock = {};

    if (this.consumeOptional('colon')) {
      const isStructured =
        this.peekToken().type === 'identifier' &&
        this.tokens[this.pos + 1]?.token.type === 'openBracket';

      if (isStructured) {
        while (true) {
          const fieldKey = this.expectIdentifier();
          this.expect('openBracket');
          const items: Parametro[] = [];
          if (!this.check('closeBracket')) {
            while (true) {
              items.push(this.parseParam());
              if (!this.consumeOptional('comma')) break;
            }
          }
          this.expect('closeBracket');

          const kl = fieldKey.toLowerCase();
          if (kl === 'etiqueta' || kl === 'label' || kl === 'nombre') {
            const first = items[0];
            if (first && (first.kind === 'String' || first.kind === 'Identifier')) {
              snapshot.label = first.value;
            }
          } else if (kl === 'estado' || kl === 'state' || kl === 'vector') {
            const nums: number[] = [];
            for (const item of items) {
              if (item.kind === 'Number' || item.kind === 'Integer') {
                nums.push(item.value);
              }
            }
            if (nums.length === 8) {
              snapshot.state = [
                nums[0],
                nums[1],
                nums[2],
                nums[3],
                nums[4],
                nums[5],
                nums[6],
                nums[7],
              ];
            }
          } else if (kl === 'topologicos' || kl === 'topology') {
            const topoItems: TopologyItem[] = [];
            for (const item of items) {
              if (item.kind === 'KeyValue') {
                topoItems.push({ key: item.value.key, value: item.value.value });
              }
            }
            if (topoItems.length > 0) {
              snapshot.topology = topoItems;
            }
          }

          if (!this.consumeOptional('bar')) break;
        }
      } else if (!this.check('semicolon') && !this.check('newline') && !this.checkEof()) {
        const param = this.parseParam();
        if (param.kind === 'String' || param.kind === 'Identifier') {
          snapshot.label = param.value;
        }
      }
    }

    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'Snapshot', snapshot }, start);
  }

  // ---- Capa 2 ----

  private parseCausalNode(start: Span): Statement {
    this.expectKeyword('CAUSAL');
    this.expect('colon');
    const id = this.expectIdentifier();
    this.expect('openBracket');

    const dependsOn: string[] = [];
    let operator: string | undefined;
    const params: NamedParam[] = [];

    if (!this.check('closeBracket')) {
      while (true) {
        const key = this.expectIdentifier();
        this.expect('colon');

        const lk = key.toLowerCase();
        if (lk === 'depende' || lk === 'depende_de') {
          const deps = [this.expectIdentifier()];
          while (this.consumeOptional('bar')) {
            deps.push(this.expectIdentifier());
          }
          dependsOn.push(...deps);
        } else {
          const value = this.parseParam();
          if (lk === 'operador') {
            if (value.kind === 'Identifier' || value.kind === 'String') {
              operator = value.value;
            }
          } else {
            params.push({ key, value });
          }
        }

        if (!this.consumeOptional('comma')) break;
      }
    }
    this.expect('closeBracket');
    this.consumeOptional('semicolon');

    const node: CausalNode = { id, dependsOn, operator, params };
    return spanned<StatementKind>({ kind: 'CausalNode', node }, start);
  }

  private parseCausalOrder(start: Span): Statement {
    this.expectKeyword('ORDEN');
    this.expect('colon');
    const order: string[] = [this.expectIdentifier()];
    while (this.consumeOptional('bar')) {
      order.push(this.expectIdentifier());
    }
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'CausalOrder', order }, start);
  }

  // ---- Capa 3 ----

  private parseResonance(start: Span): Statement {
    this.expectKeyword('RESONANCIA');
    this.expect('colon');
    if (this.checkKeyword('Vector')) this.advance();
    this.expect('openBracket');
    const vals: number[] = [];
    for (let i = 0; i < 8; i++) {
      vals.push(this.expectNumber());
      this.consumeOptional('comma');
    }
    this.expect('closeBracket');
    this.consumeOptional('semicolon');
    const vector: Vector8 = [
      vals[0],
      vals[1],
      vals[2],
      vals[3],
      vals[4],
      vals[5],
      vals[6],
      vals[7],
    ];
    return spanned<StatementKind>({ kind: 'Resonance', vector }, start);
  }

  private parseTrajectory(start: Span): Statement {
    this.expectKeyword('TRAYECTORIA');
    this.expect('colon');
    const points: TrajectoryPoint[] = [this.parseTrajectoryPoint()];
    while (this.consumeOptional('bar')) {
      points.push(this.parseTrajectoryPoint());
    }
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'Trajectory', points }, start);
  }

  private parseTrajectoryPoint(): TrajectoryPoint {
    const t = this.expectNumber();
    this.expect('openBracket');
    const vals: number[] = [];
    for (let i = 0; i < 8; i++) {
      vals.push(this.expectNumber());
      this.consumeOptional('comma');
    }
    this.expect('closeBracket');
    const vector: Vector8 = [
      vals[0],
      vals[1],
      vals[2],
      vals[3],
      vals[4],
      vals[5],
      vals[6],
      vals[7],
    ];
    return { t, vector };
  }

  private parseHarmonics(start: Span): Statement {
    this.expectKeyword('ARMONICOS');
    this.expect('colon');
    const entries: HarmonicEntry[] = [this.parseHarmonicEntry()];
    while (this.consumeOptional('bar')) {
      entries.push(this.parseHarmonicEntry());
    }
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'Harmonics', entries }, start);
  }

  private parseHarmonicEntry(): HarmonicEntry {
    const freqHz = this.expectNumber();
    this.expect('openBracket');
    const label = this.expectIdentifier();
    this.expect('closeBracket');
    return { freqHz, label };
  }

  // ---- Capa 4 ----

  private parseResidue(start: Span): Statement {
    this.expectKeyword('RESIDUO');
    this.expect('colon');
    const params: NamedParam[] = [this.parseNamedParamBracket()];
    while (this.consumeOptional('bar')) {
      params.push(this.parseNamedParamBracket());
    }
    this.consumeOptional('semicolon');
    return spanned<StatementKind>({ kind: 'Residue', params }, start);
  }

  private parseNamedParamBracket(): NamedParam {
    const key = this.expectIdentifier();
    this.expect('openBracket');
    const rawValue = this.parseParam();
    this.expect('closeBracket');

    let value = rawValue;
    if (rawValue.kind === 'String') {
      const kl = key.toLowerCase();
      const isMediaKey =
        kl === 'imagen' ||
        kl === 'image' ||
        kl === 'foto' ||
        kl === 'audio' ||
        kl === 'sonido' ||
        kl === 'musica' ||
        kl === 'modelo' ||
        kl === 'mesh' ||
        kl === 'base64' ||
        kl === 'binario' ||
        kl === 'media' ||
        kl === 'data' ||
        kl === 'archivo' ||
        kl === 'payload';
      if (isMediaKey || rawValue.value.trimStart().startsWith('data:')) {
        const hint =
          kl === 'imagen' || kl === 'image' || kl === 'foto' ? 'image' : undefined;
        const parsed = parseResiduoData(rawValue.value, hint);
        if (parsed) {
          value = { kind: 'ResiduoData', value: parsed };
        }
      }
    }

    return { key, value };
  }

  // ---- Pesos ----
  // Nota de paridad con korivm/src/kscript/parser.rs: el parser construye WeightsBlock
  // sin validar que sumen 1.0; esa verificación ocurre en el evaluador (validateWeightsSum).

  private parseWeights(start: Span): Statement {
    this.expectKeyword('PESOS');
    this.expect('colon');
    let topologicos = 0;
    let causales = 0;
    let resonancia = 0;
    let interferencia = 0;

    while (true) {
      const key = this.expectIdentifier();
      this.expect('openBracket');
      const val = this.expectNumber();
      this.expect('closeBracket');
      switch (key.toLowerCase()) {
        case 'topologicos':
          topologicos = val;
          break;
        case 'causales':
          causales = val;
          break;
        case 'resonancia':
          resonancia = val;
          break;
        case 'interferencia':
          interferencia = val;
          break;
        default:
          throw this.errAtCurrent(`clave de pesos desconocida: '${key}'`);
      }
      if (!this.consumeOptional('bar')) break;
    }
    this.consumeOptional('semicolon');

    const weights: WeightsBlock = { topologicos, causales, resonancia, interferencia };
    return spanned<StatementKind>({ kind: 'Weights', weights }, start);
  }

  // ---- K-Script (commands, pipelines, layouts) ----

  private parseKScript(start: Span): Statement {
    if (this.check('glyphVertical') || this.check('glyphHorizontal')) {
      return this.parseLayout(start);
    }
    if (this.check('glyphMap')) {
      return this.parseLayoutMap(start);
    }
    return this.parseCommandOrPipeline(start);
  }

  private parseCommandOrPipeline(start: Span): Statement {
    const first = this.parseCommand();
    if (!this.check('pipe')) {
      return first;
    }
    const statements: Statement[] = [first];
    while (this.check('pipe')) {
      this.advance();
      this.skipNewlines();
      statements.push(this.parseCommand());
    }
    return spanned<StatementKind>({ kind: 'Pipeline', statements }, start);
  }

  private parseCommand(): Statement {
    const start = this.currentSpan();
    const verbName = this.expectIdentifier();
    const verbId = resolveCanonicalId(verbName) ?? null;

    this.expect('colon');
    const subjectName = this.expectIdentifier();
    const subjectId = resolveSubjectId(subjectName);

    const params = this.check('openBracket') ? this.parseParams() : [];

    const modifiers: Modificador[] = [];
    let time: Tiempo | undefined;
    let condition: Condicion | undefined;

    while (true) {
      const t = this.peekToken();
      if (t.type === 'modifier') {
        modifiers.push(this.parseModifier());
      } else if (t.type === 'reference' && time === undefined) {
        time = this.parseTime();
      } else if (t.type === 'conditional' && condition === undefined) {
        condition = this.parseCondition();
      } else {
        break;
      }
    }
    this.consumeOptional('semicolon');

    const command: Command = {
      verb: createVerbRef(verbName, verbId),
      subject: createSubjectRef(subjectName, subjectId),
      params,
      modifiers,
      time,
      condition,
    };

    return spanned<StatementKind>({ kind: 'Command', command }, start);
  }

  private parseParams(): Parametro[] {
    this.expect('openBracket');
    const params: Parametro[] = [];
    if (!this.check('closeBracket')) {
      while (true) {
        params.push(this.parseParam());
        if (!this.consumeOptional('comma')) break;
      }
    }
    this.expect('closeBracket');
    return params;
  }

  private parseParam(): Parametro {
    const t = this.peekToken();
    switch (t.type) {
      case 'integer':
        this.advance();
        return { kind: 'Integer', value: t.value };
      case 'number':
        this.advance();
        return { kind: 'Number', value: t.value };
      case 'string':
        this.advance();
        return { kind: 'String', value: t.value };
      case 'hertz':
        this.advance();
        return { kind: 'Hertz', value: t.value };
      case 'reference':
        this.advance();
        return { kind: 'Reference', value: t.value };
      case 'identifier': {
        const name = t.value;
        this.advance();
        if (this.check('colon')) {
          this.advance();
          const value = this.parseParam();
          return {
            kind: 'KeyValue',
            value: { key: name, value },
          };
        }
        return { kind: 'Identifier', value: name };
      }
      case 'openBracket': {
        this.advance();
        const items: Parametro[] = [];
        if (!this.check('closeBracket')) {
          while (true) {
            items.push(this.parseParam());
            if (!this.consumeOptional('comma')) break;
          }
        }
        this.expect('closeBracket');
        return { kind: 'Array', value: items };
      }
      default:
        throw this.errAtCurrent(`se esperaba parámetro, se encontró ${tokenKindName(t)}`);
    }
  }

  private parseModifier(): Modificador {
    const t = this.peekToken();
    if (t.type !== 'modifier') {
      throw this.errAtCurrent('se esperaba modificador');
    }
    this.advance();
    const name = t.value;
    switch (name) {
      case 'pulso':
        return { kind: 'Pulse' };
      case 'aire': {
        this.expect('colon');
        const value = this.expectInteger();
        return { kind: 'Air', value };
      }
      case 'curva': {
        this.expect('colon');
        return { kind: 'Curve', value: this.expectIdentifier() };
      }
      case 'hover': {
        this.expect('colon');
        return { kind: 'Hover', value: this.expectIdentifier() };
      }
      case 'esencia':
        return { kind: 'Esence', value: '' };
      default:
        return { kind: 'Custom', key: name };
    }
  }

  private parseTime(): Tiempo {
    const t = this.peekToken();
    if (t.type !== 'reference') {
      throw this.errAtCurrent('se esperaba tiempo (@)');
    }
    this.advance();
    const name = t.value;
    switch (name) {
      case 'now':
        return { kind: 'Now' };
      case 'after': {
        this.expect('colon');
        return { kind: 'Delayed', seconds: this.expectNumber() };
      }
      case 'at': {
        this.expect('colon');
        return { kind: 'Scheduled', when: this.expectString() };
      }
      default:
        return { kind: 'Custom', value: name };
    }
  }

  private parseCondition(): Condicion {
    const t = this.peekToken();
    if (t.type !== 'conditional') {
      throw this.errAtCurrent('se esperaba condición (?)');
    }
    this.advance();
    const name = t.value;
    if (name === 'bateria_baja') {
      return { kind: 'BatteryLow' };
    }
    return { kind: 'Custom', value: name };
  }

  // ---- Layouts ----

  private parseLayout(start: Span): Statement {
    const glyph = this.peekToken().type;
    this.advance();
    let nCols: number | undefined;
    if (this.consumeOptional('colon')) {
      if (this.check('integer')) {
        nCols = this.expectInteger();
        this.consumeOptional('colon');
      }
    } else if (this.check('integer')) {
      nCols = this.expectInteger();
      this.consumeOptional('colon');
    }
    const cells: LayoutCell[] = [this.parseLayoutCell()];
    while (this.consumeOptional('bar')) {
      cells.push(this.parseLayoutCell());
    }
    let layout: LayoutExpr;
    if (glyph === 'glyphVertical' && nCols !== undefined) {
      layout = { kind: 'WithColumns', n: nCols, cells };
    } else if (glyph === 'glyphVertical') {
      layout = { kind: 'Vertical', cells };
    } else if (glyph === 'glyphHorizontal') {
      layout = { kind: 'Horizontal', cells };
    } else {
      throw this.errAtCurrent('glifo de layout inválido');
    }
    return spanned<StatementKind>({ kind: 'Layout', layout }, start);
  }

  private parseLayoutCell(): LayoutCell {
    const content = this.parseCommand();
    return { content };
  }

  private parseLayoutMap(start: Span): Statement {
    this.expect('glyphMap');
    this.expect('openBracket');
    const sections: LayoutSection[] = [this.parseLayoutSection()];
    while (this.consumeOptional('slash')) {
      sections.push(this.parseLayoutSection());
    }
    this.expect('closeBracket');
    const map: LayoutMap = { sections };
    return spanned<StatementKind>({ kind: 'LayoutMap', map }, start);
  }

  private parseLayoutSection(): LayoutSection {
    if (this.check('openBracket')) {
      this.advance();
      const children: LayoutSection[] = [this.parseLayoutSection()];
      while (this.consumeOptional('slash')) {
        children.push(this.parseLayoutSection());
      }
      this.expect('closeBracket');
      return { name: '(grupo)', children, isLeaf: false };
    }
    const name = this.expectIdentifier();
    return { name, children: [], isLeaf: true };
  }

  // ---- UI / K-CSS (Fase A: Rosa de los Vientos + Aire + Ui:) ----

  private static tokenToWindRoseSlot(tok: Token): WindRoseSlot | null {
    switch (tok.type) {
      case 'windRoseNorth':
        return 'North';
      case 'windRoseNorthSub':
        return 'NorthSub';
      case 'windRoseWest':
        return 'West';
      case 'windRoseWestTotal':
        return 'WestTotal';
      case 'windRoseCenter':
        return 'Center';
      case 'windRoseEast':
        return 'East';
      case 'windRoseSouth':
        return 'South';
      default:
        return null;
    }
  }

  private peekWindRoseSlot(): WindRoseSlot | null {
    return ParserV2.tokenToWindRoseSlot(this.peekToken());
  }

  private peekWindRoseSlotAt(offset: number): WindRoseSlot | null {
    const entry = this.tokens[this.pos + offset];
    return entry ? ParserV2.tokenToWindRoseSlot(entry.token) : null;
  }

  private parseUiSection(start: Span): Statement {
    this.expectKeyword('UI');
    this.expect('colon');
    const name = this.expectIdentifier();
    const section = createEmptyUiSection(name);

    if (this.check('openBracket')) {
      section.windowControls = this.parseUiHeaderBracketTag();
    }
    this.consumeOptional('semicolon');

    while (true) {
      this.skipNewlines();
      if (this.checkEof()) break;

      if (this.check('glyphMap')) {
        if (this.peekWindRoseSlotAt(1) !== null) {
          this.parseUiMapWindRoseLine(section);
        } else {
          this.parseUiMapBracketLine(section);
        }
      } else if (this.peekWindRoseSlot() !== null) {
        this.parseUiWindRoseLine(section);
      } else if (this.check('glyphVertical') || this.check('glyphHorizontal')) {
        const gl = this.parseUiGlyphLayoutLine();
        ParserV2.applyModifiersToSection(section, gl.modifiers, false);
        section.glyphLayouts.push(gl);
      } else if (this.check('modifier')) {
        const mods = this.parseUiModifiers();
        ParserV2.applyModifiersToSection(section, mods, true);
        this.consumeOptional('semicolon');
      } else {
        break;
      }
    }

    return spanned<StatementKind>({ kind: 'UiSection', section }, start);
  }

  private parseStandaloneWindRoseSection(start: Span): Statement {
    const section = createEmptyUiSection('default');
    if (this.check('glyphMap')) {
      this.parseUiMapWindRoseLine(section);
    } else {
      this.parseUiWindRoseLine(section);
    }
    return spanned<StatementKind>({ kind: 'UiSection', section }, start);
  }

  private parseUiHeaderBracketTag(): string {
    this.expect('openBracket');
    const parts: string[] = [];
    while (!this.check('closeBracket')) {
      if (this.check('newline') || this.checkEof()) {
        throw this.errAtCurrent("corchete de cabecera UI sin cierre ']'");
      }
      const t = this.peekToken();
      if (t.type === 'airDash') {
        parts.push('-'.repeat(t.count));
      } else if (t.type === 'minus') {
        parts.push('-');
      } else if (t.type === 'windowSquare') {
        parts.push('▢');
      } else if (t.type === 'identifier' || t.type === 'string') {
        parts.push(t.value);
      } else if (t.type === 'integer' || t.type === 'number') {
        parts.push(String(t.value));
      } else {
        parts.push(tokenKindName(t).replace(/^'|'$/g, ''));
      }
      this.advance();
    }
    this.expect('closeBracket');
    return parts.join(' ');
  }

  private parseUiMapWindRoseLine(section: KokoUiSection): void {
    this.expect('glyphMap');
    while (true) {
      const slot = this.peekWindRoseSlot();
      if (!slot) break;
      this.advance();
      ensureWindRoseSlotDeclared(section.windRose, slot);
    }
    const mods = this.parseUiModifiers();
    ParserV2.applyModifiersToSection(section, mods, true);
    this.consumeOptional('semicolon');
  }

  private parseUiMapBracketLine(section: KokoUiSection): void {
    this.expect('glyphMap');
    this.expect('openBracket');
    const secs: LayoutSection[] = [this.parseUiMapSectionNode(section)];
    while (this.consumeOptional('slash')) {
      secs.push(this.parseUiMapSectionNode(section));
    }
    this.expect('closeBracket');
    const mods = this.parseUiModifiers();
    ParserV2.applyModifiersToSection(section, mods, true);
    this.consumeOptional('semicolon');
    section.mapSections.push(...secs);
  }

  private parseUiMapSectionNode(section: KokoUiSection): LayoutSection {
    if (this.check('openBracket')) {
      this.advance();
      const children: LayoutSection[] = [this.parseUiMapSectionNode(section)];
      while (this.consumeOptional('slash')) {
        children.push(this.parseUiMapSectionNode(section));
      }
      this.expect('closeBracket');
      return { name: '(grupo)', children, isLeaf: false };
    }
    const name = this.expectIdentifier();
    const mods = this.parseUiModifiers();
    ParserV2.applyModifiersToSection(section, mods, false);
    return { name, children: [], isLeaf: true };
  }

  private parseUiWindRoseLine(section: KokoUiSection): void {
    const slot = this.peekWindRoseSlot();
    if (!slot) {
      throw this.errAtCurrent('se esperaba glifo de Rosa de los Vientos');
    }
    this.advance();

    if (this.consumeOptional('colon')) {
      const content = this.parseUiContentUntil(false);
      ParserV2.applyModifiersToSection(section, content.modifiers, false);
      setWindRoseSlot(section.windRose, slot, content);
      this.consumeOptional('semicolon');
    } else if (this.consumeOptional('gt')) {
      const condWords: string[] = [];
      while (!this.check('gt')) {
        if (this.check('newline') || this.checkEof()) {
          throw this.errAtCurrent("se esperaba '>' en mutación responsiva de UI");
        }
        const t = this.peekToken();
        if (t.type === 'identifier' || t.type === 'string') {
          condWords.push(t.value);
          this.advance();
        } else if (t.type === 'integer') {
          condWords.push(String(t.value));
          this.advance();
        } else {
          throw this.errAtCurrent(
            `token inesperado '${tokenKindName(t)}' en condición responsiva`
          );
        }
      }
      this.expect('gt');
      const targetSlot = this.peekWindRoseSlot();
      if (!targetSlot) {
        throw this.errAtCurrent("se esperaba slot destino de Rosa de los Vientos tras '>'");
      }
      this.advance();
      const modifiers = this.parseUiModifiers();
      ParserV2.applyModifiersToSection(section, modifiers, true);
      ensureWindRoseSlotDeclared(section.windRose, slot);
      ensureWindRoseSlotDeclared(section.windRose, targetSlot);
      section.responsive.push({
        sourceSlot: slot,
        condition: condWords.join(' '),
        targetSlot,
        modifiers,
      });
      this.consumeOptional('semicolon');
    } else {
      ensureWindRoseSlotDeclared(section.windRose, slot);
      while (true) {
        const nextSlot = this.peekWindRoseSlot();
        if (!nextSlot) break;
        this.advance();
        ensureWindRoseSlotDeclared(section.windRose, nextSlot);
      }
      const mods = this.parseUiModifiers();
      ParserV2.applyModifiersToSection(section, mods, true);
      this.consumeOptional('semicolon');
    }
  }

  private parseUiContentUntil(stopAtCloseBracket: boolean): UiContent {
    const items: UiContentItem[] = [];
    const modifiers: UiModifier[] = [];
    let pendingWords: string[] = [];
    const rawParts: string[] = [];

    const flushWords = () => {
      if (pendingWords.length > 0) {
        items.push({ kind: 'Text', text: pendingWords.join(' ') });
        pendingWords = [];
      }
    };

    while (true) {
      if (this.check('newline') || this.check('semicolon') || this.checkEof()) {
        break;
      }
      if (stopAtCloseBracket && this.check('closeBracket')) {
        break;
      }

      const slot = this.peekWindRoseSlot();
      if (slot) {
        flushWords();
        this.advance();
        items.push({ kind: 'SlotRef', slot });
        rawParts.push(windRoseSlotSymbol(slot));
        continue;
      }

      const t = this.peekToken();
      if (t.type === 'airDash') {
        flushWords();
        this.advance();
        items.push({
          kind: 'Air',
          scale: airScaleFromDashes(t.count),
          dashes: t.count,
        });
        rawParts.push('-'.repeat(t.count));
      } else if (t.type === 'minus') {
        flushWords();
        this.advance();
        items.push({
          kind: 'Air',
          scale: { kind: 'Zero' },
          dashes: 1,
        });
        rawParts.push('-');
      } else if (t.type === 'identifier' || t.type === 'string') {
        rawParts.push(t.value);
        pendingWords.push(t.value);
        this.advance();
      } else if (t.type === 'integer' || t.type === 'number') {
        const s = String(t.value);
        rawParts.push(s);
        pendingWords.push(s);
        this.advance();
      } else if (t.type === 'openParen') {
        const options = this.parseUiParenOptions();
        const label = pendingWords.join(' ');
        pendingWords = [];
        rawParts.push(`${label}(${options.join(', ')})`);
        items.push({ kind: 'Widget', label, options, modifiers: [] });
      } else if (t.type === 'openBracket') {
        flushWords();
        this.advance();
        const inner = this.parseUiContentUntil(true);
        this.expect('closeBracket');
        rawParts.push(`[${inner.raw}]`);
        modifiers.push(...inner.modifiers);
        items.push({ kind: 'Group', items: inner.items });
      } else if (t.type === 'modifier') {
        flushWords();
        const m = this.parseUiModifier();
        rawParts.push(`~${m.key}`);
        modifiers.push(m);
      } else if (
        t.type === 'bar' ||
        t.type === 'slash' ||
        t.type === 'comma' ||
        t.type === 'colon'
      ) {
        flushWords();
        this.advance();
      } else {
        throw this.errAtCurrent(`token inesperado ${tokenKindName(t)} dentro de contenido UI`);
      }
    }

    flushWords();
    return {
      raw: rawParts.join(' '),
      items,
      modifiers,
    };
  }

  private parseUiParenOptions(): string[] {
    this.expect('openParen');
    const options: string[] = [];
    let current: string[] = [];
    while (!this.check('closeParen')) {
      if (this.check('newline') || this.checkEof()) {
        throw this.errAtCurrent("paréntesis '(' sin cierre ')' en item UI");
      }
      if (this.consumeOptional('comma')) {
        if (current.length > 0) {
          options.push(current.join(' '));
          current = [];
        }
        continue;
      }
      const t = this.peekToken();
      if (t.type === 'identifier' || t.type === 'string') {
        current.push(t.value);
        this.advance();
      } else if (t.type === 'integer' || t.type === 'number') {
        current.push(String(t.value));
        this.advance();
      } else {
        throw this.errAtCurrent(
          `token inesperado ${tokenKindName(t)} dentro de opciones '(...)'`
        );
      }
    }
    if (current.length > 0) {
      options.push(current.join(' '));
    }
    this.expect('closeParen');
    return options;
  }

  private parseUiGlyphLayoutLine(): UiGlyphLayout {
    let orientation: UiGlyphOrientation;
    if (this.check('glyphVertical')) {
      this.advance();
      orientation = 'Vertical';
    } else if (this.check('glyphHorizontal')) {
      this.advance();
      orientation = 'Horizontal';
    } else {
      throw this.errAtCurrent("se esperaba glifo de layout '•|' o '•-'");
    }

    let columns: number | undefined;
    if (this.consumeOptional('colon')) {
      if (this.check('integer')) {
        columns = this.expectInteger();
        this.consumeOptional('colon');
      }
    } else if (this.check('integer')) {
      columns = this.expectInteger();
      this.consumeOptional('colon');
    }

    const items: UiContentItem[] = [];
    const modifiers: UiModifier[] = [];

    while (true) {
      let labelWords: string[] = [];
      let options: string[] = [];
      let hasParen = false;
      let itemMods: UiModifier[] = [];

      while (true) {
        if (
          this.check('bar') ||
          this.check('newline') ||
          this.check('semicolon') ||
          this.checkEof()
        ) {
          break;
        }
        const t = this.peekToken();
        if (t.type === 'identifier' || t.type === 'string') {
          labelWords.push(t.value);
          this.advance();
        } else if (t.type === 'integer' || t.type === 'number') {
          labelWords.push(String(t.value));
          this.advance();
        } else if (t.type === 'openParen') {
          options = this.parseUiParenOptions();
          hasParen = true;
        } else if (t.type === 'airDash') {
          if (labelWords.length > 0 || hasParen) {
            items.push({
              kind: 'Widget',
              label: labelWords.join(' '),
              options,
              modifiers: itemMods,
            });
            labelWords = [];
            options = [];
            itemMods = [];
            hasParen = false;
          }
          this.advance();
          items.push({
            kind: 'Air',
            scale: airScaleFromDashes(t.count),
            dashes: t.count,
          });
        } else if (t.type === 'modifier') {
          const m = this.parseUiModifier();
          itemMods.push(m);
          modifiers.push(m);
        } else {
          throw this.errAtCurrent(
            `token inesperado ${tokenKindName(t)} en barra de layout UI`
          );
        }
      }

      if (labelWords.length > 0 || hasParen) {
        items.push({
          kind: 'Widget',
          label: labelWords.join(' '),
          options,
          modifiers: itemMods,
        });
      }

      if (!this.consumeOptional('bar')) break;
    }
    this.consumeOptional('semicolon');

    return {
      orientation,
      ...(columns !== undefined ? { columns } : {}),
      items,
      modifiers,
    };
  }

  private parseUiModifiers(): UiModifier[] {
    const mods: UiModifier[] = [];
    while (this.check('modifier')) {
      mods.push(this.parseUiModifier());
    }
    return mods;
  }

  private parseUiModifier(): UiModifier {
    const t = this.peekToken();
    if (t.type !== 'modifier') {
      throw this.errAtCurrent('se esperaba modificador (~)');
    }
    const key = t.value;
    this.advance();

    let value: string | undefined;
    let numericValue: number | undefined;

    if (this.consumeOptional('colon')) {
      const vt = this.peekToken();
      if (vt.type === 'integer') {
        this.advance();
        value = String(vt.value);
        numericValue = vt.value;
      } else if (vt.type === 'number') {
        this.advance();
        value = String(vt.value);
      } else if (vt.type === 'string') {
        this.advance();
        value = vt.value;
      } else if (vt.type === 'identifier') {
        let val = vt.value;
        let lastEnd = this.currentSpan().offset + this.currentSpan().len;
        this.advance();

        while (!this.checkEof()) {
          const dashTok = this.peekToken();
          const dashSpan = this.currentSpan();
          const isSingleDash =
            ((dashTok.type === 'airDash' && dashTok.count === 1) || dashTok.type === 'minus') &&
            dashSpan.offset === lastEnd;
          if (!isSingleDash) break;
          this.advance();
          val += '-';
          lastEnd = dashSpan.offset + dashSpan.len;
          const partTok = this.peekToken();
          const partSpan = this.currentSpan();
          if (partTok.type === 'identifier' && partSpan.offset === lastEnd) {
            this.advance();
            val += partTok.value;
            lastEnd = partSpan.offset + partSpan.len;
          }
        }
        value = val;
      } else if (vt.type === 'openBracket') {
        value = this.parseUiModifierBracket(key);
      } else {
        throw this.errAtCurrent(
          `valor inesperado ${tokenKindName(vt)} después de '~${key}:'`
        );
      }
    }

    return {
      key,
      ...(value !== undefined ? { value } : {}),
      ...(numericValue !== undefined ? { numericValue } : {}),
    };
  }

  private parseUiModifierBracket(key: string): string {
    const openSpan = this.currentSpan();
    this.expect('openBracket');
    let depth = 1;
    let inner = '';
    let lastEnd = openSpan.offset + openSpan.len;

    while (depth > 0) {
      if (this.check('newline') || this.checkEof()) {
        throw this.errAtCurrent(`corchete '[' sin cierre ']' en modificador '~${key}:'`);
      }
      const span = this.currentSpan();
      const tok = this.peekToken();
      if (tok.type === 'openBracket') {
        depth++;
        inner += '[';
        this.advance();
        lastEnd = span.offset + span.len;
      } else if (tok.type === 'closeBracket') {
        depth--;
        this.advance();
        if (depth > 0) {
          inner += ']';
          lastEnd = span.offset + span.len;
        }
      } else if (
        tok.type === 'identifier' ||
        tok.type === 'string' ||
        tok.type === 'integer' ||
        tok.type === 'number'
      ) {
        if (span.offset > lastEnd && inner.length > 0 && !inner.endsWith('[')) {
          inner += ' ';
        }
        inner += String(tok.value);
        this.advance();
        lastEnd = span.offset + span.len;
      } else if (tok.type === 'airDash') {
        inner += '-'.repeat(tok.count);
        this.advance();
        lastEnd = span.offset + span.len;
      } else if (tok.type === 'minus') {
        inner += '-';
        this.advance();
        lastEnd = span.offset + span.len;
      } else if (tok.type === 'comma') {
        inner += ',';
        this.advance();
        lastEnd = span.offset + span.len;
      } else if (tok.type === 'arrow') {
        inner += '->';
        this.advance();
        lastEnd = span.offset + span.len;
      } else if (tok.type === 'plus') {
        inner += '+';
        this.advance();
        lastEnd = span.offset + span.len;
      } else if (tok.type === 'slash') {
        inner += '/';
        this.advance();
        lastEnd = span.offset + span.len;
      } else if (tok.type === 'colon') {
        inner += ':';
        this.advance();
        lastEnd = span.offset + span.len;
      } else {
        throw this.errAtCurrent(
          `token inesperado ${tokenKindName(tok)} dentro de '[...]' en modificador '~${key}:'`
        );
      }
    }

    return `[${inner.trim()}]`;
  }

  private static applyModifiersToSection(
    section: KokoUiSection,
    mods: UiModifier[],
    pushToSection: boolean
  ): void {
    for (const m of mods) {
      const lowerKey = m.key.toLowerCase();
      const vibe = resolveVibeTokens(m.key);
      if (vibe) {
        section.vibe = vibe;
      } else if (lowerKey === 'aire' && m.numericValue !== undefined) {
        const clamped = Math.max(0, Math.min(255, Math.trunc(m.numericValue)));
        section.airScale = { kind: 'Explicit', value: clamped } satisfies AirScale;
      } else if (lowerKey === 'alinear' && m.value !== undefined) {
        const align = parseUiAlign(m.value);
        if (align) section.align = align;
      } else if (lowerKey === 'tipo' && m.value !== undefined) {
        const scale = parseUiTypographyScale(m.value);
        if (scale) section.typographyScale = scale;
      } else if (lowerKey === 'grid' && m.value !== undefined) {
        const grid = parseUiGridSpec(m.value);
        if (grid) section.grid = grid;
      } else if ((lowerKey === 'componente' || lowerKey === 'component') && m.value !== undefined) {
        section.componente = m.value;
      } else if (lowerKey === 'foco') {
        section.focus = m.value ?? 'activo';
      } else if (lowerKey === 'activo') {
        const active = m.value !== undefined ? parseUiBool(m.value) : true;
        section.active = active ?? true;
      }
      if (pushToSection) {
        section.modifiers.push(m);
      }
    }
  }

  // ---- Helpers de navegación ----

  private peekToken(): Token {
    return this.tokens[this.pos].token;
  }

  private currentSpan(): Span {
    return this.tokens[this.pos].span;
  }

  private advance(): void {
    if (this.pos < this.tokens.length - 1) this.pos++;
  }

  private check(expected: Token['type']): boolean {
    return this.peekToken().type === expected;
  }

  private checkKeyword(kw: string): boolean {
    const t = this.peekToken();
    return t.type === 'identifier' && t.value.toLowerCase() === kw.toLowerCase();
  }

  private checkEof(): boolean {
    return this.peekToken().type === 'eof';
  }

  private peekIdentifier(): string | null {
    const t = this.peekToken();
    return t.type === 'identifier' ? t.value : null;
  }

  private expect(expected: Token['type']): void {
    if (this.check(expected)) {
      this.advance();
    } else {
      throw this.errAtCurrent(
        `se esperaba ${expected}, se encontró ${tokenKindName(this.peekToken())}`
      );
    }
  }

  private expectKeyword(kw: string): void {
    if (this.checkKeyword(kw)) {
      this.advance();
    } else {
      throw this.errAtCurrent(`se esperaba '${kw}'`);
    }
  }

  private expectIdentifier(): string {
    const t = this.peekToken();
    if (t.type === 'identifier') {
      this.advance();
      return t.value;
    }
    throw this.errAtCurrent(`se esperaba identificador, se encontró ${tokenKindName(t)}`);
  }

  private expectNumber(): number {
    const t = this.peekToken();
    if (t.type === 'number' || t.type === 'integer') {
      this.advance();
      return t.value;
    }
    throw this.errAtCurrent(`se esperaba número, se encontró ${tokenKindName(t)}`);
  }

  private expectInteger(): number {
    const t = this.peekToken();
    if (t.type === 'integer') {
      this.advance();
      return t.value;
    }
    if (t.type === 'number') {
      this.advance();
      return Math.trunc(t.value);
    }
    throw this.errAtCurrent(`se esperaba entero, se encontró ${tokenKindName(t)}`);
  }

  private expectString(): string {
    const t = this.peekToken();
    if (t.type === 'string') {
      this.advance();
      return t.value;
    }
    throw this.errAtCurrent(`se esperaba string, se encontró ${tokenKindName(t)}`);
  }

  private expectRelationalOp(): RelationalOp {
    const t = this.peekToken();
    let op: RelationalOp;
    switch (t.type) {
      case 'gte':
        op = 'Gte';
        break;
      case 'lte':
        op = 'Lte';
        break;
      case 'gt':
        op = 'Gt';
        break;
      case 'lt':
        op = 'Lt';
        break;
      case 'eq':
        op = 'Eq';
        break;
      case 'neq':
        op = 'Neq';
        break;
      default:
        throw this.errAtCurrent(
          `se esperaba operador relacional, se encontró ${tokenKindName(t)}`
        );
    }
    this.advance();
    return op;
  }

  private consumeOptional(expected: Token['type']): boolean {
    if (this.check(expected)) {
      this.advance();
      return true;
    }
    return false;
  }

  private skipNewlines(): void {
    while (this.check('newline') || this.check('comment')) {
      this.advance();
    }
  }

  // ---- Navegación Fractal (v3.2.a) ----

  private parseSignedNumber(): number {
    const sign = this.consumeOptional('minus') ? -1.0 : 1.0;
    return sign * this.expectNumber();
  }

  private isNodoTopLevelBoundary(): boolean {
    const ident = this.peekIdentifier();
    if (ident !== null) {
      const up = ident.toUpperCase();
      if (
        up === 'RIMA' ||
        up === 'VERSION' ||
        up === 'AUTOR' ||
        up === 'HASH' ||
        up === 'FIRMA' ||
        up === 'MANIFIESTO' ||
        up === 'INDICE' ||
        up === 'HISTORIAL' ||
        up === 'SEED' ||
        up === 'TELEMETRIA' ||
        up === 'TELEMETRÍA' ||
        up === 'RECURSOS' ||
        up === 'COMPOSICION' ||
        up === 'MODULOS' ||
        up === 'MODULO' ||
        up === 'LLAMAR' ||
        up === 'INVARIANT' ||
        up === 'FRECUENCIAS' ||
        up === 'TOPOLOGICOS' ||
        up === 'REFERENCIA' ||
        up === 'SNAPSHOT' ||
        up === 'CAUSAL' ||
        up === 'ORDEN' ||
        up === 'RESONANCIA' ||
        up === 'TRAYECTORIA' ||
        up === 'ARMONICOS' ||
        up === 'RESIDUO' ||
        up === 'NODO' ||
        up === 'PESOS'
      ) {
        return true;
      }
      if (up === 'UI' && this.tokens[this.pos + 1]?.token.type === 'colon') {
        return true;
      }
    }
    return (
      this.peekWindRoseSlot() !== null ||
      (this.check('glyphMap') && this.peekWindRoseSlotAt(1) !== null)
    );
  }

  private parseNodoStringOrIdent(): string {
    const t = this.peekToken();
    if (t.type === 'string' || t.type === 'identifier') {
      this.advance();
      return t.value;
    }
    throw this.errAtCurrent(
      `se esperaba string o identificador en NODO, se encontró ${tokenKindName(t)}`
    );
  }

  private parseNodoPosition(): NavPosition {
    if (this.check('colon')) {
      this.advance();
    }
    this.expect('openBracket');
    const x = this.parseSignedNumber();
    this.expect('comma');
    const y = this.parseSignedNumber();
    const zoom = this.consumeOptional('comma') ? this.parseSignedNumber() : 0.0;
    this.expect('closeBracket');
    return { x, y, zoom };
  }

  private parseNodoContent(): NavContent {
    if (this.check('colon')) {
      this.advance();
    }
    const kind = this.expectIdentifier();
    switch (kind.toLowerCase()) {
      case 'texto':
      case 'text': {
        this.expect('openBracket');
        const value = this.expectString();
        this.expect('closeBracket');
        return { kind: 'Texto', value };
      }
      case 'residuo': {
        this.expect('openBracket');
        const id = this.parseNodoStringOrIdent();
        this.expect('closeBracket');
        return { kind: 'Residuo', id };
      }
      case 'modulo':
      case 'módulo': {
        this.expect('openBracket');
        const id = this.parseNodoStringOrIdent();
        this.expect('closeBracket');
        return { kind: 'Modulo', id };
      }
      case 'vacio':
      case 'vacío':
      case 'empty': {
        if (this.consumeOptional('openBracket')) {
          this.expect('closeBracket');
        }
        return { kind: 'Vacio' };
      }
      default:
        throw this.errAtCurrent(
          `tipo de Contenido inválido en NODO: '${kind}' (esperado Texto, Residuo, Modulo o Vacio)`
        );
    }
  }

  private parseNodo(start: Span): Statement {
    this.expectKeyword('NODO');
    this.expect('colon');
    const id = this.parseNodoStringOrIdent();
    const node = createEmptyNavNode(id);

    while (true) {
      while (this.check('newline') || this.check('bar') || this.check('comment')) {
        this.advance();
      }
      if (this.consumeOptional('semicolon')) {
        break;
      }
      if (this.checkEof() || this.isNodoTopLevelBoundary()) {
        break;
      }

      const field = this.expectIdentifier();
      switch (field.toLowerCase()) {
        case 'padre':
        case 'parent': {
          let val: string;
          if (this.check('colon')) {
            this.advance();
            val = this.parseNodoStringOrIdent();
          } else {
            this.expect('openBracket');
            val = this.parseNodoStringOrIdent();
            this.expect('closeBracket');
          }
          if (val.trim().length > 0) {
            node.padre = val;
          }
          break;
        }
        case 'posicion':
        case 'posición':
        case 'position':
          node.posicion = this.parseNodoPosition();
          break;
        case 'icono':
        case 'icon': {
          if (this.check('colon')) {
            this.advance();
            node.icono = this.parseNodoStringOrIdent();
          } else {
            this.expect('openBracket');
            node.icono = this.parseNodoStringOrIdent();
            this.expect('closeBracket');
          }
          break;
        }
        case 'descripcion':
        case 'descripción':
        case 'description': {
          if (this.check('colon')) {
            this.advance();
            node.descripcion = this.expectString();
          } else {
            this.expect('openBracket');
            node.descripcion = this.expectString();
            this.expect('closeBracket');
          }
          break;
        }
        case 'contenido':
        case 'content':
          node.contenido = this.parseNodoContent();
          break;
        case 'hijos':
        case 'children': {
          if (this.check('colon')) {
            this.advance();
          }
          this.expect('openBracket');
          while (!this.check('closeBracket') && !this.checkEof()) {
            const childId = this.parseNodoStringOrIdent();
            if (!node.hijos.includes(childId)) {
              node.hijos.push(childId);
            }
            if (!this.consumeOptional('comma')) {
              break;
            }
          }
          this.expect('closeBracket');
          break;
        }
        case 'editable': {
          let raw: string;
          if (this.check('colon')) {
            this.advance();
            raw = this.parseNodoStringOrIdent();
          } else {
            this.expect('openBracket');
            raw = this.parseNodoStringOrIdent();
            this.expect('closeBracket');
          }
          const lower = raw.toLowerCase();
          if (lower === 'true' || lower === 'si' || lower === 'sí' || lower === '1') {
            node.editable = true;
          } else if (lower === 'false' || lower === 'no' || lower === '0') {
            node.editable = false;
          } else {
            throw this.errAtCurrent(
              `valor inválido para Editable en NODO: '${raw}' (esperado true o false)`
            );
          }
          break;
        }
        default:
          throw this.errAtCurrent(`campo desconocido en NODO '${node.id}': '${field}'`);
      }
    }

    return spanned<StatementKind>({ kind: 'Nodo', node }, start);
  }

  private errAtCurrent(msg: string): ParseError {
    return new ParseError(msg, this.currentSpan());
  }
}

// ============================================================================
// HELPERS
// ============================================================================

function isV2Kind(kind: StatementKind): boolean {
  switch (kind.kind) {
    case 'HeaderField':
    case 'Firma':
    case 'Manifiesto':
    case 'Index':
    case 'Historial':
    case 'Seed':
    case 'Telemetria':
    case 'Recursos':
    case 'Composicion':
    case 'Modulos':
    case 'ModuleCall':
    case 'Invariant':
    case 'Frequencies':
    case 'Topology':
    case 'Referencia':
    case 'Snapshot':
    case 'CausalNode':
    case 'CausalOrder':
    case 'Resonance':
    case 'Trajectory':
    case 'Harmonics':
    case 'Residue':
    case 'Weights':
    case 'UiSection':
    case 'Nodo':
      return true;
    default:
      return false;
  }
}

// Facade
export function parse(input: string): Rima {
  return ParserV2.parse(input);
}
