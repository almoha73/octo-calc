/**
 * Portage fidèle de CalcEngine.java (recursive descent parser).
 * Gère : + - × ÷, parenthèses, pourcentages relatifs, puissances, factorielles,
 * racines, log/ln et trigonométrie (degrés ou radians).
 */
(function (global) {
  'use strict';

  class CalcError extends Error {
    constructor(kind, message) {
      super(message);
      this.kind = kind;
    }
  }

  const FUNC_NAMES = [
    'sin⁻¹(', 'cos⁻¹(', 'tan⁻¹(',
    'asin(', 'acos(', 'atan(',
    'sin(', 'cos(', 'tan(', 'ln(', 'log('
  ];

  function isSpace(c) {
    return c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\u00a0';
  }

  function isDigit(c) {
    return c >= '0' && c <= '9';
  }

  function trimTrailingOperators(expression) {
    if (!expression) return '';
    let end = expression.length;
    while (end > 0) {
      const c = expression[end - 1];
      if (isSpace(c) || c === '+' || c === '-' || c === '−' || c === '×' || c === '*' || c === '÷' || c === '/' || c === '^') {
        end--;
      } else {
        break;
      }
    }
    return expression.slice(0, end).trim();
  }

  function degreeMod180(arg) {
    return ((arg % 180) + 180) % 180;
  }

  function isDegreePiMultiple(arg, mod) {
    return Math.abs(arg) >= 1 && (mod < 1e-12 || Math.abs(mod - 180) < 1e-12);
  }

  function nearHalfPiMultiple(arg) {
    const halfPi = Math.PI / 2;
    const k = Math.round(arg / halfPi);
    if (k !== 0 && Math.abs(k) < 1e15 && Math.abs(arg - k * halfPi) <= Math.max(1e-14, Math.abs(arg) * 1e-14)) {
      return k;
    }
    return null;
  }

  class Parser {
    constructor(src, degrees) {
      this.src = src;
      this.degrees = degrees;
      this.pos = 0;
    }

    peek() {
      return this.pos < this.src.length ? this.src[this.pos] : '\0';
    }

    skipSpaces() {
      while (this.pos < this.src.length && isSpace(this.src[this.pos])) {
        this.pos++;
      }
    }

    startsFunction() {
      for (const name of FUNC_NAMES) {
        if (this.src.startsWith(name, this.pos)) return true;
      }
      return false;
    }

    match(token) {
      if (this.src.startsWith(token, this.pos)) {
        this.pos += token.length;
        return true;
      }
      return false;
    }

    startsPrimary() {
      if (this.pos >= this.src.length) return false;
      const c = this.src[this.pos];
      return isDigit(c) || c === ',' || c === '.' || c === '(' || c === 'π' || c === '√' || c === 'e' || c === 'E' || this.startsFunction();
    }

    parseExpr() {
      let left = this.parseTerm();
      while (true) {
        this.skipSpaces();
        const c = this.peek();
        if (c !== '+' && c !== '-' && c !== '−') break;
        this.pos++;
        const right = this.parseTerm();
        const minus = (c === '-' || c === '−');
        const delta = right.hasPercent ? (left.value * right.percentRaw / 100) : right.value;
        let res = minus ? left.value - delta : left.value + delta;
        const scale = Math.max(Math.abs(left.value), Math.abs(delta));
        if (Number.isFinite(scale) && scale > 0 && Math.abs(res) < 1e-12 * scale) {
          res = 0;
        }
        left = { value: res, hasPercent: false, percentRaw: 0 };
      }
      return left;
    }

    parseTerm() {
      let left = this.parseUnary();
      let combined = false;
      while (true) {
        this.skipSpaces();
        const c = this.peek();
        if (c === '×' || c === '*' || c === '÷' || c === '/') {
          this.pos++;
          const right = this.parseUnary();
          if (c === '÷' || c === '/') {
            if (right.value === 0) {
              throw new CalcError('DIV_ZERO', 'Div par 0 impossible');
            }
            left = { value: left.value / right.value, hasPercent: false, percentRaw: 0 };
          } else {
            left = { value: left.value * right.value, hasPercent: false, percentRaw: 0 };
          }
          combined = true;
        } else if (this.startsPrimary()) {
          const right = this.parseUnary();
          left = { value: left.value * right.value, hasPercent: false, percentRaw: 0 };
          combined = true;
        } else {
          break;
        }
      }
      if (!combined) return left;
      return { value: left.value, hasPercent: false, percentRaw: 0 };
    }

    parseUnary() {
      this.skipSpaces();
      const c = this.peek();
      if (c === '+' || c === '-' || c === '−') {
        this.pos++;
        const inner = this.parseUnary();
        if (c === '+') return inner;
        if (inner.hasPercent) {
          return { value: -inner.percentRaw / 100, hasPercent: true, percentRaw: -inner.percentRaw };
        }
        return { value: -inner.value, hasPercent: false, percentRaw: 0 };
      }
      return this.parsePower();
    }

    parsePower() {
      const base = this.parsePostfix();
      this.skipSpaces();
      if (this.peek() === '^') {
        this.pos++;
        const exp = this.parseUnary();
        if (base.value < 0 && exp.value !== Math.round(exp.value)) {
          throw new CalcError('DOMAIN', 'Erreur de domaine');
        }
        if (base.value === 0 && exp.value < 0) {
          throw new CalcError('DIV_ZERO', 'Div par 0 impossible');
        }
        return { value: Math.pow(base.value, exp.value), hasPercent: false, percentRaw: 0 };
      }
      return base;
    }

    parsePostfix() {
      let val = this.parsePrimary();
      while (true) {
        this.skipSpaces();
        const c = this.peek();
        if (c === '²') {
          this.pos++;
          val = { value: val.value * val.value, hasPercent: false, percentRaw: 0 };
        } else if (c === '!') {
          this.pos++;
          val = { value: this.factorial(val.value), hasPercent: false, percentRaw: 0 };
        } else if (c === '%') {
          this.pos++;
          const raw = val.hasPercent ? val.percentRaw / 100 : val.value;
          val = { value: raw / 100, hasPercent: true, percentRaw: raw };
        } else {
          break;
        }
      }
      return val;
    }

    parsePrimary() {
      this.skipSpaces();
      if (this.pos >= this.src.length) {
        throw new CalcError('FORMAT', 'Erreur de format');
      }
      const c = this.src[this.pos];
      if (isDigit(c) || c === ',' || c === '.') {
        return { value: this.parseNumber(), hasPercent: false, percentRaw: 0 };
      }
      if (c === '(') {
        this.pos++;
        const inner = this.parseExpr().value;
        this.consumeClose();
        return { value: inner, hasPercent: false, percentRaw: 0 };
      }
      if (c === 'π') {
        this.pos++;
        return { value: Math.PI, hasPercent: false, percentRaw: 0 };
      }
      if (c === '√') {
        this.pos++;
        const inner = this.parsePrimary().value;
        if (inner < 0) {
          throw new CalcError('DOMAIN', 'Erreur de domaine');
        }
        return { value: Math.sqrt(inner), hasPercent: false, percentRaw: 0 };
      }
      if (c === 'e' || c === 'E') {
        if (this.pos + 1 < this.src.length && this.src[this.pos + 1] === '^') {
          this.pos++;
          return { value: Math.E, hasPercent: false, percentRaw: 0 };
        }
        if (!this.startsFunction()) {
          this.pos++;
          return { value: Math.E, hasPercent: false, percentRaw: 0 };
        }
      }
      if (this.startsFunction()) {
        return this.parseFunction();
      }
      throw new CalcError('FORMAT', 'Erreur de format');
    }

    parseFunction() {
      if (this.match('sin⁻¹(') || this.match('asin(')) {
        return { value: this.toAngle(Math.asin(this.readArgument(true))), hasPercent: false, percentRaw: 0 };
      }
      if (this.match('cos⁻¹(') || this.match('acos(')) {
        return { value: this.toAngle(Math.acos(this.readArgument(true))), hasPercent: false, percentRaw: 0 };
      }
      if (this.match('tan⁻¹(') || this.match('atan(')) {
        return { value: this.toAngle(Math.atan(this.readArgument(false))), hasPercent: false, percentRaw: 0 };
      }
      if (this.match('sin(')) {
        return { value: this.evalSin(this.readArgument(false)), hasPercent: false, percentRaw: 0 };
      }
      if (this.match('cos(')) {
        return { value: this.evalCos(this.readArgument(false)), hasPercent: false, percentRaw: 0 };
      }
      if (this.match('tan(')) {
        return { value: this.evalTan(this.readArgument(false)), hasPercent: false, percentRaw: 0 };
      }
      if (this.match('ln(')) {
        const x = this.readArgument(false);
        if (x <= 0) throw new CalcError('DOMAIN', 'Erreur de domaine');
        return { value: Math.log(x), hasPercent: false, percentRaw: 0 };
      }
      if (this.match('log(')) {
        const x = this.readArgument(false);
        if (x <= 0) throw new CalcError('DOMAIN', 'Erreur de domaine');
        return { value: Math.log10(x), hasPercent: false, percentRaw: 0 };
      }
      throw new CalcError('FORMAT', 'Erreur de format');
    }

    readArgument(inverseTrig) {
      const value = this.parseExpr().value;
      if (inverseTrig && (value < -1 || value > 1)) {
        throw new CalcError('DOMAIN', 'Erreur de domaine');
      }
      this.consumeClose();
      return value;
    }

    consumeClose() {
      this.skipSpaces();
      if (this.pos < this.src.length && this.src[this.pos] === ')') {
        this.pos++;
        return;
      }
      if (this.pos >= this.src.length) return;
      throw new CalcError('FORMAT', 'Erreur de format');
    }

    parseNumber() {
      const start = this.pos;
      let dot = false;
      while (this.pos < this.src.length) {
        const c = this.src[this.pos];
        if (isDigit(c)) {
          this.pos++;
        } else if ((c === ',' || c === '.') && !dot) {
          dot = true;
          this.pos++;
        } else {
          break;
        }
      }
      if (this.pos === start) {
        throw new CalcError('FORMAT', 'Erreur de format');
      }
      if (this.pos < this.src.length && (this.src[this.pos] === 'E' || this.src[this.pos] === 'e')) {
        const save = this.pos;
        this.pos++;
        if (this.pos < this.src.length && (this.src[this.pos] === '+' || this.src[this.pos] === '-' || this.src[this.pos] === '−')) {
          this.pos++;
        }
        const digits = this.pos;
        while (this.pos < this.src.length && isDigit(this.src[this.pos])) {
          this.pos++;
        }
        if (digits === this.pos) {
          this.pos = save;
        }
      }
      const raw = this.src.slice(start, this.pos).replace(',', '.').replace('−', '-');
      const num = Number(raw);
      if (Number.isNaN(num)) {
        throw new CalcError('FORMAT', 'Erreur de format');
      }
      return num;
    }

    evalSin(arg) {
      if (this.degrees) {
        const mod = degreeMod180(arg);
        if (isDegreePiMultiple(arg, mod)) return 0;
        return Math.sin(arg * Math.PI / 180);
      }
      const k = nearHalfPiMultiple(arg);
      if (k !== null && k % 2 === 0) return 0;
      return Math.sin(arg);
    }

    evalCos(arg) {
      if (this.degrees) {
        if (Math.abs(degreeMod180(arg) - 90) < 1e-12) return 0;
        return Math.cos(arg * Math.PI / 180);
      }
      const k = nearHalfPiMultiple(arg);
      if (k !== null && k % 2 !== 0) return 0;
      return Math.cos(arg);
    }

    evalTan(arg) {
      if (this.degrees) {
        const mod = degreeMod180(arg);
        if (Math.abs(mod - 90) < 1e-12) throw new CalcError('UNDEFINED', 'Non défini');
        if (isDegreePiMultiple(arg, mod)) return 0;
        return Math.tan(arg * Math.PI / 180);
      }
      const k = nearHalfPiMultiple(arg);
      if (k !== null) {
        if (k % 2 !== 0) throw new CalcError('UNDEFINED', 'Non défini');
        return 0;
      }
      return Math.tan(arg);
    }

    toAngle(radians) {
      return this.degrees ? (radians * 180 / Math.PI) : radians;
    }

    factorial(value) {
      if (value < 0 || value !== Math.round(value) || value > 170) {
        throw new CalcError('DOMAIN', 'Erreur de domaine');
      }
      let result = 1;
      for (let i = 2; i <= value; i++) result *= i;
      return result;
    }
  }

  function evaluate(expression, degrees = true) {
    const cleaned = trimTrailingOperators(expression);
    if (!cleaned) throw new CalcError('FORMAT', 'Erreur de format');
    const parser = new Parser(cleaned, degrees);
    let value = parser.parseExpr().value;
    parser.skipSpaces();
    if (parser.pos < parser.src.length) {
      throw new CalcError('FORMAT', 'Erreur de format');
    }
    if (!Number.isFinite(value)) {
      throw new CalcError('UNDEFINED', 'Non défini');
    }
    if (value === 0) value = 0;
    return value;
  }

  function format(value) {
    if (!Number.isFinite(value)) return 'Non défini';
    if (value === 0) return '0';
    const abs = Math.abs(value);
    if (abs >= 1e12 || abs < 1e-9) {
      const s = value.toExponential(9).toUpperCase();
      const [m, e] = s.split('E');
      const mantissa = m.replace(/0+$/, '').replace(/\.$/, '');
      const exp = e.replace(/^\+/, '');
      return `${mantissa}E${exp}`.replace('.', ',');
    }
    const rounded = Number(value.toPrecision(12));
    return String(rounded).replace('.', ',');
  }

  global.CalcEngine = { evaluate, format, trimTrailingOperators, CalcError };
})(typeof window !== 'undefined' ? window : globalThis);
