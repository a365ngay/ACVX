/*
 * How much of a quota is left, as the page may show it: a number only where the provider told one. What is not known is
 * said to be not known; it is never "all of it is left". The providers tell the used share, and that is what is kept and
 * what accounts are chosen by (`usedPercent`): only here it is turned round.
 */
import { tf } from './i18n.js';
import { leftNumber } from './quota-left.js';

export { isOld, leftLevel, leftShare, scarcest, toldAt } from './quota-left.js';

export const leftText = (left) => tf`còn ${leftNumber(left)}%`;
