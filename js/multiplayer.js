// انسخ إعدادات تطبيق الويب من Firebase هنا. فعّل الدخول المجهول وانشر قواعد الغرف.
const firebaseConfig = {
  apiKey: "AIzaSyA6bNyQzR-21XtEiEiu6_I-N-MSMo2kzIQ",
  authDomain: "saudillion.firebaseapp.com",
  databaseURL: "https://saudillion-default-rtdb.firebaseio.com",
  projectId: "saudillion",
  storageBucket: "saudillion.firebasestorage.app",
  messagingSenderId: "876354397463",
  appId: "1:876354397463:web:d1a9efe0774b53c83f8352",
  measurementId: "G-877Q7CNKRY"
};

const TARGET = 5;
const CODE = /^[A-Z0-9]{4}$/;
const PLAYERS = ["p1", "p2"];
const bank = () => window.KR_PROMPTS;
const questionFor = room => bank().find(q => q.id === room.questionIds[room.currentRound]);

export function normalizeArabic(str) {
  return window.KR_Rarity.normalize(String(str ?? "").replace(/[\u064B-\u065F\u0670]/g, ""));
}

export function grade(prompt, text) {
  // نفس المطابقة وسلّم النقاط في الغوصة الفردية، عند الإرسال وعند حسم الجولة.
  const score = window.KR_Rarity.scoreAnswer(prompt, normalizeArabic(text) || text);
  if (!score.ok) return { text, valid: false, rarity: null, reason: score.reason };
  return { text, valid: true, rarity: score.points };
}

const answerHint = "جرّب قد ما تبي. أول إجابة صحيحة تعتمد، والأندر تكسب الجولة.";
const retryMessages = {
  empty: "اكتب إجابتك أولًا.",
  junk: "اكتب إجابة محدّدة تناسب السؤال وجرّب مرة ثانية.",
  "other-prompt": "هذي إجابة لسؤال ثاني. جرّب إجابة تناسب هالسؤال.",
  "famous-wrong": "إجابتك ما تنطبق على هالسؤال. جرّب غيرها.",
  unverified: "ما لقينا إجابتك ضمن إجابات هالسؤال. راجع الكتابة أو جرّب غيرها."
};

export function shuffleIds() {
  const ids = bank().map(q => q.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

function token() {
  return Array.from(crypto.getRandomValues(new Uint32Array(3)), n => n.toString(36)).join("-");
}

function roomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(4)), n => chars[n % chars.length]).join("");
}

function newMatch() {
  return {
    questionIds: shuffleIds(), currentRound: 0, scores: { p1: 0, p2: 0 },
    roundId: token(), answers: null, submitted: null, lastRoundResult: null
  };
}

// المعاملة تطابق معرّف الجولة حتى لا تعيد رسالة متأخرة احتساب نقطة أو بدء جولة.
export function resolveRound(room, roundId) {
  if (room?.status !== "playing" || room.roundId !== roundId ||
      !room.answers?.p1 || !room.answers?.p2) return;
  const prompt = questionFor(room);
  if (!prompt) return;
  const p1 = grade(prompt, room.answers.p1);
  const p2 = grade(prompt, room.answers.p2);
  const difference = (p1.rarity ?? -1) - (p2.rarity ?? -1);
  const winner = difference > 0 ? "p1" : difference < 0 ? "p2" : "tie";
  const scores = { ...room.scores };
  if (winner !== "tie") scores[winner]++;
  return {
    ...room, scores, lastRoundResult: { roundId, winner, p1, p2 },
    status: Math.max(scores.p1, scores.p2) >= TARGET ? "finished" : "round_result"
  };
}

export function nextRound(room, roundId) {
  if (room?.status !== "round_result" || room.roundId !== roundId) return;
  const currentRound = room.currentRound + 1;
  const ids = room.questionIds.slice();
  // إذا كثرت التعادلات نخلط دفعة إضافية مع تجنب تكرار السؤال السابق مباشرةً.
  if (currentRound >= ids.length) {
    const extra = shuffleIds();
    if (extra[0] === ids.at(-1)) extra.push(extra.shift());
    ids.push(...extra);
  }
  return {
    ...room, currentRound, questionIds: ids, roundId: token(), status: "playing",
    answers: null, submitted: null, lastRoundResult: null
  };
}

