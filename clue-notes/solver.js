/* Clue Notes deduction engine. Pure, deterministic, no DOM. Works as a browser script (window.ClueSolver) and as a CommonJS module (tests). */
(function (root) {
    "use strict";

    const SUSPECTS = ["Fowler", "Muoi", "Hinh", "Phuong", "Hei", "Vigot"];
    const WEAPONS = ["Axe", "Lead Pipe", "Knife", "Poison", "Baseball Bat", "Garotte", "Syringe", "Candlestick", "Pistol"];
    const LOCATIONS = ["Continental", "Fowler's Apt.", "Fowler's Off.", "Holy Mt.", "La Fontaine", "L'Arc En Ciel", "Vieux Moulin", "Pyle's Apt.", "Watchtower"];
    const CAT_NAMES = { S: "nghi phạm", W: "vũ khí", L: "địa điểm" };

    function activeCards(game) {
        const off = new Set(game.weaponsOff || []);
        return [
            ...SUSPECTS.map((id) => ({ id, cat: "S" })),
            ...WEAPONS.filter((w) => !off.has(w)).map((id) => ({ id, cat: "W" })),
            ...LOCATIONS.map((id) => ({ id, cat: "L" })),
        ];
    }

    function dealtCount(game) {
        return activeCards(game).length - 3;
    }

    // Classic: extra cards go to the players starting left of the dealer. Advanced: equal hands, leftovers to the Police Station.
    function defaultHandSizes(n, mode, dealt, dealer) {
        const base = Math.floor(dealt / n);
        const extra = dealt % n;
        const sizes = Array(n).fill(base);
        if (mode === "classic") for (let i = 0; i < extra; i++) sizes[(dealer + 1 + i) % n]++;
        return { sizes, pile: mode === "advanced" ? extra : 0 };
    }

    function hasPile(game) {
        return game.mode === "advanced" && (game.pileSize || 0) > 0;
    }

    // Owner indices: 0..n-1 players, n = envelope, n+1 = police pile (advanced with a pile only).
    function ownerCount(game) {
        return game.players.length + 1 + (hasPile(game) ? 1 : 0);
    }

    function ownerName(game, o) {
        const n = game.players.length;
        if (o < n) return game.players[o];
        return o === n ? "Phong bì" : "Đồn cảnh sát";
    }

    // Opponents asked in turn, clockwise = next index in the seat list.
    function responders(game, asker) {
        const n = game.players.length;
        const out = [];
        for (let i = 1; i < n; i++) out.push((asker + i) % n);
        return out;
    }

    function passersOf(game, e) {
        const order = responders(game, e.asker);
        if (e.shower == null) return order;
        return order.slice(0, order.indexOf(e.shower));
    }

    function buildProblem(game, upto) {
        const cards = activeCards(game);
        const idx = new Map(cards.map((c, i) => [c.id, i]));
        const n = game.players.length;
        const E = n;
        const K = ownerCount(game);
        const counts = [];
        const clauses = [];
        const bit = (o) => 1 << o;
        const lit = (cardId, o, pos) => {
            if (!idx.has(cardId)) throw new Error("Lá bài không hợp lệ: " + cardId);
            return { c: idx.get(cardId), b: bit(o), pos };
        };
        const all = cards.map((_, i) => i);
        for (let p = 0; p < n; p++) counts.push({ cards: all, b: bit(p), size: game.handSizes[p] });
        for (const cat of ["S", "W", "L"]) {
            counts.push({ cards: all.filter((i) => cards[i].cat === cat), b: bit(E), size: 1 });
        }
        if (hasPile(game)) counts.push({ cards: all, b: bit(n + 1), size: game.pileSize });
        for (const id of game.myHand || []) clauses.push([lit(id, game.me, true)]);
        for (const [key, v] of Object.entries(game.marks || {})) {
            const [id, os] = key.split("|");
            const o = Number(os);
            if (o >= K || !idx.has(id)) continue;
            clauses.push([lit(id, o, v === "y")]);
        }
        const log = game.log || [];
        const end = upto == null ? log.length : upto;
        for (let i = 0; i < end; i++) {
            const e = log[i];
            if (e.type === "suggest") {
                for (const p of passersOf(game, e)) for (const id of e.cards) clauses.push([lit(id, p, false)]);
                if (e.shower != null) {
                    if (e.shown) clauses.push([lit(e.shown, e.shower, true)]);
                    else clauses.push(e.cards.map((id) => lit(id, e.shower, true)));
                }
            } else if (e.type === "accuse") {
                clauses.push(e.cards.map((id) => lit(id, E, false)));
            } else if (e.type === "police") {
                if (!hasPile(game)) continue;
                for (const id of e.cards) clauses.push([lit(id, n + 1, true)]);
            }
        }
        return { cards, idx, K, n, E, counts, clauses, full: (1 << K) - 1 };
    }

    function popcount(x) {
        let c = 0;
        while (x) {
            x &= x - 1;
            c++;
        }
        return c;
    }

    function propagate(prob, d) {
        const { clauses, counts } = prob;
        let changed = true;
        while (changed) {
            changed = false;
            for (const cl of clauses) {
                let free = -1;
                let nfree = 0;
                let sat = false;
                for (let i = 0; i < cl.length; i++) {
                    const l = cl[i];
                    const v = d[l.c];
                    if (l.pos) {
                        if (v === l.b) { sat = true; break; }
                        if (v & l.b) { nfree++; free = i; }
                    } else {
                        if (!(v & l.b)) { sat = true; break; }
                        if (v !== l.b) { nfree++; free = i; }
                    }
                }
                if (sat) continue;
                if (nfree === 0) return false;
                if (nfree === 1) {
                    const l = cl[free];
                    if (l.pos) d[l.c] = l.b;
                    else d[l.c] &= ~l.b;
                    changed = true;
                }
            }
            for (const ct of counts) {
                let k = 0;
                let m = 0;
                for (const c of ct.cards) {
                    const v = d[c];
                    if (v & ct.b) {
                        m++;
                        if (v === ct.b) k++;
                    }
                }
                if (k > ct.size || m < ct.size) return false;
                if (m === k) continue;
                if (k === ct.size) {
                    for (const c of ct.cards) if (d[c] !== ct.b && d[c] & ct.b) d[c] &= ~ct.b;
                    changed = true;
                } else if (m === ct.size) {
                    for (const c of ct.cards) if (d[c] & ct.b) d[c] = ct.b;
                    changed = true;
                }
            }
        }
        return true;
    }

    function pickBranch(d) {
        let best = -1;
        let bp = 99;
        for (let c = 0; c < d.length; c++) {
            const p = popcount(d[c]);
            if (p > 1 && p < bp) {
                bp = p;
                best = c;
            }
        }
        return best;
    }

    function search(prob, d) {
        if (!propagate(prob, d)) return null;
        const c = pickBranch(d);
        if (c < 0) return d;
        let v = d[c];
        while (v) {
            const b = v & -v;
            v &= v - 1;
            const e = d.slice();
            e[c] = b;
            const r = search(prob, e);
            if (r) return r;
        }
        return null;
    }

    function countModels(prob, d, cap, deadline) {
        let total = 0;
        let aborted = false;
        (function rec(x) {
            if (total >= cap || aborted) return;
            if (now() > deadline) { aborted = true; return; }
            if (!propagate(prob, x)) return;
            const c = pickBranch(x);
            if (c < 0) { total++; return; }
            let v = x[c];
            while (v) {
                const b = v & -v;
                v &= v - 1;
                const e = x.slice();
                e[c] = b;
                rec(e);
            }
        })(d.slice());
        return aborted ? -1 : total;
    }

    function now() {
        return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    }

    function initial(prob) {
        return prob.cards.map(() => prob.full);
    }

    function isSat(game, upto) {
        const prob = buildProblem(game, upto);
        return !!search(prob, initial(prob));
    }

    // Complete entailment: a cell is possible iff some full model uses it; models found are reused as witnesses.
    function solve(game, opts) {
        const t0 = now();
        const o = Object.assign({ probabilities: true, probBudgetMs: 120 }, opts || {});
        const prob = buildProblem(game);
        const base = initial(prob);
        const first = propagate(prob, base) ? search(prob, base.slice()) : null;
        if (!first) return { ok: false, ms: now() - t0, culprit: findCulprit(game) };
        const poss = first.slice();
        let searches = 1;
        for (let c = 0; c < prob.cards.length; c++) {
            let v = base[c] & ~poss[c];
            while (v) {
                const b = v & -v;
                v &= v - 1;
                if (poss[c] & b) continue;
                const d = base.slice();
                d[c] = b;
                searches++;
                const m = search(prob, d);
                if (m) for (let i = 0; i < m.length; i++) poss[i] |= m[i];
            }
        }
        const status = {};
        prob.cards.forEach((card, c) => {
            const row = [];
            for (let ow = 0; ow < prob.K; ow++) {
                const b = 1 << ow;
                row.push(!(poss[c] & b) ? "no" : poss[c] === b ? "yes" : "maybe");
            }
            status[card.id] = row;
        });
        const res = { ok: true, status, cards: prob.cards, K: prob.K, searches, envProb: null };
        if (o.probabilities) res.envProb = envProbabilities(prob, base, poss, t0 + o.probBudgetMs);
        res.ms = now() - t0;
        return res;
    }

    function envProbabilities(prob, base, poss, deadline) {
        const eb = 1 << prob.E;
        const byCat = { S: [], W: [], L: [] };
        prob.cards.forEach((card, c) => { if (poss[c] & eb) byCat[card.cat].push(c); });
        const triples = [];
        for (const s of byCat.S) for (const w of byCat.W) for (const l of byCat.L) triples.push([s, w, l]);
        const cap = triples.length > 150 ? 0 : 200;
        const weight = new Map();
        let total = 0;
        for (const t of triples) {
            let wgt = 1;
            if (cap) {
                const d = base.slice();
                for (const c of t) d[c] = eb;
                wgt = countModels(prob, d, cap, deadline);
                if (wgt < 0) return null;
            }
            total += wgt;
            for (const c of t) weight.set(c, (weight.get(c) || 0) + wgt);
        }
        if (!total) return null;
        const out = {};
        prob.cards.forEach((card, c) => { out[card.id] = (weight.get(c) || 0) / total; });
        return out;
    }

    // Smallest log prefix that is inconsistent; the culprit is its last entry. -1 = setup/hand/marks already inconsistent.
    function findCulprit(game) {
        const L = (game.log || []).length;
        if (!isSat(game, 0)) return -1;
        if (isSat(game, L)) return null;
        let lo = 0;
        let hi = L;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (isSat(game, mid)) lo = mid;
            else hi = mid;
        }
        return hi - 1;
    }

    function summary(game, res) {
        const out = { S: [], W: [], L: [] };
        if (!res.ok) return out;
        const E = game.players.length;
        for (const card of res.cards) if (res.status[card.id][E] !== "no") out[card.cat].push(card.id);
        return out;
    }

    function cardCat(game, id) {
        const c = activeCards(game).find((x) => x.id === id);
        return c ? c.cat : null;
    }

    function listCards(ids) {
        return ids.join(" / ");
    }

    function explain(game, res, id, o) {
        const n = game.players.length;
        const E = n;
        const name = ownerName(game, o);
        const st = res.status[id][o];
        const mark = (game.marks || {})[id + "|" + o];
        if (mark) return "Bạn tự đánh dấu ô này là " + (mark === "y" ? "CÓ." : "KHÔNG.");
        if (o === game.me && (game.myHand || []).includes(id)) return "Lá này có trên tay bạn.";
        if (o === game.me) return "Bạn không cầm lá này (bài trên tay đã nhập đủ).";
        const log = game.log || [];
        const row = res.status[id];
        if (st === "maybe") {
            const can = row.map((s, i) => (s !== "no" ? ownerName(game, i) : null)).filter(Boolean);
            let txt = "Chưa chắc. " + id + " còn có thể thuộc: " + can.join(", ") + ".";
            log.forEach((e, i) => {
                if (e.type === "suggest" && e.shower === o && !e.shown && e.cards.includes(id)) {
                    txt += " " + name + " đã trình 1 lá trong " + listCards(e.cards) + " ở #" + (i + 1) + ".";
                }
            });
            return txt;
        }
        if (st === "no") {
            for (let i = 0; i < log.length; i++) {
                const e = log[i];
                if (e.type !== "suggest" || !e.cards.includes(id) || o >= n) continue;
                if (passersOf(game, e).includes(o)) {
                    return e.shower == null
                        ? "Không ai trình bài ở gợi ý #" + (i + 1) + ", nên " + name + " không có " + listCards(e.cards) + "."
                        : name + " bỏ qua ở gợi ý #" + (i + 1) + ", nên " + name + " không có " + listCards(e.cards) + ".";
                }
            }
            const holder = row.indexOf("yes");
            if (holder >= 0) return id + " đã xác định thuộc " + ownerName(game, holder) + "; mỗi lá chỉ ở một chỗ.";
            if (o === E) {
                const cat = cardCat(game, id);
                const other = res.cards.find((c) => c.cat === cat && res.status[c.id][E] === "yes");
                if (other) return "Phong bì đã chắc chắn có " + CAT_NAMES[cat] + " " + other.id + ".";
            } else {
                const size = o < n ? game.handSizes[o] : game.pileSize;
                const known = res.cards.filter((c) => res.status[c.id][o] === "yes").length;
                if (known === size) return name + " có " + size + " lá và đã biết đủ cả " + size + ", nên không còn chỗ cho lá khác.";
            }
            return "Suy ra bằng loại trừ: nếu " + id + " thuộc " + name + " thì các ghi chép hiện có sẽ mâu thuẫn.";
        }
        for (let i = 0; i < log.length; i++) {
            const e = log[i];
            if (e.type === "suggest" && e.shower === o && e.shown === id) return name + " đã cho bạn xem " + id + " ở #" + (i + 1) + ".";
            if (e.type === "police" && o === n + 1 && e.cards.includes(id)) return "Bạn đã thấy lá này ở Đồn cảnh sát (#" + (i + 1) + ").";
        }
        for (let i = 0; i < log.length; i++) {
            const e = log[i];
            if (e.type === "suggest" && e.shower === o && !e.shown && e.cards.includes(id)) {
                const others = e.cards.filter((x) => x !== id);
                if (others.every((x) => res.status[x][o] === "no")) {
                    return name + " đã trình 1 lá trong " + listCards(e.cards) + " ở #" + (i + 1) + ", và chắc chắn không có " + others.join(", ") + ".";
                }
            }
        }
        if (o === E) {
            const cat = cardCat(game, id);
            const left = res.cards.filter((c) => c.cat === cat && res.status[c.id][E] !== "no");
            if (left.length === 1) return "Chỉ còn " + id + " là " + CAT_NAMES[cat] + " có thể nằm trong phong bì.";
        } else {
            const size = o < n ? game.handSizes[o] : game.pileSize;
            const can = res.cards.filter((c) => res.status[c.id][o] !== "no").length;
            if (can === size) return name + " có " + size + " lá và chỉ còn đúng " + size + " lá có thể thuộc " + name + ".";
        }
        return "Mọi nơi khác đều đã bị loại, nên " + id + " thuộc " + name + ".";
    }

    // Heuristic next suggestion: per category ask the open envelope candidate with the most unknown holders; use a decoy for solved categories.
    function suggestNext(game, res) {
        if (!res.ok) return null;
        const n = game.players.length;
        const E = n;
        const pick = {};
        const why = [];
        for (const cat of ["S", "W", "L"]) {
            const cards = res.cards.filter((c) => c.cat === cat);
            const open = cards.filter((c) => res.status[c.id][E] !== "no");
            const unknownHolders = (c) => res.status[c.id].filter((s, o) => s === "maybe" && o < n && o !== game.me).length;
            if (open.length > 1) {
                open.sort((a, b) => unknownHolders(b) - unknownHolders(a) || prob(b) - prob(a));
                pick[cat] = open[0].id;
                why.push(CAT_NAMES[cat] + " " + open[0].id + ": còn " + open.length + " ứng viên, " + unknownHolders(open[0]) + " người chưa rõ có lá này.");
            } else {
                const mine = cards.find((c) => (game.myHand || []).includes(c.id));
                const decoy = mine || cards.find((c) => res.status[c.id][E] === "no") || open[0];
                pick[cat] = decoy.id;
                why.push(
                    CAT_NAMES[cat] + " đã rõ; dùng " + decoy.id + (mine ? " (trên tay bạn) làm mồi: không ai phải trình lá này." : " làm mồi."),
                );
            }
        }
        function prob(c) {
            return res.envProb ? res.envProb[c.id] || 0 : 0;
        }
        const triple = [pick.S, pick.W, pick.L];
        const firstAsked = (game.me + 1) % n;
        const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
        const text =
            "Nên hỏi " + triple.join(" / ") + " — " + why.map(cap).join(" ") + " Người trả lời đầu tiên là " + game.players[firstAsked] + "." +
            " Phải vào được " + pick.L + " mới hỏi được địa điểm này; nếu không, chọn một địa điểm còn nghi vấn gần bạn.";
        return { cards: triple, text };
    }

    const api = {
        SUSPECTS, WEAPONS, LOCATIONS, CAT_NAMES,
        activeCards, dealtCount, defaultHandSizes, hasPile, ownerCount, ownerName, responders, passersOf,
        buildProblem, solve, isSat, findCulprit, summary, explain, suggestNext,
    };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.ClueSolver = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
