import { omiToLatin } from './omi-script';

/** Languages with deterministic (no-model) Omi reply templates. */
export type OmiReplyLanguage = 'en' | 'sr' | 'de';

/** Visitor writes outside en/sr/de: fr/es/it/pt get a localized limit notice, everything else the English one. */
export type OmiOutsideLocaleHint = 'fr' | 'es' | 'it' | 'pt' | 'other';

export type OmiVisitorLanguage =
  | OmiReplyLanguage
  | 'fr'
  | 'es'
  | 'it'
  | 'pt'
  | 'pl'
  | 'tr'
  | 'nl'
  | 'ru'
  | 'uk'
  | 'bg'
  | 'mk'
  | 'ar'
  | 'he'
  | 'zh'
  | 'ja'
  | 'ko'
  | 'el'
  | 'hi'
  | 'th'
  | 'other';

const LANGUAGE_NAMES: Partial<Record<OmiVisitorLanguage, string>> = {
  fr: 'French',
  es: 'Spanish',
  it: 'Italian',
  pt: 'Portuguese',
  pl: 'Polish',
  tr: 'Turkish',
  nl: 'Dutch',
  ru: 'Russian',
  uk: 'Ukrainian',
  bg: 'Bulgarian',
  mk: 'Macedonian',
  ar: 'Arabic',
  he: 'Hebrew',
  zh: 'Chinese',
  ja: 'Japanese',
  ko: 'Korean',
  el: 'Greek',
  hi: 'Hindi',
  th: 'Thai',
};

export function omiVisitorLanguageName(lang: OmiVisitorLanguage): string | null {
  return LANGUAGE_NAMES[lang] ?? null;
}

type WordList = { strong: Set<string>; weak: Set<string> };

/**
 * Strong words identify a language on their own; weak words are short or shared with neighbouring
 * languages (Serbian "mi"/"je"/"na" also occur in Spanish, Italian, Polish…) and count half.
 */
function words(strong: string, weak = ''): WordList {
  const split = (s: string) => new Set(s.split(/\s+/).filter(Boolean));
  return { strong: split(strong), weak: split(weak) };
}

