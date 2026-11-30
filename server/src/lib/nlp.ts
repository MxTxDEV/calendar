import { DateTime } from 'luxon';
import type { Recurrence } from './recurrence.js';

/**
 * Interpretador de frases em português (digitadas ou ditadas) para lembretes.
 * Ex.: "Me lembra de ligar pro banco amanhã às 14h, urgência 3, me avisa 30 minutos antes"
 *
 * É determinístico (sem IA externa): funciona offline, é rápido e grátis. O app sempre mostra o
 * resultado para confirmação antes de salvar, então um erro de interpretação é fácil de corrigir.
 */

export type Level = 1 | 2 | 3;

export interface ParseContext {
  now: DateTime; // "agora" no fuso do usuário
  categories: { id: string; name: string }[];
}

export interface ParsedReminder {
  title: string;
  date: string; // AAAA-MM-DD
  startTime: string | null; // HH:MM
  endTime: string | null;
  level: Level;
  recurrence: Recurrence | null;
  reminders: number[]; // minutos antes
  categoryId: string | null;
  /** O que foi realmente entendido da frase (a interface mostra isso ao usuário). */
  found: { date: boolean; time: boolean; level: boolean; recurrence: boolean; category: boolean; reminders: boolean };
}

export const LEVEL_TO_PRIORITY = { 1: 'low', 2: 'medium', 3: 'urgent' } as const;
export function levelOf(priority: string): Level {
  return priority === 'low' ? 1 : priority === 'medium' ? 2 : 3;
}

/** Avisos padrão por nível de urgência (sempre inclui "na hora"). */
export function defaultReminders(level: Level, hasTime: boolean): number[] {
  if (!hasTime) return level === 3 ? [0, 1440] : [0];
  return level === 3 ? [0, 15, 60] : level === 2 ? [0, 15] : [0];
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */
const FOLD: Record<string, string> = {
  á: 'a', à: 'a', â: 'a', ã: 'a', ä: 'a', é: 'e', è: 'e', ê: 'e', ë: 'e', í: 'i', ì: 'i', î: 'i', ï: 'i',
  ó: 'o', ò: 'o', ô: 'o', õ: 'o', ö: 'o', ú: 'u', ù: 'u', û: 'u', ü: 'u', ç: 'c',
};
/** minúsculas sem acento, preservando o comprimento (para reaproveitar posições no texto original) */
function fold(s: string) {
  return Array.from(s.toLowerCase(), (c) => FOLD[c] ?? c).join('');
}

const NUM_WORDS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  onze: 11, doze: 12, quinze: 15, vinte: 20, trinta: 30,
};
const NUM = '(\\d{1,3}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|quinze|vinte|trinta)';
const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : NUM_WORDS[s] ?? NaN);

const MONTHS: Record<string, number> = {
  janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
};
const MONTH_RE = '(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)';
const WEEKDAYS: Record<string, number> = { segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6, domingo: 7 };
const WD = '(segunda|terca|quarta|quinta|sexta|sabado|domingo)';
const WD_FEIRA = `${WD}(?:\\s*-?\\s*feira)?`;

const rule = (freq: Recurrence['freq'], interval = 1, byWeekday?: number[]): Recurrence => ({ freq, interval, byWeekday, until: null, count: null });
const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (h: number, m: number) => `${pad(h)}:${pad(m)}`;

/** Marca trechos consumidos para removê-los do título */
class Spans {
  private spans: [number, number][] = [];
  constructor(public readonly text: string) {}
  /** procura `re` apenas em trechos ainda não consumidos */
  match(re: RegExp): RegExpExecArray | null {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let m: RegExpExecArray | null;
    while ((m = g.exec(this.text))) {
      if (m[0].length === 0) { g.lastIndex++; continue; }
      const s = m.index, e = m.index + m[0].length;
      if (!this.spans.some(([a, b]) => s < b && e > a)) return m;
    }
    return null;
  }
  take(m: RegExpExecArray) {
    this.spans.push([m.index, m.index + m[0].length]);
  }
  /** texto original sem os trechos consumidos */
  rest(original: string) {
    const chars = Array.from(original);
    for (const [a, b] of this.spans) for (let i = a; i < b && i < chars.length; i++) chars[i] = ' ';
    return chars.join('');
  }
}

