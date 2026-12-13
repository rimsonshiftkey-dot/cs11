/* Offline casino engine for the static (GitHub Pages) build.
 *
 * The paid version keeps the wallet on the server; this one keeps it in
 * localStorage so the page works with no backend at all. Same endpoints as
 * server/api.py, so the UI does not know which one it talks to.
 */
(() => {
  'use strict';

  const STORAGE = 'casino_demo_v1';
  const MINES = 3;
  const GRID = 25;
  const START_BALANCE = 1000;

  const LIMITS = {
    min_bet: 50,
    max_bet: 250000,
    bet_steps: [100, 250, 500, 1000, 2500, 5000],
    min_deposit: 500,
    min_withdraw: 1000,
    daily_bonus: 500,
    currency: 'VC',
    brand: '1WIN CASINO',
    promo: 'ZYLO',
    support: 'https://t.me/Rare_W1ns',
    requisites: 'Демо-режим: касса отключена.',
    wheel: [0, 0, 0, 1.2, 0, 1.5, 0, 2, 0, 5],
    dice: { under: 2.2, seven: 5.8, over: 2.2 },
    roulette: {
      red: 2, black: 2, even: 2, odd: 2, low: 2, high: 2,
      dozen1: 3, dozen2: 3, dozen3: 3, zero: 36,
    },
    slots_pairs: 1.3,
    slots_triples: { '🍒': 5, '🍋': 6, '🍊': 8, '🔔': 12, '⭐': 18, '7️⃣': 40, '💎': 100 },
  };

  const CONFIG = { brand: LIMITS.brand, support: LIMITS.support, promo: LIMITS.promo, invite: '' };
  const SYMBOLS = ['🍒', '🍋', '🍊', '🔔', '⭐', '7️⃣', '💎'];
  const WEIGHTS = [30, 25, 20, 12, 8, 4, 1];
  const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const rand = (limit) => Math.floor(Math.random() * limit);

  function blank() {
    return {
      balance: START_BALANCE,
      games: 0,
      wins: 0,
      total_win: 0,
      total_bet: 0,
      last_bonus: 0,
      promos: [],
      mines: null,
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE);
      if (!raw) return blank();
      const parsed = JSON.parse(raw);
      return Object.assign(blank(), parsed);
    } catch (error) {
      return blank();
    }
  }

  function save(state) {
    try {
      localStorage.setItem(STORAGE, JSON.stringify(state));
    } catch (error) {
      /* private mode: keep it in memory only */
    }
  }

  function userOf(state) {
    return {
      id: 0,
      name: 'Гость',
      lang: 'ru',
      balance: state.balance,
      verified: false,
      games: state.games,
      wins: state.wins,
      total_win: state.total_win,
      total_bet: state.total_bet,
    };
  }

  function minesMultiplier(opened) {
    let value = 1;
    for (let i = 0; i < opened; i += 1) value *= (GRID - i) / (GRID - MINES - i);
    return Math.round(value * 0.95 * 100) / 100;
  }

  function roundPayload(round) {
    const payload = {
      bet: round.bet,
      mines: MINES,
      opened: round.opened,
      multiplier: minesMultiplier(round.opened.length),
      next: minesMultiplier(round.opened.length + 1),
      payout: Math.floor(round.bet * minesMultiplier(round.opened.length)),
      dead: round.dead,
      cleared: round.opened.length >= GRID - MINES,
      states: GRID - MINES,
    };
    if (round.dead || payload.cleared) payload.mine_cells = round.mines;
    return payload;
  }

  function fail(message) {
    throw new Error(message);
  }

  function takeBet(state, amount) {
    if (!Number.isFinite(amount) || amount <= 0) fail('Нужна сумма числом');
    if (amount < LIMITS.min_bet) fail(`Минимальная ставка — ${LIMITS.min_bet}`);
    if (amount > LIMITS.max_bet) fail(`Максимальная ставка — ${LIMITS.max_bet}`);
    if (amount > state.balance) fail(`Недостаточно средств. На балансе ${state.balance}`);
    state.balance -= amount;
    state.total_bet += amount;
    state.games += 1;
  }

  function payWin(state, amount) {
    if (!amount) return;
    state.balance += amount;
    state.total_win += amount;
    state.wins += 1;
  }

  function settleRound(state) {
    if (!state.mines) return;
    const round = state.mines;
    if (round.opened.length) payWin(state, Math.floor(round.bet * minesMultiplier(round.opened.length)));
    else state.balance += round.bet;
    state.mines = null;
  }

  function slotSpin() {
    const total = WEIGHTS.reduce((sum, weight) => sum + weight, 0);
    const reel = () => {
      let point = rand(total);
      for (let i = 0; i < SYMBOLS.length; i += 1) {
        point -= WEIGHTS[i];
        if (point < 0) return SYMBOLS[i];
      }
      return SYMBOLS[SYMBOLS.length - 1];
    };
    return [reel(), reel(), reel()];
  }

  function slotMultiplier(reels) {
    const [a, b, c] = reels;
    if (a === b && b === c) return LIMITS.slots_triples[a] || 0;
    if (a === b || a === c || b === c) return LIMITS.slots_pairs;
    return 0;
  }

  function rouletteMatches(choice, number) {
    if (choice === 'zero') return number === 0;
    if (number === 0) return false;
    if (choice === 'red') return RED.has(number);
    if (choice === 'black') return !RED.has(number);
    if (choice === 'even') return number % 2 === 0;
    if (choice === 'odd') return number % 2 === 1;
    if (choice === 'low') return number <= 18;
    if (choice === 'high') return number >= 19;
    if (choice === 'dozen1') return number <= 12;
    if (choice === 'dozen2') return number >= 13 && number <= 24;
    if (choice === 'dozen3') return number >= 25;
    return false;
  }

  async function handle(path, body) {
    const state = load();
    const data = body || {};

    if (path === '/api/auth') {
      return { token: 'demo', user: userOf(state), limits: LIMITS, config: CONFIG };
    }

    if (path === '/api/state') {
      return { user: userOf(state), limits: LIMITS, config: CONFIG };
    }

    if (path === '/api/play') {
      const amount = Number(data.amount);
      if (!['slots', 'dice', 'roulette'].includes(data.game)) fail('Неизвестная игра');
      if (data.game === 'dice' && !(data.choice in LIMITS.dice)) fail('Выбери исход');
      if (data.game === 'roulette' && !(data.choice in LIMITS.roulette)) fail('Выбери сектор');
      takeBet(state, amount);

      if (data.game === 'slots') {
        const reels = slotSpin();
        const multiplier = slotMultiplier(reels);
        const payout = multiplier ? Math.floor(amount * multiplier) : 0;
        payWin(state, payout);
        save(state);
        return { game: 'slots', bet: amount, reels, multiplier, payout, balance: state.balance };
      }

      if (data.game === 'dice') {
        const first = rand(6) + 1;
        const second = rand(6) + 1;
        const total = first + second;
        const outcome = total < 7 ? 'under' : total === 7 ? 'seven' : 'over';
        const won = outcome === data.choice;
        const payout = won ? Math.floor(amount * LIMITS.dice[data.choice]) : 0;
        payWin(state, payout);
        save(state);
        return {
          game: 'dice', bet: amount, first, second, total, won,
          multiplier: LIMITS.dice[data.choice], payout, balance: state.balance,
        };
      }

      const number = rand(37);
      const color = number === 0 ? 'zero' : RED.has(number) ? 'red' : 'black';
      const won = rouletteMatches(data.choice, number);
      const payout = won ? amount * LIMITS.roulette[data.choice] : 0;
      payWin(state, payout);
      save(state);
      return {
        game: 'roulette', bet: amount, number, color, won,
        multiplier: LIMITS.roulette[data.choice], payout, balance: state.balance,
      };
    }

    if (path === '/api/wheel') {
      const amount = Number(data.amount);
      takeBet(state, amount);
      const index = rand(LIMITS.wheel.length);
      const multiplier = LIMITS.wheel[index];
      const payout = multiplier ? Math.floor(amount * multiplier) : 0;
      payWin(state, payout);
      save(state);
      return { game: 'wheel', bet: amount, index, multiplier, payout, balance: state.balance };
    }

    if (path === '/api/mines/start') {
      const amount = Number(data.amount);
      settleRound(state);
      takeBet(state, amount);
      const cells = [];
      while (cells.length < MINES) {
        const cell = rand(GRID);
        if (!cells.includes(cell)) cells.push(cell);
      }
      state.mines = { bet: amount, mines: cells, opened: [], dead: false };
      save(state);
      return { mines: roundPayload(state.mines), balance: state.balance };
    }

    if (path === '/api/mines/open') {
      if (!state.mines) fail('Раунд не найден');
      const round = state.mines;
      const cell = Number(data.cell);
      if (round.opened.includes(cell)) fail('Эта клетка уже открыта');
      if (round.dead) fail('Раунд окончен');

      const safe = !round.mines.includes(cell);
      let payoutResult = 0;
      if (!safe) {
        round.dead = true;
      } else {
        round.opened.push(cell);
        if (round.opened.length >= GRID - MINES) {
          payoutResult = Math.floor(round.bet * minesMultiplier(round.opened.length));
          payWin(state, payoutResult);
          state.mines = null;
        }
      }
      save(state);
      const payload = roundPayload(round);
      payload.safe = safe;
      payload.payout_result = payoutResult;
      payload.balance = state.balance;
      return { mines: payload };
    }

    if (path === '/api/mines/cash') {
      if (!state.mines) fail('Раунд не найден');
      if (!state.mines.opened.length) fail('Открой хотя бы одну клетку');
      const round = state.mines;
      const payout = Math.floor(round.bet * minesMultiplier(round.opened.length));
      const multiplier = minesMultiplier(round.opened.length);
      payWin(state, payout);
      state.mines = null;
      save(state);
      return { payout, multiplier, balance: state.balance };
    }

    if (path === '/api/bonus') {
      const now = Math.floor(Date.now() / 1000);
      const elapsed = now - (state.last_bonus || 0);
      const cooldown = 24 * 60 * 60;
      if (elapsed < cooldown) {
        return { claimed: false, amount: LIMITS.daily_bonus, remaining: cooldown - elapsed, balance: state.balance };
      }
      state.last_bonus = now;
      state.balance += LIMITS.daily_bonus;
      save(state);
      return { claimed: true, amount: LIMITS.daily_bonus, remaining: 0, balance: state.balance };
    }

    if (path === '/api/promo') {
      const code = String(data.code || '').trim().toUpperCase();
      if (code !== LIMITS.promo) return { status: 'notfound', amount: 0, message: '❌ Такого промокода нет.', balance: state.balance };
      if (state.promos.includes(code)) return { status: 'used', amount: 0, message: '❌ Ты уже активировал этот промокод.', balance: state.balance };
      state.promos.push(code);
      state.balance += 500;
      save(state);
      return { status: 'ok', amount: 500, message: '🎟 Промокод активирован: +500', balance: state.balance };
    }

    if (path === '/api/top') {
      return { players: [{ name: 'Ты', won: state.total_win }].filter((player) => player.won > 0) };
    }

    if (path === '/api/deposit' || path === '/api/withdraw') {
      fail('В демо-версии касса отключена — это витрина без денег.');
    }

    fail('Демо-режим не знает такой команды');
  }

  window.CasinoStatic = {
    handle,
    reset() {
      save(blank());
    },
    isDemo: true,
  };
})();
