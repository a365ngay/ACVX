/*
 * Keyboard path through the permission cards. Focus goes to the card, never to its "allow" button:
 * an Enter you were about to send a message with must not approve anything. It only moves when you
 * were not doing something else (typing a message, reading further up); Alt+A goes there any time.
 */

/** Is it fine to move the focus to a card that just appeared? */
export function mayTakeFocus(doc, { input, near }) {
  if (!near || doc.querySelector('dialog[open], .perm-menu:not([hidden])')) return false;
  const el = doc.activeElement;
  return !el || el === doc.body || (el === input && !input.value.trim());
}

/** The card to go to: the first that waits, or the one after the card you are in. */
export function nextCard(cards, current) {
  return cards[(cards.indexOf(current) + 1) % cards.length] ?? null;
}

export function approvalKeys({ doc, input, box, following, jump, moving = () => {} }) {
  const cards = () => [...box.querySelectorAll('.appr-card.waiting')];
  const current = () => doc.activeElement?.closest?.('.appr-card.waiting') ?? null;
  let went = null; // the card you went to yourself, not one the focus was put on as it appeared
  const go = (card, scroll = true) => {
    went = scroll ? card : null;
    // what does not fit can be scrolled with the keyboard too
    for (const el of card.querySelectorAll('.appr-detail, .appr-files')) if (el.scrollHeight > el.clientHeight) el.tabIndex = 0;
    card.focus({ preventScroll: true });
    if (scroll) { moving(); card.scrollIntoView({ block: 'nearest' }); }
  };
  const sync = () => { const n = cards().length; jump.classList.toggle('needs-you', n > 0); return n; };
  const next = () => { const card = nextCard(cards(), current()); if (card) go(card); return Boolean(card); };
  return {
    sync,
    next,
    /** The card you went to and are still in: it has to stay in sight. */
    here: () => (went && current() === went ? went : null),
    /** A new card, once it is on the page. */
    shown(card) {
      sync();
      if (card.isConnected && card.classList.contains('waiting') && mayTakeFocus(doc, { input, near: following() })) go(card, false);
    },
    /** A card was answered; `mine`: with its own buttons, so the focus was in it. */
    settled(mine) {
      sync();
      const el = doc.activeElement;
      if (!mine || (el && el !== doc.body)) return; // you went on to something else
      if (!next()) input.focus({ preventScroll: true });
    },
    onKey(e) {
      // you start to write just after the card took the focus: the letter goes to your message, as this key is not done yet
      if (e.target === e.currentTarget && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.altKey && !e.metaKey) return input.focus({ preventScroll: true });
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation(); // only leaves the card: the turn goes on waiting
      input.focus({ preventScroll: true });
    },
  };
}
