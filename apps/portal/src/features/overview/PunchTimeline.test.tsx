import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DayRow, Punch } from '@/lib/api/contracts';
import { axisRange, FALLBACK_START, positionPct, PunchTimeline, toMinutes } from './PunchTimeline';

// Datas de 21/11/2026 em horário de Brasília (UTC-3).
const at = (hhmm: string): string => `2026-11-21T${hhmm}:00-03:00`;
const punch = (sequence: number, hhmm: string): Punch => ({ sequence, at: at(hhmm), origin: 'original', nsr: sequence, adjustmentId: null });

function row(id: number, name: string, scheduledStart: string | null, punches: Punch[]): DayRow {
  return {
    employeeId: String(id), employeeName: name, registrationNumber: String(id), departmentName: 'Produção', jobTitleName: null,
    date: '2026-11-21', situation: 'normal', status: 'calculada', isAbsence: false, punches,
    expectedMinutes: 480, workedMinutes: 480, overtimeMinutes: 0, absenceMinutes: 0, scheduledStart, issues: [],
  };
}

describe('PunchTimeline: posição das batidas', () => {
  it('converte HH:mm em minutos', () => {
    expect(toMinutes('08:03')).toBe(483);
    expect(toMinutes('00:00')).toBe(0);
  });

  it('08:03 fica à direita da entrada prevista de 08:00', () => {
    const range = axisRange([row(1, 'Ana', '08:00', [punch(1, '08:03')])]);
    expect(positionPct(toMinutes('08:03'), range)).toBeGreaterThan(positionPct(toMinutes('08:00'), range));
  });

  it('o eixo cobre 06:00 a 20:00 e amplia se uma batida cair fora', () => {
    expect(axisRange([row(1, 'Ana', '08:00', [])])).toEqual({ start: 360, end: 1200 });
    expect(axisRange([row(1, 'Ana', '08:00', [punch(1, '05:30')])]).start).toBe(300);
  });

  it('sem escala, a referência é o 08:00 de fallback', () => {
    expect(FALLBACK_START).toBe('08:00');
    const range = axisRange([row(1, 'Ana', null, [punch(1, '08:03')])]);
    expect(positionPct(toMinutes(FALLBACK_START), range)).toBeLessThan(positionPct(toMinutes('08:03'), range));
  });
});

describe('PunchTimeline: renderização', () => {
  it('mostra cada colaborador, as batidas e uma lista com rolagem vertical', () => {
    const { container } = render(
      <PunchTimeline rows={[row(1, 'Ana Souza', '08:00', [punch(1, '08:03'), punch(2, '12:00')]), row(2, 'Bruno Lima', '08:00', [])]} />,
    );
    expect(screen.getByText('Ana Souza')).toBeInTheDocument();
    expect(screen.getByText('08:03')).toBeInTheDocument();
    expect(screen.getByText('Sem marcações')).toBeInTheDocument();
    expect(container.querySelector('ul.overflow-y-auto')).not.toBeNull();
  });
});
