const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../solver.js");

function game(over) {
    const g = {
        mode: "classic",
        players: ["Albert", "Hinh", "Muoi", "Vigot"],
        me: 0,
        weaponsOff: [],
        handSizes: [6, 5, 5, 5],
        pileSize: 0,
        myHand: ["Fowler", "Axe", "Knife", "Continental", "Holy Mt.", "Watchtower"],
        marks: {},
        log: [],
    };
    return Object.assign(g, over);
}
const sug = (asker, cards, shower, shown) => ({ type: "suggest", asker, cards, shower: shower ?? null, shown: shown ?? null });
const E = (g) => g.players.length;

test("my hand: yes for my cards, no for everyone else, other cards not mine", () => {
    const g = game();
    const r = S.solve(g);
    assert.ok(r.ok);
    assert.equal(r.status["Axe"][0], "yes");
    assert.equal(r.status["Axe"][1], "no");
    assert.equal(r.status["Axe"][E(g)], "no");
    assert.equal(r.status["Hei"][0], "no");
    assert.equal(r.status["Hei"][1], "maybe");
});

test("pass-derived exclusions", () => {
    const g = game({ log: [sug(1, ["Hei", "Poison", "La Fontaine"], 3)] });
    const r = S.solve(g);
    for (const c of ["Hei", "Poison", "La Fontaine"]) assert.equal(r.status[c][2], "no");
    assert.match(S.explain(g, r, "Hei", 2), /Muoi bỏ qua ở gợi ý #1/);
    assert.equal(r.status["Hei"][3], "maybe");
});

test("show 'at least one of three' resolves once two are eliminated", () => {
    const g = game({ log: [sug(0, ["Hei", "Poison", "La Fontaine"], 1)] });
    let r = S.solve(g);
    assert.equal(r.status["Hei"][1], "maybe");
    g.log.push(sug(2, ["Hei", "Poison", "Pyle's Apt."], null));
    r = S.solve(g);
    // Hinh (seat 1) passed on #2 for Hei and Poison, so La Fontaine must be the shown card.
    assert.equal(r.status["La Fontaine"][1], "yes");
    assert.match(S.explain(g, r, "La Fontaine", 1), /trình 1 lá/);
});

test("no-one-showed: cards not in my hand are in the envelope", () => {
    const g = game({ log: [sug(0, ["Hei", "Poison", "Continental"], null)] });
    const r = S.solve(g);
    assert.equal(r.status["Hei"][E(g)], "yes");
    assert.equal(r.status["Poison"][E(g)], "yes");
    assert.equal(r.status["Continental"][0], "yes");
    for (const c of ["Muoi", "Hinh", "Phuong", "Vigot"]) assert.equal(r.status[c][E(g)], "no");
});

test("hand-size counting: 3-card hand with 3 known cards rules out the rest", () => {
    const g = game({
        players: ["Albert", "A", "B", "C", "D", "F"],
        handSizes: [4, 4, 4, 3, 3, 3],
        myHand: ["Fowler", "Axe", "Knife", "Continental"],
        marks: { "Hei|3": "y", "Poison|3": "y", "Pistol|3": "y" },
    });
    const r = S.solve(g);
    assert.ok(r.ok);
    assert.equal(r.status["Muoi"][3], "no");
    assert.match(S.explain(g, r, "Muoi", 3), /đã biết đủ/);
});

test("last remaining envelope candidate is entailed", () => {
    const marks = {};
    for (const s of ["Muoi", "Hinh", "Phuong", "Hei"]) marks[s + "|1"] = "y";
    const g = game({ handSizes: [6, 5, 5, 5], marks });
    const r = S.solve(g);
    assert.equal(r.status["Vigot"][E(g)], "yes");
    assert.deepEqual(S.summary(g, r).S, ["Vigot"]);
    assert.match(S.explain(g, r, "Vigot", E(g)), /Chỉ còn Vigot/);
});

test("advanced police pile: size counts and seeing the pile", () => {
    const g = game({
        mode: "advanced",
        players: ["Albert", "Hinh", "Muoi", "Vigot", "Hei"],
        handSizes: [4, 4, 4, 4, 4],
        pileSize: 1,
        myHand: ["Fowler", "Axe", "Knife", "Continental"],
        log: [{ type: "police", cards: ["Syringe"] }],
    });
    const r = S.solve(g);
    assert.equal(r.K, 7);
    assert.equal(r.status["Syringe"][6], "yes");
    assert.equal(r.status["Poison"][6], "no");
});

test("wrong accusation removes that exact triple", () => {
    const g = game({ log: [sug(0, ["Hei", "Poison", "Continental"], null), { type: "accuse", who: 2, cards: ["Hei", "Poison", "La Fontaine"] }] });
    const r = S.solve(g);
    assert.equal(r.status["La Fontaine"][E(g)], "no");
    assert.equal(r.status["Vieux Moulin"][E(g)], "maybe");
});

test("contradiction is detected and the culprit entry is found by bisection", () => {
    const g = game({
        log: [
            sug(1, ["Hei", "Poison", "La Fontaine"], 2),
            sug(2, ["Muoi", "Syringe", "Vieux Moulin"], 3),
            sug(0, ["Hei", "Poison", "La Fontaine"], 1, "Hei"),
            sug(3, ["Hinh", "Garotte", "Pyle's Apt."], 1),
            sug(0, ["Hei", "Pistol", "Watchtower"], 2, "Hei"),
        ],
    });
    const r = S.solve(g);
    assert.equal(r.ok, false);
    assert.equal(r.culprit, 4);
    const bad = game({ myHand: ["Fowler", "Axe", "Knife", "Continental", "Holy Mt.", "Watchtower", "Hei"] });
    assert.equal(S.solve(bad).culprit, -1);
});

test("default hand sizes", () => {
    assert.deepEqual(S.defaultHandSizes(4, "classic", 21, 0), { sizes: [5, 6, 5, 5], pile: 0 });
    assert.deepEqual(S.defaultHandSizes(4, "advanced", 21, 0), { sizes: [5, 5, 5, 5], pile: 1 });
    assert.deepEqual(S.defaultHandSizes(5, "advanced", 18, 0), { sizes: [3, 3, 3, 3, 3], pile: 3 });
});

test("next-move helper returns a valid triple", () => {
    const g = game();
    const r = S.solve(g);
    const s = S.suggestNext(g, r);
    assert.equal(s.cards.length, 3);
    assert.ok(S.SUSPECTS.includes(s.cards[0]) && S.LOCATIONS.includes(s.cards[2]));
});

test("envelope probabilities sum to 1 per category and respect entailment", () => {
    const g = game({ log: [sug(0, ["Hei", "Poison", "La Fontaine"], 1), sug(2, ["Muoi", "Poison", "Pyle's Apt."], null)] });
    const r = S.solve(g, { probBudgetMs: 2000 });
    assert.ok(r.envProb);
    for (const cat of ["S", "W", "L"]) {
        const sum = r.cards.filter((c) => c.cat === cat).reduce((a, c) => a + r.envProb[c.id], 0);
        assert.ok(Math.abs(sum - 1) < 1e-9);
    }
    assert.equal(r.envProb["Axe"], 0);
});
