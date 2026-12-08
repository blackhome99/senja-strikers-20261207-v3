'use strict';
// Senja Strikers v3 — 5v5 sunset soccer. Merapi FC (home, orange) vs Samudra FC (away, blue).
// A 2-minute derby at Stadion Senja: striped pitch, floodlights, crowd, ad boards, broadcast
// score bug, live stats and goal info. Runs in a browser (canvas 2D) and headless in Node
// (stub canvas) for testing. No network, no library.
(function () {
  var W = 1280, H = 720;
  var PITCH = { x: 40, y: 158, w: 1200, h: 478 };
  var MATCH_SECONDS = 120;
  var GOAL_HALF = 62; // goal mouth half-height
  var FINAL_MINUTES = 30; // last 30 seconds: MENIT AKHIR

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function dist(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }
  function angleTo(ax, ay, bx, by) { return Math.atan2(by - ay, bx - ax); }

  var HOME = { name: 'MERAPI FC', short: 'MERAPI', shirt: '#e8590c', shirtDark: '#c2410c', shorts: '#26221f', trim: '#ffd43b', gk: '#facc15' };
  var AWAY = { name: 'SAMUDRA FC', short: 'SAMUDRA', shirt: '#1971c2', shirtDark: '#125a9c', shorts: '#f1f3f5', trim: '#ffffff', gk: '#e64980' };
  var SKINS = ['#f2c89b', '#e8b07d', '#d99a5b', '#c98a4b'];

  function makePlayers(team, isHome) {
    // [number, name, role, homeX, homeY]
    var defs = isHome ? [
      [1, 'B. WIRA', 'GK', 78, 397], [4, 'D. ARYA', 'DF', 305, 285], [3, 'S. BIMA', 'DF', 305, 512],
      [8, 'J. KALA', 'MF', 520, 397], [9, 'R. ADIT', 'FW', 605, 397],
    ] : [
      [1, 'T. NARA', 'GK', 1202, 397], [5, 'L. BARA', 'DF', 975, 285], [2, 'K. DARA', 'DF', 975, 512],
      [7, 'M. ORY', 'MF', 760, 397], [10, 'F. LAUT', 'FW', 675, 397],
    ];
    return defs.map(function (d, i) {
      return {
        team: team, num: d[0], name: d[1], role: d[2],
        homeX: d[3], homeY: d[4], x: d[3], y: d[4],
        vx: 0, vy: 0, face: isHome ? 0 : Math.PI, skin: SKINS[i % SKINS.length],
        speed: d[2] === 'FW' ? 178 : d[2] === 'MF' ? 172 : d[2] === 'DF' ? 168 : 150,
        hasBall: false, kickCd: 0,
      };
    });
  }

  function createGame(opts) {
    opts = opts || {};
    var rng = mulberry32(opts.seed || 3);
    var home = makePlayers('home', true);
    var away = makePlayers('away', false);
    var all = home.concat(away);
    var g = {
      W: W, H: H, PITCH: PITCH,
      phase: 'kickoff', // kickoff | play | goal | fulltime | paused
      phaseT: 0, clock: MATCH_SECONDS, clockShown: MATCH_SECONDS,
      score: { home: 0, away: 0 },
      ball: { x: 640, y: 397, vx: 0, vy: 0, owner: null, free: false, lastTouch: 'home' },
      players: all, home: home, away: away,
      controlled: home[4],
      stats: { shots: { home: 0, away: 0 }, onTarget: { home: 0, away: 0 }, poss: { home: 0, away: 0 }, goals: [] },
      banner: null, // {kind, text, sub, t}
      goalInfo: null, // {scorer, team, time}
      confetti: [],
      aim: null, // {x, y}
      finalShown: false,
      auto: !!opts.auto,
      input: { keys: {}, mouseX: 0, mouseY: 0, click: null },
      crowd: null,
      over: false,
    };

    // Precompute the crowd once (seeded): many small distinct spectators in the stands.
    (function buildCrowd() {
      var crowd = [];
      var palette = ['#f8f9fa', '#ffd43b', '#ff6b6b', '#69b7ff', '#b197fc', '#63e6be', '#ffa94d', '#e599f7', '#99e9f2', '#ffe066'];
      for (var row = 0; row < 3; row++) {
        for (var i = 0; i < 150; i++) {
          crowd.push({ x: 48 + rng() * 1184, y: 100 + row * 13 + rng() * 7, c: palette[(rng() * palette.length) | 0], r: 2.5 + rng() * 2.5 });
        }
      }
      g.crowd = crowd;
    })();

    function teamOf(p) { return p.team === 'home' ? home : away; }
    function oppOf(p) { return p.team === 'home' ? away : home; }
    function goalX(team) { return team === 'home' ? PITCH.x + PITCH.w : PITCH.x; } // goal the team attacks
    function ownGoalX(team) { return team === 'home' ? PITCH.x : PITCH.x + PITCH.w; }
    function goalCenterY() { return PITCH.y + PITCH.h / 2; }

    function resetPositions(kickoffTeam) {
      all.forEach(function (p) { p.x = p.homeX; p.y = p.homeY; p.vx = 0; p.vy = 0; p.hasBall = false; });
      g.ball.x = 640; g.ball.y = 397; g.ball.vx = 0; g.ball.vy = 0; g.ball.free = false;
      var fw = kickoffTeam === 'home' ? home[4] : away[4];
      fw.x = 640; fw.y = 397; fw.hasBall = true; g.ball.owner = fw; g.ball.lastTouch = kickoffTeam;
      g.controlled = kickoffTeam === 'home' ? home[4] : away[4];
      g.confetti = []; g.aim = null;
    }

    function startKickoff(team) {
      resetPositions(team);
      g.phase = 'kickoff'; g.phaseT = 0;
      g.banner = { kind: 'kickoff', text: 'KICK OFF', sub: team === 'home' ? 'MERAPI FC memulai laga' : 'SAMUDRA FC memulai laga', t: 0 };
    }

    function celebrate(scorer) {
      var team = scorer.team;
      var time = fmtClock();
      g.score[team]++;
      g.goalInfo = { scorer: scorer.name + '  #' + scorer.num, team: team, time: time };
      g.stats.goals.push({ team: team, scorer: scorer.name, num: scorer.num, time: time });
      g.phase = 'goal'; g.phaseT = 0;
      g.banner = {
        kind: 'goal', text: 'GOOOL!', sub: (team === 'home' ? 'MERAPI FC' : 'SAMUDRA FC') + '  •  ' + scorer.name + ' #' + scorer.num + '  •  ' + time, t: 0,
      };
      g.confetti = [];
      for (var i = 0; i < 170; i++) {
        g.confetti.push({ x: rng() * W, y: rng() * 200, vx: (rng() - 0.5) * 60, vy: 40 + rng() * 90, c: ['#ffd43b', '#ff6b6b', '#69b7ff', '#63e6be', '#f8f9fa', '#ffa94d'][(rng() * 6) | 0], s: 3 + rng() * 5, rot: rng() * 6.28 });
      }
    }

    function fmtClock() {
      var s = Math.max(0, Math.ceil(g.clock));
      var m = Math.floor(s / 60), ss = s % 60;
      return (m < 10 ? '0' + m : '' + m) + ':' + (ss < 10 ? '0' + ss : '' + ss);
    }
    function halfLabel() { return g.clock > 60 ? 'BABAK 1' : 'BABAK 2'; }
    function fmtPoss() {
      var h = g.stats.poss.home, a = g.stats.poss.away, t = h + a;
      if (t < 1) return '50%-50%';
      return Math.round((h / t) * 100) + '%-' + Math.round((a / t) * 100) + '%';
    }

    function shoot(p, tx, ty) {
      var ang = angleTo(p.x, p.y, tx, ty) + (rng() - 0.5) * 0.10;
      var sp = 580;
      g.ball.vx = Math.cos(ang) * sp; g.ball.vy = Math.sin(ang) * sp;
      g.ball.owner = null; g.ball.free = true; g.ball.lastTouch = p.team; g.ball.shot = true; g.ball.saveTried = false;
      p.hasBall = false;
      g.stats.shots[p.team]++;
      g.stats.onTarget[p.team]++;
    }

    function passBall(p) {
      var mates = teamOf(p).filter(function (m) { return m !== p; });
      var best = null, bestScore = -1;
      mates.forEach(function (m) {
        var ahead = (p.team === 'home' ? m.x - p.x : p.x - m.x); // forward progress
        var open = 1e9;
        oppOf(p).forEach(function (o) { open = Math.min(open, dist(m.x, m.y, o.x, o.y)); });
        var score = ahead * 0.9 + Math.min(open, 220) * 0.8 + (m.role === 'FW' ? 60 : m.role === 'MF' ? 30 : 0);
        if (score > bestScore) { bestScore = score; best = m; }
      });
      if (!best) return;
      var ang = angleTo(p.x, p.y, best.x, best.y);
      var d = dist(p.x, p.y, best.x, best.y);
      var sp = clamp(d * 2.2, 260, 430);
      g.ball.vx = Math.cos(ang) * sp; g.ball.vy = Math.sin(ang) * sp;
      g.ball.owner = null; g.ball.free = true; g.ball.lastTouch = p.team; g.ball.shot = false;
      p.hasBall = false;
    }

    function movePlayer(p, tx, ty, dt, mult) {
      var d = dist(p.x, p.y, tx, ty);
      if (d < 4) { p.vx = 0; p.vy = 0; return; }
      var sp = p.speed * (mult || 1) * (p.hasBall ? 0.86 : 1);
      var vx = ((tx - p.x) / d) * sp, vy = ((ty - p.y) / d) * sp;
      p.x = clamp(p.x + vx * dt, PITCH.x + 14, PITCH.x + PITCH.w - 14);
      p.y = clamp(p.y + vy * dt, PITCH.y + 14, PITCH.y + PITCH.h - 14);
      p.vx = vx; p.vy = vy;
      if (Math.abs(vx) > 4 || Math.abs(vy) > 4) p.face = Math.atan2(vy, vx);
    }

    function nearestOpp(p) {
      var best = null, bd = 1e9;
      oppOf(p).forEach(function (o) { var d = dist(p.x, p.y, o.x, o.y); if (d < bd) { bd = d; best = o; } });
      return { p: best, d: bd };
    }

    function aiCarrier(p, dt) {
      var gx = goalX(p.team), gy = goalCenterY();
      var dGoal = dist(p.x, p.y, gx, gy);
      var near = nearestOpp(p);
      // Shoot when close to goal.
      if (dGoal < 280) {
        var farPost = gy + (p.y > gy ? -GOAL_HALF + 14 : GOAL_HALF - 14);
        shoot(p, gx, farPost);
        return;
      }
      // Pass when pressed hard and a mate is open.
      if (near.d < 46 && rng() < 0.55) { passBall(p); return; }
      // Dribble toward goal, veering away from the nearest defender.
      var tx = gx, ty = gy;
      if (near.p && near.d < 90) {
        var away = angleTo(near.p.x, near.p.y, p.x, p.y);
        tx = p.x + Math.cos(away) * 60 + (p.team === 'home' ? 90 : -90);
        ty = p.y + Math.sin(away) * 60;
      }
      movePlayer(p, clamp(tx, PITCH.x + 20, PITCH.x + PITCH.w - 20), clamp(ty, PITCH.y + 20, PITCH.y + PITCH.h - 20), dt, 1);
    }

    function aiSupport(p, dt) {
      var carrier = g.ball.owner;
      var mult = g.clock <= FINAL_MINUTES ? 1.08 : 1;
      if (!carrier || carrier.team !== p.team) {
        // No ball: hold formation, drift toward the ball a little.
        var hx = p.homeX, hy = p.homeY;
        if (carrier) { hx += (carrier.x - hx) * 0.25; hy += (carrier.y - hy) * 0.25; }
        movePlayer(p, hx, hy, dt, 0.85 * mult);
        return;
      }
      if (p.role === 'GK') return; // GK handled separately
      // Attacking support: push forward into open space.
      var fwd = p.team === 'home' ? 150 : -150;
      var tx = clamp(carrier.x + fwd * 0.7 + (p.num % 2 === 0 ? -70 : 70), PITCH.x + 30, PITCH.x + PITCH.w - 30);
      var ty = clamp(p.homeY + (carrier.y - p.homeY) * 0.35, PITCH.y + 30, PITCH.y + PITCH.h - 30);
      movePlayer(p, tx, ty, dt, 0.95 * mult);
    }

    function aiDefend(p, dt) {
      var carrier = g.ball.owner;
      var mult = g.clock <= FINAL_MINUTES ? 1.08 : 1;
      if (p.role === 'GK') {
        // Goalkeeper: hold the shot interception line between ball and goal centre.
        var gx = ownGoalX(p.team), gy = goalCenterY();
        var bx = g.ball.x, by = g.ball.y;
        var t = clamp(((bx - gx) / (goalX(p.team) - gx)) || 0, 0, 1);
        var tx = gx + (p.team === 'home' ? 26 : -26);
        var ty = clamp(gy + (by - gy) * 0.28, gy - 58, gy + 58);
        if (g.ball.free && Math.abs(g.ball.vx) > 300) {
          // Ball flying at goal: rush the interception point.
          var ix = gx + (p.team === 'home' ? 30 : -30);
          var iy = clamp(by + g.ball.vy * 0.12, gy - 70, gy + 70);
          movePlayer(p, ix, iy, dt, 1.25 * mult);
        } else {
          movePlayer(p, tx, ty, dt, 0.9 * mult);
        }
        return;
      }
      if (!carrier || carrier.team === p.team) {
        movePlayer(p, p.homeX, p.homeY, dt, 0.85 * mult);
        return;
      }
      // Two nearest defenders press: cut the lane between carrier and our goal.
      var defs = teamOf(p).filter(function (m) { return m.role !== 'GK'; });
      var sorted = defs.slice().sort(function (a, b) { return dist(a.x, a.y, carrier.x, carrier.y) - dist(b.x, b.y, carrier.x, carrier.y); });
      var pressers = sorted.slice(0, 2);
      if (pressers.indexOf(p) >= 0) {
        var ogx = ownGoalX(p.team), ogy = goalCenterY();
        var mx = carrier.x + (ogx - carrier.x) * 0.35, my = carrier.y + (ogy - carrier.y) * 0.35;
        movePlayer(p, mx, my, dt, 1.05 * mult);
      } else {
        movePlayer(p, p.homeX + (carrier.x - p.homeX) * 0.2, p.homeY, dt, 0.85 * mult);
      }
    }

    function humanControl(dt) {
      var p = g.controlled;
      if (!p || p.team !== 'home') return;
      if (g.auto) return; // autopilot: the AI loop below drives this player like any other
      var k = g.input.keys;
      var dx = 0, dy = 0;
      if (k['a'] || k['arrowleft']) dx -= 1;
      if (k['d'] || k['arrowright']) dx += 1;
      if (k['w'] || k['arrowup']) dy -= 1;
      if (k['s'] || k['arrowdown']) dy += 1;
      var sprint = (k['shift']) ? 1.35 : 1;
      if (dx || dy) {
        var len = Math.sqrt(dx * dx + dy * dy);
        var sp = p.speed * sprint * (p.hasBall ? 0.86 : 1);
        p.x = clamp(p.x + (dx / len) * sp * dt, PITCH.x + 14, PITCH.x + PITCH.w - 14);
        p.y = clamp(p.y + (dy / len) * sp * dt, PITCH.y + 14, PITCH.y + PITCH.h - 14);
        p.face = Math.atan2(dy, dx);
      }
      if (p.hasBall) {
        if (k[' ']) { passBall(p); k[' '] = false; }
        else if (k['x']) {
          var gx = goalX('home'), gy = goalCenterY();
          var farPost = gy + (p.y > gy ? -GOAL_HALF + 14 : GOAL_HALF - 14);
          shoot(p, gx, farPost);
          k['x'] = false;
        } else if (g.input.click) {
          var c = g.input.click; g.input.click = null;
          shoot(p, c.x, c.y);
        }
      }
      if (g.input.click) g.input.click = null;
    }

    function updateBall(dt) {
      var b = g.ball;
      if (b.owner) {
        b.x = b.owner.x + Math.cos(b.owner.face) * 13;
        b.y = b.owner.y + Math.sin(b.owner.face) * 13 + 4;
        b.vx = 0; b.vy = 0;
        return;
      }
      if (!b.free) return;
      b.x += b.vx * dt; b.y += b.vy * dt;
      b.vx *= (1 - 0.6 * dt); b.vy *= (1 - 0.6 * dt);
      var sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      // Goal? Ball crosses a goal line inside the mouth.
      var cy = goalCenterY();
      // Left goal is Merapi's goal: a ball in it is scored by Samudra. Right goal is
      // Samudra's goal: a ball in it is scored by Merapi (own goals credit the attackers).
      if (b.x <= PITCH.x && Math.abs(b.y - cy) < GOAL_HALF && b.vx < 0) { celebrate(lastScorer('away')); return; }
      if (b.x >= PITCH.x + PITCH.w && Math.abs(b.y - cy) < GOAL_HALF && b.vx > 0) { celebrate(lastScorer('home')); return; }
      // Walls: bounce off the pitch edges (arena boards), except the goal mouths.
      if (b.x < PITCH.x + 6) { if (Math.abs(b.y - cy) >= GOAL_HALF) { b.x = PITCH.x + 6; b.vx = Math.abs(b.vx) * 0.55; } }
      if (b.x > PITCH.x + PITCH.w - 6) { if (Math.abs(b.y - cy) >= GOAL_HALF) { b.x = PITCH.x + PITCH.w - 6; b.vx = -Math.abs(b.vx) * 0.55; } }
      if (b.y < PITCH.y + 6) { b.y = PITCH.y + 6; b.vy = Math.abs(b.vy) * 0.55; }
      if (b.y > PITCH.y + PITCH.h - 6) { b.y = PITCH.y + PITCH.h - 6; b.vy = -Math.abs(b.vy) * 0.55; }
      if (sp < 24) { b.free = false; b.vx = 0; b.vy = 0; b.shot = false; }
      // Pickups: nearest player within 15px takes a slow ball; a shot on goal can only
      // be stopped by a goalkeeper save (a parry), never caught.
      var best = null, bd = 1e9;
      all.forEach(function (p) { var d = dist(p.x, p.y, b.x, b.y); if (d < bd) { bd = d; best = p; } });
      if (best && bd < 15) {
        // One save attempt per shot: the keeper either parries it or it goes in.
        if (b.shot && sp > 380 && best.role === 'GK' && !b.saveTried) {
          b.saveTried = true;
          if (rng() < 0.58) {
            var ang = angleTo(b.x, b.y, best.x, best.y) + (rng() - 0.5) * 0.9;
            b.vx = Math.cos(ang) * 300; b.vy = Math.sin(ang) * 300;
            b.lastTouch = best.team; b.shot = false;
            return;
          }
        }
        if (!b.shot && sp < 420) {
          best.hasBall = true; b.owner = best; b.free = false; b.lastTouch = best.team;
          if (best.team === 'home') g.controlled = best;
        }
      }
    }
    function lastScorer(team) {
      // The scorer is the player of `team` nearest the ball when it crossed the line.
      var best = null, bd = 1e9;
      teamOf({ team: team }).forEach(function (p) { var d = dist(p.x, p.y, g.ball.x, g.ball.y); if (d < bd) { bd = d; best = p; } });
      return best || teamOf({ team: team })[4];
    }

    function update(dt) {
      if (g.phase === 'paused') return;
      g.phaseT += dt;
      if (g.banner) g.banner.t += dt;
      g.confetti.forEach(function (c) { c.x += c.vx * dt; c.y += c.vy * dt; c.rot += dt * 3; });
      g.confetti = g.confetti.filter(function (c) { return c.y < 420; });

      if (g.phase === 'kickoff') {
        if (g.phaseT > 1.1) { g.phase = 'play'; g.banner = null; }
        return;
      }
      if (g.phase === 'goal') {
        if (g.phaseT > 2.6) startKickoff(g.score.home + g.score.away > 0 && g.ball.lastTouch === 'home' ? 'away' : 'home');
        return;
      }
      if (g.phase === 'fulltime') return;
      if (g.phase !== 'play') return;

      g.clock -= dt;
      g.clockShown = Math.max(0, Math.ceil(g.clock));
      if (g.clock <= FINAL_MINUTES && !g.finalShown) {
        g.finalShown = true;
        var need = g.score.home <= g.score.away;
        g.banner = { kind: 'final', text: 'MENIT AKHIR', sub: need ? 'BUTUH GOL  •  kecepatan +8%' : 'TAHAN SKOR  •  kecepatan +8%', t: 0 };
      }
      if (g.clock <= 0) {
        g.clock = 0; g.phase = 'fulltime'; g.phaseT = 0;
        var res = g.score.home > g.score.away ? 'MERAPI FC MENANG!' : g.score.home < g.score.away ? 'SAMUDRA FC MENANG!' : 'IMBANG!';
        g.banner = { kind: 'fulltime', text: 'FULL TIME', sub: 'MERAPI ' + g.score.home + ' - ' + g.score.away + ' SAMUDRA   •   ' + res, t: 0 };
        g.over = true;
        return;
      }

      // Possession clock.
      if (g.ball.owner) g.stats.poss[g.ball.owner.team] += dt;

      // Control: human (or autopilot) drives the Merapi ball carrier / nearest player.
      if (!g.ball.owner || g.ball.owner.team === 'home') {
        if (!g.ball.owner) {
          var near = null, nd = 1e9;
          home.forEach(function (p) { if (p.role === 'GK') return; var d = dist(p.x, p.y, g.ball.x, g.ball.y); if (d < nd) { nd = d; near = p; } });
          if (near) g.controlled = near;
        } else g.controlled = g.ball.owner;
      }
      humanControl(dt);

      // AI for everyone else.
      all.forEach(function (p) {
        if (p === g.controlled && p.team === 'home' && !g.auto) return;
        if (p.hasBall) aiCarrier(p, dt);
        else if (p.team === (g.ball.owner ? g.ball.owner.team : g.ball.lastTouch)) aiSupport(p, dt);
        else aiDefend(p, dt);
      });

      // Tackles: a defender very close to the carrier can win it.
      var carrier = g.ball.owner;
      if (carrier) {
        var tackler = null, td = 1e9;
        oppOf(carrier).forEach(function (o) { var d = dist(o.x, o.y, carrier.x, carrier.y); if (d < td) { td = d; tackler = o; } });
        if (tackler && td < 17 && rng() < dt * 1.8) {
          carrier.hasBall = false; g.ball.owner = null; g.ball.free = true; g.ball.shot = false;
          g.ball.vx = (rng() - 0.5) * 160; g.ball.vy = (rng() - 0.5) * 160;
          tackler.hasBall = false;
        }
      }

      updateBall(dt);
      if (g.phase === 'play') {
        // Aim line for the human player with the ball (mouse position).
        var c = g.controlled;
        if (c && c.hasBall && !g.auto && g.input.mouseX) g.aim = { x: g.input.mouseX, y: g.input.mouseY };
        else g.aim = null;
      }
    }

    function snapshot() {
      return {
        phase: g.phase, clock: fmtClock(), clockSeconds: Math.max(0, Math.ceil(g.clock)), half: halfLabel(),
        score: { home: g.score.home, away: g.score.away },
        ball: { x: Math.round(g.ball.x), y: Math.round(g.ball.y), owner: g.ball.owner ? g.ball.owner.num + ':' + g.ball.owner.team : null },
        players: all.map(function (p) {
          return { team: p.team, num: p.num, name: p.name, role: p.role, x: Math.round(p.x), y: Math.round(p.y), face: Math.round(p.face * 100) / 100, hasBall: p.hasBall };
        }),
        stats: { shots: { home: g.stats.shots.home, away: g.stats.shots.away }, onTarget: { home: g.stats.onTarget.home, away: g.stats.onTarget.away }, poss: fmtPoss(), goals: g.stats.goals.slice() },
        banner: g.banner ? { kind: g.banner.kind, text: g.banner.text, sub: g.banner.sub } : null,
        goalInfo: g.goalInfo,
        confetti: g.confetti.slice(0, 170).map(function (c) { return { x: Math.round(c.x), y: Math.round(c.y), c: c.c, s: Math.round(c.s), rot: Math.round(c.rot * 100) / 100 }; }),
        aim: g.aim, finalMinutes: g.clock <= FINAL_MINUTES, over: g.over,
      };
    }

    // ------------------------------------------------------------ rendering
    function rr(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
    function text(ctx, s, x, y, font, color, align) {
      ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(s, x, y);
    }

    function render(ctx) {
      // Sky: sunset gradient (purple -> pink -> orange) with the sun low on the horizon.
      var sky = ctx.createLinearGradient(0, 0, 0, 140);
      sky.addColorStop(0, '#2b1055'); sky.addColorStop(0.45, '#7597de'); sky.addColorStop(0.75, '#ff7e5f'); sky.addColorStop(1, '#feb47b');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, 140);
      // Sun.
      var sun = ctx.createRadialGradient(1060, 78, 4, 1060, 78, 90);
      sun.addColorStop(0, 'rgba(255, 236, 170, 0.95)'); sun.addColorStop(0.35, 'rgba(255, 190, 90, 0.55)'); sun.addColorStop(1, 'rgba(255, 160, 60, 0)');
      ctx.fillStyle = sun; ctx.fillRect(950, 0, 220, 140);
      ctx.fillStyle = '#ffdf8e'; ctx.beginPath(); ctx.arc(1060, 78, 26, 0, Math.PI * 2); ctx.fill();
      // Floodlight poles + glow.
      [[70, 8], [1210, 8]].forEach(function (pt) {
        ctx.strokeStyle = '#1c2433'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(pt[0], 140); ctx.lineTo(pt[0], pt[1] + 14); ctx.stroke();
        ctx.fillStyle = '#f8f9fa'; ctx.fillRect(pt[0] - 16, pt[1], 32, 12);
        var glow = ctx.createRadialGradient(pt[0], pt[1] + 18, 2, pt[0], pt[1] + 18, 120);
        glow.addColorStop(0, 'rgba(255, 244, 200, 0.5)'); glow.addColorStop(1, 'rgba(255, 244, 200, 0)');
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(pt[0], pt[1] + 18, 120, 0, Math.PI * 2); ctx.fill();
      });
      // Stands + crowd: many small distinct spectators.
      ctx.fillStyle = '#232a3a'; ctx.fillRect(0, 96, W, 44);
      g.crowd.forEach(function (s) {
        ctx.fillStyle = s.c;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
        ctx.fillRect(s.x - s.r, s.y + s.r * 0.6, s.r * 2, s.r * 2.2);
      });
      // Ad boards (top).
      drawBoards(ctx, 140);
      // Pitch: striped mowing bands, natural greens.
      for (var i = 0; i < 8; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#3d9b4f' : '#358a45';
        ctx.fillRect(PITCH.x + (i * PITCH.w) / 8, PITCH.y, PITCH.w / 8 + 1, PITCH.h);
      }
      // Subtle mowing texture: faint horizontal bands.
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      for (var yy = PITCH.y; yy < PITCH.y + PITCH.h; yy += 16) ctx.fillRect(PITCH.x, yy, PITCH.w, 4);
      // White painted lines.
      ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = 3;
      ctx.strokeRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);
      ctx.beginPath(); ctx.moveTo(640, PITCH.y); ctx.lineTo(640, PITCH.y + PITCH.h); ctx.stroke();
      ctx.beginPath(); ctx.arc(640, PITCH.y + PITCH.h / 2, 62, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath(); ctx.arc(640, PITCH.y + PITCH.h / 2, 4, 0, Math.PI * 2); ctx.fill();
      // Penalty boxes + spots + corner arcs.
      ctx.strokeRect(PITCH.x, PITCH.y + PITCH.h / 2 - 105, 120, 210);
      ctx.strokeRect(PITCH.x + PITCH.w - 120, PITCH.y + PITCH.h / 2 - 105, 120, 210);
      ctx.strokeRect(PITCH.x, PITCH.y + PITCH.h / 2 - 62, 52, 124);
      ctx.strokeRect(PITCH.x + PITCH.w - 52, PITCH.y + PITCH.h / 2 - 62, 52, 124);
      [[PITCH.x + 84, PITCH.y + PITCH.h / 2], [PITCH.x + PITCH.w - 84, PITCH.y + PITCH.h / 2]].forEach(function (pt) {
        ctx.beginPath(); ctx.arc(pt[0], pt[1], 4, 0, Math.PI * 2); ctx.fill();
      });
      [[PITCH.x, PITCH.y], [PITCH.x + PITCH.w, PITCH.y], [PITCH.x, PITCH.y + PITCH.h], [PITCH.x + PITCH.w, PITCH.y + PITCH.h]].forEach(function (pt, idx) {
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 14, idx === 0 ? 0 : idx === 1 ? Math.PI / 2 : idx === 2 ? -Math.PI / 2 : Math.PI, idx === 0 ? Math.PI / 2 : idx === 1 ? Math.PI : idx === 2 ? 0 : -Math.PI / 2);
        ctx.stroke();
      });
      // Goals: white frames with nets.
      drawGoal(ctx, PITCH.x, true);
      drawGoal(ctx, PITCH.x + PITCH.w, false);
      // Aim line (human shooting to mouse).
      if (g.aim && g.controlled && g.controlled.hasBall) {
        ctx.strokeStyle = 'rgba(255, 212, 59, 0.9)'; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
        ctx.beginPath(); ctx.moveTo(g.controlled.x, g.controlled.y); ctx.lineTo(g.aim.x, g.aim.y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = '#ffd43b'; ctx.beginPath(); ctx.arc(g.aim.x, g.aim.y, 10, 0, Math.PI * 2); ctx.stroke();
      }
      // Ball shadow + ball.
      drawShadow(ctx, g.ball.x + 6, g.ball.y + 8, 9);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(g.ball.x, g.ball.y, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#212529'; ctx.beginPath(); ctx.arc(g.ball.x - 1, g.ball.y - 1, 2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(g.ball.x, g.ball.y, 6, 0, Math.PI * 2); ctx.stroke();
      // Players.
      all.forEach(function (p) { drawPlayer(ctx, p); });
      // Confetti.
      g.confetti.forEach(function (c) {
        ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot);
        ctx.fillStyle = c.c; ctx.fillRect(-c.s / 2, -c.s / 4, c.s, c.s / 2);
        ctx.restore();
      });
      // Ad boards (bottom) + bottom info bar.
      drawBoards(ctx, 636);
      drawInfoBar(ctx);
      // Score bug (broadcast bar, top).
      drawScoreBug(ctx);
      // Banners.
      if (g.banner) drawBanner(ctx, g.banner);
    }

    function drawBoards(ctx, y) {
      var boards = [
        ['make.fun', '#0b7285'], ['SENJA STRIKERS', '#e8590c'], ['MERAPI FC', '#c92a2a'],
        ['SAMUDRA FC', '#1971c2'], ['DERBY SENJA', '#5f3dc4'], ['STADION SENJA', '#2b8a3e'],
      ];
      var bw = W / boards.length;
      boards.forEach(function (b, i) {
        ctx.fillStyle = b[1]; ctx.fillRect(i * bw, y, bw, 18);
        ctx.fillStyle = '#ffffff';
        text(ctx, b[0], i * bw + bw / 2, y + 9, 'bold 11px sans-serif', '#ffffff');
      });
    }

    function drawGoal(ctx, x, left) {
      var cy = goalCenterY();
      ctx.strokeStyle = '#f8f9fa'; ctx.lineWidth = 4;
      ctx.beginPath();
      if (left) { ctx.moveTo(x, cy - GOAL_HALF); ctx.lineTo(x - 16, cy - GOAL_HALF); ctx.lineTo(x - 16, cy + GOAL_HALF); ctx.lineTo(x, cy + GOAL_HALF); }
      else { ctx.moveTo(x, cy - GOAL_HALF); ctx.lineTo(x + 16, cy - GOAL_HALF); ctx.lineTo(x + 16, cy + GOAL_HALF); ctx.lineTo(x, cy + GOAL_HALF); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
      for (var i = 1; i < 5; i++) {
        var gy = cy - GOAL_HALF + (i * GOAL_HALF * 2) / 5;
        ctx.beginPath(); ctx.moveTo(left ? x - 16 : x, gy); ctx.lineTo(left ? x : x + 16, gy); ctx.stroke();
      }
    }

    function drawShadow(ctx, x, y, r) {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.45, 0, 0, Math.PI * 2); ctx.fill();
    }

    function drawPlayer(ctx, p) {
      var T = p.team === 'home' ? HOME : AWAY;
      var isGK = p.role === 'GK';
      var shirt = isGK ? T.gk : T.shirt;
      // Long soft shadow (low sun from the right).
      drawShadow(ctx, p.x - 7, p.y + 15, 13);
      // Legs + boots.
      ctx.strokeStyle = '#1c1c1c'; ctx.lineWidth = 3;
      var run = (Math.abs(p.vx) + Math.abs(p.vy)) > 30 ? Math.sin(g.phaseT * 14 + p.num) * 4 : 0;
      ctx.beginPath(); ctx.moveTo(p.x - 3, p.y + 6); ctx.lineTo(p.x - 4 + run, p.y + 14); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.x + 3, p.y + 6); ctx.lineTo(p.x + 4 - run, p.y + 14); ctx.stroke();
      // Shorts.
      ctx.fillStyle = isGK ? '#343a40' : T.shorts;
      rr(ctx, p.x - 7, p.y + 2, 14, 7, 2); ctx.fill();
      // Shirt with number.
      ctx.fillStyle = shirt;
      rr(ctx, p.x - 9, p.y - 12, 18, 15, 4); ctx.fill();
      ctx.fillStyle = '#ffffff';
      text(ctx, String(p.num), p.x, p.y - 4, 'bold 10px sans-serif', '#ffffff');
      // Arms.
      ctx.strokeStyle = shirt; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(p.x - 9, p.y - 9); ctx.lineTo(p.x - 13, p.y - 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.x + 9, p.y - 9); ctx.lineTo(p.x + 13, p.y - 2); ctx.stroke();
      // Head.
      ctx.fillStyle = p.skin; ctx.beginPath(); ctx.arc(p.x, p.y - 17, 5.5, 0, Math.PI * 2); ctx.fill();
      // Name + number above the ball carrier and nearby players.
      var showName = p.hasBall || dist(p.x, p.y, g.ball.x, g.ball.y) < 120;
      if (showName) {
        var label = p.name + '  #' + p.num;
        ctx.font = 'bold 11px sans-serif';
        var tw = ctx.measureText(label).width + 10;
        ctx.fillStyle = 'rgba(10, 14, 24, 0.78)';
        rr(ctx, p.x - tw / 2, p.y - 44, tw, 15, 4); ctx.fill();
        text(ctx, label, p.x, p.y - 36, 'bold 11px sans-serif', '#ffffff');
      }
      // Ball carrier ring.
      if (p.hasBall) {
        ctx.strokeStyle = '#ffd43b'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p.x, p.y - 2, 19, 0, Math.PI * 2); ctx.stroke();
      }
    }

    function drawScoreBug(ctx) {
      // Broadcast bar: competition left, score bug centre, venue right.
      ctx.fillStyle = 'rgba(8, 12, 22, 0.88)';
      ctx.fillRect(0, 0, W, 36);
      text(ctx, 'make.fun  •  BEST SOCCER GAME', 16, 18, 'bold 13px sans-serif', '#ffd43b', 'left');
      text(ctx, 'STADION SENJA  •  DERBY', W - 16, 18, 'bold 13px sans-serif', '#adb5bd', 'right');
      var cx = W / 2;
      ctx.fillStyle = '#e8590c'; rr(ctx, cx - 250, 4, 130, 28, 5); ctx.fill();
      ctx.fillStyle = '#1971c2'; rr(ctx, cx + 120, 4, 130, 28, 5); ctx.fill();
      ctx.fillStyle = '#11141b'; rr(ctx, cx - 120, 4, 240, 28, 5); ctx.fill();
      text(ctx, 'MERAPI', cx - 185, 18, 'bold 15px sans-serif', '#ffffff');
      text(ctx, 'SAMUDRA', cx + 185, 18, 'bold 15px sans-serif', '#ffffff');
      text(ctx, g.score.home + ' - ' + g.score.away, cx, 18, 'bold 17px sans-serif', '#ffffff');
      var clockColor = g.clock <= FINAL_MINUTES ? '#ff6b6b' : '#ffd43b';
      text(ctx, fmtClock() + '  •  ' + halfLabel(), cx, 47, 'bold 13px sans-serif', clockColor);
    }

    function drawInfoBar(ctx) {
      ctx.fillStyle = 'rgba(8, 12, 22, 0.92)';
      ctx.fillRect(0, 654, W, 66);
      ctx.fillStyle = '#ffd43b'; ctx.fillRect(0, 654, W, 2);
      var stats = 'TEMBAKAN ' + g.stats.shots.home + '-' + g.stats.shots.away +
        '   •   TEPAT SASARAN ' + g.stats.onTarget.home + '-' + g.stats.onTarget.away +
        '   •   PENGUASAAN ' + fmtPoss();
      text(ctx, 'SENJA STRIKERS  •  STADION SENJA  •  ' + halfLabel(), 16, 670, 'bold 12px sans-serif', '#e9ecef', 'left');
      text(ctx, stats, W / 2, 670, 'bold 12px sans-serif', '#ffffff');
      text(ctx, 'GOL TERAKHIR: ' + (g.goalInfo ? g.goalInfo.scorer + '  (' + g.goalInfo.time + ')' : '—'), W - 16, 670, 'bold 12px sans-serif', '#ffd43b', 'right');
      text(ctx, 'WASD / PANAH GERAK   •   SPACE OPER   •   X TEMBAK   •   KLIK TEMBAK KE TITIK   •   SHIFT LARI   •   P JEDA   •   R ULANG', W / 2, 700, '12px sans-serif', '#adb5bd');
    }

    function drawBanner(ctx, b) {
      var pulse = b.kind === 'final' ? 1 + Math.sin(b.t * 8) * 0.06 : 1;
      ctx.save();
      ctx.translate(640, 300); ctx.scale(pulse, pulse);
      ctx.fillStyle = b.kind === 'goal' ? 'rgba(8, 12, 22, 0.88)' : b.kind === 'fulltime' ? 'rgba(8, 12, 22, 0.9)' : 'rgba(160, 20, 20, 0.88)';
      var w = b.kind === 'goal' ? 460 : 560;
      rr(ctx, -w / 2, -52, w, 104, 12); ctx.fill();
      ctx.strokeStyle = b.kind === 'goal' ? '#ffd43b' : '#ffffff'; ctx.lineWidth = 3;
      rr(ctx, -w / 2, -52, w, 104, 12); ctx.stroke();
      text(ctx, b.text, 0, -16, 'bold 44px sans-serif', b.kind === 'goal' ? '#ffd43b' : '#ffffff');
      text(ctx, b.sub, 0, 24, 'bold 16px sans-serif', '#e9ecef');
      ctx.restore();
    }

    function start() { startKickoff('home'); }

    // Browser wiring (skipped headless).
    var canvas = null, ctx = null;
    if (typeof document !== 'undefined' && document.getElementById) {
      canvas = document.getElementById('game');
      if (canvas) {
        canvas.width = W; canvas.height = H;
        ctx = canvas.getContext('2d');
        var keymap = { ' ': ' ', 'ArrowLeft': 'arrowleft', 'ArrowRight': 'arrowright', 'ArrowUp': 'arrowup', 'ArrowDown': 'arrowdown', 'Shift': 'shift' };
        document.addEventListener('keydown', function (e) {
          var k = (keymap[e.key] || e.key || '').toLowerCase();
          if (k === ' ') e.preventDefault();
          if (k === 'p') { g.phase = g.phase === 'paused' ? 'play' : 'paused'; return; }
          if (k === 'r') { g.score = { home: 0, away: 0 }; g.clock = MATCH_SECONDS; g.stats = { shots: { home: 0, away: 0 }, onTarget: { home: 0, away: 0 }, poss: { home: 0, away: 0 }, goals: [] }; g.goalInfo = null; g.finalShown = false; g.over = false; startKickoff('home'); return; }
          g.input.keys[k] = true;
        });
        document.addEventListener('keyup', function (e) {
          var k = (keymap[e.key] || e.key || '').toLowerCase();
          g.input.keys[k] = false;
        });
        canvas.addEventListener('mousemove', function (e) {
          var r = canvas.getBoundingClientRect();
          g.input.mouseX = ((e.clientX - r.left) / r.width) * W;
          g.input.mouseY = ((e.clientY - r.top) / r.height) * H;
        });
        canvas.addEventListener('click', function (e) {
          var r = canvas.getBoundingClientRect();
          g.input.click = { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
        });
        var last = 0;
        var loop = function (t) {
          var dt = Math.min(0.05, (t - last) / 1000 || 0.016);
          last = t;
          update(dt);
          if (ctx) render(ctx);
          requestAnimationFrame(loop);
        };
        start();
        requestAnimationFrame(loop);
      }
    }

    return {
      game: g, update: update, render: render, snapshot: snapshot, start: start,
      fmtClock: fmtClock, setAuto: function (v) { g.auto = v; },
    };
  }

  var api = { create: createGame, W: W, H: H, PITCH: PITCH, MATCH_SECONDS: MATCH_SECONDS };
  if (typeof globalThis !== 'undefined') globalThis.SenjaStrikers = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
