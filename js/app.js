(function (root) {
  "use strict";
  const ES = root.EquationSignal;
  const UI = root.ESLUI;
  const Net = root.ESLNet;
  const POLL_MS = 2000;

  const main = document.getElementById("main");
  const btnMute = document.getElementById("btn-mute");
  const btnHelp = document.getElementById("btn-help");
  const modal = document.getElementById("modal");

  const state = {
    screen: "home",
    game: null,
    nickname: localStorage.getItem(Net.NICK_KEY) || "",
    joinCode: "",
    timedPref: localStorage.getItem(Net.TIMED_KEY) !== "0",
    draft: null,
    cursor: 0,
    error: "",
    notice: "",
    busy: false,
    timedOut: false,
  };

  let audioOn = false;
  let audioCtx = null;
  let pollTimer = null;
  let hbTimer = null;
  let tickTimer = null;
  let loopGameId = null;
  let abortCtl = null;
  let lastPhase = null;
  let lastRound = null;

  function nick() {
    const el = document.getElementById("name-me");
    const v = ((el && el.value) || state.nickname || "").trim() || "玩家";
    state.nickname = v.slice(0, 16);
    try { localStorage.setItem(Net.NICK_KEY, state.nickname); } catch (_) {}
    return state.nickname;
  }

  function rememberTimed() {
    const el = document.getElementById("opt-timed");
    if (el) state.timedPref = !!el.checked;
    try { localStorage.setItem(Net.TIMED_KEY, state.timedPref ? "1" : "0"); } catch (_) {}
    return state.timedPref;
  }

  function setRoomInUrl(code) {
    if (!code || !history.replaceState) return;
    const url = new URL(location.href);
    url.searchParams.set("room", String(code).toUpperCase());
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }

  function clearRoomInUrl() {
    if (!history.replaceState) return;
    const url = new URL(location.href);
    url.searchParams.delete("room");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }

  function roomCodeFromUrl() {
    try {
      return (new URL(location.href).searchParams.get("room") || "").trim().toUpperCase();
    } catch (_) {
      return "";
    }
  }

  function gameId() {
    return state.game && state.game.game && state.game.game.id;
  }

  function phaseOf() {
    return state.game && state.game.game && state.game.game.phase;
  }

  function startLoops(id) {
    stopLoops();
    loopGameId = id;
    hbTimer = setInterval(() => {
      Net.api.heartbeat(id).catch(() => {});
      Net.sendPresence({ type: "presence", at: Date.now() }).catch(() => {});
    }, 15000);
    pollTimer = setInterval(() => {
      refresh(true).catch(() => {});
    }, POLL_MS);
  }

  function ensureLoops(id) {
    if (!id) return;
    if (loopGameId === id && pollTimer) return;
    startLoops(id);
  }

  function stopLoops() {
    if (hbTimer) clearInterval(hbTimer);
    if (pollTimer) clearInterval(pollTimer);
    hbTimer = pollTimer = null;
    loopGameId = null;
  }

  /* Join is fire-and-forget: never await subscribe on the action path (busy flag). */
  function ensureChannel(code) {
    if (!code) return;
    Net.joinChannel(code, onBroadcast).catch(() => {
      state.notice = "即時同步尚未連上，會改用定期更新。";
    });
  }

  function onBroadcast(payload) {
    if (!payload) return;
    if (payload.type === "presence") return;
    const incomingId = payload.gameId;
    const localId = gameId();
    if (incomingId && incomingId !== localId) {
      Net.api.getState(incomingId).then((data) => {
        applyState(data, { silentRender: true, skipChannel: true });
        paint();
      }).catch(() => {
        refresh(true).catch(() => {});
      });
      return;
    }
    refresh(true).catch(() => {});
  }

  function applyState(data, opts) {
    if (!data || !data.game) return;
    const prevPhase = phaseOf();
    const prevRound = state.game && state.game.game && state.game.game.round;
    const prevReady = state.game && state.game.you && state.game.you.ready;
    const prevSubmitted = state.game && state.game.you && state.game.you.submitted;
    state.game = data;
    state.screen = "table";
    state.error = "";
    const code = data.room && data.room.code;
    if (code) setRoomInUrl(code);
    try { if (data.game.id) localStorage.setItem(Net.GAME_KEY, data.game.id); } catch (_) {}
    const phase = data.game.phase;
    if (phase !== prevPhase || (data.game.round !== prevRound)) {
      if (phase === "composing" && !(data.you && data.you.ready)) {
        state.draft = ["", "", "", "", "", "", "", "", ""];
        state.cursor = 0;
        state.timedOut = false;
      }
      if (phase === "guessing" && !(data.you && data.you.submitted)) {
        if (prevPhase !== "guessing" || data.game.round !== prevRound) {
          state.draft = ["", "", "", "", "", "", "", "", ""];
          state.cursor = 0;
          state.timedOut = false;
        }
      }
    }
    if (data.you && data.you.ready && !prevReady) state.draft = null;
    if (data.you && data.you.submitted && !prevSubmitted) state.draft = null;
    if (!opts || !opts.silentRender) paint();
    if (!opts || !opts.skipChannel) ensureChannel(code);
    if (data.game && data.game.id) ensureLoops(data.game.id);
  }

  async function refresh(silent) {
    const id = gameId();
    if (!id) return;
    const data = await Net.api.getState(id);
    applyState(data, { silentRender: !!silent, skipChannel: true });
    if (silent) paint();
  }

  async function afterAction(data) {
    applyState(data);
    Net.sendSync({
      type: "refresh",
      gameId: data.game && data.game.id,
      phase: data.game && data.game.phase,
    }).catch(() => {});
  }

  async function run(fn) {
    if (state.busy) return;
    state.busy = true;
    state.error = "";
    try {
      const data = await fn();
      if (data) await afterAction(data);
    } catch (err) {
      state.error = err.message || String(err);
      paint();
    } finally {
      state.busy = false;
    }
  }

  function beep(kind) {
    if (!audioOn) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.connect(g); g.connect(audioCtx.destination);
      const now = audioCtx.currentTime;
      const freq = kind === "win" ? 660 : kind === "ok" ? 520 : kind === "bad" ? 180 : 320;
      o.frequency.value = freq;
      o.type = kind === "bad" ? "square" : "sine";
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.05, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + (kind === "win" ? 0.4 : 0.08));
      o.start(now); o.stop(now + 0.42);
    } catch (_) {}
  }

  function updateComposeStatus() {
    const st = document.getElementById("status");
    if (!st || !state.draft) return;
    const v = ES.validateSecret(state.draft);
    if (state.draft.every(function (c) { return !c; })) {
      st.className = "status";
      st.textContent = state.timedOut ? "時間到。你仍可提交合法算式，或使用隨機算式。" : "";
      return;
    }
    if (v.ok) {
      st.className = "status ok";
      st.textContent = "算式成立（" + (v.texts || []).join(" ＝ ") + "）。可以提交。";
    } else {
      st.className = "status bad";
      st.textContent = v.error || "算式未成立";
    }
  }

  function refreshBoardSelection() {
    const board = document.getElementById("board");
    if (!board || !state.draft) return;
    const cells = board.querySelectorAll("[data-i]");
    cells.forEach(function (el) {
      const i = Number(el.getAttribute("data-i"));
      el.classList.toggle("sel", state.cursor === i);
      el.textContent = ES.prettyChar(state.draft[i] || "") || "";
    });
    if (phaseOf() === "composing") updateComposeStatus();
  }

  function handleKey(k) {
    if (!state.draft) return;
    if (k === "back") {
      if (state.draft[state.cursor]) state.draft[state.cursor] = "";
      else if (state.cursor > 0) { state.cursor--; state.draft[state.cursor] = ""; }
    } else if (k === "clear") {
      state.draft = ["", "", "", "", "", "", "", "", ""];
      state.cursor = 0;
    } else {
      const ch = ES.canonicalChar(k);
      if (!ch) return;
      state.draft[state.cursor] = ch;
      if (state.cursor < 8) state.cursor++;
    }
    refreshBoardSelection();
  }

  function getAbort() {
    if (abortCtl) abortCtl.abort();
    abortCtl = new AbortController();
    return abortCtl;
  }

  function bindEditor() {
    const board = document.getElementById("board");
    if (!board) return;
    board.querySelectorAll("[data-i]").forEach(function (el) {
      el.onclick = function () {
        state.cursor = Number(el.getAttribute("data-i"));
        refreshBoardSelection();
      };
    });
    const keys = document.getElementById("keys");
    if (keys) {
      keys.querySelectorAll("[data-k]").forEach(function (el) {
        el.onclick = function () { handleKey(el.getAttribute("data-k")); };
      });
    }
    document.addEventListener("keydown", onKey, { signal: getAbort().signal });
  }

  function onKey(e) {
    const phase = phaseOf();
    if (phase !== "composing" && phase !== "guessing") return;
    if (state.game && state.game.you && (state.game.you.ready && phase === "composing")) return;
    if (state.game && state.game.you && (state.game.you.submitted && phase === "guessing")) return;
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    const k = e.key;
    if (k === "Backspace") { e.preventDefault(); handleKey("back"); }
    else if (k === "Enter") {
      e.preventDefault();
      if (phase === "composing") submitSecret();
      else submitGuess(false);
    } else if (k === "ArrowLeft") { e.preventDefault(); state.cursor = Math.max(0, (state.cursor || 0) - 1); refreshBoardSelection(); }
    else if (k === "ArrowRight") { e.preventDefault(); state.cursor = Math.min(8, (state.cursor || 0) + 1); refreshBoardSelection(); }
    else if (k === "Escape") { handleKey("clear"); }
    else if (k === "^") handleKey("^");
    else if (ES.canonicalChar(k)) { e.preventDefault(); handleKey(k); }
  }

  function tickClock() {
    const el = document.getElementById("timer");
    if (!el || !state.game || !state.game.game) return;
    const g = state.game.game;
    el.textContent = UI.timerLabel(g);
    el.className = UI.timerClass(g);
    if (g.timed && g.deadline && Date.parse(g.deadline) <= Date.now()) {
      if (g.phase === "composing" && !(state.game.you && state.game.you.ready)) {
        if (!state.timedOut) {
          state.timedOut = true;
          beep("bad");
          updateComposeStatus();
        }
      } else if (g.phase === "guessing" && !(state.game.you && state.game.you.submitted)) {
        submitGuess(true);
      }
    }
  }

  function startTick() {
    if (tickTimer) return;
    tickTimer = setInterval(tickClock, 200);
  }

  function shareUrl(code) {
    const url = new URL(location.href);
    url.search = "";
    url.hash = "";
    url.searchParams.set("room", String(code).toUpperCase());
    return url.toString();
  }

  async function copyText(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      state.notice = okMsg || "已複製";
      paint();
    } catch (_) {
      state.notice = "無法自動複製，請手動選取房號。";
      paint();
    }
  }

  function submitSecret() {
    if (!state.draft) return;
    const v = ES.validateSecret(state.draft);
    if (!v.ok) {
      const st = document.getElementById("status");
      if (st) { st.className = "status bad"; st.textContent = v.error || "算式未成立"; }
      beep("bad");
      return;
    }
    const id = gameId();
    const cells = state.draft.slice();
    run(() => Net.api.setSecret(id, cells)).then(function () { beep("ok"); });
  }

  function submitGuess(missed) {
    if (state.busy) return;
    if (!missed && (!state.draft || state.draft.some(function (c) { return !c; }))) {
      const st = document.getElementById("status");
      if (st) { st.className = "status bad"; st.textContent = "請填滿 9 格"; }
      return;
    }
    const id = gameId();
    const cells = missed ? null : state.draft.slice();
    run(() => Net.api.submitGuess(id, cells, missed)).then(function () { beep(missed ? "bad" : "ok"); });
  }

  function leaveAndGoHome() {
    const id = gameId();
    run(async function () {
      if (id) {
        await Net.api.leaveRoom(id);
        Net.sendSync({ type: "refresh", gameId: id, left: true }).catch(function () {});
      }
      goHome();
      return null;
    });
  }

  function bindLeave() {
    const leave = document.getElementById("btn-leave");
    if (leave) leave.onclick = leaveAndGoHome;
    const home = document.getElementById("btn-home");
    if (home) home.onclick = leaveAndGoHome;
  }

  function goHome() {
    stopLoops();
    Net.leaveChannel();
    if (abortCtl) abortCtl.abort();
    state.screen = "home";
    state.game = null;
    state.draft = null;
    state.error = "";
    state.notice = "";
    clearRoomInUrl();
    try { localStorage.removeItem(Net.GAME_KEY); } catch (_) {}
    paint();
  }

  function paint() {
    const view = UI.render(state);
    if (view === "home") {
      document.getElementById("btn-create").onclick = function () {
        rememberTimed();
        run(() => Net.api.createRoom(nick(), state.timedPref));
      };
      document.getElementById("btn-join").onclick = function () {
        const code = (document.getElementById("join-code").value || "").trim().toUpperCase();
        run(() => Net.api.joinRoom(code, nick()));
      };
    } else if (view === "lobby") {
      const code = state.game.room && state.game.room.code;
      document.getElementById("btn-copy").onclick = function () { copyText(code, "已複製房號"); };
      document.getElementById("btn-share").onclick = function () { copyText(shareUrl(code), "已複製房間連結"); };
      bindLeave();
    } else if (view === "compose") {
      if (!(state.game.you && state.game.you.ready)) {
        if (!state.draft) state.draft = ["", "", "", "", "", "", "", "", ""];
        bindEditor();
        updateComposeStatus();
        const sub = document.getElementById("btn-submit");
        const rand = document.getElementById("btn-rand");
        if (sub) sub.onclick = submitSecret;
        if (rand) {
          rand.onclick = function () {
            state.draft = ES.generateSecret();
            state.cursor = 8;
            paint();
            beep("ok");
          };
        }
      }
      bindLeave();
      tickClock();
    } else if (view === "guess") {
      if (!(state.game.you && state.game.you.submitted)) {
        if (!state.draft) state.draft = ["", "", "", "", "", "", "", "", ""];
        bindEditor();
        const sub = document.getElementById("btn-submit");
        if (sub) sub.onclick = function () { submitGuess(false); };
      }
      bindLeave();
      tickClock();
    } else if (view === "draw") {
      document.getElementById("btn-rematch").onclick = function () {
        run(() => Net.api.rematch(gameId()));
      };
      bindLeave();
    } else if (view === "abandoned") {
      bindLeave();
    } else if (view === "result") {
      const again = document.getElementById("btn-again");
      if (again) {
        again.onclick = function () {
          run(() => Net.api.nextGame(gameId()));
        };
      }
      bindLeave();
      if (lastPhase !== "result") beep("win");
    }
    lastPhase = phaseOf();
    lastRound = state.game && state.game.game && state.game.game.round;
  }

  btnMute.onclick = function () {
    audioOn = !audioOn;
    btnMute.setAttribute("aria-pressed", audioOn ? "true" : "false");
    btnMute.textContent = audioOn ? "♫" : "♪";
    if (audioOn) beep("ok");
  };
  btnHelp.onclick = function () {
    document.getElementById("modal-rules").innerHTML = UI.rulesHTML();
    modal.classList.remove("hidden");
  };
  document.getElementById("btn-close-modal").onclick = function () { modal.classList.add("hidden"); };
  modal.addEventListener("click", function (e) { if (e.target === modal) modal.classList.add("hidden"); });

  startTick();

  async function boot() {
    const urlCode = roomCodeFromUrl();
    if (urlCode) state.joinCode = urlCode;
    try {
      const data = await Net.api.getState(null);
      if (data && data.ok && data.game) {
        const current = data.room && data.room.code;
        if (urlCode && current && urlCode !== current) {
          state.notice = "連結的房號是 " + urlCode + "。你而家喺 " + current + " 房，若要轉房請先離開。";
        }
        applyState(data);
        return;
      }
    } catch (_) {
      /* no existing game — show home */
    }
    paint();
  }

  boot();
})(typeof self !== "undefined" ? self : this);
