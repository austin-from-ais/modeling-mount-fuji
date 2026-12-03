/* The whole model. No drawing in here. */
var Sim = (function () {
  var DAY = 360;        // ticks in one day
  var PACE = 2;         // distance walked per tick
  var PRICE = 4;        // base price of one rice or one firewood, in mon
  var START = 30;       // coins everyone starts with
  var KEEP = 3;         // what a villager tries to keep on hand of each good
  var HOLD = 8;         // the most of their own product a villager can carry
  var STALL_CAP = 10;   // the most of one good each stall will stock
  var STALL_KEEP = 2;   // what each merchant holds back to live on
  var WOOD = 4;         // firewood from one trip to the forest
  var STALLS = [{ x: 390, y: 312 }, { x: 450, y: 312 }, { x: 510, y: 312 }];

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function villager(role, x, y) {
    return {
      role: role, x: x, y: y, home: { x: x, y: y }, tx: x, ty: y,
      coins: START, rice: 3, wood: 3,
      state: 'rest', timer: Math.floor(rnd(0, 220)),
      hungry: false, cold: false
    };
  }

  /* The three merchants run the market together: one purse, one stockroom. */
  function share(s) {
    s.agents.forEach(function (a) {
      if (a.role !== 'merchant') return;
      a.coins = s.market.coins / 3; a.rice = s.market.rice / 3; a.wood = s.market.wood / 3;
    });
  }

  function record(s) {
    share(s);
    var sum = { farmer: 0, woodcutter: 0, merchant: 0 };
    var n = { farmer: 0, woodcutter: 0, merchant: 0 };
    var hungry = 0, cold = 0;
    s.agents.forEach(function (a) {
      if (a.role in sum) { sum[a.role] += a.coins; n[a.role]++; }
      if (a.hungry) hungry++;
      if (a.cold) cold++;
    });
    s.hungry = hungry; s.cold = cold;
    s.history.push({
      day: s.day,
      farmer: sum.farmer / n.farmer,
      woodcutter: sum.woodcutter / n.woodcutter,
      merchant: sum.merchant / n.merchant,
      hungry: hungry, cold: cold
    });
    if (s.history.length > 150) s.history.shift();
  }

  function create() {
    var a = [], i, m;
    for (i = 0; i < 6; i++) a.push(villager('farmer', 118 + i * 50, 484));
    for (i = 0; i < 6; i++) a.push(villager('woodcutter', 532 + i * 50, 484));
    for (i = 0; i < 3; i++) {
      m = villager('merchant', STALLS[i].x, STALLS[i].y);
      a.push(m);
    }
    var lord = villager('lord', 92, 486);
    lord.coins = 0; lord.rice = 6; lord.wood = 0;
    a.push(lord);
    var s = {
      tick: 0, day: 0, agents: a, lord: lord, history: [], hungry: 0, cold: 0,
      market: { coins: 3 * START, rice: 3 * STALL_CAP, wood: 3 * STALL_CAP }
    };
    record(s);
    return s;
  }

  function workSpot(role) {
    if (role === 'farmer') {
      var col = Math.floor(rnd(0, 4)), row = Math.floor(rnd(0, 3));
      return { x: 50 + col * 62 + 28 + rnd(-12, 12), y: 256 + row * 56 + 32 + rnd(-8, 8) };
    }
    return { x: rnd(655, 840), y: rnd(295, 420) };
  }

  function walk(a) {
    var dx = a.tx - a.x, dy = a.ty - a.y, d = Math.sqrt(dx * dx + dy * dy);
    if (d <= PACE) { a.x = a.tx; a.y = a.ty; return true; }
    a.x += dx / d * PACE; a.y += dy / d * PACE;
    return false;
  }

  function go(a, p, state) { a.tx = p.x; a.ty = p.y; a.state = state; }

  /* A harvest is claimed in order. One rule decides whose claim comes first. */
  function harvest(s, farmer, rules) {
    var grown = rules.harvest;                       // bales from this trip
    var owed = rules.due;                            // fixed, good year or bad
    var short = Math.max(0, KEEP - farmer.rice);     // what the household lacks
    var toLord, toFarmer;

    if (rules.first === 'lord') {
      // The lord's due comes off the top. The grower keeps what is left.
      toLord = Math.min(owed, grown);
      toFarmer = grown - toLord;
    } else {
      // The household is fed first. The lord is paid from what is left.
      toFarmer = Math.min(grown, short);
      toLord = Math.min(owed, grown - toFarmer);
      toFarmer = grown - toLord;
    }

    s.lord.rice += toLord;
    farmer.rice = Math.min(HOLD, farmer.rice + toFarmer);
  }

  /* One visit to the market: sell what you can spare, then buy what you lack. */
  function trade(s, a, rules) {
    var own = a.role === 'farmer' ? 'rice' : 'wood';
    var other = own === 'rice' ? 'wood' : 'rice';
    var paid = PRICE * (1 - rules.cut);      // what a merchant pays a producer
    var charged = PRICE * (1 + rules.cut);   // what a merchant charges a customer
    var mk = s.market;

    while (a[own] > KEEP && mk[own] < 3 * STALL_CAP && mk.coins >= paid - 1e-9) {
      a[own]--; mk[own]++; mk.coins -= paid; a.coins += paid;
    }
    while (a[other] < KEEP && a.coins >= charged - 1e-9 && mk[other] > 3 * STALL_KEEP) {
      a[other]++; mk[other]--; mk.coins += charged; a.coins -= charged;
    }
    share(s);
  }

  function endDay(s) {
    s.agents.forEach(function (a) {
      var from = a.role === 'merchant' ? s.market : a;
      if (from.rice >= 1) { from.rice--; a.hungry = false; } else { a.hungry = true; }
      if (a.role === 'lord') return;                 // the storehouse is never cold
      if (from.wood >= 1) { from.wood--; a.cold = false; } else { a.cold = true; }
    });
    // Merchants with coins to spare live better: every 30 mon above their starting
    // purse means one more rice and one more firewood used that day, up to three.
    var mk = s.market;
    var extra = Math.max(0, Math.min(3, Math.floor((mk.coins - 3 * START) / 30)));
    mk.rice -= Math.min(extra, Math.max(0, mk.rice - 3 * STALL_KEEP));
    mk.wood -= Math.min(extra, Math.max(0, mk.wood - 3 * STALL_KEEP));
    s.day++;
    record(s);
  }

  function step(s, rules) {
    s.agents.forEach(function (a) {
      if (a.role === 'merchant' || a.role === 'lord') return;
      if (a.state === 'rest') {
        if (--a.timer <= 0) go(a, workSpot(a.role), 'toWork');
      } else if (a.state === 'toWork') {
        if (walk(a)) { a.state = 'work'; a.timer = 50; }
      } else if (a.state === 'work') {
        if (--a.timer <= 0) {
          if (a.role === 'farmer') harvest(s, a, rules);
          else a.wood = Math.min(HOLD, a.wood + WOOD);
          if (a.role === 'woodcutter' && !rules.open) {
            go(a, a.home, 'toHome');
          } else {
            var st = STALLS[Math.floor(rnd(0, 3))];
            go(a, { x: st.x + rnd(-14, 14), y: 348 + rnd(0, 8) }, 'toMarket');
          }
        }
      } else if (a.state === 'toMarket') {
        if (walk(a)) { trade(s, a, rules); a.state = 'trade'; a.timer = 24; }
      } else if (a.state === 'trade') {
        if (--a.timer <= 0) go(a, a.home, 'toHome');
      } else if (a.state === 'toHome') {
        if (walk(a)) { a.state = 'rest'; a.timer = Math.floor(rnd(20, 40)); }
      }
    });
    s.tick++;
    if (s.tick % DAY === 0) endDay(s);
  }

  function run(s, rules, days) {
    for (var i = 0, n = days * DAY; i < n; i++) step(s, rules);
  }

  return {
    create: create, step: step, run: run, STALLS: STALLS, KEEP: KEEP, STALL_CAP: STALL_CAP,
    source: { harvest: harvest, trade: trade, endDay: endDay }
  };
})();