// Latin lists are diacritic-folded; tokens are folded before lookup and diacritics score separately.
const LATIN_WORDS: Record<'sr' | 'de' | 'en' | 'es' | 'pt' | 'fr' | 'it' | 'pl' | 'tr' | 'nl', WordList> = {
  sr: words(
    'sta kako treba trebam trebaju trebalo hvala molim cijena cenu usluge usluga uslugu projekat projekta racun ' +
      'narudzba narudzbina porudzbina porudzbinu koliko kosta kostaju imam imamo imate mali malu male mala malo ' +
      'sajt sajta sajtu sajtove preporucujete preporucujes preporuka preporucite zdravo pozdrav dobar dobro dan ' +
      'koji koja koje kakav kakva kada kad gde gdje zasto mogu moze mozete mozemo placanje platiti platim karticom ' +
      'kartica uplata uplatom uplatu isporuka isporuke isporuku traje firmu fakturu pdv povrat novca novac mene ' +
      'rezervacije rezervacija ordinacija stomatolog zubar paketi paketa radimo nemamo hocu zelim zelimo nesto ' +
      'sve jos samo jer ovo ovaj ova taj danas sutra juce bilo bio bila nije nisam ste smo vec vise treba cao ' +
      'mesecno jednokratno nalog narudzbe uplate daj pokreni posalji proveri pogledaj napravi lista listu ' +
      'otvorene otvorenih tiket tiketa tiketi izvestaj stanje klijent klijenta klijentu klijenti ponudi ponudim ' +
      'ponuda pitanje popust ima pita novih novi novo platio platila poslednju poslednji uradi zasto pomoc',
    'je su za na sa od da li ili ali kao nam nas vas vam mi ja online restoran klinika cena cene firma faktura ' +
      'kontakt sam',
  ),
  de: words(
    'und der die das dem wir sie ich ist sind nicht mit fur welche welches welchen kostet kosten guten bitte ' +
      'danke konnen kann mochten mochte unser unsere unseren mitarbeiter mitarbeitern unternehmen betrieb ' +
      'handwerksbetrieb uber empfehlen empfehlung preis preise viel lange dauert dauer zahlen bezahlen karte ' +
      'kreditkarte uberweisung rechnung mehrwertsteuer ust auf ein eine einen einem einer bei haben hat mehr ' +
      'anfragen gibt oder auch noch ihr ihre ihnen lieferung leistung leistungen paketen webseite zahnarzt ' +
      'ruckerstattung geld gruss gott servus moin zu im vom zum zur sehr gerne brauche brauchen suche suchen',
    'es was des den in an tag hallo wie praxis',
  ),
  en: words(
    'the and are what which how much can we my our you your does package packages price prices cost costs buy ' +
      'pay card bank transfer delivery take long hi hello hey need want run small have has it this that for with ' +
      'should would could please thanks thank invoice vat refund clinic business company people all per hours ' +
      'hour month day two get there their they them be been will about from by at if or not yes just also any ' +
      'some more many when where who why here like looking offer services service help start include included ' +
      'includes did were am our employees spend copying data',
    'a i in to on me so an do no is of website online restaurant hotel shop team plan',
  ),
  es: words(
    'hola gracias cuanto cuesta cuestan precio precios una los las el sus cual recomienda recomiendan ' +
      'recomendar tarjeta factura contacto hablar buenos tengo tenemos necesito necesitamos quiero queremos ' +
      'pequena puedo puede pueden tiene tienen hacer hay muy usted ustedes nuestro nuestra clinica pagina ' +
      'servicio servicios paquete paquetes cuando tambien pero mas y donde',
    'para mi su es con por como que del al pago empresa entrega persona negocio restaurante pequeno dias ' +
      'transferencia reembolso web sitio',
  ),
  pt: words(
    'ola obrigado obrigada custa custam preco precos uma os seu sua recomenda cartao fatura contato falar bom ' +
      'tenho temos preciso precisamos quero queremos meu minha nao voce voces em ao pelo pela isso este muito ' +
      'servico servicos pacote pacotes tambem',
    'para quanto qual pagamento empresa entrega reembolso transferencia negocio restaurante pequeno com do da ' +
      'dos das no na e um as dia mais site web',
  ),
  fr: words(
    'bonjour bonsoir merci salut combien coute coutent prix pour une votre vos notre nous vous est sont avec ' +
      'dans sur pas qui quel quelle quels recommandez recommander recommande paiement payer virement facture ' +
      'entreprise livraison remboursement contactez parler humain bonne journee voudrais aimerais besoin avons ' +
      'avez suis mon ma mes tres aussi peut pouvez faut cette ce petit petite',
    'je des les que un le la du au aux et ou mais site web carte restaurant',
  ),
  it: words(
    'ciao grazie costa costano prezzo prezzi gli suo sua sito quale consiglia consigliate consigli pagare carta ' +
      'bonifico fattura azienda consegna rimborso contatto parlare buongiorno buonasera vorrei abbiamo siamo ' +
      'della dello delle nel nella che mio mia nostro nostra piccolo piccola ristorante dentistico posso puoi ' +
      'potete servizio servizi pacchetto pacchetti anche molto',
    'quanto per una il le pagamento con non come ma di un e ho sono quando web',
  ),
  pl: words(
    'dzien dobry czesc ile kosztuje kosztuja ceny strona strone stronie internetowa internetowej dla jest czy ' +
      'chcialbym chcialabym chcemy potrzebuje potrzebujemy mam firmy fakture platnosc platnosci przelew ' +
      'przelewem dostawa zwrot restauracja restauracji jak w oraz pan pani panstwo prosze dziekuje witam ' +
      'polecacie polecasz pakiet pakietu uslugi jaki jaka jakie ktory ktora ktore bardzo sie mozna',
    'cena firma faktura karta karte kontakt mamy co to z na do i nie nas mi ja od za po ze',
  ),
  tr: words(
    'merhaba selam tesekkurler tesekkur ederim kadar fiyat fiyati fiyatlar sitesi icin bir bu yok nasil odeme ' +
      'kredi havale sirket teslimat iade iletisim konusmak kucuk benim bizim isletme hizmet hizmetler paketi ' +
      'lutfen evet hayir istiyorum istiyoruz ihtiyacim gerekiyor ile cok tavsiye onerirsiniz musunuz misiniz ' +
      'ne nedir',
    've mi mu var kart fatura restoran paket de da site web',
  ),
  nl: words(
    'goedendag goedemorgen hoi dank bedankt hoeveel kost prijs prijzen voor een het van ik jullie uw onze zijn ' +
      'niet wat hoe bedrijf betaling betalen kaart overschrijving factuur levering terugbetaling klein kleine ' +
      'graag willen heb hebben hebt kunnen aanbevelen raden aan pakket pakketten ook maar dat',
    'hallo kosten de we u ons is met website restaurant wil kan en er die',
  ),
};

