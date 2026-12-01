// Turns a sentence into a design brief. Runs offline; the server's Claude reader returns the same shape.
export const ARTS = ['bloom', 'planet', 'glass', 'silk', 'tide'];
export const PALETTES = {
  bloom: { deep: '#04222b', mid: '#0c4250', soft: '#ffe9f1', ink: '#08222a', pop: '#ff7fb4', on: '#fff4f8' },
  planet: { deep: '#150b2c', mid: '#3a1f66', soft: '#f1e8ff', ink: '#1b0f35', pop: '#ffb28c', on: '#fbf5ff' },
  glass: { deep: '#2b0f3a', mid: '#5a1f6e', soft: '#fbe9f7', ink: '#2b0f3a', pop: '#ff9ad2', on: '#fff3fb' },
  silk: { deep: '#1c0f3a', mid: '#4a2a86', soft: '#f1eaff', ink: '#1c0f3a', pop: '#b79cff', on: '#faf6ff' },
  tide: { deep: '#04282e', mid: '#0d5560', soft: '#e6f7f5', ink: '#05272d', pop: '#7fe0d6', on: '#f2fffd' },
};
// [match, fallback name, headline, supporting line, artwork]
const KINDS = [
  [/coffee|cafe|espresso|roaster/, 'Northlight Coffee', 'Slow mornings', 'Roasted in small batches', 'silk'],
  [/restaurant|dinner|bistro|kitchen|food|pizza|burger|bakery|brunch/, 'Salt & Cedar', 'Come hungry', 'Open for lunch and dinner', 'bloom'],
  [/concert|gig|band|dj|music|album|live set|club night/, 'Low Orbit', 'Louder after dark', 'Live, one night only', 'planet'],
  [/film|cinema|movie|screening/, 'Fjord Film Week', 'See it big', 'New films, every night', 'planet'],
  [/festival/, 'Field Days', 'Stay for the encore', 'Music, food and late light', 'planet'],
  [/exhibition|gallery|museum|art show|photography/, 'Harbour Gallery', 'Night bloom', 'An exhibition of living light', 'bloom'],
  [/fashion|clothing|apparel|collection|boutique|dress|sneaker|shoes?/, 'Maison Ilo', 'Wear it soft', 'The new collection', 'silk'],
  [/skin ?care|beauty|cosmetic|perfume|fragrance|salon|spa/, 'Lumen Skin', 'Bare and bright', 'Skin care, simplified', 'glass'],
  [/gym|fitness|running|marathon|yoga|pilates|sport|training/, 'Halden Run Club', 'Find your pace', 'All levels welcome', 'tide'],
  [/app|software|startup|saas|launch|product|tech|headphone|speaker|phone|gadget/, 'Nova One', 'Hear the quiet', 'Designed to disappear', 'glass'],
  [/travel|hotel|resort|flight|beach|island|holiday/, 'Atoll House', 'Further than far', 'Rooms by the water', 'tide'],
  [/conference|summit|meetup|talk|workshop|webinar/, 'Frame Summit', 'Ideas in focus', 'Talks, workshops, people', 'glass'],
  [/real estate|apartment|property|homes?\b|interior|architect/, 'Alder & Stone', 'Room to breathe', 'Homes made well', 'silk'],
  [/school|course|academy|university|class/, 'Open Atelier', 'Learn by making', 'Courses for curious people', 'planet'],
  [/flower|florist|garden|plant/, 'Wild Stem', 'Cut this morning', 'Seasonal flowers', 'bloom'],
];
const MOODS = [['bloom', /pink|floral|flower|rose|bloom/], ['tide', /teal|aqua|green|sea|ocean/], ['planet', /space|cosmic|night|orange|planet/], ['glass', /glass|bubble|iridescent|plum|magenta/], ['silk', /purple|violet|lavender|silk|soft/]];
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const STOP = new Set('a an the for my our your make design create poster banner billboard ad advert of in on with and to please me need want new called named open sale event at from by it is i we price date show launch opening grand called film festival exhibition coffee concert music restaurant running club fashion headphones conference gym travel hotel app product'.split(' '));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function nameFrom(text) {
  const c = text.match(/(?:called|named)\s+["“']?([\p{L}0-9&' .-]{2,34}?)["”']?(?=[,.;!]|\s+(?:(?:with|in|for|price|and|on|at|from|offering|opening|opens)\b|[$€£\d])|$)/iu); if (c) return c[1].trim();
  const runs = text.match(/\p{Lu}[\p{L}0-9&'-]*(?:\s+(?:\p{Lu}|&)[\p{L}0-9&'-]*)*/gu) || [];
  return runs.map((r) => r.split(/\s+/).filter((w) => !new RegExp(`^${MONTH}$`, 'i').test(w)).join(' ').split(' ').filter((w, i, a) => !a.slice(0, i + 1).every((x) => STOP.has(x.toLowerCase()))).join(' ')).filter((r) => r.length > 2 && !STOP.has(r.toLowerCase())).sort((a, b) => b.length - a.length)[0] || null;
}

export function readBrief(text) {
  const t = ` ${text.toLowerCase()} `, kind = KINDS.find(([re]) => re.test(t)), quote = text.match(/["“]([^"”]{2,48})["”]/)?.[1];
  const url = text.match(/\b(?:https?:\/\/)?((?:www\.)?[a-z0-9-]+\.(?:com|co|io|org|net|studio|app|design|shop|cafe|club|art)(?:\/\S*)?)/i)?.[1] || '', phone = text.match(/\+?\d[\d ()-]{7,}\d/)?.[0]?.trim() || '';
  const rest = text.replace(phone, ' '), pct = rest.match(/(\d{1,2})\s?%/)?.[1], money = rest.match(/(?:[$€£]\s?\d+(?:,\d{3})*(?:\.\d\d)?|\d[\d,]*(?:\.\d\d)?\s?(?:usd|eur|gbp|dollars|euros|pounds))/i)?.[0] || rest.match(/(?:price|for|from|only)\s+(\d[\d,]*(?:\.\d\d)?)\b(?!\s*(?:%|people|days|am|pm))/i)?.[1];
  const date = rest.match(new RegExp(`\\b(?:\\d{1,2}(?:\\s?(?:-|to|until)\\s?\\d{1,2})?\\s+${MONTH}|${MONTH}\\s+\\d{1,2}(?:\\s?(?:-|to)\\s?\\d{1,2})?)(?:\\s+\\d{4})?`, 'i'))?.[0] || rest.match(/\b(?:this |every )?(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/i)?.[0] || '';
  const name = nameFrom(rest.replace(/["“][^"”]*["”]/g, ' ')) || kind?.[1] || 'Your brand', sale = /\bsale\b|% ?off|discount/.test(t), opening = /opening|opens|now open/.test(t);
  return {
    name: cap(name).slice(0, 30), headline: quote || (opening ? 'Now open' : sale && !kind ? 'The big sale' : kind?.[2] || 'Made to be seen'), sub: pct ? `${pct}% off everything` : sale ? 'Sale now on' : kind?.[3] || '', date: cap(date),
    price: money ? money.trim().replace(/\s?(usd|dollars)/i, '').replace(/^(\d)/, /eur/i.test(money) ? '€$1' : /gbp|pound/i.test(money) ? '£$1' : '$$$1').replace(/\s?(eur|euros|gbp|pounds)/i, '') : '', link: url || phone, art: MOODS.find(([, re]) => re.test(t))?.[0] || kind?.[4] || 'planet', source: 'offline',
  };
}

// Never trust a brief from outside: clamp it to what the layouts can set.
export function tidy(b) {
  const s = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  return { name: s(b.name, 30) || 'Your brand', headline: s(b.headline, 48) || 'Made to be seen', sub: s(b.sub, 48), date: s(b.date, 26), price: s(b.price, 12), link: s(b.link, 34), art: ARTS.includes(b.art) ? b.art : 'planet', source: b.source };
}

const COLORS = { red: '#f0385b', pink: '#ff7fb4', orange: '#ff9a62', yellow: '#ffd76a', green: '#39c08f', teal: '#35c6c0', blue: '#4f7dff', purple: '#9a6bff', violet: '#9a6bff', black: '#111014', white: '#ffffff', cream: '#fbf3e6', gray: '#8d8a99', grey: '#8d8a99' };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Offline editing orders. Returns what it changed, or nothing when it could not tell.
export function readChanges(text, items) {
  const live = items.filter((i) => i.kind === 'text' && !i.hidden && !i.dead), tx = (i) => i.text || i.read, has = (s) => live.find((i) => tx(i).toLowerCase().includes(s.toLowerCase().trim())), big = [...live].sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])[0], none = { ops: [], said: [] };
  const swap = text.match(/(?:replace|change)\s+["“']?(.+?)["”']?\s+(?:with|to|into)\s+["“']?(.+?)["”']?\s*[.!]?$/i);
  if (swap && has(swap[1])) { const it = has(swap[1]), up = !/[a-z]/.test(tx(it)); return { ops: [{ id: it.id, text: tx(it).replace(new RegExp(esc(swap[1].trim()), 'i'), up ? swap[2].trim().toUpperCase() : swap[2].trim()) }], said: [`Replaced "${swap[1].trim()}"`] }; }
  const gone = text.match(/(?:remove|hide|delete)\s+(?:the\s+)?["“']?(.+?)["”']?\s*[.!]?$/i);
  if (gone && has(gone[1])) return { ops: [{ id: has(gone[1]).id, hidden: true }], said: [`Removed "${gone[1].trim()}"`] };
  const num = text.match(/(?:price|cost)\D{0,12}([$€£]?\s?\d[\d,.]*)/i) || text.match(/^([$€£]\s?\d[\d,.]*)$/), price = live.find((i) => /[$€£]\s?\d/.test(tx(i))) || live.find((i) => /\b\d{2,}\b/.test(tx(i)) && !/\d{3}[\s-]\d{3}/.test(tx(i)));
  if (num && price) return { ops: [{ id: price.id, text: tx(price).replace(/([$€£]\s?)?\d[\d,.]*/, (m) => (/^[$€£]/.test(num[1]) ? num[1] : (m.match(/^[$€£]\s?/)?.[0] || '') + num[1])) }], said: [`Price is now ${num[1]}`] };
  const col = Object.keys(COLORS).find((c) => new RegExp(`\\b${c}\\b`, 'i').test(text));
  if (col) { const named = live.find((i) => tx(i).length > 2 && text.toLowerCase().includes(tx(i).toLowerCase())) || (/price/i.test(text) && price) || big; return named ? { ops: [{ id: named.id, color: COLORS[col] }], said: [`Made "${tx(named).slice(0, 24)}" ${col}`] } : none; }
  const head = text.match(/(?:headline|title)\s*(?:\bto\b|should say|says?\b|is\b|:)\s*["“']?(.+?)["”']?\s*[.!]?$/i);
  if (head && big) return { ops: [{ id: big.id, text: head[1] }], said: ['Changed the headline'] };
  const size = text.match(/\b(bigger|larger|smaller)\b/i); if (size) { const named = live.find((i) => text.toLowerCase().includes(tx(i).toLowerCase())) || (/price/i.test(text) && price) || big; return named ? { ops: [{ id: named.id, scale: size[1].toLowerCase() === 'smaller' ? 0.85 : 1.18 }], said: [`Made "${tx(named).slice(0, 24)}" ${size[1].toLowerCase()}`] } : none; }
  return none;
}
