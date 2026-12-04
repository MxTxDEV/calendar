import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { Client, FinanceSummary, Occurrence, SystemRow, SystemStatus } from './types';

export const STATUS_META: Record<SystemStatus, { label: string; color: string; hint: string }> = {
  lead: { label: 'Proposta', color: '#007aff', hint: 'Negociando, ainda não fechou' },
  building: { label: 'Em desenvolvimento', color: '#ff9500', hint: 'Vendido, ainda sendo feito' },
  active: { label: 'No ar', color: '#34c759', hint: 'Entregue e gerando receita' },
  paused: { label: 'Pausado', color: '#8e8e93', hint: 'Cobrança suspensa' },
  cancelled: { label: 'Cancelado', color: '#ff3b30', hint: 'Cliente cancelou' },
};
export const STATUS_ORDER: SystemStatus[] = ['active', 'building', 'lead', 'paused', 'cancelled'];

export const useClients = () => useQuery({ queryKey: ['clients'], queryFn: () => api<{ clients: Client[] }>('/clients').then((r) => r.clients) });
export const useClient = (id: string) =>
  useQuery({ queryKey: ['client', id], queryFn: () => api<{ client: Client; systems: SystemRow[]; followups: Occurrence[] }>(`/clients/${id}`) });
export const useSystems = () => useQuery({ queryKey: ['systems'], queryFn: () => api<{ systems: SystemRow[] }>('/systems').then((r) => r.systems) });
export const useFinance = (includeLeads: boolean) =>
  useQuery({ queryKey: ['finance', includeLeads], queryFn: () => api<FinanceSummary>(`/finance/summary?months=12&includeLeads=${includeLeads ? 1 : 0}`) });

export function useFinanceRefresh() {
  const qc = useQueryClient();
  return () => Promise.all(['clients', 'client', 'systems', 'finance', 'reminders', 'occ', 'dashboard', 'categories'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

export function useFinanceMutations() {
  const refresh = useFinanceRefresh();
  const onSuccess = () => refresh();
  return {
    saveClient: useMutation({
      mutationFn: (v: { id?: string; data: Partial<Pick<Client, 'name' | 'phone' | 'email' | 'company' | 'notes' | 'status'>> }) =>
        v.id ? api<{ client: Client }>(`/clients/${v.id}`, { method: 'PATCH', body: v.data }) : api<{ client: Client }>('/clients', { method: 'POST', body: v.data }),
      onSuccess,
    }),
    deleteClient: useMutation({ mutationFn: (id: string) => api(`/clients/${id}`, { method: 'DELETE' }), onSuccess }),
    saveSystem: useMutation({
      mutationFn: (v: { id?: string; data: Partial<Omit<SystemRow, 'id' | 'clientName'>> }) =>
        v.id ? api<{ system: SystemRow }>(`/systems/${v.id}`, { method: 'PATCH', body: v.data }) : api<{ system: SystemRow }>('/systems', { method: 'POST', body: v.data }),
      onSuccess,
    }),
    deleteSystem: useMutation({ mutationFn: (id: string) => api(`/systems/${id}`, { method: 'DELETE' }), onSuccess }),
    followups: useMutation({
      mutationFn: (v: { clientId: string; items: { days?: number; date?: string; time?: string | null; text?: string }[]; systemId?: string | null }) =>
        api<{ followups: Occurrence[] }>(`/clients/${v.clientId}/followups`, { method: 'POST', body: { items: v.items, systemId: v.systemId ?? null } }),
      onSuccess,
    }),
  };
}