/* ------------------------------------------------------------------ */
/* Extração de cada campo                                              */
/* ------------------------------------------------------------------ */
function parseHour(h: number, min: number, period?: string, hadPrep = false): { h: number; m: number } | null {
  if (h > 24 || min > 59) return null;
  if (period) {
    if (period === 'manha') h = h; // 9 da manhã = 9h
    else if (period === 'tarde') h = h < 12 ? h + 12 : h;
    else if (period === 'noite') h = h < 12 ? (h === 12 ? 0 : h + 12) : h;
    else if (period === 'madrugada') h = h === 12 ? 0 : h;
  } else if (hadPrep && h >= 1 && h <= 6 && min >= 0) {
    // "às 3" sem período: compromissos costumam ser à tarde
    h += 12;
  }
  if (h === 24) h = 0;
  return { h, m: min };
}

const PERIOD_DEFAULT: Record<string, string> = { manha: '09:00', tarde: '15:00', noite: '20:00', madrugada: '03:00' };

function nextWeekday(from: DateTime, wd: number, opts: { includeToday: boolean; forceNext: boolean }) {
  let diff = (wd - from.weekday + 7) % 7;
  if (diff === 0 && !opts.includeToday) diff = 7;
  if (diff === 0 && opts.forceNext) diff = 7;
  return from.plus({ days: diff });
}

function nextDayOfMonth(from: DateTime, day: number, month?: number, year?: number): DateTime | null {
  const build = (y: number, m: number) => {
    const dt = DateTime.fromObject({ year: y, month: m, day }, { zone: from.zone });
    return dt.isValid ? dt : null;
  };
  if (month) {
    if (year) return build(year, month);
    const thisYear = build(from.year, month);
    if (thisYear && thisYear.startOf('day') >= from.startOf('day')) return thisYear;
    return build(from.year + 1, month);
  }
  // só o dia: este mês, senão o próximo em que o dia exista
  for (let i = 0; i < 14; i++) {
    const base = from.startOf('month').plus({ months: i });
    const dt = build(base.year, base.month);
    if (dt && dt.startOf('day') >= from.startOf('day')) return dt;
  }
  return null;
}