export function rematch(room, roundId) {
  if (room?.status !== "finished" || room.roundId !== roundId) return;
  return { ...room, ...newMatch(), status: "playing" };
}

// لا تُحمّل حزم Firebase عند لعب الغوصة الفردية.
let connection;
async function connect() {
  const base = "https://www.gstatic.com/firebasejs/10.14.1/";
  const [appSdk, authSdk, dbSdk] = await Promise.all([
    import(base + "firebase-app.js"),
    import(base + "firebase-auth.js"),
    import(base + "firebase-database.js")
  ]);
  const app = appSdk.initializeApp(firebaseConfig, "duel");
  // هوية مستقلة في كل تبويب حتى يقدر لاعبان على نفس الجهاز يجرّبون الغرفة.
  const auth = authSdk.initializeAuth(app, { persistence: authSdk.inMemoryPersistence });
  const db = dbSdk.getDatabase(app);
  const { user } = await authSdk.signInAnonymously(auth);
  return { api: dbSdk, db, uid: user.uid };
}

function describeError(error) {
  if (error instanceof RoomError) return error.message;
  if (error.code === "auth/operation-not-allowed") return "فعّل تسجيل الدخول المجهول في Firebase أولًا.";
  if (error.code?.startsWith("auth/")) return "تعذّر تسجيل الدخول. تحقّق من إعدادات Firebase واتصالك.";
  if (/permission.denied/i.test(error.message)) return "تعذّر الوصول للغرفة. تأكد من الرمز وقواعد قاعدة البيانات.";
  return "تعذّر الاتصال بالغرفة. تحقّق من الإنترنت وحاول مرة ثانية.";
}

class RoomError extends Error {}

function joinMessage(status) {
  if (!status) return "ما لقينا الغرفة. تأكّد من الرمز أو اطلب رابطًا جديدًا.";
  if (status === "finished") return "انتهت المباراة في هالغرفة.";
  return "الغرفة ممتلئة. فيها لاعبان بالفعل.";
}

class Room {
  constructor({ api, db, uid }, code, seat, name) {
    this.api = api;
    this.ref = api.ref(db, "rooms/" + code);
    this.code = code;
    this.seat = seat;
    this.player = { uid, name: name || (seat === "p1" ? "اللاعب 1" : "اللاعب 2") };
    this.listeners = [];
    this.state = {};
    this.closed = false;
  }

  async create() {
    const data = { ...newMatch(), status: "waiting", players: { p1: this.player } };
    const result = await this.api.runTransaction(this.ref, current =>
      current === null ? data : undefined, { applyLocally: false });
    return result.committed;
  }

  async join() {
    const { child, get } = this.api;
    const status = child(this.ref, "status");
    const initial = (await get(status)).val();
    if (initial !== "waiting") throw new RoomError(joinMessage(initial));
    try {
      const result = await this.change(current => {
        if (current.status !== "waiting" || current.players.p2) return;
        if (current.players.p1.uid === this.player.uid) throw new RoomError("أنت صاحب الغرفة.");
        return { ...current, players: { ...current.players, p2: this.player }, status: "playing" };
      });
      if (result?.committed) return;
    } catch (error) {
      const latest = (await get(status)).val();
      if (latest === "waiting") throw error;
      throw new RoomError(joinMessage(latest));
    }
    throw new RoomError(joinMessage((await get(status)).val()));
  }

  async change(transition) {
    // قد تبدأ معاملة Firebase بقيمة فارغة إذا كانت الذاكرة المحلية تحتوي حقولًا متفرقة فقط.
    const initial = (await this.api.get(this.ref)).val();
    if (this.closed || !initial) return;
    return this.api.runTransaction(this.ref, current => {
      if (this.closed) return;
      return transition(current ?? initial);
    }, { applyLocally: false });
  }

