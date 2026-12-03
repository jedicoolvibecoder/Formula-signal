window.EquationSignal = (function () {
  "use strict";

  var OP_SET = { "+": 1, "-": 1, "×": 1, "÷": 1, "=": 1, "^": 1 };
  var CANON = {
    "＋": "+", "+": "+", "－": "-", "-": "-", "−": "-",
    "×": "×", "*": "×", "x": "×", "X": "×", "⋅": "×",
    "÷": "÷", "/": "÷", "／": "÷",
    "＝": "=", "=": "=",
    "^": "^", "＾": "^"
  };
  var PRETTY = { "+": "＋", "-": "－", "×": "×", "÷": "÷", "=": "＝", "^": "^" };

  function canonicalChar(ch) {
    if (ch == null || ch === "") return "";
    if (CANON[ch] != null) return CANON[ch];
    if (ch >= "0" && ch <= "9") return ch;
    return null;
  }
  function prettyChar(ch) {
    var c = canonicalChar(ch);
    if (c == null || c === "") return "";
    return PRETTY[c] || c;
  }
  function isDigit(ch) { return ch >= "0" && ch <= "9"; }
  function isOp(ch) { return !!OP_SET[ch]; }

  function gcd(a, b) {
    a = a < 0n ? -a : a;
    b = b < 0n ? -b : b;
    while (b) { var t = a % b; a = b; b = t; }
    return a;
  }
  function rat(n, d) {
    n = BigInt(n); d = BigInt(d);
    if (d === 0n) throw new Error("div0");
    if (d < 0n) { n = -n; d = -d; }
    var g = gcd(n, d);
    return { n: n / g, d: d / g };
  }
  function radd(a, b) { return rat(a.n * b.d + b.n * a.d, a.d * b.d); }
  function rsub(a, b) { return rat(a.n * b.d - b.n * a.d, a.d * b.d); }
  function rmul(a, b) { return rat(a.n * b.n, a.d * b.d); }
  function rdiv(a, b) {
    if (b.n === 0n) throw new Error("div0");
    return rat(a.n * b.d, a.d * b.n);
  }
  function rpow(base, exp) {
    if (exp.d !== 1n) throw new Error("frac-exp");
    var e = exp.n;
    if (e === 0n) {
      if (base.n === 0n) throw new Error("0^0");
      return rat(1, 1);
    }
    if (e < 0n) {
      if (base.n === 0n) throw new Error("div0");
      return rpow(rat(base.d, base.n), rat(-e, 1));
    }
    if (e > 64n) throw new Error("overflow");
    var n = 1n, d = 1n, bn = base.n, bd = base.d, k = e;
    while (k > 0n) {
      if (k & 1n) {
        n *= bn; d *= bd;
        if (bitlen(n) > 80 || bitlen(d) > 80) throw new Error("overflow");
      }
      k >>= 1n;
      if (k > 0n) {
        bn *= bn; bd *= bd;
        if (bitlen(bn) > 80 || bitlen(bd) > 80) throw new Error("overflow");
      }
    }
    return rat(n, d);
  }
  function bitlen(x) {
    if (x < 0n) x = -x;
    var n = 0;
    while (x) { x >>= 1n; n++; }
    return n;
  }
  function req(a, b) { return a.n === b.n && a.d === b.d; }
  function rstr(a) {
    if (a.d === 1n) return a.n.toString();
    return a.n.toString() + "/" + a.d.toString();
  }

  function tokenize(cells) {
    var out = [];
    var i = 0;
    while (i < cells.length) {
      var ch = cells[i];
      if (isDigit(ch)) {
        var s = ch, start = i;
        i++;
        while (i < cells.length && isDigit(cells[i])) { s += cells[i]; i++; }
        if (s.length > 1 && s[0] === "0") {
          return { error: "數字不可補前導 0（單個 0 可以）", tokens: null };
        }
        out.push({ type: "num", value: rat(BigInt(s), 1n), raw: s, start: start, len: s.length });
      } else if (isOp(ch)) {
        out.push({ type: "op", value: ch, raw: ch, start: i, len: 1 });
        i++;
      } else {
        return { error: "含有無效符號", tokens: null };
      }
    }
    return { error: null, tokens: out };
  }

  function grammarError(cells) {
    if (!cells || cells.length !== 9) return "必須剛好 9 格";
    for (var i = 0; i < 9; i++) {
      if (cells[i] == null || cells[i] === "") return "請填滿 9 格";
      if (canonicalChar(cells[i]) == null) return "含有無效符號";
    }
    var c = cells.map(function (x) { return canonicalChar(x); });
    var hasEq = c.some(function (x) { return x === "="; });
    if (!hasEq) return "至少要有一個等號";
    if (isOp(c[0]) || isOp(c[8])) return "算式不能以符號開頭或結尾";
    for (var j = 0; j < 8; j++) {
      if (isOp(c[j]) && isOp(c[j + 1])) return "符號不可相鄰";
    }
    var tok = tokenize(c);
    if (tok.error) return tok.error;
    return null;
  }

  function evalTokens(tokens) {
    var i = 0;
    function peek() { return tokens[i] || null; }
    function eat() { return tokens[i++]; }
    function parseAdd() {
      var left = parseMul();
      while (peek() && peek().type === "op" && (peek().value === "+" || peek().value === "-")) {
        var op = eat().value;
        var right = parseMul();
        left = op === "+" ? radd(left, right) : rsub(left, right);
      }
      return left;
    }
    function parseMul() {
      var left = parsePow();
      while (peek() && peek().type === "op" && (peek().value === "×" || peek().value === "÷")) {
        var op = eat().value;
        var right = parsePow();
        left = op === "×" ? rmul(left, right) : rdiv(left, right);
      }
      return left;
    }
    function parsePow() {
      var left = parseAtom();
      if (peek() && peek().type === "op" && peek().value === "^") {
        eat();
        var right = parsePow();
        return rpow(left, right);
      }
      return left;
    }
    function parseAtom() {
      var t = peek();
      if (!t || t.type !== "num") throw new Error("syntax");
      eat();
      return t.value;
    }
    var v = parseAdd();
    if (i !== tokens.length) throw new Error("syntax");
    return v;
  }

  function evaluateSides(cells) {
    var c = cells.map(function (x) { return canonicalChar(x); });
    var g = grammarError(c);
    if (g) return { ok: false, error: g };
    var tok = tokenize(c);
    if (tok.error) return { ok: false, error: tok.error };
    var parts = [[]];
    tok.tokens.forEach(function (t) {
      if (t.type === "op" && t.value === "=") parts.push([]);
      else parts[parts.length - 1].push(t);
    });
    if (parts.some(function (p) { return p.length === 0; })) {
      return { ok: false, error: "等號兩側都必須有算式" };
    }
    var vals = [];
    try {
      for (var i = 0; i < parts.length; i++) vals.push(evalTokens(parts[i]));
    } catch (e) {
      if (e.message === "div0") return { ok: false, error: "不能除以 0" };
      if (e.message === "0^0") return { ok: false, error: "0 的 0 次方沒有定義" };
      if (e.message === "overflow") return { ok: false, error: "次方或中間結果過大，請換一個算式" };
      if (e.message === "frac-exp") return { ok: false, error: "次方的指數必須是整數" };
      return { ok: false, error: "算式無法計算" };
    }
    return { ok: true, values: vals, texts: vals.map(rstr) };
  }

  function validateSecret(cells) {
    var ev = evaluateSides(cells);
    if (!ev.ok) return ev;
    for (var i = 1; i < ev.values.length; i++) {
      if (!req(ev.values[0], ev.values[i])) {
        return {
          ok: false,
          error: "等號兩邊的值不相等（" + ev.texts.join(" ≠ ") + "）",
          values: ev.values,
          texts: ev.texts
        };
      }
    }
    return { ok: true, error: null, values: ev.values, texts: ev.texts };
  }

  function scoreGuess(guess, answer) {
    var g = guess.map(function (x) { return canonicalChar(x); });
    var a = answer.map(function (x) { return canonicalChar(x); });
    var colors = new Array(9);
    var remain = {};
    var i;
    for (i = 0; i < 9; i++) remain[a[i]] = (remain[a[i]] || 0) + 1;
    for (i = 0; i < 9; i++) {
      if (g[i] === a[i]) {
        colors[i] = "green";
        remain[g[i]]--;
      }
    }
    for (i = 0; i < 9; i++) {
      if (colors[i]) continue;
      if (remain[g[i]] > 0) {
        colors[i] = "yellow";
        remain[g[i]]--;
      } else {
        colors[i] = "red";
      }
    }
    return colors;
  }

  function allGreen(colors) {
    return colors && colors.length === 9 && colors.every(function (c) { return c === "green"; });
  }

  function randInt(rng, a, b) { return a + Math.floor(rng() * (b - a + 1)); }
  function pick(rng, arr) { return arr[randInt(rng, 0, arr.length - 1)]; }

  function digitsOf(n) {
    if (n < 0 || !Number.isInteger(n)) return null;
    return String(n).split("");
  }
  function numCells(rng, minD, maxD) {
    var d = randInt(rng, minD, maxD);
    if (d === 1) return [String(randInt(rng, 0, 9))];
    var lo = Math.pow(10, d - 1);
    var hi = Math.pow(10, d) - 1;
    return String(randInt(rng, lo, hi)).split("");
  }
  function joinParts(parts) {
    var out = [];
    parts.forEach(function (p) {
      if (typeof p === "string") out.push(p);
      else out.push.apply(out, p);
    });
    return out;
  }

  function generateSecret(rng) {
    rng = rng || Math.random;
    var fallback = ["1", "0", "0", "-", "2", "3", "=", "7", "7"];
    for (var n = 0; n < 8000; n++) {
      var kind = pick(rng, ["val", "val", "val", "val", "both", "chain"]);
      var cells = null;
      try {
        if (kind === "val") cells = genValueForm(rng);
        else if (kind === "both") cells = genBothSides(rng);
        else cells = genChain(rng);
      } catch (e) { cells = null; }
      if (cells && cells.length === 9 && validateSecret(cells).ok) return cells;
    }
    return fallback;
  }

  function genValueForm(rng) {
    var pat = pick(rng, [
      "a+b", "a-b", "a×b", "a÷b", "a^b",
      "a+b+c", "a+b-c", "a-b-c", "a×b+c", "a×b-c", "a+b×c", "a-b×c",
      "a^b+c", "a^b-c", "a×b^c", "a+b^c", "a÷b+c", "a÷b-c"
    ]);
    var a, b, c, left;
    function A(minD, maxD) { a = numCells(rng, minD, maxD); }
    function B(minD, maxD) { b = numCells(rng, minD, maxD); }
    function C(minD, maxD) { c = numCells(rng, minD, maxD); }
    function smallBase() { a = [String(randInt(rng, 0, 9))]; }
    function smallExp() { b = [String(randInt(rng, 0, 4))]; }
    if (pat === "a+b") { A(1, 2); B(1, 2); left = joinParts([a, "+", b]); }
    else if (pat === "a-b") { A(1, 3); B(1, 2); left = joinParts([a, "-", b]); }
    else if (pat === "a×b") { A(1, 2); B(1, 2); left = joinParts([a, "×", b]); }
    else if (pat === "a÷b") { B(1, 1); if (b[0] === "0") b = ["2"]; A(1, 2); left = joinParts([a, "÷", b]); }
    else if (pat === "a^b") { smallBase(); smallExp(); left = joinParts([a, "^", b]); }
    else if (pat === "a+b+c") { A(1, 2); B(1, 1); C(1, 1); left = joinParts([a, "+", b, "+", c]); }
    else if (pat === "a+b-c") { A(1, 2); B(1, 1); C(1, 1); left = joinParts([a, "+", b, "-", c]); }
    else if (pat === "a-b-c") { A(1, 2); B(1, 1); C(1, 1); left = joinParts([a, "-", b, "-", c]); }
    else if (pat === "a×b+c") { A(1, 2); B(1, 1); C(1, 1); left = joinParts([a, "×", b, "+", c]); }
    else if (pat === "a×b-c") { A(1, 2); B(1, 1); C(1, 1); left = joinParts([a, "×", b, "-", c]); }
    else if (pat === "a+b×c") { A(1, 2); B(1, 1); C(1, 1); left = joinParts([a, "+", b, "×", c]); }
    else if (pat === "a-b×c") { A(2, 2); B(1, 1); C(1, 1); left = joinParts([a, "-", b, "×", c]); }
    else if (pat === "a^b+c") { smallBase(); smallExp(); C(1, 2); left = joinParts([a, "^", b, "+", c]); }
    else if (pat === "a^b-c") { a = [String(randInt(rng, 2, 9))]; b = [String(randInt(rng, 2, 3))]; C(1, 2); left = joinParts([a, "^", b, "-", c]); }
    else if (pat === "a×b^c") { A(1, 2); b = [String(randInt(rng, 0, 9))]; c = [String(randInt(rng, 0, 3))]; left = joinParts([a, "×", b, "^", c]); }
    else if (pat === "a+b^c") { A(1, 2); b = [String(randInt(rng, 0, 9))]; c = [String(randInt(rng, 0, 3))]; left = joinParts([a, "+", b, "^", c]); }
    else if (pat === "a÷b+c") { b = [String(randInt(rng, 2, 9))]; A(1, 2); C(1, 1); left = joinParts([a, "÷", b, "+", c]); }
    else { b = [String(randInt(rng, 2, 9))]; A(1, 2); C(1, 1); left = joinParts([a, "÷", b, "-", c]); }

    var ev = evaluateSides(left.concat(["=", "1"]));
    var val;
    try { val = evalTokens(tokenize(left).tokens); } catch (e) { return null; }
    if (val.n < 0n || val.d !== 1n) return null;
    var right = digitsOf(Number(val.n));
    if (!right) return null;
    var flip = rng() < 0.25 && right.length <= 4;
    var cells = flip ? joinParts([right, "=", left]) : joinParts([left, "=", right]);
    return cells.length === 9 ? cells : null;
  }

  function genBothSides(rng) {
    var pats = [
      function () {
        var a = numCells(rng, 1, 2), b = numCells(rng, 1, 1), c = numCells(rng, 1, 2), d = numCells(rng, 1, 1);
        return joinParts([a, "×", b, "=", c, "×", d]);
      },
      function () {
        var a = numCells(rng, 1, 2), b = numCells(rng, 1, 1), c = numCells(rng, 1, 2), d = numCells(rng, 1, 1);
        return joinParts([a, "+", b, "=", c, "+", d]);
      },
      function () {
        var a = numCells(rng, 1, 2), b = [String(randInt(rng, 2, 9))], c = numCells(rng, 1, 2), d = [String(randInt(rng, 2, 9))];
        return joinParts([a, "÷", b, "=", c, "÷", d]);
      },
      function () {
        var a = [String(randInt(rng, 2, 9))], b = [String(randInt(rng, 0, 3))];
        var left = joinParts([a, "^", b]);
        var val = evalTokens(tokenize(left).tokens);
        if (val.d !== 1n || val.n < 0n) return null;
        var right = digitsOf(Number(val.n));
        var filler = numCells(rng, 1, 2);
        return joinParts([left, "×", "1", "=", right.concat(filler.length ? [] : []), "…"]);
      }
    ];
    return pick(rng, pats)();
  }

  function genChain(rng) {
    var a = [String(randInt(rng, 1, 9))];
    var e = [String(randInt(rng, 0, 3))];
    var left = joinParts([a, "^", e]);
    var v = evalTokens(tokenize(left).tokens);
    if (v.d !== 1n || v.n < 0n || v.n > 99n) return null;
    var midN = Number(v.n) + randInt(rng, 1, 9);
    var mid = digitsOf(midN);
    var tailN = midN - Number(v.n);
    var tail = digitsOf(tailN);
    if (!mid || !tail) return null;
    var cells = joinParts([left, "=", mid, "-", tail]);
    if (cells.length === 9) return cells;
    cells = joinParts([mid, "-", tail, "=", left]);
    return cells.length === 9 ? cells : null;
  }

  return {
    canonicalChar: canonicalChar,
    prettyChar: prettyChar,
    grammarError: grammarError,
    evaluateSides: evaluateSides,
    validateSecret: validateSecret,
    scoreGuess: scoreGuess,
    allGreen: allGreen,
    generateSecret: generateSecret,
    OP_SET: OP_SET
  };
})();
