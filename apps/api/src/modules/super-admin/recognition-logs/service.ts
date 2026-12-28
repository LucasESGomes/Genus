/**
 * Reconhecimento facial entre contas, de duas fontes: batidas de `arp.entradas` (summary, series, devices)
 * e o log de cada tentativa, `rh.reconhecimentos_faciais` (tempos, falhas, performance, attempts).
 *
 * Cache em memória de 60 s nas agregações (varrem a janela inteira); a lista de tentativas não tem cache.
 * A leitura é auditada a CADA requisição (`leitura_sensivel`), mesmo quando vem do cache.
 */
import type { Clock } from '@genus/shared';
import { inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { devices } from '../../../db/schema';
import type { RequestContext } from '../../../plugins/request-context';
import { recordAudit } from '../../audit/audit';
import { auditTenantId } from '../audit-tenant';
import type {
  RecognitionAttemptDto,
  recognitionAttemptsQuery,
  recognitionDevicesResponse,
  recognitionPerformanceDto,
  recognitionPerformanceQuery,
  recognitionQuery,
  recognitionSeriesQuery,
  recognitionSeriesResponse,
  recognitionSummaryDto,
  StatsWindow,
} from '../contract';
import type { ArpScope, SuperAdminDeps } from '../deps';
import { CANDIDATE_RANGES, RecognitionLogRepository, STAGES, type LatencyStat, type LogScope } from './repository';

type Query = z.infer<typeof recognitionQuery>;
type SeriesQuery = z.infer<typeof recognitionSeriesQuery>;
type SummaryDto = z.infer<typeof recognitionSummaryDto>;
type SeriesDto = z.infer<typeof recognitionSeriesResponse>['data'];
type DevicesDto = z.infer<typeof recognitionDevicesResponse>['data'];
type PerformanceQuery = z.infer<typeof recognitionPerformanceQuery>;
type AttemptsQuery = z.infer<typeof recognitionAttemptsQuery>;
type PerformanceDto = z.infer<typeof recognitionPerformanceDto>;
type LogRow = Awaited<ReturnType<RecognitionLogRepository['list']>>['rows'][number];

export const RECOGNITION_CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 200;
const WINDOW_MS: Record<StatsWindow, number> = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000 };

/** Notas com 4 casas decimais. */
const round4 = (v: number | null): number | null => (v === null ? null : Math.round(v * 10_000) / 10_000);
/** Milissegundos e microssegundos com 2 casas. */
const round2 = (v: number | null): number | null => (v === null ? null : Math.round(v * 100) / 100);

const roundStat = (s: LatencyStat): LatencyStat => ({
  count: s.count,
  avgMs: round2(s.avgMs),
  p50Ms: round2(s.p50Ms),
  p95Ms: round2(s.p95Ms),
  maxMs: round2(s.maxMs),
});

/** µs por embedding decifrado; `null` se a engine não decifrou ninguém. */
const microsPer = (decryptMs: number | null, decrypted: number | null): number | null =>
  decryptMs === null || !decrypted ? null : round2((decryptMs * 1000) / decrypted);

function toAttempt({ log, tenantName, establishmentName, deviceName, employeeName }: LogRow): RecognitionAttemptDto {
  const stageMs = {
    total: log.totalMs,
    validation: log.validationMs,
    candidates: log.candidatesMs,
    engineQueue: log.engineQueueMs,
    engineRoundTrip: log.engineRoundTripMs,
    engine: log.engineProcessingMs,
    dek: log.dekMs,
    candidatesParse: log.candidatesParseMs,
    imageDecode: log.imageDecodeMs,
    detection: log.detectionMs,
    liveness: log.livenessMs,
    hsv: log.hsvMs,
    embedding: log.embeddingMs,
    cacheLookup: log.cacheLookupMs,
    decrypt: log.decryptMs,
    comparison: log.comparisonMs,
    dbInsert: log.dbInsertMs,
  };
  return {
    id: log.id,
    traceId: log.publicId,
    tenantId: log.tenantId!,
    tenantName,
    establishmentId: log.establishmentId!,
    establishmentName,
    deviceId: log.deviceId!,
    deviceName,
    deviceSequence: log.deviceSequence,
    origin: log.origin as RecognitionAttemptDto['origin'],
    performedAt: log.performedAt.toISOString(),
    outcome: log.outcome as RecognitionAttemptDto['outcome'],
    employeeId: log.employeeId,
    employeeName,
    isPunchRecorded: log.isPunchRecorded,
    candidateCount: log.candidateCount,
    cacheHitCount: log.cacheHitCount,
    cacheMissCount: log.cacheMissCount,
    imageSizeBytes: log.imageSizeBytes,
    scores: {
      recognition: round4(log.recognitionScore),
      liveness: round4(log.livenessScore),
      livenessV1: round4(log.livenessV1Score),
      livenessV2: round4(log.livenessV2Score),
      detection: round4(log.detectionScore),
      bestDistance: round4(log.bestDistance),
      saturationMean: round2(log.saturationMean),
      saturationStd: round2(log.saturationStd),
      recognitionThreshold: round4(log.recognitionThreshold),
      livenessThreshold: round4(log.livenessThreshold),
    },
    totalMs: round2(log.totalMs)!,
    stages: STAGES.map((stage) => ({ stage, ms: round2(stageMs[stage]) })),
    decryptMicrosPerEmbedding: microsPer(log.decryptMs, log.cacheMissCount),
    engineStages: log.engineStages,
    engineHttpStatus: log.engineHttpStatus,
    errorName: log.errorName,
  };
}

