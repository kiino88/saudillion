/* =====================================================================
   سعوديليون — منطق اللعبة الرئيسي
   ===================================================================== */
(function () {
  "use strict";

  var R = window.KR_Rarity;
  var SFX = window.KR_SFX;
  var PROMPTS = window.KR_PROMPTS;
  // اسم العرض مشترك بين دليل الفئات ونتائج الغوصة والمواجهة.
  var topTier = window.KR_TIERS.find(function (tier) { return tier.pts === 100; });
  topTier.name = "واحد في السعوديليون";

  var QUESTIONS_PER_DIVE = 7;
  var SECONDS = 25;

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
    deadline: 0,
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
    var help = $("#instructions");
    if (help && help.hidePopover) help.hidePopover();
    renderDive(screenId);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function toast(msg, ms) {
    var t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._t);
    t._t = setTimeout(function () { t.classList.remove("show"); }, ms || 2000);
  }

  /* ==================== الرسم يستعمل نتائج الغوصة الفعلية ==================== */
  var levels = [
    [0, 24, "السطح"], [200, 76, "منطقة الشفق"], [1000, 146, "منتصف الليل"],
    [4000, 244, "منطقة الأعماق"], [7000, 331, "قاع الخندق"]
  ];

  function depthPosition(meters) {
    for (var i = 1; i < levels.length; i++) {
      var lower = levels[i], upper = levels[i - 1];
      if (meters < lower[0]) {
        var ratio = (meters - upper[0]) / (lower[0] - upper[0]);
        var zone = i === 1 && meters > 0 ? "منطقة الضوء" : upper[2];
        return { y: upper[1] + ratio * (lower[1] - upper[1]), zone: zone };
      }
    }
    return { y: levels[4][1], zone: levels[4][2] };
  }

  /* موضع الكاميرا من العمق الفعلي، بمعزل عن عدّاد السؤال وحساب النقاط. */
  var camera = { meters: 0, target: 0, frame: 0 };
  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function drawOcean(meters) {
    var ocean = $("#ocean");
    function ramp(from, to) {
      return Math.max(0, Math.min(1, (meters - from) / (to - from)));
    }
    // المشهد يتحرك بسرعات مختلفة بحسب بُعد كل طبقة عن اللاعب.
    ocean.style.setProperty("--lift", Math.min(meters * 3, 340) + "px");
    ocean.style.setProperty("--distance", (meters * .64 + 120 * ramp(0, 120)) + "px");
    ocean.style.setProperty("--dusk", ramp(90, 600));
    ocean.style.setProperty("--night", ramp(130, 1450));
    ocean.style.setProperty("--trench", ramp(2200, 5000));
    $(".shoal").style.opacity = 1 - ramp(150, 310);
    $(".ray").style.opacity = ramp(125, 260) - ramp(860, 1100);
    $(".jellies").style.opacity = ramp(900, 1100) - ramp(3700, 4100);
    $(".angler").style.opacity = ramp(3700, 4100);
    var drift = 70 * (1 - ramp(0, 100)) - 16 * Math.sin(meters / 270);
    $(".wildlife").style.transform = "translateY(" + drift + "px)";
    var displayMeters = Math.round(meters);
    $(".current-depth").textContent = displayMeters.toLocaleString("en-US");
    var zone = depthPosition(displayMeters).zone;
    if ($(".current-zone").textContent !== zone) $(".current-zone").textContent = zone;
    camera.meters = meters;
  }

  function diveTo(meters) {
    var ocean = $("#ocean");
    var app = $(".app");
    var from = camera.meters;
    if (ocean.dataset.depth === String(meters) && !reducedMotion.matches) return;
    cancelAnimationFrame(camera.frame);
    camera.target = meters;
    ocean.dataset.depth = meters;
    if (meters <= from || reducedMotion.matches) {
      app.classList.remove("descending");
      drawOcean(meters);
      return;
    }

    // كل إجابة أندر تعطي نزول أطول، من دون تعطيل زر السؤال التالي.
    var gain = meters - from;
    var duration = 760 + Math.min(gain, 1000) * .65;
    var start = performance.now();
    app.classList.add("descending");
    function step(now) {
      var t = Math.max(0, Math.min(1, (now - start) / duration));
      var progress = t * t * (3 - 2 * t);
      var dip = Math.sin(Math.PI * t);
      app.style.setProperty("--descent", (dip * (4 + Math.min(gain, 1000) / 170)) + "vh");
      app.style.setProperty("--scale", 1 - dip * .045);
      drawOcean(from + gain * progress);
      if (t < 1) camera.frame = requestAnimationFrame(step);
      else app.classList.remove("descending");
    }
    camera.frame = requestAnimationFrame(step);
  }

  reducedMotion.addEventListener("change", function () {
    if (reducedMotion.matches) diveTo(camera.target);
  });

  function renderDive(screenId) {
    var start = screenId === "screenStart";
    var daily = start || state.mode === "daily";
    var today = new Date();
    var year = today.getFullYear();
    var day = (Date.UTC(year, today.getMonth(), today.getDate()) - Date.UTC(year, 0, 0)) / 86400000;
    $(".mode").textContent = daily ? "تحدّي يومي" : "غوصة حرّة";
    $(".dive-label").textContent = daily ? "الغوص اليومي" : "الغوص الحر";
    $(".dive-number").textContent = daily ? "رقم " + String(day).padStart(3, "0") : "أسئلة عشوائية";
    $("h1").textContent = screenId === "screenFinal" ? "حصيلة غوصتك" : (daily ? "غوصة اليوم" : "غوصة حرّة");
    $(".fb-index").textContent = $("#qNum").textContent;

    var points = start ? 0 : state.totalPoints;
    diveTo(points * 10);
    $(".meter-num").textContent = (points * 10).toLocaleString("en-US");
    $("#liveScore .n").textContent = points;
    var meters = 0, x = 265, depth = depthPosition(0);
    var trail = "M" + x + " " + depth.y;
    var positions = $(".positions");
    positions.replaceChildren();
    function mark() {
      var point = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      point.setAttribute("class", "route-point");
      point.setAttribute("cx", x);
      point.setAttribute("cy", depth.y);
      point.setAttribute("r", meters ? 3 : 4);
      positions.appendChild(point);
    }
    mark();
    if (!start) state.answers.forEach(function (answer, i) {
      var oldX = x, oldY = depth.y;
      meters += answer.result.points * 10;
      depth = depthPosition(meters);
      x = 265 - (i + 1) * 23 - Math.sin((i + 1) * Math.PI / 3.5) * 20;
      var mid = (oldY + depth.y) / 2;
      trail += " C" + oldX + " " + mid + " " + x + " " + mid + " " + x + " " + depth.y;
      mark();
    });
    $(".trail").setAttribute("d", trail);
    $(".guide").setAttribute("d", "M" + x + " " + depth.y + "H12");
    var chart = $(".chart");
    chart.style.setProperty("--x", (x / 450 * 100) + "%");
    chart.style.setProperty("--y", (depth.y / 365 * 100) + "%");
    chart.classList.toggle("at-bottom", depth.y > 290);
    $(".here").textContent = start ? "البداية" : "أنت هنا";
    $(".zone-name").textContent = depth.zone;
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
    b.setAttribute("aria-pressed", String(autoOn()));
    b.textContent = autoOn() ? "إرسال تلقائي بالمسافة" : "الإرسال التلقائي مقفل";
  }
  function toggleAuto() {
    var s = loadSettings();
    s.autoSubmit = s.autoSubmit === false;
    saveSettings(s);
    renderAutoBtn();
    if (SFX) SFX.click();
    toast(s.autoSubmit ? "المسافة ترسل الإجابة المكتملة تلقائيًا" : "الإرسال بزر الإرسال أو Enter");
  }

  /* ------------------------------------------------------- المؤقّت */
  function startTimer() {
    stopTimer();
    state.timeLeft = SECONDS;
    state.tickAt = SECONDS;
    state.deadline = Date.now() + SECONDS * 1000;
    updateTimerUI();
    state.timerId = setInterval(function () {
      state.timeLeft = (state.deadline - Date.now()) / 1000;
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
    num.textContent = "00:" + String(secs).padStart(2, "0");
    fill.className = "timer-fill" + (secs <= 5 ? " danger" : secs <= 10 ? " warn" : "");
    num.className = "timer-num" + (secs <= 5 ? " danger" : "");
  }

  /* --------------------------------------------------- شاشة السؤال */
  function resetHint() {
    $("#qHint").textContent = "جرّب قد ما تبي لين تصيب أو يخلص الوقت.";
    $("#qHint").classList.remove("retry");
    $("#answerInput").removeAttribute("aria-invalid");
  }

  function renderQuestion() {
    var p = state.queue[state.index];
    state.locked = false;
    resetHint();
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

    renderAutoBtn();

    show("screenGame");
    if (SFX) SFX.whoosh();
    setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (e) {} }, 260);
    startTimer();
  }

  /* ------------------------------------------------------- الإرسال */
  function submit(isTimeout) {
    if (state.locked) return;
    isTimeout = isTimeout || Date.now() >= state.deadline;
    var p = state.queue[state.index];
    var raw = ($("#answerInput").value || "").trim();
    var res = R.scoreAnswer(p, isTimeout ? "" : raw);
    if (isTimeout) res.reason = "timeout";

    // الخطأ ما ينهي السؤال ولا يغيّر موعد انتهاء الوقت.
    if (!isTimeout && !res.ok) {
      $("#qHint").classList.add("retry");
      $("#qHint").textContent = !raw ? "اكتب إجابتك قبل ما يخلص الوقت." :
        res.reason === "unverified" ? "ما عرفنا الإجابة. عدّلها أو جرّب غيرها." :
        "هالإجابة ما تنحسب. جرّب مرّة ثانية.";
      var input = $("#answerInput");
      input.setAttribute("aria-invalid", "true");
      input.focus();
      input.select();
      if (SFX && raw) SFX.wrong();
      return;
    }

    state.locked = true;
    stopTimer();
    $("#answerInput").disabled = true;
    $("#sendBtn").disabled = true;

    state.answers.push({ prompt: p, result: res, raw: raw });
    state.totalPoints += res.points;
    if (res.ok) state.used.push(res.matchedName || raw);

    renderFeedback(p, res, isTimeout, raw);
  }

  /* ----------------------------------------------- شاشة التغذية الراجعة */
  function renderFeedback(p, res, isTimeout, raw) {
    var tier = res.tier;
    $("#screenFeedback").dataset.status = res.ok ? "correct" : "miss";
    $("#fbEmoji").textContent = tier.emoji;
    $("#fbTitle").textContent = isTimeout ? "خلص الوقت!" : tier.name;
    $("#fbLine").textContent = isTimeout ? "انتهت الـ٢٥ ثانية. عمقك ما تغيّر." : tier.line;
    $("#fbPoints").textContent = (res.points > 0 ? "+" : "") + res.points;

    // نعرض إجابة اللاعب وحدها، بدون أي إجابات من المكتبة.
    var box = $("#fbAnswer");
    box.textContent = "";
    box.style.display = raw ? "block" : "none";
    if (raw) {
      box.appendChild(document.createTextNode("إجابتك "));
      var answer = document.createElement("bdi");
      answer.textContent = raw;
      box.appendChild(answer);
    }

    // عمق الغوص
    var depthTotal = state.totalPoints * 10;
    $(".depth-gain").textContent = res.ok ? "نزلت " + (res.points * 10).toLocaleString("en-US") + " م" : "";
    $("#depthNow").textContent = depthTotal.toLocaleString("en-US") + " م";
    $("#depthBar").style.width = Math.min(100, (state.totalPoints / (QUESTIONS_PER_DIVE * 100)) * 100) + "%";

    // صوت
    if (SFX) {
      if (res.ok) SFX.correct(tier.id);
      else SFX.timeout();
    }

    // اهتزاز بسيط للغلط
    if (!res.ok && navigator.vibrate) { try { navigator.vibrate([28, 40, 28]); } catch (e) {} }
    if (res.ok && tier.pts >= 60 && navigator.vibrate) { try { navigator.vibrate(18); } catch (e) {} }

    var isLast = state.index === state.queue.length - 1;
    $("#nextBtn").textContent = isLast ? "شوف حصيلة غوصتك ←" : "السؤال التالي ←";

    show("screenFeedback");
    $("#nextBtn").focus({ preventScroll: true });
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
    if (points <= 450) return { name: topTier.name, emoji: "🌟", line: "قليل اللي يوصل هنا" };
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
    $(".share-preview").open = false;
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
      "🐋 سعوديليون — غوصة " + (state.mode === "daily" ? "اليوم" : "حرة") + "\n" +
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
    $(".final-score").focus({ preventScroll: true });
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
    $("#soundBtn").setAttribute("aria-pressed", String(s.sound !== false));
    updateBestOnHome();
  }
  function toggleSound() {
    var s = loadSettings();
    s.sound = s.sound === false;
    saveSettings(s);
    if (SFX) { SFX.unlock(); SFX.setEnabled(s.sound); }
    $("#soundBtn").setAttribute("aria-pressed", String(s.sound));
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
    applySettings();

    // ربط الأزرار
    $("#startDaily").addEventListener("click", function () { startGame("daily"); });
    $("#startFree").addEventListener("click", function () { startGame("free"); });
    $("#sendBtn").addEventListener("click", function () { submit(false); });
    $("#nextBtn").addEventListener("click", next);
    $("#soundBtn").addEventListener("click", toggleSound);
    $("#autoBtn").addEventListener("click", toggleAuto);

    // المسافة ترسل الإجابة الكاملة فقط، ولا تقطع اسماً مركّباً أو تستهلك محاولة.
    $("#answerInput").addEventListener("input", function (e) {
      var v = e.target.value;
      if (e.target.hasAttribute("aria-invalid")) resetHint();
      if (!autoOn() || e.isComposing || state.locked || !/\s$/.test(v) || !v.trim()) return;
      var p = state.queue[state.index];
      var k = R.key(v);
      var complete = false, prefix = false;
      R.parseAnswers(p).forEach(function (a) {
        a.keys.forEach(function (candidate) {
          if (candidate === k) complete = true;
          else if (candidate.startsWith(k)) prefix = true;
        });
      });
      if (complete && !prefix) submit(false);
    });
    $("#againBtn").addEventListener("click", function () { startGame("free"); });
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
        navigator.share({ title: "سعوديليون", text: txt }).catch(function () {});
      } else {
        fallbackCopy(txt, function () { toast("تم النسخ — الصقه في الواتساب"); });
      }
    });

    // اختصارات لوحة المفاتيح
    document.addEventListener("keydown", function (e) {
      if (e.isComposing || e.repeat || e.defaultPrevented) return;
      if (e.target.closest("button, summary, a")) return;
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
      if (SFX && Math.random() > 0.55 && $("#soundBtn").getAttribute("aria-pressed") === "true") SFX.bubble();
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
