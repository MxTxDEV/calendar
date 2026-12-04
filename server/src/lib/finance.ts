import { DateTime } from 'luxon';

export type SystemStatus = 'lead' | 'building' | 'active' | 'paused' | 'cancelled';

export interface FinSystem {
  status: SystemStatus;
  monthly_value: number;
  setup_value: number;
  setup_date: string | null;
  monthly_cost: number;
  billing_start: string | null;
  client_id?: string | null;
}

export interface ForecastMonth { month: string; recurring: number; setup: number; total: number; cost: number; net: number }

const r2 = (n: number) => Math.round(n * 100) / 100;
const d = (iso: string) => DateTime.fromISO(iso, { zone: 'utc' });

/**
 * Previsão de faturamento mês a mês (a partir do mês atual).
 * - Recorrente: sistemas "No ar" contam desde já (ou desde a data de início da cobrança); "Em desenvolvimento"
 *   só entram quando têm data de início de cobrança; "Propostas" só entram se `includeLeads` (a partir da data
 *   de início, ou do mês seguinte quando não houver). Pausados e cancelados não contam.
 * - Implantação (valor único): entra no mês da data de recebimento informada.
 */
export function forecast(systems: FinSystem[], today: string, months: number, includeLeads: boolean): ForecastMonth[] {
  const first = d(today).startOf('month');
  const nextMonthStart = first.plus({ months: 1 }).toISODate()!;
  const out: ForecastMonth[] = [];
  for (let i = 0; i < months; i++) {
    const start = first.plus({ months: i });
    const mStart = start.toISODate()!;
    const mEnd = start.endOf('month').toISODate()!;
    let recurring = 0, setup = 0, cost = 0;
    for (const s of systems) {
      const counts = s.status === 'active' || s.status === 'building' || (includeLeads && s.status === 'lead');
      if (!counts) continue;
      const billStart = s.billing_start ?? (s.status === 'lead' ? nextMonthStart : null);
      const billing = s.status === 'building' ? !!s.billing_start && s.billing_start <= mEnd : billStart === null || billStart <= mEnd;
      if (billing) { recurring += s.monthly_value; cost += s.monthly_cost; }
      if (s.setup_value > 0 && s.setup_date && s.setup_date >= mStart && s.setup_date <= mEnd) setup += s.setup_value;
    }
    out.push({ month: mStart.slice(0, 7), recurring: r2(recurring), setup: r2(setup), total: r2(recurring + setup), cost: r2(cost), net: r2(recurring + setup - cost) });
  }
  return out;
}

export function summarize(systems: FinSystem[], today: string, months = 12, includeLeads = false) {
  const sum = (st: SystemStatus, k: 'monthly_value' | 'monthly_cost' = 'monthly_value') => r2(systems.filter((s) => s.status === st).reduce((a, s) => a + s[k], 0));
  const active = systems.filter((s) => s.status === 'active');
  const mrr = sum('active');
  const cost = sum('active', 'monthly_cost');
  const byStatus = { lead: 0, building: 0, active: 0, paused: 0, cancelled: 0 } as Record<SystemStatus, number>;
  for (const s of systems) byStatus[s.status]++;
  const clientsWithActive = new Set(active.filter((s) => s.client_id).map((s) => s.client_id));
  const fc = forecast(systems, today, months, includeLeads);
  return {
    mrr,
    annual: r2(mrr * 12),
    cost,
    profit: r2(mrr - cost),
    building: sum('building'),
    leads: sum('lead'),
    activeSystems: active.length,
    activeClients: clientsWithActive.size,
    averageTicket: active.length ? r2(mrr / active.length) : 0,
    byStatus,
    forecast: fc,
    forecastTotal: r2(fc.reduce((a, m) => a + m.total, 0)),
  };
}
