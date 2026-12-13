/* =====================================================================
   كريليون سعودي — منطق اللعبة الرئيسي
   ===================================================================== */
(function () {
  "use strict";

  var R = window.KR_Rarity;
  var SFX = window.KR_SFX;
  var PROMPTS = window.KR_PROMPTS;
  var TIERS = window.KR_TIERS;

  var QUESTIONS_PER_DIVE = 7;
  var SECONDS = 25;

  var els = {};
  var state = {
    mode: "daily",
    queue: [],
    index: 0,
    answers: [],
    totalPoints: 0,
    timeLeft: SECONDS,
    timerId: null,
    tickAt: 0,
    locked: false,
    startTs: 0,
    used: []           // إجابات مستخدمة في نفس الغوصة (لتلميحات)
  };

  var STORE_KEY = "kr_saudi_v2";
  var SETTINGS_KEY = "kr_saudi_settings_v2";

  /* ------------------------------------------------------------ أدوات */
  function $(s) { return document.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }

  function loadStore() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; }
  }
  function saveStore(o) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(o)); } catch (e) {}
  }
  function loadSettings() {
    try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || { sound: true, motion: true }; }
    catch (e) { return { sound: true, motion: true }; }
  }
  function saveSettings(o) {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(o)); } catch (e) {}
  }

  // تشفير تاريخ اليوم (نفس ترتيب الأسئلة لكل الناس في نفس اليوم)
  function daySeed() {
    var d = new Date();
    var s = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    return s;
  }
  function hashSeed(n) {
    var x = Math.sin(n * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  }
  function dailyQueue() {
    var seed = daySeed();
    var idx = PROMPTS.map(function (_, i) { return i; });
    // خلط ثابت حسب اليوم
    for (var i = idx.length - 1; i > 0; i--) {
      var r = hashSeed(seed + i * 7.31);
      var j = Math.floor(r * (i + 1));
      var tmp = idx[i]; idx[i] = idx[j]; idx[j] = tmp;
    }
    return idx.slice(0, QUESTIONS_PER_DIVE).map(function (i) { return PROMPTS[i]; });
  }
  function randomQueue() {
    var idx = PROMPTS.map(function (_, i) { return i; });
    for (var i = idx.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = idx[i]; idx[i] = idx[j]; idx[j] = tmp;
    }
    return idx.slice(0, QUESTIONS_PER_DIVE).map(function (i) { return PROMPTS[i]; });
  }

  function show(screenId) {
    $$(".screen").forEach(function (s) { s.classList.remove("active"); });
    var el = $("#" + screenId);
    if (el) el.classList.add("active");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function toast(msg, ms) {
    var t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._t);
    t._t = setTimeout(function () { t.classList.remove("show"); }, ms || 2000);
  }

  /* ---------------------------------------------------- خلفية البابل */
  function spawnBubbles() {
    var ocean = $("#ocean");
    if (!ocean || ocean.dataset.ready) return;
    ocean.dataset.ready = "1";
    var rays = 4;
    for (var r = 0; r < rays; r++) {
      var ray = document.createElement("div");
      ray.className = "light-ray";
      ray.style.left = (8 + r * 24 + Math.random() * 8) + "%";
      ray.style.animationDelay = (Math.random() * 4) + "s";
      ray.style.animationDuration = (7 + Math.random() * 5) + "s";
      ocean.appendChild(ray);
    }
    var n = window.innerWidth < 520 ? 14 : 22;
    for (var i = 0; i < n; i++) {
      var b = document.createElement("div");
      b.className = "bubble";
      var size = 5 + Math.random() * 20;
      b.style.width = size + "px";
      b.style.height = size + "px";
      b.style.left = Math.random() * 100 + "%";
      b.style.animationDuration = (9 + Math.random() * 13) + "s";
      b.style.animationDelay = (-Math.random() * 20) + "s";
      ocean.appendChild(b);
    }
  }

  /* ------------------------------------------------ الإرسال التلقائي */
  function autoOn() {
    var s = loadSettings();
    return s.autoSubmit !== false;
  }
  function renderAutoBtn() {
    var b = $("#autoBtn");
    if (!b) return;
    b.classList.toggle("on", autoOn());
    b.textContent = autoOn() ? "⚡ إرسال تلقائي: شغال" : "⚡ إرسال تلقائي: مقفل";
  }
  function toggleAuto() {
    var s = loadSettings();
    s.autoSubmit = s.autoSubmit === false;
    saveSettings(s);
    renderAutoBtn();
    if (SFX) SFX.click();
    toast(s.autoSubmit ? "بنسلّم إجابتك أول ما تضغط مسافة" : "الإرسال صار بزر ↵ بس");
  }

  /* ------------------------------------------------------- المؤقّت */
  function startTimer() {
    stopTimer();
    state.timeLeft = SECONDS;
    state.tickAt = SECONDS;
    updateTimerUI();
    state.timerId = setInterval(function () {
      state.timeLeft -= 0.1;
      if (state.timeLeft <= 0) {
        state.timeLeft = 0;
        updateTimerUI();
        stopTimer();
        if (!state.locked) submit(true);
        return;
      }
      var secs = Math.ceil(state.timeLeft);
      if (secs !== state.tickAt && secs <= 5 && secs > 0) {
        state.tickAt = secs;
        if (window.KR_SFX) SFX.tick(secs <= 2);
      }
      updateTimerUI();
    }, 100);
  }
  function stopTimer() {
    if (state.timerId) { clearInterval(state.timerId); state.timerId = null; }
  }
  function updateTimerUI() {
    var pct = Math.max(0, state.timeLeft / SECONDS) * 100;
    var fill = $("#timerFill");
    var num = $("#timerNum");
    if (!fill) return;
    fill.style.width = pct + "%";
    var secs = Math.ceil(state.timeLeft);
    num.textContent = secs;
    fill.className = "timer-fill" + (secs <= 5 ? " danger" : secs <= 10 ? " warn" : "");
    num.className = "timer-num" + (secs <= 5 ? " danger" : "");
  }

  /* --------------------------------------------------- شاشة السؤال */
  function renderQuestion() {
    var p = state.queue[state.index];
    state.locked = false;
    $("#qCat").textContent = p.cat || "سؤال";
    $("#qText").textContent = p.q;
    $("#qText").style.animation = "none";
    // إعادة تشغيل الأنيميشن
    void $("#qText").offsetWidth;
    $("#qText").style.animation = "";

    var input = $("#answerInput");
    input.value = "";
    input.disabled = false;
    $("#sendBtn").disabled = false;
    $("#qNum").textContent = (state.index + 1) + " / " + state.queue.length;

    // نقاط التقدم
    var dots = $("#dots");
    dots.innerHTML = "";
    for (var i = 0; i < state.queue.length; i++) {
      var d = document.createElement("div");
      d.className = "dot" + (i < state.index ? " done" : i === state.index ? " current" : "");
      dots.appendChild(d);
    }

    $("#liveScore").innerHTML = 'غوصك: <span class="n">' + state.totalPoints + "</span> نقطة";
    renderAutoBtn();

    show("screenGame");
    if (SFX) SFX.whoosh();
    setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (e) {} }, 260);
    startTimer();
  }

  /* ------------------------------------------------------- الإرسال */
  function submit(isTimeout) {
    if (state.locked) return;
    state.locked = true;
    stopTimer();

    var p = state.queue[state.index];
    var raw = ($("#answerInput").value || "").trim();
    $("#answerInput").disabled = true;
    $("#sendBtn").disabled = true;

    var res;
    if (isTimeout && !raw) {
      res = {
        ok: false, raw: "", matchedName: null, popularity: 0, percentile: 0,
        points: 0, tier: TIERS[0], estimated: false, famousWrong: false,
        reason: "timeout", confidence: 0
      };
    } else {
      res = R.scoreAnswer(p, raw);
      if (!res.ok && !res.famousWrong && res.reason === "junk") {
        // كلام غير مفهوم → نحسبه فاتك
        res.tier = TIERS[0];
        res.points = 0;
      }
    }

    state.answers.push({ prompt: p, result: res, raw: raw });
    state.totalPoints += res.points;
    if (res.ok || res.famousWrong) state.used.push(res.matchedName || raw);

    renderFeedback(p, res, isTimeout, raw);
  }

  /* ----------------------------------------------- شاشة التغذية الراجعة */
  function renderFeedback(p, res, isTimeout, raw) {
    var tier = res.tier;
    var isMiss = !res.ok;

    $("#fbEmoji").textContent = tier.emoji;
    $("#fbEmoji").style.color = tier.color;

    var title, line;
    if (isTimeout) {
      title = "خلص الوقت! ⏰";
      line = "ما لحقت تكتب — الفئة: فاتك";
    } else if (res.famousWrong) {
      title = "إجابة مشهورة… بس مو هنا 😅";
      line = "«" + raw + "» صحيحة في سؤال ثاني، بس مو من إجابات هذا السؤال";
    } else if (isMiss) {
      title = "فاتك هذي المرة";
      line = raw ? "«" + raw + "» ما تنحسب لهذا السؤال" : "ما فيه إجابة";
    } else {
      title = tier.name;
      line = tier.line;
    }

    $("#fbTitle").textContent = title;
    $("#fbTitle").style.color = isMiss && !res.famousWrong ? "#cbd5e1" : tier.color;
    $("#fbLine").textContent = line;

    $("#fbPoints").textContent = (res.points > 0 ? "+" : "") + res.points;
    $("#fbPoints").style.color = res.points > 0 ? tier.color : "#64748b";

    // صندوق الإجابة — بدون قائمة إجابات، بس إجابتك
    var box = $("#fbAnswer");
    if (res.ok) {
      var why = res.estimated
        ? "إجابة صحيحة ✅ قيّمنا ندرتها تلقائياً وحسبنا نقاطها."
        : (tier.pts >= 60
            ? "إجابة صحيحة ✅ فئة نادرة — قليل اللي جاوبها."
            : "إجابة صحيحة ✅ بس مشهورة، في إجابات أندر منها.");
      box.innerHTML = '<div class="fb-user">إجابتك: <b>' + escapeHtml(raw) + "</b></div>" +
        '<div class="fb-why">' + why + "</div>";
      box.style.display = "block";
    } else if (res.famousWrong) {
      box.innerHTML = '<div class="fb-user">إجابتك: <b>' + escapeHtml(raw) + "</b></div>" +
        '<div class="fb-why">مشهورة… بس ما تنتمي لهذا السؤال 🤏</div>';
      box.style.display = "block";
    } else {
      box.style.display = "none";
    }

    // عمق الغوص
    var depthTotal = state.totalPoints * 10;
    $("#depthNow").textContent = depthTotal.toLocaleString("en-US") + " م";
    $("#depthBar").style.width = Math.min(100, (state.totalPoints / (QUESTIONS_PER_DIVE * 100)) * 100) + "%";

    // صوت
    if (SFX) {
      if (res.ok) SFX.correct(tier.id);
      else if (isTimeout) SFX.timeout();
      else SFX.wrong();
    }

    // اهتزاز بسيط للغلط
    if (!res.ok && navigator.vibrate) { try { navigator.vibrate([28, 40, 28]); } catch (e) {} }
    if (res.ok && tier.pts >= 60 && navigator.vibrate) { try { navigator.vibrate(18); } catch (e) {} }

    var isLast = state.index === state.queue.length - 1;
    $("#nextBtn").textContent = isLast ? "شوف غوصتك 🏁" : "السؤال التالي ←";

    show("screenFeedback");
    setTimeout(function () {
      var bar = $("#depthBar");
      bar.style.width = Math.min(100, (state.totalPoints / (QUESTIONS_PER_DIVE * 100)) * 100) + "%";
    }, 60);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* -------------------------------------------------------- التالي */
  function next() {
    if (SFX) SFX.click();
    state.index++;
    if (state.index >= state.queue.length) {
      renderFinal();
    } else {
      renderQuestion();
    }
  }

  /* ---------------------------------------------------- شاشة النهاية */
  function rankFor(points) {
    if (points <= 70) return { name: "عوالق", emoji: "🫧", line: "تراها بداية، البحر قدامك" };
    if (points <= 140) return { name: "سمكة صغيرة", emoji: "🐟", line: "تعرف الأساسيات، كمّل غوص" };
    if (points <= 220) return { name: "غواص", emoji: "🤿", line: "مستواك حلو! جبت إجابات مو الكل يعرفها" };
    if (points <= 320) return { name: "غواص عميق", emoji: "🦑", line: "ما شاء الله، معلوماتك غزيرة" };
    if (points <= 450) return { name: "واحد في الكريليون", emoji: "🌟", line: "قليل اللي يوصل هنا" };
    return { name: "أسطورة البحر الأحمر", emoji: "👑", line: "دخلت التاريخ — نادر جداً" };
  }

  function renderFinal() {
    var pts = state.totalPoints;
    var depth = pts * 10;
    var rank = rankFor(pts);

    $("#finalDepth").textContent = depth.toLocaleString("en-US");
    $("#rankBadge").innerHTML = rank.emoji + " " + rank.name;
    $("#rankLine").textContent = rank.line;

    // تفصيل الأسئلة
    var bd = $("#breakdown");
    bd.innerHTML = "";
    state.answers.forEach(function (a, i) {
      var row = document.createElement("div");
      row.className = "bd-row";
      row.style.animationDelay = (i * 70) + "ms";
      row.innerHTML =
        '<span class="e">' + a.result.tier.emoji + "</span>" +
        '<span class="q">' + escapeHtml(a.prompt.q) + "</span>" +
        '<span class="p">' + a.result.points + "</span>";
      bd.appendChild(row);
    });

    // نص المشاركة
    var tierEmoji = state.answers.map(function (a) { return a.result.tier.emoji; }).join("");
    var shareTxt =
      "🐋 كريليون سعودي — غوصة " + (state.mode === "daily" ? "اليوم" : "حرة") + "\n" +
      tierEmoji + "\n" +
      "📍 العمق: " + depth.toLocaleString("en-US") + " متر (" + pts + "/700)\n" +
      rank.emoji + " اللقب: " + rank.name + "\n" +
      "جرّبها: أنت أعمق ولا أنا؟";
    $("#shareBox").textContent = shareTxt;

    // أفضل نتيجة
    var store = loadStore();
    var key = state.mode === "daily" ? ("daily-" + daySeed()) : "free";
    var bestPrev = store[key] || 0;
    var isBest = pts > bestPrev;
    if (isBest) { store[key] = pts; store.bestEver = Math.max(store.bestEver || 0, pts); saveStore(store); }
    $("#bestLine").textContent = isBest
      ? (bestPrev > 0 ? "🎉 رقمك الشخصي الجديد! (كان " + bestPrev + ")" : "🎉 أول غوصة لك محفوظة: " + pts + " نقطة")
      : "أفضل نتيجة لك في هذا الوضع: " + Math.max(pts, bestPrev) + " نقطة";

    show("screenFinal");
    if (SFX) SFX.fanfare(pts >= 300);
    if (pts >= 450 && navigator.vibrate) { try { navigator.vibrate([30, 60, 30, 60, 60]); } catch (e) {} }
  }

  /* ------------------------------------------------------ بدء اللعبة */
  function startGame(mode) {
    if (SFX) { SFX.unlock(); SFX.click(); }
    state.mode = mode;
    state.queue = mode === "daily" ? dailyQueue() : randomQueue();
    state.index = 0;
    state.answers = [];
    state.totalPoints = 0;
    state.used = [];
    state.startTs = Date.now();
    renderQuestion();
  }

  /* ------------------------------------------------------ الإعدادات */
  function applySettings() {
    var s = loadSettings();
    if (SFX) SFX.setEnabled(s.sound !== false);
    $("#soundBtn").textContent = s.sound !== false ? "🔊" : "🔇";
    updateBestOnHome();
  }
  function toggleSound() {
    var s = loadSettings();
    s.sound = s.sound === false;
    saveSettings(s);
    if (SFX) { SFX.unlock(); SFX.setEnabled(s.sound); }
    $("#soundBtn").textContent = s.sound ? "🔊" : "🔇";
    if (s.sound && SFX) SFX.click();
    toast(s.sound ? "الصوت شغال 🔊" : "الصوت مقفل 🔇");
  }
  function updateBestOnHome() {
    var store = loadStore();
    var el = $("#bestHome");
    if (!el) return;
    var best = store.bestEver || 0;
    el.textContent = best > 0 ? "🏆 أفضل غوص لك: " + best + " نقطة (" + (best * 10) + " م)" : "";
  }

  /* ------------------------------------------------------- التشغيل */
  function init() {
    els.ocean = $("#ocean");
    spawnBubbles();
    applySettings();

    // ربط الأزرار
    $("#startDaily").addEventListener("click", function () { startGame("daily"); });
    $("#startFree").addEventListener("click", function () { startGame("free"); });
    $("#sendBtn").addEventListener("click", function () { submit(false); });
    $("#nextBtn").addEventListener("click", next);
    $("#soundBtn").addEventListener("click", toggleSound);
    $("#autoBtn").addEventListener("click", toggleAuto);

    // إرسال تلقائي عند المسافة (حلو للجوال)
    $("#answerInput").addEventListener("input", function (e) {
      var v = e.target.value;
      if (autoOn() && /\s$/.test(v) && v.trim().length >= 2 && !state.locked) {
        e.target.value = v.trim();
        submit(false);
      }
    });
    $("#againBtn").addEventListener("click", function () { startGame(state.mode === "free" ? "free" : "free"); });
    $("#homeBtn").addEventListener("click", function () { if (SFX) SFX.click(); updateBestOnHome(); show("screenStart"); });

    $("#copyBtn").addEventListener("click", function () {
      var txt = $("#shareBox").textContent;
      var done = function () { toast("تم النسخ ✅ شاركها مع ربعك"); if (SFX) SFX.score(); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(done).catch(function () { fallbackCopy(txt, done); });
      } else fallbackCopy(txt, done);
    });

    $("#shareBtn").addEventListener("click", function () {
      var txt = $("#shareBox").textContent;
      if (navigator.share) {
        navigator.share({ title: "كريليون سعودي", text: txt }).catch(function () {});
      } else {
        fallbackCopy(txt, function () { toast("تم النسخ — الصقه في الواتساب"); });
      }
    });

    // اختصارات لوحة المفاتيح
    document.addEventListener("keydown", function (e) {
      if ($("#screenGame").classList.contains("active")) {
        if (e.key === "Enter") { e.preventDefault(); submit(false); }
      } else if ($("#screenFeedback").classList.contains("active")) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); next(); }
      }
    });

    // أول لمسة تفتح الصوت
    document.addEventListener("pointerdown", function once() {
      if (SFX) SFX.unlock();
      document.removeEventListener("pointerdown", once);
    }, { once: true });

    // فقاعة خلفية كل فترة
    setInterval(function () {
      if (SFX && Math.random() > 0.55 && $("#soundBtn").textContent === "🔊") SFX.bubble();
    }, 4200);

    show("screenStart");
  }

  function fallbackCopy(txt, cb) {
    var ta = document.createElement("textarea");
    ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); cb && cb(); } catch (e) { toast("ما قدرنا ننسخ، انسخ يدوي"); }
    document.body.removeChild(ta);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