  async watch(render, fail) {
    const { onValue, onDisconnect, child } = this.api;
    this.disconnect = onDisconnect(this.ref);
    await this.disconnect.remove();
    if (this.closed) return;
    // ما نراقب answers. القواعد تحجب إجابة الخصم حتى يكتمل الإرسال من الطرفين.
    const fields = ["status", "players", "scores", "questionIds", "currentRound",
      "roundId", "submitted", "lastRoundResult"];
    const pending = new Set(fields);
    const update = () => {
      if (this.closed || pending.size) return;
      const state = this.state;
      if (!state.status || state.players?.[this.seat]?.uid !== this.player.uid) {
        this.close(false);
        fail(new RoomError("غادر خويك الغرفة أو انقطع الاتصال. تقدر تبدأ غرفة جديدة."));
        return;
      }
      // تصل إشعارات الحقول تباعاً. لا نعرض نتيجة قديمة مع سؤال جديد.
      const showingResult = state.status === "round_result" || state.status === "finished";
      if (!state.scores || !state.questionIds || state.currentRound == null || !state.roundId) return;
      if (state.status !== "waiting" && !state.players.p2) return;
      if (showingResult && state.lastRoundResult?.roundId !== state.roundId) return;
      if (!showingResult && state.lastRoundResult) return;
      if (!questionFor(state)) {
        fail(new RoomError("إصدار الأسئلة مختلف. حدّث الصفحة وجرّب مرة ثانية."));
        return;
      }
      render(state);
      // المضيف وحده يحسم الجولة وينقل اللاعبين معاً، والمعاملة تحمي من تكرار التنفيذ.
      if (this.seat !== "p1") return;
      const id = state.roundId;
      const ready = PLAYERS.every(key => state.submitted?.[key] === id);
      if (state.status === "playing" && ready && this.resolving !== id) {
        this.resolving = id;
        this.change(current => resolveRound(current, id)).catch(fail);
      }
      if (state.status === "round_result" && this.advancing !== id) {
        this.advancing = id;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
          if (!this.closed && this.state.roundId === id) {
            this.change(current => nextRound(current, id)).catch(fail);
          }
        }, 4000);
      }
    };

    for (const key of fields) {
      const unsubscribe = onValue(child(this.ref, key), snapshot => {
        if (this.closed) return;
        this.state[key] = snapshot.val();
        pending.delete(key);
        // نجمع إشعارات الحقول من نفس الكتابة قبل تحديث الشاشة.
        clearTimeout(this.repaint);
        this.repaint = setTimeout(update, 0);
      }, fail);
      this.listeners.push(unsubscribe);
    }
  }

  submit(answer, id) {
    // نرسل معرّف الجولة مع الإجابة حتى ترفض القواعد أي إرسال متأخر.
    return this.api.update(this.ref, {
      ["answers/" + this.seat]: answer,
      ["submitted/" + this.seat]: id
    });
  }

  close(removeRoom = true) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    clearTimeout(this.repaint);
    for (const unsubscribe of this.listeners) unsubscribe();
    this.listeners = [];
    // إذا انقطع الاتصال قبل وصول الحذف، ينفذه الخادم بدلاً من المتصفح.
    if (removeRoom) this.api.remove(this.ref).then(() => this.disconnect?.cancel()).catch(() => {});
    else this.disconnect?.cancel().catch(() => {});
  }
}

