import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export type WebsiteKind = 'none' | 'social' | 'basic' | 'site';
export type LeadStatus = 'new' | 'contacted' | 'replied' | 'meeting' | 'won' | 'lost' | 'optout';
export type TemplateKind = 'no_site' | 'social' | 'site' | 'followup' | 'custom';

export interface PlaceResult {
  placeId: string; name: string; address: string | null; city: string | null; state: string | null; category: string | null;
  phone: string | null; phoneIntl: string | null; whatsappCapable: boolean; website: string | null; websiteKind: WebsiteKind;
  rating: number | null; reviews: number | null; mapsUrl: string | null; lat: number | null; lng: number | null; score: number;
  leadId?: string | null; leadStatus?: LeadStatus | null;
}

export interface SiteAnalysis {
  url: string; status: number; https: boolean; ms: number; title: string | null; mobileReady: boolean; whatsapp: boolean;
  copyrightYear: number | null; platform: string | null; hints: string[]; error?: string;
}

export interface Lead extends Omit<PlaceResult, 'leadId' | 'leadStatus'> {
  id: string; segment: string | null; status: LeadStatus; notes: string; lastContactedAt: string | null; contactCount: number;
  siteAnalysis: SiteAnalysis | null; clientId: string | null; createdAt: string;
}

export interface Template { id: string; name: string; kind: TemplateKind; body: string; position: number }
export interface PSettings { myName: string; myCompany: string; offer: string; price: string; portfolio: string; monthlyCap: number; dailyLimit: number }
export interface PStatus { configured: boolean; owner: boolean; usage: { used: number; cap: number }; settings: PSettings }
export interface MsgStats { today: number; week: number; dailyLimit: number }

export const STATUS_LABEL: Record<LeadStatus, string> = {
  new: 'Novo', contacted: 'Contatado', replied: 'Respondeu', meeting: 'Reunião', won: 'Fechado', lost: 'Perdido', optout: 'Não quer receber',
};
export const STATUS_COLOR: Record<LeadStatus, string> = {
  new: '#007aff', contacted: '#ff9500', replied: '#af52de', meeting: '#32ade6', won: '#34c759', lost: '#8e8e93', optout: '#ff3b30',
};
export const KIND_LABEL: Record<TemplateKind, string> = { no_site: 'Sem site', social: 'Só rede social', site: 'Já tem site', followup: 'Seguimento', custom: 'Personalizado' };
export const NICHES = ['Restaurantes', 'Clínicas', 'Dentistas', 'Salões de beleza', 'Barbearias', 'Academias', 'Oficinas mecânicas', 'Imobiliárias', 'Advogados', 'Pet shops', 'Lojas de roupas', 'Padarias', 'Escolas', 'Contadores', 'Pizzarias'];

export const siteBadge = (k: WebsiteKind) =>
  ({ none: { text: 'Sem site', color: '#ff3b30' }, social: { text: 'Só rede social', color: '#ff9500' }, basic: { text: 'Site básico', color: '#32ade6' }, site: { text: 'Tem site', color: '#34c759' } })[k];
export const hasRealSite = (k: WebsiteKind) => k === 'basic' || k === 'site';
export const scoreInfo = (s: number) => (s >= 80 ? { label: 'Quente', color: '#ff3b30', emoji: '🔥' } : s >= 60 ? { label: 'Morno', color: '#ff9500', emoji: '☀️' } : { label: 'Frio', color: '#8e8e93', emoji: '❄️' });

/* ---------------- dados ---------------- */
export const useProspectStatus = () => useQuery({ queryKey: ['prospect-status'], queryFn: () => api<PStatus>('/prospect/status') });
export const useLeads = () => useQuery({ queryKey: ['prospect-leads'], queryFn: () => api<{ leads: Lead[] }>('/prospect/leads').then((r) => r.leads) });
export const useTemplates = () => useQuery({ queryKey: ['prospect-templates'], queryFn: () => api<{ templates: Template[] }>('/prospect/templates').then((r) => r.templates) });
export const useMsgStats = () => useQuery({ queryKey: ['prospect-stats'], queryFn: () => api<MsgStats>('/prospect/messages/stats') });

export function useProspectRefresh() {
  const qc = useQueryClient();
  return () => Promise.all(['prospect-status', 'prospect-leads', 'prospect-templates', 'prospect-stats', 'clients', 'finance'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

export function useLogMessage() {
  const refresh = useProspectRefresh();
  return useMutation({
    mutationFn: (v: { leadId: string; templateId?: string | null; body: string; channel: 'whatsapp' | 'sms' | 'email' | 'copy' }) =>
      api<{ stats: MsgStats }>('/prospect/messages', { method: 'POST', body: v }),
    onSuccess: () => refresh(),
  });
}

/* ---------------- telefone e WhatsApp ---------------- */
export const digitsBR = (p: string | null | undefined) => {
  const d = (p ?? '').replace(/\D/g, '');
  return d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
};
export const waLink = (phone: string | null | undefined, text: string) => {
  const d = digitsBR(phone);
  return `https://wa.me/55${d}?text=${encodeURIComponent(text)}`;
};
export const telLink = (phone: string | null | undefined) => `tel:+55${digitsBR(phone)}`;

/* ---------------- modelos de mensagem ---------------- */
export const VARIABLES: { key: string; label: string }[] = [
  { key: 'saudacao', label: 'Saudação (bom dia/tarde/noite)' }, { key: 'nome', label: 'Nome da empresa' }, { key: 'segmento', label: 'Segmento' },
  { key: 'cidade', label: 'Cidade' }, { key: 'assinatura', label: 'Seu nome + sua empresa' }, { key: 'meu_nome', label: 'Seu nome' },
  { key: 'minha_empresa', label: 'Sua empresa' }, { key: 'oferta', label: 'Sua oferta' }, { key: 'preco', label: 'Preço' }, { key: 'portfolio', label: 'Link do portfólio' },
  { key: 'site', label: 'Site do cliente' }, { key: 'dicas', label: 'Melhorias do site (da análise)' },
];

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; };

export function buildVars(lead: Pick<Lead, 'name' | 'segment' | 'category' | 'city' | 'website'> & { siteAnalysis?: SiteAnalysis | null }, s: PSettings): Record<string, string> {
  const host = (() => { try { return lead.website ? new URL(lead.website).hostname.replace(/^www\./, '') : ''; } catch { return lead.website ?? ''; } })();
  const hints = lead.siteAnalysis?.hints?.filter((h) => !h.startsWith('site em boa forma')) ?? [];
  return {
    saudacao: greeting(), nome: lead.name, segmento: lead.segment ?? lead.category ?? '', cidade: lead.city ?? '',
    meu_nome: s.myName, minha_empresa: s.myCompany, assinatura: s.myName && s.myCompany ? `${s.myName}, da ${s.myCompany}` : s.myName || s.myCompany || 'um profissional de sites',
    oferta: s.offer, preco: s.price, portfolio: s.portfolio ? `Veja alguns trabalhos: ${s.portfolio}` : '', site: host,
    dicas: hints.length ? hints.slice(0, 3).join(', ') : 'velocidade, visual moderno e presença no Google',
  };
}

export function renderTemplate(body: string, vars: Record<string, string>) {
  return body
    .replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? vars[k] : m))
    .replace(/[ \t]{2,}/g, ' ').replace(/ +([.,!?;:])/g, '$1').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export const defaultTemplateKind = (k: WebsiteKind): TemplateKind => (k === 'none' ? 'no_site' : k === 'social' ? 'social' : 'site');
