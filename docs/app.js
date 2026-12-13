/* 1WIN CASINO mini-app. No framework: state, fetch, render. */
(() => {
  'use strict';

  const tg = window.Telegram ? window.Telegram.WebApp : null;
  const STATIC = Boolean(window.CasinoStatic);
  const DICE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
  const SLOT_SYMBOLS = ['🍒', '🍋', '🍊', '🔔', '⭐', '7️⃣', '💎'];
  const TABS = ['lobby', 'tables', 'cashier', 'profile'];

  const GAMES = [
    { key: 'mines', emoji: '💣', name: 'Мины', meta: 'поле 5×5 · 3 мины', rtp: 'RTP 95%', hot: true },
    { key: 'slots', emoji: '🎰', name: 'Слоты', meta: 'три барабана', rtp: 'RTP 96%' },
    { key: 'wheel', emoji: '🎡', name: 'Колесо', meta: '10 секторов до x5', rtp: 'RTP 97%' },
    { key: 'dice', emoji: '🎲', name: 'Кости', meta: 'сумма 2–12', rtp: 'RTP 92–97%' },
    { key: 'roulette', emoji: '🔴', name: 'Рулетка', meta: 'одно зеро', rtp: 'RTP 97%' },
  ];

  const ROULETTE_BETS = [
    ['red', '🔴 Красное', 'x2'],
    ['black', '⚫ Чёрное', 'x2'],
    ['zero', '⚪ Зеро', 'x36'],
    ['even', 'Чёт', 'x2'],
    ['odd', 'Нечет', 'x2'],
    ['dozen1', '1–12', 'x3'],
    ['dozen2', '13–24', 'x3'],
    ['dozen3', '25–36', 'x3'],
  ];

  const S = {
    token: null,
    user: null,
    limits: null,
    config: null,
    screen: 'lobby',
    stack: [],
    bet: 0,
    betIndex: 0,
    customOpen: false,
    mines: null,
    result: null,
    wheelRotation: 0,
    busy: false,
  };

  class ApiError extends Error {
    constructor(message, code) {
      super(message);
      this.code = code || 'error';
    }
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const screenEl = () => document.getElementById('screen');
  const balanceEl = () => document.getElementById('balance');
  const backEl = () => document.getElementById('back');
  const tabbarEl = () => document.getElementById('tabbar');
  const money = (value) =>
    `${Number(value).toLocaleString('ru-RU')} ${(S.limits && S.limits.currency) || 'VC'}`;

  function haptic(style = 'light') {
    try {
      tg.HapticFeedback.impactOccurred(style);
    } catch (error) {
      /* haptics are optional */
    }
  }

  function toast(html, kind = '') {
    const node = document.getElementById('toast');
    node.className = `toast show ${kind}`;
    node.innerHTML = html;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      node.className = 'toast';
    }, 2600);
  }

  function setBalance(value, animate = true) {
    if (S.user) S.user.balance = value;
    balanceEl().textContent = money(value);
    if (animate) {
      const pill = balanceEl().closest('.balance');
      pill.classList.remove('bump');
      void pill.offsetWidth;
      pill.classList.add('bump');
    }
  }

  async function api(path, body, retry = true) {
    if (STATIC) return window.CasinoStatic.handle(path, body === undefined ? {} : body);
    const headers = { 'Content-Type': 'application/json' };
    if (S.token) headers.Authorization = `Bearer ${S.token}`;
    const response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data = {};
    try {
      data = await response.json();
    } catch (error) {
      data = {};
    }
    if (response.status === 401 && retry) {
      await auth();
      return api(path, body, false);
    }
    if (!response.ok) throw new ApiError(data.message || 'Ошибка', data.error);
    return data;
  }

  async function auth() {
    if (STATIC) {
      const data = await api('/api/auth', {});
      S.token = 'demo';
      S.user = data.user;
      S.limits = data.limits;
      S.config = data.config;
      if (!S.bet) {
        S.betIndex = 1;
        S.bet = S.limits.bet_steps[S.betIndex] || S.limits.min_bet;
      }
      setBalance(S.user.balance, false);
      paintBrand();
      return;
    }
    const initData = tg && tg.initData ? tg.initData : '';
    const devUser = new URLSearchParams(window.location.search).get('dev');
    let payload = null;
    if (initData) payload = { init_data: initData };
    else if (devUser) payload = { dev_user: Number(devUser) };
    if (!payload) throw new ApiError('Открой приложение через Telegram', 'no_init_data');
    const data = await api('/api/auth', payload, false);
    S.token = data.token;
    S.user = data.user;
    S.limits = data.limits;
    S.config = data.config;
    if (!S.bet) {
      S.betIndex = 1;
      S.bet = S.limits.bet_steps[S.betIndex] || S.limits.min_bet;
    }
    setBalance(S.user.balance, false);
    paintBrand();
  }

  async function refresh() {
    const data = await api('/api/state');
    S.user = data.user;
    S.limits = data.limits;
    S.config = data.config;
    S.mines = data.mines || null;
    setBalance(S.user.balance, false);
    paintBrand();
  }

  function paintBrand() {
    const brand = (S.config && S.config.brand) || '1WIN CASINO';
    const [first, ...rest] = brand.split(' ');
    const node = document.getElementById('brand');
    if (node) node.innerHTML = `<b>${first}</b><span>${rest.join(' ')}</span>`;
  }

  // -- routing --------------------------------------------------------------

  function go(screen) {
    if (S.screen === screen) return;
    if (S.screen) S.stack.push(S.screen);
    S.screen = screen;
    render();
  }

  function goBack() {
    S.screen = S.stack.pop() || 'lobby';
    if (S.screen === 'lobby') S.stack = [];
    render();
  }

  function tab(tabName) {
    S.stack = [];
    S.screen = tabName;
    render();
  }

  // -- shared pieces --------------------------------------------------------

  function betPanel() {
    const steps = S.limits.bet_steps;
    const custom = S.customOpen
      ? `<div class="bar" style="margin:0 0 10px">
           <input class="field" id="custom-bet" inputmode="numeric" placeholder="Своя сумма" autocomplete="off" value="${S.bet}">
           <button class="btn ghost small" style="max-width:88px" data-action="bet-apply">ОК</button>
         </div>`
      : '';
    return `
      <div class="betpanel">
        ${custom}
        <div class="betcontrol">
          <button class="stepper" data-action="bet-step" data-dir="-1" aria-label="Меньше">‹</button>
          <div class="betvalue">
            <b>${money(S.bet)}</b>
            <span>ставка</span>
          </div>
          <button class="stepper" data-action="bet-step" data-dir="1" aria-label="Больше">›</button>
        </div>
        <button class="linkish" data-action="bet-custom">${S.customOpen ? 'скрыть' : 'своя сумма'}</button>
      </div>`;
  }

  function stepBet(direction) {
    const steps = S.limits.bet_steps;
    const index = steps.indexOf(S.bet);
    let next;
    if (index === -1) {
      next = direction > 0 ? steps.find((value) => value > S.bet) : [...steps].reverse().find((value) => value < S.bet);
      next = next || steps[0];
    } else {
      const target = Math.max(0, Math.min(steps.length - 1, index + direction));
      next = steps[target];
    }
    S.bet = Math.max(S.limits.min_bet, Math.min(S.limits.max_bet, next));
    S.customOpen = false;
    render();
  }

  function header(title, subtitle) {
    return `<div class="screen-head">
      <h1>${title}</h1>
      ${subtitle ? `<span>${subtitle}</span>` : ''}
    </div>`;
  }

  function gameRow(game) {
    return `
      <button class="row-card" data-action="game" data-game="${game.key}">
        <span class="row-emoji">${game.emoji}</span>
        <span class="row-text"><b>${game.name}</b><i>${game.meta}</i></span>
        <span class="row-meta">${game.rtp}</span>
        <span class="row-go">›</span>
      </button>`;
  }

  // -- screens --------------------------------------------------------------

  function renderLobby() {
    const user = S.user;
    const activeRound = S.mines && !S.mines.dead && !S.mines.cleared ? S.mines : null;
    return `
      <section class="hero">
        <div class="hero-label">Баланс</div>
        <div class="hero-balance">${Number(user.balance).toLocaleString('ru-RU')}<span>${S.limits.currency}</span></div>
        <div class="hero-stats">
          <span>Игр <b>${user.games}</b></span>
          <span>Побед <b>${user.wins}</b></span>
          <span>${user.verified ? '✅ проверен' : '⛔ не проверен'}</span>
          ${STATIC ? '<span>🎲 демо</span>' : ''}
        </div>
        ${activeRound ? `<button class="hero-resume" data-action="resume-mines">💣 Раунд · x${activeRound.multiplier} · забрать ${money(activeRound.payout)}</button>` : ''}
      </section>

      <div class="strip">
        <span>🎁 Бонус дня</span>
        <button class="btn small" data-action="bonus-claim">Забрать ${money(S.limits.daily_bonus)}</button>
      </div>

      <div class="screen-head"><h1>Столы</h1><span>${GAMES.length} игр</span></div>
      <div class="games">
        ${GAMES.map(
          (game) => `
          <button class="game-card ${game.hot ? 'hot' : ''}" data-action="game" data-game="${game.key}">
            <div class="game-emoji">${game.emoji}</div>
            <div>
              <div class="game-name">${game.name}</div>
              <div class="game-meta">${game.meta}</div>
            </div>
          </button>`,
        ).join('')}
      </div>
      <p class="foot">18+ · Играй ответственно</p>`;
  }

  function renderTables() {
    return `
      ${header('Столы', `${GAMES.length} игр`)}
      <div class="rows">${GAMES.map(gameRow).join('')}</div>
      <div class="panel">
        <p>Ставка списывается при старте, выигрыш приходит сразу. Ушёл со стола — незавершённая ставка возвращается.</p>
      </div>`;
  }

  function renderCashier() {
    const canWithdraw = S.user.verified;
    return `
      ${header('Касса', money(S.user.balance))}
      <div class="panel">
        <h2>Пополнение</h2>
        <p class="pre">${S.limits.requisites}</p>
        <div class="bar">
          <input class="field" id="deposit-amount" inputmode="numeric" placeholder="Сумма от ${S.limits.min_deposit}" autocomplete="off">
          <button class="btn small" style="max-width:102px" data-action="deposit-send">Оплатил</button>
        </div>
        <p class="mini-note">Заявку подтверждает админ, баланс зачислится на счёт.</p>
      </div>

      <div class="panel">
        <h2>Вывод</h2>
        ${
          canWithdraw
            ? `<div class="bar">
                 <input class="field" id="withdraw-amount" inputmode="numeric" placeholder="Сумма от ${S.limits.min_withdraw}" autocomplete="off">
               </div>
               <div class="bar" style="margin-top:0">
                 <input class="field" id="withdraw-wallet" placeholder="Реквизиты: карта / USDT" autocomplete="off">
               </div>
               <button class="btn ghost" data-action="withdraw-send">Создать заявку</button>`
            : `<p>Вывод откроется после верификации.</p>
               <button class="btn ghost" data-action="nav" data-screen="verify">Как пройти верификацию</button>`
        }
      </div>`;
  }

  function renderProfile() {
    const user = S.user;
    const rows = [
      ['ID', user.id || '—'],
      ['Игр сыграно', user.games],
      ['Побед', user.wins],
      ['Выиграно', money(user.total_win)],
      ['Оборот', money(user.total_bet)],
    ];
    const demoPanel = STATIC
      ? `<div class="panel">
           <h2>Демо-режим</h2>
           <p>Баланс живёт в этом браузере, деньги ненастоящие. Играй сколько хочешь — столы честно считают по тем же правилам.</p>
           <button class="btn ghost" data-action="demo-reset">Сбросить демо-баланс</button>
         </div>`
      : `<div class="panel">
           <h2>Пригласи друга</h2>
           <p>За каждого нового игрока — 200 VC на баланс.</p>
           ${
             S.config.invite
               ? `<button class="btn ghost" data-action="copy-invite">Скопировать ссылку</button>
                  <p class="mini-note" style="word-break:break-all">${S.config.invite}</p>`
               : `<p class="mini-note">Ссылка появится, когда бот узнает своё имя.</p>`
           }
         </div>
         <div class="panel">
           <h2>Аккаунт</h2>
           <p>${user.verified ? '✅ Верификация пройдена' : '⛔ Верификация не пройдена'}</p>
           <div class="bar" style="margin-bottom:0">
             ${user.verified ? '' : '<button class="btn ghost" data-action="nav" data-screen="verify">Как пройти</button>'}
             <button class="btn ghost" data-action="support">Поддержка</button>
           </div>
         </div>`;
    return `
      ${header('Профиль', user.name)}
      <div class="panel">${rows.map(([key, value]) => `<div class="stat-row"><span>${key}</span><b>${value}</b></div>`).join('')}</div>
      ${demoPanel}

      <div class="stack">
        <button class="btn ghost" data-action="nav" data-screen="bonus">🎁 Ежедневный бонус</button>
        <button class="btn ghost" data-action="nav" data-screen="promo">🎟 Промокод</button>
        <button class="btn ghost" data-action="nav" data-screen="top">🏆 Зал славы</button>
      </div>`;
  }

  function renderVerify() {
    return `
      ${header('Верификация')}
      <div class="panel">
        <p>Чтобы открыть вывод:</p>
        <div class="step"><b>1</b><span>Пришли свой Telegram ID в чат-обсуждение канала</span></div>
        <div class="step"><b>2</b><span>Бот подтвердит аккаунт автоматически</span></div>
        <p class="mini-note">Твой ID: <b>${S.user.id}</b></p>
      </div>
      <button class="btn ghost" data-action="refresh">Проверить статус</button>`;
  }

  function renderBonus() {
    return `
      ${header('Бонус')}
      <div class="panel center">
        <h2>${money(S.limits.daily_bonus)}</h2>
        <p>Раз в 24 часа, без отыгрыша.</p>
      </div>
      <button class="btn" data-action="bonus-claim">Забрать бонус</button>`;
  }

  function renderPromo() {
    return `
      ${header('Промокод')}
      <div class="panel">
        <p>Введи код — бонус упадёт на баланс сразу.</p>
        <div class="bar" style="margin-bottom:0">
          <input class="field" id="promo-code" placeholder="КОД" autocomplete="off" autocapitalize="characters">
          <button class="btn small" style="max-width:112px" data-action="promo-send">Активировать</button>
        </div>
      </div>`;
  }

  function renderTop() {
    return `${header('Зал славы')}<div class="panel" id="top-list"><p>Загружаем…</p></div>`;
  }

  // -- games ----------------------------------------------------------------

  function renderMines() {
    const round = S.mines;
    if (!round) {
      return `
        ${header('💣 Мины', '5 × 5 · 3 мины')}
        <div class="panel"><p>Открывай клетки: каждая безопасная поднимает множитель. Забери выплату в любой момент — или подорвись.</p></div>
        ${betPanel()}
        <button class="btn" data-action="mines-start">Открыть стол · ${money(S.bet)}</button>`;
    }
    const opened = new Set(round.opened);
    const mineCells = new Set(round.mine_cells || []);
    const over = round.dead || round.cleared;
    const cells = Array.from({ length: 25 }, (_, index) => {
      let cls = '';
      let label = '';
      if (opened.has(index)) {
        cls = 'open';
        label = '💎';
      } else if (over && mineCells.has(index)) {
        cls = 'mine dead';
        label = '💣';
      } else if (over) {
        cls = 'heads';
        label = '·';
      }
      return `<button class="cell ${cls}" data-action="mines-open" data-cell="${index}" ${over || opened.has(index) ? 'disabled' : ''}>${label}</button>`;
    }).join('');

    return `
      ${header('💣 Мины', `ставка ${money(round.bet)}`)}
      <div class="grid">${cells}</div>
      <div class="betpanel">
        <div class="betcontrol">
          <div class="betvalue">
            <b>x${round.multiplier}</b>
            <span>множитель</span>
          </div>
          <div class="betvalue">
            <b>${money(round.payout)}</b>
            <span>на столе</span>
          </div>
        </div>
        ${
          over
            ? `<button class="btn ghost" data-action="mines-again">🔄 Ещё раз</button>`
            : `<button class="btn" data-action="mines-cash" ${opened.size ? '' : 'disabled'}>💰 Забрать ${money(round.payout)}</button>`
        }
      </div>`;
  }

  function renderDice() {
    const result = S.result && S.result.game === 'dice' ? S.result : null;
    const faces = result ? [DICE_FACES[result.first - 1], DICE_FACES[result.second - 1]] : ['🎲', '🎲'];
    const payouts = S.limits.dice;
    return `
      ${header('🎲 Кости', `ставка ${money(S.bet)}`)}
      <div class="dice-row">
        <div class="die" id="die-1">${faces[0]}</div>
        <div class="die" id="die-2">${faces[1]}</div>
      </div>
      ${result ? `<div class="panel center"><p>Выпало <span class="value">${result.total}</span> · ${result.payout ? `выигрыш <span class="value">+${money(result.payout)}</span>` : 'мимо'}</p></div>` : ''}
      ${betPanel()}
      <div class="stack">
        <button class="btn ghost" data-action="dice" data-choice="under">Меньше 7 · x${payouts.under}</button>
        <button class="btn ghost" data-action="dice" data-choice="seven">Ровно 7 · x${payouts.seven}</button>
        <button class="btn ghost" data-action="dice" data-choice="over">Больше 7 · x${payouts.over}</button>
      </div>`;
  }

  function renderRoulette() {
    const result = S.result && S.result.game === 'roulette' ? S.result : null;
    const colorName = result ? { red: 'красное', black: 'чёрное', zero: 'зеро' }[result.color] : '';
    return `
      ${header('🔴 Рулетка', `ставка ${money(S.bet)}`)}
      <div class="panel center">
        ${
          result
            ? `<div class="result-number ${result.color}">${result.number}</div>
               <div class="result-mult">${colorName} · ${result.payout ? `выигрыш <b>+${money(result.payout)}</b>` : 'мимо'}</div>`
            : `<div class="result-number">——</div><div class="result-mult">сделай ставку</div>`
        }
      </div>
      ${betPanel()}
      <div class="deck">
        ${ROULETTE_BETS.map(
          ([choice, label, mult]) =>
            `<button class="chip" data-action="roulette" data-choice="${choice}">${label} · ${mult}</button>`,
        ).join('')}
      </div>`;
  }

  function renderSlots() {
    const result = S.result && S.result.game === 'slots' ? S.result : null;
    const reels = result ? result.reels : ['🍒', '🍋', '🔔'];
    const triples = S.limits.slots_triples;
    return `
      ${header('🎰 Слоты', `ставка ${money(S.bet)}`)}
      <div class="reels">
        ${reels.map((symbol) => `<div class="reel">${symbol}</div>`).join('')}
      </div>
      ${
        result
          ? `<div class="panel center"><p>${
              result.payout
                ? `Выигрыш <span class="value">+${money(result.payout)}</span> · x${result.multiplier}`
                : 'Мимо. Барабаны холодные.'
            }</p></div>`
          : ''
      }
      ${betPanel()}
      <button class="btn" data-action="slots-spin">Крутить</button>
      <p class="mini-note" style="text-align:center;margin-top:12px">
        ${SLOT_SYMBOLS.map((symbol) => `${symbol} x${triples[symbol]}`).join(' · ')} · две — x${S.limits.slots_pairs}
      </p>`;
  }

  function renderWheel() {
    const segments = S.limits.wheel;
    const result = S.result && S.result.game === 'wheel' ? S.result : null;
    const slice = 360 / segments.length;
    const stops = segments
      .map((value, index) => {
        const color = value ? (index % 2 ? '#2f7d55' : '#1f5c3e') : index % 2 ? '#141c19' : '#0d1411';
        return `${color} ${index * slice}deg ${(index + 1) * slice}deg`;
      })
      .join(', ');
    const labels = segments
      .map((value, index) => {
        const angle = index * slice + slice / 2;
        const text = value ? `x${value}` : '—';
        return `<span class="wheel-label" style="transform: rotate(${angle}deg) translateY(-92px) rotate(${-angle}deg)">${text}</span>`;
      })
      .join('');
    return `
      ${header('🎡 Колесо', `ставка ${money(S.bet)}`)}
      <div class="wheel-wrap">
        <div class="wheel-pin"></div>
        <div class="wheel" id="wheel" style="background: conic-gradient(${stops}); transform: rotate(${S.wheelRotation}deg)">
          ${labels}
        </div>
      </div>
      ${result ? `<div class="panel center"><p>${result.payout ? `Сектор x${result.multiplier} · выигрыш <span class="value">+${money(result.payout)}</span>` : 'Пустой сектор'}</p></div>` : ''}
      ${betPanel()}
      <button class="btn" data-action="wheel-spin">Крутить</button>`;
  }

  // -- render ---------------------------------------------------------------

  function render() {
    if (STATIC && S.screen === 'cashier') S.screen = 'lobby';
    const map = {
      lobby: renderLobby,
      tables: renderTables,
      cashier: renderCashier,
      profile: renderProfile,
      mines: renderMines,
      dice: renderDice,
      roulette: renderRoulette,
      slots: renderSlots,
      wheel: renderWheel,
      bonus: renderBonus,
      promo: renderPromo,
      top: renderTop,
      verify: renderVerify,
    };
    const draw = map[S.screen] || renderLobby;
    screenEl().innerHTML = draw();

    const isTab = TABS.includes(S.screen);
    tabbarEl().hidden = !isTab;
    tabbarEl().querySelectorAll('.tab').forEach((node) => {
      node.classList.toggle('active', node.dataset.tab === S.screen);
      if (node.dataset.tab === 'cashier') node.hidden = STATIC;
    });
    backEl().hidden = isTab;

    if (S.screen === 'top') loadTop();
    if (S.screen === 'lobby') setBalance(S.user.balance, false);
    window.scrollTo({ top: 0 });
  }

  // -- actions --------------------------------------------------------------

  async function handle(action, node) {
    switch (action) {
      case 'back':
        goBack();
        break;
      case 'tab':
        tab(node.dataset.tab);
        break;
      case 'nav':
        go(node.dataset.screen);
        break;
      case 'game':
        S.result = null;
        S.customOpen = false;
        go(node.dataset.game);
        break;
      case 'resume-mines':
        go('mines');
        break;
      case 'bet-step':
        stepBet(Number(node.dataset.dir));
        break;
      case 'bet-custom':
        S.customOpen = !S.customOpen;
        render();
        break;
      case 'bet-apply': {
        const input = document.getElementById('custom-bet');
        const value = parseInt((input && input.value || '').replace(/\D/g, ''), 10);
        if (value) S.bet = Math.max(S.limits.min_bet, Math.min(S.limits.max_bet, value));
        S.customOpen = false;
        render();
        break;
      }
      case 'mines-start':
        await startMines();
        break;
      case 'mines-open':
        await openCell(Number(node.dataset.cell));
        break;
      case 'mines-cash':
        await cashMines();
        break;
      case 'mines-again':
        S.mines = null;
        render();
        break;
      case 'dice':
        await playDice(node.dataset.choice);
        break;
      case 'roulette':
        await playRoulette(node.dataset.choice);
        break;
      case 'slots-spin':
        await spinSlots();
        break;
      case 'wheel-spin':
        await spinWheel();
        break;
      case 'bonus-claim':
        await claimBonus();
        break;
      case 'promo-send':
        await sendPromo();
        break;
      case 'deposit-send':
        await sendDeposit();
        break;
      case 'withdraw-send':
        await sendWithdraw();
        break;
      case 'copy-invite':
        await copyInvite();
        break;
      case 'demo-reset':
        if (STATIC) {
          window.CasinoStatic.reset();
          await refresh();
          render();
          toast('🔄 Демо-баланс сброшен', 'good');
        }
        break;
      case 'support':
        tg.openTelegramLink(S.config.support);
        break;
      case 'refresh':
        await refresh();
        render();
        toast('Статус обновлён');
        break;
      default:
        break;
    }
  }

  async function startMines() {
    if (S.busy) return;
    S.busy = true;
    try {
      const data = await api('/api/mines/start', { amount: S.bet });
      S.mines = data.mines;
      setBalance(data.balance);
      haptic('medium');
    } catch (error) {
      toast(error.message, 'bad');
    } finally {
      S.busy = false;
      render();
    }
  }

  async function openCell(cell) {
    if (S.busy) return;
    S.busy = true;
    try {
      const data = await api('/api/mines/open', { cell });
      S.mines = data.mines;
      setBalance(data.balance);
      if (data.mines.safe === false) {
        toast('💥 Мина. Ставка сгорела', 'bad');
        haptic('heavy');
      } else if (data.mines.cleared) {
        toast(`🏆 Поле очищено · <b>+${money(data.mines.payout_result)}</b>`, 'good');
      } else {
        haptic();
      }
    } catch (error) {
      toast(error.message, 'bad');
    } finally {
      S.busy = false;
      render();
    }
  }

  async function cashMines() {
    if (S.busy) return;
    S.busy = true;
    try {
      const data = await api('/api/mines/cash');
      setBalance(data.balance);
      S.mines = null;
      haptic('heavy');
      toast(`💰 Забрал <b>+${money(data.payout)}</b> на x${data.multiplier}`, 'good');
    } catch (error) {
      toast(error.message, 'bad');
    } finally {
      S.busy = false;
      render();
    }
  }

  async function playDice(choice) {
    if (S.busy) return;
    S.busy = true;
    const dice = [document.getElementById('die-1'), document.getElementById('die-2')].filter(Boolean);
    dice.forEach((die) => die.classList.add('roll'));
    const spin = setInterval(() => {
      dice.forEach((die) => {
        die.textContent = DICE_FACES[Math.floor(Math.random() * 6)];
      });
    }, 90);
    try {
      const [data] = await Promise.all([api('/api/play', { game: 'dice', amount: S.bet, choice }), sleep(700)]);
      S.result = data;
      setBalance(data.balance);
      haptic(data.payout > 0 ? 'heavy' : 'light');
      toast(
        data.payout > 0
          ? `🎲 ${data.first} + ${data.second} = ${data.total} · <b>+${money(data.payout)}</b>`
          : `🎲 ${data.first} + ${data.second} = ${data.total} · мимо`,
        data.payout > 0 ? 'good' : 'bad',
      );
    } catch (error) {
      toast(error.message, 'bad');
    } finally {
      clearInterval(spin);
      S.busy = false;
      render();
    }
  }

  async function playRoulette(choice) {
    if (S.busy) return;
    S.busy = true;
    try {
      const data = await api('/api/play', { game: 'roulette', amount: S.bet, choice });
      S.result = data;
      setBalance(data.balance);
      haptic(data.payout > 0 ? 'heavy' : 'light');
      toast(
        data.payout > 0 ? `🔴 ${data.number} · <b>+${money(data.payout)}</b>` : `🔴 ${data.number} · мимо`,
        data.payout > 0 ? 'good' : 'bad',
      );
    } catch (error) {
      toast(error.message, 'bad');
    } finally {
      S.busy = false;
      render();
    }
  }

  async function spinSlots() {
    if (S.busy) return;
    S.busy = true;
    const reels = [...document.querySelectorAll('.reel')];
    reels.forEach((reel) => reel.classList.add('spin'));
    const spin = setInterval(() => {
      reels.forEach((reel) => {
        reel.textContent = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
      });
    }, 80);
    try {
      const [data] = await Promise.all([api('/api/play', { game: 'slots', amount: S.bet }), sleep(900)]);
      S.result = data;
      setBalance(data.balance);
      haptic(data.payout > 0 ? 'heavy' : 'light');
      toast(
        data.payout > 0
          ? `🎰 ${data.reels.join(' ')} · <b>+${money(data.payout)}</b>`
          : `🎰 ${data.reels.join(' ')} · мимо`,
        data.payout > 0 ? 'good' : 'bad',
      );
    } catch (error) {
      toast(error.message, 'bad');
    } finally {
      clearInterval(spin);
      S.busy = false;
      render();
    }
  }

  async function spinWheel() {
    if (S.busy) return;
    S.busy = true;
    try {
      const data = await api('/api/wheel', { amount: S.bet });
      S.result = data;
      setBalance(data.balance);
      const slice = 360 / S.limits.wheel.length;
      const target = 360 * 6 - (data.index * slice + slice / 2);
      S.wheelRotation = target;
      haptic(data.payout > 0 ? 'heavy' : 'light');
      toast(
        data.payout > 0 ? `🎡 x${data.multiplier} · <b>+${money(data.payout)}</b>` : '🎡 пустой сектор',
        data.payout > 0 ? 'good' : 'bad',
      );
      render();
    } catch (error) {
      toast(error.message, 'bad');
      S.busy = false;
      render();
    } finally {
      S.busy = false;
    }
  }

  async function claimBonus() {
    if (S.busy) return;
    S.busy = true;
    try {
      const data = await api('/api/bonus');
      setBalance(data.balance);
      toast(
        data.claimed ? `🎁 Бонус получен · <b>+${money(data.amount)}</b>` : '⏳ Бонус уже забран, приходи позже',
        data.claimed ? 'good' : '',
      );
      haptic(data.claimed ? 'heavy' : 'light');
    } catch (error) {
      toast(error.message, 'bad');
    } finally {
      S.busy = false;
      render();
    }
  }

  async function sendPromo() {
    const input = document.getElementById('promo-code');
    const code = (input && input.value || '').trim();
    if (!code) {
      toast('Введи код', 'bad');
      return;
    }
    try {
      const data = await api('/api/promo', { code });
      setBalance(data.balance);
      toast(data.message, data.status === 'ok' ? 'good' : 'bad');
      if (data.status === 'ok') input.value = '';
    } catch (error) {
      toast(error.message, 'bad');
    }
  }

  async function sendDeposit() {
    const input = document.getElementById('deposit-amount');
    const value = parseInt((input && input.value || '').replace(/\D/g, ''), 10);
    if (!value) {
      toast('Введи сумму', 'bad');
      return;
    }
    try {
      const data = await api('/api/deposit', { amount: value });
      toast(`✅ Заявка #${data.id} на ${money(data.amount)} создана`, 'good');
      input.value = '';
      haptic('medium');
    } catch (error) {
      toast(error.message, 'bad');
    }
  }

  async function sendWithdraw() {
    const amountInput = document.getElementById('withdraw-amount');
    const walletInput = document.getElementById('withdraw-wallet');
    const amount = parseInt((amountInput && amountInput.value || '').replace(/\D/g, ''), 10);
    const wallet = (walletInput && walletInput.value || '').trim();
    if (!amount) {
      toast('Введи сумму', 'bad');
      return;
    }
    if (wallet.length < 3) {
      toast('Укажи реквизиты', 'bad');
      return;
    }
    try {
      const data = await api('/api/withdraw', { amount, wallet });
      setBalance(data.balance);
      toast(`✅ Заявка на вывод ${money(data.amount)} создана`, 'good');
      amountInput.value = '';
      walletInput.value = '';
      haptic('medium');
    } catch (error) {
      toast(error.message, 'bad');
    }
  }

  async function copyInvite() {
    const link = S.config.invite;
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast('🔗 Ссылка скопирована', 'good');
    } catch (error) {
      toast(link);
    }
  }

  async function loadTop() {
    const box = document.getElementById('top-list');
    if (!box) return;
    try {
      const data = await api('/api/top');
      if (!data.players.length) {
        box.innerHTML = '<p>Пока пусто. Первый крупный выигрыш войдёт в историю.</p>';
        return;
      }
      const medals = ['🥇', '🥈', '🥉'];
      box.innerHTML = `<ul class="top-list">${data.players
        .map(
          (player, index) =>
            `<li><span>${medals[index] || `${index + 1}.`} ${player.name}</span><b>${money(player.won)}</b></li>`,
        )
        .join('')}</ul>`;
    } catch (error) {
      box.innerHTML = `<p>${error.message}</p>`;
    }
  }

  document.getElementById('screen').addEventListener('click', (event) => {
    const node = event.target.closest('[data-action]');
    if (!node) return;
    handle(node.dataset.action, node);
  });

  document.getElementById('tabbar').addEventListener('click', (event) => {
    const node = event.target.closest('[data-action="tab"]');
    if (!node) return;
    tab(node.dataset.tab);
  });

  backEl().addEventListener('click', () => goBack());

  async function boot() {
    try {
      if (tg) {
        tg.ready();
        tg.expand();
        if (tg.setHeaderColor) tg.setHeaderColor('#07110d');
        if (tg.setBackgroundColor) tg.setBackgroundColor('#07110d');
        if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
      }
      await auth();
      await refresh();
      const deepLink = new URLSearchParams(window.location.search).get('screen');
      if (deepLink) S.screen = deepLink;
      render();
    } catch (error) {
      screenEl().innerHTML = `<div class="panel center" style="margin-top:80px">
        <h2>Не открылось</h2><p>${error.message}</p></div>`;
      backEl().hidden = true;
      tabbarEl().hidden = true;
    }
  }

  boot();
})();