export class RecognitionService {
  private readonly cache = new Map<string, { expiresAt: number; value: unknown }>();
  private readonly clock: Clock;
  private readonly logs: RecognitionLogRepository;

  constructor(private readonly d: Pick<SuperAdminDeps, 'db' | 'clock' | 'recognition'>) {
    this.clock = d.clock;
    this.logs = new RecognitionLogRepository(d.db);
  }

  private logScope(q: PerformanceQuery): LogScope {
    const { tenantId, ...scope } = this.scope(q);
    return { ...scope, tenantId: tenantId ?? undefined, outcome: q.outcome };
  }

  async performance(ctx: RequestContext, q: PerformanceQuery): Promise<PerformanceDto> {
    const value = await this.cached(`performance:${JSON.stringify(q)}`, async (): Promise<PerformanceDto> => {
      const scope = this.logScope(q);
      const [stats, outcomes, ranges] = await Promise.all([this.logs.stages(scope), this.logs.outcomes(scope), this.logs.candidateRanges(scope)]);
      const total = outcomes.reduce((sum, o) => sum + o.count, 0);
      const identified = outcomes.find((o) => o.outcome === 'identificado')?.count ?? 0;
      return {
        window: q.window,
        from: scope.from.toISOString(),
        to: scope.to.toISOString(),
        total,
        identified,
        identifiedRate: total === 0 ? null : round4(identified / total),
        outcomes: outcomes as PerformanceDto['outcomes'],
        identifiedTotal: roundStat(stats.identifiedTotal),
        stages: STAGES.map((stage) => ({ stage, ...roundStat(stats.stages[stage]) })),
        candidateRanges: ranges.map((x) => ({
          range: CANDIDATE_RANGES[x.rangeIndex]!.range,
          count: x.count,
          avgCandidates: round2(x.avgCandidates),
          avgTotalMs: round2(x.avgTotalMs),
          p95TotalMs: round2(x.p95TotalMs),
          avgEngineMs: round2(x.avgEngineMs),
          cacheHits: x.cacheHits,
          cacheMisses: x.cacheMisses,
          decryptSamples: x.decryptSamples,
          avgDecryptMs: round2(x.avgDecryptMs),
          decryptMicrosPerEmbedding: microsPer(x.decryptMsSum, x.decryptedCount),
          avgComparisonMs: round2(x.avgComparisonMs),
        })),
      };
    });
    await this.audit(ctx, 'performance', q, { outcome: q.outcome });
    return value;
  }

