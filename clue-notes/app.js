/* Clue Notes UI. Plain DOM + string templates; all engine logic lives in solver.js. */
(function () {
    "use strict";
    const S = window.ClueSolver;
    const KEY = "clue-notes:v1";
    const CAT_LABEL = { S: "Nghi phạm", W: "Vũ khí", L: "Địa điểm" };
    const app = document.getElementById("app");
    const sheetRoot = document.getElementById("sheet-root");

    let store = load();
    const ui = { screen: store.current ? "game" : "home", tab: "grid", draft: null, sheet: null, res: null, resFor: null };

    function load() {
        try {
            const s = JSON.parse(localStorage.getItem(KEY) || "null");
            if (s && Array.isArray(s.games)) return s;
        } catch (e) {
            console.warn("clue-notes: bad saved data", e);
        }
        return { games: [], current: null };
    }
    function save() {
        try {
            localStorage.setItem(KEY, JSON.stringify(store));
        } catch (e) {
            alert("Không lưu được dữ liệu: " + e.message);
        }
    }
    function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    }
    const cur = () => store.games.find((g) => g.id === store.current) || null;
    const weaponLabel = (id) => (id === "Pistol" ? "Pistol / Gun" : id);
    function touch(g) {
        g.updated = Date.now();
        g.version = (g.version || 0) + 1;
        save();
    }

    /* ---------- engine wrapper ---------- */
    function result(g) {
        if (ui.resFor === g.id + ":" + g.version && ui.res) return ui.res;
        ui.res = S.solve(g, { probabilities: false });
        ui.resFor = g.id + ":" + g.version;
        if (ui.res.ok) scheduleProbabilities(g, ui.resFor);
        return ui.res;
    }
    function scheduleProbabilities(g, tag) {
        setTimeout(() => {
            if (ui.resFor !== tag || !ui.res || !ui.res.ok) return;
            const r = S.solve(g, { probabilities: true, probBudgetMs: 150 });
            if (ui.resFor !== tag || !r.envProb) return;
            ui.res.envProb = r.envProb;
            document.querySelectorAll("[data-pct]").forEach((el) => {
                const p = r.envProb[el.getAttribute("data-pct")];
                if (p != null) el.textContent = Math.round(p * 100) + "%";
            });
        }, 30);
    }

    /* ---------- rendering ---------- */
    function render() {
        const g = cur();
        if (ui.screen === "game" && !g) ui.screen = "home";
        if (ui.screen === "home") app.innerHTML = homeView();
        else if (ui.screen === "setup") app.innerHTML = setupView();
        else app.innerHTML = gameView(g);
        renderSheet();
    }

    function homeView() {
        const items = store.games
            .slice()
            .sort((a, b) => (b.updated || 0) - (a.updated || 0))
            .map(
                (g) => `<li class="tile game-item">
            <button class="btn btn-quiet open" data-act="open" data-id="${esc(g.id)}"><b>${esc(g.name)}</b><br>
            <span class="muted small">${g.mode === "advanced" ? "Nâng cao" : "Cổ điển"} · ${g.players.length} người · ${g.log.length} ghi chép · ${new Date(g.updated || g.created).toLocaleString("vi-VN")}</span></button>
            <button class="btn btn-danger" data-act="delete-game" data-id="${esc(g.id)}" aria-label="Xoá ván ${esc(g.name)}">Xoá</button></li>`,
            )
            .join("");
        return `<div class="top"><h1>Clue Notes · The Quiet American</h1><button class="btn" data-act="help" aria-label="Hướng dẫn">?</button></div>
        <p class="muted">Sổ thám tử tự suy luận cho Clue: The Quiet American Edition (Sài Gòn 1952).</p>
        <div class="row" style="margin:12px 0"><button class="btn btn-primary" data-act="new-game">Ván mới</button>
        <label class="btn" style="display:inline-flex;align-items:center">Nhập JSON<input type="file" accept="application/json,.json" data-act="import" hidden></label></div>
        <h2>Các ván đã lưu</h2>
        ${items ? `<ul class="games">${items}</ul>` : `<p class="muted">Chưa có ván nào.</p>`}
        <p style="margin-top:24px"><button class="btn btn-danger" data-act="wipe">Xoá dữ liệu</button></p>`;
    }

    /* ---------- setup ---------- */
    function newDraft(g) {
        if (g) {
            return {
                id: g.id, name: g.name, mode: g.mode, players: g.players.slice(), me: g.me, dealer: g.dealer || 0,
                six: (g.weaponsOff || []).length > 0, weaponsOff: (g.weaponsOff || []).slice(), handSizes: g.handSizes.slice(),
                pileSize: g.pileSize || 0, myHand: g.myHand.slice(), auto: false,
            };
        }
        const d = new Date();
        const draft = {
            id: null, name: "Ván " + d.toLocaleDateString("vi-VN") + " " + d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
            mode: "classic", players: ["Albert", "", "", ""], me: 0, dealer: 0, six: false, weaponsOff: [], handSizes: [], pileSize: 0, myHand: [], auto: true,
        };
        recompute(draft);
        return draft;
    }
    function draftGame(d) {
        return { mode: d.mode, players: d.players, weaponsOff: d.six ? d.weaponsOff : [] };
    }
    function recompute(d) {
        const dealt = S.dealtCount(draftGame(d));
        if (d.dealer >= d.players.length) d.dealer = 0;
        if (d.me >= d.players.length) d.me = 0;
        if (d.auto) {
            const r = S.defaultHandSizes(d.players.length, d.mode, dealt, d.dealer);
            d.handSizes = r.sizes;
        }
        d.pileSize = d.mode === "advanced" ? Math.max(0, dealt - d.handSizes.reduce((a, b) => a + b, 0)) : 0;
        const active = new Set(S.activeCards(draftGame(d)).map((c) => c.id));
        d.myHand = d.myHand.filter((id) => active.has(id));
    }
    function setupErrors(d) {
        const errs = [];
        const dealt = S.dealtCount(draftGame(d));
        if (d.players.some((p) => !p.trim())) errs.push("Nhập tên cho mọi người chơi.");
        if (new Set(d.players.map((p) => p.trim().toLowerCase())).size !== d.players.length) errs.push("Tên người chơi phải khác nhau.");
        if (d.six && d.weaponsOff.length !== 3) errs.push("Chế độ 6 vũ khí: chọn đúng 3 vũ khí bỏ ra (đang chọn " + d.weaponsOff.length + ").");
        const sum = d.handSizes.reduce((a, b) => a + b, 0);
        if (d.handSizes.some((x) => !(x >= 1))) errs.push("Số lá mỗi người phải ≥ 1.");
        if (d.mode === "classic" && sum !== dealt) errs.push("Tổng số lá trên tay phải bằng " + dealt + " (đang là " + sum + ").");
        if (d.mode === "advanced" && sum > dealt) errs.push("Tổng số lá trên tay vượt quá " + dealt + ".");
        if (d.myHand.length !== d.handSizes[d.me]) errs.push("Bạn đã chọn " + d.myHand.length + "/" + d.handSizes[d.me] + " lá trên tay.");
        return errs;
    }
    function setupView() {
        const d = ui.draft;
        const n = d.players.length;
        const dealt = S.dealtCount(draftGame(d));
        const errs = setupErrors(d);
        const rows = d.players
            .map(
                (p, i) => `<div class="prow"><input type="text" data-in="pname" data-i="${i}" value="${esc(p)}" placeholder="Người ${i + 1}" aria-label="Tên người chơi ${i + 1}" maxlength="20">
            <input type="number" min="1" max="21" data-in="hsize" data-i="${i}" value="${d.handSizes[i]}" aria-label="Số lá của người ${i + 1}">
            <input type="radio" name="me" data-in="me" data-i="${i}" ${d.me === i ? "checked" : ""} aria-label="Đây là tôi"></div>`,
            )
            .join("");
        const cards = S.activeCards(draftGame(d));
        const handChips = ["S", "W", "L"]
            .map(
                (cat) => `<h3>${CAT_LABEL[cat]}</h3><div class="chips">${cards
                    .filter((c) => c.cat === cat)
                    .map((c) => `<button class="chip" data-act="hand" data-card="${esc(c.id)}" aria-pressed="${d.myHand.includes(c.id)}">${esc(weaponLabel(c.id))}</button>`)
                    .join("")}</div>`,
            )
            .join("");
        return `<div class="top"><button class="btn" data-act="cancel-setup" aria-label="Quay lại">←</button><h1>${d.id ? "Sửa thiết lập" : "Ván mới"}</h1></div>
        <div class="tile">
          <label class="field"><span>Tên ván</span><input type="text" data-in="gname" value="${esc(d.name)}" maxlength="40"></label>
          <span class="muted small">Chế độ</span>
          <div class="chips" style="margin:4px 0 10px">
            <button class="chip" data-act="mode" data-v="classic" aria-pressed="${d.mode === "classic"}">Cổ điển</button>
            <button class="chip" data-act="mode" data-v="advanced" aria-pressed="${d.mode === "advanced"}">Nâng cao (Intrigue)</button></div>
          <span class="muted small">Số người chơi</span>
          <div class="chips" style="margin:4px 0 10px">${[3, 4, 5, 6].map((k) => `<button class="chip" data-act="count" data-v="${k}" aria-pressed="${n === k}">${k}</button>`).join("")}</div>
        </div>
        <div class="tile players-edit">
          <h2 style="margin-top:0">Người chơi theo chiều kim đồng hồ</h2>
          <div class="prow muted small"><span>Tên</span><span>Số lá</span><span>Tôi</span></div>
          ${rows}
          <label class="field"><span>Người chia bài (lá thừa chia cho người bên trái người chia trước)</span>
          <select data-in="dealer">${d.players.map((p, i) => `<option value="${i}" ${d.dealer === i ? "selected" : ""}>${esc(p || "Người " + (i + 1))}</option>`).join("")}</select></label>
          <p class="small muted">Chia ${dealt} lá. ${d.mode === "advanced" ? "Đồn cảnh sát giữ " + d.pileSize + " lá úp." : "Cổ điển: số lá có thể chênh nhau."}
          ${d.auto ? "" : `<button class="btn btn-quiet" data-act="auto-sizes">Tính lại tự động</button>`}</p>
        </div>
        <div class="tile">
          <label class="row"><input type="checkbox" data-in="six" ${d.six ? "checked" : ""} style="width:24px;height:24px"> Chơi với 6 vũ khí</label>
          ${d.six ? `<p class="small muted">Chạm để bỏ ra 3 vũ khí:</p><div class="chips">${S.WEAPONS.map((w) => `<button class="chip ${d.weaponsOff.includes(w) ? "off" : ""}" data-act="woff" data-card="${esc(w)}" aria-pressed="${d.weaponsOff.includes(w)}">${esc(weaponLabel(w))}</button>`).join("")}</div>` : ""}
        </div>
        <div class="tile">
          <h2 style="margin-top:0">Bài trên tay tôi <span class="muted small">(${d.myHand.length}/${d.handSizes[d.me]})</span></h2>
          ${handChips}
        </div>
        ${errs.length ? `<div class="warn">${errs.map(esc).join("<br>")}</div>` : ""}
        <button class="btn btn-primary" data-act="save-setup" ${errs.length ? "disabled" : ""} style="width:100%">${d.id ? "Lưu thiết lập" : "Bắt đầu ván"}</button>`;
    }

    /* ---------- game ---------- */
    function gameView(g) {
        const res = result(g);
        let head = `<div class="top"><button class="btn" data-act="home" aria-label="Danh sách ván">☰</button><h1>${esc(g.name)}</h1>
            <button class="btn" data-act="help" aria-label="Hướng dẫn">?</button></div>`;
        if (!res.ok) {
            head +=
                res.culprit === -1
                    ? `<div class="warn"><b>Mâu thuẫn!</b> Thiết lập, bài trên tay hoặc đánh dấu tay đang mâu thuẫn. Kiểm tra số lá và các ô đánh dấu tay.</div>`
                    : `<div class="warn"><b>Mâu thuẫn!</b> Ghi chép #${res.culprit + 1} làm dữ liệu không còn nhất quán (có thể ghi sai ở đó hoặc trước đó). <button class="btn" data-act="edit-entry" data-i="${res.culprit}">Sửa #${res.culprit + 1}</button></div>`;
        } else {
            const sum = S.summary(g, res);
            const part = (cat) => {
                const l = sum[cat];
                return `<b>${CAT_LABEL[cat]}${l.length > 1 ? " (" + l.length + ")" : ""}:</b> <span class="${l.length === 1 ? "one" : ""}">${l.map((x) => esc(weaponLabel(x))).join(", ")}</span>`;
            };
            if (sum.S.length === 1 && sum.W.length === 1 && sum.L.length === 1) {
                head += `<div class="banner">Sẵn sàng buộc tội: ${esc(sum.S[0])} · ${esc(weaponLabel(sum.W[0]))} · ${esc(sum.L[0])}</div>`;
            }
            head += `<div class="summary">${part("S")} | ${part("W")} | ${part("L")}</div>`;
            const nx = S.suggestNext(g, res);
            if (nx && ui.tab === "grid") head += `<details class="next"><summary>Gợi ý lượt sau</summary><p>${esc(nx.text)}</p></details>`;
        }
        let body = "";
        if (ui.tab === "grid") body = gridView(g, res);
        else if (ui.tab === "log") body = logView(g, res);
        else body = notesView(g);
        const tabs = `<nav class="tabs"><button data-act="tab" data-v="grid" ${ui.tab === "grid" ? 'aria-current="page"' : ""}>Bảng</button>
            <button data-act="tab" data-v="log" ${ui.tab === "log" ? 'aria-current="page"' : ""}>Nhật ký (${g.log.length})</button>
            <button data-act="tab" data-v="notes" ${ui.tab === "notes" ? 'aria-current="page"' : ""}>Ván</button></nav>
            <button class="btn btn-primary fab" data-act="add-entry">＋ Ghi gợi ý</button>`;
        return head + body + tabs;
    }

    function cellInfo(g, res, id, o) {
        const mark = g.marks[id + "|" + o];
        const mine = o === g.me;
        if (mark) return { st: mark === "y" ? "yes" : "no", manual: true };
        if (mine) return { st: g.myHand.includes(id) ? "yes" : "no", manual: true };
        if (!res.ok) return { st: "maybe", manual: false };
        return { st: res.status[id][o], manual: false };
    }

    function gridView(g, res) {
        const n = g.players.length;
        const K = S.ownerCount(g);
        const owners = [];
        for (let o = 0; o < K; o++) owners.push(o);
        const short = (o) => (o < n ? g.players[o] : o === n ? "Phong bì" : "Đồn");
        const head = `<tr><th class="card">Lá bài</th>${owners.map((o) => `<th class="${o === g.me ? "me" : ""}" title="${esc(S.ownerName(g, o))}">${esc(short(o))}</th>`).join("")}</tr>`;
        const openShows = {};
        g.log.forEach((e) => {
            if (e.type === "suggest" && e.shower != null && !e.shown) for (const id of e.cards) openShows[id + "|" + e.shower] = true;
        });
        let rows = "";
        for (const cat of ["S", "W", "L"]) {
            rows += `<tr class="group"><th colspan="${K + 1}">${CAT_LABEL[cat].toUpperCase()}</th></tr>`;
            const cards = S.activeCards(g).filter((c) => c.cat === cat);
            const envOpen = res.ok ? cards.filter((c) => res.status[c.id][n] !== "no") : [];
            for (const c of cards) {
                let cls = "";
                if (res.ok) {
                    const row = res.status[c.id];
                    if (row[n] === "yes" || envOpen.length === 1 && envOpen[0].id === c.id) cls = "sure";
                    else if (row.includes("yes")) cls = "resolved";
                }
                const tds = owners
                    .map((o) => {
                        const ci = cellInfo(g, res, c.id, o);
                        const isEnv = o === n;
                        let inner = ci.st === "yes" ? "✓" : ci.st === "no" ? "✕" : "";
                        if (ci.st === "maybe") {
                            if (isEnv && res.ok) inner = `<span class="pct" data-pct="${esc(c.id)}">${res.envProb && res.envProb[c.id] != null ? Math.round(res.envProb[c.id] * 100) + "%" : ""}</span>`;
                            else if (openShows[c.id + "|" + o]) inner = `<span class="q">?</span>`;
                        }
                        const label = `${c.id} – ${S.ownerName(g, o)}: ${ci.st === "yes" ? "có" : ci.st === "no" ? "không" : "chưa rõ"}${ci.manual ? "" : ci.st === "maybe" ? "" : " (suy luận)"}`;
                        return `<td><button class="cell ${ci.st} ${!ci.manual && ci.st !== "maybe" ? "inf" : ""} ${isEnv ? "env" : ""}" data-act="cell" data-card="${esc(c.id)}" data-o="${o}" aria-label="${esc(label)}">${inner}</button></td>`;
                    })
                    .join("");
                rows += `<tr class="${cls}"><th class="card" scope="row">${esc(weaponLabel(c.id))}</th>${tds}</tr>`;
            }
        }
        const ms = res.ms != null ? `<p class="small muted" style="margin-top:6px">Suy luận đầy đủ trong ${Math.round(res.ms)} ms. Chạm vào ô để xem lý do hoặc tự đánh dấu.</p>` : "";
        return `<div class="grid-wrap"><table class="grid"><thead>${head}</thead><tbody>${rows}</tbody></table></div>${ms}`;
    }

    function entryText(g, e, i) {
        const P = (p) => esc(g.players[p]);
        const tri = e.cards.map((x) => esc(weaponLabel(x))).join(" / ");
        if (e.type === "accuse") return `<span class="num">#${i + 1}</span>${P(e.who)} buộc tội sai: ${tri}`;
        if (e.type === "police") return `<span class="num">#${i + 1}</span>Bạn xem Đồn cảnh sát: ${e.cards.map(esc).join(", ") || "(chưa chọn lá)"}`;
        const passes = S.passersOf(g, e).map(P);
        let r = passes.length ? passes.join(", ") + " bỏ qua" : "";
        if (e.shower != null) {
            r += (r ? ", " : "") + P(e.shower) + " trình bài";
            if (e.shown) r += " (" + esc(weaponLabel(e.shown)) + ")";
        } else r += r ? " → không ai trình bài" : "không ai trình bài";
        return `<span class="num">#${i + 1}</span>${P(e.asker)}: ${tri} → ${r}`;
    }

    function logView(g, res) {
        if (!g.log.length) return `<p class="muted">Chưa có ghi chép. Bấm “＋ Ghi gợi ý” sau mỗi lượt đoán.</p>`;
        const items = g.log
            .map(
                (e, i) => `<li class="${!res.ok && res.culprit === i ? "culprit" : ""}"><div>${entryText(g, e, i)}</div>
            <div class="row" style="margin-top:6px"><button class="btn" data-act="edit-entry" data-i="${i}">Sửa</button>
            <button class="btn btn-danger" data-act="del-entry" data-i="${i}">Xoá</button></div></li>`,
            )
            .reverse()
            .join("");
        return `<ol class="log">${items}</ol>`;
    }

    function notesView(g) {
        const clocks =
            g.mode === "advanced"
                ? `<div class="tile"><h2 style="margin-top:0">Lá Đồng hồ đã rút</h2>
            <div class="counter"><button class="btn" data-act="clock" data-v="-1" aria-label="Giảm">−</button><span class="val">${g.clocks || 0}/8</span>
            <button class="btn" data-act="clock" data-v="1" aria-label="Tăng">+</button></div>
            <p class="small muted">Lá Đồng hồ thứ 8 giết người rút.${(g.clocks || 0) >= 7 ? " <b style='color:var(--bad)'>Lá tiếp theo là lá thứ 8!</b>" : ""}</p></div>`
                : "";
        return `${clocks}<div class="tile"><label class="field"><span>Ghi chú (Personality / Keeper, nghi ngờ…)</span>
            <textarea data-in="notes">${esc(g.notes || "")}</textarea></label></div>
            <div class="tile row"><button class="btn" data-act="edit-setup">Sửa thiết lập</button>
            <button class="btn" data-act="export">Xuất JSON</button>
            <button class="btn btn-primary" data-act="new-game">Ván mới</button>
            <button class="btn btn-danger" data-act="delete-game" data-id="${esc(g.id)}">Xoá ván này</button></div>`;
    }

    /* ---------- sheets ---------- */
    function renderSheet() {
        if (!ui.sheet) {
            sheetRoot.innerHTML = "";
            return;
        }
        const g = cur();
        let inner = "";
        if (ui.sheet.kind === "help") inner = helpView();
        else if (ui.sheet.kind === "cell") inner = cellSheet(g);
        else if (ui.sheet.kind === "entry") inner = entrySheet(g);
        sheetRoot.innerHTML = `<div class="backdrop" data-act="close-sheet"><div class="sheet" role="dialog" aria-modal="true">${inner}</div></div>`;
    }

    function helpView() {
        return `<h2>Cách đọc bảng</h2><div class="legend">
          <span class="cell yes">✓</span><span>Chắc chắn CÓ (bạn tự đánh dấu hoặc bài trên tay).</span>
          <span class="cell no">✕</span><span>Chắc chắn KHÔNG.</span>
          <span class="cell yes inf">✓</span><span>CÓ do máy suy luận (mờ hơn, có chấm nhỏ).</span>
          <span class="cell no inf">✕</span><span>KHÔNG do máy suy luận.</span>
          <span class="cell"><span class="q">?</span></span><span>Người này đã trình 1 lá trong một gợi ý có lá này, chưa rõ lá nào.</span>
          <span class="cell env"><span class="pct">33%</span></span><span>Xác suất ước lượng lá nằm trong phong bì.</span></div>
          <p style="margin-top:12px">Hàng mờ: đã biết ai giữ lá. Hàng vàng: chắc chắn trong phong bì. Chạm vào ô để xem “Vì sao?” hoặc tự đánh dấu.</p>
          <p>Mỗi lượt: bấm “＋ Ghi gợi ý”, chọn người hỏi, 3 lá, rồi người trình bài đầu tiên theo chiều kim đồng hồ (người ngồi trước đó tự động tính là bỏ qua). Máy tính lại toàn bộ từ đầu nên sửa/xoá ghi chép luôn an toàn.</p>
          <p>Nếu báo “Mâu thuẫn”, ghi chép được chỉ ra là nơi đầu tiên dữ liệu không còn khớp: kiểm tra nó và các ghi chép trước.</p>
          <button class="btn btn-primary" data-act="close-sheet" style="width:100%">Đóng</button>`;
    }

    function cellSheet(g) {
        const { card, o } = ui.sheet;
        const res = result(g);
        const name = S.ownerName(g, o);
        let why;
        if (o === g.me && !g.marks[card + "|" + o]) why = g.myHand.includes(card) ? "Lá này có trên tay bạn." : "Bạn không cầm lá này.";
        else why = res.ok ? S.explain(g, res, card, o) : "Dữ liệu đang mâu thuẫn nên chưa suy luận được.";
        const mark = g.marks[card + "|" + o];
        const pct = res.ok && res.envProb && o === g.players.length ? `<p class="muted small">Xác suất trong phong bì ≈ ${Math.round(res.envProb[card] * 100)}%.</p>` : "";
        const mineNote = o === g.me ? `<p class="small muted">Bài trên tay bạn sửa trong “Sửa thiết lập”.</p>` : "";
        return `<h2>${esc(weaponLabel(card))} · ${esc(name)}</h2><p><b>Vì sao?</b> ${esc(why)}</p>${pct}${mineNote}
        <div class="row" style="margin-top:10px">
          <button class="btn" data-act="mark" data-v="y" aria-pressed="${mark === "y"}">Đánh dấu CÓ</button>
          <button class="btn" data-act="mark" data-v="n" aria-pressed="${mark === "n"}">Đánh dấu KHÔNG</button>
          ${mark ? `<button class="btn btn-danger" data-act="mark" data-v="">Bỏ đánh dấu</button>` : ""}
          <button class="btn btn-quiet" data-act="close-sheet">Đóng</button></div>`;
    }

    function defaultAsker(g) {
        for (let i = g.log.length - 1; i >= 0; i--) if (g.log[i].type === "suggest") return (g.log[i].asker + 1) % g.players.length;
        return g.me;
    }

    function entrySheet(g) {
        const d = ui.sheet.draft;
        const n = g.players.length;
        const cards = S.activeCards(g);
        const typeChips = `<div class="chips" style="margin-bottom:10px">
          <button class="chip" data-act="etype" data-v="suggest" aria-pressed="${d.type === "suggest"}">Gợi ý</button>
          <button class="chip" data-act="etype" data-v="accuse" aria-pressed="${d.type === "accuse"}">Buộc tội sai</button>
          ${S.hasPile(g) ? `<button class="chip" data-act="etype" data-v="police" aria-pressed="${d.type === "police"}">Xem Đồn cảnh sát</button>` : ""}</div>`;
        const playerChips = (field) =>
            `<div class="chips">${g.players.map((p, i) => `<button class="chip" data-act="efield" data-f="${field}" data-v="${i}" aria-pressed="${d[field] === i}">${esc(p)}${i === g.me ? " (tôi)" : ""}</button>`).join("")}</div>`;
        const pickCat = (cat, k) =>
            `<h3>${CAT_LABEL[cat]}</h3><div class="chips">${cards
                .filter((c) => c.cat === cat)
                .map((c) => `<button class="chip" data-act="ecard" data-k="${k}" data-card="${esc(c.id)}" aria-pressed="${d.cards[k] === c.id}">${esc(weaponLabel(c.id))}</button>`)
                .join("")}</div>`;
        let body = "";
        let valid = d.cards[0] && d.cards[1] && d.cards[2];
        if (d.type === "police") {
            valid = d.cards.length > 0;
            body = `<p class="small muted">Chọn các lá bạn thấy ở Đồn cảnh sát (${g.pileSize} lá).</p><div class="chips">${cards
                .map((c) => `<button class="chip" data-act="epile" data-card="${esc(c.id)}" aria-pressed="${d.cards.includes(c.id)}">${esc(weaponLabel(c.id))}</button>`)
                .join("")}</div>`;
        } else if (d.type === "accuse") {
            body = `<h3>Ai buộc tội</h3>${playerChips("who")}${pickCat("S", 0)}${pickCat("W", 1)}${pickCat("L", 2)}
              <p class="small muted">Buộc tội sai: bộ ba này chắc chắn không phải đáp án (người đó bị loại nhưng vẫn trình bài).</p>`;
        } else {
            const order = S.responders(g, d.asker);
            const passIdx = d.shower === undefined ? -1 : d.shower === null ? order.length : order.indexOf(d.shower);
            const resp = order
                .map((p, k) => {
                    const passed = k < passIdx;
                    return `<button class="chip ${passed ? "pass" : ""}" data-act="eshower" data-v="${p}" aria-pressed="${d.shower === p}">${k + 1}. ${esc(g.players[p])}${p === g.me ? " (tôi)" : ""}${passed ? " – bỏ qua" : d.shower === p ? " – trình bài" : ""}</button>`;
                })
                .join("");
            let shown = "";
            if (d.shower != null && valid && d.asker === g.me) {
                shown = `<h3>${esc(g.players[d.shower])} cho bạn xem lá nào?</h3><div class="chips">${d.cards
                    .map((c) => `<button class="chip" data-act="eshown" data-card="${esc(c)}" aria-pressed="${d.shown === c}">${esc(weaponLabel(c))}</button>`)
                    .join("")}<button class="chip" data-act="eshown" data-card="" aria-pressed="${!d.shown}">Không nhớ</button></div>`;
            } else if (d.shower === g.me && valid) {
                const mine = d.cards.filter((c) => g.myHand.includes(c));
                shown = mine.length
                    ? `<h3>Bạn đã trình lá nào? (chỉ để ghi nhớ)</h3><div class="chips">${mine.map((c) => `<button class="chip" data-act="eshown" data-card="${esc(c)}" aria-pressed="${d.shown === c}">${esc(weaponLabel(c))}</button>`).join("")}</div>`
                    : `<div class="warn">Bạn không cầm lá nào trong ba lá này.</div>`;
            }
            body = `<h3>Người hỏi</h3>${playerChips("asker")}${pickCat("S", 0)}${pickCat("W", 1)}${pickCat("L", 2)}
              <h3>Phản hồi theo chiều kim đồng hồ – chọn người ĐẦU TIÊN trình bài</h3>
              <div class="chips resp">${resp}<button class="chip" data-act="eshower" data-v="none" aria-pressed="${d.shower === null}">Không ai trình bài</button></div>${shown}`;
            valid = valid && d.shower !== undefined;
        }
        if (d.type === "accuse") valid = valid && d.who != null;
        return `<h2>${d.index != null ? "Sửa #" + (d.index + 1) : "Ghi chép mới #" + (g.log.length + 1)}</h2>${typeChips}${body}
          <div class="row" style="margin-top:14px"><button class="btn btn-primary" data-act="save-entry" ${valid ? "" : "disabled"}>Lưu</button>
          <button class="btn btn-quiet" data-act="close-sheet">Huỷ</button></div>`;
    }

    /* ---------- events ---------- */
    function act(el, ev) {
        const a = el.getAttribute("data-act");
        const g = cur();
        const v = el.getAttribute("data-v");
        const d = ui.draft;
        switch (a) {
            case "close-sheet":
                if (ev.target !== el) return false;
                ui.sheet = null;
                break;
            case "help": ui.sheet = { kind: "help" }; break;
            case "new-game": ui.draft = newDraft(null); ui.screen = "setup"; break;
            case "edit-setup": ui.draft = newDraft(g); ui.screen = "setup"; break;
            case "cancel-setup": ui.screen = cur() ? "game" : "home"; break;
            case "home": ui.screen = "home"; store.current = null; save(); break;
            case "open": store.current = el.getAttribute("data-id"); ui.screen = "game"; ui.tab = "grid"; save(); break;
            case "delete-game": {
                const id = el.getAttribute("data-id");
                const gg = store.games.find((x) => x.id === id);
                if (!gg || !confirm("Xoá ván “" + gg.name + "”? Không thể hoàn tác.")) return false;
                store.games = store.games.filter((x) => x.id !== id);
                if (store.current === id) store.current = null;
                ui.screen = store.current ? "game" : "home";
                save();
                break;
            }
            case "wipe":
                if (!confirm("Xoá TOÀN BỘ dữ liệu Clue Notes trên máy này?")) return false;
                store = { games: [], current: null };
                save();
                break;
            case "mode": d.mode = v; d.auto = true; recompute(d); break;
            case "count": {
                const k = Number(v);
                while (d.players.length < k) d.players.push("");
                d.players.length = k;
                d.auto = true;
                recompute(d);
                break;
            }
            case "auto-sizes": d.auto = true; recompute(d); break;
            case "hand": {
                const id = el.getAttribute("data-card");
                d.myHand = d.myHand.includes(id) ? d.myHand.filter((x) => x !== id) : d.myHand.concat(id);
                break;
            }
            case "woff": {
                const id = el.getAttribute("data-card");
                if (d.weaponsOff.includes(id)) d.weaponsOff = d.weaponsOff.filter((x) => x !== id);
                else if (d.weaponsOff.length < 3) d.weaponsOff = d.weaponsOff.concat(id);
                d.auto = true;
                recompute(d);
                break;
            }
            case "save-setup": saveSetup(); break;
            case "tab": ui.tab = v; break;
            case "cell": ui.sheet = { kind: "cell", card: el.getAttribute("data-card"), o: Number(el.getAttribute("data-o")) }; break;
            case "mark": {
                const k = ui.sheet.card + "|" + ui.sheet.o;
                if (v) g.marks[k] = v;
                else delete g.marks[k];
                touch(g);
                break;
            }
            case "add-entry":
                ui.sheet = { kind: "entry", draft: { type: "suggest", asker: defaultAsker(g), who: null, cards: [null, null, null], shower: undefined, shown: null, index: null } };
                break;
            case "edit-entry": {
                const i = Number(el.getAttribute("data-i"));
                const e = JSON.parse(JSON.stringify(g.log[i]));
                ui.sheet = { kind: "entry", draft: Object.assign({ who: null, asker: g.me, shower: null, shown: null }, e, { index: i }) };
                break;
            }
            case "del-entry": {
                const i = Number(el.getAttribute("data-i"));
                if (!confirm("Xoá ghi chép #" + (i + 1) + "?")) return false;
                g.log.splice(i, 1);
                touch(g);
                break;
            }
            case "etype": {
                const e = ui.sheet.draft;
                e.type = v;
                e.cards = v === "police" ? [] : [null, null, null];
                e.shower = undefined;
                e.shown = null;
                break;
            }
            case "efield": {
                const e = ui.sheet.draft;
                e[el.getAttribute("data-f")] = Number(v);
                if (el.getAttribute("data-f") === "asker") { e.shower = undefined; e.shown = null; }
                break;
            }
            case "ecard": { const e = ui.sheet.draft; e.cards[Number(el.getAttribute("data-k"))] = el.getAttribute("data-card"); e.shown = null; break; }
            case "epile": {
                const e = ui.sheet.draft;
                const id = el.getAttribute("data-card");
                e.cards = e.cards.includes(id) ? e.cards.filter((x) => x !== id) : e.cards.concat(id);
                break;
            }
            case "eshower": { const e = ui.sheet.draft; e.shower = v === "none" ? null : Number(v); e.shown = null; break; }
            case "eshown": ui.sheet.draft.shown = el.getAttribute("data-card") || null; break;
            case "save-entry": saveEntry(g); break;
            case "clock": g.clocks = Math.max(0, Math.min(8, (g.clocks || 0) + Number(v))); touch(g); break;
            case "export": exportGame(g); return false;
            default: return false;
        }
        return true;
    }

    function saveSetup() {
        const d = ui.draft;
        if (setupErrors(d).length) return;
        let g = d.id ? store.games.find((x) => x.id === d.id) : null;
        const fields = {
            name: d.name.trim() || "Ván Clue", mode: d.mode, players: d.players.map((p) => p.trim()), me: d.me, dealer: d.dealer,
            weaponsOff: d.six ? d.weaponsOff.slice() : [], handSizes: d.handSizes.slice(), pileSize: d.mode === "advanced" ? d.pileSize : 0, myHand: d.myHand.slice(),
        };
        if (g) {
            const structural = g.players.length !== fields.players.length || (g.weaponsOff || []).join() !== fields.weaponsOff.join() || g.mode !== fields.mode;
            if (structural && g.log.length && !confirm("Đổi số người / chế độ / vũ khí sẽ xoá nhật ký và đánh dấu tay của ván này. Tiếp tục?")) return;
            if (structural) { g.log = []; g.marks = {}; }
            Object.assign(g, fields);
        } else {
            g = Object.assign({ id: "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), created: Date.now(), marks: {}, log: [], clocks: 0, notes: "" }, fields);
            store.games.push(g);
        }
        store.current = g.id;
        ui.screen = "game";
        ui.tab = "grid";
        touch(g);
    }

    function saveEntry(g) {
        const d = ui.sheet.draft;
        let e;
        if (d.type === "suggest") e = { type: "suggest", asker: d.asker, cards: d.cards.slice(), shower: d.shower === undefined ? null : d.shower, shown: d.shown || null };
        else if (d.type === "accuse") e = { type: "accuse", who: d.who, cards: d.cards.slice() };
        else e = { type: "police", cards: d.cards.slice() };
        if (d.index != null) g.log[d.index] = e;
        else g.log.push(e);
        ui.sheet = null;
        ui.tab = ui.tab === "notes" ? "grid" : ui.tab;
        touch(g);
    }

    function exportGame(g) {
        const blob = new Blob([JSON.stringify(g, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "clue-notes-" + g.name.replace(/[^\p{L}\p{N}]+/gu, "-") + ".json";
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    function importFile(file) {
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const g = JSON.parse(reader.result);
                if (!Array.isArray(g.players) || !Array.isArray(g.log) || !Array.isArray(g.handSizes)) throw new Error("thiếu dữ liệu ván");
                g.id = "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
                g.marks = g.marks || {};
                g.myHand = g.myHand || [];
                store.games.push(g);
                store.current = g.id;
                ui.screen = "game";
                touch(g);
                render();
            } catch (e) {
                alert("Không nhập được tệp: " + e.message);
            }
        };
        reader.readAsText(file);
    }

    document.addEventListener("click", (ev) => {
        const el = ev.target.closest("[data-act]");
        if (!el || el.disabled || el.tagName === "INPUT") return;
        const scroller = document.querySelector(".grid-wrap");
        const sx = scroller ? scroller.scrollLeft : 0;
        const sy = window.scrollY;
        const sheetEl = document.querySelector(".sheet");
        const sheetY = sheetEl ? sheetEl.scrollTop : 0;
        const hadSheet = !!ui.sheet;
        if (act(el, ev)) {
            render();
            const s2 = document.querySelector(".grid-wrap");
            if (s2) s2.scrollLeft = sx;
            if (typeof window.scrollTo === "function") try { window.scrollTo(0, sy); } catch (e) { /* jsdom-like envs */ }
            const sh2 = document.querySelector(".sheet");
            if (sh2 && hadSheet) sh2.scrollTop = sheetY;
        }
    });

    document.addEventListener("input", (ev) => {
        const el = ev.target;
        const k = el.getAttribute && el.getAttribute("data-in");
        if (!k) return;
        const d = ui.draft;
        const i = Number(el.getAttribute("data-i"));
        if (k === "gname") d.name = el.value;
        else if (k === "pname") d.players[i] = el.value;
        else if (k === "notes") {
            const g = cur();
            g.notes = el.value;
            g.updated = Date.now();
            save();
        } else return;
        if (k === "pname") refreshSetupMessages();
    });

    document.addEventListener("change", (ev) => {
        const el = ev.target;
        if (el.getAttribute && el.getAttribute("data-act") === "import") {
            if (el.files && el.files[0]) importFile(el.files[0]);
            return;
        }
        const k = el.getAttribute && el.getAttribute("data-in");
        const d = ui.draft;
        if (!k || !d) return;
        const i = Number(el.getAttribute("data-i"));
        if (k === "hsize") { d.handSizes[i] = Math.max(0, Math.round(Number(el.value) || 0)); d.auto = false; recompute(d); }
        else if (k === "me") d.me = i;
        else if (k === "dealer") { d.dealer = Number(el.value); recompute(d); }
        else if (k === "six") { d.six = el.checked; d.auto = true; recompute(d); }
        else if (k === "pname" || k === "gname") return;
        render();
    });

    // Re-render setup without stealing focus from the name input being typed in.
    function refreshSetupMessages() {
        const focused = document.activeElement;
        const idx = focused && focused.getAttribute && focused.getAttribute("data-i");
        const kind = focused && focused.getAttribute && focused.getAttribute("data-in");
        const pos = focused && focused.selectionStart;
        render();
        if (kind) {
            const el = document.querySelector(`[data-in="${kind}"][data-i="${idx}"]`);
            if (el) {
                el.focus();
                try { el.setSelectionRange(pos, pos); } catch (e) { /* number inputs */ }
            }
        }
    }

    render();
    window.ClueNotesApp = { render, ui, get store() { return store; } };
})();
