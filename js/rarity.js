(function () {
  "use strict";

  var AR_DIACRITICS = /[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]/g;

  function normalize(str) {
    if (!str) return "";
    var s = String(str).trim().toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    s = s.replace(AR_DIACRITICS, "");
    s = s.replace(/[٠-٩۰-۹]/g, function (d) { return d.charCodeAt(0) & 15; });
    s = s.replace(/ک/g, "ك").replace(/ی/g, "ي");
    s = s.replace(/[إأآٱ]/g, "ا");
    s = s.replace(/ى/g, "ي");
    s = s.replace(/ة/g, "ه");
    s = s.replace(/ؤ/g, "و");
    s = s.replace(/ئ/g, "ي");
    s = s.replace(/[^a-z0-9\u0621-\u064a\u0671-\u06d3\s]/g, " ");
    s = s.replace(/\s+/g, " ").trim();
    return s;
  }

  function key(str) {
    var s = normalize(str).replace(/\s+/g, "");
    if (s.length > 4 && s.indexOf("ال") === 0 && !/^ال(مانيا|بانيا)$/.test(s)) s = s.slice(2);
    return s;
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    var m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    var prev = new Array(n + 1), cur = new Array(n + 1), i, j;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) {
      cur[0] = i;
      for (j = 1; j <= n; j++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      for (j = 0; j <= n; j++) prev[j] = cur[j];
    }
    return prev[n];
  }

  function similarity(a, b) {
    if (!a || !b) return 0;
    var d = levenshtein(a, b);
    return 1 - d / Math.max(a.length, b.length);
  }

  // Avoid fuzzy matches on short words.
  function typoMatch(list, userKey, userNorm) {
    if (/[0-9٠-٩]/.test(userKey)) return null;
    if (/[a-z]/.test(userKey) && /[ء-ي]/.test(userKey)) return null;
    var best = null, bestDistance = Infinity, tied = false;
    var wordCount = userNorm.split(" ").length;
    list.forEach(function (answer) {
      answer.keys.forEach(function (candidate, i) {
        var length = Math.min(candidate.length, userKey.length);
        var limit = length >= 10 ? 2 : 1;
        if (Math.abs(candidate.length - userKey.length) > limit) return;
        if (userKey.length > candidate.length && (userKey.startsWith(candidate) || userKey.endsWith(candidate))) return;
        var name = normalize(answer.names[i]);
        if (length < 5) {
          // Count the article when comparing short names.
          if (length < 4 || !userNorm.startsWith("ال") || !name.startsWith("ال")) return;
          if (userNorm.length < 6 || name.length < 6) return;
          if (candidate.slice(0, 3) !== userKey.slice(0, 3)) return;
        }
        if (name.split(" ").length !== wordCount || /\d|[٠-٩]/.test(candidate)) return;
        var distance = levenshtein(candidate, userKey);
        if (distance > limit) return;
        if (distance < bestDistance) {
          best = answer;
          bestDistance = distance;
          tied = false;
        } else if (distance === bestDistance && best !== answer) {
          tied = true;
        }
      });
    });
    return tied ? null : best;
  }

  var crossIndex = null;
  function buildCrossIndex() {
    if (crossIndex) return crossIndex;
    crossIndex = Object.create(null);
    var prompts = window.KR_PROMPTS || [];
    for (var i = 0; i < prompts.length; i++) {
      var answers = parseAnswers(prompts[i]);
      for (var j = 0; j < answers.length; j++) {
        var a = answers[j];
        for (var k = 0; k < a.keys.length; k++) {
          var kk = a.keys[k];
          if (!kk) continue;
          if (!crossIndex[kk]) crossIndex[kk] = { prompts: Object.create(null), pop: 0 };
          crossIndex[kk].prompts[prompts[i].id] = 1;
          crossIndex[kk].pop = Math.max(crossIndex[kk].pop, a.pop);
        }
      }
    }
    return crossIndex;
  }

  function knownElsewhere(prompt, rawText) {
    var ci = buildCrossIndex();
    var k = key(rawText);
    var entry = ci[k];
    if (!entry) return null;
    if (entry.prompts[prompt.id]) return null;
    var ids = Object.keys(entry.prompts);
    return { pop: entry.pop, prompts: ids };
  }

  var fameIndex = null;
  function buildFameIndex() {
    if (fameIndex) return fameIndex;
    fameIndex = Object.create(null);
    var prompts = window.KR_PROMPTS || [];
    for (var i = 0; i < prompts.length; i++) {
      var answers = parseAnswers(prompts[i]);
      for (var j = 0; j < answers.length; j++) {
        var a = answers[j];
        for (var k = 0; k < a.names.length; k++) {
          var kk = key(a.names[k]);
          if (!kk) continue;
          if (!(kk in fameIndex) || fameIndex[kk] < a.pop) fameIndex[kk] = a.pop;
        }
      }
    }
    return fameIndex;
  }

  var parseCache = Object.create(null);
  function parseAnswers(prompt) {
    if (parseCache[prompt.id]) return parseCache[prompt.id];
    var out = [];
    for (var i = 0; i < prompt.answers.length; i++) {
      var raw = prompt.answers[i];
      var eq = raw.lastIndexOf("=");
      if (eq < 0) continue;
      var names = raw.slice(0, eq).split("|").map(function (x) { return x.trim(); }).filter(Boolean);
      var pop = parseInt(raw.slice(eq + 1), 10);
      if (isNaN(pop)) pop = 50;
      if (!names.length) continue;
      out.push({
        names: names,
        display: names[0],
        pop: pop,
        keys: names.map(key).filter(Boolean),
        order: i
      });
    }
    parseCache[prompt.id] = out;
    return out;
  }

  function percentileOf(prompt, pop) {
    var list = parseAnswers(prompt);
    var rarer = 0;
    for (var i = 0; i < list.length; i++) if (list[i].pop > pop) rarer++;
    return list.length > 1 ? rarer / (list.length - 1) : 0.5;
  }

  window.KR_TIERS = [
    { id: "miss",     minPop: -1, pts: 0,   name: "فاتك",      emoji: "⬛", color: "var(--tier-miss)",     line: "ما جبتها هذي المرة" },
    { id: "krillion", minPop: 0,  pts: 100, name: "أسطورية",   emoji: "🟨", color: "var(--tier-krillion)", line: "جبت أندر فئة في اللعبة!" },
    { id: "deep",     minPop: 15, pts: 85,  name: "نادرة جدًا", emoji: "🟥", color: "var(--tier-deep)",     line: "قليل اللي تخطر على باله!" },
    { id: "rare",     minPop: 30, pts: 60,  name: "نادرة",      emoji: "🟪", color: "var(--tier-rare)",     line: "بعيد عن الإجابات المعتادة!" },
    { id: "schooler", minPop: 45, pts: 30,  name: "ذكية",       emoji: "🟦", color: "var(--tier-schooler)", line: "اختيار ذكي، فكّرت أبعد من أول جواب." },
    { id: "clever",   minPop: 62, pts: 15,  name: "معروفة",     emoji: "🟩", color: "var(--tier-clever)",   line: "إجابة صح وكثير يعرفونها." },
    { id: "plankton", minPop: 80, pts: 10,  name: "مستهلكة",    emoji: "⬜", color: "var(--tier-plankton)", line: "صح، بس هذي من أكثر الإجابات شيوعًا." }
  ];

  function tierForPopularity(pop) {
    var t = window.KR_TIERS[1];
    for (var i = 0; i < window.KR_TIERS.length; i++) {
      if (pop >= window.KR_TIERS[i].minPop) t = window.KR_TIERS[i];
    }
    return t;
  }

  function tierForPercentile(pop) { return tierForPopularity(pop); }

  var STOPWORDS = [
    "مدينه", "نادي", "شي", "شيء", "اي", "اي شي", "لا اعرف", "ما اعرف", "مدري",
    "ما ادري", "مااعرف", "لااعرف", "سؤال", "جواب", "اجابه", "اسم", "اكله",
    "حيوان", "فاكهه", "بهار", "لاعب", "شاعر", "مطرب", "فنان", "دوله", "نوع",
    "مكان", "منطقه", "تمر", "قهوه", "شاي", "عصير", "لعبه", "تطبيق", "برنامج",
    "ماركه", "سياره", "جبل", "بحر", "نهر", "طاير", "طائر", "سمك", "رياضه",
    "اكل", "شرب", "حلو", "حلي", "وقت", "شخص", "ولد", "بنت", "عاصمه", "قبيله",
    "منتخب", "دوله", "دولة", "فاكهه", "اكله", "مشروب", "اكل", "بهار", "عطر",
    "بخور", "حيوان", "طائر", "سمك", "جبل", "مدينه", "نهر", "بحر", "محيط",
    "x", "test", "؟", "?", "-", ".", "ق"
  ];
  var STOP_SET = Object.create(null);
  STOPWORDS.forEach(function (w) { STOP_SET[key(w)] = true; });

  function isJunk(raw) {
    var k = key(raw);
    if (k.length < 2) return true;
    if (STOP_SET[k]) return true;
    if (/^(.)\1+$/.test(k)) return true;
    if (/^[0-9٠-٩۰-۹]+$/.test(k)) return true;
    if (!/[\u0600-\u06FFa-zA-Z]/.test(raw)) return true;
    return false;
  }

  function estimatePopularity(raw, prompt) {
    var norm = normalize(raw);
    var words = norm.split(" ").filter(Boolean);
    var k = key(raw);
    var fame = buildFameIndex();

    var famousWord = 0;
    if (k in fame) famousWord = Math.max(famousWord, fame[k]);
    for (var i = 0; i < words.length; i++) {
      var wk = key(words[i]);
      if (!wk || STOP_SET[wk]) continue;
      if (wk in fame) famousWord = Math.max(famousWord, fame[wk]);
    }

    var p;
    if (famousWord >= 75) {
      p = 66;
    } else if (words.length >= 3 || k.length >= 15) {
      p = 37;
    } else if (words.length === 2) {
      p = 47;
    } else {
      p = 52;
    }
    if (famousWord >= 90) p = Math.max(p, 80);

    return Math.max(5, Math.min(90, Math.round(p)));
  }

  function scoreAnswer(prompt, rawText) {
    rawText = (rawText || "").trim();
    var result = {
      ok: false,
      raw: rawText,
      matchedName: null,
      popularity: 0,
      percentile: 0,
      points: 0,
      tier: window.KR_TIERS[0],
      estimated: false,
      famousWrong: false,
      confidence: 0,
      reason: ""
    };

    if (!rawText) { result.reason = "empty"; return result; }

    var userNorm = normalize(rawText);
    var userKey = key(rawText);
    var list = parseAnswers(prompt);
    function exact(k) {
      return list.find(function (answer) { return answer.keys.indexOf(k) !== -1; });
    }
    var bestMatch = exact(userKey);
    // A category prefix may precede a complete listed name, never a partial match.
    if (!bestMatch && prompt.prefixes) {
      for (var prefix of prompt.prefixes) {
        var start = normalize(prefix) + " ";
        if (!userNorm.startsWith(start)) continue;
        bestMatch = exact(key(userNorm.slice(start.length)));
        if (bestMatch) break;
      }
    }
    if (bestMatch) {
      result.confidence = 1;
    } else {
      if (isJunk(rawText)) {
        result.reason = "junk";
        return result;
      }
      // Reject known mismatches before trying typo correction.
      if (isFamousWrong(prompt, rawText)) {
        result.famousWrong = true;
        result.reason = "famous-wrong";
        return result;
      }
      var elsewhere = knownElsewhere(prompt, rawText);
      if (elsewhere) {
        result.famousWrong = true;
        result.reason = "other-prompt";
        result.popularity = elsewhere.pop;
        return result;
      }
      bestMatch = typoMatch(list, userKey, userNorm);
      if (!bestMatch) {
        result.reason = "unverified";
        return result;
      }
      result.confidence = 0.9;
    }

    result.ok = true;
    result.matchedName = bestMatch.display;
    result.popularity = bestMatch.pop;
    result.percentile = percentileOf(prompt, bestMatch.pop);

    var rank = result.percentile;
    var adjusted = result.popularity * 0.82 + (100 - rank * 100) * 0.18;
    result.tier = tierForPopularity(Math.round(adjusted));
    result.points = result.tier.pts;
    result.adjusted = Math.round(adjusted);
    return result;
  }

  function hintsFor(prompt, used) {
    var usedKeys = Object.create(null);
    (used || []).forEach(function (u) { usedKeys[key(u)] = true; });
    var list = parseAnswers(prompt).slice().sort(function (a, b) { return b.pop - a.pop; });
    var out = [];
    for (var i = 0; i < list.length && out.length < 3; i++) {
      if (usedKeys[key(list[i].display)]) continue;
      out.push(list[i].display);
    }
    return out;
  }

  function isFamousWrong(prompt, rawText) {
    if (!prompt || !prompt.no) return false;
    var uk = key(rawText);
    for (var i = 0; i < prompt.no.length; i++) {
      var nk = key(prompt.no[i]);
      if (nk && (nk === uk || (nk.length > 4 && uk.length > 4 && Math.abs(nk.length - uk.length) <= 1 && levenshtein(nk, uk) <= 1))) return true;
    }
    return false;
  }

  function promptStats(prompt) {
    var list = parseAnswers(prompt);
    return {
      total: list.length,
      common: list.filter(function (a) { return a.pop >= 80; }).length,
      rare: list.filter(function (a) { return a.pop <= 35; }).length,
      avgPop: list.reduce(function (s, a) { return s + a.pop; }, 0) / Math.max(1, list.length)
    };
  }

  window.KR_Rarity = {
    normalize: normalize,
    key: key,
    levenshtein: levenshtein,
    similarity: similarity,
    parseAnswers: parseAnswers,
    percentileOf: percentileOf,
    tierForPercentile: tierForPercentile,
    estimatePopularity: estimatePopularity,
    scoreAnswer: scoreAnswer,
    isFamousWrong: isFamousWrong,
    knownElsewhere: knownElsewhere,
    hintsFor: hintsFor,
    promptStats: promptStats,
    isJunk: isJunk,
    buildFameIndex: buildFameIndex
  };
})();
