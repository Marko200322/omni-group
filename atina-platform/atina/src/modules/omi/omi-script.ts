/** Serbian Cyrillic ⇄ Latin. Keyword engines run on Latin; replies go back in the visitor's script. */

const CYR_TO_LAT: Record<string, string> = {
  А: 'A', Б: 'B', В: 'V', Г: 'G', Д: 'D', Ђ: 'Đ', Е: 'E', Ж: 'Ž', З: 'Z', И: 'I', Ј: 'J', К: 'K', Л: 'L',
  Љ: 'Lj', М: 'M', Н: 'N', Њ: 'Nj', О: 'O', П: 'P', Р: 'R', С: 'S', Т: 'T', Ћ: 'Ć', У: 'U', Ф: 'F', Х: 'H',
  Ц: 'C', Ч: 'Č', Џ: 'Dž', Ш: 'Š',
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'đ', е: 'e', ж: 'ž', з: 'z', и: 'i', ј: 'j', к: 'k', л: 'l',
  љ: 'lj', м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ћ: 'ć', у: 'u', ф: 'f', х: 'h',
  ц: 'c', ч: 'č', џ: 'dž', ш: 'š',
};

const LAT_DIGRAPHS: Array<[string, string]> = [
  ['Lj', 'Љ'], ['LJ', 'Љ'], ['lj', 'љ'], ['Nj', 'Њ'], ['NJ', 'Њ'], ['nj', 'њ'], ['Dž', 'Џ'], ['DŽ', 'Џ'], ['dž', 'џ'],
];

const LAT_TO_CYR: Record<string, string> = Object.fromEntries(
  Object.entries(CYR_TO_LAT)
    .filter(([, lat]) => lat.length === 1)
    .map(([cyr, lat]) => [lat, cyr]),
);

export function omiHasCyrillic(text: string): boolean {
  return /[\u0400-\u04FF]/.test(text);
}

export function omiToLatin(text: string): string {
  if (!omiHasCyrillic(text)) return text;
  return [...text].map((ch) => CYR_TO_LAT[ch] ?? ch).join('');
}

/** Wrap text that must stay Latin (product names, URLs) when a reply is converted to Cyrillic. */
export function omiKeepLatin(text: string): string {
  return `\uE000${text}\uE001`;
}

function latinWordToCyrillic(word: string): string {
  // URLs, anchors, emails, SKU ids and tokens with non-Serbian letters stay as written.
  if (/[/#@]|https?:|[qwxyQWXY]/.test(word) || /^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(word)) return word;
  let out = '';
  for (let i = 0; i < word.length; i++) {
    const pair = word.slice(i, i + 2);
    const digraph = LAT_DIGRAPHS.find(([lat]) => lat === pair);
    if (digraph) {
      out += digraph[1];
      i++;
      continue;
    }
    out += LAT_TO_CYR[word[i]] ?? word[i];
  }
  return out;
}

/** Final pass for a composed reply: convert to Cyrillic outside protected spans, then drop the markers. */
export function omiFinalizeScript(text: string, cyrillic: boolean): string {
  if (!cyrillic) return text.replace(/[\uE000\uE001]/g, '');
  return text
    .split(/(\uE000[^\uE001]*\uE001)/)
    .map((segment) => {
      if (segment.startsWith('\uE000')) return segment.slice(1, -1);
      return segment.replace(/[^\s()[\],.;:!?"'«»„“”–—]+/g, (word) => latinWordToCyrillic(word));
    })
    .join('');
}
