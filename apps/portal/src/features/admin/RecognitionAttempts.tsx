'use client';
/** Cada reconhecimento: quem foi identificado e, no painel lateral, todas as notas e tempos da tentativa. */
import { Fingerprint } from '@phosphor-icons/react';
import type { ColumnDef } from '@tanstack/react-table';
import { useMemo, useState, type ReactNode } from 'react';
import { DataTable } from '@/components/ui/DataTable';
import { Pagination } from '@/components/ui/Pagination';
import { QueryView } from '@/components/ui/QueryView';
import { SidePanel } from '@/components/ui/SidePanel';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/States';
import type { RecognitionAttempt, RecognitionAttemptsQuery } from '@/lib/api/super-admin-contracts';
import { formatInstant, formatNumber } from '@/lib/format';
import { TableSkeleton } from './audit-parts';
import { useRecognitionAttempts } from './hooks-ops';
import { formatDecimal, formatMs, OUTCOME_LABEL, OUTCOME_TONE, STAGE_LABEL } from './recognition-parts';

const WHEN = "dd/MM/yyyy HH:mm:ss";

const who = (a: RecognitionAttempt) => a.employeeName ?? (a.employeeId ? `#${a.employeeId}` : '—');
const stageOf = (a: RecognitionAttempt, stage: string) => a.stages.find((s) => s.stage === stage)?.ms ?? null;

function List({ title, rows }: { title: string; rows: [string, ReactNode][] }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="m-0 text-sm font-bold">{title}</h3>
      <dl className="m-0">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 border-b border-line-soft py-1.5 text-sm last:border-b-0">
            <dt className="text-muted">{label}</dt>
            <dd className="m-0 break-all text-right font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Detail({ a }: { a: RecognitionAttempt }) {
  const s = a.scores;
  const threshold = (v: number | null) => (v === null ? 'padrão da engine' : formatDecimal(v, 4));
  return (
    <div className="flex flex-col gap-5">
      <List
        title="Tentativa"
        rows={[
          ['Quando', formatInstant(a.performedAt, undefined, WHEN)],
          ['Resultado', OUTCOME_LABEL[a.outcome]],
          ['Colaborador', who(a)],
          ['Batida registrada', a.isPunchRecorded ? 'Sim' : 'Não'],
          ['Conta', a.tenantName ?? `#${a.tenantId}`],
          ['Estabelecimento', a.establishmentName ?? `#${a.establishmentId}`],
          ['Aparelho', a.deviceName ?? `#${a.deviceId}`],
          ['Sequência no aparelho', formatNumber(a.deviceSequence)],
          ['Origem', a.origin === 'totem' ? 'Totem' : 'API do coletor'],
          ['Tamanho da imagem', `${formatDecimal(a.imageSizeBytes / 1024, 1)} KB`],
          ['Rastreio', a.traceId],
          ['HTTP da engine', a.engineHttpStatus ?? 'sem resposta'],
          ...(a.errorName ? ([['Erro', a.errorName]] as [string, ReactNode][]) : []),
        ]}
      />
      <List
        title="Candidatos"
        rows={[
          ['Enviados à engine', formatNumber(a.candidateCount)],
          ['Vindos do cache', a.cacheHitCount === null ? '—' : formatNumber(a.cacheHitCount)],
          ['Descriptografados', a.cacheMissCount === null ? '—' : formatNumber(a.cacheMissCount)],
          ['µs por candidato descriptografado', formatDecimal(a.decryptMicrosPerEmbedding)],
        ]}
      />
      <List
        title="Notas"
        rows={[
          ['Reconhecimento', formatDecimal(s.recognition, 4)],
          ['Melhor distância (menor é mais parecido)', formatDecimal(s.bestDistance, 4)],
          ['Limiar de reconhecimento', threshold(s.recognitionThreshold)],
          ['Vivacidade', formatDecimal(s.liveness, 4)],
          ['Vivacidade, modelo V1', formatDecimal(s.livenessV1, 4)],
          ['Vivacidade, modelo V2', formatDecimal(s.livenessV2, 4)],
          ['Limiar de vivacidade', threshold(s.livenessThreshold)],
          ['Detecção do rosto', formatDecimal(s.detection, 4)],
          ['Saturação média', formatDecimal(s.saturationMean)],
          ['Saturação, desvio', formatDecimal(s.saturationStd)],
        ]}
      />
      <List title="Duração de cada etapa" rows={a.stages.map((x) => [STAGE_LABEL[x.stage], formatMs(x.ms)])} />
      {a.engineStages && (
        <List title="Medições enviadas pela engine" rows={Object.entries(a.engineStages).map(([k, v]) => [k, formatDecimal(v, 3)])} />
      )}
    </div>
  );
}

export function RecognitionAttempts({ query, onPageChange }: { query: RecognitionAttemptsQuery; onPageChange: (page: number) => void }) {
  const attempts = useRecognitionAttempts(query);
  const [open, setOpen] = useState<RecognitionAttempt | null>(null);
  const columns = useMemo<ColumnDef<RecognitionAttempt, never>[]>(() => [
    { id: 'when', header: 'Quando', cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{formatInstant(row.original.performedAt, undefined, WHEN)}</span> },
    { id: 'outcome', header: 'Resultado', cell: ({ row }) => <StatusBadge label={OUTCOME_LABEL[row.original.outcome]} tone={OUTCOME_TONE[row.original.outcome]} /> },
    { id: 'employee', header: 'Colaborador', cell: ({ row }) => <span className="font-semibold">{who(row.original)}</span> },
    { id: 'tenant', header: 'Conta', cell: ({ row }) => row.original.tenantName ?? `#${row.original.tenantId}` },
    { id: 'device', header: 'Aparelho', cell: ({ row }) => row.original.deviceName ?? `#${row.original.deviceId}` },
    { id: 'total', header: 'Total', cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{formatMs(row.original.totalMs)}</span> },
    { id: 'engine', header: 'Engine', cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{formatMs(stageOf(row.original, 'engine'))}</span> },
    { id: 'candidates', header: 'Candidatos', cell: ({ row }) => <span className="tabular-nums">{formatNumber(row.original.candidateCount)}</span> },
    { id: 'liveness', header: 'Vivacidade', cell: ({ row }) => <span className="tabular-nums">{formatDecimal(row.original.scores.liveness)}</span> },
  ], []);
  return (
    <section aria-labelledby="rec-attempts" className="flex flex-col gap-3">
      <h2 id="rec-attempts" className="m-0 text-lg font-bold">Cada reconhecimento</h2>
      <QueryView
        query={attempts}
        what="os reconhecimentos"
        loading={<TableSkeleton rows={6} />}
        isEmpty={(d) => d.meta.total === 0}
        empty={<EmptyState icon={Fingerprint} title="Nenhum reconhecimento registrado" text="Nenhuma tentativa foi registrada com estes filtros." />}
      >
        {(page) => (
          <>
            <DataTable<RecognitionAttempt>
              caption="Reconhecimentos, do mais recente para o mais antigo"
              columns={columns}
              data={page.data}
              getRowId={(a) => a.id}
              onRowClick={setOpen}
              rowLabel={(a) => `Abrir reconhecimento de ${formatInstant(a.performedAt, undefined, WHEN)}`}
              selectedId={open?.id ?? null}
            />
            <Pagination meta={page.meta} onPageChange={onPageChange} />
          </>
        )}
      </QueryView>
      <SidePanel open={open !== null} onOpenChange={(v) => { if (!v) setOpen(null); }} title="Detalhe do reconhecimento">
        {open && <Detail a={open} />}
      </SidePanel>
    </section>
  );
}
