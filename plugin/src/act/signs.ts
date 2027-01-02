/**
 * What pressing a button would mean. This is a judgment from words on a page, so it only ever lets through what it
 * knows: a label has to be on a list as a whole, and anything else is unclear and waits for the person.
 */
import { clean } from '../private/redact.ts';

export interface Around {
  /** All the words on the button, also the ones for screen readers. */ labels: string[];
  /** Text of the form or the part of the page it is in. */ near: string;
  /** All visible text. */ page: string; url: string;
  /** The page has a field for a card, or a part from a payment company. */ pays: boolean;
  /** Labels of fields beside it. */ fields: { label: string; type: string }[];
  /** A part of the form could not be read. */ unread: boolean;
  /** A form that only asks for a page, such as a search. */ asks?: boolean;
}
/** buys and agrees: only the person presses it. unclear: it waits for the person. */
export type Meaning = 'plain' | 'unclear' | 'buys' | 'agrees';
export interface Sense { means: Meaning; message: boolean; /** It puts something in a basket or leads to the order form. */ order: boolean; /** It only changes what is shown. */ looks: boolean }

const flat = (s: string) => clean(s).normalize('NFKC').toLowerCase().replace(/[’‘]/g, '\'').replace(/[^\p{L}\p{N}'&$£€]+/gu, ' ').trim();
const whole = (list: string) => new RegExp(`^(?:${list})$`, 'u');

const BUYS = /\b(?:buy|purchase|pay|pays|payment|place (?:my |your |the |an )?(?:order|bid)|order (?:now|and|with)|(?:send|submit|confirm|complete|finish|finalise|finalize) (?:my |your |the )?(?:order|booking|purchase|reservation|payment|checkout)|book|reserve|donate|bid|subscribe|upgrade|renew|start (?:my |your )?(?:free )?trial|try (?:it )?free|transfer|deposit|withdraw|invest|trade|rent|hire)\b|[$£€]\s?\d|^order$|\bkaufen\b|\bbestellen\b|zahlungspflichtig|\bacheter\b|\bpayer\b|\bcommander\b|\bcomprar\b|\bpagar\b|\bacquista\b|\bkopen\b|\bbetalen\b|\bköp\b|\bkøb\b|\bzapłać\b|\bkup\b|купить|оплатить|购买|支付|購入|注文/u;
const AGREES = /\b(?:agree|agreed|accept|consent|sign|e ?sign|signature|authori[sz]e|i understand|create (?:my |an |your )?account|sign up|register|join|enrol|enroll|open (?:an )?account|akzeptieren|zustimmen|accepter|aceptar|accetta|accepteren)\b/u;
/** They only change what is shown. */
const LOOKS = whole('search|search (?:the )?site|find|go|filter|filters|apply filters?|clear filters?|sort|show|show (?:more|all|less|results|details)|view|view (?:more|all|details)|see (?:more|all|details)|load more|more|next page|previous page|previous|back|menu|open menu|close|expand|collapse|refresh|reject all|decline|no thanks|only necessary');
const SENDS = whole('(?:send|submit|post|reply|publish|comment|add|share)(?: (?:now|it|form|the form|message|a message|your message|email|reply|comment|a comment|request|enquiry|inquiry|question|feedback|answer|answers|report|review))?');
/** What they lead to depends on the page they are on. */
const ONWARD = whole('next|next step|continue|proceed|save|save (?:changes|draft|and continue|settings|details)|update|update (?:details|profile|basket|cart)|ok|done|check availability|get (?:a )?quote|calculate');
const BASKET = whole('add(?: this| item)? to (?:my |your |the )?(?:basket|cart|bag|trolley)|(?:go to |proceed to |continue to |view |see )?(?:checkout|check out|basket|cart|bag|trolley)|update (?:basket|cart|quantity)|remove from (?:basket|cart)');
const MESSAGE = /\b(?:send|reply|post|publish|comment|share|forward|tweet)\b/u;

const MONEY = /(?:[$£€¥₹₩₽]|\b(?:usd|gbp|eur|chf|cad|aud|jpy|inr|sek|nok|dkk|pln)\b)\s?\d|\d\s?(?:[$£€¥₹₩₽]|\b(?:usd|gbp|eur|chf|cad|aud|jpy|inr|sek|nok|dkk|pln|kr|zł)\b)/iu;
const TOTAL = /\b(?:sub-?total|total|amount due|to pay|order summary)\b/iu;
const TERMS = /\bby (?:clicking|pressing|continuing|submitting|signing|placing|using|proceeding|tapping|selecting|sending)\b|\bi (?:have read|agree|accept|confirm|consent)\b|\byou (?:agree|accept|consent|authori[sz]e)\b|terms (?:and|&) conditions|terms of (?:service|use|sale)|\blegally\b|\bbinding\b|free trial|\bsubscription\b|renews? (?:automatically|every|each)|cancel any ?time|non.?refundable/iu;
const PAY_URL = /check-?out|payment|billing|\/pay(?:\/|$|\?)|\/order(?:\/|$|\?)|purchase|subscribe/i;
/** A box that says yes to something is the person's to tick. */
export const isTerms = (label: string): boolean => TERMS.test(label) || AGREES.test(flat(label)) || /\b(?:terms|conditions|policy|contract|agreement)\b/i.test(label);

export function senseOf(a: Around): Sense {
  const labels = [...new Set(a.labels.map(flat).filter(Boolean))], any = (r: RegExp) => labels.some(l => r.test(l)), all = (r: RegExp) => labels.length > 0 && labels.every(l => r.test(l));
  const message = any(MESSAGE) || a.fields.some(f => /^(?:to|cc|bcc|recipients?|send to)\b/i.test(f.label.trim())), order = any(BASKET);
  const is = (means: Meaning): Sense => ({ means, message, order, looks: means === 'plain' && all(LOOKS) });
  if (any(BUYS)) return is('buys');
  if (any(AGREES)) return is('agrees');
  // A page that takes payment, or shows what there is to pay, is an order whatever its button says.
  const near = MONEY.test(a.near), priced = MONEY.test(a.page);
  if (!order && (a.pays || near || (priced && (TOTAL.test(a.page) || PAY_URL.test(a.url))) || (priced && all(ONWARD)))) return is('buys');
  // With a price elsewhere on the page only a plain search form is certain.
  if (all(LOOKS)) return is(!priced || (a.asks && a.fields.some(f => /^(?:text|search)$/.test(f.type))) ? 'plain' : 'unclear');
  if (a.fields.some(f => f.type === 'checkbox' && isTerms(f.label)) || TERMS.test(a.near)) return is(order ? 'unclear' : 'agrees');
  if (a.unread) return is('unclear');
  if (all(BASKET)) return is('plain');
  if (all(SENDS)) return is(priced || PAY_URL.test(a.url) ? 'unclear' : 'plain');
  if (all(ONWARD)) return is(PAY_URL.test(a.url) ? 'unclear' : 'plain');
  return is('unclear');
}

const CODE_WORD = /\b(?:codes?|otp|passcode|pin|2fa|verification|verify|one.?time|sign.?in|log.?in|security|authentication|código|kode|codice)\b/iu;
/** Covers what looks like a sign-in code, such as one in an inbox. */
export function coverCodes(text: string): string {
  return text.replace(/(?<![\p{L}\p{N}.,£$€/-])(?:[A-Z]{1,2}-)?(?:\d{4,8}|\d{3}[ -]\d{3}|(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,8})(?![\p{L}\p{N}/-]|[.,]\d)/gu, (m, at: number) => !/^(?:19|20)\d\d$/.test(m) && (CODE_WORD.test(text.slice(Math.max(0, at - 160), at)) || CODE_WORD.test(text.slice(at + m.length, at + m.length + 60))) ? '[code]' : m);
}
/** A link normally only opens a page. With these words it may do something. */
const DOES = /\b(?:confirm|delete|remove|cancel|unsubscribe|approve|log ?out|sign ?out|vote|close (?:my )?account|activate|deactivate|one.?click)\b/u;
export const linkDoes = (labels: string[]): boolean => labels.map(flat).some(l => DOES.test(l) || BUYS.test(l) || AGREES.test(l));
