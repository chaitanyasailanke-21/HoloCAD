const UNITS: Record<string, number> = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const FILLER = /\b(please|could you|can you|would you|i want to|i want|i need|i'd like|let's|just|um|uh|okay|ok|hey holocad|holocad|jarvis)\b/g;

/** Lower case, spoken numbers as digits, units and symbols in one spelling. */
export function normalize(input: string): string {
  let text = ` ${input.toLowerCase()} `
    .replace(/[’`]/g, "'").replace(/°/g, ' degrees ').replace(/ω|Ω/g, ' ohm ').replace(/µ|μ/g, 'u').replace(/×/g, ' x ')
    .replace(/([a-z])-([a-z0-9])/g, '$1 $2').replace(/(\d)-([a-z])/g, '$1 $2').replace(/(\d),(\d{3})/g, '$1$2')
    .replace(/(\d)"/g, '$1 inches').replace(/[?!;:"()]/g, ' ').replace(/,/g, ' , ').replace(/\.(?!\d)/g, ' . ')
    // Spellings that speech recognition often produces for part names.
    .replace(/\be\.? ?s\.? ?p\.?(?=\s*(\d|thirty|cam))/g, 'esp').replace(/\bg\.? ?p\.? ?i\.? ?o\b/g, 'gpio').replace(/\bl\.? ?e\.? ?d\b/g, 'led').replace(/\b(read|red) sense\b/g, 'redsense')
    .replace(FILLER, ' ');
  text = text.replace(/\bhalf a (metre|meter)\b/g, '500 mm').replace(/\ba (metre|meter|centimetre|centimeter|millimetre|millimeter)\b/g, '1 $1');
  const out: string[] = [];
  const words = text.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const read = readNumber(words, i);
    if (read) {
      out.push(String(read.value));
      i = read.next - 1;
    } else out.push(words[i]);
  }
  return out.join(' ')
    .replace(/(\d)\s*(millimet(?:er|re)s?|mm)\b/g, '$1 mm').replace(/(\d)\s*(centimet(?:er|re)s?|cms?)\b/g, '$1 cm').replace(/(\d)\s*(met(?:er|re)s?|m)\b/g, '$1 m')
    .replace(/(\d)\s*(inch(?:es)?|in)\b(?=\s*(?:$|[a-z,.]))/g, '$1 inches').replace(/(\d)\s*(feet|foot|ft)\b/g, '$1 ft')
    .replace(/(\d)\s*(?:deg|degrees?)\b/g, '$1 degrees')
    .replace(/\s+/g, ' ').trim();
}

/** Reads "two hundred and fifty", "thirty two" or "two point five" starting at one word. */
function readNumber(words: readonly string[], at: number): { value: number; next: number } | null {
  let i = at;
  let total = 0;
  let current = -1;
  while (i < words.length) {
    const word = words[i];
    if (word in UNITS && (current < 0 || (current === 0 && total > 0) || (current >= 20 && current % 10 === 0 && UNITS[word] > 0 && UNITS[word] < 10) || (current >= 100 && current % 100 === 0))) current = Math.max(current, 0) + UNITS[word];
    else if (word in TENS && (current < 0 || current % 100 === 0)) current = Math.max(current, 0) + TENS[word];
    else if (word === 'hundred' && current > 0) current *= 100;
    else if (word === 'thousand' && current > 0) { total += current * 1000; current = 0; }
    else if (word === 'and' && current >= 100 && (words[i + 1] in UNITS || words[i + 1] in TENS)) { i++; continue; }
    else break;
    i++;
  }
  if (current < 0) return null;
  let value = total + current;
  if (words[i] === 'point' && words[i + 1] in UNITS) {
    let digits = '';
    for (i++; words[i] in UNITS && UNITS[words[i]] < 10; i++) digits += UNITS[words[i]];
    value = Number(`${value}.${digits}`);
  }
  return { value, next: i };
}
