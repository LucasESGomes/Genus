'use client';
/** Velocidade do reconhecimento: resumo, duração de cada etapa e custo por quantidade de candidatos. */
import { Gauge } from '@phosphor-icons/react';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo } from 'react';
import { DataTable } from '@/components/ui/DataTable';
import { QueryView } from '@/components/ui/QueryView';
import { EmptyState, Skeleton } from '@/components/ui/States';
import type { RecognitionCandidateRange, RecognitionPerformance, RecognitionPerformanceQuery } from '@/lib/api/super-admin-contracts';
import { formatNumber } from '@/lib/format';
import { WINDOW_LABEL } from '@/lib/labels/super-admin';
import { useRecognitionPerformance } from './hooks-ops';
import { StatCard } from './parts';
import { formatDecimal, formatMs, formatPercent, OUTCOME_LABEL, STAGE_LABEL } from './recognition-parts';

type StageRow = RecognitionPerformance['stages'][number];

const num = (text: string) => <span className="whitespace-nowrap tabular-nums">{text}</span>;

function Content({ data }: { data: RecognitionPerformance }) {
  const stageColumns = useMemo<ColumnDef<StageRow, never>[]>(() => [
    { id: 'stage', header: 'Etapa', cell: ({ row }) => <span className="font-semibold">{STAGE_LABEL[row.original.stage]}</span> },
    { id: 'avg', header: 'Média', cell: ({ row }) => num(formatMs(row.original.avgMs)) },
    { id: 'p50', header: 'Mediana (p50)', cell: ({ row }) => num(formatMs(row.original.p50Ms)) },
    { id: 'p95', header: 'p95', cell: ({ row }) => num(formatMs(row.original.p95Ms)) },
    { id: 'max', header: 'Máximo', cell: ({ row }) => num(formatMs(row.original.maxMs)) },
    { id: 'count', header: 'Amostras', cell: ({ row }) => num(formatNumber(row.original.count)) },
  ], []);
  const rangeColumns = useMemo<ColumnDef<RecognitionCandidateRange, never>[]>(() => [
    { id: 'range', header: 'Candidatos', cell: ({ row }) => <span className="font-semibold">{row.original.range}</span> },
    { id: 'count', header: 'Tentativas', cell: ({ row }) => num(formatNumber(row.original.count)) },
    { id: 'avgCandidates', header: 'Média de candidatos', cell: ({ row }) => num(formatDecimal(row.original.avgCandidates, 1)) },
    { id: 'total', header: 'Total (média)', cell: ({ row }) => num(formatMs(row.original.avgTotalMs)) },
    { id: 'p95', header: 'Total (p95)', cell: ({ row }) => num(formatMs(row.original.p95TotalMs)) },
    { id: 'engine', header: 'Engine (média)', cell: ({ row }) => num(formatMs(row.original.avgEngineMs)) },
    { id: 'misses', header: 'Decifrados', cell: ({ row }) => num(formatNumber(row.original.cacheMisses)) },
    { id: 'hits', header: 'Vindos do cache', cell: ({ row }) => num(formatNumber(row.original.cacheHits)) },
    { id: 'decrypt', header: 'Descriptografia (média)', cell: ({ row }) => num(formatMs(row.original.avgDecryptMs)) },
    { id: 'micros', header: 'µs por candidato', cell: ({ row }) => num(formatDecimal(row.original.decryptMicrosPerEmbedding)) },
    { id: 'comparison', header: 'Comparação (média)', cell: ({ row }) => num(formatMs(row.original.avgComparisonMs)) },
  ], []);
  const speed = data.identifiedTotal;
  const period = WINDOW_LABEL[data.window];
  return (
    <>
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(180px,1fr))]">
        <StatCard label="Velocidade média de reconhecimento" value={formatMs(speed.avgMs)} hint={`Total no servidor, só identificados (${formatNumber(speed.count)})`} />
        <StatCard label="Mediana dos identificados" value={formatMs(speed.p50Ms)} hint={`p95 ${formatMs(speed.p95Ms)} · máximo ${formatMs(speed.maxMs)}`} />
        <StatCard label="Tentativas de reconhecimento" value={formatNumber(data.total)} hint={period} />
        <StatCard label="Taxa de identificação" value={formatPercent(data.identifiedRate)} hint={`${formatNumber(data.identified)} identificados`} />
      </div>
      <ul aria-label="Tentativas por resultado" className="m-0 flex list-none flex-wrap gap-2 p-0">
        {data.outcomes.map((o) => (
          <li key={o.outcome} className="rounded-full border border-line bg-white px-3 py-1 text-sm">
            {OUTCOME_LABEL[o.outcome]}: <span className="font-semibold tabular-nums">{formatNumber(o.count)}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2">
        <h3 className="m-0 text-sm font-semibold">Duração de cada etapa</h3>
        <DataTable<StageRow> caption="Duração de cada etapa do reconhecimento" columns={stageColumns} data={data.stages} getRowId={(s) => s.stage} />
        <p className="m-0 text-xs text-muted">O total não inclui o envio da imagem pela rede. Uma etapa sem amostras não aconteceu no período.</p>
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="m-0 text-sm font-semibold">Por quantidade de candidatos</h3>
        <DataTable<RecognitionCandidateRange> caption="Tempo e descriptografia por quantidade de candidatos" columns={rangeColumns} data={data.candidateRanges} getRowId={(r) => r.range} />
        <p className="m-0 text-xs text-muted">A engine só descriptografa quem não está no cache dela; a média e o custo por candidato consideram só essas tentativas.</p>
      </div>
    </>
  );
}

export function RecognitionPerformanceSection({ query }: { query: RecognitionPerformanceQuery }) {
  const performance = useRecognitionPerformance(query);
  return (
    <section aria-labelledby="rec-performance" className="flex flex-col gap-4">
      <h2 id="rec-performance" className="m-0 text-lg font-bold">Desempenho</h2>
      <QueryView
        query={performance}
        what="o desempenho do reconhecimento"
        loading={<Skeleton className="h-40 w-full" />}
        isEmpty={(d) => d.total === 0}
        empty={<EmptyState icon={Gauge} title="Sem medições no período" text="Nenhum reconhecimento foi registrado com estes filtros." />}
      >
        {(data) => <Content data={data} />}
      </QueryView>
    </section>
  );
}