export function parseReminder(input: string, ctx: ParseContext): ParsedReminder {
  const original = input.replace(/\s+/g, ' ').trim();
  const s = new Spans(fold(original));
  const now = ctx.now;
  const today = now.startOf('day');

  const found = { date: false, time: false, level: false, recurrence: false, category: false, reminders: false };
  let level: Level = 1;
  let date: DateTime | null = null;
  let time: { h: number; m: number } | null = null;
  let endTime: { h: number; m: number } | null = null;
  let recurrence: Recurrence | null = null;
  let reminders: number[] | null = null;
  let categoryId: string | null = null;

  /* ---- 1. Urgência / prioridade ---- */
  {
    let m: RegExpExecArray | null;
    const words: Record<string, Level> = { '1': 1, um: 1, baixa: 1, baixo: 1, leve: 1, '2': 2, dois: 2, media: 2, medio: 2, normal: 2, '3': 3, tres: 3, alta: 3, alto: 3, maxima: 3, maximo: 3 };
    if ((m = s.match(/\b(?:urgencia|urgente|prioridade|nivel|grau)\s*(?:de\s+)?(?:urgencia\s+|prioridade\s+)?(?:numero\s+)?(1|2|3|um|dois|tres|baixa|baixo|leve|media|medio|normal|alta|alto|maxima|maximo)\b/))) {
      level = words[m[1]]; found.level = true; s.take(m);
    } else if ((m = s.match(/\b(?:muito|super|extremamente|bem)\s+urgente\b|\burgentissimo\b/))) {
      level = 3; found.level = true; s.take(m);
    } else if ((m = s.match(/\b(?:sem\s+pressa|nao\s+e\s+urgente|baixa\s+urgencia|pouco\s+urgente|tranquilo)\b/))) {
      level = 1; found.level = true; s.take(m);
    } else if ((m = s.match(/\b(?:urgente|urgencia|prioridade|importante|importantissimo|critico|emergencia)\b/))) {
      level = /importante/.test(m[0]) ? 2 : 3; found.level = true; s.take(m);
    } else if ((m = s.match(/!{1,3}(?!\w)/))) {
      level = Math.min(3, m[0].length) as Level; found.level = true; s.take(m);
    }
  }

  /* ---- 2. Recorrência ---- */
  {
    let m: RegExpExecArray | null;
    const wdList = (txt: string) => {
      const out: number[] = [];
      const re = new RegExp(WD, 'g');
      let x: RegExpExecArray | null;
      while ((x = re.exec(txt))) out.push(WEEKDAYS[x[1]]);
      return [...new Set(out)].sort();
    };
    if ((m = s.match(/\b(?:de\s+)?segunda(?:\s*-?\s*feira)?\s+(?:a|ate)\s+sexta(?:\s*-?\s*feira)?\b|\bdias?\s+uteis\b|\bem\s+dias\s+uteis\b/))) {
      recurrence = rule('weekly', 1, [1, 2, 3, 4, 5]);
      s.take(m);
    } else if ((m = s.match(new RegExp(`\\btod(?:a|as)\\s+(?:as\\s+)?${WD_FEIRA}s?(?:(?:\\s*,\\s*|\\s+e\\s+|\\s+)(?:as\\s+)?${WD_FEIRA}s?)*`)))) {
      const days = wdList(m[0]);
      recurrence = rule('weekly', 1, days);
      s.take(m);
    } else if ((m = s.match(/\btod(?:o|os)\s+(?:os\s+)?dias?\s+(\d{1,2})\b(?!\s*(?:h|:|horas))/))) {
      const day = Number(m[1]);
      if (day >= 1 && day <= 31) {
        recurrence = rule('monthly');
        date = nextDayOfMonth(now, day);
        found.date = !!date;
        s.take(m);
      }
    } else if ((m = s.match(/\btod(?:o|os)\s+(?:os\s+)?dias\b|\btodo\s+dia\b|\bdiariamente\b|\bdiario\b/))) {
      recurrence = rule('daily'); s.take(m);
    } else if ((m = s.match(/\btoda\s+semana\b|\bsemanalmente\b|\btodas\s+as\s+semanas\b/))) {
      recurrence = rule('weekly'); s.take(m);
    } else if ((m = s.match(/\btodo\s+mes\b|\bmensalmente\b|\btodos\s+os\s+meses\b/))) {
      recurrence = rule('monthly'); s.take(m);
    } else if ((m = s.match(/\btodo\s+ano\b|\banualmente\b|\btodos\s+os\s+anos\b/))) {
      recurrence = rule('yearly'); s.take(m);
    } else if ((m = s.match(new RegExp(`\\ba\\s+cada\\s+${NUM}\\s+(dias?|semanas?|meses|mes|anos?)\\b`)))) {
      const n = num(m[1]);
      const unit = m[2].startsWith('dia') ? 'daily' : m[2].startsWith('sem') ? 'weekly' : m[2].startsWith('m') ? 'monthly' : 'yearly';
      if (n >= 1) { recurrence = rule(unit, n); s.take(m); }
    }
    if (recurrence) found.recurrence = true;
    // "durante N dias/semanas" / "até dia X" delimitam a repetição
    if (recurrence && (m = s.match(/\bate\s+(?:o\s+dia\s+)?(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?\b/))) {
      const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : now.year;
      const u = DateTime.fromObject({ year: y, month: Number(m[2]), day: Number(m[1]) }, { zone: now.zone });
      if (u.isValid) { recurrence.until = u.toISODate()!; s.take(m); }
    }
  }

  /* ---- 3. Avisos antes ("me avise 15 minutos antes") ---- */
  {
    const re = new RegExp(`\\b(?:(?:me\\s+)?(?:avis[ae]r?|alert[ae]r?|lembr[ae]r?|notific[ae]r?)\\s+(?:me\\s+)?)?(?:com\\s+)?(?:(meia)\\s+hora|${NUM}\\s*(minutos?|min|horas?|hrs?|h|dias?))\\s+(?:de\\s+)?antes(?:\\s+(?:do\\s+(?:evento|horario|compromisso)))?\\b`);
    const list: number[] = [];
    let m: RegExpExecArray | null;
    while ((m = s.match(re))) {
      let minutes: number;
      if (m[1]) minutes = 30;
      else {
        const n = num(m[2]);
        const u = m[3];
        minutes = u.startsWith('min') ? n : u.startsWith('d') ? n * 1440 : n * 60;
      }
      if (Number.isFinite(minutes)) list.push(minutes);
      s.take(m);
    }
    if ((m = s.match(/\b(?:avis[ae]r?|alert[ae]r?)\s+(?:me\s+)?(?:na\s+)?vespera\b|\bna\s+vespera\b/))) { list.push(1440); s.take(m); }
    if (list.length) { reminders = [...new Set(list)].sort((a, b) => a - b); found.reminders = true; }
  }

  /* ---- 4. Tempo relativo: "daqui a 30 minutos", "em 2 horas" ---- */
  let relative: DateTime | null = null;
  {
    const m = s.match(new RegExp(`\\b(?:daqui(?:\\s+a)?|em)\\s+(?:(meia)\\s+hora|(?:uma)\\s+hora\\s+e\\s+meia|${NUM}\\s*(minutos?|min|horas?|hrs?|h))\\b`));
    if (m) {
      let minutes: number;
      if (m[1]) minutes = 30;
      else if (/hora\s+e\s+meia/.test(m[0])) minutes = 90;
      else {
        const n = num(m[2]);
        minutes = m[3].startsWith('min') ? n : n * 60;
      }
      if (Number.isFinite(minutes) && minutes > 0) {
        relative = now.plus({ minutes }).set({ second: 0, millisecond: 0 });
        s.take(m);
      }
    }
  }

  /* ---- 5. Datas numéricas / por extenso ---- */
  {
    let m: RegExpExecArray | null;
    if (!date && (m = s.match(/\b(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{2,4}))?\b(?!\s*(?:h|:|horas))/))) {
      const d = Number(m[1]), mo = Number(m[2]);
      if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) {
        const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : undefined;
        date = nextDayOfMonth(now, d, mo, y);
        if (date) { found.date = true; s.take(m); }
      }
    }
    if (!date && (m = s.match(new RegExp(`\\b(?:dia\\s+)?(\\d{1,2})\\s+de\\s+${MONTH_RE}(?:\\s+de\\s+(\\d{4}))?\\b`)))) {
      date = nextDayOfMonth(now, Number(m[1]), MONTHS[m[2]], m[3] ? Number(m[3]) : undefined);
      if (date) { found.date = true; s.take(m); }
    }
  }

  /* ---- 6. Horários ---- */
  {
    let m: RegExpExecArray | null;
    const pRe = '(?:\\s*(?:da|de|do|pela|na|a)\\s+(manha|tarde|noite|madrugada))?';
    // intervalo: "das 14h às 15h30"
    if ((m = s.match(new RegExp(`\\bdas\\s+(\\d{1,2})(?:\\s*(?::|h)\\s*(\\d{2})?)?\\s*(?:horas?)?${pRe}\\s+(?:as|a|ate)\\s+(\\d{1,2})(?:\\s*(?::|h)\\s*(\\d{2})?)?\\s*(?:horas?)?${pRe}\\b`)))) {
      const t1 = parseHour(Number(m[1]), m[2] ? Number(m[2]) : 0, m[3] ?? m[6], true);
      const t2 = parseHour(Number(m[4]), m[5] ? Number(m[5]) : 0, m[6] ?? m[3], true);
      if (t1 && t2 && (t2.h * 60 + t2.m) > (t1.h * 60 + t1.m)) { time = t1; endTime = t2; found.time = true; s.take(m); }
    }
    if (!time && (m = s.match(/\bmeio[\s-]?dia(?:\s+e\s+meia)?\b/))) {
      time = { h: 12, m: /meia$/.test(m[0]) ? 30 : 0 }; found.time = true; s.take(m);
    }
    if (!time && (m = s.match(/\bmeia[\s-]?noite\b/))) {
      time = { h: 0, m: 0 }; found.time = true; s.take(m);
    }
    // "14:30", "14h30", "14h", "às 9", "às 9 horas da noite"
    if (!time && (m = s.match(new RegExp(`\\b(?:(?:as|pelas|pras|para\\s+as|a)\\s+)?(\\d{1,2})\\s*(?::|h)\\s*(\\d{2})?\\s*(?:horas?|hrs?)?${pRe}(?![\\d/])`)))) {
      const prep = /^(?:as|pelas|pras|para\s+as|a)\s/.test(m[0]);
      const t = parseHour(Number(m[1]), m[2] ? Number(m[2]) : 0, m[3], prep);
      if (t) { time = t; found.time = true; s.take(m); }
    }
    if (!time && (m = s.match(new RegExp(`\\b(?:as|pelas|pras|para\\s+as)\\s+(\\d{1,2})(?:\\s*(?:horas?|hrs?))?${pRe}(?![\\d/:])`)))) {
      const t = parseHour(Number(m[1]), 0, m[2], true);
      if (t) { time = t; found.time = true; s.take(m); }
    }
    // "2 da tarde", "9 da noite"
    if (!time && (m = s.match(/\b(\d{1,2})\s*(?:horas?\s+)?da\s+(manha|tarde|noite|madrugada)\b/))) {
      const t = parseHour(Number(m[1]), 0, m[2]);
      if (t) { time = t; found.time = true; s.take(m); }
    }
  }

  /* ---- 7. Datas relativas e dias da semana ---- */
  let period: string | null = null;
  {
    let m: RegExpExecArray | null;
    if (!date && (m = s.match(/\bdepois\s+de\s+amanha\b/))) { date = today.plus({ days: 2 }); found.date = true; s.take(m); }
    if (!date && (m = s.match(/\bamanha\b/))) { date = today.plus({ days: 1 }); found.date = true; s.take(m); }
    if (!date && (m = s.match(/\bhoje\b/))) { date = today; found.date = true; s.take(m); }
    if (!date && (m = s.match(new RegExp(`\\b(?:daqui\\s+a|em)\\s+${NUM}\\s+(dias?|semanas?|meses|mes)\\b`)))) {
      const n = num(m[1]);
      if (Number.isFinite(n)) {
        date = m[2].startsWith('dia') ? today.plus({ days: n }) : m[2].startsWith('sem') ? today.plus({ weeks: n }) : today.plus({ months: n });
        found.date = true; s.take(m);
      }
    }
    if (!date && (m = s.match(/\b(?:semana\s+que\s+vem|proxima\s+semana|semana\s+seguinte)\b/))) {
      date = today.startOf('week').plus({ weeks: 1 }); found.date = true; s.take(m);
    }
    if (!date && (m = s.match(/\b(?:mes\s+que\s+vem|proximo\s+mes)\b/))) {
      date = today.plus({ months: 1 }); found.date = true; s.take(m);
    }
    if (!date && (m = s.match(/\b(?:fim|final)\s+de\s+semana\b/))) {
      date = nextWeekday(today, 6, { includeToday: true, forceNext: false }); found.date = true; s.take(m);
    }
    if (!date && (m = s.match(new RegExp(`\\b(?:(nesta|neste|esta|este|essa|nessa|esse)\\s+|(?:na|no|pra|para|de|em)\\s+)?${WD_FEIRA}(?:\\s+(que\\s+vem|proxima|proximo|seguinte))?\\b`)))) {
      const wd = WEEKDAYS[m[2]];
      date = nextWeekday(today, wd, { includeToday: !!m[1], forceNext: !!m[3] });
      found.date = true; s.take(m);
    }
    if (!date && (m = s.match(/\bdia\s+(\d{1,2})\b(?!\s*(?:h|:|horas))/))) {
      const d = Number(m[1]);
      if (d >= 1 && d <= 31) { date = nextDayOfMonth(now, d); if (date) { found.date = true; s.take(m); } }
    }
    // período do dia sem hora exata: "amanhã de manhã", "hoje à noite"
    if ((m = s.match(/\b(?:de|da|pela|na|a)\s+(manha|tarde|noite|madrugada)\b|\bamanha\s+cedo\b|\bcedo\b/))) {
      period = m[1] ?? 'manha';
      if (!time) s.take(m);
    }
  }

  /* ---- 8. Lista (categoria) ---- */
  {
    const norm = (t: string) => fold(t).trim();
    for (const c of ctx.categories) {
      const name = norm(c.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (!name) continue;
      const explicit = s.match(new RegExp(`\\b(?:na\\s+|em\\s+|da\\s+|de\\s+)?(?:lista|categoria|pasta)\\s+(?:de\\s+|do\\s+|da\\s+)?${name}\\b`));
      if (explicit) { categoryId = c.id; found.category = true; s.take(explicit); break; }
    }
    if (!categoryId) {
      for (const c of ctx.categories) {
        const name = norm(c.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (name && name.length >= 4 && s.match(new RegExp(`\\b${name}\\b`))) { categoryId = c.id; found.category = true; break; }
      }
    }
  }

  /* ---- Resolver data/hora ---- */
  let startTime: string | null = null;
  if (relative) {
    date = relative.startOf('day');
    time = { h: relative.hour, m: relative.minute };
    found.date = true; found.time = true;
  }
  if (!time && period && (date || found.date || true)) {
    // só o período (ex.: "amanhã de manhã")
    const d = PERIOD_DEFAULT[period];
    if (d && (found.date || /\b(?:hoje|amanha)\b/.test(s.text))) {
      const [h, m] = d.split(':').map(Number);
      time = { h, m }; found.time = true;
    }
  }
  if (time) startTime = hhmm(time.h, time.m);

  if (!date && recurrence?.freq === 'weekly' && recurrence.byWeekday?.length) {
    // "toda segunda às 9h": começa na próxima segunda (hoje, se ainda der tempo)
    let start = today;
    if (time && today.set({ hour: time.h, minute: time.m }) <= now.plus({ minutes: 1 })) start = today.plus({ days: 1 });
    while (!recurrence.byWeekday.includes(start.weekday)) start = start.plus({ days: 1 });
    date = start;
  }
  if (!date) {
    if (time) {
      // só horário: hoje se ainda não passou, senão amanhã
      const candidate = today.set({ hour: time.h, minute: time.m });
      date = candidate > now.plus({ minutes: 1 }) ? today : today.plus({ days: 1 });
    } else date = today;
  }

  /* ---- Título ---- */
  let rest = s.rest(original);
  const lead = /^\s*(?:por\s+favor[,\s]*)?(?:(?:ei|oi|ola)\s+)?(?:eu\s+)?(?:(?:me\s+)?(?:lembr[ae]r?|lembra|anot[ae]r?|cri[ae]r?|adicion[ae]r?|marc[ae]r?|agend[ae]r?|coloc[ae]r?|bot[ae]r?|salv[ae]r?|registr[ae]r?)(?:\s+(?:me|ai|isso|aqui))?|preciso(?:\s+de)?|tenho\s+(?:que|de)|devo|nao\s+(?:posso\s+)?esquecer(?:\s+de)?|vou|quero)\s*(?:(?:um|uma|o|a)\s+)?(?:lembrete|lembranca|tarefa|compromisso|evento|aviso)?\s*(?:de|para|pra|que|sobre|:|,|-)?\s*/i;
  for (let i = 0; i < 3; i++) {
    const before = rest;
    // a comparação é feita sobre o texto sem acentos, mas o corte é aplicado ao original
    const m = lead.exec(fold(rest));
    if (m && m[0].length) rest = rest.slice(m[0].length);
    if (rest === before) break;
  }
  const connectors = /^(?:[\s,.;:\-–—]+|(?:e|de|do|da|para|pra|pro|a|as|às|em|no|na|dia|que|com|por|ate|até)(?=[\s,.;:]|$))+/i;
  const trailing = /(?:[\s,.;:\-–—]+|(?<![\p{L}\p{N}])(?:e|de|do|da|para|pra|pro|a|as|às|em|no|na|dia|que|com|por|ate|até|me|avise|avisa|é|eh|muito|bem)(?=[\s,.;:]*$))+$/iu;
  let prev: string;
  do { prev = rest; rest = rest.replace(connectors, '').replace(trailing, ''); } while (rest !== prev);
  let title = rest.replace(/\s+/g, ' ').trim();
  if (!title) title = original.replace(/\s+/g, ' ').trim();
  title = title.charAt(0).toUpperCase() + title.slice(1);
  if (title.length > 200) title = title.slice(0, 200);

  /* ---- Avisos ---- */
  const hasTime = !!startTime;
  const finalReminders = reminders
    ? [...new Set([0, ...reminders])].sort((a, b) => a - b)
    : defaultReminders(level, hasTime);

  return {
    title,
    date: date.toISODate()!,
    startTime,
    endTime: endTime ? hhmm(endTime.h, endTime.m) : null,
    level,
    recurrence,
    reminders: finalReminders,
    categoryId,
    found,
  };
}