  async attempts(ctx: RequestContext, q: AttemptsQuery): Promise<{ data: RecognitionAttemptDto[]; meta: { page: number; pageSize: number; total: number } }> {
    const { rows, total } = await this.logs.list(this.logScope(q), q);
    // Traz nome de colaborador: cada leitura fica na trilha, com os filtros e a página.
    await this.audit(ctx, 'attempts', q, { outcome: q.outcome, page: q.page, pageSize: q.pageSize });
    return { data: rows.map(toAttempt), meta: { page: q.page, pageSize: q.pageSize, total } };
  }

  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const now = this.clock.now().getTime();
    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > now) return hit.value as T;
    const value = await load();
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      for (const [k, v] of this.cache) if (v.expiresAt <= now) this.cache.delete(k);
      if (this.cache.size >= MAX_CACHE_ENTRIES) this.cache.clear();
    }
    this.cache.set(key, { expiresAt: now + RECOGNITION_CACHE_TTL_MS, value });
    return value;
  }

  private scope(q: Query): ArpScope {
    const to = this.clock.now();
    return { tenantId: q.tenantId ?? null, establishmentId: q.establishmentId, deviceId: q.deviceId, from: new Date(to.getTime() - WINDOW_MS[q.window]), to };
  }

  private async audit(ctx: RequestContext, view: string, q: Query, extra: Record<string, unknown> = {}): Promise<void> {
    return recordAudit(this.d.db, this.clock, {
      tenantId: await auditTenantId(this.d.db, q.tenantId),
      userId: ctx.userId,
      // A lista por tentativa traz pessoa identificada: entidade própria na trilha.
      entity: view === 'attempts' ? 'facial_recognitions' : 'recognition_stats',
      entityId: q.tenantId ?? 0,
      action: 'leitura_sensivel',
      after: { view, window: q.window, tenantId: q.tenantId, establishmentId: q.establishmentId, deviceId: q.deviceId, ...extra },
    });
  }

  async summary(ctx: RequestContext, q: Query): Promise<SummaryDto> {
    const value = await this.cached(`summary:${JSON.stringify(q)}`, async (): Promise<SummaryDto> => {
      const scope = this.scope(q);
      const logScope = this.logScope(q);
      const [r, stats, outcomes] = await Promise.all([this.d.recognition.summary(scope), this.logs.stages(logScope), this.logs.outcomes(logScope)]);
      const hasLogs = outcomes.length > 0;
      const countOf = (o: string) => (hasLogs ? (outcomes.find((x) => x.outcome === o)?.count ?? 0) : null);
      return {
        window: q.window,
        from: scope.from.toISOString(),
        to: scope.to.toISOString(),
        punches: r.punches,
        byStatus: { pendente: r.pendente, processado: r.processado, falhou: r.falhou },
        divergentClock: r.divergentClock,
        recognitionScore: { avg: round4(r.recognitionAvg), p50: round4(r.recognitionP50), p05: round4(r.recognitionP05) },
        livenessScore: { avg: round4(r.livenessAvg), p50: round4(r.livenessP50), p05: round4(r.livenessP05) },
        livenessHistogram: r.livenessHistogram,
        notRecognized: countOf('nao_reconhecido'),
        livenessFailed: countOf('vivacidade_reprovada'),
        latencyP50Ms: round2(stats.stages.total.p50Ms),
        latencyP95Ms: round2(stats.stages.total.p95Ms),
      };
    });
    await this.audit(ctx, 'summary', q);
    return value;
  }

  async series(ctx: RequestContext, q: SeriesQuery): Promise<SeriesDto> {
    const value = await this.cached(`series:${JSON.stringify(q)}`, async (): Promise<SeriesDto> => {
      const rows = await this.d.recognition.series(this.scope(q), q.bucket);
      return rows.map((r) => ({
        bucketStart: r.bucketStart.toISOString(),
        punches: r.punches,
        failed: r.failed,
        avgRecognitionScore: round4(r.avgRecognitionScore),
        avgLivenessScore: round4(r.avgLivenessScore),
      }));
    });
    await this.audit(ctx, 'series', q, { bucket: q.bucket });
    return value;
  }

  async devices(ctx: RequestContext, q: Query): Promise<DevicesDto> {
    const value = await this.cached(`devices:${JSON.stringify(q)}`, async (): Promise<DevicesDto> => {
      const rows = await this.d.recognition.devices(this.scope(q));
      const ids = [...new Set(rows.map((r) => r.deviceId))];
      const names = new Map<number, string>();
      if (ids.length > 0) {
        for (const d of await this.d.db.select({ id: devices.id, name: devices.name }).from(devices).where(inArray(devices.id, ids))) names.set(d.id, d.name);
      }
      return rows.map((r) => ({
        tenantId: r.tenantId,
        establishmentId: r.establishmentId,
        deviceId: r.deviceId,
        deviceName: names.get(r.deviceId) ?? null,
        punches: r.punches,
        failed: r.failed,
        divergentClock: r.divergentClock,
        avgRecognitionScore: round4(r.avgRecognitionScore),
        avgLivenessScore: round4(r.avgLivenessScore),
        lastPunchAt: r.lastPunchAt?.toISOString() ?? null,
      }));
    });
    await this.audit(ctx, 'devices', q);
    return value;
  }
}
