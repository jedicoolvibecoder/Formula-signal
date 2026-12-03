(function (root) {
  "use strict";
  const ES = root.EquationSignal;

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  function cellHTML(ch, color, sel, extra) {
    var cls = "cell" + (color ? " " + color : "") + (sel ? " sel" : "") + (extra ? " " + extra : "");
    return '<div class="' + cls + '">' + escapeHtml(ES.prettyChar(ch) || "") + "</div>";
  }

  function boardHTML(cells, colors, cursor, interactive) {
    var html = '<div class="board" id="board">';
    var i;
    for (i = 0; i < 9; i++) {
      var cls = "cell" + (colors && colors[i] ? " " + colors[i] : "") + (cursor === i ? " sel" : "");
      var inner = escapeHtml(ES.prettyChar(cells && cells[i]) || "");
      if (interactive) {
        html += '<button type="button" class="' + cls + '" data-i="' + i + '">' + inner + "</button>";
      } else {
        html += '<div class="' + cls + '">' + inner + "</div>";
      }
    }
    return html + "</div>";
  }

  function historyBlock(hist, title) {
    if (!hist || !hist.length) return "";
    var html = '<div class="history"><h3>' + escapeHtml(title || "過往猜測") + "</h3>";
    hist.forEach(function (h) {
      html += '<div class="hist-row">';
      if (h.missed) {
        html += '<div class="cell miss" style="width:auto;padding:0 10px;font-size:.8rem">本回合沒有燈號</div>';
      } else {
        for (var i = 0; i < 9; i++) html += cellHTML(h.guess[i], h.colors[i]);
      }
      html += "</div>";
    });
    return html + "</div>";
  }

  function keypadHTML(memory) {
    var KEYS = ["1","2","3","4","5","6","7","8","9","0","＋","－","×","÷","^","＝"];
    var mem = memory || {};
    var html = '<div class="keys" id="keys">';
    KEYS.forEach(function (k) {
      var canon = ES.canonicalChar(k);
      var cls = "key" + (k === "＝" ? " key-eq" : "");
      if (mem[canon]) cls += " k-" + mem[canon];
      html += '<button type="button" class="' + cls + '" data-k="' + escapeHtml(k) + '">' + (k === "^" ? "^" : escapeHtml(k)) + "</button>";
    });
    html += '<button type="button" class="key" data-k="back">←</button>';
    html += '<button type="button" class="key key-wide" data-k="clear">清空</button>';
    return html + "</div>";
  }

  function keyMemory(hist) {
    var mem = {};
    (hist || []).forEach(function (h) {
      if (!h.colors || !h.guess) return;
      for (var i = 0; i < 9; i++) {
        var ch = ES.canonicalChar(h.guess[i]);
        var c = h.colors[i];
        var rank = { red: 1, yellow: 2, green: 3 };
        if (!mem[ch] || rank[c] > rank[mem[ch]]) mem[ch] = c;
      }
    });
    return mem;
  }

  function formatTime(ms) {
    var s = Math.ceil(ms / 1000);
    var m = Math.floor(s / 60);
    s = s % 60;
    return m + ":" + String(s).padStart(2, "0");
  }

  function timerLabel(game, now) {
    if (!game || !game.timed) return "不計時";
    if (!game.deadline) return "不計時";
    var left = Date.parse(game.deadline) - (now || Date.now());
    return formatTime(Math.max(0, left));
  }

  function timerClass(game, now) {
    if (!game || !game.timed || !game.deadline) return "timer";
    var left = Date.parse(game.deadline) - (now || Date.now());
    return "timer" + (left <= 10000 ? " hot" : left <= 30000 ? " warn" : "");
  }

  function rulesHTML() {
    return (
      '<div class="badge-row">' +
        '<span class="badge">中文名・方程式訊號燈</span>' +
        '<span class="badge">韓文名・수식 신호등</span>' +
        '<span class="badge">英文名・Equation Traffic Light</span>' +
      "</div>" +
      "<p>兩人各在自己的裝置出一條秘密的 9 格算式，再用紅綠燈提示，搶先猜中對方的算式。</p>" +
      "<h3>一、設定秘密算式（可選 5 分鐘）</h3>" +
      "<ul>" +
        "<li>剛好 9 格。可用數字 0–9，以及 ＋ － × ÷ ＝ ^（次方）。同一符號可重複。</li>" +
        "<li>必須在數學上成立，且至少有一個等號（可以用兩個或以上的等號，例如把三段寫成相等）。</li>" +
        "<li>符號不可相鄰，也不能放在開頭或結尾。</li>" +
        "<li>多位數不可補前導 0（07 不行；單獨一個 0 可以，例如 9^0）。</li>" +
        "<li>相鄰數字只代表多位數，不能省略乘號（不可把 23 當成 2×3）。</li>" +
        "<li>計算順序：次方優先（連續次方由右至左），然後是 × ÷ 由左至右，最後是 ＋ － 由左至右。不能除以 0；0^0 不成立。</li>" +
      "</ul>" +
      "<h3>二、猜測（每回合可選 5 分鐘）</h3>" +
      "<ul>" +
        "<li>每回合雙方在自己的裝置提交任意 9 格。猜測不必成立，符號也可以相鄰、可以沒有等號。</li>" +
        "<li>雙方都提交（或時間到）後，各自看到自己這一回合的燈號。</li>" +
        "<li><strong>綠</strong>：這個符號在這個位置完全正確。</li>" +
        "<li><strong>黃</strong>：算式裡有這個符號，但位置不對。</li>" +
        "<li><strong>紅</strong>：算式裡沒有這個符號；或這個符號已用完次數，多出來的（由左至右計算）判紅。</li>" +
        "<li>計分會先鎖定所有綠燈，再用剩下的次數由左至右派黃燈。時間內沒提交，本回合沒有燈號。</li>" +
      "</ul>" +
      '<div class="demo">' +
        '<div class="demo-label">計分例子　答案：２＋２＋３９＝４３　猜測：３＋２×２２＝４７</div>' +
        '<div class="hist-row" aria-hidden="true">' +
          cellHTML("３","yellow") + cellHTML("＋","green") + cellHTML("２","green") +
          cellHTML("×","red") + cellHTML("２","yellow") + cellHTML("２","red") +
          cellHTML("＝","green") + cellHTML("４","green") + cellHTML("７","red") +
        "</div>" +
        '<div class="demo-label">答案只有兩個 2，猜測有三個 2：位置對的先算綠，剩下一個黃給最左邊多出來的，最後一個 2 是紅。</div>' +
      "</div>" +
      "<h3>三、勝負</h3>" +
      "<ul>" +
        "<li>率先讓自己的猜測 9 格全綠的人勝出。</li>" +
        "<li>若同一回合雙方同時全綠，則重賽：重新出題，直到只剩一人猜中。</li>" +
        "<li>對局進行期間，你只會看到自己的猜測與燈號；結束後才公開雙方算式。</li>" +
      "</ul>" +
      '<p class="note">這是兩人用不同手機或電腦、靠房號一齊玩的非官方遊戲，並非任何節目或機構的官方產品，也沒有使用任何官方標誌。開房時可以關閉 5 分鐘計時。同一部裝置重整或稍後再開，只要還是同一個瀏覽器，就可以回到原來的房間。</p>'
    );
  }

  function seatName(seats, seat, fallback) {
    var found = (seats || []).find(function (s) { return s.seat === seat; });
    return (found && found.nickname) || fallback || ("玩家" + (seat + 1));
  }

  function youSeat(data) {
    return data && data.you ? data.you.seat : null;
  }

  function oppSeat(data) {
    var s = youSeat(data);
    return s == null ? null : 1 - s;
  }

  function setPhase(phase) {
    var lamps = document.getElementById("lamps");
    if (lamps) lamps.setAttribute("data-phase", phase || "rules");
  }

  function errorBlock(state) {
    if (!state.error) return "";
    return '<div class="error-msg">' + escapeHtml(state.error) + "</div>";
  }

  function noticeBlock(state) {
    if (!state.notice) return "";
    return '<div class="notice">' + escapeHtml(state.notice) + "</div>";
  }

  function renderHome(state) {
    setPhase("rules");
    var nick = escapeHtml(state.nickname || "");
    var code = escapeHtml(state.joinCode || "");
    var timed = state.timedPref !== false;
    return (
      '<section class="panel">' +
        "<h2>怎麼玩</h2>" +
        rulesHTML() +
        '<div class="names">' +
          '<label>你的名稱<input id="name-me" maxlength="16" value="' + nick + '" autocomplete="nickname"></label>' +
        "</div>" +
        '<div class="home-split">' +
          '<div class="subpanel">' +
            "<h3>開新房間</h3>" +
            '<div class="opts">' +
              '<label><input type="checkbox" id="opt-timed"' + (timed ? " checked" : "") + "> 使用 5 分鐘計時</label>" +
            "</div>" +
            '<button type="button" class="btn" id="btn-create">建立房間</button>' +
          "</div>" +
          '<div class="subpanel">' +
            "<h3>加入房間</h3>" +
            '<div class="names" style="margin-top:0">' +
              '<label>房號<input id="join-code" maxlength="8" value="' + code + '" autocapitalize="characters" spellcheck="false" placeholder="例如 A3K7P2"></label>' +
            "</div>" +
            '<button type="button" class="btn" id="btn-join">加入</button>' +
          "</div>" +
        "</div>" +
        errorBlock(state) +
      "</section>"
    );
  }

  function leaveButton() {
    return '<button type="button" class="btn-ghost" id="btn-leave">離開房間</button>';
  }

  function renderAbandoned(state) {
    setPhase("reveal");
    var data = state.game;
    var msg = (data.game && data.game.message) || "對方已離開房間";
    return (
      '<section class="panel">' +
        "<h2>對方已離開房間</h2>" +
        '<p class="status">' + escapeHtml(msg) + "。呢一鋪已取消，唔算對手勝出。</p>" +
        noticeBlock(state) + errorBlock(state) +
        leaveButton() +
        '<button type="button" class="btn-ghost" id="btn-home">返回首頁</button>' +
      "</section>"
    );
  }

  function renderLobby(state) {
    setPhase("privacy");
    var data = state.game;
    var code = data.room && data.room.code;
    var seats = data.seats || [];
    var rows = "";
    var i;
    for (i = 0; i < 2; i++) {
      var s = seats.find(function (x) { return x.seat === i; });
      if (s) {
        rows += '<div class="seat-row"><span class="who">' + escapeHtml(s.nickname) +
          (s.you ? "（你）" : "") + "</span><span class=\"tag ok\">已入座</span></div>";
      } else {
        rows += '<div class="seat-row"><span class="empty">等待玩家 ' + (i + 1) +
          '…</span><span class="tag miss">空位</span></div>';
      }
    }
    return (
      '<section class="panel">' +
        "<h2>房間已建立</h2>" +
        '<p class="room-wait">把房號傳給對方，用另一部手機或電腦加入。</p>' +
        '<div class="room-code" id="room-code">' + escapeHtml(code || "") + "</div>" +
        '<div class="code-actions">' +
          '<button type="button" class="btn-ghost" id="btn-copy" style="margin-top:0">複製房號</button>' +
          '<button type="button" class="btn-ghost" id="btn-share" style="margin-top:0">複製連結</button>' +
        "</div>" +
        '<div class="seat-list">' + rows + "</div>" +
        '<p class="room-wait"><span class="waiting-dot">正在等待對方加入</span></p>' +
        noticeBlock(state) + errorBlock(state) +
        '<button type="button" class="btn-ghost" id="btn-leave">離開房間</button>' +
      "</section>"
    );
  }

  function renderCompose(state) {
    setPhase("compose");
    var data = state.game;
    var me = seatName(data.seats, youSeat(data), "你");
    var opp = seatName(data.seats, oppSeat(data), "對方");
    var waiting = data.you && data.you.ready;
    var draft = state.draft || ["", "", "", "", "", "", "", "", ""];
    var meta = '<div class="meta-row"><div class="who">' + escapeHtml(me) + " 出題</div>" +
      '<div class="' + timerClass(data.game) + '" id="timer">' + timerLabel(data.game) + "</div></div>";
    if (waiting) {
      return (
        '<section class="panel">' +
          meta +
          '<p style="color:var(--muted);font-size:.85rem;margin:0 0 8px">你已提交秘密算式。對方看不到內容，請等待 ' +
            escapeHtml(opp) + " 出題。</p>" +
          boardHTML(data.you.secret, null, null, false) +
          '<p class="room-wait"><span class="waiting-dot">等待對方設定算式</span></p>' +
          noticeBlock(state) + errorBlock(state) +
          leaveButton() +
        "</section>"
      );
    }
    return (
      '<section class="panel">' +
        meta +
        '<p style="color:var(--muted);font-size:.85rem;margin:0 0 8px">排出一條成立的 9 格算式。提交後對手看不到，只能靠燈號來猜。對手是 ' +
          escapeHtml(opp) + "。</p>" +
        boardHTML(draft, null, state.cursor, true) +
        '<div class="status" id="status"></div>' +
        keypadHTML(false) +
        '<p style="color:var(--muted);font-size:.78rem;margin:8px 0 0;text-align:center">^ 代表次方。電腦可用數字與 + - * / = ^ 鍵輸入。</p>' +
        '<button type="button" class="btn" id="btn-submit" style="margin-top:12px">提交秘密算式</button>' +
        '<button type="button" class="btn-ghost" id="btn-rand">隨機產生合法算式</button>' +
        noticeBlock(state) + errorBlock(state) +
        leaveButton() +
      "</section>"
    );
  }

  function renderGuess(state) {
    setPhase("guess");
    var data = state.game;
    var me = seatName(data.seats, youSeat(data), "你");
    var opp = seatName(data.seats, oppSeat(data), "對方");
    var waiting = data.you && data.you.submitted;
    var draft = state.draft || ["", "", "", "", "", "", "", "", ""];
    var hist = (data.you && data.you.history) || [];
    var meta = '<div class="meta-row"><div class="who">' + escapeHtml(me) + " 猜 " + escapeHtml(opp) +
      "　第 " + escapeHtml(String(data.game.round)) + " 回合</div>" +
      '<div class="' + timerClass(data.game) + '" id="timer">' + timerLabel(data.game) + "</div></div>";
    var oppSubmitted = (data.seats || []).some(function (s) { return !s.you && s.submitted; });
    if (waiting) {
      var pending = data.you.pending;
      var shown = pending && pending.guess ? pending.guess : draft;
      return (
        '<section class="panel">' +
          meta +
          '<p class="status">' + (oppSubmitted ? "對方已提交，正在亮燈…" : "已提交本回合，等待 " + escapeHtml(opp) + " 提交。") + "</p>" +
          boardHTML(shown, null, null, false) +
          historyBlock(hist, "過往猜測") +
          noticeBlock(state) + errorBlock(state) +
          leaveButton() +
        "</section>"
      );
    }
    return (
      '<section class="panel">' +
        meta +
        '<p style="color:var(--muted);font-size:.85rem;margin:0 0 8px">提交任意 9 格。雙方都交卷後，只會看到你自己的燈號。' +
          (oppSubmitted ? escapeHtml(opp) + " 已經提交。" : "") + "</p>" +
        boardHTML(draft, null, state.cursor, true) +
        '<div class="status" id="status"></div>' +
        keypadHTML(keyMemory(hist)) +
        '<button type="button" class="btn" id="btn-submit" style="margin-top:12px">提交第 ' +
          escapeHtml(String(data.game.round)) + " 回合</button>" +
        historyBlock(hist, "過往猜測") +
        noticeBlock(state) + errorBlock(state) +
        leaveButton() +
      "</section>"
    );
  }

  function renderDraw(state) {
    setPhase("reveal");
    var data = state.game;
    var hist = (data.you && data.you.history) || [];
    var last = hist[hist.length - 1];
    return (
      '<section class="panel">' +
        "<h2>同時全綠・重賽</h2>" +
        '<p class="status" style="color:var(--gold)">雙方同一回合同時猜中，依規則重賽。請重新出題。上一回合的算式不會公開。</p>' +
        (last && !last.missed
          ? '<div class="history"><h3>你第 ' + escapeHtml(String(data.game.round)) + " 回合的燈號</h3>" +
            '<div class="hist-row">' + last.guess.map(function (c, i) { return cellHTML(c, last.colors[i]); }).join("") + "</div></div>"
          : "") +
        historyBlock(hist.slice(0, -1), "更早的猜測") +
        '<button type="button" class="btn" id="btn-rematch" style="margin-top:16px">重新出題</button>' +
        noticeBlock(state) + errorBlock(state) +
        leaveButton() +
      "</section>"
    );
  }

  function renderResult(state) {
    setPhase("result");
    var data = state.game;
    var seats = data.seats || [];
    var winSeat = data.reveal && data.reveal.winnerSeat;
    var winner = seatName(seats, winSeat, "勝方");
    var secrets = (data.reveal && data.reveal.secrets) || {};
    function eq(seat) {
      var arr = secrets[String(seat)] || secrets[seat] || [];
      return (arr || []).map(function (c) { return ES.prettyChar(c); }).join(" ");
    }
    var hist = (data.you && data.you.history) || [];
    return (
      '<section class="panel">' +
        '<div class="result-hero">' +
          '<div class="kicker">本局結束</div>' +
          "<h2>" + escapeHtml(winner) + " 勝出</h2>" +
          '<p style="color:var(--muted)">於第 ' + escapeHtml(String(data.game.round)) + " 回合猜中對方的算式</p>" +
        "</div>" +
        '<div class="reveal-grid two">' +
          '<div class="player-card"><h3>' + escapeHtml(seatName(seats, 0)) + " 出的算式</h3>" +
            '<div class="eq-reveal">' + escapeHtml(eq(0)) + "</div></div>" +
          '<div class="player-card"><h3>' + escapeHtml(seatName(seats, 1)) + " 出的算式</h3>" +
            '<div class="eq-reveal">' + escapeHtml(eq(1)) + "</div></div>" +
        "</div>" +
        historyBlock(hist, "你的猜測紀錄") +
        (data.game && data.game.opponentLeft
          ? '<p class="status">' + escapeHtml((data.game && data.game.message) || "對方已離開房間") + "。唔可以再用同一個房間開新一鋪。</p>"
          : '<button type="button" class="btn" id="btn-again" style="margin-top:16px">再用同一個房間再來一局</button>') +
        leaveButton() +
        '<button type="button" class="btn-ghost" id="btn-home">返回首頁</button>' +
        noticeBlock(state) + errorBlock(state) +
      "</section>"
    );
  }

  function render(state) {
    var main = document.getElementById("main");
    var help = document.getElementById("btn-help");
    if (help) help.classList.toggle("hidden", false);
    if (state.screen === "home" || !state.game) {
      main.innerHTML = renderHome(state);
      return "home";
    }
    var phase = state.game.game && state.game.game.phase;
    if (phase === "abandoned" || (state.game.game && state.game.game.abandoned)) {
      main.innerHTML = renderAbandoned(state);
      return "abandoned";
    }
    if (phase === "lobby") {
      main.innerHTML = renderLobby(state);
      return "lobby";
    }
    if (phase === "composing") {
      main.innerHTML = renderCompose(state);
      return "compose";
    }
    if (phase === "guessing") {
      main.innerHTML = renderGuess(state);
      return "guess";
    }
    if (phase === "draw") {
      main.innerHTML = renderDraw(state);
      return "draw";
    }
    if (phase === "result") {
      main.innerHTML = renderResult(state);
      return "result";
    }
    main.innerHTML = renderHome(state);
    return "home";
  }

  root.ESLUI = {
    escapeHtml: escapeHtml,
    cellHTML: cellHTML,
    boardHTML: boardHTML,
    historyBlock: historyBlock,
    keypadHTML: keypadHTML,
    keyMemory: keyMemory,
    formatTime: formatTime,
    timerLabel: timerLabel,
    timerClass: timerClass,
    rulesHTML: rulesHTML,
    seatName: seatName,
    youSeat: youSeat,
    oppSeat: oppSeat,
    setPhase: setPhase,
    render: render,
  };
})(typeof self !== "undefined" ? self : this);
