/**
 * Super admin: o log de cada reconhecimento (`rh.reconhecimentos_faciais`): velocidade por etapa, custo
 * por quantidade de candidatos e cada tentativa com o colaborador identificado. Postgres real (Testcontainers).
 */
import { randomUUID } from 'node:crypto';
import { FixedClock } from '@genus/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgRecognitionStatsReader } from '../src/arp/recognition-reader';
import { allKeys } from './support/json-keys';
import { PortalHarness, type Org } from './support/portal';

const h = new PortalHarness({ arp: true, gestorEnabled: true });
const BASE = '/portal/super-admin/recognition';
const clock = new FixedClock(new Date());

let app: FastifyInstance;
let org: Org;
let sa: { userId: number; cookie: string };
let deviceId: number;
let employee: { id: number; cpf: string };
let seq = 0;

const hoursAgo = (n: number) => new Date(clock.now().getTime() - n * 3_600_000);

async function insertLog(columns: Record<string, unknown>): Promise<void> {
  seq += 1;
  const row = {
    conta_id: org.tenantId,
    id_publico: randomUUID(),
    estabelecimento_id: org.establishmentId,
    aparelho_id: deviceId,
    sequencia_aparelho: seq,
    origem: 'totem',
    realizado_em: hoursAgo(1),
    resultado: 'identificado',
    imagem_tamanho_bytes: 60_000,
    milissegundos_total: 100,
    ...columns,
  };
  const names = Object.keys(row);
  await h.one(
    `INSERT INTO rh.reconhecimentos_faciais (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    Object.values(row),
  );
}

beforeAll(async () => {
  await h.start();
  org = await h.createOrg();
  sa = await h.loginAsSuperAdmin();
  employee = await h.createEmployee(org);
  deviceId = await h.id("INSERT INTO rh.aparelhos (conta_id, estabelecimento_id, nome) VALUES ($1, $2, 'Totem Portaria') RETURNING id", [org.tenantId, org.establishmentId]);

  // 5 candidatos, cache frio: 5 decifrados em 0,05 ms.
  await insertLog({
    realizado_em: hoursAgo(3), colaborador_id: employee.id, eh_batida_registrada: true, quantidade_candidatos: 5,
    quantidade_cache_acertos: 0, quantidade_cache_faltas: 5, milissegundos_total: 80, milissegundos_deteccao: 30,
    milissegundos_descriptografia: 0.05, nota_reconhecimento: 0.91, etapas_engine: JSON.stringify({ total_ms: 49.1 }),
  });
  // 200 candidatos, cache frio: 200 decifrados em 2 ms.
  await insertLog({
    realizado_em: hoursAgo(2), colaborador_id: employee.id, eh_batida_registrada: true, quantidade_candidatos: 200,
    quantidade_cache_acertos: 0, quantidade_cache_faltas: 200, milissegundos_total: 120, milissegundos_deteccao: 40,
    milissegundos_descriptografia: 2,
  });
  // 200 candidatos, cache quente: não entra na conta da descriptografia.
  await insertLog({
    realizado_em: hoursAgo(1.5), quantidade_candidatos: 200, quantidade_cache_acertos: 200, quantidade_cache_faltas: 0,
    milissegundos_total: 100, milissegundos_descriptografia: 0.01, resultado: 'nao_reconhecido',
  });
  // Falha antes de decifrar.
  await insertLog({ quantidade_candidatos: 5, milissegundos_total: 60, resultado: 'vivacidade_reprovada' });
  // Fora das 24 h.
  await insertLog({ realizado_em: hoursAgo(48), quantidade_candidatos: 5, milissegundos_total: 9_000 });

  app = await h.newApp({ clock, superAdmin: { recognition: new PgRecognitionStatsReader(h.arpReaderPool()) } });
}, 240_000);
afterAll(async () => {
  await app?.close();
  await h.stop();
});

const get = (url: string) => h.call(sa.cookie, 'GET', `${BASE}${url}`, undefined, app);

describe('GET /recognition/performance', () => {
  it('velocidade média, resultados, etapas e descriptografia por faixa de candidatos', async () => {
    const res = await get('/performance?window=24h');
    expect(res.statusCode).toBe(200);
    const d = res.json().data;
    expect(d).toMatchObject({ total: 4, identified: 2, identifiedRate: 0.5 });
    expect(d.identifiedTotal).toEqual({ count: 2, avgMs: 100, p50Ms: 100, p95Ms: 118, maxMs: 120 });
    const stage = (name: string) => d.stages.find((s: { stage: string }) => s.stage === name);
    expect(stage('total')).toMatchObject({ count: 4, avgMs: 90, maxMs: 120 });
    expect(stage('detection')).toMatchObject({ count: 2, avgMs: 35 });
    expect(stage('hsv')).toMatchObject({ count: 0, avgMs: null });
    expect(d.candidateRanges.map((r: { range: string }) => r.range)).toEqual(['1-10', '101-200']);
    expect(d.candidateRanges[0]).toMatchObject({ count: 2, cacheMisses: 5, decryptSamples: 1, avgDecryptMs: 0.05, decryptMicrosPerEmbedding: 10 });
    expect(d.candidateRanges[1]).toMatchObject({ count: 2, avgCandidates: 200, cacheHits: 200, cacheMisses: 200, decryptSamples: 1, avgDecryptMs: 2, decryptMicrosPerEmbedding: 10 });
  });

  it('filtra por resultado e devolve zeros sem registros', async () => {
    const only = (await get('/performance?window=24h&outcome=identificado')).json().data;
    expect(only).toMatchObject({ total: 2, identifiedRate: 1 });
    const none = (await get('/performance?window=24h&tenantId=999999')).json().data;
    expect(none).toMatchObject({ total: 0, identified: 0, identifiedRate: null, outcomes: [], candidateRanges: [] });
    expect(none.identifiedTotal.avgMs).toBeNull();
  });

  it('o resumo passa a ter falhas e latência vindas do log', async () => {
    const d = (await get(`/summary?window=24h&tenantId=${org.tenantId}`)).json().data;
    expect(d).toMatchObject({ notRecognized: 1, livenessFailed: 1, latencyP50Ms: 90 });
    expect(d.latencyP95Ms).toBeGreaterThan(100);
  });
});

describe('GET /recognition/attempts', () => {
  it('cada tentativa, da mais recente para a mais antiga, com nomes, notas e etapas; sem CPF; auditada', async () => {
    const res = await get('/attempts?window=24h&pageSize=10');
    expect(res.statusCode).toBe(200);
    const { data, meta } = res.json();
    expect(meta).toEqual({ page: 1, pageSize: 10, total: 4 });
    expect(data.map((a: { totalMs: number }) => a.totalMs)).toEqual([60, 100, 120, 80]);
    const first = data[3];
    expect(first).toMatchObject({
      outcome: 'identificado', employeeId: employee.id, employeeName: 'Pessoa Fictícia', deviceName: 'Totem Portaria',
      isPunchRecorded: true, candidateCount: 5, decryptMicrosPerEmbedding: 10, engineStages: { total_ms: 49.1 },
    });
    expect(first.scores.recognition).toBeCloseTo(0.91, 4);
    expect(first.stages.find((s: { stage: string }) => s.stage === 'detection').ms).toBe(30);
    expect(res.body).not.toContain(employee.cpf);
    expect([...allKeys(res.json())].filter((k) => /cpf|token|secret|^embedding/i.test(k))).toEqual([]);
    const audit = await h.one<{ dados_depois: Record<string, unknown> }>(
      "SELECT dados_depois FROM rh.auditorias WHERE entidade = 'facial_recognitions' AND usuario_id = $1 ORDER BY id DESC LIMIT 1",
      [sa.userId],
    );
    expect(audit.dados_depois).toMatchObject({ view: 'attempts', window: '24h', page: 1 });
  });

  it('pagina e filtra por resultado', async () => {
    const page2 = (await get('/attempts?window=24h&pageSize=3&page=2')).json();
    expect(page2.data).toHaveLength(1);
    const failed = (await get('/attempts?window=7d&outcome=vivacidade_reprovada')).json();
    expect(failed.meta.total).toBe(1);
    expect(failed.data[0]).toMatchObject({ employeeId: null, employeeName: null });
    expect((await get('/attempts?outcome=qualquer')).statusCode).toBe(400);
  });
});
