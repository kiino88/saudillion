import assert from 'node:assert/strict';
import test from 'node:test';
import { grade } from '../js/multiplayer.js';

globalThis.window = globalThis;
await import('../js/data.js');
await import('../js/rarity.js');

const { key, parseAnswers, scoreAnswer } = KR_Rarity;
const cases = {
  'redsea-cities': ['مدينة جدة', 'ينبع الصناعية', 'الرياض'],
  'saudi-food': ['مفطح', 'كبسة دجاج', 'سوشي'],
  'saudi-clubs': ['نادي الفيصلي', 'نيوم', 'الزمالك'],
  'arab-capitals': ['مدينة الكويت', 'Muscat', 'دبي'],
  'desert-animals': ['المها العربي', 'الفنك', 'بطريق'],
  'saudi-fruits': ['بابايا', 'مانجا', 'بصل'],
  'saudi-tourism': ['بوليفارد وورلد', 'المسجد النبوي', 'برج خليفة'],
  'saudi-players': ['محمد الشلهوب', 'الحارس محمد العويس', 'محمد صلاح'],
  'gulf-series': ['مسلسل شارع الأعشى', 'درب الزلق', 'ناصر القصبي'],
  'hot-drinks': ['شاهي', 'شاي بالنعناع', 'آيس تي'],
  'eastern-cities': ['محافظة البيضاء', 'العديد', 'جدة'],
  'hijaz-cities': ['عسفان', 'مكة المكرمة', 'حبونا'],
  'north-cities': ['الحائط', 'البدع', 'نجران'],
  'south-cities': ['بلجرشي', 'حبونا', 'الدمام'],
  'saudi-mountains': ['أحد', 'جبل رضوى', 'إيفرست'],
  'date-types': ['تمر سكري', 'صفاوي', 'حيس'],
  'saudi-singers': ['راشد الماجد', 'أحلام', 'عمرو دياب'],
  'travel-destinations': ['المالديف', 'Singapore', 'الرياض'],
  'redsea-creatures': ['سمك الهامور', 'فرس البحر', 'أسد البحر'],
  'arab-teams': ['المنتخب السعودي', 'منتخب الصومال', 'البرازيل'],
  'saudi-desserts': ['قشد', 'معمول بالتمر', 'كبسة'],
  'league-stars': ['كريم بنزيما', 'محرز', 'سالم الدوسري'],
  'spices-perfume': ['دهن العود', 'بابريكا', 'الرياض'],
  'saudi-tribes': ['قبيلة بني تميم', 'المطيري', 'برشلونة'],
  'arab-poets': ['الشاعر أبو الطيب المتنبي', 'الخنساء', 'شكسبير'],
  'arab-footballers': ['أبو تريكة', 'موسى التعمري', 'ماني'],
  'coffee-tea': ['V٦٠', 'قهوة فرنسية', 'عصير'],
  'saudi-big-cities': ['عنيزة', 'الهفوف', 'البحرين'],
  'central-cities': ['الدلم', 'رماح', 'شرورة'],
  'arabic-foods': ['مناقيش', 'شاورما لحم', 'تويوتا'],
  'european-countries': ['دولة فرنسا', 'Bosnia and Herzegovina', 'أستراليا'],
  'boys-names': ['سلمان', 'عبد الملك', 'فاطمة'],
  'girls-names': ['ليان', 'جود', 'محمد'],
  'sports': ['كرة قدم', 'Football', 'الهلال'],
  'car-brands': ['لوسيد', 'Mercedes-Benz', 'كامري'],
  'social-apps': ['تطبيق واتس اب', 'ChatGPT', 'جمل'],
  'birds': ['طائر النورس', 'بطريق', 'خفاش'],
  'seas-rivers': ['دجلة', 'المحيط الجنوبي', 'وادي حنيفة'],
  'european-clubs': ['نادي برشلونة', 'PSG', 'الهلال'],
  'world-players': ['بيليه', 'Diego Maradona', 'تراب ميسي'],
  'cold-drinks': ['سوبيا', 'آيس كوفي', 'ماء ساخن']
};

function check(q, text, expected) {
  const solo = scoreAnswer(q, text);
  const duel = grade(q, text);
  const label = q.id + ' / ' + text;
  assert.equal(solo.ok, expected, label);
  assert.equal(duel.valid, expected, label);
  assert.equal(duel.rarity, expected ? solo.points : null, label);
  if (!expected) assert.equal(solo.points, 0, label);
  return solo;
}

