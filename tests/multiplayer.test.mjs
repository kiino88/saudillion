import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeArabic, grade, resolveRound, shuffleIds, nextRound, rematch } from '../js/multiplayer.js';

globalThis.window = globalThis;
await import('../js/data.js');
await import('../js/rarity.js');
const question = KR_PROMPTS.find(q => q.id === 'redsea-cities');

test('each scoring tier has a distinct label and color', () => {
  const tiers = KR_TIERS.filter(t => t.pts > 0).sort((a, b) => a.pts - b.pts);
  assert.deepEqual(tiers.map(t => [t.pts, t.name]), [
    [10, 'مستهلكة'], [15, 'معروفة'], [30, 'ذكية'],
    [60, 'نادرة'], [85, 'نادرة جدًا'], [100, 'أسطورية']
  ]);
  assert.equal(new Set(tiers.map(t => t.color)).size, tiers.length);
});

test('the duel uses the same normalization, corrections and tier points as solo', () => {
  assert.equal(normalizeArabic('  إِجَابَةٌ   أُخْرَىٰ  '), 'اجابه اخري');
  assert.equal(normalizeArabic('آخ\u065fر'), 'اخر');
  assert.equal(grade(question, 'الْجَدّة').rarity, 10);
  assert.equal(grade(question, 'JEDDAH').rarity, 10);
  assert.equal(grade(question, 'الحريضة').rarity, 100);
  const city = KR_PROMPTS.find(q => KR_Rarity.parseAnswers(q).some(a => a.display === 'الرياض'));
  assert.ok(city);
  assert.equal(grade(city, 'رياض').rarity, grade(city, 'الرياض').rarity);
  assert.equal(grade(city, 'الرياظ').rarity, grade(city, 'الرياض').rarity);
  assert.equal(grade(question, 'الرياض').reason, 'famous-wrong');
  assert.equal(grade(question, 'كبسة').reason, 'other-prompt');
  assert.equal(grade(question, 'تراب').reason, 'unverified');
  assert.equal(grade(question, '؟؟؟').reason, 'junk');
  assert.equal(grade(question, '   ').reason, 'empty');
  const tiers = new Set();
  for (const prompt of KR_PROMPTS) {
    assert.equal(grade(prompt, 'تراب').valid, false);
    for (const answer of KR_Rarity.parseAnswers(prompt)) {
      for (const name of answer.names) {
        const solo = KR_Rarity.scoreAnswer(prompt, name);
        const duel = grade(prompt, name);
        assert.equal(duel.valid, true, name);
        assert.equal(duel.rarity, solo.points, name);
        tiers.add(duel.rarity);
      }
    }
  }
  assert.deepEqual([...tiers].sort((a,b) => a-b), [10,15,30,60,85,100]);
});

function room(a, b) {
  return { status: 'playing', roundId: 'one', questionIds: [question.id], currentRound: 0,
    scores: {p1: 0, p2: 0}, answers: {p1: a, p2: b} };
}

test('point for the rarer listed answer, and three types of tie', () => {
  for (const [a,b,winner] of [['جدة','ثول','p2'],['جدة','تراب','p1'],['تراب','جده','p2'],
    ['جدة','الْجَدَّه','tie'],['جدة','Jeddah','tie'],['ثول','ذهبان','tie'],
    ['الشقيق','الحريضة','p2'],['المظيلف','الدرب','tie'],['تراب','كلام','tie']]) {
    const result = resolveRound(room(a,b), 'one');
    assert.equal(result.lastRoundResult.winner, winner);
    assert.equal(result.scores.p1 + result.scores.p2, winner === 'tie' ? 0 : 1);
    assert.equal(result.status, 'round_result');
    assert.equal(resolveRound(result,'one'), undefined);
  }
  assert.equal(resolveRound(room('جدة', null),'one'), undefined);
  assert.equal(resolveRound(room('جدة','ثول'),'stale'), undefined);
});

test('extra ties, stale actions, first to five and rematch', () => {
  const ids = shuffleIds();
  assert.ok(ids.length >= 20);
  assert.equal(new Set(ids).size, ids.length);
  const tied = resolveRound(room('جدة','جدة'), 'one');
  const more = nextRound(tied,'one');
  assert.equal(more.currentRound, 1);
  assert.ok(more.questionIds[1]);
  assert.ok(!more.answers?.p1 && !more.answers?.p2);
  assert.equal(nextRound(more,'one'), undefined);
  const fifth = room('تراب','جدة');
  fifth.scores.p2 = 4;
  const end = resolveRound(fifth,'one');
  assert.equal(end.status, 'finished');
  assert.equal(end.scores.p2, 5);
  assert.equal(nextRound(end,'one'), undefined);
  const again = rematch(end,'one');
  assert.deepEqual(again.scores, {p1:0,p2:0});
  assert.equal(again.currentRound,0);
  assert.notEqual(again.roundId, 'one');
  assert.equal(again.status,'playing');
  assert.equal(rematch(again,'one'),undefined);
});
