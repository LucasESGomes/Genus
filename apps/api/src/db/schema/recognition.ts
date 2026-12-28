/**
 * Log de TODO reconhecimento facial feito na batida (docs/SPEC-log-reconhecimento.md): resultado, notas
 * e duração de cada etapa. Quem grava é a api do coletor (só INSERT); quem lê é o painel do super_admin.
 * Não é marcação (a marcação é `arp.entradas`) e não guarda imagem, embedding, CPF nem nome.
 *
 * SEM chave estrangeira, de propósito: o log nunca pode falhar por referência (aparelho fixo de dev,
 * colaborador apagado). GRANTs e comentários: migration 0027.
 */
import { sql } from 'drizzle-orm';
import { bigint, boolean, check, index, integer, jsonb, real, smallint, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { id, ref, rh, tenantId } from './rh';

export const RECOGNITION_OUTCOMES = [
  'identificado',
  'nao_reconhecido',
  'vivacidade_reprovada',
  'sem_rosto',
  'varios_rostos',
  'sem_candidatos',
  'candidatos_demais',
  'engine_indisponivel',
  'engine_degradada',
  'erro_integridade',
  'erro',
] as const;

export const RECOGNITION_ORIGINS = ['totem', 'coletor'] as const;

const ms = (name: string) => real(`milissegundos_${name}`);

export const facialRecognitions = rh.table(
  'reconhecimentos_faciais',
  {
    id: id(),
    tenantId: tenantId().notNull(),
    publicId: uuid('id_publico').notNull(),
    establishmentId: ref('estabelecimento_id').notNull(),
    deviceId: ref('aparelho_id').notNull(),
    deviceSequence: bigint('sequencia_aparelho', { mode: 'number' }).notNull(),
    origin: text('origem').notNull(),
    performedAt: timestamp('realizado_em', { withTimezone: true }).notNull(),
    outcome: text('resultado').notNull(),
    employeeId: ref('colaborador_id'),
    isPunchRecorded: boolean('eh_batida_registrada').notNull().default(false),
    candidateCount: integer('quantidade_candidatos').notNull().default(0),
    cacheHitCount: integer('quantidade_cache_acertos'),
    cacheMissCount: integer('quantidade_cache_faltas'),
    imageSizeBytes: integer('imagem_tamanho_bytes').notNull(),
    recognitionScore: real('nota_reconhecimento'),
    livenessScore: real('nota_vivacidade'),
    livenessV1Score: real('nota_vivacidade_v1'),
    livenessV2Score: real('nota_vivacidade_v2'),
    detectionScore: real('nota_deteccao'),
    bestDistance: real('distancia_melhor'),
    saturationMean: real('saturacao_media'),
    saturationStd: real('saturacao_desvio'),
    recognitionThreshold: real('limiar_reconhecimento'),
    livenessThreshold: real('limiar_vivacidade'),
    totalMs: ms('total').notNull(),
    validationMs: ms('validacao'),
    candidatesMs: ms('candidatos'),
    engineQueueMs: ms('fila_engine'),
    engineRoundTripMs: ms('ida_volta_engine'),
    engineProcessingMs: ms('engine'),
    dbInsertMs: ms('gravacao'),
    dekMs: ms('dek'),
    candidatesParseMs: ms('leitura_candidatos'),
    imageDecodeMs: ms('decodificacao_imagem'),
    detectionMs: ms('deteccao'),
    livenessMs: ms('vivacidade'),
    hsvMs: ms('hsv'),
    embeddingMs: ms('embedding'),
    cacheLookupMs: ms('consulta_cache'),
    decryptMs: ms('descriptografia'),
    comparisonMs: ms('comparacao'),
    engineStages: jsonb('etapas_engine').$type<Record<string, number>>(),
    engineHttpStatus: smallint('engine_status_http'),
    errorName: text('nome_erro'),
    createdAt: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_reconhecimentos_faciais_id_publico').on(t.publicId),
    index('idx_reconhecimentos_faciais_realizado_em').on(t.performedAt.desc(), t.id.desc()),
    index('idx_reconhecimentos_faciais_conta').on(t.tenantId, t.performedAt.desc()),
    check(
      'ck_reconhecimentos_faciais_resultado',
      sql`resultado IN ('identificado','nao_reconhecido','vivacidade_reprovada','sem_rosto','varios_rostos','sem_candidatos','candidatos_demais','engine_indisponivel','engine_degradada','erro_integridade','erro')`,
    ),
    check('ck_reconhecimentos_faciais_origem', sql`origem IN ('totem','coletor')`),
  ],
);
