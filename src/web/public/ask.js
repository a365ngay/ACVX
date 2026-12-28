/* Questions from the agent: reading them out of a reply and the card that answers them. */

import { S, $, app, h } from './ui.js';
import { tr, tf } from './i18n.js';
import { icon } from './icons.js';

/** acm-ask block (or AskUserQuestion input) -> [{ question, header, multi, options: [{ label, description }] }] */
export function normQuestions(list) {
  const arr = Array.isArray(list) ? list : list ? [list] : [];
  return arr.map((x) => ({
    question: String(x?.question ?? '').trim(),
    header: x?.header ? String(x.header) : null,
    multi: !!(x?.multiSelect ?? x?.multi),
    options: (Array.isArray(x?.options) ? x.options : [])
      .map((o) => (typeof o === 'string' ? { label: o } : { label: String(o?.label ?? ''), description: o?.description ? String(o.description) : null }))
      .filter((o) => o.label).slice(0, 6),
  })).filter((q) => q.question).slice(0, 6);
}

/**
 * Split the acm-ask blocks off a reply. Every block is removed (agents sometimes repeat it), and
 * questions repeated across blocks are kept once. While streaming, an unclosed block is hidden too.
 */
export function extractAsk(text) {
  let s = String(text ?? '');
  const questions = [];
  const seen = new Set();
  let found = false;
  s = s.replace(/```acm-ask[^\n]*\n([\s\S]*?)```/g, (_, body) => {
    found = true;
    try {
      const j = JSON.parse(body);
      for (const q of normQuestions(j.questions ?? j)) {
        if (seen.has(q.question)) continue;
        seen.add(q.question);
        questions.push(q);
      }
    } catch { /* not JSON: drop the block, ask nothing */ }
    return '';
  });
  // acm-next: what you will likely send next, offered in the message box (Tab), not shown in the reply
  let next = null;
  s = s.replace(/```acm-next[^\n]*\n([\s\S]*?)```/g, (_, body) => {
    found = true;
    const t = body.replace(/\s+/g, ' ').trim().replace(/^["“'`]+|["”'`]+$/g, '').trim();
    if (t) next = t.slice(0, 300);
    return '';
  });
  // acm-plan: the agent's step list, already shown as the checklist card (plan.mjs)
  s = s.replace(/```acm-plan[^\n]*\n[\s\S]*?```/g, () => { found = true; return ''; });
  // while streaming: an unclosed block, or one whose fence is still being typed ("```acm-ne")
  let open = s.search(/```acm-(ask|next|plan)/);
  if (open < 0) open = s.search(/```a(c(m(-[a-z]*)?)?)?$/);
  if (open >= 0) s = s.slice(0, open);
  if (found || open >= 0) s = s.trim();
  return { clean: s, questions: questions.length ? questions.slice(0, 6) : null, next: questions.length ? null : next };
}

/**
 * Question card like the Claude app: one block per question, options as buttons (several for a
 * multi-select), an "other" field, and a send button that answers in the chat.
 * active=false: an earlier question, shown read-only.
 */
/**
 * What you answered to a question card: saved with your reply (answers), or, for replies sent
 * before that was saved, read back from the reply text ("Header: choice" lines or one choice).
 */
export function answersFor(questions, reply) {
  if (!reply) return null;
  if (Array.isArray(reply.answers) && reply.answers.length) return questions.map((_, i) => reply.answers[i] ?? null);
  const text = String(reply.text ?? '').trim();
  if (!text) return null;
  const lines = text.split('\n');
  return questions.map((q, i) => {
    let ans;
    if (questions.length === 1) ans = text;
    else {
      const key = q.header ?? q.question;
      const line = lines.find((l) => l.startsWith(`${key}:`)) ?? null;
      if (!line) return null;
      ans = line.slice(key.length + 1).trim();
    }
    const parts = ans.split(/;\s*/).filter(Boolean);
    const labels = new Set(q.options.map((o) => o.label));
    const picks = parts.filter((p) => labels.has(p));
    const other = parts.filter((p) => !labels.has(p)).join('; ');
    return picks.length || other ? { picks, other: other || undefined } : null;
  });
}

export function askCard(questions, { active = true, profile, answered = null } = {}) {
  const picks = questions.map(() => new Set());
  const others = questions.map(() => '');
  const card = h('div', { class: `ask-card${active ? '' : ' done'}`, role: 'group', 'aria-label': tr('Agent cần bạn quyết định') });
  const submit = h('button', { class: 'btn primary small', type: 'button', disabled: true }, tr('Gửi trả lời'));
  const sync = () => { submit.disabled = !questions.every((_, i) => picks[i].size || others[i].trim()); };
  const hasAnswer = !active && answered?.some(Boolean);
  card.classList.toggle('answered', Boolean(hasAnswer));
  card.append(h('div', { class: 'ask-head' }, icon('message', { size: 14 }), tf`${profile ?? 'Agent'} cần bạn quyết định`,
    hasAnswer ? h('span', { class: 'ask-status' }, icon('check', { size: 13 }), tr('Đã trả lời')) : null));
  questions.forEach((q, i) => {
    const opts = h('div', { class: 'ask-opts' });
    q.options.forEach((o, k) => {
      const b = h('button', { class: 'ask-opt', type: 'button', disabled: !active, 'aria-pressed': 'false' },
        h('span', { class: 'ask-mark' }, q.multi ? '' : String(k + 1)),
        h('span', { class: 'ask-text' }, h('span', { class: 'ask-label' }, o.label), o.description ? h('span', { class: 'ask-desc' }, o.description) : null));
      b.addEventListener('click', () => {
        const had = picks[i].has(o.label); // a second click takes the choice back
        if (!q.multi) picks[i].clear();
        if (had) picks[i].delete(o.label); else picks[i].add(o.label);
        for (const el of opts.children) {
          const lab = el.querySelector('.ask-label')?.textContent;
          el.setAttribute('aria-pressed', String(picks[i].has(lab)));
        }
        sync();
        // a single question with one choice: answer straight away, like the Claude app
        if (!had && questions.length === 1 && !q.multi && !others[0].trim()) submit.click();
      });
      if (hasAnswer && answered[i]?.picks?.includes(o.label)) { b.setAttribute('aria-pressed', 'true'); b.classList.add('chosen'); }
      opts.append(b);
    });
    const other = h('input', { type: 'text', class: 'ask-other', placeholder: tr('Khác: tự nhập câu trả lời…'), disabled: !active, 'aria-label': tf`Câu trả lời khác cho: ${q.question}` });
    if (hasAnswer && answered[i]?.other) { other.value = answered[i].other; other.classList.add('chosen'); } else if (hasAnswer) other.hidden = true;
    other.addEventListener('input', () => { others[i] = other.value; sync(); });
    other.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !submit.disabled) { e.preventDefault(); submit.click(); } });
    card.append(h('div', { class: 'ask-q' },
      h('div', { class: 'ask-question' }, q.header ? h('span', { class: 'ask-chip' }, q.header) : null, q.question, q.multi ? h('span', { class: 'ask-hint' }, tr(' (chọn nhiều)')) : null),
      opts, other));
  });
  if (active) {
    submit.addEventListener('click', () => {
      if (S.streaming) return;
      const lines = questions.map((q, i) => {
        const ans = [...picks[i], others[i].trim()].filter(Boolean).join('; ');
        return questions.length === 1 ? ans : `${q.header ?? q.question}: ${ans}`;
      });
      card.classList.add('done', 'answered');
      for (const el of card.querySelectorAll('button, input')) el.disabled = true;
      $('#input').value = lines.join('\n');
      // saved with your message, so the card shows what you chose when the chat is reopened
      app.send({ answers: questions.map((_, i) => ({ picks: [...picks[i]], ...(others[i].trim() ? { other: others[i].trim() } : {}) })) });
    });
    card.append(h('div', { class: 'ask-foot' }, h('span', { class: 'hint' }, tr('Hoặc trả lời bằng ô nhập bên dưới')), submit));
  }
  return card;
}
