// Soundness fuzz: random truthful games; the engine must never rule out the true owner and every entailed fact must be true.
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../solver.js");

function rng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

function play(seed) {
    const r = rng(seed);
    const pick = (a) => a[Math.floor(r() * a.length)];
    const shuffle = (a) => {
        a = a.slice();
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(r() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    };
    const n = 3 + Math.floor(r() * 4);
    const mode = r() < 0.5 ? "classic" : "advanced";
    const weaponsOff = r() < 0.25 ? shuffle(S.WEAPONS).slice(0, 3) : [];
    const g = { mode, players: Array.from({ length: n }, (_, i) => "P" + i), me: Math.floor(r() * n), weaponsOff, marks: {}, log: [] };
    const cards = S.activeCards(g);
    const ids = (cat) => cards.filter((c) => c.cat === cat).map((c) => c.id);
    const env = [pick(ids("S")), pick(ids("W")), pick(ids("L"))];
    const rest = shuffle(cards.map((c) => c.id).filter((id) => !env.includes(id)));
    const def = S.defaultHandSizes(n, mode, rest.length, Math.floor(r() * n));
    let sizes = def.sizes;
    if (mode === "classic" && r() < 0.3) sizes = uneven(n, rest.length, r);
    g.handSizes = sizes;
    g.pileSize = def.pile;
    const owner = {};
    env.forEach((id) => (owner[id] = n));
    let k = 0;
    sizes.forEach((sz, p) => { for (let i = 0; i < sz; i++) owner[rest[k++]] = p; });
    while (k < rest.length) owner[rest[k++]] = n + 1;
    g.myHand = Object.keys(owner).filter((id) => owner[id] === g.me);
    return { g, owner, env, r, pick, ids };
}

function uneven(n, total, r) {
    const s = Array(n).fill(1);
    for (let i = n; i < total; i++) s[Math.floor(r() * n)]++;
    return s;
}

function check(g, owner, steps) {
    const res = S.solve(g, { probabilities: false, probBudgetMs: 50 });
    assert.ok(res.ok, "true state reported as contradiction");
    for (const c of res.cards) {
        const row = res.status[c.id];
        assert.notEqual(row[owner[c.id]], "no", c.id + " true owner marked impossible");
        row.forEach((st, o) => { if (st === "yes") assert.equal(o, owner[c.id], c.id + " wrongly entailed"); });
    }
    return res;
}

test("soundness fuzz: 400 random truthful games", () => {
    let solves = 0;
    let maxMs = 0;
    let totalMs = 0;
    let resolved = 0;
    for (let seed = 1; seed <= 400; seed++) {
        const { g, owner, env, r, pick, ids } = play(seed);
        const n = g.players.length;
        check(g, owner, 1);
        const steps = 6 + Math.floor(r() * 14);
        let last;
        for (let t = 0; t < steps; t++) {
            const x = r();
            if (x < 0.06) {
                const tri = [pick(ids("S")), pick(ids("W")), pick(ids("L"))];
                if (tri.join() !== env.join()) g.log.push({ type: "accuse", who: Math.floor(r() * n), cards: tri });
            } else if (x < 0.1 && S.hasPile(g)) {
                const pile = Object.keys(owner).filter((id) => owner[id] === n + 1);
                g.log.push({ type: "police", cards: r() < 0.5 ? pile : pile.slice(0, 1) });
            } else if (x < 0.14) {
                const id = pick(Object.keys(owner));
                const o = Math.floor(r() * S.ownerCount(g));
                g.marks[id + "|" + o] = owner[id] === o ? "y" : "n";
            } else {
                const asker = Math.floor(r() * n);
                const tri = [pick(ids("S")), pick(ids("W")), pick(ids("L"))];
                const e = { type: "suggest", asker, cards: tri, shower: null, shown: null };
                for (const p of S.responders(g, asker)) {
                    const held = tri.filter((id) => owner[id] === p);
                    if (held.length) {
                        e.shower = p;
                        if (asker === g.me || p === g.me) e.shown = pick(held);
                        break;
                    }
                }
                g.log.push(e);
            }
            const t0 = Date.now();
            last = check(g, owner, t);
            const ms = Date.now() - t0;
            solves++;
            totalMs += ms;
            maxMs = Math.max(maxMs, ms);
        }
        if (last && S.summary(g, last).S.length === 1) resolved++;
    }
    console.log(`fuzz: ${solves} solves, avg ${(totalMs / solves).toFixed(1)} ms, max ${maxMs} ms, suspect solved in ${resolved}/400 games`);
    assert.ok(solves > 2000);
});

test("bisection finds an injected false entry", () => {
    for (let seed = 1000; seed < 1060; seed++) {
        const { g, owner, ids, pick, r } = play(seed);
        const n = g.players.length;
        for (let t = 0; t < 8; t++) {
            const asker = Math.floor(r() * n);
            const tri = [pick(ids("S")), pick(ids("W")), pick(ids("L"))];
            const e = { type: "suggest", asker, cards: tri, shower: null, shown: null };
            for (const p of S.responders(g, asker)) {
                const held = tri.filter((id) => owner[id] === p);
                if (held.length) { e.shower = p; break; }
            }
            g.log.push(e);
        }
        // Someone else asks about my card and "nobody showed": I passed on my own card, impossible.
        const mine = g.myHand[0];
        g.log.push({ type: "suggest", asker: (g.me + 1) % n, cards: [mine, mine, mine], shower: null, shown: null });
        g.log.push({ type: "suggest", asker: g.me, cards: [pick(ids("S")), pick(ids("W")), pick(ids("L"))], shower: null, shown: null });
        g.log.pop();
        const res = S.solve(g, { probabilities: false });
        assert.equal(res.ok, false);
        assert.equal(res.culprit, g.log.length - 1);
    }
});
