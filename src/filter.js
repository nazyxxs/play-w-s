// Відбір фото з Wikimedia Commons: лишаємо вулиці, будівлі й краєвиди.
// Слова шукаємо в назві файлу та його категоріях.

const GOOD = /street|\broads?\b|avenue|boulevard|\bsquares?\b|plaza|piazza|\bplace\b|building|skyline|cityscape|panorama|\bviews? (of|from)|bridge|church|cathedral|mosque|temple|synagogue|\bstations?\b|\btrams?\b|\bbuses\b|houses?\b|towers?\b|architecture|neighbou?rhood|district|downtown|\bcalle\b|avenida|\brua\b|\brue\b|stra(ß|ss)e|platz|\bvia\b|ulica|вулиц|вул\.|пл\.|площ|будин|будів|церкв|собор|костел|проспект|мости|краєвид|забудов/i;

const BAD = /food|soup|dish|cuisine|restaurant|drink|\bcafe\b|people|\bmen\b|women|portrait|conference|meeting|\bevents?\b|festival|concert|\bsports?\b|football|interior|inside|indoor|museum|exhibit|collection|\bmaps?\b|\bplans?\b|logo|coat of arms|\bflags?\b|diagram|\bscans?\b|stamp|\bcoins?\b|poster|painting|drawing|engraving|postcard|manuscript|document|\bbooks?\b|plaque|inscription|sculpture|statue|grave|cemeter|aerial|satellite|iss0|insect|\bbirds?\b|animal|\bcats?\b|\bdogs?\b|flower|\bplants\b|flora|fauna|fungi|black and white|\b(18\d\d|19[0-7]\d)\b|shelling|missile|bomb|destroy|destruction|damage|\bwars?\b|warfare|invasion|attack|explosion|\bfires?\b|protest|riot|victim|funeral|memorial|accident|мапа|карта|герб|прапор|портрет|інтер.?єр|листівк|музей|схема|пам.?ят(ник|ь)|меморіал|цвинтар|кладовищ|війн|обстріл|руйнув|зруйнов|вибух|атак/i;

export function looksOutdoor(title = '', categories = '') {
  // Службові категорії Commons говорять про ліцензію чи завантаження, а не про зміст
  const cats = categories.split('|').filter((c) => !/licen|CC[- ]BY|upload|metadata|wikidata|files? (with|from)|self-published|GFDL|wiki loves|(images|media|photos|pages) (with|from|by|taken|using)|taken with|cultural heritage monuments|quality images/i.test(c));
  const text = `${title} ${cats.join(' | ')}`.replace(/_/g, ' ');
  return GOOD.test(text) && !BAD.test(text);
}
