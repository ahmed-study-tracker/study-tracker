// Reads a photo of notes with Gemini (free tier) and returns quiz questions.
// Swappable: server.js only calls readNotesImage(); the key comes from GEMINI_API_KEY.
import { makeQuestions } from './logic.js';

const PROMPT = (count) => `الصورة دي صفحة مذكرة. اقرأ النص اللي فيها بدقة (عربي أو إنجليزي) وبعدين اعمل منه ${count} أسئلة اختيار من متعدد من نفس المحتوى بس.
رجّع JSON بس بالشكل ده:
{"title":"عنوان قصير","text":"النص المقروء من الصورة","questions":[{"q":"السؤال","options":["أ","ب","ج","د"],"answer":0}]}
كل سؤال له 4 اختيارات بالظبط، و answer هو رقم الاختيار الصح (من 0 لـ 3). اكتب الأسئلة بنفس لغة المذكرة.`;

export function cleanQuestions(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const x of list) {
    const q = String(x?.q ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const options = Array.isArray(x?.options) ? x.options.map(o => String(o ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)) : [];
    const answer = Number(x?.answer);
    if (!q || options.length !== 4 || options.some(o => !o) || new Set(options).size !== 4) continue;
    if (!Number.isInteger(answer) || answer < 0 || answer > 3) continue;
    out.push({ q, options, answer, word: options[answer] });
  }
  return out;
}

export function parseDataUrl(s) {
  const m = /^data:(image\/(?:jpeg|png|webp|heic|heif));base64,([A-Za-z0-9+/=]+)$/.exec(String(s ?? ''));
  return m ? { mime: m[1], data: m[2] } : null;
}

export async function readNotesImage(photo, { count = 8, key = process.env.GEMINI_API_KEY, model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', fetchFn = fetch } = {}) {
  if (!key) { const e = new Error('NO_KEY'); e.code = 'NO_KEY'; throw e; }
  const img = parseDataUrl(photo);
  if (!img) { const e = new Error('BAD_IMAGE'); e.code = 'BAD_IMAGE'; throw e; }
  const r = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [{ inline_data: { mime_type: img.mime, data: img.data } }, { text: PROMPT(count) }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
    }),
    signal: AbortSignal.timeout(45000),
  });
  if (!r.ok) { const e = new Error('GEMINI_' + r.status); e.code = r.status === 429 ? 'BUSY' : 'FAIL'; throw e; }
  const j = await r.json();
  const raw = j?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  let obj;
  try { obj = JSON.parse(raw.replace(/^```json\s*|```\s*$/g, '')); } catch { const e = new Error('BAD_JSON'); e.code = 'FAIL'; throw e; }
  const text = String(obj?.text ?? '').trim().slice(0, 8000);
  let questions = cleanQuestions(obj?.questions).slice(0, count);
  if (questions.length < 2 && text.replace(/\s/g, '').length >= 60) questions = makeQuestions(text, { count });
  return { title: String(obj?.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 80), text, questions };
}
