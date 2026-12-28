/**
 * Todo reconhecimento facial vira uma linha em `rh.reconhecimentos_faciais`, gravada pelo papel real do
 * coletor (transação somente leitura por padrão, só INSERT nesta tabela). Banco arp e app reais
 * (Testcontainers) e o stub HTTP da engine.
 */
import { startArpTestDatabase, type ArpTestDatabase } from '@genus/db-arp';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAppTestDatabase, seedDevice, type AppTestDatabase } from './support/app-db';
import { startEngineStub, type EngineStub } from './support/engine-stub';
import { closedPortUrl, createTestApp, ENGINE_API_KEY, MASTER_KEY, multipartBody, postPunch, type TestApp } from './support/harness';

const KEY = 'gk_' + 'd'.repeat(40);

let arp: ArpTestDatabase;
let app: AppTestDatabase;
let owner: pg.Pool;
let stub: EngineStub;
let t: TestApp | undefined;

beforeAll(async () => {
  arp = await startArpTestDatabase();
  app = await createAppTestDatabase(arp);
  owner = new pg.Pool({ connectionString: arp.ownerUrl, max: 2 });
  stub = await startEngineStub({ apiKey: ENGINE_API_KEY, masterKeyHex: MASTER_KEY });
}, 120_000);

afterAll(async () => {
  await stub.close();
  await owner.end();
  await app.stop();
  await arp.stop();
});

beforeEach(async () => {
  await owner.query('DELETE FROM entradas');
  await app.admin.query('TRUNCATE rh.aparelhos, rh.reconhecimentos_faciais');
  stub.resetCalls();
  stub.setBehavior({ status: 'identified' });
  stub.setDelay(0);
  stub.setHealth('ok');
});

afterEach(async () => {
  await t?.close();
  t = undefined;
});

async function start(env: Record<string, string> = {}, engineUrl = stub.url): Promise<TestApp> {
  t = await createTestApp({ collectorUrl: arp.collectorUrl, engineUrl, env: { APP_READONLY_DATABASE_URL: app.readerUrl, ...env } });
  return t;
}

const logs = async () => (await app.admin.query('SELECT * FROM rh.reconhecimentos_faciais ORDER BY id')).rows;

