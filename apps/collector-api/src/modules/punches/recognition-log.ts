/**
 * Log de TODO reconhecimento facial: uma linha em `rh.reconhecimentos_faciais` (banco `app`, só INSERT)
 * com resultado, notas e a duração de cada etapa. Contrato: docs/SPEC-log-reconhecimento.md.
 *
 * Gravar nunca bloqueia a marcação (Portaria 671): `record` tem prazo curto e não lança. Se o banco
 * recusar, a linha inteira vai para o log do processo (`recognition_log_failed`), de onde dá para
 * recuperar. Nada de CPF, nome, imagem ou embedding.
 */
import type { DeviceContext, FallbackReason, Logger, PunchTimings, RecognizeResult } from '@genus/shared';
import type { Pool } from 'pg';

export type RecognitionOrigin = 'totem' | 'coletor';

export type RecognitionOutcome =
  | 'identificado'
  | 'nao_reconhecido'
  | 'vivacidade_reprovada'
  | 'sem_rosto'
  | 'varios_rostos'
  | 'sem_candidatos'
  | 'candidatos_demais'
  | 'engine_indisponivel'
  | 'engine_degradada'
  | 'erro_integridade'
  | 'erro';

const FALLBACK_OUTCOME: Record<FallbackReason, RecognitionOutcome> = {
  not_recognized: 'nao_reconhecido',
  liveness_failed: 'vivacidade_reprovada',
  no_face: 'sem_rosto',
  multiple_faces: 'varios_rostos',
  too_many_candidates: 'candidatos_demais',
  engine_unavailable: 'engine_indisponivel',
  engine_degraded: 'engine_degradada',
};

export const outcomeOfFallback = (reason: FallbackReason): RecognitionOutcome => FALLBACK_OUTCOME[reason];

/** Coluna do banco → valor. A ordem das chaves é a ordem do INSERT. */
export type RecognitionRecord = Record<string, string | number | boolean | Date | null>;

export interface RecognitionRecordInput {
  ctx: DeviceContext;
  publicId: string;
  deviceSequence: number;
  origin: RecognitionOrigin;
  performedAt: Date;
  outcome: RecognitionOutcome;
  employeeId: number | null;
  isPunchRecorded: boolean;
  candidateCount: number;
  imageSizeBytes: number;
  timings: PunchTimings;
  /** `null` quando a engine não foi chamada ou lançou. */
  recognized: RecognizeResult | null;
  errorName: string | null;
}

export function buildRecognitionRecord(i: RecognitionRecordInput): RecognitionRecord {
  const details = i.recognized?.details;
  const timing = i.recognized?.timing;
  const stages = i.timings.engineStages;
  const stage = (key: string): number | null => stages?.[key] ?? null;
  return {
    conta_id: i.ctx.tenantId,
    id_publico: i.publicId,
    estabelecimento_id: i.ctx.establishmentId,
    aparelho_id: i.ctx.deviceId,
    sequencia_aparelho: i.deviceSequence,
    origem: i.origin,
    realizado_em: i.performedAt,
    resultado: i.outcome,
    colaborador_id: i.employeeId,
    eh_batida_registrada: i.isPunchRecorded,
    quantidade_candidatos: i.candidateCount,
    quantidade_cache_acertos: stage('candidates_cache_hits'),
    quantidade_cache_faltas: stage('candidates_cache_misses'),
    imagem_tamanho_bytes: i.imageSizeBytes,
    nota_reconhecimento: details?.recognitionScore ?? null,
    nota_vivacidade: details?.livenessScore ?? null,
    nota_vivacidade_v1: details?.livenessV1Score ?? null,
    nota_vivacidade_v2: details?.livenessV2Score ?? null,
    nota_deteccao: details?.detectionScore ?? null,
    distancia_melhor: details?.bestDistance ?? null,
    saturacao_media: details?.saturationMean ?? null,
    saturacao_desvio: details?.saturationStd ?? null,
    limiar_reconhecimento: i.ctx.recognitionThreshold ?? null,
    limiar_vivacidade: i.ctx.livenessThreshold ?? null,
    milissegundos_total: i.timings.total,
    milissegundos_validacao: i.timings.validate,
    milissegundos_candidatos: i.timings.candidates,
    milissegundos_fila_engine: timing?.queueMs ?? null,
    milissegundos_ida_volta_engine: i.timings.engineRoundTrip,
    milissegundos_engine: i.timings.engineProcessing,
    milissegundos_gravacao: i.timings.dbInsert,
    milissegundos_dek: stage('dek_ms'),
    milissegundos_leitura_candidatos: stage('candidates_parse_ms'),
    milissegundos_decodificacao_imagem: stage('image_decode_ms'),
    milissegundos_deteccao: stage('detection_ms'),
    milissegundos_vivacidade: stage('liveness_ms'),
    milissegundos_hsv: stage('hsv_ms'),
    milissegundos_embedding: stage('embedding_ms'),
    milissegundos_consulta_cache: stage('candidates_cache_lookup_ms'),
    milissegundos_descriptografia: stage('candidates_decrypt_ms'),
    milissegundos_comparacao: stage('comparison_ms'),
    etapas_engine: stages ? JSON.stringify(stages) : null,
    engine_status_http: details?.httpStatus ?? null,
    nome_erro: i.errorName,
  };
}

export interface RecognitionLog {
  /** Nunca lança. */
  record(record: RecognitionRecord): Promise<void>;
}

const errorOf = (err: unknown) => {
  const code = (err as { code?: unknown } | null)?.code;
  return { name: err instanceof Error ? err.name : 'unknown', code: typeof code === 'string' ? code : null };
};

export class PgRecognitionLog implements RecognitionLog {
  constructor(
    private readonly pool: Pick<Pool, 'query'>,
    private readonly logger: Logger,
  ) {}

  async record(record: RecognitionRecord): Promise<void> {
    // Os nomes vêm de `buildRecognitionRecord` (fixos no código); só os valores são parâmetros.
    const columns = Object.keys(record);
    const params = columns.map((_, i) => `$${i + 1}`).join(', ');
    try {
      await this.pool.query(`INSERT INTO rh.reconhecimentos_faciais (${columns.join(', ')}) VALUES (${params})`, Object.values(record));
    } catch (err) {
      this.logger.error(
        { event: 'recognition_log_failed', record, err: errorOf(err) },
        'reconhecimento: falha ao gravar o log; a linha segue aqui',
      );
    }
  }
}

/** Sem banco `app` configurado (só dev com candidatos fictícios): a linha fica no log do processo. */
export class LoggerOnlyRecognitionLog implements RecognitionLog {
  constructor(private readonly logger: Logger) {}

  async record(record: RecognitionRecord): Promise<void> {
    this.logger.warn({ event: 'recognition_log_not_persisted', record }, 'reconhecimento: sem banco app; linha só no log');
  }
}
