import { google } from 'googleapis';
import { randomUUID } from 'node:crypto';

const CALENDAR_OWNER = process.env.CALENDAR_OWNER || 'murillo@wi-id.com';
const MAIL_TO = process.env.MAIL_TO || 'contato@wi-id.com';
const TIPOS = ['Sistema/ERP', 'Aplicativo', 'Squad dedicado', 'Agentes de IA', 'Site/Portal', 'Loja virtual'];
const MOMENTOS = ['Projeto novo', 'Projeto em andamento'];
const DURACAO_MIN = 30;

// Limite simples por IP (por instância; para algo mais forte use Vercel WAF/Upstash).
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 3600e3);
  list.push(now);
  hits.set(ip, list);
  return list.length > 5;
}

const clean = (v, max = 200) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Aceita GOOGLE_SA_JSON (arquivo JSON inteiro) ou GOOGLE_SA_EMAIL + GOOGLE_SA_KEY,
// tolerando aspas sobrando e "\\n" literais ou quebras de linha reais.
function credenciais() {
  let email = process.env.GOOGLE_SA_EMAIL;
  let key = process.env.GOOGLE_SA_KEY || '';
  if (process.env.GOOGLE_SA_JSON) {
    const j = JSON.parse(process.env.GOOGLE_SA_JSON.trim());
    email = j.client_email;
    key = j.private_key;
  }
  key = String(key).trim().replace(/^["']|["']$/g, '').replace(/\\n/g, '\n').replace(/\r/g, '');
  const corpo = key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  if (!key.includes('BEGIN PRIVATE KEY') || corpo.length < 1000) {
    throw new Error('Chave privada ausente ou incompleta (use o campo private_key do JSON, ou GOOGLE_SA_JSON).');
  }
  return { email: (email || '').trim(), key };
}

const fail = (res, code, error) => res.status(code).json({ ok: false, error });

const ORIGENS = (process.env.ALLOWED_ORIGINS || 'https://wi-id.com,https://www.wi-id.com').split(',').map((s) => s.trim());

export default async function handler(req, res) {
  // CORS: o site fica no GitHub Pages (wi-id.com) e esta função na Vercel.
  const origin = req.headers.origin;
  if (origin && ORIGENS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).setHeader('Allow', 'POST, OPTIONS').end();
  if (origin && !ORIGENS.includes(origin)) return res.status(403).json({ ok: false, error: 'Origem não permitida.' });

  const d = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'desconhecido';

  if (d.website) return res.status(200).json({ ok: true }); // honeypot: finge sucesso
  if (limited(ip)) return fail(res, 429, 'Muitas tentativas. Tente novamente mais tarde.');

  const nome = clean(d.nome, 120);
  const whatsapp = clean(d.whatsapp, 30);
  const email = clean(d.email, 160);
  const momento = clean(d.momento);
  const origem = clean(d.origem, 200);
  const visitou = (Array.isArray(d.visitou) ? d.visitou : []).slice(0, 10).map((x) => clean(x, 60)).filter(Boolean);
  const tipo = (Array.isArray(d.tipo) ? d.tipo : []).map((t) => clean(t, 40)).filter((t) => TIPOS.includes(t));
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(clean(d.data_hora, 30));

  if (!nome || whatsapp.replace(/\D/g, '').length < 10 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fail(res, 400, 'Confira nome, WhatsApp e e-mail.');
  if (!MOMENTOS.includes(momento)) return fail(res, 400, 'Informe o momento do projeto.');
  if (!d.consentimento) return fail(res, 400, 'É necessário aceitar a Política de Privacidade.');
  if (!m) return fail(res, 400, 'Data e hora inválidas.');

  const [, y, mo, da, h, mi] = m.map(Number);
  const dow = new Date(Date.UTC(y, mo - 1, da)).getUTCDay();
  const minutos = h * 60 + mi;
  if (dow === 0 || dow === 6 || minutos < 9 * 60 || minutos + DURACAO_MIN > 18 * 60) {
    return fail(res, 400, 'Escolha um horário de segunda a sexta, entre 9h e 18h (Brasília).');
  }
  const pad = (n) => String(n).padStart(2, '0');
  const inicio = new Date(`${y}-${pad(mo)}-${pad(da)}T${pad(h)}:${pad(mi)}:00-03:00`);
  if (Number.isNaN(inicio.getTime()) || inicio.getTime() < Date.now() + 15 * 60e3) return fail(res, 400, 'Escolha um horário futuro.');
  const fim = new Date(inicio.getTime() + DURACAO_MIN * 60e3);

  try {
    const { email: saEmail, key } = credenciais();
    const auth = new google.auth.JWT({
      email: saEmail,
      key,
      scopes: ['https://www.googleapis.com/auth/calendar', 'https://www.googleapis.com/auth/gmail.send'],
      subject: CALENDAR_OWNER, // delegação em todo o domínio (Google Workspace)
    });
    const cal = google.calendar({ version: 'v3', auth });

    const fb = await cal.freebusy.query({
      requestBody: { timeMin: inicio.toISOString(), timeMax: fim.toISOString(), timeZone: 'America/Sao_Paulo', items: [{ id: 'primary' }] },
    });
    if ((fb.data.calendars?.primary?.busy || []).length) return fail(res, 409, 'Este horário já está ocupado. Escolha outro.');

    const quando = inicio.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'full', timeStyle: 'short' });
    const ev = await cal.events.insert({
      calendarId: 'primary',
      conferenceDataVersion: 1,
      sendUpdates: 'all',
      requestBody: {
        summary: `Consulta técnica WiiD · ${nome}`,
        description: `Tipo: ${tipo.join(', ') || '—'}\nMomento: ${momento}\nWhatsApp: ${whatsapp}\nE-mail: ${email}\nOrigem: ${origem || '—'}\nSoluções visitadas: ${visitou.join(', ') || '—'}`,
        start: { dateTime: inicio.toISOString(), timeZone: 'America/Sao_Paulo' },
        end: { dateTime: fim.toISOString(), timeZone: 'America/Sao_Paulo' },
        attendees: [{ email, displayName: nome }],
        conferenceData: { createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
      },
    });
    const meet = ev.data.hangoutLink || '';
    const consentimentoEm = new Date().toISOString();

    // Registro do consentimento (LGPD): log da função + e-mail para contato@
    console.log(JSON.stringify({ evento: 'consentimento_lgpd', nome, email, ip, consentimentoEm, origem }));

    const linhas = [
      ['Nome', nome], ['WhatsApp', whatsapp], ['E-mail', email], ['Tipo de projeto', tipo.join(', ') || '—'],
      ['Momento', momento], ['Consulta', quando], ['Meet', meet || '—'], ['Página de origem', origem || '—'], ['Soluções visitadas no site', visitou.join(', ') || '—'],
      ['Consentimento (Política de Privacidade)', `aceito em ${consentimentoEm} · IP ${ip}`],
    ];
    const html = `<h2>Nova consulta agendada pelo site</h2><table cellpadding="6">${linhas.map(([k, v]) => `<tr><td><b>${k}</b></td><td>${esc(String(v))}</td></tr>`).join('')}</table>`;
    const raw = [
      `From: WiiD Site <${CALENDAR_OWNER}>`,
      `To: ${MAIL_TO}`,
      `Reply-To: ${nome.replace(/[<>"]/g, '')} <${email}>`,
      `Subject: =?UTF-8?B?${Buffer.from(`Nova consulta WiiD · ${nome}`).toString('base64')}?=`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from(html).toString('base64'),
    ].join('\r\n');
    try {
      await google.gmail({ version: 'v1', auth }).users.messages.send({ userId: 'me', requestBody: { raw: Buffer.from(raw).toString('base64url') } });
    } catch (e) {
      console.error('Falha ao enviar e-mail interno (evento já criado):', e.message);
    }

    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('agendar falhou:', e.message);
    return fail(res, 500, 'Não foi possível agendar agora.');
  }
}
