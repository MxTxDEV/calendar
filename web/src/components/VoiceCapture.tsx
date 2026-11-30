import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Mic, MicOff, Repeat, X } from 'lucide-react';
import { Modal } from './Modal';
import { api, ApiError } from '../lib/api';
import { CategoryIcon } from '../lib/category-icons';
import { describeRecurrence, relativeDay, reminderLabel, todayIn } from '../lib/dates';
import { LEVELS, levelToPriority } from '../lib/level';
import { useCategories, useSettings, useTaskMutations } from '../lib/queries';
import type { Draft, Level } from '../lib/types';
import { useUI } from '../lib/ui';

const SR: any = typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : undefined;
const PRESETS = [0, 15, 30, 60, 1440];

const MIC_ERRORS: Record<string, string> = {
  'not-allowed': 'O microfone está bloqueado. Libere o acesso ao microfone nas configurações do navegador e tente de novo.',
  'service-not-allowed': 'Este navegador não permite ditado aqui. Use o microfone do teclado do celular (ícone 🎤 no teclado) para ditar no campo abaixo.',
  'no-speech': 'Não ouvi nada. Toque no microfone e fale novamente.',
  'audio-capture': 'Não encontrei um microfone neste aparelho.',
  network: 'Sem conexão para reconhecer a fala. Verifique sua internet.',
};

