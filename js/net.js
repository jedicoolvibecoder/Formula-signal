(function (root) {
  "use strict";
  const CFG = root.ESL_CONFIG;
  const TOKEN_KEY = "esl.playerToken";
  const NICK_KEY = "esl.nickname";
  const TIMED_KEY = "esl.timedPref";
  const GAME_KEY = "esl.gameId";
  const SUBSCRIBE_TIMEOUT_MS = 2500;

  function randomToken() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function getToken() {
    let t = localStorage.getItem(TOKEN_KEY);
    if (!t || t.length < 32) {
      t = randomToken();
      localStorage.setItem(TOKEN_KEY, t);
    }
    return t;
  }

  const client = root.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  async function rpc(name, args) {
    const payload = Object.assign({ p_token: getToken() }, args || {});
    const { data, error } = await client.rpc(name, payload);
    if (error) {
      const err = new Error(error.message || "伺服器錯誤");
      err.code = error.code;
      err.details = error.details;
      throw err;
    }
    if (data && data.ok === false) {
      const err = new Error(data.error || "操作失敗");
      err.payload = data;
      throw err;
    }
    return data;
  }

  const api = {
    createRoom: (nickname, timed) =>
      rpc("esl_create_room", { p_nickname: nickname, p_timed: !!timed }),
    joinRoom: (code, nickname) =>
      rpc("esl_join_room", {
        p_code: String(code || "").trim().toUpperCase(),
        p_nickname: nickname,
      }),
    leaveLobby: (gameId) => rpc("esl_leave_room", { p_game_id: gameId }),
    leaveRoom: (gameId) => rpc("esl_leave_room", { p_game_id: gameId }),
    setSecret: (gameId, cells) =>
      rpc("esl_set_secret", { p_game_id: gameId, p_cells: cells }),
    submitGuess: (gameId, cells, missed) =>
      rpc("esl_submit_guess", {
        p_game_id: gameId,
        p_cells: cells || null,
        p_missed: !!missed,
      }),
    getState: (gameId) =>
      rpc("esl_get_state", { p_game_id: gameId || null }),
    heartbeat: (gameId) => rpc("esl_heartbeat", { p_game_id: gameId }),
    rematch: (gameId) => rpc("esl_rematch", { p_game_id: gameId }),
    nextGame: (gameId) => rpc("esl_next_game", { p_game_id: gameId }),
  };

  let channel = null;
  let currentTopic = null;
  let currentHandler = null;
  let joinInFlight = null;

  function topicFor(code) {
    return "esl-room-" + String(code).toUpperCase();
  }

  function attachHandlers(ch) {
    ch.on("broadcast", { event: "sync" }, (payload) => {
      if (typeof currentHandler === "function") currentHandler(payload.payload || payload);
    });
    ch.on("broadcast", { event: "presence" }, (payload) => {
      if (typeof currentHandler === "function") {
        currentHandler({ type: "presence", ...(payload.payload || {}) });
      }
    });
  }

  /**
   * Join a room Broadcast channel once. Reuses the existing subscription when
   * the room code is unchanged. Never leaves+resubscribes on poll or applyState.
   * Subscribe is time-capped so callers must not hold a UI busy flag across it.
   */
  async function joinChannel(code, onEvent) {
    if (!code) return null;
    const topic = topicFor(code);
    if (typeof onEvent === "function") currentHandler = onEvent;
    if (channel && currentTopic === topic) {
      const st = channel.state;
      if (st !== "errored" && st !== "closed") {
        return topic;
      }
    }
    if (joinInFlight && currentTopic === topic) {
      return joinInFlight;
    }
    const work = (async () => {
      if (channel) {
        await leaveChannel();
      }
      currentTopic = topic;
      channel = client.channel(topic, {
        config: { broadcast: { self: false } },
      });
      attachHandlers(channel);
      await new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          resolve("TIMEOUT");
        }, SUBSCRIBE_TIMEOUT_MS);
        channel.subscribe((status) => {
          if (settled) return;
          if (
            status === "SUBSCRIBED" ||
            status === "CHANNEL_ERROR" ||
            status === "TIMED_OUT" ||
            status === "CLOSED"
          ) {
            settled = true;
            clearTimeout(timer);
            resolve(status);
          }
        });
      });
      return topic;
    })();
    joinInFlight = work;
    try {
      return await work;
    } finally {
      if (joinInFlight === work) joinInFlight = null;
    }
  }

  async function sendSync(info) {
    if (!channel) return;
    const body = Object.assign({ type: "refresh" }, info || {});
    await channel.send({ type: "broadcast", event: "sync", payload: body });
  }

  async function sendPresence(info) {
    if (!channel) return;
    await channel.send({ type: "broadcast", event: "presence", payload: info || {} });
  }

  async function leaveChannel() {
    const ch = channel;
    channel = null;
    currentTopic = null;
    if (ch) {
      try {
        await client.removeChannel(ch);
      } catch (_) {}
    }
  }

  function joinedTopic() {
    return currentTopic;
  }

  root.ESLNet = {
    client,
    getToken,
    rpc,
    api,
    joinChannel,
    sendSync,
    sendPresence,
    leaveChannel,
    joinedTopic,
    SUBSCRIBE_TIMEOUT_MS,
    TOKEN_KEY,
    NICK_KEY,
    TIMED_KEY,
    GAME_KEY,
  };
})(typeof self !== "undefined" ? self : this);