const CYRILLIC_WORDS: Record<'ru' | 'uk' | 'bg' | 'mk', WordList> = {
  ru: words(
    'здравствуйте привет добрый сколько стоит стоимость цена нужен нужна нужно хотим хочу хотел хотела можно ' +
      'могу мы вы ваш ваша наш наша это что заказ маленький маленькая небольшой небольшая рекомендуете ' +
      'посоветуете спасибо пожалуйста есть сделать картой оплатить',
    'для нам как и в не оплата карта доставка ресторан ресторана компания бизнес пакет или у по с от на за счет сайт',
  ),
  uk: words(
    'добрий вітаю привіт скільки коштує вартість ціна потрібен потрібно хочемо можна можу ви це що як замовлення ' +
      'невеликий компанія бізнес рекомендуєте дякую будь ласка або карткою',
    'для нам ми ваш наш і й та оплата доставка ресторан пакет сайт є',
  ),
  bg: words(
    'здравейте здрасти добър колко струва струват уебсайт трябва искаме искам ние вие това какво плащане ' +
      'поръчка ресторант малък малка препоръчвате благодаря моля със съм ще',
    'цена сайт за нас нужен може можете ваш наш как и в не карта доставка фирма бизнес пакет или е има ли да на с от сте',
  ),
  mk: words('колку чини сакам сакаме', 'здраво сајт треба што'),
};

const SR_CYRILLIC_ALPHABET = new Set('абвгдђежзијклљмнњопрстћуфхцчџш');
const KNOWN_CYRILLIC_ALPHABET = new Set(
  'абвгдђежзијклљмнњопрстћуфхцчџш' + 'ёйщъыьэюя' + 'ґєії' + 'ѝ' + 'ѓѕќ',
);

const NON_LATIN_SCRIPTS: Array<{ lang: OmiVisitorLanguage; re: RegExp; weight: number }> = [
  { lang: 'ja', re: /[\p{Script=Hiragana}\p{Script=Katakana}]/gu, weight: 2 },
  { lang: 'zh', re: /\p{Script=Han}/gu, weight: 2 },
  { lang: 'ko', re: /\p{Script=Hangul}/gu, weight: 2 },
  { lang: 'ar', re: /\p{Script=Arabic}/gu, weight: 1 },
  { lang: 'he', re: /\p{Script=Hebrew}/gu, weight: 1 },
  { lang: 'el', re: /\p{Script=Greek}/gu, weight: 1 },
  { lang: 'hi', re: /\p{Script=Devanagari}/gu, weight: 1 },
  { lang: 'th', re: /\p{Script=Thai}/gu, weight: 1 },
];

function count(text: string, re: RegExp): number {
  return text.match(re)?.length ?? 0;
}