describe('log de reconhecimento', () => {
  it('batida identificada: colaborador, notas, candidatos, cache e a duração de cada etapa', async () => {
    const a = await start();
    const res = await postPunch(a, { deviceSequence: 1 });
    expect(res.statusCode).toBe(200);
    const [row, ...rest] = await logs();
    expect(rest).toHaveLength(0);
    expect(row).toMatchObject({
      conta_id: '1',
      estabelecimento_id: '10',
      aparelho_id: '100',
      sequencia_aparelho: '1',
      origem: 'coletor',
      resultado: 'identificado',
      eh_batida_registrada: true,
      quantidade_candidatos: 20,
      quantidade_cache_acertos: 0,
      quantidade_cache_faltas: 20,
      engine_status_http: 200,
      nome_erro: null,
    });
    expect(row.id_publico).toBe(res.json().data.receiptId);
    expect(row.colaborador_id).not.toBeNull();
    expect(row.nota_reconhecimento).toBeCloseTo(0.91, 5);
    expect(row.nota_vivacidade).toBeCloseTo(0.97, 5);
    expect(row.distancia_melhor).toBeCloseTo(0.3, 5);
    expect(row.imagem_tamanho_bytes).toBeGreaterThan(0);
    expect(row.milissegundos_deteccao).toBeCloseTo(27.1, 3);
    expect(row.milissegundos_vivacidade).toBeCloseTo(11.3, 3);
    expect(row.milissegundos_descriptografia).toBeCloseTo(1.2, 3);
    expect(row.milissegundos_comparacao).toBeCloseTo(0.3, 3);
    expect(row.milissegundos_engine).toBe(49);
    for (const column of ['total', 'validacao', 'candidatos', 'fila_engine', 'ida_volta_engine', 'gravacao']) {
      expect(row[`milissegundos_${column}`], column).not.toBeNull();
    }
    expect(row.etapas_engine).toMatchObject({ total_ms: 49.1 });
  });

  it('batida pelo totem: origem totem e o limiar do aparelho', async () => {
    const deviceId = await seedDevice(app, { tenantId: 1, establishmentId: 10, key: KEY, liveness: 0.7 });
    const a = await start();
    const { payload, headers } = await multipartBody({ deviceSequence: 1 });
    await a.app.inject({ method: 'POST', url: '/coletor/totem/batidas', payload, headers: { ...headers, 'x-device-key': KEY } });
    const [row] = await logs();
    expect(row.origem).toBe('totem');
    expect(Number(row.aparelho_id)).toBe(deviceId);
    expect(row.limiar_vivacidade).toBeCloseTo(0.7, 5);
    expect(row.limiar_reconhecimento).toBeNull();
  });

  it.each([
    ['face_not_recognized', 'nao_reconhecido'],
    ['liveness_failed', 'vivacidade_reprovada'],
    ['no_face_detected', 'sem_rosto'],
    ['multiple_faces_detected', 'varios_rostos'],
  ] as const)('engine responde %s: grava %s, sem batida', async (status, resultado) => {
    stub.setBehavior({ status });
    const a = await start();
    await postPunch(a, { deviceSequence: 1 });
    const [row] = await logs();
    expect(row).toMatchObject({ resultado, eh_batida_registrada: false, colaborador_id: null, engine_status_http: 200 });
    expect(row.milissegundos_deteccao).not.toBeNull();
    if (status === 'liveness_failed') expect(row.nota_vivacidade).toBeCloseTo(0.12, 5);
  });

  it('engine fora do ar, degradada ou com erro 500: grava assim mesmo', async () => {
    const down = await start({}, await closedPortUrl());
    await postPunch(down, { deviceSequence: 1 });
    await down.close();
    stub.setBehavior({ httpStatus: 500 });
    const failing = await start();
    await postPunch(failing, { deviceSequence: 2 });
    await failing.close();
    stub.setHealth('degraded');
    await postPunch(await start(), { deviceSequence: 3 });
    expect((await logs()).map((r) => [r.resultado, r.engine_status_http])).toEqual([
      ['engine_indisponivel', null],
      ['engine_indisponivel', 500],
      ['engine_degradada', null],
    ]);
  });

  it('falha de integridade (InvalidTag): 500 na batida e a linha fica como erro_integridade', async () => {
    stub.setBehavior({ httpStatus: 422 });
    const a = await start();
    const res = await postPunch(a, { deviceSequence: 1 });
    expect(res.statusCode).toBe(500);
    const [row] = await logs();
    expect(row).toMatchObject({ resultado: 'erro_integridade', nome_erro: 'EngineIntegrityError', eh_batida_registrada: false });
    expect(row.milissegundos_ida_volta_engine).not.toBeNull();
  });

  it('reenvio da mesma sequência não é um novo reconhecimento: continua uma linha', async () => {
    const a = await start();
    await postPunch(a, { deviceSequence: 1 });
    await postPunch(a, { deviceSequence: 1 });
    expect(await logs()).toHaveLength(1);
  });

  it('falha ao gravar o log não bloqueia a batida e a linha vai para o log do processo', async () => {
    const a = await start();
    await app.admin.query('REVOKE INSERT ON rh.reconhecimentos_faciais FROM genus_coletor_leitura');
    try {
      const res = await postPunch(a, { deviceSequence: 1 });
      expect(res.statusCode).toBe(200);
      expect(res.json().data.outcome).toBe('registered');
      const failure = a.log.records().find((r) => r.event === 'recognition_log_failed');
      expect(failure).toMatchObject({ record: { resultado: 'identificado', aparelho_id: 100 } });
    } finally {
      await app.admin.query('GRANT INSERT ON rh.reconhecimentos_faciais TO genus_coletor_leitura');
    }
  });

  it('o papel do coletor não lê, não altera e não apaga o log', async () => {
    const reader = new pg.Client({ connectionString: app.readerUrl, options: '-c default_transaction_read_only=off' });
    await reader.connect();
    try {
      for (const sql of [
        'SELECT * FROM rh.reconhecimentos_faciais',
        "UPDATE rh.reconhecimentos_faciais SET resultado = 'erro'",
        'DELETE FROM rh.reconhecimentos_faciais',
      ]) {
        await expect(reader.query(sql), sql).rejects.toMatchObject({ code: '42501' });
      }
    } finally {
      await reader.end();
    }
  });
});
