/* =====================================================================
   كريليون سعودي — محرك تقييم الندرة
   ---------------------------------------------------------------------
   المشكلة القديمة: إذا إجابتك صحيحة بس مو مكتوبة حرفياً في القائمة → صفر.
   الحل هنا ثلاث طبقات:
     1) مطابقة دقيقة بعد تطبيع عربي كامل  (جدة = جده = الجده = JEDDAH)
     2) مطابقة تقريبية (أخطاء إملائية)      (الرياظ → الرياض، تويوتا → تويوتا)
     3) نموذج تقدير الندرة                 (إجابة صحيحة غير مسجّلة → نقيّمها)
   والنقاط تُحسب من *رتبة الإجابة داخل نفس السؤال* (percentile) مو من رقم ثابت.
   ===================================================================== */
(function () {
  "use strict";

  /* ---------------------------------------------------------------- 1. تطبيع */
  var AR_DIACRITICS = /[\u064B-\u0652\u0670\u0640\u06D6-\u06ED]/g;

  function normalize(str) {
    if (!str) return "";
    var s = String(str).trim().toLowerCase();
    s = s.replace(AR_DIACRITICS, "");           // تشكيل وتطويل
    s = s.replace(/[إأآٱ]/g, "ا");
    s = s.replace(/ى/g, "ي");
    s = s.replace(/ة/g, "ه");
    s = s.replace(/ؤ/g, "و");
    s = s.replace(/ئ/g, "ي");
    s = s.replace(/[^\w\u0600-\u06FF\s]/g, " "); // رموز
    s = s.replace(/\s+/g, " ").trim();
    return s;
  }

  // مفتاح المطابقة: بدون مسافات + بدون "ال" التعريف
  function key(str) {
    var s = normalize(str).replace(/\s+/g, "");
    if (s.length > 4 && s.indexOf("ال") === 0) s = s.slice(2);
    return s;
  }

  /* --------------------------------------------------- 2. مسافة ليفنشتاين */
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

  // نسبة التشابه 0..1
  function similarity(a, b) {
    if (!a || !b) return 0;
    var d = levenshtein(a, b);
    return 1 - d / Math.max(a.length, b.length);
  }

  function fuzzyThreshold(len) {
    if (len <= 4) return 0;       // كلمات قصيرة: دقة تامة
    if (len <= 7) return 1;       // خطأ واحد
    if (len <= 12) return 2;      // خطأين
    return 3;
  }

  /* --------------------------- 2.5 فهرس الإجابات عبر كل الأسئلة */
  // يعرفنا إن «حوطة بني تميم» إجابة معروفة — لكن في سؤال المدن مو سؤال الحلى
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

  /* هل الإجابة معروفة في سؤال ثاني؟ (يعني غالباً ما تنتمي لهذا السؤال) */
  function knownElsewhere(prompt, rawText) {
    var ci = buildCrossIndex();
    var k = key(rawText);
    var entry = ci[k];
    if (!entry) return null;
    if (entry.prompts[prompt.id]) return null;   // تنتمي لنفس السؤال
    var ids = Object.keys(entry.prompts);
    return { pop: entry.pop, prompts: ids };
  }

  /* ------------------------------------------- 3. فهرس الشهرة العام */
  // نجمع شهرة كل اسم من كل الأسئلة: «الرياض» مشهورة في كل سؤال تظهر فيه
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

  /* ------------------------------------------------ 4. تفكيك قائمة إجابات */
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

  /* --------------------------------- 5. رتبة الإجابة داخل نفس السؤال (نسبة) */
  /* rarity = نسبة الإجابات الأندر من إجابتك
     1.0 = أندر إجابة في السؤال   |   0.0 = أكثر إجابة مكررة */
  function percentileOf(prompt, pop) {
    var list = parseAnswers(prompt);
    var rarer = 0;
    for (var i = 0; i < list.length; i++) if (list[i].pop > pop) rarer++;
    return list.length > 1 ? rarer / (list.length - 1) : 0.5;
  }

  /* ------------------------------------------------------- 6. سلّم النقاط */
  window.KR_TIERS = [
    { id: "miss",     minPop: -1,  pts: 0,   name: "فاتك",                 emoji: "⬛", color: "#64748b", line: "ما جبتها هذي المرة" },
    { id: "krillion", minPop: 0,   pts: 100, name: "واحد في الكريليون",    emoji: "🌟", color: "#f43f5e", line: "إجابة ما أحد تقريباً جاوبها" },
    { id: "deep",     minPop: 15,  pts: 85,  name: "غوصة عميقة",           emoji: "🏮", color: "#fb923c", line: "إجابة عميقة ونادرة" },
    { id: "rare",     minPop: 30,  pts: 60,  name: "نادر",                 emoji: "🦑", color: "#fbbf24", line: "إجابة نادرة" },
    { id: "schooler", minPop: 45,  pts: 30,  name: "سمكة متوسطة",          emoji: "🐟", color: "#34d399", line: "إجابة متوسطة الشهرة" },
    { id: "clever",   minPop: 62,  pts: 15,  name: "ذكي زيادة عن اللزوم",  emoji: "🤡", color: "#a78bfa", line: "إجابة قريبة وباينة" },
    { id: "plankton", minPop: 80,  pts: 10,  name: "عوالق",                emoji: "🫧", color: "#7dd3fc", line: "إجابة يعرفها الكل" }
  ];

  /* الفئة تُحدد من شهرة الإجابة نفسها (0-100) — نفس منطق اللعبة الأصلية */
  function tierForPopularity(pop) {
    var t = window.KR_TIERS[1];
    for (var i = 0; i < window.KR_TIERS.length; i++) {
      if (pop >= window.KR_TIERS[i].minPop) t = window.KR_TIERS[i];
    }
    return t;
  }

  // توافق مع الاسم القديم
  function tierForPercentile(pop) { return tierForPopularity(pop); }

  /* --------------------------------------------- 7. كلمات ممنوعة/عامة */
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
    if (/^(.)\1+$/.test(k)) return true;                 // ااااا
    if (/^[0-9]+$/.test(k)) return true;                 // أرقام فقط
    if (!/[\u0600-\u06FFa-zA-Z]/.test(raw)) return true; // ما فيه حروف
    return false;
  }

  /* ---------------------------- 8. نموذج تقدير الندرة لإجابة غير مسجّلة */
  /*
     الفكرة: إذا الإجابة صحيحة لكن ماهي في المكتبة، نقيس «كم هي محددة؟»
     الإجابة العامة القصيرة = مشهورة (نقاط أقل)
     الإجابة المحددة الطويلة/المركبة = نادرة (نقاط أكثر)
     ونعدّلها بشهرة الكلمات نفسها من فهرس الشهرة العام.
  */
  /*
     تقدير محافظ لإجابة صحيحة غير مسجّلة في المكتبة.
     المبدأ: ما نخمّن كثير — نعطيها فئة «متوسطة» افتراضياً (30 نقطة)
     ونرفعها أو ننزلها بس بأدلة واضحة:
       • تحتوي كلمة يعرفها الكل  → أقل نقاط (إجابة عامة)
       • إجابة طويلة/مركبة جداً  → أكثر نقاط (إجابة محددة)
     النتيجة: ما تنصفّر أبداً، وما تنفجر لـ100 بالنصب.
  */
  function estimatePopularity(raw, prompt) {
    var norm = normalize(raw);
    var words = norm.split(" ").filter(Boolean);
    var k = key(raw);
    var fame = buildFameIndex();

    // كلمة مشهورة داخل الإجابة؟
    var famousWord = 0;
    if (k in fame) famousWord = Math.max(famousWord, fame[k]);
    for (var i = 0; i < words.length; i++) {
      var wk = key(words[i]);
      if (!wk || STOP_SET[wk]) continue;
      if (wk in fame) famousWord = Math.max(famousWord, fame[wk]);
    }

    var p;
    if (famousWord >= 75) {
      p = 66;                                   // إجابة عامة معروفة → 15 نقطة
    } else if (words.length >= 3 || k.length >= 15) {
      p = 37;                                   // إجابة محددة طويلة → 60 نقطة
    } else if (words.length === 2) {
      p = 47;                                   // اسم مركب → 30 نقطة
    } else {
      p = 52;                                   // كلمة واحدة غير مسجّلة → 30 نقطة
    }
    if (famousWord >= 90) p = Math.max(p, 80);   // كلمة يعرفها الكل → 10 نقاط

    return Math.max(5, Math.min(90, Math.round(p)));
  }

  /* --------------------------------------------- 9. المطابقة الرئيسية */
  var JUNK_CONFIDENCE = 0;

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
    var bestMatch = null, bestScore = 0;

    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      for (var j = 0; j < a.keys.length; j++) {
        var ak = a.keys[j];
        var sc = 0;
        if (ak === userKey) sc = 1;
        else if (userNorm === a.names[j] || normalize(a.names[j]) === userNorm) sc = 1;
        else if (ak.indexOf(userKey) === 0 && userKey.length >= 4) sc = 0.94;  // بداية مطابقة
        else {
          var thr = fuzzyThreshold(Math.max(ak.length, userKey.length));
          if (thr > 0) {
            var d = levenshtein(ak, userKey);
            if (d <= thr) sc = 1 - d / Math.max(ak.length, userKey.length) * 0.5;
            else if (ak.length >= 6 || userKey.length >= 6) {
              var sim = similarity(ak, userKey);
              if (sim >= 0.75) sc = sim * 0.85;
            }
          }
        }
        if (sc > bestScore) { bestScore = sc; bestMatch = a; }
      }
      // مطابقة متعددة الكلمات: «محمد صلاح» داخل «محمد صلاح الدين»
      if (bestScore < 0.85 && userNorm.length > 4) {
        for (var m = 0; m < a.names.length; m++) {
          var an = normalize(a.names[m]);
          if (an.length >= 5 && (userNorm.indexOf(an) !== -1 || an.indexOf(userNorm) !== -1)) {
            var partial = 0.88;
            if (partial > bestScore) { bestScore = partial; bestMatch = a; }
          }
        }
      }
    }

    if (bestMatch && bestScore >= 0.8) {
      result.ok = true;
      result.matchedName = bestMatch.display;
      result.popularity = bestMatch.pop;
      result.confidence = bestScore;
      result.percentile = percentileOf(prompt, bestMatch.pop);
      result.estimated = false;
    } else {
      // ما لقيناها → هل هي إجابة معقولة ولا كلام فاضي؟
      if (isJunk(rawText)) {
        result.reason = "junk";
        return result;
      }
      if (isFamousWrong(prompt, rawText)) {
        result.ok = false;
        result.famousWrong = true;
        result.reason = "famous-wrong";
        return result;
      }
      // معروفة في سؤال ثاني؟ → غالباً إجابة ما تنتمي لهذا السؤال
      var elsewhere = knownElsewhere(prompt, rawText);
      if (elsewhere && elsewhere.pop >= 40) {
        result.ok = false;
        result.famousWrong = true;
        result.reason = "other-prompt";
        result.popularity = elsewhere.pop;
        return result;
      }
      result.ok = true;
      result.popularity = estimatePopularity(rawText, prompt);
      result.confidence = 0.5;
      result.percentile = percentileOf(prompt, result.popularity);
      result.estimated = true;
      result.matchedName = rawText;
    }

    // ترتيب الإجابة داخل السؤال نفسه يعدّل الشهرة شوي (لو السؤال كله إجابات نادرة)
    var rank = percentileOf(prompt, result.popularity);
    var adjusted = result.popularity * 0.82 + (100 - rank * 100) * 0.18;
    result.tier = tierForPopularity(Math.round(adjusted));
    result.points = result.tier.pts;
    result.adjusted = Math.round(adjusted);
    return result;
  }

  /* --------------------------------------------------- 10. أدوات مساعدة */
  // أعلى 3 إجابات مشهورة ما تم ذكرها — للتلميح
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

  /* هل هذي الإجابة «مشهورة بس غلط»؟ (مثال: تقول الدمام في سؤال البحر الأحمر) */
  function isFamousWrong(prompt, rawText) {
    if (!prompt || !prompt.no) return false;
    var uk = key(rawText);
    for (var i = 0; i < prompt.no.length; i++) {
      var nk = key(prompt.no[i]);
      if (nk && (nk === uk || (nk.length > 4 && uk.length > 4 && levenshtein(nk, uk) <= 1))) return true;
    }
    return false;
  }

  // إحصاء توزيع الإجابات في سؤال (لعرض «نسبة اللي جابوها»)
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
