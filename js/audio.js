/* =====================================================================
   كريليون سعودي — محرك الأصوات
   كل الأصوات تُولّد بالكود (Web Audio API) — بدون أي ملف خارجي
   ===================================================================== */
(function () {
  "use strict";

  var ctx = null;
  var master = null;
  var enabled = true;
  var unlocked = false;

  function ensure() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.34;
    master.connect(ctx.destination);
    return ctx;
  }

  // لازم لمسة من المستخدم قبل ما يشتغل الصوت في المتصفحات
  function unlock() {
    var c = ensure();
    if (!c) return;
    if (c.state === "suspended") c.resume();
    unlocked = true;
  }

  function now() { return ctx ? ctx.currentTime : 0; }

  /* ---------------------------------------------------- أدوات توليد الصوت */
  function tone(freq, start, dur, type, gainVal, glideTo) {
    if (!ctx || !enabled) return;
    var t0 = now() + start;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t0);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gainVal || 0.2, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(master);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  function noise(start, dur, filterFreq, gainVal, sweepTo) {
    if (!ctx || !enabled) return;
    var t0 = now() + start;
    var len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(filterFreq || 900, t0);
    if (sweepTo) bp.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
    bp.Q.value = 1.1;
    var g = ctx.createGain();
    g.gain.setValueAtTime(gainVal || 0.16, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp); bp.connect(g); g.connect(master);
    src.start(t0);
  }

  /* ------------------------------------------------------------- المؤثرات */
  var API = {
    unlock: unlock,

    setEnabled: function (v) {
      enabled = !!v;
      if (master) master.gain.value = enabled ? 0.34 : 0;
    },
    isEnabled: function () { return enabled; },

    /* ضغطة زر */
    click: function () {
      ensure();
      tone(520, 0, 0.06, "triangle", 0.1, 380);
    },

    /* ظهور سؤال */
    whoosh: function () {
      ensure();
      noise(0, 0.45, 300, 0.12, 1800);
      tone(160, 0, 0.28, "sine", 0.06, 90);
    },

    /* آخر 5 ثواني */
    tick: function (urgent) {
      ensure();
      tone(urgent ? 1100 : 820, 0, 0.05, "square", urgent ? 0.11 : 0.055);
    },

    /* إجابة صحيحة — نغمة تعلو حسب الفئة */
    correct: function (tierId) {
      ensure();
      var seqs = {
        plankton: [[523, 0], [659, 0.09]],
        clever:   [[523, 0], [659, 0.09], [784, 0.18]],
        schooler: [[523, 0], [659, 0.09], [784, 0.18], [988, 0.27]],
        rare:     [[659, 0], [784, 0.09], [988, 0.18], [1175, 0.27]],
        deep:     [[659, 0], [880, 0.08], [1047, 0.16], [1319, 0.24], [1568, 0.32]],
        krillion: [[784, 0], [988, 0.07], [1175, 0.14], [1568, 0.21], [1976, 0.28], [2349, 0.36]]
      };
      var seq = seqs[tierId] || seqs.plankton;
      for (var i = 0; i < seq.length; i++) {
        tone(seq[i][0], seq[i][1], 0.22, "sine", 0.19);
        tone(seq[i][0] * 2, seq[i][1], 0.14, "triangle", 0.05);
      }
      if (tierId === "krillion" || tierId === "deep") {
        noise(0.32, 0.6, 3000, 0.1, 6000);
      }
    },

    /* إجابة غلط */
    wrong: function () {
      ensure();
      tone(210, 0, 0.22, "sawtooth", 0.13, 120);
      tone(150, 0.12, 0.28, "sine", 0.1, 70);
      noise(0.02, 0.18, 400, 0.07);
    },

    /* فقاعة — صوت الخلفية اللطيف */
    bubble: function () {
      ensure();
      var f = 380 + Math.random() * 520;
      tone(f, 0, 0.12, "sine", 0.045, f * 2.4);
    },

    /* انتهى الوقت */
    timeout: function () {
      ensure();
      tone(440, 0, 0.15, "square", 0.1);
      tone(330, 0.16, 0.15, "square", 0.1);
      tone(220, 0.32, 0.35, "sawtooth", 0.1, 140);
    },

    /* عدّاد النقاط */
    score: function () {
      ensure();
      tone(880, 0, 0.07, "triangle", 0.09);
      tone(1320, 0.05, 0.09, "triangle", 0.07);
    },

    /* نهاية الغوصة — فانفير */
    fanfare: function (good) {
      ensure();
      var base = good ? 523 : 392;
      var notes = [0, 4, 7, 12, 16];
      for (var i = 0; i < notes.length; i++) {
        var f = base * Math.pow(2, notes[i] / 12);
        tone(f, i * 0.11, 0.45, "sine", 0.16);
        tone(f * 2, i * 0.11, 0.3, "triangle", 0.045);
      }
      noise(0.55, 0.9, 2500, 0.1, 800);
    },

    /* فتح/إغلاق */
    swipe: function () {
      ensure();
      noise(0, 0.16, 1200, 0.06, 400);
    }
  };

  window.KR_SFX = API;
})();