function initDuel() {
  const dialog = document.getElementById("duel");
  const start = document.getElementById("startDuel");
  const find = selector => dialog.querySelector(selector);
  const configured = ["apiKey", "authDomain", "databaseURL", "projectId", "appId"]
    .every(key => firebaseConfig[key] && !firebaseConfig[key].startsWith("YOUR_"));
  let active = null;
  let generation = 0;
  let connectingTimer;
  let view = "";
  let nickname = "";

  function clearRoom() {
    generation++;
    clearTimeout(connectingTimer);
    active?.close();
    active = null;
    view = "";
    const url = new URL(location.href);
    if (url.searchParams.has("room")) {
      url.searchParams.delete("room");
      history.replaceState(history.state, "", url);
    }
  }

  function home() {
    clearRoom();
    dialog.close();
    start.focus({ preventScroll: true });
  }

  function page(title, body, label = "مواجهة فردية") {
    dialog.innerHTML = `
      <div class="mp-head">
        <span class="mp-label">${label}</span>
        <button type="button" class="icon-btn" data-action="home" aria-label="إغلاق الغرفة">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>
        </button>
      </div>
      <div class="mp-body">
        <h2 id="duelTitle" tabindex="-1"></h2>
        ${body}
        <p class="mp-error" role="alert"></p>
      </div>`;
    find("#duelTitle").textContent = title;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    find("#duelTitle").focus({ preventScroll: true });
  }

  const homeButton = '<button type="button" class="btn ghost row" data-action="home">العودة للرئيسية</button>';

  function lobby(error = "") {
    clearRoom();
    page("العب ضد خويك", `
      <p class="mp-tip">أول إجابة صحيحة تعتمد لكل لاعب. نقارن ندرة الإجابتين من ١٠ إلى ١٠٠ نقطة. الأندر تكسب الجولة، وإذا تساوت الدرجات تتعادلون. أول من يكسب ٥ جولات يفوز بالمباراة.</p>
      <div class="mp-lobby">
        <label for="mpName">اسمك <span>(اختياري)</span></label>
        <input id="mpName" class="answer-input" autocomplete="nickname" dir="auto" maxlength="24" placeholder="اكتب اسمك">
        <button type="button" class="btn row" data-action="create">إنشاء غرفة</button>
        <div class="mp-or">أو ادخل برمز</div>
        <form id="mpJoin">
          <label for="mpCode">رمز الغرفة</label>
          <div class="mp-pair">
            <input id="mpCode" class="answer-input" dir="ltr" maxlength="4" placeholder="K9M2"
              autocomplete="off" spellcheck="false" autocapitalize="characters" required>
            <button class="btn ghost" type="submit">انضمام</button>
          </div>
        </form>
      </div>`);
    find("#mpName").value = nickname;
    if (error) find(".mp-error").textContent = error;
  }

  function waiting(room) {
    const link = location.origin + location.pathname + "?room=" + room.code;
    page("بانتظار دخول خويك...", `
      <p class="mp-tip">شارك الرابط أو أرسل الرمز. تبدأ الجولة الأولى أول ما يدخل خويك.</p>
      <div class="mp-ticket">
        <span>رمز الغرفة</span><bdi dir="ltr" id="mpRoomCode">${room.code}</bdi>
        <div class="mp-waiting" aria-hidden="true"><i></i><i></i><i></i></div>
      </div>
      <label for="mpLink">رابط الدعوة</label>
      <div class="mp-pair">
        <input class="answer-input" id="mpLink" dir="ltr" readonly>
        <button type="button" class="btn" data-action="copy">نسخ الرابط</button>
      </div>
      <div role="status" class="mp-copy"></div>
      ${homeButton}`);
    find("#mpLink").value = link;
  }

  async function copyInvite(button) {
    const field = find("#mpLink");
    const notice = find(".mp-copy");
    try {
      await navigator.clipboard.writeText(field.value);
      notice.textContent = "تم نسخ الرابط";
    } catch {
      field.focus();
      field.select();
      if (!document.execCommand?.("copy")) {
        notice.textContent = "حدّدنا الرابط لك، انسخه يدويًا.";
        return;
      }
      notice.textContent = "تم نسخ الرابط";
    }
    button.focus();
  }

  function scoreboard(room) {
    return `<div class="mp-score">${PLAYERS.map(key => `
      <div class="mp-person ${key === active.seat ? "mp-me" : ""}">
        <span>${key === active.seat ? "أنت" : "خويك"}</span>
        <bdi dir="auto" data-player="${key}"></bdi>
        <strong aria-label="فاز بـ${room.scores[key]} من ٥ جولات">${room.scores[key]}</strong>
        <div class="mp-dots" aria-hidden="true">${Array.from({length: TARGET}, (_, i) =>
          i < room.scores[key] ? '<i class="mp-lit"></i>' : '<i></i>').join("")}</div>
      </div>`).join("")}</div>`;
  }

  function render(room) {
    clearTimeout(connectingTimer);
    const turn = room.roundId;
    const nextView = turn + ":" + room.status;
    if (view === nextView) return; // لا نمسح النص أثناء كتابة اللاعب إذا أرسل خصمه أولًا.
    view = nextView;
    if (room.status === "waiting") return waiting(active);
    const prompt = questionFor(room);
    const label = `الغرفة <bdi dir="ltr">${active.code}</bdi> · الجولة ${room.currentRound + 1}`;
    const board = scoreboard(room);
    if (room.status === "playing") {
      page("من يجيب الأندر؟", `
        ${board}
        <div class="mp-question">
          <span class="q-cat"></span>
          <h3 id="mpQuestion"></h3>
        </div>
        <form id="mpSubmit">
          <label for="mpAnswer">إجابتك</label>
          <div class="mp-pair">
            <input class="answer-input" id="mpAnswer" dir="auto" aria-describedby="mpQuestion mpSent"
              autocomplete="off" maxlength="90" spellcheck="false" enterkeyhint="send">
            <button class="btn" type="submit">أرسل إجابتك</button>
          </div>
        </form>
        <p id="mpSent" role="status" class="mp-tip">${answerHint}</p>`, label);
      find(".q-cat").textContent = prompt.cat;
      find("#mpQuestion").textContent = prompt.q;
      if (room.submitted?.[active.seat] === turn) lockInput("تم إرسال إجابتك، بانتظار خويك...");
      else find("#mpAnswer").focus({ preventScroll: true });
    } else {
      const result = room.lastRoundResult;
      if (!result || result.roundId !== turn) { view = ""; return; }
      const final = room.status === "finished";
      const won = result.winner === active.seat;
      const tie = result.winner === "tie";
      const title = final ? (won ? "فزت بالمباراة!" : "خسرت المباراة") :
        tie ? "تعادل في الجولة" : won ? "فزت بالجولة!" : "خويك فاز بالجولة";
      page(title, `
        <p id="mpWinner" class="mp-verdict" role="status"></p>
        ${board}
        <h3 id="mpQuestion"></h3>
        <div class="mp-results">${PLAYERS.map(key => `
          <div class="mp-answer ${result.winner === key ? "mp-best" : ""}" data-result="${key}">
            <bdi dir="auto" data-player="${key}"></bdi>
            <bdi class="mp-text" dir="auto"></bdi>
            <div class="mp-validity"><span></span><strong></strong></div>
            <div class="mp-meter" aria-hidden="true"><i></i></div>
          </div>`).join("")}
        </div>
        ${final ? `<div class="mp-end">
          <button type="button" class="btn" data-action="again">العب مرة ثانية</button>
          ${homeButton}</div>` : `<div class="mp-next">الجولة التالية بعد ٤ ثوانٍ</div>`}`, label);
      find("#mpQuestion").textContent = prompt.q;
      const winner = find("#mpWinner");
      if (tie) winner.textContent = "نفس درجة الندرة. النتيجة ما تغيّرت.";
      else {
        const name = document.createElement("bdi");
        name.textContent = room.players[result.winner].name;
        winner.append(name, final ? " فاز بنتيجة " : " جاب الإجابة الأندر وكسب الجولة.");
        if (final) {
          const score = document.createElement("bdi");
          score.dir = "ltr";
          score.textContent = TARGET + " - " + Math.min(room.scores.p1, room.scores.p2);
          winner.append(score);
        }
      }
      for (const key of PLAYERS) {
        const item = find(`[data-result="${key}"]`);
        const answer = result[key];
        item.querySelector(".mp-text").textContent = answer.text;
        const summary = item.querySelector(".mp-validity");
        const tier = window.KR_TIERS.find(t => t.pts === answer.rarity);
        const points = Number.isInteger(answer.rarity) && answer.rarity >= 0 && answer.rarity <= 100
          ? answer.rarity : 0;
        summary.querySelector("span").textContent = answer.valid ? tier?.name || "صحيحة" : "غير صحيحة";
        summary.querySelector("strong").textContent = points + (points === 10 ? " نقاط" : " نقطة");
        item.style.setProperty("--mp-fill", points + "%");
        summary.classList.toggle("mp-invalid", !answer.valid);
      }
    }
    for (const field of dialog.querySelectorAll("[data-player]")) {
      field.textContent = room.players[field.dataset.player].name;
    }
  }

  function lockInput(message) {
    find("#mpAnswer").disabled = true;
    find("#mpSubmit button").disabled = true;
    find("#mpSent").textContent = message;
  }

  async function send() {
    const room = active;
    const id = room.state.roundId;
    const field = find("#mpAnswer");
    if (field.disabled) return;
    const text = field.value.trim();
    const answer = grade(questionFor(room.state), text);
    if (!answer.valid) {
      field.setAttribute("aria-invalid", "true");
      find("#mpSent").textContent = retryMessages[answer.reason] || retryMessages.unverified;
      field.focus();
      field.select();
      return;
    }
    lockInput("جاري إرسال إجابتك...");
    try {
      await room.submit(text, id);
      if (field.isConnected) lockInput("تم إرسال إجابتك، بانتظار خويك...");
    } catch (error) {
      if (!field.isConnected) return;
      if (room.state.submitted?.[room.seat] === id) return;
      field.disabled = false;
      find("#mpSubmit button").disabled = false;
      find("#mpSent").textContent = describeError(error);
      field.focus();
    }
  }

  async function enter(code) {
    nickname = find("#mpName")?.value.trim() || "";
    const creating = code === undefined;
    if (!creating && !CODE.test(code)) {
      lobby("رمز الغرفة لازم يكون ٤ أحرف إنجليزية أو أرقام.");
      return;
    }
    const attempt = ++generation;
    if (!configured) {
      lobby("اللعب الجماعي يحتاج إعداد Firebase أولًا. تقدر تلعب الغوصة اليومية أو الحرّة الآن.");
      return;
    }
    if (location.protocol === "file:") {
      lobby("افتح اللعبة من رابط الموقع عشان تقدر تشارك الغرفة مع خويك.");
      return;
    }
    page(creating ? "جاري إنشاء الغرفة..." : "جاري دخول الغرفة...", homeButton);
    const fail = error => {
      if (attempt !== generation) return;
      const again = find('[data-action="again"]');
      if (again && active?.closed) {
        again.disabled = true;
        find(".mp-error").textContent = "غادر خويك الغرفة. انتهت المباراة.";
        return;
      }
      lobby(describeError(error));
    };
    connectingTimer = setTimeout(() => {
      fail(new RoomError("تأخّر الاتصال. تأكّد من الإنترنت وجرّب مرّة ثانية."));
    }, 25000);
    try {
      connection ??= connect().catch(error => { connection = null; throw error; });
      const client = await connection;
      if (attempt !== generation) return;
      let room;
      if (creating) {
        for (let i = 0; i < 8 && attempt === generation; i++) {
          const candidate = new Room(client, roomCode(), "p1", nickname);
          try {
            if (await candidate.create()) { room = candidate; break; }
          } catch (error) {
            // إذا كان الرمز محجوزًا لغرفة خاصة نجرّب رمزًا آخر.
            if (!/permission.denied/i.test(error.message)) throw error;
            const status = await client.api.get(client.api.child(candidate.ref, "status"));
            if (!status.exists()) throw error;
          }
        }
        if (!room) throw new RoomError("تعذّر حجز رمز. جرّب إنشاء الغرفة مرة ثانية.");
      } else {
        room = new Room(client, code, "p2", nickname);
        await room.join();
      }
      if (attempt !== generation) { room.close(); return; }
      active = room;
      await room.watch(render, fail);
    } catch (error) {
      fail(error);
    }
  }

  dialog.addEventListener("click", event => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    switch (button.dataset.action) {
      case "home": home(); break;
      case "create": enter(); break;
      case "copy": copyInvite(button); break;
      case "again": {
        const room = active;
        const id = room.state.roundId;
        button.disabled = true;
        room.change(current => rematch(current, id)).catch(error => {
          if (button.isConnected) {
            button.disabled = false;
            find(".mp-error").textContent = describeError(error);
          }
        });
        break;
      }
    }
  });
  dialog.addEventListener("input", event => {
    if (event.target.id !== "mpAnswer" || !event.target.hasAttribute("aria-invalid")) return;
    event.target.removeAttribute("aria-invalid");
    find("#mpSent").textContent = answerHint;
  });
  dialog.addEventListener("submit", event => {
    event.preventDefault();
    if (event.target.id === "mpJoin") enter(find("#mpCode").value.trim().toUpperCase());
    if (event.target.id === "mpSubmit") send();
  });
  dialog.addEventListener("cancel", event => { event.preventDefault(); home(); });
  window.addEventListener("pagehide", () => { if (dialog.open) home(); });
  start.hidden = false;
  start.addEventListener("click", () => lobby());
  const invite = new URLSearchParams(location.search).get("room");
  if (invite !== null) enter(invite.trim().toUpperCase());
}

if (typeof document !== "undefined") initDuel();
