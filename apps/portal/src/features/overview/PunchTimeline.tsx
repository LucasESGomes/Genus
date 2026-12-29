'use client';
/**
 * Linha do tempo das batidas do dia (Visão geral). Uma faixa por colaborador, com cada batida na
 * hora em que foi feita. A linha tracejada é a entrada prevista da escala; sem escala, 08:00.
 * Batida depois da entrada prevista fica em âmbar; antes ou na hora, em azul. A lista rola na vertical.
 * Os dados vêm prontos da api (apuração do dia); o front só posiciona as batidas no eixo.
 */
import { Avatar } from '@/components/ui/Avatar';
import type { DayRow } from '@/lib/api/contracts';
import { DEFAULT_TZ, formatTime } from '@/lib/format';
import { ChartCard } from './OverviewCharts';

/** Entrada usada quando a escala não diz o horário. */
export const FALLBACK_START = '08:00';
const AXIS_MIN = 6 * 60;
const AXIS_MAX = 20 * 60;
const TICK_EVERY = 120;

export const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

export interface AxisRange { start: number; end: number }

/** Eixo em horas inteiras: 06:00 a 20:00, ampliado se alguma batida ou entrada cair fora. */
export function axisRange(rows: DayRow[], tz: string = DEFAULT_TZ): AxisRange {
  let start = AXIS_MIN;
  let end = AXIS_MAX;
  for (const r of rows) {
    const reference = toMinutes(r.scheduledStart ?? FALLBACK_START);
    start = Math.min(start, reference);
    end = Math.max(end, reference);
    for (const p of r.punches) {
      const m = toMinutes(formatTime(p.at, tz));
      start = Math.min(start, m);
      end = Math.max(end, m);
    }
  }
  return { start: Math.floor(start / 60) * 60, end: Math.ceil(end / 60) * 60 };
}

/** Posição em % da faixa (0 = início do eixo, 100 = fim). */
export const positionPct = (minutes: number, range: AxisRange) => ((minutes - range.start) / (range.end - range.start)) * 100;

function Legend() {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-4 p-0 text-xs text-ink-2">
      <li className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-full bg-chart-2" />Na hora ou antes</li>
      <li className="flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-full bg-chart-4" />Depois da entrada</li>
      <li className="flex items-center gap-1.5"><span aria-hidden className="h-3 border-l-2 border-dashed border-ink-2" />Entrada prevista</li>
    </ul>
  );
}

function TimelineRow({ row, range, tz }: { row: DayRow; range: AxisRange; tz: string }) {
  const reference = toMinutes(row.scheduledStart ?? FALLBACK_START);
  const punches = [...row.punches].sort((a, b) => a.sequence - b.sequence);
  return (
    <li className="grid grid-cols-[11rem_minmax(0,1fr)] items-center gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <Avatar name={row.employeeName} size="sm" />
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-semibold">{row.employeeName}</span>
          <span className="truncate text-xs text-muted">{row.departmentName ?? '—'}</span>
        </div>
      </div>
      <div className="relative h-9 rounded-full bg-tint">
        <span
          aria-hidden
          className="absolute inset-y-1 border-l-2 border-dashed border-ink-2/60"
          style={{ left: `${positionPct(reference, range)}%` }}
        />
        {punches.length === 0 && <span className="absolute inset-0 flex items-center justify-center text-xs text-muted">Sem marcações</span>}
        {punches.map((p) => {
          const at = formatTime(p.at, tz);
          const late = toMinutes(at) > reference;
          return (
            <span
              key={p.sequence}
              title={`${at}${late ? ' · depois da entrada prevista' : ''}`}
              className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white shadow-sm ${late ? 'bg-chart-4' : 'bg-chart-2'}`}
              style={{ left: `${positionPct(toMinutes(at), range)}%` }}
            >
              {at}
            </span>
          );
        })}
      </div>
    </li>
  );
}

export function PunchTimeline({ rows, tz = DEFAULT_TZ }: { rows: DayRow[]; tz?: string }) {
  const range = axisRange(rows, tz);
  const ticks: number[] = [];
  for (let m = range.start; m <= range.end; m += TICK_EVERY) ticks.push(m);
  const withPunches = rows.filter((r) => r.punches.length > 0).length;
  const summary = `${withPunches} de ${rows.length} colaboradores com marcação no dia. Entrada prevista: escala, ou 08:00 sem escala.`;

  const table = (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr className="text-left text-xs text-muted">
          <th className="py-1 font-semibold">Colaborador</th>
          <th className="py-1 font-semibold">Entrada prevista</th>
          <th className="py-1 font-semibold">Batidas</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.employeeId} className="border-t border-line-soft">
            <td className="py-1">{r.employeeName}</td>
            <td className="py-1 tabular-nums">{r.scheduledStart ?? '—'}</td>
            <td className="py-1 tabular-nums">{r.punches.length > 0 ? r.punches.map((p) => formatTime(p.at, tz)).join(' · ') : 'Sem marcações'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <ChartCard title="Batidas do dia" hint="Cada batida na hora em que foi feita" summary={summary} table={table}>
      <div className="flex flex-col gap-3">
        <Legend />
        <div className="grid grid-cols-[11rem_minmax(0,1fr)] gap-3">
          <span />
          <div className="relative h-5 text-[11px] text-muted tabular-nums">
            {ticks.map((m) => (
              <span key={m} className="absolute -translate-x-1/2" style={{ left: `${positionPct(m, range)}%` }}>{hhmm(m)}</span>
            ))}
          </div>
        </div>
        <ul className="m-0 flex max-h-[420px] list-none flex-col gap-2 overflow-y-auto p-0 pr-1">
          {rows.map((r) => <TimelineRow key={r.employeeId} row={r} range={range} tz={tz} />)}
        </ul>
      </div>
    </ChartCard>
  );
}
