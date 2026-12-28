/**
 * Leitura de `rh.reconhecimentos_faciais` (docs/SPEC-log-reconhecimento.md) para o painel do super_admin,
 * ENTRE contas. Só SELECT; os nomes vêm do cadastro do RH. Nunca seleciona CPF, imagem nem biometria.
 */
import { and, count, desc, eq, gte, lt, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { Database } from '../../../db/client';
import { devices, employees, establishments, facialRecognitions as r, tenants } from '../../../db/schema';

export interface LogScope {
  tenantId?: number | undefined;
  establishmentId?: number | undefined;
  deviceId?: number | undefined;
  outcome?: (typeof r.outcome)['_']['data'] | undefined;
  from: Date;
  to: Date;
}

/** Etapas medidas: chave da api → coluna. A ordem é a do fluxo da batida. */
export const STAGE_COLUMNS = {
  total: r.totalMs,
  validation: r.validationMs,
  candidates: r.candidatesMs,
  engineQueue: r.engineQueueMs,
  engineRoundTrip: r.engineRoundTripMs,
  engine: r.engineProcessingMs,
  dek: r.dekMs,
  candidatesParse: r.candidatesParseMs,
  imageDecode: r.imageDecodeMs,
  detection: r.detectionMs,
  liveness: r.livenessMs,
  hsv: r.hsvMs,
  embedding: r.embeddingMs,
  cacheLookup: r.cacheLookupMs,
  decrypt: r.decryptMs,
  comparison: r.comparisonMs,
  dbInsert: r.dbInsertMs,
} as const;
export type Stage = keyof typeof STAGE_COLUMNS;
export const STAGES = Object.keys(STAGE_COLUMNS) as Stage[];

/** Faixas de quantidade de candidatos, para ver o custo crescer com a galeria. */
export const CANDIDATE_RANGES = [
  { range: '0', min: 0, max: 0 },
  { range: '1-10', min: 1, max: 10 },
  { range: '11-50', min: 11, max: 50 },
  { range: '51-100', min: 51, max: 100 },
  { range: '101-200', min: 101, max: 200 },
  { range: '201+', min: 201, max: null },
] as const;

export interface LatencyStat {
  count: number;
  avgMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  maxMs: number | null;
}

export interface CandidateRangeRow {
  rangeIndex: number;
  count: number;
  avgCandidates: number | null;
  avgTotalMs: number | null;
  p95TotalMs: number | null;
  avgEngineMs: number | null;
  cacheHits: number;
  cacheMisses: number;
  decryptSamples: number;
  avgDecryptMs: number | null;
  decryptMsSum: number | null;
  decryptedCount: number;
  avgComparisonMs: number | null;
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function where(s: LogScope): SQL | undefined {
  return and(
    gte(r.performedAt, s.from),
    lt(r.performedAt, s.to),
    s.tenantId === undefined ? undefined : eq(r.tenantId, s.tenantId),
    s.establishmentId === undefined ? undefined : eq(r.establishmentId, s.establishmentId),
    s.deviceId === undefined ? undefined : eq(r.deviceId, s.deviceId),
    s.outcome === undefined ? undefined : eq(r.outcome, s.outcome),
  );
}

const statSql = (column: AnyColumn, filter: SQL = sql`true`) => ({
  count: sql<number>`count(${column}) filter (where ${filter})`,
  avg: sql<number | null>`avg(${column}) filter (where ${filter})`,
  p50: sql<number | null>`percentile_cont(0.5) within group (order by ${column}) filter (where ${filter})`,
  p95: sql<number | null>`percentile_cont(0.95) within group (order by ${column}) filter (where ${filter})`,
  max: sql<number | null>`max(${column}) filter (where ${filter})`,
});

const toStat = (row: Record<string, unknown>, prefix: string): LatencyStat => ({
  count: Number(row[`${prefix}_count`] ?? 0),
  avgMs: num(row[`${prefix}_avg`]),
  p50Ms: num(row[`${prefix}_p50`]),
  p95Ms: num(row[`${prefix}_p95`]),
  maxMs: num(row[`${prefix}_max`]),
});

export class RecognitionLogRepository {
  constructor(private readonly db: Database) {}

  /** Uma consulta só: todas as etapas, mais o total só das batidas identificadas. */
  async stages(scope: LogScope): Promise<{ stages: Record<Stage, LatencyStat>; identifiedTotal: LatencyStat }> {
    const groups: [string, ReturnType<typeof statSql>][] = [
      ...STAGES.map((stage): [string, ReturnType<typeof statSql>] => [stage, statSql(STAGE_COLUMNS[stage])]),
      ['identifiedTotal', statSql(r.totalMs, sql`${r.outcome} = 'identificado'`)],
    ];
    const fields: Record<string, SQL.Aliased> = {};
    for (const [prefix, stat] of groups) {
      for (const [name, expr] of Object.entries(stat)) fields[`${prefix}_${name}`] = (expr as SQL).as(`${prefix}_${name}`);
    }
    const [row = {}] = (await this.db.select(fields).from(r).where(where(scope))) as Record<string, unknown>[];
    return {
      stages: Object.fromEntries(STAGES.map((s) => [s, toStat(row, s)])) as Record<Stage, LatencyStat>,
      identifiedTotal: toStat(row, 'identifiedTotal'),
    };
  }

  async outcomes(scope: LogScope): Promise<{ outcome: string; count: number }[]> {
    const rows = await this.db.select({ outcome: r.outcome, count: count() }).from(r).where(where(scope)).groupBy(r.outcome);
    return rows.sort((a, b) => b.count - a.count || a.outcome.localeCompare(b.outcome));
  }

  async candidateRanges(scope: LogScope): Promise<CandidateRangeRow[]> {
    // Os limites são constantes do código (sql.raw), nunca entrada do usuário.
    const bounds = CANDIDATE_RANGES.map((c, i) => (c.max === null ? `else ${i}` : `when ${r.candidateCount.name} <= ${c.max} then ${i}`));
    const rangeIndex = sql<number>`case ${sql.raw(bounds.join(' '))} end`;
    // Descriptografia só existe quando a engine teve de decifrar alguém (cache frio).
    const decrypted = sql`${r.cacheMissCount} > 0 and ${r.decryptMs} is not null`;
    const rows = await this.db
      .select({
        rangeIndex: rangeIndex.as('faixa'),
        count: count(),
        avgCandidates: sql<number | null>`avg(${r.candidateCount})`,
        avgTotalMs: sql<number | null>`avg(${r.totalMs})`,
        p95TotalMs: sql<number | null>`percentile_cont(0.95) within group (order by ${r.totalMs})`,
        avgEngineMs: sql<number | null>`avg(${r.engineProcessingMs})`,
        cacheHits: sql<number>`coalesce(sum(${r.cacheHitCount}), 0)`,
        cacheMisses: sql<number>`coalesce(sum(${r.cacheMissCount}), 0)`,
        decryptSamples: sql<number>`count(*) filter (where ${decrypted})`,
        avgDecryptMs: sql<number | null>`avg(${r.decryptMs}) filter (where ${decrypted})`,
        decryptMsSum: sql<number | null>`sum(${r.decryptMs}) filter (where ${decrypted})`,
        decryptedCount: sql<number>`coalesce(sum(${r.cacheMissCount}) filter (where ${decrypted}), 0)`,
        avgComparisonMs: sql<number | null>`avg(${r.comparisonMs})`,
      })
      .from(r)
      .where(where(scope))
      .groupBy(sql`faixa`)
      .orderBy(sql`faixa`);
    return rows.map((x) => ({
      rangeIndex: Number(x.rangeIndex),
      count: Number(x.count),
      avgCandidates: num(x.avgCandidates),
      avgTotalMs: num(x.avgTotalMs),
      p95TotalMs: num(x.p95TotalMs),
      avgEngineMs: num(x.avgEngineMs),
      cacheHits: Number(x.cacheHits),
      cacheMisses: Number(x.cacheMisses),
      decryptSamples: Number(x.decryptSamples),
      avgDecryptMs: num(x.avgDecryptMs),
      decryptMsSum: num(x.decryptMsSum),
      decryptedCount: Number(x.decryptedCount),
      avgComparisonMs: num(x.avgComparisonMs),
    }));
  }

  async list(scope: LogScope, page: { page: number; pageSize: number }) {
    const [rows, [total]] = await Promise.all([
      this.db
        .select({
          log: r,
          tenantName: tenants.name,
          establishmentName: establishments.name,
          deviceName: devices.name,
          employeeName: employees.name,
        })
        .from(r)
        .leftJoin(tenants, eq(tenants.id, r.tenantId))
        .leftJoin(establishments, and(eq(establishments.tenantId, r.tenantId), eq(establishments.id, r.establishmentId)))
        .leftJoin(devices, and(eq(devices.tenantId, r.tenantId), eq(devices.id, r.deviceId)))
        .leftJoin(employees, and(eq(employees.tenantId, r.tenantId), eq(employees.id, r.employeeId)))
        .where(where(scope))
        .orderBy(desc(r.performedAt), desc(r.id))
        .limit(page.pageSize)
        .offset((page.page - 1) * page.pageSize),
      this.db.select({ n: count() }).from(r).where(where(scope)),
    ]);
    return { rows, total: total?.n ?? 0 };
  }
}
