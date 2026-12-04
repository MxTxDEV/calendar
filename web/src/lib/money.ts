const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

export const fmtBRL = (n: number | null | undefined) => brl.format(n ?? 0);
/** Sem centavos quando for valor inteiro (R$ 670 em vez de R$ 670,00). */
export const fmtBRLShort = (n: number | null | undefined) => (Number.isInteger(n ?? 0) ? brl0.format(n ?? 0) : brl.format(n ?? 0));

/** Aceita "100", "100,50", "1.234,56", "R$ 70", "70.5". */
export function parseBRL(input: string): number {
  let s = input.replace(/[^\d.,-]/g, '').trim();
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (!/^\d+\.\d{1,2}$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]}/${ym.slice(2, 4)}`;

export const whatsappLink = (phone: string) => {
  const d = phone.replace(/\D/g, '');
  const full = d.length <= 11 ? `55${d}` : d;
  return `https://wa.me/${full}`;
};
