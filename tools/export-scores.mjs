// node tools/export-scores.mjs > scores.csv
globalThis.window = globalThis;
await import('../js/data.js');
await import('../js/rarity.js');

function row(values) {
  return values.map(value => '"' + String(value).replaceAll('"', '""') + '"').join(',');
}

const lines = [row(['Question ID', 'Question', 'Answer', 'Aliases', 'Optional prefixes',
  'Estimated popularity', 'Tier', 'Points', 'Depth (m)'])];

for (const question of KR_PROMPTS) {
  for (const { display, names } of KR_Rarity.parseAnswers(question)) {
    const score = KR_Rarity.scoreAnswer(question, display);
    if (!score.ok || score.matchedName !== display) throw new Error(question.id + ' / ' + display);
    lines.push(row([question.id, question.q, display, names.slice(1).join(' | '),
      (question.prefixes || []).join(' | '), score.popularity, score.tier.name, score.points, score.points * 10]));
  }
}

process.stdout.write('\uFEFF' + lines.join('\r\n') + '\r\n');