test('each prompt accepts two known examples exactly and rejects a category mismatch', () => {
  assert.equal(new Set(KR_PROMPTS.map(p => p.id)).size, Object.keys(cases).length);
  for (const q of KR_PROMPTS) {
    const [a, b, wrong] = cases[q.id];
    for (const s of [a, b]) assert.equal(check(q, s, true).confidence, 1, q.id + ' / ' + s);
    for (const s of [wrong, ...(q.no || []), '', 'تراب', '؟؟؟', '١٢٣', 'نص عشوائي طويل']) check(q, s, false);
  }
});

test('each spelling has one owner and one score, with all tiers available per question', () => {
  for (const q of KR_PROMPTS) {
    const answers = parseAnswers(q);
    assert.equal(answers.length, q.answers.length, q.id);
    const keys = new Set();
    const scores = new Set();
    for (const answer of answers) {
      assert.match(q.answers[answer.order], /^[^=]+=(?:100|[1-9]?\d)$/, q.id);
      const score = scoreAnswer(q, answer.display);
      scores.add(score.points);
      for (const name of answer.names) {
        const normalized = key(name);
        assert.ok(normalized && !keys.has(normalized), q.id + ' / ' + name);
        keys.add(normalized);
        const match = check(q, name, true);
        assert.equal(match.confidence, 1, name);
        assert.equal(match.matchedName, answer.display, name);
        assert.equal(match.points, score.points, name);
      }
    }
    assert.deepEqual([...scores].sort((a,b) => a-b), [10,15,30,60,85,100], q.id);
  }
});

test('aliases, titles and digits agree while unrelated suffixes are rejected', () => {
  for (const [id, ...aliases] of [
    ['boys-names', 'سطام', 'Sattam'],
    ['girls-names', 'بشاير', 'بشائر', 'Bashayer'],
    ['date-types', 'صقعي', 'سقعي', 'تمر صقعي'],
    ['saudi-mountains', 'شمر', 'جبل شمر', 'جبال شمر'],
    ['league-stars', 'ديميرال', 'Merih Demiral'],
    ['saudi-tourism', 'جبل النور', 'جبل نور', 'غار حراء'],
    ['seas-rivers', 'نهر موري', 'نهر الموري', 'Murray River'],
    ['seas-rivers', 'نهر بو', 'نهر البو', 'Po River'],
    ['coffee-tea', 'الشاي الأخضر', 'شاهي الأخضر', 'Green tea'],
    ['birds', 'نورس', 'طائر النورس', 'Seagull'],
    ['european-clubs', 'برشلونة', 'نادي برشلونة', 'FC Barcelona'],
    ['arab-teams', 'السعودية', 'منتخب السعودية', 'المنتخب السعودي', 'KSA'],
    ['coffee-tea', 'V60', 'v٦٠', 'V۶۰'],
    ['arab-capitals', 'الرياض', 'الرِّيَاض', 'رياض', 'Riyadh'],
    ['world-players', 'بيليه', 'Pelé', 'اللاعب بيليه'],
    ['spices-perfume', 'دارسين', 'قرفة', 'Cinnamon'],
    ['cold-drinks', 'مانجو', 'عصير المانجا', 'Mango juice'],
    ['arab-footballers', 'رياض محرز', 'محرز', 'Riyad Mahrez']
  ]) {
    const q = KR_PROMPTS.find(p => p.id === id);
    const matches = aliases.map(name => check(q, name, true));
    for (const match of matches) {
      assert.equal(match.confidence, 1, match.raw);
      assert.equal(match.matchedName, matches[0].matchedName, match.raw);
      assert.equal(match.points, matches[0].points, match.raw);
    }
  }
  const countries = KR_PROMPTS.find(p => p.id === 'european-countries');
  for (const s of ['ألمانيا', 'ألبانيا']) check(countries, s, true);
  for (const s of ['مانيا', 'بانيا']) check(countries, s, false);
  const q = KR_PROMPTS.find(p => p.id === 'world-players');
  for (const s of ['محمد', 'الحارس رونالدو', 'MessiX', 'ميسي ۱۲۳', 'ميسي تراب', 'ميسي ورونالدو', 'لاعب تراب', 'ميسي ٢']) check(q, s, false);
});
