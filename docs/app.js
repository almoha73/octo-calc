(function () {
  'use strict';

  const STORAGE_KEY = 'octo_calc_state_v1';
  const MAX_HISTORY = 100;

  const state = {
    tokens: [],
    lastExpr: '',
    lastResultRaw: '',
    lastResultValue: 0,
    lastAnswer: 0,
    hasAnswer: false,
    errorMsg: '',
    degrees: true,
    inverse: false,
    scientific: false,
    memory: 0,
    hasMemory: false,
    history: [],
    confirmMode: 'history' // 'history' | 'reset'
  };

  let deferredInstallPrompt = null;

  // DOM refs
  const $ = (id) => document.getElementById(id);
  const appEl = $('app');
  const prevExprEl = $('prevExpr');
  const mainExprEl = $('mainExpr');
  const mainExprWrap = $('mainExprWrap');
  const previewEl = $('preview');
  const badgeDeg = $('badgeDeg');
  const badgeMem = $('badgeMem');
  const sciGrid = $('sciGrid');
  const btnFx = $('btnFx');
  const btnAc = $('btnAc');
  const btnInv = $('btnInv');
  const btnDeg = $('btnDeg');
  const btnSin = $('btnSin');
  const btnCos = $('btnCos');
  const btnTan = $('btnTan');
  const menuSciCheck = $('menuSciCheck');
  const menuInstall = $('menuInstall');
  const historyList = $('historyList');
  const toastEl = $('toast');

  const overlays = {
    history: $('historyOverlay'),
    menu: $('menuOverlay'),
    confirm: $('confirmOverlay'),
    about: $('aboutOverlay')
  };

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (typeof saved.degrees === 'boolean') state.degrees = saved.degrees;
      if (typeof saved.scientific === 'boolean') state.scientific = saved.scientific;
      if (typeof saved.hasMemory === 'boolean') state.hasMemory = saved.hasMemory;
      if (typeof saved.memory === 'number') state.memory = saved.memory;
      if (Array.isArray(saved.history)) state.history = saved.history.slice(0, MAX_HISTORY);
    } catch (_) {}
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        degrees: state.degrees,
        scientific: state.scientific,
        hasMemory: state.hasMemory,
        memory: state.memory,
        history: state.history
      }));
    } catch (_) {}
  }

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1600);
  }

  function isBinaryOp(tok) {
    return tok === '+' || tok === '−' || tok === '×' || tok === '÷' || tok === '^';
  }

  function currentExpr() {
    return state.tokens.join('');
  }

  function formatDisplayString(s) {
    if (!s) return '0';
    return s.replace(/\d+(?:,\d*)?/g, (num) => {
      const parts = num.split(',');
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
      return parts.join(',');
    });
  }

  function computePreview() {
    if (state.errorMsg || state.tokens.length === 0) return '';
    const expr = currentExpr();
    try {
      const val = CalcEngine.evaluate(expr, state.degrees);
      const formatted = CalcEngine.format(val);
      const cleaned = CalcEngine.trimTrailingOperators(expr);
      if (formatted === cleaned || formatted === expr) return '';
      return formatDisplayString(formatted);
    } catch (_) {
      return '';
    }
  }

  function render() {
    appEl.classList.toggle('sci-open', state.scientific);
    sciGrid.classList.toggle('hidden', !state.scientific);
    btnFx.classList.toggle('active', state.scientific);
    menuSciCheck.textContent = state.scientific ? '✓' : '';

    badgeDeg.textContent = state.degrees ? 'DEG' : 'RAD';
    badgeDeg.classList.toggle('hidden', !state.scientific);
    badgeMem.classList.toggle('hidden', !state.hasMemory);

    btnDeg.textContent = state.degrees ? 'DEG' : 'RAD';
    btnInv.classList.toggle('active', state.inverse);
    btnSin.textContent = state.inverse ? 'sin⁻¹' : 'sin';
    btnCos.textContent = state.inverse ? 'cos⁻¹' : 'cos';
    btnTan.textContent = state.inverse ? 'tan⁻¹' : 'tan';

    const allClear = state.tokens.length === 0 && !state.errorMsg;
    btnAc.textContent = allClear ? 'AC' : 'C';

    prevExprEl.textContent = state.lastExpr ? formatDisplayString(state.lastExpr) : '';

    if (state.errorMsg) {
      mainExprEl.textContent = state.errorMsg;
      mainExprEl.className = 'main-expr error';
      previewEl.textContent = '';
    } else {
      const raw = state.tokens.length > 0 ? currentExpr() : (state.lastResultRaw || '0');
      const disp = formatDisplayString(raw);
      mainExprEl.textContent = disp;
      mainExprEl.className = disp.length > 11 ? 'main-expr compact' : 'main-expr';
      previewEl.textContent = computePreview();
    }

    mainExprWrap.scrollLeft = mainExprWrap.scrollWidth;
  }

  function clearErrorAndResultForNewInput() {
    if (state.errorMsg) {
      state.errorMsg = '';
      state.tokens = [];
    }
    if (state.lastResultRaw && state.tokens.length === 0) {
      state.lastResultRaw = '';
      state.lastExpr = '';
    }
  }

  function carryResultIfNeeded() {
    if (state.errorMsg) {
      state.errorMsg = '';
      state.tokens = [];
    }
    if (state.tokens.length === 0 && state.lastResultRaw) {
      state.tokens.push(state.lastResultRaw);
      state.lastResultRaw = '';
      state.lastExpr = '';
    }
  }

  function pushDigit(d) {
    clearErrorAndResultForNewInput();
    state.tokens.push(d);
    render();
  }

  function pushDot() {
    clearErrorAndResultForNewInput();
    // Check if current number already has a comma
    for (let i = state.tokens.length - 1; i >= 0; i--) {
      const t = state.tokens[i];
      if (t === ',') return;
      if (!/^[0-9]$/.test(t) && !/^-?[0-9.,E]+$/.test(t)) break;
      if (t.includes(',')) return;
    }
    const last = state.tokens[state.tokens.length - 1];
    if (!last || !/[0-9]$/.test(last)) {
      state.tokens.push('0');
    }
    state.tokens.push(',');
    render();
  }

  function pushOperator(op) {
    carryResultIfNeeded();
    if (state.tokens.length === 0) {
      if (op === '−') {
        state.tokens.push('−');
        render();
      }
      return;
    }
    const last = state.tokens[state.tokens.length - 1];
    if (isBinaryOp(last)) {
      if (op === '−' && (last === '×' || last === '÷' || last === '^')) {
        state.tokens.push('−');
      } else {
        state.tokens[state.tokens.length - 1] = op;
      }
    } else if (last === '(' || last.endsWith('(')) {
      if (op === '−') state.tokens.push('−');
    } else {
      state.tokens.push(op);
    }
    render();
  }

  function pushParen() {
    if (state.errorMsg) {
      state.errorMsg = '';
      state.tokens = [];
    }
    if (state.tokens.length === 0 && state.lastResultRaw) {
      state.lastResultRaw = '';
      state.lastExpr = '';
    }
    const expr = currentExpr();
    let open = 0;
    for (const c of expr) {
      if (c === '(') open++;
      else if (c === ')') open--;
    }
    const last = state.tokens[state.tokens.length - 1] || '';
    const canClose = open > 0 && last && !isBinaryOp(last) && !last.endsWith('(') && last !== '√';
    state.tokens.push(canClose ? ')' : '(');
    render();
  }

  function pushPostfix(sym) {
    carryResultIfNeeded();
    if (state.tokens.length === 0) return;
    const last = state.tokens[state.tokens.length - 1];
    if (isBinaryOp(last) || last.endsWith('(') || last === '√') return;
    state.tokens.push(sym);
    render();
  }

  function pushFunc(fn) {
    clearErrorAndResultForNewInput();
    state.tokens.push(fn);
    render();
  }

  function pushConstant(c) {
    clearErrorAndResultForNewInput();
    state.tokens.push(c);
    render();
  }

  function evaluateNow() {
    if (state.tokens.length === 0) return;
    const expr = currentExpr();
    try {
      const val = CalcEngine.evaluate(expr, state.degrees);
      const formatted = CalcEngine.format(val);
      state.lastExpr = expr + ' =';
      state.lastResultRaw = formatted;
      state.lastResultValue = val;
      state.lastAnswer = val;
      state.hasAnswer = true;
      state.tokens = [];
      state.errorMsg = '';
      state.history.unshift({ e: expr, r: formatted });
      if (state.history.length > MAX_HISTORY) state.history.length = MAX_HISTORY;
      saveState();
    } catch (err) {
      state.errorMsg = err.message || 'Erreur de format';
    }
    render();
  }

  function currentNumericValue() {
    if (state.tokens.length > 0) {
      try {
        return CalcEngine.evaluate(currentExpr(), state.degrees);
      } catch (_) {
        return null;
      }
    }
    if (state.lastResultRaw) return state.lastResultValue;
    return 0;
  }

  function handleAction(id) {
    if (/^[0-9]$/.test(id)) return pushDigit(id);
    switch (id) {
      case 'ac':
        state.tokens = [];
        state.errorMsg = '';
        state.lastExpr = '';
        state.lastResultRaw = '';
        render();
        break;
      case 'back':
        if (state.errorMsg) {
          state.errorMsg = '';
        } else if (state.tokens.length > 0) {
          state.tokens.pop();
        } else if (state.lastResultRaw) {
          state.lastResultRaw = '';
          state.lastExpr = '';
        }
        render();
        break;
      case 'dot': pushDot(); break;
      case 'paren': pushParen(); break;
      case 'pct': pushPostfix('%'); break;
      case 'div': pushOperator('÷'); break;
      case 'mul': pushOperator('×'); break;
      case 'sub': pushOperator('−'); break;
      case 'add': pushOperator('+'); break;
      case 'pow': pushOperator('^'); break;
      case 'eq': evaluateNow(); break;
      case 'inv':
        state.inverse = !state.inverse;
        render();
        break;
      case 'deg':
        state.degrees = !state.degrees;
        saveState();
        render();
        break;
      case 'sin': pushFunc(state.inverse ? 'sin⁻¹(' : 'sin('); break;
      case 'cos': pushFunc(state.inverse ? 'cos⁻¹(' : 'cos('); break;
      case 'tan': pushFunc(state.inverse ? 'tan⁻¹(' : 'tan('); break;
      case 'ln': pushFunc('ln('); break;
      case 'log': pushFunc('log('); break;
      case 'exp': pushFunc('e^'); break;
      case 'tenx': pushFunc('10^'); break;
      case 'sqrt': pushFunc('√'); break;
      case 'sqr': pushPostfix('²'); break;
      case 'fact': pushPostfix('!'); break;
      case 'pi': pushConstant('π'); break;
      case 'e': pushConstant('e'); break;
      case 'mc':
        state.hasMemory = false;
        state.memory = 0;
        saveState();
        render();
        break;
      case 'mr':
        if (state.hasMemory) {
          clearErrorAndResultForNewInput();
          state.tokens.push(CalcEngine.format(state.memory));
          render();
        }
        break;
      case 'mplus': {
        const v = currentNumericValue();
        if (v !== null) {
          state.memory = (state.hasMemory ? state.memory : 0) + v;
          state.hasMemory = true;
          saveState();
          render();
        }
        break;
      }
      case 'mminus': {
        const v = currentNumericValue();
        if (v !== null) {
          state.memory = (state.hasMemory ? state.memory : 0) - v;
          state.hasMemory = true;
          saveState();
          render();
        }
        break;
      }
      case 'ans':
        if (state.hasAnswer) {
          clearErrorAndResultForNewInput();
          state.tokens.push(CalcEngine.format(state.lastAnswer));
          render();
        }
        break;
    }
  }

  function openOverlay(name) {
    Object.values(overlays).forEach((el) => el.classList.remove('open'));
    if (name && overlays[name]) {
      if (name === 'history') renderHistory();
      overlays[name].classList.add('open');
    }
  }

  function renderHistory() {
    historyList.innerHTML = '';
    if (state.history.length === 0) {
      historyList.innerHTML = `
        <div class="history-empty">
          <strong>Aucun historique</strong>
          <span>Vos calculs apparaîtront ici</span>
        </div>`;
      return;
    }
    state.history.forEach((item) => {
      const div = document.createElement('div');
      div.className = 'history-item';
      div.innerHTML = `<div class="history-expr"></div><div class="history-res"></div>`;
      div.querySelector('.history-expr').textContent = formatDisplayString(item.e);
      div.querySelector('.history-res').textContent = '= ' + formatDisplayString(item.r);
      div.addEventListener('click', () => {
        state.errorMsg = '';
        state.tokens = [item.r];
        state.lastExpr = '';
        state.lastResultRaw = '';
        openOverlay(null);
        render();
      });
      historyList.appendChild(div);
    });
  }

  // Event listeners
  $('keypad').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-id]');
    if (btn) handleAction(btn.dataset.id);
  });

  sciGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-id]');
    if (btn) handleAction(btn.dataset.id);
  });

  // Long-press AC to reset everything
  let acTimer = null;
  btnAc.addEventListener('pointerdown', () => {
    acTimer = setTimeout(() => {
      state.confirmMode = 'reset';
      $('confirmTitle').textContent = 'Tout réinitialiser ?';
      $('confirmLine1').textContent = "L'affichage, la mémoire, Ans";
      $('confirmLine2').textContent = "et l'historique seront effacés.";
      $('btnConfirmOk').textContent = 'Réinitialiser';
      openOverlay('confirm');
    }, 650);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) =>
    btnAc.addEventListener(ev, () => clearTimeout(acTimer))
  );

  btnFx.addEventListener('click', () => {
    state.scientific = !state.scientific;
    saveState();
    render();
  });

  $('btnHistory').addEventListener('click', () => openOverlay('history'));
  $('btnMenu').addEventListener('click', () => openOverlay('menu'));
  $('btnHistClose').addEventListener('click', () => openOverlay(null));

  function askClearHistory() {
    state.confirmMode = 'history';
    $('confirmTitle').textContent = "Effacer l'historique ?";
    $('confirmLine1').textContent = 'Tous les calculs enregistrés';
    $('confirmLine2').textContent = 'seront effacés définitivement.';
    $('btnConfirmOk').textContent = 'Effacer';
    openOverlay('confirm');
  }

  $('btnHistClear').addEventListener('click', askClearHistory);
  $('menuClear').addEventListener('click', askClearHistory);
  $('menuSci').addEventListener('click', () => {
    state.scientific = !state.scientific;
    saveState();
    openOverlay(null);
    render();
  });
  $('menuAbout').addEventListener('click', () => openOverlay('about'));
  $('btnAboutClose').addEventListener('click', () => openOverlay(null));
  $('btnConfirmCancel').addEventListener('click', () => openOverlay(null));
  $('btnConfirmOk').addEventListener('click', () => {
    if (state.confirmMode === 'reset') {
      state.tokens = [];
      state.lastExpr = '';
      state.lastResultRaw = '';
      state.lastAnswer = 0;
      state.hasAnswer = false;
      state.errorMsg = '';
      state.hasMemory = false;
      state.memory = 0;
      state.history = [];
    } else {
      state.history = [];
    }
    saveState();
    openOverlay(null);
    render();
  });

  Object.values(overlays).forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target === el || e.target.classList.contains('menu-anchor')) {
        openOverlay(null);
      }
    });
  });

  // Click display to copy
  $('displayArea').addEventListener('click', () => {
    if (state.errorMsg) return;
    const text = state.tokens.length > 0 ? currentExpr() : (state.lastResultRaw || '0');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast('Copié')).catch(() => {});
    }
  });

  // Physical keyboard support
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (Object.values(overlays).some((el) => el.classList.contains('open'))) {
        openOverlay(null);
      } else {
        handleAction('ac');
      }
      return;
    }
    if (Object.values(overlays).some((el) => el.classList.contains('open'))) return;
    if (/^[0-9]$/.test(e.key)) handleAction(e.key);
    else if (e.key === ',' || e.key === '.') handleAction('dot');
    else if (e.key === '+') handleAction('add');
    else if (e.key === '-') handleAction('sub');
    else if (e.key === '*') handleAction('mul');
    else if (e.key === '/') { e.preventDefault(); handleAction('div'); }
    else if (e.key === '^') handleAction('pow');
    else if (e.key === '%') handleAction('pct');
    else if (e.key === '!') handleAction('fact');
    else if (e.key === '(' || e.key === ')') handleAction('paren');
    else if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); handleAction('eq'); }
    else if (e.key === 'Backspace') handleAction('back');
    else if (e.key === 'Delete') handleAction('ac');
  });

  // PWA install prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    menuInstall.classList.remove('hidden');
  });

  menuInstall.addEventListener('click', async () => {
    openOverlay(null);
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    menuInstall.classList.add('hidden');
  });

  // Auto-update PWA cleanly
  let swReg = null;
  let reloading = false;

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          swReg = reg;
          reg.update().catch(() => {});
        })
        .catch(() => {});
    });

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && swReg) swReg.update().catch(() => {});
    });
  }

  $('btnForceUpdate').addEventListener('click', async () => {
    showToast('Mise à jour en cours…');
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if (swReg) await swReg.update();
    } catch (_) {}
    window.location.reload();
  });

  loadState();
  render();
})();