export function VoiceCapture({ categoryId, onClose }: { categoryId?: string | null; onClose: () => void }) {
  const { data: settings } = useSettings();
  const { data: categories = [] } = useCategories();
  const { create } = useTaskMutations();
  const { toast } = useUI();
  const tz = settings?.timezone ?? 'America/Sao_Paulo';
  const today = todayIn(tz);

  const [text, setText] = useState('');
  const [interim, setInterim] = useState('');
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [parsing, setParsing] = useState(false);
  const recRef = useRef<any>(null);
  const baseRef = useRef('');
  const reqId = useRef(0);

  const stop = useCallback(() => {
    try { recRef.current?.stop(); } catch { /* já parado */ }
  }, []);

  const start = useCallback(() => {
    if (!SR) return;
    setError('');
    stop();
    const rec = new SR();
    rec.lang = 'pt-BR';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    baseRef.current = '';
    rec.onstart = () => setListening(true);
    rec.onresult = (e: any) => {
      let final = '';
      let tmp = '';
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) final += r[0].transcript;
        else tmp += r[0].transcript;
      }
      setText((final || '').trim() ? final.trim() : baseRef.current);
      baseRef.current = final.trim() || baseRef.current;
      setInterim(tmp);
    };
    rec.onerror = (e: any) => {
      setError(MIC_ERRORS[e.error] ?? 'Não consegui usar o microfone agora. Você pode digitar ou usar o ditado do teclado.');
      setListening(false);
    };
    rec.onend = () => { setListening(false); setInterim(''); };
    recRef.current = rec;
    try { rec.start(); } catch { setListening(false); }
  }, [stop]);

  // começa a ouvir assim que a tela abre (o toque que abriu conta como gesto do usuário)
  useEffect(() => {
    start();
    return () => { try { recRef.current?.abort(); } catch { /* ok */ } };
  }, [start]);

  // interpreta a frase (com pequena espera enquanto digita/fala)
  useEffect(() => {
    const t = text.trim();
    if (t.length < 2) { setDraft(null); return; }
    const id = ++reqId.current;
    setParsing(true);
    const h = setTimeout(async () => {
      try {
        const r = await api<{ draft: Draft }>('/reminders/parse', { method: 'POST', body: { text: t, categoryId: categoryId ?? null } });
        if (id === reqId.current) setDraft(r.draft);
      } catch (e) {
        if (id === reqId.current) setError(e instanceof ApiError ? e.message : 'Não consegui interpretar.');
      } finally {
        if (id === reqId.current) setParsing(false);
      }
    }, 350);
    return () => clearTimeout(h);
  }, [text, categoryId]);

  const patch = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));

  async function save() {
    if (!draft) return;
    if (!draft.title.trim()) return setError('Dê um nome ao lembrete.');
    if (draft.endTime && draft.startTime && draft.endTime <= draft.startTime) return setError('O término precisa ser depois do início.');
    try {
      await create.mutateAsync({
        title: draft.title.trim(), date: draft.date, startTime: draft.startTime, endTime: draft.endTime,
        categoryId: draft.categoryId, priority: levelToPriority(draft.level), recurrence: draft.recurrence, reminders: draft.reminders,
      });
      toast(draft.startTime ? `Lembrete criado — ${relativeDay(draft.date, today).toLowerCase()} às ${draft.startTime}` : `Lembrete criado — ${relativeDay(draft.date, today).toLowerCase()}`);
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Não foi possível salvar.');
    }
  }

  const toggleRem = (m: number) =>
    draft && patch({ reminders: draft.reminders.includes(m) ? draft.reminders.filter((x) => x !== m) : [...draft.reminders, m].sort((a, b) => a - b) });

  return (
    <Modal
      title="Novo lembrete por voz"
      onClose={() => { stop(); onClose(); }}
      footer={
        <>
          <button className="btn grow" onClick={onClose}>Cancelar</button>
          <button className="btn primary grow" onClick={save} disabled={!draft || create.isPending}>{create.isPending ? 'Salvando…' : 'Adicionar'}</button>
        </>
      }
    >
      <div className="sheet-body">
        {SR ? (
          <div className="col" style={{ alignItems: 'center', gap: 10 }}>
            <button className={`mic-big ${listening ? 'live' : ''}`} onClick={() => (listening ? stop() : start())} aria-label={listening ? 'Parar de ouvir' : 'Falar'}>
              {listening ? <MicOff size={34} /> : <Mic size={34} />}
            </button>
            <div className="small muted center">{listening ? 'Ouvindo… fale o lembrete' : 'Toque no microfone e fale'}</div>
          </div>
        ) : (
          <div className="banner small"><Keyboard size={20} color="var(--accent)" /><span>Seu navegador não tem reconhecimento de voz. <b>Toque no campo e use o microfone 🎤 do teclado</b> do celular para ditar.</span></div>
        )}

        <div className="field">
          <label htmlFor="heard">{SR ? 'O que eu ouvi (você pode corrigir)' : 'Fale ou escreva o lembrete'}</label>
          <textarea id="heard" className="textarea" style={{ fontSize: 17 }} value={text + (interim ? (text ? ' ' : '') + interim : '')} onChange={(e) => { setInterim(''); setText(e.target.value); }}
            placeholder="Ex.: Me lembra de ligar pro banco amanhã às 14h, urgência 3" />
          {!text && <p className="xs faint">Dica: diga o dia, a hora e a urgência — “urgência 1, 2 ou 3”. Posso repetir (“toda segunda”) e avisar antes (“me avise 30 minutos antes”).</p>}
        </div>

        {error && <p className="error-text" role="alert">{error}</p>}

        {draft && (
          <div className="understood" aria-live="polite" style={{ opacity: parsing ? 0.6 : 1 }}>
            <div className="k">Entendi</div>
            <div className="field"><input className="input" style={{ fontWeight: 600, fontSize: 17 }} value={draft.title} onChange={(e) => patch({ title: e.target.value })} aria-label="Título" /></div>
            <div className="grid2">
              <div className="field"><label>Dia</label><input className="input" type="date" value={draft.date} onChange={(e) => patch({ date: e.target.value })} /></div>
              <div className="field">
                <label>Hora</label>
                {draft.startTime !== null ? (
                  <div className="row"><input className="input" type="time" value={draft.startTime} onChange={(e) => patch({ startTime: e.target.value })} />
                    <button className="icon-btn" aria-label="Sem horário" onClick={() => patch({ startTime: null, endTime: null, reminders: draft.reminders.filter((r) => r === 0 || r === 1440) })}><X size={16} /></button></div>
                ) : (
                  <button className="input" style={{ textAlign: 'left', color: 'var(--text-3)' }} onClick={() => patch({ startTime: '09:00' })}>Sem horário (toque p/ definir)</button>
                )}
              </div>
            </div>
            <div className="field">
              <label>Urgência</label>
              <div className="lvl-pick">
                {LEVELS.map((l) => (
                  <button key={l.n} className={draft.level === l.n ? 'on' : ''} style={{ ['--lc' as any]: l.color }} onClick={() => patch({ level: l.n as Level })} aria-pressed={draft.level === l.n}>
                    <b>{l.mark}</b>{l.n} · {l.label}
                  </button>
                ))}
              </div>
            </div>
            {categories.length > 0 && (
              <div className="field">
                <label>Lista</label>
                <div className="chips">
                  {categories.map((c) => (
                    <button key={c.id} className={`cat-pill ${draft.categoryId === c.id ? 'on' : ''}`} style={{ ['--cat' as any]: c.color }} onClick={() => patch({ categoryId: draft.categoryId === c.id ? null : c.id })}>
                      <span style={{ color: c.color, display: 'inline-flex' }}><CategoryIcon name={c.icon} /></span>{c.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="field">
              <label>Avisar</label>
              <div className="chips">
                {[...new Set([...PRESETS, ...draft.reminders])].sort((a, b) => a - b).filter((m) => draft.startTime !== null || m === 0 || m === 1440 || draft.reminders.includes(m)).map((m) => (
                  <button key={m} className={`chip ${draft.reminders.includes(m) ? 'on' : ''}`} onClick={() => toggleRem(m)} aria-pressed={draft.reminders.includes(m)}>{reminderLabel(m)}</button>
                ))}
              </div>
              {draft.startTime === null && <p className="xs faint">Sem horário, o aviso chega às {settings?.alldayReminderTime ?? '09:00'}.</p>}
            </div>
            {draft.recurrence && (
              <div className="row small">
                <span className="badge accent"><Repeat size={12} /> {describeRecurrence(draft.recurrence)}</span>
                <button className="btn ghost sm" onClick={() => patch({ recurrence: null })}>Não repetir</button>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