function foldLatin(token: string): string {
  return token
    .replace(/ß/g, 'ss')
    .replace(/[đ]/g, 'd')
    .replace(/[ł]/g, 'l')
    .replace(/[ı]/g, 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
}

function scoreList(tokens: string[], list: WordList): number {
  let score = 0;
  for (const t of tokens) {
    if (list.strong.has(t)) score += 1;
    else if (list.weak.has(t)) score += 0.5;
  }
  return score;
}

function pickBest<K extends string>(scores: Record<K, number>, order: K[]): { lang: K; score: number; tie: boolean } {
  let lang = order[0];
  for (const k of order) if (scores[k] > scores[lang]) lang = k;
  const score = scores[lang];
  const tie = order.some((k) => k !== lang && scores[k] === score);
  return { lang, score, tie };
}

const SR_MARKS = /[čćžšđ]/;
const DE_MARKS = /[äöüß]/;

function hasForeignLatinMarks(text: string): boolean {
  for (const ch of text) {
    if (!/\p{Script=Latin}/u.test(ch) || /[čćžšđäöüß]/.test(ch)) continue;
    if (/[łøæœı]/.test(ch) || ch.normalize('NFD') !== ch) return true;
  }
  return false;
}

/** Diacritics of Latin-script languages without a word list (cs/sk, ro, hu, Nordic, vi). */
const UNLISTED_LATIN_MARKS = /[ěřůťďňľĺŕășțőűåæøơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/;
/** Languages whose words carry no diacritics: matched on the raw token so "för" is not English "for". */
const UNACCENTED_LISTS = new Set<keyof typeof LATIN_WORDS>(['en', 'nl']);

function classifyLatin(text: string): OmiVisitorLanguage | null {
  const lower = text.toLowerCase();
  const raw = lower.split(/[^\p{L}]+/u).filter(Boolean);
  if (!raw.length) return null;
  const folded = raw.map(foldLatin);
  const foreignMarks = hasForeignLatinMarks(lower);
  const scores = Object.fromEntries(
    (Object.keys(LATIN_WORDS) as Array<keyof typeof LATIN_WORDS>).map((k) => [
      k,
      scoreList(UNACCENTED_LISTS.has(k) ? raw : folded, LATIN_WORDS[k]),
    ]),
  ) as Record<keyof typeof LATIN_WORDS, number>;
  const letters = lower.replace(/[^\p{L}]/gu, '').length;
  const long = raw.length >= 4 && letters >= 16;

  if (/\b(da li|koliko ko[sš]ta)\b/.test(lower)) scores.sr += 2;
  if (/\b(guten tag|wie viel|wie lange|gibt es)\b/.test(lower)) scores.de += 2;
  // Serbian/German letters only count alongside a word hit and without other languages' diacritics.
  if (SR_MARKS.test(lower) && !foreignMarks && scores.sr > 0) scores.sr += 3;
  if (DE_MARKS.test(lower) && !/[ğışç]/.test(lower) && scores.de > 0) scores.de += 3;
  if (/[ñ¿¡]/.test(lower)) scores.es += 3;
  if (/[ãõ]/.test(lower)) scores.pt += 3;
  if (/[œëïû]/.test(lower)) scores.fr += 3;
  if (/[ìò]/.test(lower)) scores.it += 2;
  if (/[ąęłńśźż]/.test(lower)) scores.pl += 3;
  if (/[ğış]/.test(lower)) scores.tr += 3;

  // Ties favour the deterministic languages so a mixed message is answered, not deflected.
  const best = pickBest(scores, ['en', 'sr', 'de', 'es', 'pt', 'fr', 'it', 'pl', 'tr', 'nl']);
  if (UNLISTED_LATIN_MARKS.test(lower) && best.score < 3) return long || best.score < 1 ? 'other' : null;
  // A lone hit in a long sentence ("bei" in Swahili) is not enough to name the language.
  if (best.score >= Math.max(1, raw.length * 0.15)) {
    if (!best.tie) return best.lang;
    if (scores.sr === best.score && SR_MARKS.test(lower) && !foreignMarks) return 'sr';
    if (scores.de === best.score && DE_MARKS.test(lower)) return 'de';
    if (scores.en === best.score) return 'en';
    return best.lang;
  }
  if (long) return 'other';
  if (!foreignMarks && SR_MARKS.test(lower)) return 'sr';
  if (!foreignMarks && DE_MARKS.test(lower)) return 'de';
  return null;
}

function classifyCyrillic(text: string): OmiVisitorLanguage | null {
  const lower = text.toLowerCase();
  const letters = [...lower].filter((ch) => /\p{Script=Cyrillic}/u.test(ch));
  if (letters.some((ch) => !KNOWN_CYRILLIC_ALPHABET.has(ch))) return 'other';
  const tokens = lower.replace(/ё/g, 'е').split(/[^\p{L}]+/u).filter(Boolean);

  if (letters.some((ch) => !SR_CYRILLIC_ALPHABET.has(ch))) {
    if (/[ґєії]/.test(lower)) return 'uk';
    if (/[ѓѕќ]/.test(lower)) return 'mk';
    if (/[ыэё]/.test(lower)) return 'ru';
    const scores = {
      ru: scoreList(tokens, CYRILLIC_WORDS.ru),
      bg: scoreList(tokens, CYRILLIC_WORDS.bg) + (/[ъѝ]/.test(lower) ? 3 : 0),
      uk: scoreList(tokens, CYRILLIC_WORDS.uk),
    };
    const best = pickBest(scores, ['ru', 'bg', 'uk']);
    return best.score > 0 && !best.tie ? best.lang : 'other';
  }

  // Every letter is in the Serbian alphabet; ђ/ћ are Serbian-only, ј/љ/њ/џ are Serbian or Macedonian.
  if (/[ђћ]/.test(lower)) return 'sr';
  const latinTokens = tokens.map((t) => foldLatin(omiToLatin(t)));
  let sr = scoreList(latinTokens, LATIN_WORDS.sr);
  if (/\b(da li|koliko ko[sš]ta)\b/.test(latinTokens.join(' '))) sr += 2;
  const sharedLetters = /[јљњџ]/.test(lower) ? 3 : 0;
  const scores = {
    sr: sr + sharedLetters,
    mk: scoreList(tokens, CYRILLIC_WORDS.mk) + sharedLetters,
    ru: scoreList(tokens, CYRILLIC_WORDS.ru),
    bg: scoreList(tokens, CYRILLIC_WORDS.bg),
    uk: scoreList(tokens, CYRILLIC_WORDS.uk),
  };
  const best = pickBest(scores, ['sr', 'mk', 'ru', 'bg', 'uk']);
  if (best.score >= 1 && !best.tie) return best.lang;
  if (best.score >= 1 && best.lang === 'sr') return 'sr';
  return letters.length >= 12 ? 'other' : null;
}

/**
 * Visitor language for one message, or null when it is too short to tell ("OK", "👍", "Launch?").
 * Script decides first: only Serbian Latin/Cyrillic maps to sr, so Russian, Ukrainian and Bulgarian
 * Cyrillic, or Spanish with a shared word like "mi", are never answered in Serbian.
 */
export function classifyOmiVisitorLanguage(message: string): OmiVisitorLanguage | null {
  const text = message.trim();
  if (!text) return null;
  const latin = count(text, /\p{Script=Latin}/gu);
  const cyrillic = count(text, /\p{Script=Cyrillic}/gu);
  let script: { lang: OmiVisitorLanguage; weight: number } | null = null;
  for (const s of NON_LATIN_SCRIPTS) {
    const weight = count(text, s.re) * s.weight;
    if (weight > (script?.weight ?? 0)) script = { lang: s.lang, weight };
  }
  // Japanese mixes kanji with kana; kana anywhere means Japanese.
  if (script?.lang === 'zh' && count(text, /[\p{Script=Hiragana}\p{Script=Katakana}]/gu) > 0) {
    script = { lang: 'ja', weight: script.weight };
  }
  const otherLetters = count(text, /\p{L}/gu) - latin - cyrillic;
  const scriptWeight = Math.max(script?.weight ?? 0, otherLetters);
  const scriptLang: OmiVisitorLanguage | null = otherLetters > 0 ? script?.lang ?? 'other' : null;

  if (scriptLang && scriptWeight >= latin + cyrillic) return scriptLang;
  const primary = cyrillic > latin ? classifyCyrillic(text) : latin > 0 ? classifyLatin(text) : null;
  return primary ?? scriptLang;
}

/** Current turn when it is decisive, otherwise the most recent decisive prior visitor turn. */
export function detectOmiVisitorLanguage(
  message: string,
  priorUserMessages: string[] = [],
): OmiVisitorLanguage | null {
  const own = classifyOmiVisitorLanguage(message);
  if (own) return own;
  for (let i = priorUserMessages.length - 1; i >= 0; i--) {
    const prev = classifyOmiVisitorLanguage(priorUserMessages[i] ?? '');
    if (prev) return prev;
  }
  return null;
}

export function omiReplyLanguageFor(lang: OmiVisitorLanguage | null): OmiReplyLanguage {
  return lang === 'sr' || lang === 'de' ? lang : 'en';
}

export function omiOutsideLocaleHintFor(lang: OmiVisitorLanguage | null): OmiOutsideLocaleHint | null {
  if (!lang || lang === 'en' || lang === 'sr' || lang === 'de') return null;
  return lang === 'fr' || lang === 'es' || lang === 'it' || lang === 'pt' ? lang : 'other';
}
