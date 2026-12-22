/* Ano Novo 26/27: cardápio -> receitas -> ingredientes -> lista de compras.
   A lista de compras nunca é guardada: é sempre calculada a partir do cardápio. */
(() => {
  const CFG = window.APP_CONFIG || {};
  let who = "";
  const TABLES = ["ingredients", "recipes", "recipe_items", "days", "menu", "pendencias", "extras", "people", "activities", "trash", "comments", "private", "buys"];
  const OPTIONAL = new Set(["people", "activities", "trash", "comments", "private", "buys"]);
  const TABS = ["start", "menu", "recipes", "home", "fun", "shop", "take", "mine", "pend", "cfg", "help", "log"];
  const SEC = { start: "inicio", menu: "plano", recipes: "plano", home: "plano", fun: "plano", shop: "compras", take: "levar", mine: "minha", pend: "pend", cfg: "cfg", help: "cfg", log: "cfg" };
  const TITLE = { start: "Início", menu: "Cardápio", recipes: "Receitas", home: "Casa", fun: "Entretenimento", shop: "Compras", take: "Levar", mine: "Minha parte", pend: "Dúvidas", cfg: "Ajustes", help: "Como funciona", log: "Histórico" };
  const PREFIX = "an_";
  const LS_KEY = "ano-novo-2627";
  const VEG = "Opção vegetariana";
  const SIDE = "Acompanhamento";   // entra por dia, junto do prato principal
  const BLOCKS = ["Jantar", VEG, SIDE, "Café da manhã", "Snacks", "Sobremesa", "Bebidas", "Casa"];
  const FOOD = BLOCKS.filter(b => b !== "Casa");
  const WHEN = ["Black Friday (27/11)", "Antes da viagem", "Lá, durante a semana", "A definir"];
  // nomes antigos, para os dados que ainda não foram renomeados no banco
  const WHEN_OLD = { "Antecipado, se congelar": "Antes da viagem", "Semana da viagem (até 26/12)": "Antes da viagem", "Compra à parte": "Antes da viagem", "Fresco / repor lá": "Lá, durante a semana", "A confirmar": "A definir" };
  const SEC_OLD = { "Mercado": "Mercearia", "Açougue / Peixaria": "Açougue e peixaria", "Casa": "Casa e descartáveis", "Feira": "Hortifruti" };
  // Black Friday é uma marcação por cima do momento real: até BF_UNTIL o item aparece no grupo da Black Friday, depois volta para o momento dele
  const BF = WHEN[0], BF_UNTIL = "2026-11-30";
  const bfCol = () => !client || !S.ingredients[0] || "bf" in S.ingredients[0];
  const bfLive = () => new Date().toLocaleDateString("sv") <= BF_UNTIL;
  const realWhen = i => { const w = WHEN_OLD[i.when_buy] || i.when_buy || ""; return bfCol() && w === BF ? "Antes da viagem" : w; };
  const isBF = i => bfCol() ? !!i.bf || i.when_buy === BF : i.when_buy === BF;
  const whenOf = i => bfCol() ? (isBF(i) && bfLive() ? BF : realWhen(i)) : (WHEN_OLD[i.when_buy] || i.when_buy || "");
  const secOf = i => SEC_OLD[i.sector] || i.sector || "";
  const isFreeze = i => !!i.can_freeze || i.when_buy === "Antecipado, se congelar";
  const SECTORS = ["Mercearia", "Temperos", "Liberdade", "Hortifruti", "Frios e laticínios", "Açougue e peixaria", "Padaria", "Bebidas", "Congelados", "Casa e descartáveis"];

  const HOME = "Alguém leva pronto";
  const isHome = i => !!i.from_home || i.when_buy === HOME;
  const isAtHouse = i => !!i.at_house;   // já existe na casa alugada: não entra em compras nem em levar
  const hasHouse = () => !client || !S.ingredients[0] || "at_house" in S.ingredients[0];
  const S = Object.fromEntries(TABLES.map(t => [t, []]));
  const ui = { tab: localStorage.getItem("an-tab") || "start", open: new Set(), group: "sector", fWho: "", fStatus: "todo", fRev: "", fSector: "", fStore: "", fWhen: "", fType: "", tWho: "", tStatus: "todo", mStatus: "", mSector: "", pStatus: "todo", pRec: "", rq: "", rBlock: "", rIn: "", rRev: "", q: "", me: "", menuView: localStorage.getItem("an-menu-view") || "list" };
  if (!TABS.includes(ui.tab)) ui.tab = "start";
  let client = null, renderPending = false, needsSetup = false, noTrash = false, noComments = false, noPrivate = false, noBuys = false, TOT = new Map(), revMap = new Map();

  const $ = s => document.querySelector(s);
  const view = $("#view");
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const uid = () => crypto.randomUUID();
  const nf = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  const get = (t, id) => S[t].find(r => r.id === id);
  const byPos = (a, b) => (a.pos ?? 0) - (b.pos ?? 0);
  const nextPos = t => S[t].reduce((m, r) => Math.max(m, r.pos ?? 0), 0) + 1;

  function toast(msg, undoId, undoFn) {
    const el = $("#toast"); el.textContent = msg; toast.undo = undoFn || null;
    if (undoId) el.insertAdjacentHTML("beforeend", ` <button class="link" data-act="restore" data-id="${undoId}">Desfazer</button>`);
    else if (undoFn) el.insertAdjacentHTML("beforeend", ` <button class="link" data-act="undo-fn">Desfazer</button>`);
    el.classList.add("on");
    clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), undoId || undoFn ? 10000 : 3800);
  }
  // a coluna existe no banco? (permite publicar o site antes de atualizar o banco)
  const hasCol = (t, c) => !client || !S[t][0] || c in S[t][0];

  /* ---------- persistência ---------- */
  function saveLocal() { if (!client) localStorage.setItem(LS_KEY, JSON.stringify(S)); }
  /* Fila de gravação: cada alteração vira um trabalho pequeno, só com o campo que mudou.
     Sem conexão, a fila fica guardada no aparelho e é reenviada sozinha. */
  const QKEY = "an-queue";
  let queue = []; try { queue = JSON.parse(localStorage.getItem(QKEY)) || []; } catch { queue = []; }
  let busy = false, current = Promise.resolve();
  function saved() {
    const el = $("#sync"); if (!el) return;
    el.hidden = false; el.classList.add("ok"); el.textContent = "Salvo";
    clearTimeout(saved.t); saved.t = setTimeout(() => { el.classList.remove("ok"); syncBadge(); }, 1300);
  }
  function syncBadge() {
    const el = $("#sync"); if (!el) return;
    if (queue.length) el.classList.remove("ok"); else if (el.classList.contains("ok")) return;
    el.hidden = !queue.length;
    el.textContent = queue.length === 1 ? "1 alteração guardada, aguardando conexão" : `${queue.length} alterações guardadas, aguardando conexão`;
  }
  const saveQueue = () => { localStorage.setItem(QKEY, JSON.stringify(queue)); syncBadge(); };
  function enqueue(job) { if (!client) { saveLocal(); return Promise.resolve(); } queue.push(job); saveQueue(); return flush(); }
  function flush() {
    if (!client) return Promise.resolve();
    if (busy) return current;
    busy = true;
    current = (async () => {
      let sent = 0;
      try { while (queue.length) {
        const j = queue[0]; let error = null;
        try {
          const q = client.from(PREFIX + j.table);
          ({ error } = j.op === "put" ? await q.upsert(j.data) : j.op === "patch" ? await q.update(j.data).eq("id", j.id) : await q.delete().eq("id", j.id));
        } catch (e) { error = e; }
        if (error) {
          if (!navigator.onLine || /fetch|network|load failed/i.test(String(error.message || error))) break;
          console.error(error); toast("Uma alteração foi recusada pelo banco e não foi salva.");
        }
        queue.shift(); saveQueue(); if (!error) sent++;
      } } finally { busy = false; if (sent && !queue.length) saved(); }
    })();
    return current;
  }
  // o que ainda está na fila vale mais do que o que veio do banco
  function applyQueue() {
    for (const j of queue) {
      const t = j.table; if (!S[t]) continue;
      if (j.op === "patch") { const r = get(t, j.id); if (r) Object.assign(r, j.data); }
      else if (j.op === "put") { const r = get(t, j.data.id); r ? Object.assign(r, j.data) : S[t].push(j.data); }
      else removeLocal(t, j.id);
    }
  }
  const persist = (table, row) => enqueue({ op: "put", table, data: row });
  const persistPatch = (table, id, data) => enqueue({ op: "patch", table, id, data });
  const persistDelete = (table, id) => enqueue({ op: "del", table, id });
  function update(table, id, patch, force) {
    const row = get(table, id); if (!row) return;
    Object.assign(row, patch); persistPatch(table, id, patch); render(force);
  }
  function add(table, row, force = true) { S[table].push(row); persist(table, row); render(force); return row; }
  function removeLocal(table, id) { const i = S[table].findIndex(r => r.id === id); if (i >= 0) S[table].splice(i, 1); }
  const KIND = { recipes: "Receita", ingredients: "Ingrediente", activities: "Atividade", extras: "Item", pendencias: "Dúvida", recipe_items: "Ingrediente de receita", comments: "Comentário", people: "Pessoa" };
  function remove(table, id) {
    const row = get(table, id); if (!row) return;
    const pay = { [table]: [row] };
    if (table === "recipes") { pay.recipe_items = S.recipe_items.filter(r => r.recipe_id === id); pay.menu = S.menu.filter(r => r.recipe_id === id); pay.pendencias = S.pendencias.filter(r => r.recipe_id === id); }
    // a conversa vai junto: o banco apaga os comentários em cascata
    const pids = new Set((table === "pendencias" ? [row] : pay.pendencias || []).map(p => p.id)); if (pids.size) pay.comments = S.comments.filter(c => pids.has(c.pend_id));
    if (table === "ingredients") pay.recipe_items = S.recipe_items.filter(r => r.ingredient_id === id);
    if (table === "activities") pay.extras = S.extras.filter(r => r.activity_id === id);
    { const ii = new Set((pay.ingredients || []).map(r => r.id)), xi = new Set((pay.extras || []).map(r => r.id)); if (ii.size || xi.size) pay.buys = S.buys.filter(b => ii.has(b.ingredient_id) || xi.has(b.extra_id)); }
    let label = row.name || row.item || row.subject || (row.body ? `Comentário: ${String(row.body).slice(0, 40)}` : "");
    if (table === "recipe_items") label = `${(get("ingredients", row.ingredient_id) || {}).name || "Item"} em ${(get("recipes", row.recipe_id) || {}).name || "receita"}`;
    const keep = KIND[table] && !noTrash;
    let tid = null;
    if (keep) { const t = { id: uid(), tbl: table, label, payload: pay, deleted_by: who, deleted_at: new Date().toISOString() }; S.trash.push(t); persist("trash", t); tid = t.id; }
    for (const [t, rows] of Object.entries(pay)) rows.forEach(r => removeLocal(t, r.id));
    persistDelete(table, id); render(true);
    if (keep) toast(`${label} foi para a lixeira.`, tid);
  }
  async function restore(id) {
    const t = get("trash", id); if (!t) return;
    const ok = { recipe_items: r => get("recipes", r.recipe_id) && get("ingredients", r.ingredient_id), menu: r => get("recipes", r.recipe_id) && get("days", r.day_id), comments: r => get("pendencias", r.pend_id), buys: r => !noBuys && (r.ingredient_id ? get("ingredients", r.ingredient_id) : get("extras", r.extra_id)) };
    let skipped = 0;
    for (const tb of ["people", "ingredients", "recipes", "activities", "recipe_items", "menu", "extras", "buys", "pendencias", "comments"]) for (const r of (t.payload[tb] || [])) {
      if (ok[tb] && !ok[tb](r)) { skipped++; continue; }
      if (tb === "extras" && r.activity_id && !get("activities", r.activity_id)) r.activity_id = null;
      if (tb === "pendencias" && r.recipe_id && !get("recipes", r.recipe_id)) r.recipe_id = null;
      if (!get(tb, r.id)) S[tb].push(r);
      await persist(tb, r);
    }
    removeLocal("trash", id); persistDelete("trash", id); render(true);
    toast(skipped ? `${t.label} voltou, menos ${skipped} ligações com coisas que não existem mais.` : `${t.label} voltou.`);
  }

  async function fetchAll() {
    const res = await Promise.all(TABLES.map(t => client.from(PREFIX + t).select("*")));
    res.forEach((r, i) => {
      const t = TABLES[i];
      if (!r.error) S[t] = r.data;
      else if (OPTIONAL.has(t)) { needsSetup = true; S[t] = []; if (t === "trash") noTrash = true; if (t === "comments") noComments = true; if (t === "private") noPrivate = true; if (t === "buys") noBuys = true; }
      else throw r.error;
    });
    const has = (t, c) => !S[t][0] || c in S[t][0];
    if (!has("recipes", "reviewed") || !has("ingredients", "paid") || !has("extras", "store") || !has("ingredients", "bought_by") || !has("ingredients", "can_freeze") || !has("recipes", "brought") || !has("recipe_items", "checked_by") || !has("ingredients", "bf") || !has("ingredients", "at_house") || !has("recipe_items", "kind") || !has("pendencias", "created_at") || !has("recipe_items", "src")) needsSetup = true;
    applyQueue();
  }
  // ao voltar para o site: envia o que ficou na fila e busca o que os outros mudaram
  async function refresh() {
    if (!client) return;
    await flush();
    try { needsSetup = noTrash = noComments = noPrivate = noBuys = false; await fetchAll(); await loadSeen(); render(false); } catch (e) { console.error(e); }
  }
  async function loadAll() {
    if (client) {
      await flush();
      await fetchAll();
      client.channel("an-all").on("postgres_changes", { event: "*", schema: "public" }, p => {
        const t = p.table.startsWith(PREFIX) ? p.table.slice(PREFIX.length) : null;
        if (!t || !S[t]) return;
        if (p.eventType === "DELETE") removeLocal(t, p.old.id);
        else { const cur = get(t, p.new.id); cur ? Object.assign(cur, p.new) : S[t].push(p.new); }
        render(false);
      }).subscribe();
    } else {
      let data = null;
      try { data = JSON.parse(localStorage.getItem(LS_KEY)); } catch { /* recomeça do zero */ }
      if (!data) { try { const r = await fetch("private/seed.json"); if (r.ok) data = await r.json(); } catch { /* sem dados iniciais */ } }
      if (data) TABLES.forEach(t => { S[t] = data[t] || []; });
      // dados antigos: cada gincana era uma linha solta; agora é uma atividade com itens
      S.extras.filter(e => e.grp === "Gincanas").forEach(e => S.activities.push({ id: e.id, name: e.item, notes: "", pos: e.pos }));
      S.extras = S.extras.filter(e => e.grp !== "Gincanas");
      saveLocal();
    }
  }

  /* ---------- cálculo ---------- */
  const CAFE = "Café da manhã";
  function recipeCount(r) {
    if (r.block === CAFE) return S.days.some(d => d.breakfast) ? 1 : 0;
    return (r.weekly ? 1 : 0) + S.menu.filter(m => m.recipe_id === r.id).length;
  }
  function dayLabel(d, long) {
    const [y, m, dd] = d.date.split("-").map(Number);
    const wk = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][new Date(y, m - 1, dd).getDay()];
    return long ? { wk, dd, mon: ["", "jan", "", "", "", "", "", "", "", "", "", "", "dez"][m] || m } : `${wk} ${String(dd).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
  }
  function recipeStatus(r) {
    const ds = S.menu.filter(m => m.recipe_id === r.id).map(m => get("days", m.day_id)).filter(Boolean)
      .sort((a, b) => a.date.localeCompare(b.date)).map(d => dayLabel(d));
    if (r.block === CAFE) { const n = S.days.filter(d => d.breakfast).length; return n ? { text: `${n} ${n === 1 ? "dia" : "dias"} com café`, idea: false } : { text: "nenhum dia com café marcado", idea: true }; }
    if (r.weekly) ds.unshift("semana toda");
    if (r.brought && ds.length) ds.push("levada pronta");
    return ds.length ? { text: ds.join(", "), idea: false } : { text: "fora do cardápio", idea: true };
  }
  // De onde vem cada linha de receita: "" = comprar, "take" = alguém traz de casa, "house" = a casa de lá já tem.
  // Vale só para a quantidade daquela receita; as outras receitas do mesmo ingrediente continuam nas compras.
  const SRC = () => hasCol("recipe_items", "src");
  const lineEntries = kind => !SRC() ? [] : S.recipe_items.filter(it => it.src === kind).map(it => {
    const r = get("recipes", it.recipe_id), g = get("ingredients", it.ingredient_id), c = r && !r.brought ? recipeCount(r) : 0;
    return c && g ? { k: "l", r: { id: it.id, name: g.name, owner: it.src_by || "", unit: g.unit, qty: (Number(it.qty) || 0) * c, rec: r, ing: g, done: !!it.src_done } } : null;
  }).filter(Boolean);
  function shopping() {
    const counts = new Map(S.recipes.map(r => [r.id, r.brought ? 0 : recipeCount(r)]));
    const tot = new Map();
    for (const it of S.recipe_items) {
      const c = counts.get(it.recipe_id) || 0; if (!c) continue;
      if (SRC() && it.src) continue;   // alguém traz ou a casa já tem, só nesta receita: fica fora do total a comprar
      const e = tot.get(it.ingredient_id) || { qty: 0, uses: [] };
      e.qty += (Number(it.qty) || 0) * c;
      const r = get("recipes", it.recipe_id);
      e.uses.push({ id: r.id, name: r.name, qty: it.qty, times: c, it: it.id, by: SRC() ? it.src_by || "" : "" });
      tot.set(it.ingredient_id, e);
    }
    return tot;
  }
  // Quem compra: cada linha de receita pode ter o próprio nome (src_by); sem ele vale o responsável do ingrediente inteiro.
  // splitOf devolve quanto cabe a cada um ("" = sem responsável); effOwn junta os nomes para filtros, grupos e iniciais.
  const splitOf = g => { const e = TOT && TOT.get(g.id), m = new Map(); if (e && !isHome(g) && !isAtHouse(g)) for (const u of e.uses) { const k = u.by || g.owner || ""; m.set(k, (m.get(k) || 0) + (Number(u.qty) || 0) * u.times); } return m; };
  const effOwn = g => { const names = [...new Set([...splitOf(g).keys()].flatMap(k => owners(k)))]; return !names.length ? g.owner || "" : names.includes("Todos") ? "Todos" : names.join(", "); };
  const ownOf = en => en.k === "i" ? effOwn(en.r) : en.r.owner;
  const shareOf = (g, who2) => [...splitOf(g)].filter(([k]) => isMine(k, who2)).reduce((a, [, q]) => a + q, 0);
  const splitText = (g, unit) => [...splitOf(g)].map(([k, q]) => k ? `${k} ${fmtQty(q, unit)}` : `${fmtQty(q, unit)} sem responsável`).join(" · ");
  // o ingrediente inteiro estava como "alguém traz" ou "a casa já tem": cada receita passa a guardar a própria marca
  function unwhole(g) {
    const whole = isAtHouse(g) ? "house" : isHome(g) ? "take" : ""; if (!whole) return;
    const was = whole === "take" && iDone(g);
    S.recipe_items.filter(x => x.ingredient_id === g.id && !x.src).forEach(x => { const q = { src: whole, src_by: whole === "take" ? g.owner || "" : "", src_done: was }; Object.assign(x, q); persistPatch("recipe_items", x.id, q); });
    const gp = { from_home: false }; if (hasHouse()) gp.at_house = false; if (g.when_buy === HOME) gp.when_buy = "A definir";
    if (whole === "take") { gp.owner = ""; gp.bought = false; buysOf("i", g.id).forEach(b => { removeLocal("buys", b.id); persistDelete("buys", b.id); }); }
    Object.assign(g, gp); persistPatch("ingredients", g.id, gp);
  }
  // foto de um ingrediente (ele, as linhas de receita e as compras registradas) para o botão Desfazer
  const snapIng = g => ({ id: g.id, g: { ...g }, lines: S.recipe_items.filter(x => x.ingredient_id === g.id).map(x => ({ ...x })), buys: S.buys.filter(b => b.ingredient_id === g.id).map(b => ({ ...b })) });
  function restoreIng(u) {
    // só os campos que essas ações mexem: o que outra pessoa editou no mesmo item nesse meio-tempo (quantidade, conferência, observação) fica como está
    const F = { ingredients: ["from_home", "at_house", "when_buy", "owner", "bought"], recipe_items: ["src", "src_by", "src_done"], buys: ["who", "qty", "paid", "kind", "done"] };
    const diff = (t, row, old) => { const q = {}; for (const k of F[t]) { if (k in old) { if (row[k] !== old[k]) q[k] = old[k]; } else if (row[k]) q[k] = typeof row[k] === "boolean" ? false : typeof row[k] === "number" ? 0 : ""; } return q; };
    const fix = (t, old) => { const row = get(t, old.id); if (!row) return; const q = diff(t, row, old); if (Object.keys(q).length) { Object.assign(row, q); persistPatch(t, row.id, q); } };
    fix("ingredients", u.g); u.lines.forEach(l => fix("recipe_items", l));
    if (!noBuys) {
      // linhas novas: só apaga as que esta ação pode ter criado (quantidade solta, ou compra em meu nome); a compra que outra pessoa registrou nesse meio-tempo fica
      S.buys.filter(b => b.ingredient_id === u.id && !u.buys.some(o => o.id === b.id) && (b.kind || norm(b.who) === norm(myName()))).forEach(b => { removeLocal("buys", b.id); persistDelete("buys", b.id); });
      u.buys.forEach(o => { if (get("buys", o.id)) fix("buys", o); else { S.buys.push({ ...o }); persist("buys", { ...o }); } });
    }
    render(true); toast("Desfeito: voltou como estava.");
  }
  const undoFor = u => () => restoreIng(u);
  // todas as receitas com o mesmo comprador: volta a valer um responsável só, do ingrediente inteiro
  function normOwner(g) {
    if (!g || isHome(g) || isAtHouse(g)) return;
    const l = S.recipe_items.filter(x => x.ingredient_id === g.id && !x.src); if (!l.length) return;
    const by = l[0].src_by || ""; if (!by || !l.every(x => (x.src_by || "") === by)) return;
    l.forEach(x => { x.src_by = ""; persistPatch("recipe_items", x.id, { src_by: "" }); });
    if (g.owner !== by) { g.owner = by; persistPatch("ingredients", g.id, { owner: by }); }
  }
  // quanto das compras ainda não tem nome na própria receita (é o que o responsável do ingrediente cobre)
  const restQty = g => { const e = TOT && TOT.get(g.id); return !e ? 0 : e.uses.filter(u => !u.by).reduce((a, u) => a + (Number(u.qty) || 0) * u.times, 0); };
  const hasLineBy = g => { const e = TOT && TOT.get(g.id); return !!e && e.uses.some(u => u.by); };
  // o responsável do ingrediente inteiro desce para cada receita que ainda não tinha nome próprio
  function spreadOwner(g) {
    if (!g || !g.owner || isHome(g) || isAtHouse(g)) return;
    S.recipe_items.filter(x => x.ingredient_id === g.id && !x.src && !x.src_by).forEach(x => { x.src_by = g.owner; persistPatch("recipe_items", x.id, { src_by: g.owner }); });
    g.owner = ""; persistPatch("ingredients", g.id, { owner: "" });
  }
  // Conferência: cada linha de receita guarda quem conferiu (checked_by). A receita está conferida quando todas as linhas estão.
  const CK = () => hasCol("recipe_items", "checked_by");
  const checkers = it => String(it.checked_by || "").split(",").map(x => x.trim()).filter(Boolean);
  const isChk = it => checkers(it).length > 0;
  const isRev = r => { if (!CK()) return !!r.reviewed; if (r.brought) return true; const l = S.recipe_items.filter(i => i.recipe_id === r.id); return l.length > 0 && l.every(isChk); };
  const LEAF = `<svg class="leaf" viewBox="0 0 24 24" role="img" aria-label="opção vegetariana"><path d="M5 19c0-8 5-13 14-14 0 9-5 14-13 14M5 19l7-7"/></svg>`;
  const LEAF_H = LEAF.replace('role="img" aria-label="opção vegetariana"', 'aria-hidden="true"');
  const vegRows = r => S.recipe_items.filter(i => i.recipe_id === r.id && i.veg === "sim").sort(byPos);
  const vegItems = r => vegRows(r).map(i => (get("ingredients", i.ingredient_id) || {}).name).filter(Boolean);
  const dayRecs = d => S.menu.filter(m => m.day_id === d.id).sort(byPos).map(m => get("recipes", m.recipe_id)).filter(Boolean);
  // o que a pessoa vegetariana come no dia: receitas à parte e ingredientes com folha
  const dayVeg = d => dayRecs(d).flatMap(r => r.block === VEG ? [r.name] : vegItems(r)).join(", ");
  // "ok" = tem alternativa e ela está conferida; "pend" = tem, mas falta conferir; "miss" = não tem
  const dayVegState = d => { const rs = dayRecs(d), any = rs.some(r => r.block === VEG || vegRows(r).length);
    if (!any) return String(d.veg_option || "").trim() ? "pend" : "miss"; if (!CK()) return "ok";
    return rs.some(r => r.block === VEG ? isRev(r) : vegRows(r).some(isChk)) ? "ok" : "pend"; };
  const vegTag = d => { const st = dayVegState(d); return st === "miss" ? `<span class="tag sug">falta opção vegetariana</span>` : `<span class="vegline ${st}">${LEAF}<span>${esc(dayVeg(d) || cut(d.veg_option, 60))}${st === "pend" ? " (a conferir)" : ""}</span></span>`; };
  // ingrediente -> receitas do cardápio que usam ele e ainda não foram conferidas
  function unreviewed() {
    const m = new Map();
    for (const it of S.recipe_items) {
      const r = get("recipes", it.recipe_id);
      if (!r || r.brought || r.block === "Casa" || !recipeCount(r) || (CK() ? isChk(it) : r.reviewed)) continue;
      const l = m.get(it.ingredient_id) || []; if (!l.includes(r.name)) l.push(r.name); m.set(it.ingredient_id, l);
    }
    return m;
  }
  const NOPL = new Set(["un", "g", "kg", "l", "ml", "cm"]);
  function unitPl(u, q) {
    if (!(q >= 2) || !u) return u;
    const [w, ...rest] = String(u).split(" ");
    if (NOPL.has(w.toLowerCase()) || /s$/i.test(w)) return u;
    const p = /[rz]$/i.test(w) ? w + "es" : /[aeiouáéíóúãõâêô]$/i.test(w) ? w + "s" : w;
    return [p, ...rest].join(" ");
  }
  // gramas (ou ml) por xícara, só para o que tem medida conhecida
  const DENS = [[/farinha/, 120], [/acucar mascavo/, 180], [/acucar de confeiteiro/, 120], [/acucar/, 200], [/manteiga|margarina/, 225], [/amido|maisena/, 120],
    [/chocolate em po|cacau/, 90], [/aveia/, 90], [/arroz/, 185], [/leite condensado/, 300], [/leite|agua|creme de leite|oleo|azeite/, 240], [/mel/, 340],
    [/queijo ralado|parmesao/, 100], [/gotas de chocolate|chocolate/, 170]];
  const dens = ing => (ing && /^(g|ml)$/i.test(ing.unit || "") && (DENS.find(([re]) => re.test(norm(ing.name))) || [])[1]) || 0;
  // "2 xícaras" ou "3 colheres de sopa" de um ingrediente com medida conhecida viram g ou ml
  const cupUnit = u => { const k = norm(u); return /^(xic|xicara|xicaras|xic\.|cup|cups)$/.test(k) ? 1 : /^(cs|colher|colheres|colher de sopa|colheres de sopa|c\. sopa|c sopa)$/.test(k) ? 1 / 16 : 0; };
  const densByName = name => (DENS.find(([re]) => re.test(norm(name))) || [])[1] || 0;
  const isLiquid = name => /leite|agua|creme de leite|oleo|azeite|suco|caldo|vinho/.test(norm(name)) && !/condensado|em po/.test(norm(name));
  const unit0 = (cu, n) => cu === 1 ? (n <= 1 ? "xícara" : "xícaras") : (n <= 1 ? "colher de sopa" : "colheres de sopa");
  function cups(ing, qty) {
    const d = dens(ing); if (!d || !qty) return "";
    const n = qty / d;
    if (n < 0.2) { const c = Math.round(n * 16); return c ? `cerca de ${c} ${c === 1 ? "colher de sopa" : "colheres de sopa"}` : ""; }
    const q = Math.round(n * 4) / 4, w = Math.floor(q), f = { 0.25: "1/4", 0.5: "1/2", 0.75: "3/4" }[q - w] || "";
    return `cerca de ${[w || "", f].filter(Boolean).join(" ")} ${q <= 1 ? "xícara" : "xícaras"}`;
  }
  function fmtQty(q, u) {
    if (!q) return "a definir";
    if (u === "g" && q >= 1000) return nf.format(q / 1000) + " kg";
    if (u === "ml" && q >= 1000) return nf.format(q / 1000) + " L";
    return nf.format(q) + " " + unitPl(u, q);
  }
  function findIng(name) { const k = norm(name); return S.ingredients.find(i => norm(i.name) === k); }

  function onScroll() {
    const on = window.scrollY > (ui.tab === "start" ? 240 : 56);
    document.body.classList.toggle("scrolled", on);
  }
  window.addEventListener("scroll", onScroll, { passive: true });

  /* ---------- render ---------- */
  // rascunho = texto digitado num formulário que ainda não foi enviado (ou numa busca): sobrevive ao redesenho da tela
  let noDraft = false;   // ligado por go(): ao trocar de aba, o que estava digitado na aba anterior não vai junto
  const draftKey = el => { const f = el.closest("form[data-form]"); return f ? [ui.tab, f.dataset.form, f.dataset.buy || "", f.dataset.id || f.dataset.pend || f.dataset.item || f.dataset.recipe || f.dataset.activity || "", el.name].join("|") : el.id || ""; };
  const draftEls = () => [...view.querySelectorAll("form[data-form]:not([data-sent]) input[name], form[data-form]:not([data-sent]) textarea[name], form[data-form]:not([data-sent]) select[name], #pend-q")].filter(el => el.type !== "checkbox" && el.type !== "file" && draftKey(el));
  function render(force) {
    const a = document.activeElement;
    if (!force && a && view.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== "checkbox") { renderPending = true; return; }
    const dflt = el => el.tagName === "SELECT" ? (el.options[0] || {}).value : el.defaultValue;
    const drafts = noDraft ? new Map() : new Map(draftEls().filter(el => el.value && el.value !== dflt(el)).map(el => [draftKey(el), el.value]));
    noDraft = false;
    renderPending = false;
    const sec = SEC[ui.tab];
    $("#app").dataset.sec = sec;
    document.querySelectorAll("#tabs button").forEach(b => b.setAttribute("aria-current", b.dataset.sec === sec ? "page" : "false"));
    { const f = forMe(), n = f.tag.length + f.reply.length, b = document.querySelector('#tabs [data-tab="pend"]'); if (b) { b.classList.toggle("badge", n > 0); b.dataset.n = n || ""; b.setAttribute("aria-label", n ? `Dúvidas: ${n} ${n === 1 ? "espera" : "esperam"} você` : "Dúvidas"); } }
    $("#sub").hidden = sec !== "plano";
    $("#top").hidden = ui.tab === "start";
    document.querySelectorAll("#sub button").forEach(b => b.setAttribute("aria-current", b.dataset.tab === ui.tab ? "page" : "false"));
    const y = window.scrollY, shOld = view.querySelector(".sheet"), shY = shOld ? shOld.scrollTop : 0;
    revMap = unreviewed(); bulk.clear(); TOT = shopping();
    view.innerHTML = (needsSetup ? `<p class="warn">Parte das novidades só salva depois que o banco for atualizado: rode, em ordem, os arquivos supabase/migration-02.sql a migration-14.sql que ainda não rodou.</p>` : "") +
      ({ cfg: vCfg, start: vStart, menu: vMenu, recipes: vRecipes, home: vHome, shop: vShop, take: vTake, fun: vFun, pend: vPend, mine: vMine, help: vHelp, log: vLog }[ui.tab])() + (ui.find ? findSheet() : ui.notes ? notesSheet() : "");
    window.scrollTo(0, y);
    const shNew = view.querySelector(".sheet"); if (shNew) shNew.scrollTop = shY;
    document.body.classList.toggle("locked", !!shNew);
    markScroll();
    if (drafts.size) draftEls().forEach(el => { const v = drafts.get(draftKey(el)); if (v !== undefined && el.value === dflt(el)) { el.value = v; if (el.name === "sector") el.dataset.touched = "1"; if (el.id === "pend-q" || el.dataset.act === "ing-hint") el.dispatchEvent(new Event("input", { bubbles: true })); } });
    view.querySelectorAll("input[placeholder]:not([aria-label])").forEach(i => { if (!i.closest("label")) i.setAttribute("aria-label", i.placeholder); });
    $("#top").innerHTML = ui.tab === "start" ? "" : header();
    const hs = ui.tab === "start" ? null : headStat(shopping());
    $("#mini").innerHTML = ui.tab === "start" ? `<strong>Ano Novo 26/27</strong>${FINDBTN}${bellBtn()}` : hs ? `<button class="link home" data-go="start" aria-label="Ir para o início"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5 12 4l8 7.5V20h-5v-5H9v5H4z"/></svg></button><strong>${TITLE[ui.tab]}</strong>${hs.n ? `<span>${hs.d} de ${hs.n}</span>` : ""}<i style="width:${hs.n ? Math.round(100 * hs.d / hs.n) : 0}%"></i>${FINDBTN}${bellBtn()}` : "";
    onScroll();
    if ((ui.tab === "shop" || ui.tab === "take") && ui.q) { filterShop(); window.scrollTo(0, y); }   // a busca muda a altura da lista: repõe a rolagem depois dela
    if (ui.tab === "recipes" && ui.rq) filterRecipes();
    syncHistory();
  }
  // Botão "voltar" do celular: cada troca de tela (aba, receita aberta, janela do dia ou de filtros) vira um passo no histórico
  const navSnap = () => JSON.stringify({ t: ui.tab, r: ui.rec || null, s: ui.sheet || null, f: !!ui.fsheet, b: ui.back || null, q: !!ui.find, n: !!ui.notes });
  let navCur = null, navY = 0;
  function syncHistory() {
    const s = navSnap();
    try {
      if (navCur === null) { history.replaceState({ nav: s, y: 0 }, ""); navCur = s; return; }
      if (s === navCur) return;
      history.replaceState({ nav: navCur, y: navY }, "");   // guarda onde a tela anterior estava rolada
      history.pushState({ nav: s, y: 0 }, ""); navCur = s;
    } catch { navCur = s; }
  }
  window.addEventListener("scroll", () => { navY = window.scrollY; }, { passive: true });
  window.addEventListener("popstate", e => {
    const st = e.state; if (!st || !st.nav) return;
    let o; try { o = JSON.parse(st.nav); } catch { return; }
    if (!TABS.includes(o.t)) return;
    ui.tab = o.t; ui.rec = o.r && get("recipes", o.r) ? o.r : null; ui.sheet = o.s && get("days", o.s) ? o.s : null; ui.fsheet = !!o.f; ui.back = o.b || null; ui.find = !!o.q; ui.notes = !!o.n;
    ui.open.delete("acct"); localStorage.setItem("an-tab", ui.tab);
    navCur = navSnap(); noDraft = true;
    render(true);
    const y = st.y || 0; requestAnimationFrame(() => window.scrollTo(0, y));
  });
  const meName = () => { const names = peopleNames(); return ui.me || names.find(n => norm(n) === norm(who)) || who || names[0] || ""; };
  function headStat(tot) {
    const c = (l, f) => l.filter(f).length, t = ui.tab;
    if (t === "shop") { const l = buyEntries(tot), d = c(l, isDone); return { d, n: l.length, text: `${d} de ${l.length} itens comprados.` }; }
    if (t === "take") { const l = takeEntries(tot), d = c(l, isDone); return { d, n: l.length, text: `${d} de ${l.length} itens separados.` }; }
    if (t === "mine") { const me = meName(), l = [...buyEntries(tot), ...takeEntries(tot)].filter(en => isMine(ownOf(en), me)), d = c(l, en => doneFor(en, me)); return { d, n: l.length, text: me ? `${d} de ${l.length} itens de ${me} prontos.` : "Cadastre as pessoas do grupo." }; }
    if (t === "cfg") return { d: 0, n: 0, text: "Pessoas do grupo, cópia de segurança, lixeira e saída." };
    if (t === "log") return { d: 0, n: 0, text: "Quem mudou o quê, do mais recente ao mais antigo." };
    if (t === "help") return { d: 0, n: 0, text: "O que fazer aqui e o que cada sinal quer dizer." };
    if (t === "pend") { const d = c(S.pendencias, p => p.done); return { d, n: S.pendencias.length, text: `${d} de ${S.pendencias.length} dúvidas resolvidas.` }; }
    if (t === "recipes") { const l = S.recipes.filter(r => recipeCount(r) && r.block !== "Casa"), d = c(l, isRev); return { d, n: l.length, text: `${d} de ${l.length} receitas do cardápio conferidas.` }; }
    if (t === "home") {
      const ids = new Set(S.recipes.filter(r => r.block === "Casa")), ings = new Set(S.recipe_items.filter(i => ids.has(get("recipes", i.recipe_id))).map(i => i.ingredient_id));
      const a = S.ingredients.filter(i => ings.has(i.id)), b = S.extras.filter(e => !e.activity_id), d = c(a, i => iDone(i) || isAtHouse(i)) + c(b, xDone), n = a.length + b.length;
      return { d, n, text: `${d} de ${n} itens da casa resolvidos.` };
    }
    if (t === "fun") { const l = S.extras.filter(e => e.activity_id), d = c(l, xDone); return { d, n: l.length, text: l.length ? `${d} de ${l.length} itens das atividades resolvidos.` : `${S.activities.length} atividades, nenhuma com itens ainda.` }; }
    const days = [...S.days].sort((a, b) => a.date.localeCompare(b.date)), d = c(days, x => S.menu.some(m => m.day_id === x.id));
    let left = "";
    if (days[0]) { const [y, m, dd] = days[0].date.split("-").map(Number), n = Math.ceil((new Date(y, m - 1, dd) - new Date().setHours(0, 0, 0, 0)) / 864e5); if (n > 0) left = n === 1 ? "Falta 1 dia. " : `Faltam ${n} dias. `; }
    return { d, n: days.length, text: `${left}${d} de ${days.length} dias com prato definido.` };
  }
  const initials = n => String(n || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase();
  function acct() {
    const on = ui.open.has("acct"), name = client ? who : "Local";
    return `<span class="acctbox"><button class="avatar" data-act="open" data-key="acct" aria-haspopup="menu" aria-expanded="${on}" aria-label="Conta de ${esc(name)}"><i>${esc(initials(name))}</i><span>${esc(name)}</span></button>
      ${on ? `<span class="amenu" role="menu"><button role="menuitem" data-go="cfg">Ajustes</button><button role="menuitem" data-go="help">Como funciona</button>${client ? `<button role="menuitem" data-act="logout">Sair</button>` : ""}</span>` : ""}</span>`;
  }
  const HWAVE = `<svg class="hwave" viewBox="0 0 900 30" preserveAspectRatio="none" aria-hidden="true">${[0, 1, 2].map(k => { const y = 6 + k * 9, a = k % 2 ? 5 : -5; return `<path d="M-20 ${y} C 60 ${y + a}, 140 ${y - a}, 220 ${y} S 380 ${y + a}, 460 ${y} S 620 ${y - a}, 700 ${y} S 860 ${y + a}, 940 ${y}"/>`; }).join("")}</svg>`;
  function header() {
    const st = headStat(shopping()), pct = st.n ? Math.round(100 * st.d / st.n) : 0, C = 2 * Math.PI * 19;
    return `<div class="top-in">
      <div class="top-row"><button class="link home" data-go="start" aria-label="Ir para o início"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5 12 4l8 7.5V20h-5v-5H9v5H4z"/></svg></button><span class="brand">Ano Novo 26/27</span><span class="tr-r">${FINDBTN}${bellBtn()}${acct()}</span></div>
      <div class="top-main"><div class="top-t"><h1>${TITLE[ui.tab]}</h1>
        <p class="status" aria-live="polite">${st.n && /^\d+ de \d+ /.test(st.text) ? `<b>${st.d}</b> de ${st.n} ${esc(st.text.replace(/^\d+ de \d+ /, "").replace(/\.$/, ""))}` : esc(st.text.replace(/\.$/, ""))}</p></div>
        ${st.n ? `<svg class="ring" viewBox="0 0 48 48" role="img" aria-label="${pct}% concluído"><circle cx="24" cy="24" r="19"/>${pct ? `<circle class="on" cx="24" cy="24" r="19" stroke-dasharray="${(C * pct / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 24 24)"/>` : ""}<text x="24" y="28.5" text-anchor="middle">${pct}%</text></svg>` : ""}</div>
    </div>${HWAVE}`;
  }
  const tick = (t, id, f, val, label) => `<label class="tick"><input type="checkbox" data-act="set" data-t="${t}" data-id="${id}" data-f="${f}" ${val ? "checked" : ""} aria-label="${esc(label)}"><span></span></label>`;

  const inp = (t, id, f, val, extra = "") => `<input data-act="set" data-t="${t}" data-id="${id}" data-f="${f}" value="${esc(val)}" ${extra}>`;
  const chk = (t, id, f, val, label) => `<label class="chk"><input type="checkbox" data-act="set" data-t="${t}" data-id="${id}" data-f="${f}" ${val ? "checked" : ""}><span>${label}</span></label>`;
  const area = (t, id, f, val, ph) => `<textarea data-act="set" data-t="${t}" data-id="${id}" data-f="${f}" rows="2" placeholder="${esc(ph)}">${esc(val)}</textarea>`;
  /* responsáveis: texto "Todos" ou nomes separados por vírgula */
  const owners = v => String(v || "").split(",").map(x => x.trim()).filter(Boolean);
  const isMine = (v, me) => { const o = owners(v); return !!me && (o.includes("Todos") || o.some(n => norm(n) === norm(me))); };
  const peopleNames = () => [...S.people].sort(byPos).map(p => p.name);
  function pickBtn(id, v) {
    return `<button type="button" class="pickbtn ${v ? "" : "none"}" data-act="open" data-key="own-${id}" aria-expanded="${ui.open.has("own-" + id)}">${esc(v || "Definir responsável")}</button>`;
  }
  function pickPanel(t, id, v, fld = "") {
    if (!ui.open.has("own-" + id)) return "";
    const cur = owners(v), names = [...new Set([...peopleNames(), ...cur.filter(n => n !== "Todos")])];
    const box = (n, on) => `<label class="chk"><input type="checkbox" data-act="owner" data-t="${t}" data-id="${id}" data-fld="${fld}" data-name="${esc(n)}" ${on ? "checked" : ""}><span>${esc(n)}</span></label>`;
    return `<div class="pickpanel">${box("Todos", cur.includes("Todos"))}${names.map(n => box(n, cur.includes(n))).join("")}
      <p class="hint">Falta alguém? Adicione em Ajustes, no alto da tela.</p>
      <button type="button" class="ghost" data-act="open" data-key="own-${id}">Pronto</button></div>`;
  }
  const money = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const numIn = v => v ? nf.format(v).replace(/\./g, "") : "";
  function xRow(e, showAct) {
    const a = showAct && e.activity_id ? get("activities", e.activity_id) : null, open = ui.open.has("x-" + e.id), st = xState(e), xpaid = noBuys ? Number(e.paid) || 0 : st.paid;
    return `<li class="xrow ${st.done ? "done" : ""} ${open ? "open" : ""}" data-name="${esc(norm(e.item))}">
      ${tick("extras", e.id, "done", st.done, (e.buy ? "Comprado: " : "Separado: ") + e.item)}
      <button class="xmain" data-act="open" data-key="x-${e.id}" aria-expanded="${open}"><span class="xname">${esc(e.item)}${ownBadge(e.owner)}</span>${subline([e.at_house ? "a casa já tem" : "", a ? esc(a.name) : "", e.buy && ui.tab !== "shop" ? "precisa comprar" : "", e.buy && xpaid ? `R$ ${money.format(xpaid)}` : ""])}</button>
      ${open ? `<div class="xedit">
        <div class="xline">${inp("extras", e.id, "item", e.item, 'aria-label="Nome do item"')}<button class="x" data-act="del" data-t="extras" data-id="${e.id}" aria-label="Excluir ${esc(e.item)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6"/></svg></button></div>
        <div class="xmeta">${pickBtn(e.id, e.owner)}${chk("extras", e.id, "buy", e.buy, "Precisa comprar")}${hasCol("extras", "at_house") ? chk("extras", e.id, "at_house", e.at_house, "A casa já tem") : ""}
        ${e.buy ? `<input class="xstore" data-act="set" data-t="extras" data-id="${e.id}" data-f="store" value="${esc(e.store)}" data-sug="stores" autocomplete="off" placeholder="Loja" aria-label="Loja">` : ""}</div>
        ${e.buy ? buysBlock("x", e, 0, "", false) : ""}
        ${pickPanel("extras", e.id, e.owner)}
        <button class="btn sm xclose" data-act="open" data-key="x-${e.id}">Fechar</button></div>` : ""}
    </li>`;
  }

  /* listas: tudo que é comprar vai para Compras, tudo que é levar vai para Levar */
  const NONE = { when_buy: "A definir", sector: "Sem seção", store: "Sem loja definida", owner: "Sem responsável" };
  /* Compras por pessoa: cada linha de S.buys diz quem comprou (ou separou), quanto e quanto pagou; quantidade vazia = tudo.
     Sem linhas, vale a marca do item (bought/done). Com linhas, elas decidem: resolvido quando alguma é "tudo" ou a soma cobre o total das receitas.
     A marca do item continua sendo gravada, como espelho, para a planilha e para quem ainda não atualizou o site. */
  const EPS = 1e-6;
  // linhas com kind ('take' = alguém traz de casa, 'house' = a casa tem) não são compras: são uma quantidade solta que sai do total a comprar
  const PARTS = () => !noBuys && hasCol("buys", "kind");
  const buysOf = (k, id) => S.buys.filter(b => (k === "i" ? b.ingredient_id : b.extra_id) === id && !b.kind).sort(byPos);
  const partsOf = id => S.buys.filter(b => b.ingredient_id === id && b.kind).sort(byPos);
  // kind 'take_all' / 'house_all': a quantidade escrita já resolve o item, mesmo sem bater com o total das receitas ("levo 4" de manteiga)
  const pBase = b => String(b.kind || "").replace(/_all$/, ""), pAll = b => /_all$/.test(b.kind || "");
  const plainNum = v => String(round3(Number(v) || 0)).replace(".", ",");
  const partTxt = (b, unit) => `${pBase(b) === "take" ? (b.who || "alguém") + " traz" : "a casa tem"} ${pAll(b) ? plainNum(b.qty) + ", e isso já resolve" : fmtQty(Number(b.qty) || 0, unit)}`;
  // o que se compra inteiro (garrafa, pacote, lata, un…) aparece arredondado para cima; peso e volume ficam como estão
  const whole = (v, unit) => v > 0 && !/^(g|kg|mg|ml|l|litros?|colher|xicara|copo)\b/.test(norm(unit || "")) ? Math.ceil(v - 1e-6) : v;
  const partEntries = (kind, tot) => !PARTS() ? [] : S.buys.filter(b => pBase(b) === kind && b.ingredient_id).map(b => { const g = get("ingredients", b.ingredient_id);
    return g && tot.has(g.id) && !isHome(g) && !isAtHouse(g) ? { k: "p", r: { id: b.id, name: g.name, owner: b.who || "", unit: pAll(b) ? "" : g.unit, qty: Number(b.qty) || 0, ing: g, done: !!b.done, all: pAll(b) } } : null; }).filter(Boolean);
  function buyState(k, r, total) {
    const rows = buysOf(k, r.id), full = k === "i" ? Number(total) || 0 : 0, parts = k === "i" && !isHome(r) && !isAtHouse(r) ? partsOf(r.id) : [];
    const off = parts.some(pAll) ? full : Math.min(parts.reduce((t, b) => t + (Number(b.qty) || 0), 0), full), T = Math.max(full - off, 0);   // T = o que sobra para comprar
    const got = rows.reduce((t, b) => t + (b.qty == null ? 0 : Number(b.qty) || 0), 0), all = rows.some(b => b.qty == null);
    const done = rows.length ? all || (T > 0 && got >= T - EPS) || (off > 0 && T <= EPS) : off > 0 && T <= EPS ? true : !!(k === "i" ? r.bought : r.done);
    return { rows, T, full, off, parts, got, done, part: !done && got > 0, rest: all ? 0 : Math.max(T - got, 0), paid: rows.reduce((t, b) => t + (Number(b.paid) || 0), 0), names: [...new Set(rows.map(b => b.who).filter(Boolean))] };
  }
  const totOf = id => (TOT.get(id) || {}).qty || 0;
  const iState = i => buyState("i", i, totOf(i.id)), xState = e => buyState("x", e, 0);
  const iDone = i => iState(i).done, xDone = e => xState(e).done;
  const isDone = en => en.k === "l" || en.k === "p" ? en.r.done : en.k === "i" ? iDone(en.r) : en.k === "r" ? !!en.r.brought_done : xDone(en.r);
  const round3 = v => Math.round(v * 1000) / 1000;
  const buyParent = b => b.ingredient_id ? ["i", "ingredients", "bought", get("ingredients", b.ingredient_id)] : ["x", "extras", "done", get("extras", b.extra_id)];
  // depois de mexer nas compras de um item, a marca dele acompanha
  function syncFlag(k, t, f, r) {
    if (!r) return;
    const st = buyState(k, r, k === "i" ? (shopping().get(r.id) || {}).qty : 0), want = st.rows.length ? st.done : false;
    if (!!r[f] !== want) { r[f] = want; persistPatch(t, r.id, { [f]: want }); }
  }
  function newBuy(k, id, qty) { const b = { id: uid(), ingredient_id: k === "i" ? id : null, extra_id: k === "x" ? id : null, who: myName() || "", qty, paid: 0, pos: nextPos("buys"), ...(PARTS() ? { kind: "", done: false } : {}) }; S.buys.push(b); persist("buys", b); return b; }
  // compra dividida: quanto ainda falta da parte de quem está usando o site (0 = não precisa perguntar "tudo ou só a sua parte")
  function askMine(g, st) {
    const me = myName(); if (!SRC() || !me || isHome(g) || st.off || splitOf(g).size < 2) return 0;
    const got = st.rows.filter(b => norm(b.who) === norm(me)).reduce((a, b) => a + (Number(b.qty) || 0), 0), left = round3(shareOf(g, me) - got);
    return left > 0 && left < st.rest - EPS ? left : 0;
  }
  // o quadradinho: marcar = "peguei o que faltava"; desmarcar = desfaz a última compra registrada
  function toggleDone(k, id, on, noAsk) {
    const t = k === "i" ? "ingredients" : "extras", f = k === "i" ? "bought" : "done", r = get(t, id); if (!r) return;
    if (noBuys) { const patch = { [f]: on }; if (hasCol(t, "bought_by") && (k === "i" || r.buy)) patch.bought_by = on ? (r.bought_by || who) : ""; return update(t, id, patch, true); }
    const T = k === "i" ? (shopping().get(id) || {}).qty || 0 : 0, st = buyState(k, r, T);
    if (on && k === "i" && askMine(r, st) > 0 && !noAsk) { ui.open.add("ask-" + id); return render(true); }
    if (on) { if (!st.done || !st.rows.length) newBuy(k, id, T > 0 && st.rest > 0 ? whole(round3(st.rest), r.unit) : null); }
    else {
      const last = st.rows[st.rows.length - 1];
      if (last && Number(last.paid)) { ui.open.add(k === "i" ? id : "x-" + id); render(true); return toast("Essa compra tem valor pago. Para desmarcar, apague a compra dentro do item."); }
      if (last) { removeLocal("buys", last.id); persistDelete("buys", last.id); }
      else if (st.off > 0) { ui.open.add(id); render(true); return toast("Saiu das compras porque alguém traz ou a casa tem. Para voltar, abra o item e use Voltar para as compras."); }
    }
    if (!on && !buysOf(k, id).length) { if (r[f]) { r[f] = false; persistPatch(t, id, { [f]: false }); } } else syncFlag(k, t, f, r);
    render(true);
  }
  const TRASH = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6"/></svg>`;
  // quem comprou (ou separou), quanto e por quanto: uma linha por pessoa
  function buysBlock(k, r, T, unit, home) {
    if (noBuys) return `<p class="hint wide">Para registrar quem comprou e quanto pagou, o banco precisa do arquivo supabase/migration-12.sql.</p>`;
    const st = buyState(k, r, T), did = home ? "separado" : "comprado", q = v => String(round3(v)).replace(".", ",");
    const sum = k !== "i" || !st.rows.length ? "" : st.done ? `Tudo ${did}.` : T > 0 ? `${did.replace(/^./, c => c.toUpperCase())}: ${q(st.got)} de ${fmtQty(st.T, unit)}. Falta ${fmtQty(st.rest, unit)}.` : "";
    return `<div class="buys wide" role="group" aria-label="${home ? "Quem separou" : "Compras registradas"}">
      <p class="buys-h"><b>${home ? "Separado por" : "Comprado por"}</b>${sum ? `<span>${esc(sum)}</span>` : ""}</p>
      ${st.rows.length ? `<ul class="buylist">${st.rows.map(b => `<li>
        <select data-act="buy-set" data-id="${b.id}" data-f="who" aria-label="Quem">${payOpts(b.who, "Quem?")}</select>
        ${k === "i" ? `<label class="bq"><input data-act="buy-set" data-id="${b.id}" data-f="qty" value="${b.qty == null ? "" : esc(q(Number(b.qty) || 0))}" inputmode="decimal" placeholder="tudo" aria-label="Quantidade ${did.replace(/o$/, "a")}"><span>${esc(unit || "")}</span></label>` : ""}
        ${home ? "" : `<label class="paid">R$ <input data-act="buy-set" data-id="${b.id}" data-f="paid" value="${esc(numIn(b.paid))}" inputmode="decimal" placeholder="0,00" aria-label="Valor pago"></label>`}
        <button class="x" data-act="buy-del" data-id="${b.id}" aria-label="Apagar esta linha">${TRASH}</button></li>`).join("")}</ul>` : `<p class="hint">Ninguém ainda. ${home ? "Separou" : "Comprou"} tudo? Marque o quadradinho do item na lista. Só uma parte? Use o botão abaixo e escreva quanto.</p>`}
      <button class="btn sm" data-act="buy-add" data-k="${k}" data-id="${r.id}">${k === "i" && T > 0 && !st.done ? (st.rows.length ? "+ Outra parte" : home ? "Separei só uma parte" : "Comprei só uma parte") : home ? "+ Registrar quem separou" : "+ Registrar compra"}</button></div>`;
  }
  const nameOf = en => en.k === "x" ? en.r.item : en.r.name;
  const tableOf = en => en.k === "p" ? "buys" : en.k === "l" ? "recipe_items" : en.k === "i" ? "ingredients" : en.k === "r" ? "recipes" : "extras";
  const buyEntries = tot => [...S.ingredients.filter(i => tot.has(i.id) && !isHome(i) && !isAtHouse(i)).map(r => ({ k: "i", r })), ...S.extras.filter(e => e.buy && !e.at_house).map(r => ({ k: "x", r }))];
  const takeEntries = tot => [...S.ingredients.filter(i => tot.has(i.id) && isHome(i) && !isAtHouse(i)).map(r => ({ k: "i", r })), ...S.extras.filter(e => !e.buy && !e.at_house).map(r => ({ k: "x", r })), ...S.recipes.filter(r => r.brought && recipeCount(r)).map(r => ({ k: "r", r })), ...lineEntries("take"), ...partEntries("take", tot)];
  function keyOf(en, g) {
    if (en.k === "l" || en.k === "p") return g === "owner" ? (en.r.owner || NONE.owner) : g === "sector" ? (secOf(en.r.ing) || NONE.sector) : "Comida";
    if (g === "kind3") return en.k !== "x" ? "Comida" : en.r.activity_id && get("activities", en.r.activity_id) ? "Jogos e atividades" : "Cada um leva";
    if (en.k === "r") return g === "origin" ? "Receitas levadas prontas" : g === "owner" ? (en.r.owner || NONE.owner) : g === "type" ? "Comida" : g === "sector" ? "Receita pronta" : NONE[g];
    if (g === "origin") {
      if (en.k === "i") return "Comida que vem de casa";
      const a = en.r.activity_id && get("activities", en.r.activity_id);
      return a ? "Entretenimento: " + a.name : "Itens de uso geral";
    }
    if (g === "owner") return ownOf(en) || NONE.owner;
    if (g === "type") return en.k === "i" ? "Comida" : "Itens";
    if (g === "store") return en.r.store || NONE.store;
    if (en.k === "i") return (g === "when_buy" ? whenOf(en.r) : g === "sector" ? secOf(en.r) : en.r[g]) || NONE[g];
    if (g === "sector") return en.r.activity_id ? "Entretenimento" : "Uso geral";
    return NONE[g];
  }
  // para uma pessoa, o item está pronto quando está resolvido ou quando ela já registrou a parte dela (o resto fica à vista do grupo, como "falta X")
  const doneFor = (en, name) => isDone(en) || (!!name && name !== "-" && en.k !== "r" && !noBuys && buysOf(en.k, en.r.id).some(b => norm(b.who) === norm(name) && (b.qty == null || Number(b.qty) > 0)));
  function passF(en, f) {
    const o = ownOf(en);
    if (f.who && !(f.who === "-" ? !o : isMine(o, f.who))) return false;
    if (f.status && (f.status === "done") !== (f.who ? doneFor(en, f.who) : isDone(en))) return false;
    if (f.rev && (en.k !== "i" || (f.rev === "ok") === revMap.has(en.r.id))) return false;
    if (f.sector && keyOf(en, "sector") !== f.sector) return false;
    if (f.store && keyOf(en, "store") !== f.store) return false;
    if (f.when && keyOf(en, "when_buy") !== f.when) return false;
    if (f.type && keyOf(en, "type") !== f.type) return false;
    return true;
  }
  function rRow(r) {
    const open = ui.open.has("own-" + r.id);
    return `<li class="xrow rrow ${r.brought_done ? "done" : ""}" data-name="${esc(norm(r.name))}">
      ${tick("recipes", r.id, "brought_done", r.brought_done, "Separado: " + r.name)}
      <div class="xmain static"><span class="xname"><button class="rlink" data-act="open-recipe" data-id="${r.id}">${esc(r.name)}</button>${ownBadge(r.owner)}</span>
        <span class="isub">${noOwner(r.owner) ? noOwner(r.owner) + " · " : ""}receita que vem pronta · <button class="inl" data-act="open" data-key="own-${r.id}" aria-expanded="${open}">${r.owner ? "trocar quem leva" : "definir quem leva"}</button></span></div>
      ${pickPanel("recipes", r.id, r.owner)}
    </li>`;
  }
  function lRow(en) {
    const r = en.r, open = ui.open.has("own-" + r.id);
    return `<li class="xrow rrow ${r.done ? "done" : ""}" data-name="${esc(norm(r.name))}">
      ${tick("recipe_items", r.id, "src_done", r.done, "Separado: " + r.name)}
      <div class="xmain static"><span class="xname">${esc(r.name)}${ownBadge(r.owner)}<b class="lqty">${esc(fmtQty(r.qty, r.unit))}</b></span>
        <span class="isub">para <button class="inl" data-act="open-recipe" data-id="${r.rec.id}">${esc(r.rec.name)}</button> · <button class="inl" data-act="open" data-key="own-${r.id}" aria-expanded="${open}">${r.owner ? "trocar quem traz" : "definir quem traz"}</button></span></div>
      ${pickPanel("recipe_items", r.id, r.owner, "src_by")}
    </li>`;
  }
  // quantidade solta que alguém traz de casa (o resto do ingrediente continua em Compras)
  function pRow(en) {
    const r = en.r;
    return `<li class="xrow rrow ${r.done ? "done" : ""}" data-name="${esc(norm(r.name))}">
      ${tick("buys", r.id, "done", r.done, "Separado: " + r.name)}
      <div class="xmain static"><span class="xname">${esc(r.name)}${ownBadge(r.owner)}<b class="lqty">${esc(r.all ? plainNum(r.qty) : fmtQty(r.qty, r.unit))}</b></span>
        <span class="isub">${r.all ? "já resolve o item" : "só essa quantidade, tirada das compras"} · <button class="inl" data-act="part-del" data-id="${r.id}">voltar para as compras</button></span></div>
    </li>`;
  }
  const bulk = new Map(); // chave -> { name, list }, refeito a cada desenho
  function bulkPanel(key) {
    if (!ui.open.has("bulk-" + key)) return "";
    return `<div class="pickpanel bulk"><select aria-label="Responsável"><option>Todos</option>${peopleNames().map(n => `<option>${esc(n)}</option>`).join("")}</select>
      <button class="btn" data-act="bulk-owner" data-key="${esc(key)}" data-mode="empty">Só nos sem responsável</button>
      <button class="btn" data-act="bulk-owner" data-key="${esc(key)}" data-mode="all">Em todos</button></div>`;
  }
  const CHECK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
  const CHEV = `<svg class="chv" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`;
  const ICO_COPY = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>`;
  const ICO_PLUS = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`;
  const ICO_WHO = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="8" r="3.4"/><path d="M3.5 19c1-3.2 3.4-4.8 6.5-4.8 1.2 0 2.3.2 3.2.7M18 13v6M15 16h6"/></svg>`;
  // quem compra ou leva: iniciais ao lado do nome do item; somem quando a lista já está filtrada numa pessoa
  let hideOwner = false;
  const ini = n => { const f = String(n).trim(); return f.slice(0, 1).toUpperCase() + f.slice(1, 2).toLowerCase(); };
  const ownBadge = v => { const o = owners(v); return hideOwner || !o.length ? "" : o.includes("Todos") ? `<span class="ob all">todos</span>` : o.slice(0, 3).map(n => `<span class="ob" title="${esc(n)}">${esc(ini(n))}</span>`).join(""); };
  const noOwner = () => "";   // quem tem responsável mostra as iniciais; a falta não é anunciada
  const subline = parts => { const t = parts.filter(Boolean).join(" · "); return t ? `<span class="isub">${t}</span>` : ""; };
  const KIND3 = ["Comida", "Jogos e atividades", "Cada um leva"];
  function groupList(entries, g, tot, tag = "h2", scope = "", defOpen = true) {
    const groups = new Map();
    entries.forEach(en => { const k = keyOf(en, g); (groups.get(k) || groups.set(k, []).get(k)).push(en); });
    const order = [...groups.keys()].sort((a, b) => g === "when_buy" ? ((WHEN.indexOf(a) + 99) % 99) - ((WHEN.indexOf(b) + 99) % 99) : g === "kind3" ? KIND3.indexOf(a) - KIND3.indexOf(b)
      : g === "owner" ? (b === NONE.owner) - (a === NONE.owner) || a.localeCompare(b, "pt") : (a === NONE[g]) - (b === NONE[g]) || a.localeCompare(b, "pt"));
    return order.map(k => {
      const l = groups.get(k).sort((a, b) => (isDone(a) - isDone(b)) || nameOf(a).localeCompare(nameOf(b), "pt")), left = l.filter(en => !isDone(en)).length;
      const key = `g-${scope}${defOpen ? "o" : "c"}-${g}-${k}`, open = !!ui.q || ui.open.has(key) !== defOpen, assign = open && g === "owner" && !hideOwner && l.some(en => !ownOf(en) && !isDone(en));
      bulk.set(key, { name: k, list: l });
      return `<section class="grp">
        <${tag} class="grp-h"><button class="gtog" data-act="open" data-key="${esc(key)}" aria-expanded="${open}"><span class="grp-n">${esc(k)}</span><span class="grp-c">${left ? `${left} ${left === 1 ? "falta" : "faltam"}` : "tudo pronto"}</span>${CHEV}</button>
          ${assign ? `<button class="gico" data-act="open" data-key="bulk-${esc(key)}" aria-expanded="${ui.open.has("bulk-" + key)}" aria-label="Pôr responsável nos itens de ${esc(k)}">${ICO_WHO}</button>` : ""}
          ${open ? `<button class="gico" data-act="copy-list" data-key="${esc(key)}" aria-label="Copiar ${esc(k)}">${ICO_COPY}</button>` : ""}</${tag}>
        ${assign ? bulkPanel(key) : ""}
        <ul class="shop xlist" data-closed="${open ? 0 : 1}" ${open ? "" : "hidden"}>${(h => { hideOwner = h || g === "owner"; const rows = l.map(en => en.k === "i" ? vItem(en.r, tot.get(en.r.id), g) : en.k === "r" ? rRow(en.r) : en.k === "l" ? lRow(en) : en.k === "p" ? pRow(en) : xRow(en.r, true)).join(""); hideOwner = h; return rows; })(hideOwner)}</ul>
      </section>`;
    }).join("");
  }
  const pill = (f, label, opts) => `<select class="pill ${ui[f] ? "on" : ""}" data-act="ui" data-f="${f}" aria-label="Filtrar por ${esc(label.toLowerCase())}"><option value="">${esc(label)}</option>${opts.map(([v, l]) => `<option value="${esc(v)}" ${ui[f] === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  const payOpts = (cur, none = "Ninguém ainda") => [["", none], ...[...new Set(peopleNames().concat(cur || []))].map(n => [n, n])].map(([v, l]) => `<option value="${esc(v)}" ${v === (cur || "") ? "selected" : ""}>${esc(l)}</option>`).join("");
  const payRows = entries => entries.flatMap(en => en.k === "r" ? [] : noBuys ? [{ who: en.r.bought_by, paid: en.r.paid }] : buysOf(en.k, en.r.id));
  const paidBy = entries => { const m = new Map(); payRows(entries).forEach(b => { const v = Number(b.paid) || 0; if (v) m.set(b.who || "sem nome", (m.get(b.who || "sem nome") || 0) + v); }); return [...m].map(([n, v]) => `${n} R$ ${money.format(v)}`).join("; "); };
  const paidSum = entries => payRows(entries).reduce((t, b) => t + (Number(b.paid) || 0), 0);
  const foodBlocks = () => FOOD.concat([...new Set(S.recipes.map(r => r.block))].filter(b => !BLOCKS.includes(b)));
  const short = n => String(n).replace(/\s*\(.*\)$/, "");
  function byCat(rs) {
    const m = new Map();
    [...rs].sort((a, b) => ((BLOCKS.indexOf(a.block) + 99) % 99) - ((BLOCKS.indexOf(b.block) + 99) % 99)).forEach(r => (m.get(r.block) || m.set(r.block, []).get(r.block)).push(r));
    return [...m];
  }
  function recipeOptions(sel) {
    return foodBlocks().map(b => {
      const rs = S.recipes.filter(r => r.block === b).sort(byPos);
      return rs.length ? `<optgroup label="${esc(b)}">${rs.map(r => `<option value="${r.id}" ${r.id === sel ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</optgroup>` : "";
    }).join("");
  }

  function daySheet(d) {
    if (!d) return "";
    const L = dayLabel(d, true), entries = S.menu.filter(m => m.day_id === d.id).sort(byPos);
    return `<div class="sheet-bg" data-act="sheet-close"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="Cardápio de ${L.wk} ${L.dd}">
      <header><h2><b>${L.dd}</b> ${L.wk}, ${L.mon}</h2><button class="btn" id="sheet-x" data-act="sheet-close">Fechar</button></header>
<div class="day-body">
          ${entries.map(m => `<small class="cat">${esc((get("recipes", m.recipe_id) || {}).block || "")}</small><div class="entry">
            <select data-act="set" data-t="menu" data-id="${m.id}" data-f="recipe_id" aria-label="Prato do dia">${recipeOptions(m.recipe_id)}</select>
            <button class="ghost" data-act="open-recipe" data-id="${m.recipe_id}">Ver receita</button>
            ${(v => v.length ? `<p class="vegline">${LEAF}<span>${esc(v.join(", "))}</span></p>` : "")(vegItems(get("recipes", m.recipe_id) || {}))}
            <button class="x" data-act="del" data-t="menu" data-id="${m.id}" aria-label="Tirar do dia"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6"/></svg></button>
          </div>`).join("") || `<p class="empty">Nenhum prato neste dia.</p>`}
          <select class="adder" data-act="menu-add" data-day="${d.id}" aria-label="Adicionar prato ao dia"><option value="">Adicionar prato ou sobremesa…</option>${recipeOptions()}</select>
          <div class="meta">
            <label class="num">Pessoas ${inp("days", d.id, "people", d.people, 'type="number" min="0" inputmode="numeric"')}</label>
            ${chk("days", d.id, "veg_guest", d.veg_guest, "Precisa de opção vegetariana")}
          </div>
          ${d.veg_guest ? `<label class="fld vegopt">Notas da opção vegetariana${area("days", d.id, "veg_option", d.veg_option, "O que muda no prato deste dia")}<span class="note">O dia fica coberto com uma receita do tipo Opção vegetariana, ou com ingredientes do prato marcados com a folha.</span></label>` : ""}
          <label class="fld">Observações${area("days", d.id, "notes", d.notes, "Lembretes do dia")}</label>
        </div>
    </section>`;
  }

  function vMenu() {
    const days = [...S.days].sort((a, b) => a.date.localeCompare(b.date));
    const dinnerIdeas = S.recipes.filter(r => (r.block === "Jantar" || r.block === SIDE || r.block === VEG) && recipeCount(r) === 0).sort(byPos);
    const names = d => S.menu.filter(m => m.day_id === d.id).sort(byPos).map(m => get("recipes", m.recipe_id)).filter(Boolean);
    const cal = () => `<div class="hbox"><div class="calwrap"><div class="cal" style="--n:${days.length}">
      ${days.map(d => {
        const [y, m, dd] = d.date.split("-").map(Number), L = dayLabel(d, true), ds = names(d);
        return `<button class="calday ${d.veg_guest ? "veg" : ""}" data-act="goto-day" data-id="${d.id}" aria-label="Abrir ${L.wk} ${L.dd}: ${esc(byCat(ds).map(([b, l]) => (b === "Jantar" ? "" : b + ": ") + l.map(r => r.name).join(", ")).join("; ") || "sem prato")}${d.veg_guest ? ". " + ({ ok: "Opção vegetariana conferida", pend: "Opção vegetariana a conferir", miss: "Falta opção vegetariana" })[dayVegState(d)] : ""}">
          <span class="calnum"><b>${L.dd}</b> ${L.wk}, ${L.mon}</span>
          ${byCat(ds).map(([b, l]) => b === "Jantar" ? l.map(r => `<span class="dish main">${esc(short(r.name))}</span>`).join("")
            : `<span class="dgrp"><small class="cat">${esc(b === VEG ? "Vegetariana" : b)}</small>${l.map(r => `<span>${esc(short(r.name))}</span>`).join("")}</span>`).join("") || `<span class="dish none">sem prato</span>`}
          <span class="calfoot">${d.people} pessoas${d.veg_guest ? (st => `<span class="vflag ${st}">${LEAF_H}${st === "ok" ? "vegetariana ok" : st === "pend" ? "vegetariana a conferir" : "falta vegetariana"}</span>`)(dayVegState(d)) : ""}</span>
        </button>`;
      }).join("")}</div></div>${MORE}</div>
      <p class="hint">Toque num dia para abrir e editar. A faixa verde no topo marca os dias que precisam de opção vegetariana.</p>`;
    return `    <div class="seg" role="group" aria-label="Visualização">
      <button data-act="ui-set" data-f="menuView" data-v="list" aria-pressed="${ui.menuView !== "cal"}">Lista</button>
      <button data-act="ui-set" data-f="menuView" data-v="cal" aria-pressed="${ui.menuView === "cal"}">Calendário</button>
    </div>
    ${ui.menuView === "cal" ? cal() : `<section class="days">${days.map(d => {
      const L = dayLabel(d, true), ds = names(d);
      return `<article class="day ${d.veg_guest ? "veg" : ""}" id="d-${d.id}">
        <button class="day-h" data-act="sheet-day" data-id="${d.id}" aria-haspopup="dialog">
          <span class="date"><b>${L.dd}</b><span>${L.wk}</span></span>
          <span class="day-sum">${ds.length ? byCat(ds).map(([b, l]) => b === "Jantar" ? `<strong>${l.map(r => esc(r.name)).join(", ")}</strong>` : `<span class="extra"><small class="cat">${esc(b)}</small>${l.map(r => esc(r.name)).join(", ")}</span>`).join("") : `<strong class="none">Sem prato definido</strong>`}
            <small class="ppl">${d.people} pessoas${d.breakfast ? "" : ", sem café da manhã"}</small>${d.veg_guest ? vegTag(d) : ""}</span>
        </button>
      </article>`;
    }).join("")}</section>`}
    <h2 class="mcat">Café da manhã <small>${days.filter(d => d.breakfast).length} de ${days.length} dias</small>${S.recipes.filter(r => r.block === CAFE).sort(byPos).slice(0, 1).map(r => `<button class="rb-add" data-act="open-recipe" data-id="${r.id}">Ver itens</button>`).join("")}</h2>
    <p class="hint">Marque os dias que vão ter café. Os itens do café contam uma vez, para a semana inteira.</p>
    <div class="daypick">${days.map(d => { const L = dayLabel(d, true); return `<button type="button" class="dchip" data-act="toggle-bf" data-d="${d.id}" aria-pressed="${!!d.breakfast}" aria-label="Café em ${L.wk} ${L.dd} de ${L.mon}"><b>${L.dd}</b><small>${L.wk}</small></button>`; }).join("")}</div>
    ${foodBlocks().filter(b => b !== "Jantar" && b !== SIDE && b !== CAFE && b !== VEG).map((b, k) => {
      const rs = S.recipes.filter(r => r.block === b).sort(byPos); if (!rs.length) return "";
      return `<h2 class="mcat">${esc(b)} <small>${rs.filter(r => recipeCount(r)).length} de ${rs.length} no cardápio</small>${recAddBtn(b)}</h2>${recAddForm(b)}
      ${k ? "" : `<p class="hint">Ligue o que vai ter durante a semana. O que fica desligado continua guardado como ideia e não entra nas compras.</p>`}
      <ul class="plain">${rs.map(r => { const ds = S.menu.filter(m => m.recipe_id === r.id).map(m => get("days", m.day_id)).filter(Boolean).sort((x, y) => x.date.localeCompare(y.date)).map(d => dayLabel(d));
        const st = r.weekly ? (ds.length ? "semana toda e " + ds.join(", ") : "semana toda") : ds.length ? "só em " + ds.join(", ") : "não vai";
        return `<li class="${recipeCount(r) ? "" : "off"}"><button class="rowlink" data-act="open-recipe" data-id="${r.id}">${esc(r.name)}<small>${esc(st)}</small></button>${isRev(r) ? `<span class="tag ok">conferida</span>` : ""}
          <label class="sw"><input type="checkbox" data-act="weekly-sw" data-id="${r.id}" ${recipeCount(r) ? "checked" : ""} aria-label="${esc(r.name)}: está no cardápio"><span></span></label></li>`; }).join("")}</ul>`;
    }).join("")}
    ${dinnerIdeas.length ? `<h2 class="mcat">Ideias sem dia marcado</h2>
    <p class="hint">Jantares, acompanhamentos e opções vegetarianas sem dia marcado. Ficam fora das compras; para usar, abra a receita e marque um dia.</p>
    <ul class="plain">${dinnerIdeas.map(r => `<li><button class="rowlink" data-act="open-recipe" data-id="${r.id}">${esc(r.name)}</button></li>`).join("")}</ul>` : ""}
    ${ui.sheet ? daySheet(get("days", ui.sheet)) : ""}`;
  }

  // "+ Receita" dentro de uma categoria: o tipo já vem escolhido
  const recAddBtn = b => `<button class="rb-add" data-act="open" data-key="newrec-${esc(b)}" aria-expanded="${ui.open.has("newrec-" + b)}">${ICO_PLUS}Receita</button>`;
  const recAddForm = b => ui.open.has("newrec-" + b) ? `<form class="newrow one recadd" data-form="new-recipe"><input name="name" placeholder="Nome da receita em ${esc(b)}" required><input type="hidden" name="block" value="${esc(b)}"><button class="btn">Criar</button></form>` : "";
  function vRecipes() {
    const cur = ui.rec && get("recipes", ui.rec);
    if (cur && cur.block !== "Casa") return `<button class="backlink" data-act="${ui.back ? "back" : "rec-close"}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>${ui.back ? "Cardápio" : "Receitas"}</button>${vRecipe(cur, "page")}`;
    ui.rec = null;
    const pass = r => (!ui.rBlock || r.block === ui.rBlock) && (!ui.rIn || (ui.rIn === "in") === !!recipeCount(r)) && (!ui.rRev || (ui.rRev === "ok") === isRev(r));
    const add = ui.open.has("newrec");
    return `<div class="srow rtop">
      <input type="search" id="rec-q" placeholder="Buscar receita" value="${esc(ui.rq || "")}" aria-label="Buscar receita">
      <button class="btn sm ${add ? "" : "primary"}" data-act="open" data-key="newrec" aria-expanded="${add}">${add ? "Fechar" : "+ Receita"}</button>
    </div>
    <div class="fchips" role="group" aria-label="Filtros">
      ${pill("rBlock", "Tipo", foodBlocks().map(b => [b, b]))}
      ${pill("rIn", "Cardápio", [["in", "No cardápio"], ["out", "Fora do cardápio"]])}
      ${pill("rRev", "Situação", [["ok", "Conferidas"], ["todo", "A conferir"]])}
      ${ui.rBlock || ui.rIn || ui.rRev ? `<button class="ghost" data-act="clear-rec">Limpar</button>` : ""}
    </div>
    ${add ? `<div class="paste">
      <form class="newrow" data-form="new-recipe">
        <input name="name" placeholder="Nome da receita nova" value="${esc(ui.rq || "")}" required>
        <select name="block" aria-label="Tipo">${FOOD.map(b => `<option>${b}</option>`).join("")}</select>
        <button class="btn primary">Criar receita</button></form>
      <p class="hint">A receita abre em seguida, para você pôr os ingredientes um a um ou colar uma lista pronta.</p></div>` : ""}
    ${foodBlocks().map(b => {
      const rs = S.recipes.filter(r => r.block === b && pass(r)).sort(byPos);
      const closed = ui.open.has("rb-" + b);
      return rs.length || (!ui.rBlock && !ui.rIn && !ui.rRev) ? `<section class="rblock" data-c="${closed ? 1 : 0}" data-closed="${closed ? 1 : 0}"><h2 class="rb-h"><button class="chev" data-act="open" data-key="rb-${esc(b)}" aria-expanded="${!closed}"><span>${esc(b)}</span><small>${rs.length}</small></button>${recAddBtn(b)}</h2>${recAddForm(b)}${rs.map(r => vRecipe(r)).join("")}</section>` : "";
    }).join("") || `<p class="empty">Nenhuma receita com esses filtros.</p>`}`;
  }
  function filterRecipes() {
    const k = norm(ui.rq);
    view.querySelectorAll("section.rblock").forEach(sec => {
      let hit = 0;
      sec.querySelectorAll(":scope > .recipe").forEach(a => { a.hidden = !!k && !a.dataset.name.includes(k); if (!a.hidden) hit++; });
      sec.hidden = !!k && !hit;
      sec.dataset.closed = k ? "0" : sec.dataset.c;   // buscando, os tipos recolhidos abrem para mostrar o que achou
    });
  }
  // tipo do ingrediente dentro da receita, só para ordenar e separar a lista na conferência
  const KIND_LABEL = ["Principais", "Acompanhamentos", "Extras", "Temperos", "Molhos e condimentos", "Outros"];
  const KIND_RE = [
    [5, /carvao|acendedor|copinho|filtro de papel|papel |guardanapo|detergente|saco de lixo|^gelo$/],
    [4, /ketchup|mostarda|maionese|shoyu|molho|tare$|azeite|^oleo|vinagre|extrato/],
    [3, /^sal$|sal grosso|flor de sal|pimenta|paprica|cominho|chilli|oregano|^alho$|coentro|cebolinha|^salsa|louro|canela|baunilha|fermento|bicarbonato|^gergelim|furikake|wasabi|gengibre|tempero/],
    [2, /batata palha|milho \(lata\)|crispy|granulado|avela|gotas de chocolate|^bacon/]];
  function ingKind(name, recipeName) {
    const k = norm(name), first = k.split(/[\s(]/)[0];
    if (first.length >= 4 && norm(recipeName).includes(first)) return 0;   // maionese na "Maionese de batata" é o principal
    return (KIND_RE.find(([, re]) => re.test(k)) || [0])[0];
  }
  function doubtsBlock(r, tag) {
    if (!hasCol("pendencias", "recipe_id")) return "";
    const qs = S.pendencias.filter(p => p.recipe_id === r.id).sort((a, b) => (a.done - b.done) || byPos(a, b));
    return `<${tag}>Dúvidas ${qs.length ? `<small>${qs.filter(p => p.done).length} de ${qs.length} resolvidas</small>` : ""}</${tag}>
      ${qs.length ? `<ul class="pend">${qs.map(p => pendRow(p, true)).join("")}</ul>` : ""}
      <form class="newrow one" data-form="add-pend" data-recipe="${r.id}"><input name="subject" placeholder="Escrever uma dúvida (use @ para marcar alguém)" data-sug="mention" autocomplete="off" required aria-label="Nova dúvida"><button class="btn">Adicionar</button></form>`;
  }
  function vRecipe(r, flat) {
    const detBlock = `<div class="rdetbox"><div class="grid2">
        <label class="fld">Nome${inp("recipes", r.id, "name", r.name)}</label>
        <label class="fld">Tipo<select data-act="set" data-t="recipes" data-id="${r.id}" data-f="block">${[...new Set(BLOCKS.concat(r.block))].map(b => `<option ${b === r.block ? "selected" : ""}>${esc(b)}</option>`).join("")}</select></label>
        <label class="fld">Para quantas pessoas${inp("recipes", r.id, "serves", r.serves)}</label>
      </div>
      <button class="btn danger" data-act="del" data-t="recipes" data-id="${r.id}">Excluir receita</button></div>`;
    const open = !!flat, page = flat === "page", st = recipeStatus(r);
    const autoK = i => ingKind((get("ingredients", i.ingredient_id) || {}).name, r.name);
    // o grupo escolhido à mão vale; sem escolha, o site decide pelo nome
    const kOf = i => flat === true ? 0 : KIND_LABEL.includes(i.kind) ? KIND_LABEL.indexOf(i.kind) : autoK(i);
    const items = S.recipe_items.filter(i => i.recipe_id === r.id).sort((a, b) => kOf(a) - kOf(b) || byPos(a, b));
    const kinds = new Set(items.map(kOf));
    const qs = S.pendencias.filter(p => p.recipe_id === r.id).sort((a, b) => (a.done - b.done) || byPos(a, b)), qOpen = qs.filter(p => !p.done).length;
    let body = "";
    if (open) bulk.set("r-" + r.id, { name: r.name, list: items.map(i => get("ingredients", i.ingredient_id)).filter(Boolean).map(x => ({ k: "i", r: x })) });
    if (open) body = `<div class="rbody">
      <section class="rsec">${flat === true ? "" : `<h3>Ingredientes <small>${CK() && flat !== true && items.length ? `${items.filter(isChk).length} de ${items.length} conferidos` : items.length}</small></h3>`}
      ${flat === true || !items.length ? "" : `<p class="hint">${CK() ? "Marque o círculo do que você conferiu. Toque no nome para corrigir." : "Toque num ingrediente para editar."}</p>${CK() && items.some(x => x.suggested && !isChk(x)) ? `<p class="shoplegend" aria-hidden="true"><i class="qdot"></i>quantidade sugerida pela IA, ainda não conferida</p>` : ""}`}
      ${flat !== true && vegItems(r).length ? `<p class="vegline">${LEAF}<span>${esc(vegItems(r).join(", "))}</span></p>` : ""}
      <ul class="items">${items.map((it, idx) => {
        const g = get("ingredients", it.ingredient_id) || { name: "?", unit: "" };
        const sep = kinds.size > 1 && (idx === 0 || kOf(items[idx - 1]) !== kOf(it)) ? `<li class="ksep">${KIND_LABEL[kOf(it)]}</li>` : "";
        const more = ui.open.has(it.id), cp = cups(g, it.qty);
        const ck = CK() && flat !== true, by = checkers(it), mine = by.some(n => norm(n) === norm(who || "eu"));
        const sugDot = ck && !by.length && it.suggested ? `<i class="qdot" title="Sugestão da IA, ainda não conferida"></i><span class="sr">sugestão da IA: </span>` : "";
        let tg = `${ck ? (by.length || it.suggested ? "" : `<span class="tag new">novo</span>`) : it.suggested && !r.reviewed && flat !== true ? `<span class="tag sug">sugestão, confirmar</span>` : ""}${it.veg === "conferir" ? `<span class="tag sug">conferir rótulo (vegetariano)</span>` : ""}${isAtHouse(g) ? `<span class="tag new">tem na casa</span>` : isHome(g) ? (g.owner ? `<span class="tag new">${esc(g.owner)} leva</span>` : `<span class="tag nov">leva de casa, sem responsável</span>`) : ""}`;
        if (SRC() && it.src) tg += `<span class="tag new">${it.src === "take" ? esc((it.src_by || "alguém") + " traz") : "a casa tem"}</span>`;
        const ckBtn = ck ? `<button class="ckb" data-act="check" data-id="${it.id}" aria-pressed="${by.length > 0}" aria-label="${mine || (by.length && by.every(n => norm(n) === "caderno")) ? "Tirar a conferência de" : by.length ? "Já conferido por outra pessoa. Conferir também" : "Conferi"} ${esc(g.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>` : "";
        if (!more) ui.open.delete("tb-" + it.id);
        const whole = isAtHouse(g) ? "house" : isHome(g) ? "take" : "", hasSrc = SRC() && !!it.src, cur = hasSrc ? it.src : whole, legacy = !hasSrc && !!whole, lp = ui.lpend && ui.lpend.id === it.id ? ui.lpend.v : "", who2 = hasSrc ? it.src_by || "" : whole === "take" ? g.owner || "" : "";
        const lby = SRC() ? it.src_by || g.owner || "" : g.owner || "";   // quem compra a parte desta receita
        const effL = x => { const m = x.src || whole; return m + "|" + (m === "house" ? "" : x.src ? x.src_by || "" : whole === "take" ? g.owner || "" : x.src_by || g.owner || ""); };
        const uni = !g.id || S.recipe_items.filter(x => x.ingredient_id === g.id).every(x => effL(x) === effL(it));
        const buyTab = !!g.id && ui.open.has("tb-" + it.id);   // aba "Compra" da ficha aberta; sem ela, "Nesta receita"
        const nRec = !g.id ? 0 : S.recipe_items.filter(x => x.ingredient_id === g.id && (r2 => r2 && !r2.brought && recipeCount(r2))(get("recipes", x.recipe_id))).length;
        if (!more) return `${sep}<li class="ro">${ckBtn}<button class="itro" data-act="open" data-key="${it.id}" aria-expanded="false" aria-label="Editar ${esc(g.name)}">
          <span class="itn">${esc(g.name)}${it.veg === "sim" ? LEAF : ""}</span><b>${sugDot}${esc(fmtQty(it.qty, g.unit))}</b>
          ${cp || it.note || tg ? `<span class="itx">${cp ? `<small>${cp}</small>` : ""}${it.note ? `<small>${esc(it.note)}</small>` : ""}${tg}</span>` : ""}</button></li>`;
        return `${sep}<li class="it" data-it="${it.id}">
          <div class="ithead">${ckBtn}<button class="itro on" data-act="open" data-key="${it.id}" aria-expanded="true" aria-label="Fechar ${esc(g.name)}"><span class="itn">${esc(g.name)}${it.veg === "sim" ? LEAF : ""}</span><b>${esc(fmtQty(it.qty, g.unit))}</b></button></div>
          <div class="tabs" role="tablist" aria-label="${esc(g.name)}">
            <button class="tab" role="tab" aria-selected="${!buyTab}" ${buyTab ? `data-act="open" data-key="tb-${it.id}"` : ""}>Informação<small>${esc(fmtQty(it.qty, g.unit))}${it.note ? " · com observação" : ""}</small></button>
            ${g.id ? `<button class="tab" role="tab" aria-selected="${buyTab}" ${buyTab ? "" : `data-act="open" data-key="tb-${it.id}"`}>Quem resolve<small>${esc(cur === "house" ? "a casa já tem" : cur === "take" ? `${who2 || "alguém"} traz` : lby ? `${lby} compra` : "ninguém ainda")}</small></button>` : ""}
          </div>
          <div class="tabpanel ${buyTab ? "second" : ""}" role="tabpanel">${!buyTab ? `
            <div class="itedit">
              <input class="iname" data-act="repoint" data-id="${it.id}" value="${esc(g.name)}" data-sug="ings" autocomplete="off" aria-label="Ingrediente">
              <input class="iqty" data-act="set" data-t="recipe_items" data-id="${it.id}" data-f="qty" data-num="1" value="${esc(nf.format(it.qty || 0).replace(/\./g, ""))}" inputmode="decimal" aria-label="Quantidade">
              ${g.id ? `<input class="iunit" data-act="set" data-t="ingredients" data-id="${g.id}" data-f="unit" value="${esc(g.unit)}" data-sug="units" autocomplete="off" autocapitalize="none" aria-label="Unidade de ${esc(g.name)}">` : `<span class="unit">${esc(g.unit)}</span>`}
              <button class="x" data-act="del" data-t="recipe_items" data-id="${it.id}" aria-label="Tirar ${esc(g.name)}">${TRASH}</button>
            </div>
            ${cp ? `<p class="ieq">${cp}</p>` : ""}
            <label class="fld wide">Observação${inp("recipe_items", it.id, "note", it.note)}</label>
            ${hasCol("recipe_items", "kind") && flat !== true ? `<label class="fld wide">Grupo nesta receita<select data-act="set" data-t="recipe_items" data-id="${it.id}" data-f="kind"><option value="">O site escolhe pelo nome (${KIND_LABEL[autoK(it)]})</option>${KIND_LABEL.map(k => `<option ${it.kind === k ? "selected" : ""}>${k}</option>`).join("")}</select></label>` : ""}
            ${flat === true ? "" : `<label class="chk vegsw"><input type="checkbox" data-act="veg-sw" data-id="${it.id}" ${it.veg === "sim" ? "checked" : ""}><span>É a opção vegetariana do prato</span></label>`}` : `
            ${nRec > 1 && TOT.has(g.id) && !isAtHouse(g) ? `<div class="iuse itotal"><button class="iuse-r" data-act="find-go" data-k="item" data-tab="${isHome(g) ? "take" : "shop"}" data-id="${g.id}" data-v="${esc(norm(g.name))}"><span>Total ${isHome(g) ? "para levar" : "a comprar"}, somando as ${nRec} receitas<small>${cur ? `sem os ${esc(fmtQty(it.qty, g.unit))} desta receita` : `já com os ${esc(fmtQty(it.qty, g.unit))} desta receita`}</small></span><b>${esc(fmtQty(totOf(g.id), g.unit))}</b></button></div>` : ""}
            ${SRC() ? `<div class="seg iseg" role="group" aria-label="De onde vem nesta receita">${[["", "Comprar"], ["take", "Alguém traz"], ["house", "A casa já tem"]].map(([v, l]) => `<button data-act="line-src" data-id="${it.id}" data-v="${v}" aria-pressed="${(lp || cur) === v}">${l}</button>`).join("")}</div>
            ${lp ? `<div class="mvbox" role="group" aria-label="Confirmar">${lp === "take" ? `<p><b>Quem traz os ${esc(fmtQty(it.qty, g.unit))} desta receita?</b></p><p class="note">Só passa a valer quando você escolher a pessoa. Até lá continua nas compras.</p><div class="lpwho">${["Todos", ...peopleNames()].map(n => `<button class="btn sm" data-act="line-src" data-id="${it.id}" data-v="take" data-ok="1" data-by="${esc(n)}">${esc(n)}</button>`).join("")}</div>` : `<p><b>A casa já tem os ${esc(fmtQty(it.qty, g.unit))} desta receita?</b></p><p class="note">Confirmando, essa parte sai das compras. Até lá nada muda.</p><button class="btn primary" data-act="line-src" data-id="${it.id}" data-v="house" data-ok="1">Sim, a casa já tem</button>`}<button class="ghost" data-act="lpend-cancel">Cancelar</button></div>` : `
            ${cur === "take" ? `<div class="irow"><button class="iwho ${who2 ? "" : "none"}" data-act="${legacy ? "line-src" : "open"}" ${legacy ? `data-id="${it.id}" data-v="take" data-pick="1"` : `data-key="own-${it.id}"`} aria-expanded="${ui.open.has("own-" + it.id)}">${ICO_WHO}${esc(who2 || "Quem traz?")}</button></div>${legacy ? "" : pickPanel("recipe_items", it.id, who2, "src_by")}` : ""}
            ${legacy ? `<p class="note tnote">Hoje vale para todas as receitas deste ingrediente. Se você mudar aqui, passa a valer receita por receita.</p>` : cur && nRec > 1 && !uni ? `<p class="note tnote">Só os ${esc(fmtQty(it.qty, g.unit))} desta receita saem das compras. O que as outras receitas usam continua lá.</p>` : ""}
            ${cur ? "" : `<div class="irow"><button class="iwho ${lby ? "" : "none"}" data-act="open" data-key="own-${it.id}" aria-expanded="${ui.open.has("own-" + it.id)}">${ICO_WHO}${esc(lby || "Quem compra?")}</button></div>${pickPanel("recipe_items", it.id, lby, "src_by")}`}
            ${nRec > 1 && (cur || lby) ? `<label class="chk allrec"><input type="checkbox" data-act="line-all" data-id="${it.id}" ${uni && !ui.open.has("solo-" + it.id) ? "checked" : ""}><span>Vale para as ${nRec} receitas com ${esc(g.name)}</span></label>${uni && ui.open.has("solo-" + it.id) ? `<p class="note tnote">Agora troque a pessoa ou o modo acima: muda só nesta receita.</p>` : ""}` : ""}
            ${cur ? "" : buyCfg(g, { noSeg: true, noWho: true })}`}` : buyCfg(g)}`}
          </div>
          ${ck && by.length ? `<p class="ckby">${(pp => pp.length ? `Conferido por ${esc(pp.join(", "))}.` : "Veio do caderno, conta como conferido.")(by.filter(n => norm(n) !== "caderno"))}</p>` : ""}
          <div class="iacts">${ck && !mine ? `<button class="btn sm primary" data-act="check" data-id="${it.id}" data-close="1">${CHECK}Está certo</button>` : ""}
            ${hasCol("pendencias", "recipe_id") && !ui.open.has("q-" + it.id) ? `<button class="ghost" data-act="open" data-key="q-${it.id}">Abrir dúvida</button>` : ""}
            <button class="ghost iclose" data-act="open" data-key="${it.id}">Fechar</button></div>
          ${hasCol("pendencias", "recipe_id") && ui.open.has("q-" + it.id) ? `<form class="newrow qform" data-form="add-pend" data-recipe="${r.id}" data-about="${esc(g.name)}" data-item="${it.id}"><input name="subject" placeholder="Pergunte ou conteste (use @ para marcar alguém)" data-sug="mention" autocomplete="off" required aria-label="Dúvida sobre ${esc(g.name)}"><button class="btn">Enviar</button><button type="button" class="ghost" data-act="open" data-key="q-${it.id}">Cancelar</button></form>` : ""}
        </li>`;
      }).join("") || `<li class="empty">Sem ingredientes ainda.</li>`}</ul>
      <div class="itools"><button class="btn sm" data-act="open" data-key="add-${r.id}" aria-expanded="${ui.open.has("add-" + r.id)}">${flat === true ? "+ Item" : "+ Ingrediente"}</button>
        ${flat === true ? "" : `<button class="btn sm" data-act="open" data-key="add-paste-${r.id}" aria-expanded="${ui.open.has("add-paste-" + r.id)}">${ui.open.has("add-paste-" + r.id) ? "Fechar" : "Colar lista"}</button>`}</div>
      ${flat !== true && ui.open.has("add-paste-" + r.id) ? `<form class="paste-in" data-form="paste-items" data-id="${r.id}">
        <textarea name="text" rows="6" required placeholder="Uma linha para cada ingrediente:&#10;500 g carne moída&#10;2 latas de milho&#10;1 cebola" aria-label="Lista de ingredientes"></textarea>
        <button class="btn primary">Adicionar estes ingredientes</button></form>` : ""}
      ${!ui.open.has("add-" + r.id) ? "" : `<form class="additem" data-form="add-item" data-id="${r.id}">
        <input name="name" placeholder="${flat === true ? "Item" : "Ingrediente"}" data-sug="ings" autocomplete="off" required data-act="ing-hint">
        <input name="qty" placeholder="Qtd" inputmode="decimal">
        <input name="unit" placeholder="${flat === true ? "un, g, lata…" : "g, xícara…"}" autocapitalize="none" data-sug="units" autocomplete="off">
        <label class="secpick" hidden>Ingrediente novo. Seção do mercado <select name="sector"><option value="">Escolher…</option>${SECTORS.map(x => `<option>${esc(x)}</option>`).join("")}</select></label>
        ${hasCol("recipe_items", "kind") && flat !== true ? `<select name="kind" class="srcpick" aria-label="Grupo na receita"><option value="">Grupo: o site escolhe pelo nome</option>${KIND_LABEL.map(k => `<option>${k}</option>`).join("")}</select>` : ""}
        ${SRC() ? `<select name="src" class="srcpick" aria-label="De onde vem"><option value="">Comprar</option><option value="house">A casa de lá já tem</option>${peopleNames().map(n => `<option value="take:${esc(n)}">${esc(n)} traz de casa</option>`).join("")}<option value="take:">Alguém traz (definir depois)</option></select>` : ""}
        <button class="btn primary">Adicionar</button>
        <p class="hint addhint">${flat === true ? "" : "Xícara e colher de sopa de farinha, açúcar, manteiga, leite e parecidos viram g ou ml. "}<button type="button" class="inl" data-act="open" data-key="add-${r.id}">Fechar</button></p>
      </form>`}
      ${CK() && flat !== true && items.some(x => !isChk(x)) ? `<div class="ckall"><span>Leu a lista inteira e está tudo certo?</span><button class="btn sm" data-act="check-all" data-id="${r.id}">Conferi tudo</button></div>` : ""}
      ${flat === true || !items.length ? "" : `<div class="listacts"><button class="ghost" data-act="copy-list" data-key="r-${r.id}">Copiar ingredientes</button><button class="ghost" data-act="open" data-key="bulk-r-${r.id}" aria-expanded="${ui.open.has("bulk-r-" + r.id)}">Uma pessoa compra tudo</button></div>${bulkPanel("r-" + r.id)}`}
      ${flat !== true && hasCol("recipes", "brought") ? `<div class="fld brought">${chk("recipes", r.id, "brought", r.brought, "Alguém leva pronto (os ingredientes saem das compras)")}
        ${r.brought ? `<div class="pickwrap">${pickBtn(r.id, r.owner)}</div>${pickPanel("recipes", r.id, r.owner)}` : ""}</div>` : ""}
      </section>
      ${flat === true ? "" : `<section class="rsec"><h3><label for="prep-${r.id}">Modo de preparo e notas</label></h3><textarea id="prep-${r.id}" data-act="set" data-t="recipes" data-id="${r.id}" data-f="prep" rows="${Math.min(12, Math.max(3, (r.prep || "").split("\n").length + 1))}" placeholder="Passos, dicas, quem faz">${esc(r.prep)}</textarea>${linkList(r.prep)}</section>`}
      ${flat === true ? "" : `<section class="rsec">
${r.block === CAFE ? `<p class="note">Entra nas compras enquanto houver algum dia com café marcado no Cardápio.</p>` : `      <div class="fld">Quando entra no cardápio
        <div class="daypick">${[...S.days].sort((a, b) => a.date.localeCompare(b.date)).map(d => { const L = dayLabel(d, true), on = S.menu.some(m => m.day_id === d.id && m.recipe_id === r.id);
          return `<button type="button" class="dchip" data-act="toggle-day" data-r="${r.id}" data-d="${d.id}" aria-pressed="${on}" aria-label="${L.wk} ${L.dd} de ${L.mon}"><b>${L.dd}</b><small>${L.wk}</small></button>`; }).join("")}
          <button type="button" class="dchip wide" data-act="weekly" data-id="${r.id}" data-v="${r.weekly ? 0 : 1}" aria-pressed="${!!r.weekly}">Semana toda</button></div>
        ${r.weekly || S.menu.some(m => m.recipe_id === r.id) ? `<button type="button" class="ghost seecal" data-act="back">Ver no cardápio</button>` : `<span class="note">Sem nenhum dia marcado, a receita fica como ideia e não entra nas compras.</span>`}</div>`}
      </section>`}
      ${flat === true ? "" : `<section class="rsec">${doubtsBlock(r, "h3")}</section>`}
      ${CK() ? "" : `<div class="review ${r.reviewed ? "ok" : ""}">${r.reviewed
        ? `<span>Revisada${r.reviewed_by ? " por " + esc(r.reviewed_by) : ""}. Ingredientes e quantidades confirmados.</span><button class="ghost" data-act="review" data-id="${r.id}" data-v="0">Desfazer</button>`
        : qOpen ? `<span>Resolva ${qOpen === 1 ? "a dúvida acima" : `as ${qOpen} dúvidas acima`} antes de marcar como revisada.</span>`
        : `<span>Leu a lista inteira?</span><button class="btn primary" data-act="review" data-id="${r.id}" data-v="1">Marcar como revisada</button>`}</div>`}
    </div>`;
    const badges = `${r.brought ? `<span class="tag">leva pronto</span>` : ""}${qOpen ? `<span class="tag nov">${qOpen} ${qOpen === 1 ? "dúvida" : "dúvidas"}</span>` : ""}${st.idea ? "" : isRev(r) ? `<span class="tag ok">conferida</span>` : `<span class="tag sug">a conferir</span>`}`;
    if (flat === true) return `<article class="recipe open flat" id="r-${r.id}">${body}</article>`;
    if (page) return `<article class="recipe page" id="r-${r.id}"><header class="rpage"><p class="rkind">${esc(r.block)}${r.serves ? `, para ${esc(r.serves)}` : ""}</p><div class="rtitle"><h2>${esc(r.name)}</h2><button class="icon" data-act="open" data-key="det-${r.id}" aria-expanded="${ui.open.has("det-" + r.id)}" aria-label="Editar nome, tipo e número de pessoas"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg></button></div><p class="rmeta ${st.idea ? "idea" : ""}">${esc(st.text[0].toUpperCase() + st.text.slice(1))}</p><p class="rtags">${badges}</p>${ui.open.has("det-" + r.id) ? detBlock : ""}</header>${body}</article>`;
    return `<article class="recipe" id="r-${r.id}" data-name="${esc(norm(r.name))}">
      <button class="rhead chev" data-act="rec-open" data-id="${r.id}"><span>
        <span class="rname">${esc(r.name)}</span>
        <span class="rmeta ${st.idea ? "idea" : ""}">${esc(st.text)}</span></span>
        ${qOpen ? `<span class="tag nov">${qOpen} ${qOpen === 1 ? "dúvida" : "dúvidas"}</span>` : ""}
        ${r.brought ? `<span class="rprog ok" title="Levada pronta">pronta</span>` : CK() ? (n => items.length ? `<span class="rprog ${n === items.length ? "ok" : ""}" aria-label="${n} de ${items.length} ingredientes conferidos">${n === items.length ? "conferida" : n ? `${n} de ${items.length}` : "a conferir"}</span>` : `<span class="rprog none">sem itens</span>`)(items.filter(isChk).length) : (st.idea ? "" : isRev(r) ? `<span class="tag ok">conferida</span>` : `<span class="tag sug">a conferir</span>`)}
      </button></article>`;
  }

  // topo das listas de Compras e Levar: busca, botão de adicionar, filtros de ligar e desligar e uma linha de resumo com o copiar
  function listTop(o) {
    const me = meName(), other = o.who && o.who !== "-" && norm(o.who) !== norm(me);
    const whoLabel = o.who === "-" ? "Sem responsável" : other ? `Só de ${o.who}` : "Só os meus";
    return `<div class="shopbar">
      <div class="srow"><input type="search" id="shop-q" placeholder="Buscar item" value="${esc(ui.q)}" aria-label="Buscar item"><button class="plusbtn" data-act="open" data-key="${o.addKey}" aria-expanded="${ui.open.has(o.addKey)}" aria-label="Adicionar item">${ICO_PLUS}</button></div>
      ${ui.open.has(o.addKey) ? o.addForm : ""}
      <div class="seg ptab stabs" role="group" aria-label="Situação">${[["todo", "Ainda falta"], ["done", o.doneLbl], ["house", "Tem na casa"]].filter(x => x[0] !== "house" || o.cnt.house || hasHouse()).map(([v, l]) => `<button data-act="ui-set" data-f="${o.fStatus}" data-v="${v}" aria-pressed="${ui[o.fStatus] === v}">${l}<small>${o.cnt[v]}</small></button>`).join("")}</div>
      ${ui[o.fStatus] === "house" ? "" : `<div class="fchips2" role="group" aria-label="Filtros">
        ${me || o.who ? `<button class="fchip" data-act="ui-set" data-f="${o.fWho}" data-v="${o.who ? "" : esc(me)}" aria-pressed="${!!o.who}">${esc(whoLabel)}</button>` : ""}${o.extra || ""}</div>`}
      <p class="lsum"><span><b>${o.n} ${o.n === 1 ? "item" : "itens"}</b>${ui[o.fStatus] === "todo" ? (o.n === 1 ? " falta" : " faltam") : ui[o.fStatus] === "house" ? " que a casa já tem" : ""}</span>${o.n && ui[o.fStatus] !== "house" ? `<button class="ghost lcopy" data-act="copy-list" data-key="shown">${ICO_COPY}Copiar ${o.n === 1 ? "este" : `estes ${o.n}`}</button>` : ""}</p>
    </div><p class="empty nohit" hidden>Nada com esse nome aqui. Para pôr na lista, toque no + ao lado da busca: o nome já vai preenchido.</p>`;
  }
  // blocos recolhidos no fim das listas: o que já foi comprado (ou separado) e o que a casa de lá já tem
  function vShop() {
    const tot = shopping(), all = buyEntries(tot);
    const GR = { sector: "Por seção", when_buy: "Por quando comprar", store: "Por loja", owner: "Por pessoa" };
    if (!GR[ui.group]) ui.group = "sector";
    if (ui.fSector && !all.some(en => keyOf(en, "sector") === ui.fSector)) ui.fSector = "";
    hideOwner = !!ui.fWho && ui.fWho !== "-";
    const inHouse = ui.fStatus === "house", byS = st2 => all.filter(en => passF(en, { who: ui.fWho, status: st2, sector: ui.fSector }));
    const shown = inHouse ? [] : byS(ui.fStatus);
    bulk.set("shown", { name: hideOwner ? "Compras: " + ui.fWho : "Compras", list: shown });
    const houseL = lineEntries("house"), paid = paidSum(all), house = S.ingredients.filter(i => tot.has(i.id) && isAtHouse(i)).sort((a, b) => a.name.localeCompare(b.name, "pt")), houseX = S.extras.filter(e => e.buy && e.at_house), houseP = partEntries("house", tot);
    const cnt = { todo: byS("todo").length, done: byS("done").length, house: house.length + houseL.length + houseX.length + houseP.length };
    const out = `${listTop({ who: ui.fWho, fWho: "fWho", fStatus: "fStatus", n: inHouse ? cnt.house : shown.length, cnt, doneLbl: "Já comprado", addKey: "newbuy",
      addForm: `<form class="newrow one" data-form="add-extra" data-buy="1"><input name="item" placeholder="O que comprar (fora das receitas)" value="${esc(ui.q)}" required><button class="btn">Adicionar</button></form>`,
      extra: `<select class="pill gsel" data-act="ui" data-f="group" aria-label="Agrupar">${Object.entries(GR).map(([v, l]) => `<option value="${v}" ${ui.group === v ? "selected" : ""}>${l}</option>`).join("")}</select>${ui.fSector ? `<button class="fchip" data-act="ui-set" data-f="fSector" data-v="" aria-pressed="true" aria-label="Tirar filtro ${esc(ui.fSector)}">${esc(ui.fSector)} ✕</button>` : ""}` })}
    ${inHouse ? (cnt.house ? `<p class="hint">Ficam fora das compras. Vale confirmar com o dono da casa.</p>
      <ul class="plain houselist">${house.map(i => `<li><span>${esc(i.name)}</span><button class="ghost" data-act="unhouse" data-id="${i.id}">Voltar para as compras</button></li>`).join("")}${houseL.map(x => `<li><span>${esc(x.r.name)} <small class="note">${esc(fmtQty(x.r.qty, x.r.unit))}, só para ${esc(x.r.rec.name)}</small></span><button class="ghost" data-act="line-src" data-id="${x.r.id}" data-v="">Voltar para as compras</button></li>`).join("")}${houseP.map(x => `<li><span>${esc(x.r.name)} <small class="note">${esc(fmtQty(x.r.qty, x.r.unit))}, só essa quantidade</small></span><button class="ghost" data-act="part-del" data-id="${x.r.id}">Voltar para as compras</button></li>`).join("")}${houseX.map(e => `<li><span>${esc(e.item)}</span><button class="ghost" data-act="xhouse" data-id="${e.id}">Voltar para as compras</button></li>`).join("")}</ul>` : `<p class="empty">Nada marcado como "a casa já tem". Marque dentro do item ou do ingrediente na receita.</p>`)
      : groupList(shown, ui.group, tot, "h2", "shop", shown.length <= 12) || `<p class="empty">${!all.length ? "Nada para comprar: o cardápio está vazio." : ui.fStatus === "todo" ? "Nada faltando aqui." : ui.fStatus === "done" ? "Nada comprado ainda." : "Nenhum item com esses filtros."}</p>`}
    ${shown.some(en => en.k === "i" && revMap.has(en.r.id)) ? `<p class="shoplegend" aria-hidden="true"><i class="qdot"></i>quantidade de receita ainda não conferida</p>` : ""}
    ${paid ? `<p class="hint">Pago até agora: R$ ${money.format(paid)} (${esc(paidBy(all))}).</p>` : ""}`;
    hideOwner = false; return out;
  }
  // pergunta antes de tirar um ingrediente das compras: tudo, ou só o que vai em algumas receitas
  function mvBox(i) {
    if (!ui.mv || ui.mv.id !== i.id) return "";
    const to = ui.mv.v, e = (TOT && TOT.get(i.id)) || { qty: 0, uses: [] }, buyNow = !isHome(i) && !isAtHouse(i), st = buyState("i", i, e.qty), rest = buyNow ? st.rest : 0, some = buyNow && PARTS() && (st.got > 0 || st.off > 0);
    return `<div class="mvbox" role="group" aria-label="${to === "take" ? "Alguém traz" : "A casa já tem"}">
            <p><b>${to === "take" ? "Quem traz de casa, e quanto?" : "A casa tem tudo ou só uma parte?"}</b></p>
            ${to === "take" ? `<select aria-label="Quem traz"><option value="">Quem traz?</option>${peopleNames().map(n => `<option ${norm(n) === norm(myName()) ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>` : ""}
            <button class="btn primary" data-act="mv-apply" data-id="${i.id}" data-v="all">${some ? "Tudo o que falta" : "Tudo"}: ${esc(fmtQty(whole(some ? rest : e.qty, i.unit), i.unit))}</button>
            ${PARTS() && buyNow && rest > 0 ? `<p class="note">Ou escreva outra quantidade. Pode ser a mais ou a menos.</p>
            <div class="mvqrow"><label class="bq"><input class="mvq" inputmode="decimal" placeholder="quanto" aria-label="Quantidade"><span>${esc(i.unit || "")}</span></label><button class="btn" data-act="mv-apply" data-id="${i.id}" data-v="qty">Só isso, o resto continua nas compras</button><button class="btn" data-act="mv-apply" data-id="${i.id}" data-v="qtyall">Isso já resolve, não precisa comprar mais</button></div>` : ""}
            <button class="ghost" data-act="mv-cancel">Cancelar</button></div>`;
  }
  // configuração de compra de um ingrediente, igual em Compras e dentro da receita:
  // quem compra ou leva, depois comprar / alguém traz / a casa já tem, e a faixinha (seção, quando, loja) que abre a edição
  function buyCfg(i, o = {}) {
    const take = isHome(i) && !isAtHouse(i), cur = isAtHouse(i) ? "house" : isHome(i) ? "take" : "buy", ie = ui.open.has("ie-" + i.id), w = realWhen(i) || "A definir";
    const ow = i.owner || "", parts = SRC() && !take && hasLineBy(i), rest = parts ? restQty(i) : 0;
    return `${o.noWho ? "" : `<div class="irow">${parts && !rest ? `<span class="note">Tudo já tem responsável nas receitas.</span>` : `<button class="iwho ${ow ? "" : "none"}" data-act="open" data-key="own-${i.id}" aria-expanded="${ui.open.has("own-" + i.id)}" aria-label="${take ? "Quem vai levar" : "Quem vai comprar"}: ${esc(ow || "ninguém ainda")}. Trocar">${ICO_WHO}${esc(parts ? (ow ? `${ow}: ${fmtQty(rest, i.unit)}` : `Quem compra os ${fmtQty(rest, i.unit)} sem responsável?`) : ow || (take ? "Quem traz?" : "Quem compra?"))}</button>`}${o.extra || ""}</div>
      ${parts && rest && ui.open.has("own-" + i.id) ? `<p class="note tnote">Vale só para os ${esc(fmtQty(rest, i.unit))} que ainda não têm responsável. O que já está reservado nas receitas não muda.</p>` : ""}
      ${parts && !rest ? "" : pickPanel("ingredients", i.id, ow)}`}
      ${o.noSeg ? "" : `<div class="seg iseg" role="group" aria-label="Comprar ou levar">${[["buy", "Comprar"], ["take", "Alguém traz"], ["house", "A casa já tem"]].filter(x => x[0] !== "house" || hasHouse()).map(([v, l]) => `<button data-act="plan-quick" data-id="${i.id}" data-v="${v}" aria-pressed="${ui.mv && ui.mv.id === i.id ? ui.mv.v === v : cur === v}">${l}</button>`).join("")}</div>`}
      ${o.noSeg ? "" : mvBox(i)}
      ${o.mid || ""}
      <button class="imetab" data-act="open" data-key="ie-${i.id}" aria-expanded="${ie}"><span>${esc([secOf(i) || "sem seção", cur === "buy" ? w.toLowerCase() : "", i.store, isFreeze(i) && cur === "buy" ? "dá para congelar" : ""].filter(Boolean).join(" · "))}</span><u>${ie ? "Fechar edição" : "Editar"}</u></button>
      ${ie ? `<div class="iedit"><div class="grid2">
        ${cur !== "buy" ? "" : `<label class="fld">Quando comprar<select data-act="plan" data-id="${i.id}">${[...new Set(WHEN.slice(bfCol() ? 1 : 0).concat(w))].filter(x => WHEN.includes(x)).map(x => `<option value="w:${esc(x)}" ${x === w ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>`}
        <label class="fld">Seção do mercado${inp("ingredients", i.id, "sector", secOf(i), 'data-sug="sectors" autocomplete="off"')}</label>
        <label class="fld">Loja${inp("ingredients", i.id, "store", i.store, 'data-sug="stores" autocomplete="off" placeholder="Mercado, atacado, feira…"')}</label>
        ${o.name ? `<label class="fld">Nome (vale para todas as receitas)${inp("ingredients", i.id, "name", i.name)}</label>
        <label class="fld">Unidade${inp("ingredients", i.id, "unit", i.unit, 'data-sug="units" autocomplete="off"')}</label>` : ""}
        <label class="fld">Embalagem${inp("ingredients", i.id, "buy_hint", i.buy_hint, 'placeholder="ex.: 2 pacotes de 500 g"')}${o.stale || ""}</label>
      </div>
      ${cur !== "buy" || !hasCol("ingredients", "can_freeze") ? "" : chk("ingredients", i.id, "can_freeze", isFreeze(i), "Dá para comprar antes e congelar")}</div>` : ""}`;
  }
  function vItem(i, e, g) {
    const open = ui.open.has(i.id), st = buyState("i", i, e.qty), done = st.done, pend = revMap.get(i.id);
    const hintDup = (() => { const m = norm(i.buy_hint).replace(/^~\s*/, "").match(/^([\d.,]+)\s*([a-zç]*)$/); if (!m) return false; const f = norm(fmtQty(e.qty, i.unit)).match(/^([\d.,]+)\s*(.*)$/); return !!f && num(m[1]) === num(f[1]) && (!m[2] || m[2].slice(0, 3) === f[2].slice(0, 3)); })();
    const stale = !!i.buy_hint && i.hint_qty != null && Math.abs(Number(i.hint_qty) - e.qty) > 1e-6;
    const sp = SRC() && !isHome(i) ? splitOf(i) : new Map(), nPeople = [...sp.keys()].filter(Boolean).length, ow = effOwn(i);
    const fw = ui.tab === "shop" && ui.fWho && ui.fWho !== "-" ? ui.fWho : "", share = fw && sp.size > 1 ? shareOf(i, fw) : 0, part2 = !st.off && share > 0 && share < e.qty - 1e-6;
    return `<li class="item ${done ? "done" : ""} ${st.part ? "part" : ""}" data-name="${esc(norm(i.name))}">
      ${tick("ingredients", i.id, "bought", done, (isHome(i) ? "Separado: " : "Comprado: ") + i.name)}
      <button class="imain" data-act="open" data-key="${i.id}" aria-expanded="${open}">
        <span class="iname2">${esc(i.name)}${ownBadge(ow)}</span><span class="iqty2">${pend && !isHome(i) ? `<i class="qdot" title="Quantidade ainda não conferida"></i><span class="sr">quantidade não conferida: </span>` : ""}${(st.part || (st.off && !done)) && !part2 ? `<b class="partq">falta </b>` : ""}${!e.qty && isHome(i) ? "" : st.off && st.T <= EPS ? "nada a comprar" : esc(fmtQty(whole(part2 ? share : st.part ? st.rest : st.off ? st.T : e.qty, i.unit), i.unit))}</span>
        ${subline([part2 ? `<b class="splitw">${norm(fw) === norm(meName()) ? "sua parte" : "parte de " + esc(fw)} · total ${esc(fmtQty(e.qty, i.unit))}</b>` : sp.size > 1 ? `<b class="splitw">${nPeople > 1 ? "compra dividida: " : ""}${esc(splitText(i, i.unit))}</b>` : "", st.part || st.off ? `<b class="noown">de ${esc(fmtQty(e.qty, i.unit))} no total</b>` : !part2 && whole(e.qty, i.unit) !== e.qty ? `<b class="noown">as receitas pedem ${esc(fmtQty(e.qty, i.unit))}</b>` : "", st.off ? esc(st.parts.map(b => partTxt(b, i.unit)).join(" · ")) : "", st.part ? esc(`${st.names.length ? st.names.join(", ") + " já " : "já "}${isHome(i) ? (st.names.length ? "separou" : "separado") : (st.names.length ? "comprou" : "comprado")} ${fmtQty(st.got, i.unit)}`) : "", stale || hintDup ? "" : esc(i.buy_hint), open || !i.note || (i.buy_hint && !stale && !hintDup) ? "" : esc(cut(i.note, 56))])}
      </button>
      ${ui.open.has("ask-" + i.id) ? (mine => `<div class="askbox" role="group" aria-label="Quanto você comprou"><p><b>Você comprou tudo ou só a sua parte?</b></p>
        <button class="btn primary" data-act="ask-buy" data-id="${i.id}" data-v="mine">Só a minha parte: ${esc(fmtQty(mine, i.unit))}</button>
        <button class="btn" data-act="ask-buy" data-id="${i.id}" data-v="all">Tudo o que falta: ${esc(fmtQty(st.rest, i.unit))}</button>
        <button class="ghost" data-act="open" data-key="ask-${i.id}">Cancelar</button></div>`)(askMine(i, st)) : ""}
      ${open ? `<div class="ibody">
        <div class="iuse" aria-label="Usado em">${e.uses.map(u => `<button class="iuse-r" data-act="open-recipe" data-id="${u.id}"><span>${pend && pend.includes(u.name) ? `<i class="qdot" title="Quantidade ainda não conferida"></i><span class="sr">não conferida: </span>` : ""}${esc(u.name)}</span><b>${esc(fmtQty(u.qty, i.unit))}${u.times > 1 ? " × " + u.times : ""}${sp.size > 1 ? ` · ${u.by || i.owner ? esc((u.by || i.owner) + " compra") : "sem responsável"}` : ""}</b></button>`).join("")}${[...lineEntries("take"), ...lineEntries("house")].filter(x => x.r.ing.id === i.id).map(x => { const it = get("recipe_items", x.r.id);
          return `<button class="iuse-r off" data-act="open-recipe" data-id="${x.r.rec.id}"><span>${esc(x.r.rec.name)}</span><b>${esc(fmtQty(x.r.qty, i.unit))} · ${it.src === "take" ? esc((x.r.owner || "alguém") + " traz") : "a casa tem"}</b></button>`; }).join("")}</div>
        ${st.parts.map(b => `<p class="note partrow">${esc(partTxt(b, i.unit).replace(/^a casa/, "A casa"))}${pBase(b) === "take" && !pAll(b) ? " de casa" : ""}. ${pAll(b) ? "Não precisa comprar mais." : "Já saiu do total a comprar."} <button class="inl" data-act="part-del" data-id="${b.id}">Voltar para as compras</button></p>`).join("")}
        ${buyCfg(i, { name: true,
          extra: !noBuys && !st.rows.length ? `<button class="btn sm" data-act="buy-add" data-k="i" data-id="${i.id}">${e.qty > 0 ? (isHome(i) ? "Separei só uma parte" : "Comprei só uma parte") : "Registrar valor pago"}</button>` : "",
          mid: `${noBuys || st.rows.length ? buysBlock("i", i, e.qty, i.unit, isHome(i)) : ""}<label class="fld">Observação${area("ingredients", i.id, "note", i.note, "Marca, tipo, onde achar")}</label>`,
          stale: stale ? `<span class="stale">Escrito quando o total era ${esc(fmtQty(Number(i.hint_qty), i.unit))}. Atualize ou apague.</span>` : "" })}
        <div class="ifoot"><span></span><button class="btn sm" data-act="open" data-key="${i.id}">Fechar</button></div>
      </div>` : ""}
    </li>`;
  }

  const fmtWhen = v => { const d = new Date(v); return isNaN(d) ? "" : d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
  // @Nome: destaca e avisa a pessoa marcada
  const mentionRe = () => { const n = peopleNames().sort((a, b) => b.length - a.length).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")); return n.length ? new RegExp("@(" + n.join("|") + ")(?![\\p{L}\\d])", "giu") : null; };
  // endereço vira link com nome curto ("vídeo no Instagram") em vez do endereço inteiro
  const URL_RE = /https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)]/g;
  const SITES = [[/tiktok\.com/, "vídeo no TikTok"], [/youtube\.com|youtu\.be/, "vídeo no YouTube"], [/instagram\.com/, "vídeo no Instagram"]].map(([re, n]) => [new RegExp("^https?://([\\w-]+\\.)*(" + re.source + ")(/|$)"), n]);
  // endereços do texto; inclui o ")" final quando ele fecha um "(" do próprio endereço (Wikipedia)
  const urlsIn = str => [...String(str || "").matchAll(URL_RE)].map(m => { let u = m[0]; const nx = str[m.index + u.length]; if (nx === ")" && (u.match(/\(/g) || []).length > (u.match(/\)/g) || []).length) u += ")"; return { u, i: m.index }; });
  const linkName = u => { const k = SITES.find(([re]) => re.test(u)); if (k) return k[1]; try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "link"; } };
  const anchor = u => `<a class="xlink" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(linkName(u))}</a>`;
  const rich = t => {
    const re = mentionRe(), part = x => { const e = esc(x); return re ? e.replace(re, m => `<b class="mention">${m}</b>`) : e; };
    let out = "", last = 0; const str = String(t || "");
    for (const { u, i } of urlsIn(str)) { out += part(str.slice(last, i)) + anchor(u); last = i + u.length; }
    return out + part(str.slice(last));
  };
  const LINK_ICO = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7.5v9l7-4.5z"/></svg>`;
  // links do texto como etiquetas: nome do site em destaque e, se houver, a descrição escrita antes do endereço
  const linkList = t => { const str = String(t || ""), l = [...new Set(urlsIn(str).map(x => x.u))]; if (!l.length) return "";
    return `<div class="links">${l.map(u => { const before = str.slice(0, str.indexOf(u)).split("\n").pop().replace(/^[\d.\-\s]+/, "").replace(/[:\s]+$/, "");
      const k = SITES.find(([re]) => re.test(u)), site = k ? k[1].replace("vídeo no ", "") : linkName(u);
      const desc = before && before.length < 90 ? (norm(before).startsWith(norm(site)) ? before.slice(site.length).replace(/^[,:\s]+/, "") : before) : "";
      return `<a class="lchip" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${LINK_ICO}<span><b>${esc(site)}</b>${desc ? `<small>${esc(desc)}</small>` : ""}</span></a>`; }).join("")}</div>`; };
  const pendText = p => [p.subject, p.detail, ...S.comments.filter(c => c.pend_id === p.id).map(c => c.body)].join(" ");
  const myName = () => client ? (peopleNames().find(n => norm(n) === norm(who)) || who || "") : meName();
  function thread(p) {
    const cs = S.comments.filter(c => c.pend_id === p.id).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    return `<div class="thread">
      ${p.answer ? `<div class="msg"><p><b>Resposta anterior</b>${esc(p.answer)}</p></div>` : ""}
      ${cs.map(c => { const own = !client || norm(c.author) === norm(who);
        if (ui.open.has("ec-" + c.id)) return `<form class="newrow" data-form="edit-comment" data-id="${c.id}"><input name="body" value="${esc(c.body)}" required aria-label="Editar comentário"><button class="btn">Salvar</button><button type="button" class="ghost" data-act="open" data-key="ec-${c.id}">Cancelar</button></form>`;
        return `<div class="msg"><p><b>${esc(c.author || "Sem nome")} <small>${fmtWhen(c.created_at)}</small></b>${rich(c.body)}</p>${own ? `<span class="acts">
          <button class="icon" data-act="open" data-key="ec-${c.id}" aria-label="Editar comentário"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg></button>
          <button class="icon" data-act="del" data-t="comments" data-id="${c.id}" aria-label="Apagar comentário"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6"/></svg></button></span>` : ""}</div>`; }).join("")}
      <form class="newrow one cform" data-form="add-comment" data-pend="${p.id}"><input name="body" placeholder="Responder (use @ para chamar alguém)" data-sug="mention" autocomplete="off" required aria-label="Responder em ${esc(p.subject)}"><button class="btn">Enviar</button></form></div>`;
  }
  // conversa de uma dúvida: quem falou por último, se eu participei, se me marcaram e eu ainda não respondi
  function talk(p) {
    const me = norm(myName()), re = mentionRe();
    const ms = [{ who: p.author || "", t: Date.parse(p.created_at) || 0, text: [p.subject, p.detail].filter(Boolean).join(". ") },
      ...S.comments.filter(c => c.pend_id === p.id).map(c => ({ who: c.author || "", t: Date.parse(c.created_at) || 0, text: c.body, c: true }))].sort((a, b) => a.t - b.t);
    const isMe = m => !!me && norm(m.who) === me, mineL = ms.filter(isMe), myLast = mineL.length ? mineL[mineL.length - 1].t : 0, last = ms[ms.length - 1];
    const tagged = !!me && !!re && ms.some(m => !isMe(m) && m.t >= myLast && [...String(m.text).matchAll(re)].some(x => norm(x[1]) === me));
    return { ms, last, mine: mineL.length > 0, tag: !p.done && tagged, reply: !p.done && !tagged && mineL.length > 0 && !isMe(last), fresh: !isMe(last) && last.t > seenAt() };
  }
  // o que espera por mim: marcações sem resposta minha, respostas ao que escrevi, e as minhas outras conversas abertas
  function forMe() {
    const l = S.pendencias.map(p => [p, talk(p)]);
    return { tag: l.filter(x => x[1].tag), reply: l.filter(x => x[1].reply), quiet: l.filter(x => !x[0].done && x[1].mine && !x[1].tag && !x[1].reply) };
  }
  function pendRow(p, inRecipe) {
    const tk = talk(p), open = ui.open.has("p-" + p.id), rec = !inRecipe && p.recipe_id && get("recipes", p.recipe_id), n = tk.ms.length - 1;
    const key = norm(String(p.subject).split(":")[0]);
    const sug = S.recipes.filter(r => key && (norm(r.name).includes(key) || key.includes(norm(r.name))));
    const others = S.recipes.filter(r => !sug.includes(r)).sort((a, b) => a.name.localeCompare(b.name, "pt"));
    const last = n ? `<b>${esc(tk.last.who || "Alguém")}:</b> ${esc(cut(tk.last.text, 90))}` : esc(cut(p.detail || "", 110));
    const pills = `${tk.tag ? `<span class="tag sug">marcaram você</span>` : tk.reply ? `<span class="tag ok">${tk.fresh ? "resposta nova" : "responderam"}</span>` : ""}${tk.fresh && !tk.tag && !tk.reply && !p.done ? `<span class="tag new">nova</span>` : ""}${p.done ? `<span class="tag">resolvida</span>` : ""}${rec ? `<span class="tag t-rec">${esc(rec.name)}</span>` : ""}${n ? `<span class="pn">${n} ${n === 1 ? "resposta" : "respostas"}</span>` : ""}`;
    const PEN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>`;
    return `<li class="prow2 ${p.done ? "done" : ""} ${open ? "open" : ""}" data-pid="${p.id}" data-txt="${esc(norm(p.subject + " " + (p.detail || "")))}">
      <button class="phead" data-act="open" data-key="p-${p.id}" aria-expanded="${open}"><strong>${esc(p.subject)}</strong>${tk.last.t ? `<small class="pwhen">${n ? "resp. " : ""}${fmtWhen(tk.last.t)}</small>` : ""}${!open && last ? `<span class="plast">${last}</span>` : ""}${pills ? `<span class="pmeta">${pills}</span>` : ""}</button>
      ${open ? `<div class="pbody">${ui.open.has("ep-" + p.id) ? `<form class="pedit" data-form="edit-pend" data-id="${p.id}"><input name="subject" value="${esc(p.subject)}" required aria-label="Texto da dúvida"><textarea name="detail" rows="${Math.min(8, Math.max(2, Math.ceil(String(p.detail || "").length / 34)))}" placeholder="Detalhe (opcional)" aria-label="Detalhe">${esc(p.detail)}</textarea><div><button class="btn">Salvar</button><button type="button" class="ghost" data-act="open" data-key="ep-${p.id}">Cancelar</button></div></form>`
        : `${p.detail ? `<p class="pdet">${rich(p.detail)}</p>` : ""}${p.author ? `<small class="pby">${esc(p.author)}${fmtWhen(p.created_at) ? ", " + fmtWhen(p.created_at) : ""}</small>` : ""}`}
        ${noComments ? area("pendencias", p.id, "answer", p.answer, "Resposta") : thread(p)}
        <div class="pacts"><button class="ghost" data-act="pend-done" data-id="${p.id}" data-v="${p.done ? "" : "1"}">${p.done ? "Reabrir" : "Marcar como resolvida"}</button>
          ${!hasCol("pendencias", "recipe_id") ? "" : p.recipe_id ? `<button class="ghost" data-act="pend-out" data-id="${p.id}">Tirar da receita</button>` : `<button class="ghost" data-act="open" data-key="lk-${p.id}" aria-expanded="${ui.open.has("lk-" + p.id)}">É sobre uma receita</button>`}
          <span class="acts">${ui.open.has("ep-" + p.id) ? "" : `<button class="icon" data-act="open" data-key="ep-${p.id}" aria-label="Editar dúvida">${PEN}</button>`}
          <button class="icon" data-act="del" data-t="pendencias" data-id="${p.id}" aria-label="Excluir dúvida">${TRASH}</button></span></div>
        ${!p.recipe_id && ui.open.has("lk-" + p.id) ? `<div class="linker"><input type="search" class="lk-q" placeholder="Buscar receita" aria-label="Buscar receita">
          <div class="lk-list">${[...sug, ...others].map(r => `<button class="tagbtn" data-act="pend-link" data-id="${p.id}" data-r="${r.id}" data-name="${esc(norm(r.name))}">${esc(r.name)}</button>`).join("")}</div></div>` : ""}</div>` : ""}</li>`;
  }
  function vPend() {
    const f = forMe(), nMe = f.tag.length + f.reply.length, nMine = nMe + f.quiet.length, recOf = p => (p.recipe_id && get("recipes", p.recipe_id)) || null;
    const open = S.pendencias.filter(p => !p.done), done = S.pendencias.filter(p => p.done);
    if (!ui.pTab) ui.pTab = nMine ? "me" : "all";
    const withRec = [...new Set(S.pendencias.map(recOf).filter(Boolean))].sort((a, b) => a.name.localeCompare(b.name, "pt"));
    if (ui.pRec && ui.pRec !== "none" && !withRec.some(r => r.id === ui.pRec)) ui.pRec = "";
    const lastT = p => talk(p).last.t, byNew = (a, b) => lastT(b) - lastT(a) || byPos(a, b);
    const sec = (title, l, note) => l.length ? `<section class="pgrp"><h2 class="plab">${title} <small>${l.length}</small></h2>${note ? `<p class="hint">${note}</p>` : ""}<ul class="pend">${[...l].sort(byNew).map(p => pendRow(p)).join("")}</ul></section>` : "";
    const tab = (v, label, n, hot) => `<button data-act="ui-set" data-f="pTab" data-v="${v}" aria-pressed="${ui.pTab === v}">${label}${hot ? `<b>${n}</b>` : `<small>${n}</small>`}</button>`;
    let body;
    if (ui.pTab === "me") body = (sec("Marcaram você", f.tag.map(x => x[0]), "Esperam a sua resposta. Saem daqui quando você responde ou quando a dúvida é resolvida.")
      + sec("Responderam ao que você escreveu", f.reply.map(x => x[0])) + sec("Você abriu ou comentou, sem resposta nova", f.quiet.map(x => x[0])))
      || `<p class="empty">Nada seu em aberto. Aqui aparece o que marcarem você e tudo que você abrir ou comentar.</p>`;
    else {
      const base = (ui.pTab === "done" ? done : open).filter(p => !ui.pRec || (ui.pRec === "none" ? !recOf(p) : p.recipe_id === ui.pRec));
      if (ui.pOrder === "rec") body = sec("Gerais, sem receita", base.filter(p => !recOf(p))) + withRec.map(r => sec(esc(r.name), base.filter(p => p.recipe_id === r.id))).join("");
      else { const t0 = new Date().setHours(0, 0, 0, 0), wk = Date.now() - 7 * 864e5, age = p => { const t = lastT(p); return !t ? 3 : t >= t0 ? 0 : t >= wk ? 1 : 2; };
        body = ["Atualizadas hoje", "Nos últimos 7 dias", "Mais antigas", "Sem data (vieram da planilha)"].map((title, k) => sec(title, base.filter(p => age(p) === k))).join(""); }
      body = body || `<p class="empty">${ui.pRec ? "Nenhuma dúvida dessa receita aqui." : ui.pTab === "done" ? "Nenhuma dúvida resolvida ainda." : "Nenhuma dúvida em aberto."}</p>`;
    }
    return `<form class="newrow one pnew" data-form="add-pend"><input name="subject" placeholder="Escrever uma dúvida para o grupo" data-sug="mention" autocomplete="off" required aria-label="Nova dúvida"><button class="btn">Enviar</button></form>
    <div class="seg ptab" role="group" aria-label="Quais dúvidas mostrar">${tab("me", "Para mim", nMe || nMine, nMe > 0)}${tab("all", "Abertas", open.length)}${tab("done", "Resolvidas", done.length)}</div>
    ${ui.pTab === "me" ? `<p class="hint pexp">O que marcaram você e tudo que você abriu ou comentou e ainda está aberto.</p>`
      : `<div class="pfilter">${pill("pOrder", "Mais recentes primeiro", [["rec", "Separar por receita"]])}${pill("pRec", "Todas as receitas", [["none", "Sem receita"], ...withRec.map(r => [r.id, r.name])])}</div>`}
    ${S.pendencias.length > 5 ? `<input type="search" id="pend-q" placeholder="Buscar nas dúvidas" aria-label="Buscar nas dúvidas">` : ""}
    ${body}`;
  }

  function vTake() {
    const tot = shopping(), all = takeEntries(tot);
    hideOwner = !!ui.tWho && ui.tWho !== "-";
    const inHouse = ui.tStatus === "house", byS = st2 => all.filter(en => passF(en, { who: ui.tWho, status: st2 })), houseX = S.extras.filter(e => !e.buy && e.at_house);
    const shown = inHouse ? [] : byS(ui.tStatus), cnt = { todo: byS("todo").length, done: byS("done").length, house: houseX.length };
    bulk.set("shown", { name: hideOwner ? "Levar: " + ui.tWho : "Levar", list: shown });
    const acts = [...S.activities].sort(byPos), orphans = hideOwner ? all.filter(en => !en.r.owner && !isDone(en)).length : 0;
    const out = `${listTop({ who: ui.tWho, fWho: "tWho", fStatus: "tStatus", n: inHouse ? cnt.house : shown.length, cnt, doneLbl: "Já separado", addKey: "newtake",
      addForm: `<form class="newrow" data-form="add-extra"><input name="item" placeholder="O que levar" value="${esc(ui.q)}" required>${acts.length ? `<select name="activity" aria-label="Para quê"><option value="">Cada um leva</option>${acts.map(a => `<option value="${a.id}">Para: ${esc(a.name)}</option>`).join("")}</select>` : ""}<button class="btn">Adicionar</button></form>` })}
    ${inHouse ? (cnt.house ? `<p class="hint">Ninguém precisa levar: a casa de lá já tem. Vale confirmar com o dono da casa.</p>
      <ul class="plain houselist">${houseX.map(e => { const a = e.activity_id && get("activities", e.activity_id); return `<li><span>${esc(e.item)}${a ? ` <small class="note">${esc(a.name)}</small>` : ""}</span><button class="ghost" data-act="xhouse" data-id="${e.id}">Voltar para Levar</button></li>`; }).join("")}</ul>` : `<p class="empty">Nada marcado como "a casa já tem". Abra um item e marque "A casa já tem".</p>`)
      : groupList(shown, hideOwner ? "kind3" : "owner", tot, "h2", "take", shown.length <= 12) || `<p class="empty">${!all.length ? "Nada na lista ainda." : ui.tStatus === "todo" ? "Nada faltando aqui." : ui.tStatus === "done" ? "Nada separado ainda." : "Nenhum item com esses filtros."}</p>`}
    ${!inHouse && orphans ? `<button class="ltail" data-act="ui-set" data-f="tWho" data-v="-"><span><b>${orphans} ${orphans === 1 ? "item do grupo" : "itens do grupo"} sem responsável</b></span>${CHEV}</button>` : ""}`;
    hideOwner = false; return out;
  }

  function vHome() {
    const lists = S.recipes.filter(r => r.block === "Casa").sort(byPos);
    const plain = S.extras.filter(e => !e.activity_id).sort((a, b) => (xDone(a) - xDone(b)) || (!a.owner - !b.owner) || String(a.owner || "").localeCompare(String(b.owner || ""), "pt") || a.item.localeCompare(b.item, "pt"));
    const nSup = S.recipe_items.filter(i => lists.some(r => r.id === i.recipe_id)).length, addX = ui.open.has("newgen");
    const body = lists.map(r => vRecipe(r, true)).join(""), L0 = lists[0];
    return `<h2 class="hrow">Suprimentos <small>${nSup}</small>${L0 ? `<span class="htools"><button class="ghost" data-act="copy-list" data-key="r-${L0.id}">Copiar</button><button class="ghost" data-act="open" data-key="bulk-r-${L0.id}" aria-expanded="${ui.open.has("bulk-r-" + L0.id)}">Responsável</button></span>` : ""}</h2>
    ${L0 ? bulkPanel("r-" + L0.id) : ""}
    <p class="hint">Limpeza e descartáveis, com quantidade. Entram em Compras, ou em Levar se alguém trouxer.</p>
    ${body || `<p class="empty">Nenhuma lista de suprimentos.</p>`}
    <h2>Uso geral <small>${plain.filter(xDone).length}/${plain.length}</small></h2>
    <p class="hint">Toalha, travesseiro, repelente. Toque no item para definir quem leva ou se precisa comprar.</p>
    <ul class="xlist">${plain.map(e => xRow(e)).join("") || `<li class="empty">Nada na lista ainda.</li>`}</ul>
    <div class="itools"><button class="btn sm" data-act="open" data-key="newgen" aria-expanded="${addX}">${addX ? "Fechar" : "+ Item"}</button></div>
    ${addX ? `<form class="newrow one" data-form="add-extra"><input name="item" placeholder="Item de uso geral" required><button class="btn">Adicionar</button></form>` : ""}
    ${L0 && hasCol("pendencias", "recipe_id") ? `<section class="hdoubts">${doubtsBlock(L0, "h2")}<p class="hint">Perguntas sobre a casa: o que ela já tem, o que falta levar.</p></section>` : ""}`;
  }

  function vFun() {
    const addA = ui.open.has("newact");
    return `<div class="itools"><button class="btn sm ${addA ? "" : "primary"}" data-act="open" data-key="newact" aria-expanded="${addA}">${addA ? "Fechar" : "+ Atividade"}</button></div>
    ${addA ? `<form class="newrow one" data-form="new-activity"><input name="name" placeholder="Nome da atividade" required><button class="btn">Criar</button></form>` : ""}
    ${[...S.activities].sort(byPos).map(a => {
      const open = ui.open.has(a.id), items = S.extras.filter(e => e.activity_id === a.id).sort((x, y) => (xDone(x) - xDone(y)) || (!x.owner - !y.owner) || String(x.owner || "").localeCompare(String(y.owner || ""), "pt") || x.item.localeCompare(y.item, "pt"));
      const nd = items.filter(xDone).length, ed = ui.open.has("ed-" + a.id), addI = ui.open.has("ai-" + a.id);
      return `<article class="recipe act ${open ? "open" : ""}">
        <button class="rhead chev" data-act="open" data-key="${a.id}" aria-expanded="${open}"><span><span class="rname">${esc(a.name)}</span>${a.notes && !open ? `<span class="rmeta clip">${esc(a.notes)}</span>` : ""}</span>
          ${items.length ? `<span class="rprog ${nd === items.length ? "ok" : ""}" aria-label="${nd} de ${items.length} itens resolvidos">${nd}/${items.length}</span>` : `<span class="rprog none">sem itens</span>`}</button>
        ${open ? `<div class="rbody">
          <label class="fld">Como funciona${area("activities", a.id, "notes", a.notes, "Regras, quem organiza, quando")}</label>
          <h3>O que precisa <small>${nd}/${items.length}</small></h3>
          <ul class="xlist">${items.map(e => xRow(e)).join("") || `<li class="empty">Nada ainda.</li>`}</ul>
          <div class="itools"><button class="btn sm" data-act="open" data-key="ai-${a.id}" aria-expanded="${addI}">${addI ? "Fechar" : "+ Item"}</button>
            <button class="icon" data-act="open" data-key="ed-${a.id}" aria-expanded="${ed}" aria-label="Editar nome ou excluir a atividade"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg></button></div>
          ${addI ? `<form class="newrow one" data-form="add-extra" data-activity="${a.id}"><input name="item" placeholder="Item para comprar ou levar" required><button class="btn">Adicionar</button></form>` : ""}
          ${ed ? `<div class="rdetbox"><label class="fld">Nome${inp("activities", a.id, "name", a.name)}</label>
            <button class="btn danger" data-act="del" data-t="activities" data-id="${a.id}">Excluir atividade</button></div>` : ""}
        </div>` : ""}</article>`;
    }).join("") || `<p class="empty">Nenhuma atividade ainda. Crie a primeira acima.</p>`}`;
  }

  function vMine() {
    const names = peopleNames();
    const me = meName();
    const opts = names.some(n => norm(n) === norm(me)) || !me ? names : names.concat(me);
    if (!me) return `<p class="lead">Cadastre as pessoas do grupo em Ajustes para ver a lista de cada uma.</p><button class="btn" data-go="cfg">Abrir Ajustes</button>`;
    const tot = shopping(), allBuy = buyEntries(tot);
    const buyAll = allBuy.filter(en => isMine(ownOf(en), me)), takeAll = takeEntries(tot).filter(en => isMine(ownOf(en), me));
    const paid = payRows(allBuy).filter(b => norm(b.who) === norm(me)).reduce((t, b) => t + (Number(b.paid) || 0), 0);
    const self = norm(me) === norm(myName()), f = self ? forMe() : null;
    const card = (t, title, l, verbDone, emptyGo) => { const d = l.filter(en => doneFor(en, me)).length, left = l.length - d;
      return `<button class="dcard" data-act="my-go" data-t="${t}" data-s="${left ? "todo" : ""}" ${l.length ? "" : `data-all="1"`}><span class="tile-t">${title}</span>
        ${!l.length ? `<span class="dc-n"><i>Nada no nome de ${esc(me)}</i></span><span class="tile-s">${emptyGo}</span>`
        : `<span class="dc-n">${left ? `<b>${left}</b><i>${left === 1 ? "item falta" : "itens faltam"}</i>` : `<i>Tudo ${verbDone}</i>`}</span><span class="tile-s">${d} de ${l.length} prontos${t === "shop" && paid ? ` · já pagou R$ ${money.format(paid)}` : ""}</span>
        <span class="tile-bar" aria-hidden="true"><i style="width:${Math.round(100 * d / l.length)}%"></i></span>`}</button>`; };
    const drow = (n, one, many, key) => `<button class="drow ${n ? "" : "zero"}" data-act="pend-go" data-tab="me" ${key ? `data-key="${key}"` : ""}><b>${n}</b><span>${n === 1 ? one : many}</span>${CHEV}</button>`;
    return `<label class="seeing">Vendo a lista de <select class="pill" data-act="ui" data-f="me" aria-label="Lista de quem">${opts.map(n => `<option value="${esc(n)}" ${norm(n) === norm(me) ? "selected" : ""}>${esc(n)}${norm(n) === norm(myName()) ? " (você)" : ""}</option>`).join("")}</select></label>
    <div class="dash">
      ${card("shop", "Comprar", buyAll, "comprado", "Ver o que está sem responsável em Compras")}
      ${card("take", "Levar", takeAll, "separado", "Ver o que está sem responsável em Levar")}
      ${f ? `<div class="dcard wide dtalk"><span class="tile-t">Dúvidas</span>${f.tag.length + f.reply.length + f.quiet.length
        ? drow(f.tag.length, "marca você e espera resposta", "marcam você e esperam resposta") + drow(f.reply.length, "resposta ao que você escreveu", "respostas ao que você escreveu") + drow(f.quiet.length, "outra conversa sua, sem novidade", "outras conversas suas, sem novidade", "pquiet")
        : `<span class="tile-s">Nenhuma conversa sua em aberto.</span>`}</div>` : ""}
    </div>
    ${norm(me) === norm(myName()) && !noPrivate ? (pv => `<h2 class="sec">Só para mim <small>${pv.filter(p => p.done).length}/${pv.length}</small></h2>
    <p class="hint">Só você vê esta lista, em qualquer aparelho em que entrar. Boa para a sua mala.</p>
    <ul class="shop xlist plist">${pv.map(p => `<li class="prow ${p.done ? "done" : ""}">${tick("private", p.id, "done", p.done, "Feito: " + p.item)}<input data-act="set" data-t="private" data-id="${p.id}" data-f="item" value="${esc(p.item)}" aria-label="Item: ${esc(p.item)}"><button class="x" data-act="del" data-t="private" data-id="${p.id}" aria-label="Tirar ${esc(p.item)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6"/></svg></button></li>`).join("")}</ul>
    <form class="newrow one" data-form="add-private"><input name="item" placeholder="Adicionar à minha lista particular" required><button class="btn">Adicionar</button></form>`)([...S.private].sort((a, b) => (a.done - b.done) || byPos(a, b))) : ""}`;
  }

  const BK_ORDER = ["people", "ingredients", "recipes", "days", "activities", "recipe_items", "menu", "extras", "pendencias", "comments", "buys"];
  const BK_LABEL = { people: "pessoas", ingredients: "ingredientes", recipes: "receitas", days: "dias", activities: "atividades", recipe_items: "linhas de receita", menu: "pratos no cardápio", extras: "itens avulsos", pendencias: "dúvidas", comments: "comentários", buys: "compras registradas" };
  function downloadBackup(tag = "copia") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ exportado_em: new Date().toISOString(), dados: Object.fromEntries(Object.entries(S).filter(([t]) => t !== "private")) }, null, 1)], { type: "application/json" }));
    a.download = `ano-novo-${tag}-${new Date().toLocaleDateString("sv")}.json`; a.click(); URL.revokeObjectURL(a.href);
  }
  async function restoreBackup() {
    const bk = ui.bk; if (!bk || bk.busy) return;
    bk.busy = true; downloadBackup("antes-de-restaurar");
    let n = 0;
    try {
      for (const t of BK_ORDER) {
        let rows = bk.data[t] || []; if (!rows.length || (t === "buys" && noBuys)) continue;
        if (client) {
          // só as colunas que o banco tem hoje (a cópia pode ser mais antiga ou mais nova)
          const cols = S[t][0] ? Object.keys(S[t][0]) : null;
          if (cols) rows = rows.map(r => Object.fromEntries(cols.filter(c => c in r).map(c => [c, r[c]])));
          for (let i = 0; i < rows.length; i += 200) { const { error } = await client.from(PREFIX + t).upsert(rows.slice(i, i + 200), { defaultToNull: false }); if (error) throw new Error(`${BK_LABEL[t]}: ${error.message}`); }
        } else rows.forEach(r => { const k = S[t].findIndex(x => x.id === r.id); if (k >= 0) S[t][k] = r; else S[t].push(r); });
        n += rows.length;
      }
      ui.bk = null;
      if (client) await fetchAll(); else saveLocal();
      render(true); toast(`Cópia restaurada: ${n} registros.`);
    } catch (e) { console.error(e); bk.busy = false; render(true); toast(`A restauração parou: ${e.message}. Nada foi apagado; tente de novo.`); }
  }
  // busca geral e menu: uma lupa em todas as telas. Sem texto, mostra para onde ir; com texto, procura em tudo
  const FINDBTN = `<button class="findbtn" data-act="find" data-v="1" aria-label="Buscar e ir para outra tela"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/></svg></button>`;
  const FIND_MAX = 8;
  function flashRow(name, again) {
    requestAnimationFrame(() => {
      const all = [...view.querySelectorAll("li[data-name]")], li = all.find(l => l.dataset.name === name) || all.find(l => l.dataset.name.includes(name));
      if (!li) return;
      // grupo recolhido: abre de verdade (pelo botão), senão ele fecha de novo no próximo redesenho da tela
      const ul = li.closest("ul"); if (ul && ul.hidden) { const b = !again && ul.closest("section") && ul.closest("section").querySelector(".grp-h button"); if (b) { b.click(); return flashRow(name, true); } ul.hidden = false; }
      li.scrollIntoView({ block: "center" }); li.classList.add("flash"); setTimeout(() => li.classList.remove("flash"), 2200);
    });
  }
  function findOut() {
    const k = norm(ui.fq || ""), tot = shopping();
    if (!k) {
      const buy = buyEntries(tot), secs = SECTORS.map(x => [x, buy.filter(en => keyOf(en, "sector") === x).length]).filter(([, n]) => n);
      const blocks = BLOCKS.filter(b => b !== "Casa").map(b => [b, S.recipes.filter(r => r.block === b).length]).filter(([, n]) => n);
      return `<h3>Ir para</h3>
      <div class="findnav">${["start", "menu", "recipes", "home", "fun", "shop", "take", "mine", "pend", "cfg", "log", "help"].map(t => `<button data-go="${t}" ${ui.tab === t ? 'aria-current="page"' : ""}>${TITLE[t]}</button>`).join("")}</div>
      ${secs.length ? `<h3>Compras por seção</h3><div class="findchips">${secs.map(([x, n]) => `<button data-act="find-go" data-k="sector" data-v="${esc(x)}">${esc(x)}<small>${n}</small></button>`).join("")}</div>` : ""}
      ${blocks.length ? `<h3>Receitas por tipo</h3><div class="findchips">${blocks.map(([b, n]) => `<button data-act="find-go" data-k="block" data-v="${esc(b)}">${esc(b)}<small>${n}</small></button>`).join("")}</div>` : ""}`;
    }
    const hit = n => norm(n).includes(k), nameOf = en => en.k === "x" ? en.r.item : en.r.name;
    const uses = id => [...new Set(S.recipe_items.filter(x => x.ingredient_id === id).map(x => get("recipes", x.recipe_id)).filter(r => r && recipeCount(r)).map(r => r.name))];
    const itemRow = tab => en => { const u = en.k === "i" ? uses(en.r.id) : [], info = [en.k === "r" ? "receita levada pronta" : keyOf(en, "sector"), ownOf(en) || "sem responsável", u.length ? "em " + u.slice(0, 3).join(", ") + (u.length > 3 ? " e mais " + (u.length - 3) : "") : ""].filter(Boolean).join(", ");
      return `<li><button class="rowlink" data-act="find-go" data-k="item" data-tab="${tab}" data-v="${esc(norm(nameOf(en)))}">${esc(nameOf(en))}<small>${esc(info)}</small></button></li>`; };
    const grp = (title, list, row) => list.length ? `<h3>${title} <small>${list.length}</small></h3><ul class="plain">${list.slice(0, FIND_MAX).map(row).join("")}</ul>${list.length > FIND_MAX ? `<p class="hint">E mais ${list.length - FIND_MAX}. Escreva mais letras para afinar.</p>` : ""}` : "";
    const byName = (a, b) => nameOf(a).localeCompare(nameOf(b), "pt");
    const out = [
      grp("Receitas", S.recipes.filter(r => hit(r.name)).sort((a, b) => a.name.localeCompare(b.name, "pt")), r => `<li><button class="rowlink" data-act="open-recipe" data-id="${r.id}">${esc(r.name)}<small>${esc(r.block === "Casa" ? "lista da casa" : r.block + (recipeCount(r) ? "" : ", fora do cardápio"))}</small></button></li>`),
      grp("Compras", buyEntries(tot).filter(en => hit(nameOf(en))).sort(byName), itemRow("shop")),
      grp("Levar", takeEntries(tot).filter(en => hit(nameOf(en))).sort(byName), itemRow("take")),
      grp("Já tem na casa", S.ingredients.filter(i => tot.has(i.id) && isAtHouse(i) && hit(i.name)).map(r => ({ k: "i", r })).sort(byName), itemRow("home")),
      grp("Dúvidas", S.pendencias.filter(p => hit(p.subject) || hit(p.detail)), p => `<li><button class="rowlink" data-act="note-go" data-id="${p.id}">${esc(cut(p.subject || p.detail, 70))}<small>${p.done ? "resolvida" : "em aberto"}</small></button></li>`)
    ].join("");
    return out || `<p class="empty">Nada com esse nome.</p>`;
  }
  function findSheet() {
    return `<div class="sheet-bg" data-act="find" data-v=""></div>
    <section class="sheet find" role="dialog" aria-modal="true" aria-label="Buscar e ir para outra tela">
      <header><h2>Buscar</h2><button class="btn" id="sheet-x" data-act="find" data-v="">Fechar</button></header>
      <input type="search" id="find-q" placeholder="Item, receita ou dúvida" value="${esc(ui.fq || "")}" aria-label="Buscar em todo o site" autocomplete="off" enterkeyhint="search">
      <div id="find-out">${findOut()}</div>
    </section>`;
  }
  // avisos (sininho): comentários e dúvidas que outra pessoa escreveu.
  // "Visto" é uma data por pessoa (tabela an_seen, com cópia no aparelho): o que chegou depois dela é novo. Abrir o sininho marca tudo como visto.
  const BELL_D = `<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 2.2H4.4zM10 21a2.2 2.2 0 0 0 4 0"/>`;
  const NOTE_MAX = 40;
  let seenDb = 0, noSeen = false, userId = null;
  const seenKey = () => "an-visto-" + (client ? norm(who) : "local");
  const seenLocal = () => { try { return Number(localStorage.getItem(seenKey())) || 0; } catch { return 0; } };
  // quem nunca abriu o sininho vê como novo o que chegou na última semana
  const seenAt = () => Math.max(seenLocal(), seenDb) || Date.now() - 7 * 864e5;
  async function loadSeen() {
    if (!client) return;
    try { const r = await client.from(PREFIX + "seen").select("at").maybeSingle(); noSeen = !!r.error; if (r.data) seenDb = Math.max(seenDb, Date.parse(r.data.at) || 0); } catch { /* fica com a cópia do aparelho */ }
  }
  function markSeen() {
    const now = Date.now(); seenDb = Math.max(seenDb, now);
    try { localStorage.setItem(seenKey(), String(now)); } catch { /* sem armazenamento: vale só nesta visita */ }
    if (client && !noSeen && userId) client.from(PREFIX + "seen").upsert({ user_id: userId, at: new Date(now).toISOString() }).then(r => { if (r.error) console.error(r.error); }, () => {});
  }
  function notices() {
    const me = norm(myName()), re = mentionRe(), out = [];
    const tags = t => !!me && !!re && [...String(t || "").matchAll(re)].some(m => norm(m[1]) === me);
    const inMine = p => !!me && (norm(p.author) === me || S.comments.some(c => c.pend_id === p.id && norm(c.author) === me));
    for (const c of S.comments) {
      const p = get("pendencias", c.pend_id), t = Date.parse(c.created_at);
      if (p && t && c.author && norm(c.author) !== me) out.push({ t, who: c.author, text: c.body, p, reply: true, tag: tags(c.body), me: tags(c.body) || inMine(p) });
    }
    for (const p of S.pendencias) {
      const t = Date.parse(p.created_at);
      if (t && p.author && norm(p.author) !== me) out.push({ t, who: p.author, text: [p.subject, p.detail].filter(Boolean).join(". "), p, reply: false, tag: tags(p.subject + " " + (p.detail || "")), me: tags(p.subject + " " + (p.detail || "")) });
    }
    return out.sort((a, b) => b.t - a.t);
  }
  function bellBtn() {
    const s = seenAt(), l = notices().filter(n => n.t > s), me = l.filter(n => n.me).length, n = l.length;
    const label = !n ? "Avisos" : me ? `Avisos: ${me} para você, ${n} ${n === 1 ? "novo" : "novos"} no total` : `Avisos: ${n} ${n === 1 ? "novo" : "novos"}`;
    return `<button class="findbtn bellbtn${me ? " at" : n ? " new" : ""}" data-act="notes" data-v="1" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true">${BELL_D}</svg>${n ? `<b>${me || n}</b>` : ""}</button>`;
  }
  function notesSheet() {
    const since = ui.noteSince || seenAt(), list = notices().slice(0, NOTE_MAX);
    const row = n => {
      const rec = n.p.recipe_id && get("recipes", n.p.recipe_id), what = n.tag ? "marcou você" : n.reply ? (n.me ? "respondeu ao que você escreveu" : "comentou") : "abriu uma dúvida";
      const where = n.reply ? cut(n.p.subject || n.p.detail, 60) : rec ? rec.name : "";
      return `<li class="${n.me ? "me" : ""}"><button class="rowlink" data-act="note-go" data-id="${n.p.id}"><span class="nh"><b>${esc(n.who)}</b> ${what}${where ? ` em ${esc(where)}` : ""}</span><span class="nt">${esc(cut(n.text, 150))}</span><small>${fmtWhen(n.t)}</small></button></li>`;
    };
    const fresh = list.filter(n => n.t > since).sort((a, b) => (b.me - a.me) || (b.t - a.t)), old = list.filter(n => n.t <= since);
    const grp = (title, l) => l.length ? `<h3>${title} <small>${l.length}</small></h3><ul class="plain notes">${l.map(row).join("")}</ul>` : "";
    return `<div class="sheet-bg" data-act="notes" data-v=""></div>
    <section class="sheet find" role="dialog" aria-modal="true" aria-label="Avisos">
      <header><h2>Avisos</h2><button class="btn" id="sheet-x" data-act="notes" data-v="">Fechar</button></header>
      ${list.length ? grp("Novos", fresh) + grp(fresh.length ? "Anteriores" : "Já vistos", old) : `<p class="empty">Nenhum aviso ainda. Quando outra pessoa comentar ou abrir uma dúvida, aparece aqui.</p>`}
      <p class="hint">Para chamar alguém, escreva @ e o nome da pessoa no comentário: ela recebe o aviso em destaque.</p>
    </section>`;
  }
  function flashPend(id) {
    requestAnimationFrame(() => { const li = [...view.querySelectorAll("li[data-pid]")].find(l => l.dataset.pid === id); if (!li) return; li.scrollIntoView({ block: "center" }); li.classList.add("flash"); setTimeout(() => li.classList.remove("flash"), 2200); });
  }
  // histórico de alterações: quem grava é o banco (migration-11); o site só lê, quando a tela abre
  const LOG_F = { name: "nome", unit: "unidade", sector: "seção", when_buy: "momento da compra", buy_hint: "dica de compra", bought: "comprado", from_home: "leva de casa", owner: "responsável", note: "observação", store: "loja", paid: "valor pago", bought_by: "quem pagou", hint_qty: "quantidade de compra", can_freeze: "pode congelar", bf: "Black Friday", at_house: "já tem na casa",
    block: "tipo", serves: "serve", weekly: "semana toda", notes: "notas", prep: "modo de preparo", reviewed: "conferida", reviewed_by: "conferida por", brought: "levada pronta", brought_done: "separada", qty: "quantidade", suggested: "sugestão da IA", veg: "vegetariano", checked_by: "conferido por", src: "de onde vem", src_by: "quem traz", src_done: "separado", kind: "grupo",
    date: "data", people: "pessoas", veg_guest: "tem vegetariano", breakfast: "café da manhã", veg_option: "opção vegetariana", subject: "assunto", detail: "texto", answer: "resposta", done: "resolvido", recipe_id: "receita", ingredient_id: "ingrediente", day_id: "dia", pend_id: "dúvida", activity_id: "atividade", grp: "lista", item: "item", buy: "precisa comprar", body: "texto", author: "autor", created_at: "criado em" };
  const LOG_REF = { recipe_id: "recipes", ingredient_id: "ingredients", activity_id: "activities", pend_id: "pendencias", day_id: "days" };
  const LOG_T = [["recipes", "Receitas"], ["recipe_items", "Ingredientes das receitas"], ["ingredients", "Compras"], ["menu", "Cardápio"], ["days", "Dias"], ["pendencias", "Dúvidas"], ["comments", "Comentários"], ["extras", "Levar e atividades"], ["buys", "Compras registradas"], ["activities", "Atividades"], ["people", "Pessoas"]];
  const LOG_N = 150;
  const cut = (v, n) => { const t = String(v ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
  const logDay = v => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(v || "")); return m ? `${Number(m[3])}/${m[2]}` : String(v || ""); };
  const logWho = w => peopleNames().find(n => norm(n) === norm(w)) || (w === "sistema" ? "Ajuste direto no banco" : w || "Alguém");
  function logVal(k, v) {
    if (v === null || v === undefined || v === "") return "vazio";
    if (typeof v === "boolean") return v ? "sim" : "não";
    if (LOG_REF[k]) { const r = get(LOG_REF[k], v); return r ? cut(r.name || r.subject || logDay(r.date), 40) : "outro"; }
    if (k === "date") return logDay(v);
    if (typeof v === "number") return String(v).replace(".", ",");
    return cut(v, 60);
  }
  function logText(x) {
    const d = x.diff || {}, keys = Object.keys(d), L = `<b>${esc(cut(x.label || "sem nome", 70))}</b>`;
    const C = esc(x.tbl === "menu" ? logDay(x.ctx) : cut(x.ctx, 50));
    const det = () => keys.map(k => { const [a, b] = Array.isArray(d[k]) ? d[k] : [null, d[k]], long = [a, b].some(v => typeof v === "string" && v.length > 60); return long ? `${LOG_F[k] || k}: texto alterado` : `${LOG_F[k] || k}: ${logVal(k, a)} → ${logVal(k, b)}`; }).map(esc).join("<br>");
    if (x.tbl === "buys") {
      const one = v => { const o = v || {}, qty = o.qty == null ? "tudo" : cut(`${String(o.qty).replace(".", ",")} ${x.ctx || ""}`, 30); return esc([logWho(o.who || ""), qty, Number(o.paid) ? `R$ ${money.format(Number(o.paid))}` : ""].filter(Boolean).join(", ")); };
      if (x.op === "I") return [`registrou uma compra de ${L}`, one(d)];
      if (x.op === "D") return [`apagou uma compra de ${L}`, one(d)];
      return [`alterou uma compra de ${L}`, keys.map(k => `${k === "who" ? "quem" : k === "qty" ? "quantidade" : k === "paid" ? "valor pago" : k}: ${[0, 1].map(n => { const v = d[k][n]; return k === "qty" && v == null ? "tudo" : k === "who" ? logWho(v) : logVal(k, v); }).join(" → ")}`).map(esc).join("<br>")];
    }
    if (x.tbl === "menu") return [x.op === "D" ? `tirou ${L} do dia ${C}` : x.op === "I" ? `pôs ${L} no dia ${C}` : `trocou o prato do dia ${C} para ${L}`, ""];
    if (x.tbl === "recipe_items") {
      const R = C || "uma receita";
      if (x.op === "I") return [`adicionou ${L} em ${R}`, d.qty ? esc(`quantidade: ${logVal("qty", d.qty)}`) : ""];
      if (x.op === "D") return [`tirou ${L} de ${R}`, ""];
      if (keys.length === 1 && keys[0] === "checked_by") { const [a, b] = d.checked_by; return [`${String(b || "").length > String(a || "").length ? "conferiu" : "tirou a conferência de"} ${L} em ${R}`, ""]; }
      return [`alterou ${L} em ${R}`, det()];
    }
    const thing = { recipes: "a receita ", ingredients: "o ingrediente ", days: "o dia ", pendencias: "a dúvida ", comments: "o comentário ", people: "a pessoa ", activities: "a atividade ", extras: "o item " }[x.tbl] || "";
    const name = x.tbl === "days" ? `<b>${esc(logDay(x.label))}</b>` : L;
    const where = !C ? "" : x.tbl === "comments" ? ` na dúvida ${C}` : x.tbl === "pendencias" || x.tbl === "extras" ? ` (${C})` : "";
    const obj = thing + name + where;
    if (x.op === "I") return [`criou ${obj}`, ""];
    if (x.op === "D") return [`apagou ${obj}`, ""];
    const k = keys[0];
    if (keys.length === 1 && ["bought", "done", "brought_done"].includes(k) && Array.isArray(d[k]) && typeof d[k][1] === "boolean") return [`${d[k][1] ? (k === "bought" ? "marcou como comprado" : k === "brought_done" ? "marcou como separada" : "marcou como resolvido") : "desmarcou"} ${obj}`, ""];
    return [`alterou ${obj}`, det()];
  }
  async function loadLog(more) {
    const L = ui.log || (ui.log = { rows: [] });
    if (L.busy || !client) return;
    L.busy = true;
    let q = client.from(PREFIX + "log").select("*").order("id", { ascending: false }).limit(LOG_N);
    if (more && L.rows.length) q = q.lt("id", L.rows[L.rows.length - 1].id);
    let res; try { res = await q; } catch (e) { res = { error: e }; }
    L.busy = false; L.ready = true;
    if (res.error) L.err = /an_log|schema cache|does not exist|PGRST205|42P01/.test(`${res.error.code || ""} ${res.error.message || ""}`) ? "setup" : "net";
    else { L.err = null; L.rows = more ? L.rows.concat(res.data) : res.data; L.more = res.data.length === LOG_N; }
    if (ui.log === L && ui.tab === "log") render(true);
  }
  function vLog() {
    const back = `<button class="backlink" data-go="cfg"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>Ajustes</button>`;
    const L = ui.log;
    if (!client && !(L && L.ready)) return `${back}<p class="empty">O histórico só existe com o banco ligado.</p>`;
    if (!L || !L.ready) { if (!L || !L.busy) loadLog(); return `${back}<p class="empty">Carregando o histórico…</p>`; }
    if (L.err === "setup") return `${back}<p class="warn">O histórico começa a ser gravado depois que o arquivo supabase/migration-11.sql rodar no banco. O que mudou antes disso não aparece.</p>`;
    if (L.err) return `${back}<p class="empty">Não foi possível carregar o histórico. Confira a internet e abra a tela de novo.</p>`;
    const whos = [...new Set(L.rows.map(x => x.who))].map(w => [w, logWho(w)]).sort((a, b) => a[1].localeCompare(b[1], "pt"));
    const rows = L.rows.filter(x => (!ui.lWho || x.who === ui.lWho) && (!ui.lTbl || x.tbl === ui.lTbl));
    const today = new Date().toLocaleDateString("sv"), yest = new Date(Date.now() - 864e5).toLocaleDateString("sv");
    const groups = new Map();
    rows.forEach(x => { const dt = new Date(x.at), k = dt.toLocaleDateString("sv"); if (!groups.has(k)) groups.set(k, []); groups.get(k).push([x, dt]); });
    const dayName = k => k === today ? "Hoje" : k === yest ? "Ontem" : new Date(k + "T12:00").toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }).replace(/^./, c => c.toUpperCase());
    return `${back}
    <div class="frow logf">${pill("lWho", "Quem", whos)}${pill("lTbl", "O quê", LOG_T.filter(([t]) => L.rows.some(x => x.tbl === t)))}</div>
    ${rows.length ? [...groups].map(([k, l]) => `<h2>${esc(dayName(k))} <small>${l.length}</small></h2>
    <ul class="loglist">${l.map(([x, dt]) => { const [txt, det] = logText(x); return `<li><time datetime="${esc(x.at)}">${dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</time><p><strong>${esc(logWho(x.who))}</strong> ${txt}${det ? `<small>${det}</small>` : ""}</p></li>`; }).join("")}</ul>`).join("")
      : `<p class="empty">${L.rows.length ? "Nenhuma alteração com esses filtros." : "Nenhuma alteração registrada ainda."}</p>`}
    ${L.more ? `<p class="helplink"><button class="btn" data-act="log-more" ${L.busy ? "disabled" : ""}>Ver alterações mais antigas</button></p>` : ""}`;
  }
  // instalar como app: no Android o Chrome entrega o evento e o botão abre a instalação; no iPhone só dá para explicar o caminho
  let installEvt = null;
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; if (ui.tab === "help" || ui.tab === "start") render(); });
  window.addEventListener("appinstalled", () => { installEvt = null; if (ui.tab === "help" || ui.tab === "start") render(); });
  const isApp = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  function installBox() {
    if (isApp()) return "";
    const SHARE = `<svg class="shico" viewBox="0 0 24 24" role="img" aria-label="Compartilhar"><path d="M12 15V3.5M8 7l4-4 4 4M6 11H5v9h14v-9h-1"/></svg>`;
    return `<h2>Ter o site como app</h2>
    ${installEvt ? `<p class="hint">Fica com ícone na tela inicial e abre em tela cheia. Continua precisando de internet.</p><button class="btn primary" data-act="install">Instalar no celular</button>`
      : (() => {
        const last = `<li>Abra pelo ícone novo e entre uma vez com seu username.</li>`, add = `<li>Role a lista, escolha <q>Adicionar à Tela de Início</q> e confirme em <q>Adicionar</q>.</li>`;
        const L = {
          safari: `<h3 class="instfor">iPhone, pelo Safari</h3><ol class="howinst"><li>Toque em ${SHARE} Compartilhar, na barra de baixo. Se não aparecer, ele fica dentro do menu de três pontos.</li>${add}${last}</ol>`,
          crios: `<h3 class="instfor">iPhone, pelo Chrome</h3><ol class="howinst"><li>Toque em ${SHARE} Compartilhar, no canto direito da barra de endereço.</li>${add}${last}</ol>`,
          android: `<h3 class="instfor">Android, pelo Chrome</h3><ol class="howinst"><li>Abra o menu ⋮, no canto de cima.</li><li>Escolha <q>Adicionar à tela inicial</q> e depois <q>Instalar</q>.</li>${last}</ol>`
        };
        const ua = navigator.userAgent, order = isIOS() ? (/CriOS/.test(ua) ? ["crios", "safari"] : ["safari", "crios"]) : /Android/.test(ua) ? ["android"] : ["android", "safari", "crios"];
        return order.map(k => L[k]).join("");
      })()}`;
  }
  function vHelp() {
    const CKS = on => `<span class="ckb${on ? " on" : ""}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>`;
    const row = (sym, txt) => `<div><dt>${sym}</dt><dd>${txt}</dd></div>`;
    return `<p class="lead">O site junta o cardápio, as compras e o que cada pessoa leva. O que você muda aparece para o grupo na hora.</p>
    <h2>O que fazer</h2>
    <ol class="steps">
      <li><b>Confira as receitas que você conhece</b><span>Abra a receita e marque cada ingrediente que está certo, com a quantidade. Se algo estiver errado, toque no nome e ajuste.</span><button class="inl" data-go="recipes">Abrir Receitas</button></li>
      <li><b>Escolha o que você compra ou leva</b><span>Em Compras e em Levar, toque no item e ponha o seu nome. Tudo que é seu aparece junto em Minha parte. Comprou só uma parte? Abra o item e registre a sua compra, com a quantidade e o valor.</span><button class="inl" data-go="shop">Abrir Compras</button></li>
      <li><b>Responda as dúvidas</b><span>São as perguntas do grupo. O sininho, no alto, avisa quando marcam você ou respondem ao que você escreveu.</span><button class="inl" data-go="pend">Abrir Dúvidas</button></li>
    </ol>
    <h2>O que cada sinal quer dizer</h2>
    <dl class="legend">
      ${row(CKS(false) + CKS(true), "Conferência de um ingrediente. Fica verde quando alguém confirma que ele e a quantidade estão certos.")}
      ${row(`<span class="tag sug">sugestão da IA</span>`, "Quantidade estimada. Ninguém conferiu ainda.")}
      ${row(`<span class="tag new">novo</span>`, "Alguém acrescentou depois e ninguém conferiu ainda.")}
      ${row(LEAF_H, "Ingrediente da alternativa vegetariana do prato.")}
      ${row(`<span class="vflag miss">${LEAF_H}falta vegetariana</span>`, "O dia tem alguém vegetariano e nenhum prato atende. Vira <q>a conferir</q> quando existe uma opção, e <q>ok</q> depois que ela é conferida.")}
      ${row(`<i class="qdot"></i>`, "Em Compras: a quantidade vem de uma receita que ainda não foi conferida e pode mudar.")}
      ${row(`<svg class="shico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/></svg>`, "No alto de todas as telas: procura item, receita ou dúvida pelo nome e leva a qualquer tela.")}
      ${row(`<svg class="shico" viewBox="0 0 24 24" aria-hidden="true">${BELL_D}</svg>`, "No alto de todas as telas: avisa quando outra pessoa comenta ou abre uma dúvida. O número fica dourado quando marcaram você.")}
      ${row(`<b class="mention">@Nome</b>`, "Num comentário, escreva @ e o nome de alguém do grupo. A pessoa recebe um aviso em destaque no sininho.")}
    </dl>
    <p class="hint">Apagou algo sem querer? Fica 7 dias na lixeira, em Ajustes. Para qualquer outra dúvida, escreva na aba Dúvidas.</p>
    ${installBox()}`;
  }
  function vCfg() {
    const addP = ui.open.has("newperson"), CH = `<svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`;
    const people = `<h2>Pessoas do grupo <small>${S.people.length}</small></h2>
      <p class="hint">Os nomes que aparecem nas opções de responsável.</p>
      <ul class="plain ppl">${[...S.people].sort(byPos).map(p => `<li><i class="pav" aria-hidden="true">${esc(initials(p.name))}</i><span>${esc(p.name)}${client && norm(p.name) === norm(who) ? `<small class="you">você</small>` : ""}</span><button class="x" data-act="del" data-t="people" data-id="${p.id}" aria-label="Tirar ${esc(p.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6"/></svg></button></li>`).join("")}</ul>
      <div class="itools"><button class="btn sm" data-act="open" data-key="newperson" aria-expanded="${addP}">${addP ? "Fechar" : "+ Pessoa"}</button></div>
      ${addP ? `<form class="newrow one" data-form="add-person"><input name="name" placeholder="Nome da pessoa" required><button class="btn">Adicionar</button></form>` : ""}`;
    return `${people}
    <h2>Histórico</h2>
    <div class="actlist"><button class="actrow" data-go="log"><span><b>Histórico de alterações</b><small>Quem criou, mudou ou apagou cada coisa, e quando.</small></span>${CH}</button></div>
    <h2>Cópia e exportação</h2>
    <div class="actlist">
      <button class="actrow" data-act="backup"><span><b>Baixar cópia de segurança</b><small>Guarda tudo num arquivo, menos as listas particulares.</small></span>${CH}</button>
      <button class="actrow" data-act="xlsx"><span><b>Exportar planilha</b><small>Compras, o que levar, cardápio, receitas e dúvidas.</small></span>${CH}</button>
      <label class="actrow filebtn"><span><b>Restaurar de uma cópia</b><small>Traz de volta o que foi apagado ou alterado depois dela.</small></span>${CH}<input type="file" id="bk-file" class="sr" accept="application/json,.json"></label>
    </div>
    ${ui.bk ? `<div class="bkbox" role="group" aria-label="Restaurar cópia de segurança">
      <p><b>${esc(ui.bk.name)}</b>, feita em ${esc(fmtWhen(ui.bk.when) || "data desconhecida")}.</p>
      <p>${BK_ORDER.map(t => `${(ui.bk.data[t] || []).length} ${BK_LABEL[t]}`).join(", ")}.</p>
      <p class="hint">Restaurar traz de volta o que foi apagado e desfaz as alterações feitas depois dessa cópia. O que foi criado depois dela continua no site. Antes de restaurar, o site baixa uma cópia do estado atual.</p>
      <div class="newrow"><button class="btn primary" data-act="bk-restore" ${ui.bk.busy ? "disabled" : ""}>${ui.bk.busy ? "Restaurando…" : "Restaurar agora"}</button>${ui.bk.busy ? "" : `<button class="ghost" data-act="bk-cancel">Cancelar</button>`}</div></div>` : ""}
    ${(o => o.length ? `<h2>Ingredientes sem receita <small>${o.length}</small></h2>
    <p class="hint">Sobraram de receitas alteradas e nenhuma receita usa. Não aparecem em lista nenhuma; pode excluir.</p>
    <ul class="plain">${o.map(i => `<li><span>${esc(i.name)}</span><button class="ghost" data-act="del" data-t="ingredients" data-id="${i.id}">Excluir</button></li>`).join("")}</ul>` : "")(S.ingredients.filter(i => !S.recipe_items.some(x => x.ingredient_id === i.id) && !S.trash.some(t => ((t.payload || {}).recipe_items || []).some(x => x.ingredient_id === i.id))).sort((a, b) => a.name.localeCompare(b.name, "pt")))}
    ${noTrash ? "" : `<h2>Lixeira <small>${S.trash.length}</small></h2>
    <p class="hint">O que foi excluído fica aqui por 7 dias e pode voltar.</p>
    ${S.trash.length ? `<ul class="plain">${[...S.trash].sort((a, b) => String(b.deleted_at).localeCompare(String(a.deleted_at))).map(t => `<li><span>${esc(t.label)} <small class="note">${KIND[t.tbl] || ""}${t.deleted_by ? ", excluído por " + esc(t.deleted_by) : ""}</small></span><button class="ghost" data-act="restore" data-id="${t.id}">Restaurar</button></li>`).join("")}</ul>` : `<p class="empty">Nada na lixeira.</p>`}`}
    ${client ? `<h2>Sair</h2><div class="actlist"><button class="actrow out" data-act="logout"><span><b>Sair deste aparelho</b><small>Você entrou como ${esc(who)}. O login fica salvo aqui até sair.</small></span>${CH}</button></div>` : ""}`;
  }

  const MORE = `<button class="more-btn" data-act="scroll-right" aria-label="Ver mais"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button><button class="more-btn back" data-act="scroll-left" aria-label="Voltar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>`;
  function markScroll() {
    view.querySelectorAll(".hbox").forEach(b => {
      const sc = b.firstElementChild, upd = () => { b.classList.toggle("can-next", sc.scrollWidth - sc.clientWidth - sc.scrollLeft > 8); b.classList.toggle("can-prev", sc.scrollLeft > 24); };
      upd(); sc.addEventListener("scroll", upd, { passive: true });
    });
  }
  function vStart() {
    const tot = shopping(), buy = buyEntries(tot), take = takeEntries(tot), me = meName();
    const mine = [...buy, ...take].filter(en => isMine(ownOf(en), me));
    const days = [...S.days].sort((a, b) => a.date.localeCompare(b.date));
    let n = null;
    if (days[0]) { const [y, m, dd] = days[0].date.split("-").map(Number); n = Math.ceil((new Date(y, m - 1, dd) - new Date().setHours(0, 0, 0, 0)) / 864e5); }
    const next = WHEN.map(w => [w, buy.filter(en => keyOf(en, "when_buy") === w && !isDone(en)).length]).find(([, c]) => c);
    const act = S.recipes.filter(r => recipeCount(r) && r.block !== "Casa"), open = S.pendencias.filter(p => !p.done).length;
    const nextIds = new Set(next ? buy.filter(en => en.k === "i" && keyOf(en, "when_buy") === next[0] && !isDone(en)).map(en => en.r.id) : []);
    const buyNo = buy.filter(en => !ownOf(en) && !isDone(en)).length, takeNo = take.filter(en => !en.r.owner && !isDone(en)).length;
    const todo = new Map();
    S.recipe_items.forEach(it => { if (!nextIds.has(it.ingredient_id)) return; const r = get("recipes", it.recipe_id); if (r && !isRev(r) && recipeCount(r) && !(CK() && isChk(it))) todo.set(r.id, (todo.get(r.id) || 0) + 1); });
    const cnt = (l, f) => l.filter(f).length;
    // quase tudo sem dono ainda: convite neutro; sobrando poucos: alerta com o número
    const noOwner = (n, total) => !n ? "" : n > total / 2 ? `<span class="tile-a soft">Distribuir responsáveis</span>` : `<span class="tile-a">${n} sem responsável</span>`;
    const tile = (tab, sec, title, big, small, sub, cls = "", alert = "") => `<button class="tile ${cls}" data-go="${tab}" data-sec="${sec}"><span class="tile-t">${title}</span><span class="tile-n">${big}<i>${small}</i></span><span class="tile-s">${sub}</span>${alert}${typeof small === "string" && small[0] === "/" && Number(small.slice(1)) ? `<span class="tile-bar" aria-hidden="true"><i style="width:${Math.round(100 * big / Number(small.slice(1)))}%"></i></span>` : ""}</button>`;
    // primeira visita neste aparelho: os três passos, até a pessoa tocar em "Entendi"
    let seenIntro = true; try { seenIntro = !!ui.introOk || !!localStorage.getItem("an-intro"); } catch { /* sem armazenamento: não insiste */ }
    const intro = seenIntro ? "" : `<section class="intro"><h2>Como usar</h2><ol><li>Confira as receitas que você conhece.</li><li>Ponha seu nome no que você compra ou leva.</li><li>Responda as dúvidas do grupo.</li></ol>
      <div><button class="btn primary sm" data-act="intro-ok">Entendi</button><button class="ghost" data-go="help">Ver com mais detalhe</button></div></section>`;
    // o que é da pessoa vem antes dos totais do grupo
    const myBuy = buy.filter(en => isMine(ownOf(en), me) && !doneFor(en, me)).length, myTake = take.filter(en => isMine(ownOf(en), me) && !doneFor(en, me)).length, myTag = (f => f.tag.length + f.reply.length)(forMe());
    const fyRow = (n, one, many, attrs) => n ? `<button class="fy-row chev" ${attrs}><b>${n}</b><span>${n === 1 ? one : many}</span></button>` : "";
    const foryou = !me ? "" : `<section class="foryou"><h2>Para você${client ? "" : `, ${esc(me)}`}</h2>
      ${fyRow(myBuy, "item seu para comprar", "itens seus para comprar", 'data-act="my-go" data-t="shop" data-s="todo"') + fyRow(myTake, "item seu para levar", "itens seus para levar", 'data-act="my-go" data-t="take" data-s="todo"') + fyRow(myTag, "dúvida espera você", "dúvidas esperam você", 'data-act="go-mentions"')
        || `<p class="fy-none">${mine.length ? "Tudo o que está no seu nome já foi resolvido." : "Nada no seu nome ainda."}${buyNo + takeNo ? ` Ainda há ${buyNo + takeNo} ${buyNo + takeNo === 1 ? "item sem responsável" : "itens sem responsável"}: escolha o que você compra ou leva.` : ""}</p>
        ${buyNo + takeNo ? `<div class="fy-go">${buyNo ? `<button class="btn sm" data-go="shop">Ver Compras</button>` : ""}${takeNo ? `<button class="btn sm" data-go="take">Ver Levar</button>` : ""}</div>` : ""}`}
    </section>`;
    const waves = [0, 1, 2, 3, 4, 5, 6].map(k => { const y = 10 + k * 12, a = k % 2 ? 7 : -7; return `<path d="M-20 ${y} C 60 ${y + a}, 140 ${y - a}, 220 ${y} S 380 ${y + a}, 460 ${y} S 620 ${y - a}, 700 ${y} S 860 ${y + a}, 940 ${y}"/>`; }).join("");
    return `<section class="hero">
      <div class="top-row"><span class="hbrand"><b>Ano Novo 26/27</b><small>${days.length ? (f => `${f(days[0].date)} a ${f(days[days.length - 1].date)}`)(d => { const [, m, dd] = d.split("-").map(Number); return `${dd} de ${["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"][m - 1]}`; }) : ""}</small></span><span class="tr-r">${FINDBTN}${bellBtn()}${acct()}</span></div>
      ${n === null ? "" : n > 0 ? `<p class="count"><b>${n}</b><span>${n === 1 ? "dia para" : "dias para"}<br>a viagem</span></p>` : `<p class="count"><b>Já</b><span>estamos<br>na viagem</span></p>`}
      <svg class="waves7" viewBox="0 0 900 96" preserveAspectRatio="none" aria-hidden="true">${waves}</svg>
    </section>
    ${intro}${foryou}
    <h2 class="vh">Cardápio da semana</h2>
    <div class="hbox"><div class="strip">${days.map(d => { const L = dayLabel(d, true), ds = S.menu.filter(m => m.day_id === d.id).sort(byPos).map(m => get("recipes", m.recipe_id)).filter(Boolean);
      return `<button class="sday ${d.veg_guest ? "veg" : ""}" data-act="goto-day" data-id="${d.id}"><span class="sd-h"><b>${L.dd}</b><span>${L.wk}</span></span>${ds.length ? byCat(ds).map(([b, l]) => b === "Jantar" ? `<em class="main">${esc(l.map(r => short(r.name)).join(", "))}</em>`
        : `<small class="cat">${esc(b)}</small><em>${esc(l.map(r => short(r.name)).join(", "))}</em>`).join("") : `<em class="none">sem prato</em>`}${d.veg_guest ? (st => `<span class="vflag ${st}">${LEAF_H}${st === "ok" ? "vegetariana ok" : st === "pend" ? "vegetariana a conferir" : "falta vegetariana"}</span>`)(dayVegState(d)) : ""}</button>`; }).join("")}</div>${MORE}</div>
    ${next ? `<div class="nextbuy"><button class="nb-main" data-go="shop"><span>Próxima etapa de compras</span><strong>${esc(next[0])}</strong><em>${next[1]} ${next[1] === 1 ? "item por comprar" : "itens por comprar"}</em></button>
      ${todo.size ? `<button class="nb-sub chev" data-act="open" data-key="todo" aria-expanded="${ui.open.has("todo")}">${todo.size} ${todo.size === 1 ? "receita dessa etapa ainda tem" : "receitas dessa etapa ainda têm"} quantidade estimada</button>` : `<span class="nb-ok">As receitas dessa etapa já foram conferidas.</span>`}</div>
    ${todo.size && ui.open.has("todo") ? `<ul class="plain">${[...todo].map(([id, c]) => `<li><button class="rowlink" data-act="open-recipe" data-id="${id}">${esc(get("recipes", id).name)}<small>${c} ${c === 1 ? "item" : "itens"} nessa etapa</small></button></li>`).join("")}</ul>` : ""}` : ""}
    <h2 class="grp-t">Do grupo</h2>
    <div class="tiles">
      ${tile("shop", "compras", "Compras", cnt(buy, isDone), `/${buy.length}`, "itens comprados", "", noOwner(buyNo, buy.length))}
      ${tile("take", "levar", "Levar", cnt(take, isDone), `/${take.length}`, "itens separados", "", noOwner(takeNo, take.length))}
      ${tile("pend", "pend", "Dúvidas", open, "", "em aberto", "", (n => n ? `<span class="tile-a">${n === 1 ? "1 espera você" : n + " esperam você"}</span>` : "")(myTag))}
      ${tile("recipes", "plano", "Receitas", cnt(act, isRev), `/${act.length}`, "receitas conferidas")}
    </div>
    <p class="helplink"><button class="ghost" data-go="help">Como funciona o site</button>${isApp() ? "" : installEvt ? `<button class="ghost" data-act="install">Instalar como app</button>` : `<button class="ghost" data-act="how-install">Instalar como app</button>`}</p>
`;
  }

  function filterShop() {
    const k = norm(ui.q);
    let total = 0;
    view.querySelectorAll("section.grp").forEach(sec => {
      const ul = sec.querySelector("ul"); let hit = 0;
      ul.querySelectorAll(":scope > li[data-name]").forEach(li => { li.hidden = !!k && !li.dataset.name.includes(k); if (!li.hidden) hit++; });
      ul.hidden = k ? false : ul.dataset.closed === "1";
      sec.hidden = !!k && !hit; total += hit;
    });
    const nh = view.querySelector(".nohit"); if (nh) nh.hidden = !(k && !total);
  }

  /* ---------- texto -> ingredientes, e exportação ---------- */
  const UNITS = { g: "g", gr: "g", grama: "g", gramas: "g", kg: "kg", quilo: "kg", quilos: "kg", ml: "ml", l: "L", litro: "L", litros: "L", un: "un", unidade: "un", unidades: "un",
    lata: "lata", latas: "lata", pacote: "pacote", pacotes: "pacote", garrafa: "garrafa", garrafas: "garrafa", caixa: "caixa", caixas: "caixa", pote: "pote", potes: "pote",
    "maço": "maço", "maços": "maço", dente: "dente", dentes: "dente", colher: "colher", colheres: "colher", "xícara": "xícara", "xícaras": "xícara", fatia: "fatia", fatias: "fatia",
    saco: "saco", sacos: "saco", "pé": "pé", "pés": "pé", vidro: "vidro", vidros: "vidro", bandeja: "bandeja", bandejas: "bandeja" };
  function parseLine(line) {
    let t = line.replace(/^[\s\-•*]+/, "").trim(); if (!t) return null;
    let qty = 0, unit = "";
    const m = t.match(/^(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?)\s*(.*)$/);
    if (m) {
      const pf = x => parseFloat(String(x).replace(",", ".")) || 0, [a, b] = m[1].split("/");
      qty = b ? pf(a) / (pf(b) || 1) : pf(a); t = m[2];
      const w = t.split(/\s+/)[0] || "", u = UNITS[w.toLowerCase().replace(/\.$/, "")];
      if (u) { unit = u; t = t.slice(w.length).trim().replace(/^(de|do|da)\s+/i, ""); }
    }
    return t ? { name: t[0].toUpperCase() + t.slice(1), qty, unit } : null;
  }
  async function exportXlsx() {
    if (!window.XLSX) {
      toast("Preparando a planilha…");
      try { await new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"; sc.onload = ok; sc.onerror = no; document.head.append(sc); }); }
      catch { return toast("Não foi possível baixar o gerador de planilha. Confira a conexão."); }
    }
    const X = window.XLSX, tot = shopping(), sn = b => (b ? "sim" : "não");
    const payWho = en => noBuys ? en.r.bought_by || "" : buysOf(en.k, en.r.id).map(b => `${b.who || "sem nome"}${en.k === "i" && b.qty != null ? " " + String(b.qty).replace(".", ",") : ""}`).join("; ");
    const itemRow = en => en.k === "r" ? [en.r.name + " (receita pronta)", "", "", "", "", "", en.r.owner || "", sn(en.r.brought_done), "", 0, ""] : en.k === "i"
      ? [en.r.name, buyState("i", en.r, (tot.get(en.r.id) || {}).qty || 0).T, en.r.unit, secOf(en.r), isHome(en.r) ? "" : realWhen(en.r), en.r.store || "", ownOf(en) || "", sn(isDone(en)), payWho(en), paidSum([en]), en.r.note || "", sn(isBF(en.r))]
      : [en.k === "l" ? `${en.r.name} (para ${en.r.rec.name})` : en.k === "p" ? `${en.r.name} (parte trazida de casa)` : en.r.item, en.k === "l" || en.k === "p" ? en.r.qty : "", en.k === "l" || en.k === "p" ? en.r.unit : "", keyOf(en, "sector"), "", en.r.store || "", en.r.owner || "", sn(isDone(en)), payWho(en), paidSum([en]), ""];
    const head = ["Item", "Quantidade", "Unidade", "Seção", "Momento", "Loja", "Responsável", "Feito", "Quem pagou", "Valor pago", "Observação", "Black Friday"];
    const days = [...S.days].sort((a, b) => a.date.localeCompare(b.date));
    const sheets = {
      "Compras": [head, ...buyEntries(tot).map(itemRow)],
      "Levar": [head, ...takeEntries(tot).map(itemRow)],
      "Cardápio": [["Dia", "Pratos", "Pessoas", "Precisa de opção vegetariana", "Café da manhã", "Observações"], ...days.map(d => [dayLabel(d), byCat(S.menu.filter(m => m.day_id === d.id).map(m => get("recipes", m.recipe_id)).filter(Boolean)).map(([b, l]) => `${b}: ${l.map(r => r.name).join(", ")}`).join("; "), d.people, sn(d.veg_guest), sn(d.breakfast), d.notes || ""])],
      "Receitas": [["Receita", "Tipo", "No cardápio", "Receita conferida", "Ingrediente", "Quantidade", "Unidade", "Observação", "Conferido por", "Alternativa vegetariana", "De onde vem"], ...S.recipes.slice().sort(byPos).flatMap(r => S.recipe_items.filter(i => i.recipe_id === r.id).sort(byPos).map(i => { const g = get("ingredients", i.ingredient_id) || {}; return [r.name, r.block, recipeStatus(r).text, sn(isRev(r)), g.name || "", i.qty || 0, g.unit || "", i.note || "", checkers(i).join(", "), sn(i.veg === "sim"), i.src === "house" ? "Já tem na casa" : i.src === "take" ? (i.src_by || "Alguém") + " traz" : isAtHouse(g) ? "Já tem na casa" : isHome(g) ? "Responsável leva" : "Comprar"]; }))],
      "Dúvidas": [["Tipo", "Assunto", "Detalhe", "Resolvida", "Receita", "Conversa"], ...S.pendencias.map(p => [p.kind, p.subject, p.detail, sn(p.done), (get("recipes", p.recipe_id) || {}).name || "", [p.answer, ...S.comments.filter(c => c.pend_id === p.id).map(c => `${c.author}: ${c.body}`)].filter(Boolean).join(" | ")])],
    };
    const wb = X.utils.book_new();
    for (const [name, rows] of Object.entries(sheets)) X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows), name);
    X.writeFile(wb, `ano-novo-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  /* ---------- ações ---------- */
  const num = v => { const n = parseFloat(String(v).replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
  const GUESS = [["Congelados", /congelad|sorvete|guioza|rolinho|polpa/], ["Padaria", /^pao|pao de|torrad|bolo/],
    ["Bebidas", /cerveja|vinho|espumante|vodka|rum|sake|refrigerante|^suco|agua|coca|sprite|gelo|aperol|gin\b|tonica|energetico|cachaca|whisky|tequila|licor/],
    ["Mercearia", /em po|em conserva|enlatad|\(lata\)|molho|extrato|geleia|suco em|seco|seca|desidratad|oleo|azeite|vinagre|farinha|acucar|\bsal\b|tempero pronto|pasta de|leite de coco|coco ralado|macarrao|massa|crispy|frita|chips/],
    ["Hortifruti", /tomate|cebola|alho|alface|rucula|coentro|salsa|cebolinha|batata|cenoura|limao|laranja|abacate|pepino|repolho|fruta|banana|morango|pimentao|abobrinha|berinjela|legume|verdura|manjericao|hortela|abacaxi|melancia|melao|mamao|maracuja|pessego|ameixa|goiaba|tangerina|mexerica|framboesa|mirtilo|cereja|acerola|lichia|pitaya|brocolis|espinafre|agriao|acelga|chicoria|escarola|abobora|chuchu|quiabo|vagem|ervilha fresca|milho verde|mandioca|aipim|inhame|beterraba|rabanete|gengibre|pimenta dedo|pimenta fresca|cogumelo|shimeji|shitake|champignon fresco|alho-poro|alho poro|salsao|erva-doce|alecrim|tomilho|louro fresco|salvia|endro|rucula|folhas|\b(manga|maca|pera|uva|kiwi|figo|coco|caju|nabo|amora|dill|aipo|couve|broto)s?\b/],
    ["Açougue e peixaria", /carne|frango|linguica|bacon|peixe|salmao|costela|picanha|sobrecoxa|peito|camarao|file/],
    ["Frios e laticínios", /queijo|leite|iogurte|manteiga|requeijao|creme de leite|cream cheese|presunto|salame|ricota|mussarela|ovo/],
    ["Casa e descartáveis", /papel|detergente|guardanapo|saco de lixo|copo|descartavel|carvao|esponja/]];
  const guessRaw = name => { const k = norm(name); return (GUESS.find(([, re]) => re.test(k)) || [""])[0]; };
  const guessSector = name => guessRaw(name) || "Mercearia";
  function ensureIngredient(name, unit, sector) {
    const found = findIng(name); if (found) return found;
    const ing = { id: uid(), name: name.trim(), unit: (unit || "un").trim() || "un", sector: sector || guessSector(name), when_buy: "Antes da viagem", buy_hint: "", bought: false, from_home: false, owner: "", note: "" };
    S.ingredients.push(ing); persist("ingredients", ing);
    toast(`Ingrediente novo: ${ing.name}, em ${ing.sector}.`);
    return ing;
  }

  // comprar (e quando), alguém traz de casa, ou a casa de lá já tem
  function planApply(g, v) {
    const patch = { from_home: v === "take" }; if (hasHouse()) patch.at_house = v === "house";
    if (v.startsWith("w:")) patch.when_buy = v.slice(2); else if (g.when_buy === HOME) patch.when_buy = "A definir";
    const was = isAtHouse(g) ? "house" : isHome(g) ? "take" : "buy", now = v.startsWith("w:") ? "buy" : v;
    if (was !== now) toast(now === "buy" ? "Voltou para a lista de compras." : now === "take" ? (g.owner ? "Foi para a lista de levar." : "Foi para a lista de levar. Falta definir quem leva.") : "A casa já tem: saiu das listas. Fica no fim de Compras, se precisar voltar.");
    update("ingredients", g.id, patch, true);
  }
  view.addEventListener("change", e => {
    const el = e.target, act = el.dataset.act;
    if (el.id === "bk-file") {
      const file = el.files && el.files[0]; if (!file) return;
      return void file.text().then(txt => {
        const j = JSON.parse(txt), data = j && j.dados;
        if (!data || !Array.isArray(data.recipes) || !Array.isArray(data.ingredients)) throw new Error("formato");
        ui.bk = { name: file.name, when: j.exportado_em, data }; render(true);
      }).catch(() => { ui.bk = null; render(true); toast("Esse arquivo não é uma cópia de segurança deste site."); });
    }
    if (act === "plan") {
      const g = get("ingredients", el.dataset.id); if (!g) return;
      return planApply(g, el.value);
    }
    if (el.name === "sector" && el.closest(".secpick")) { el.dataset.touched = "1"; el.closest(".secpick").classList.toggle("ask", !el.value); }
    if (!act) return;
    const force = el.type === "checkbox" || el.tagName === "SELECT";
    if (act === "buy-set") {
      const b = get("buys", el.dataset.id); if (!b) return;
      const f = el.dataset.f, v = f === "who" ? el.value : f === "qty" && !el.value.trim() ? null : Math.max(num(el.value), 0);
      b[f] = v; persistPatch("buys", b.id, { [f]: v });
      const [k, t, fl, r] = buyParent(b); syncFlag(k, t, fl, r);
      return render(true);
    }
    if (act === "set") {
      const { t, id, f } = el.dataset;
      let v = el.type === "checkbox" ? el.checked : el.dataset.num ? num(el.value) : el.type === "number" ? (parseInt(el.value, 10) || 0) : el.value;
      const patch = { [f]: v };
      if (t === "private" && f === "item" && !String(v).trim()) return render(true);
      if (t === "recipe_items" && f === "qty" && !CK()) patch.suggested = false;
      if (t === "ingredients" && f === "name") {
        v = v.trim(); const dup = findIng(v);
        if (!v || (dup && dup.id !== id)) { toast(v ? `Já existe um ingrediente chamado ${dup.name}.` : "O nome não pode ficar vazio."); return render(true); }
        patch.name = v;
      }
      if (["recipes", "extras", "activities"].includes(t) && (f === "name" || f === "item") && !String(v).trim()) return render(true);
      const cur = get(t, id) || {};
      if (t === "ingredients" && f === "bought") return toggleDone("i", id, v);
      if (t === "extras" && f === "done") return toggleDone("x", id, v);
      if (t === "ingredients" && f === "buy_hint" && hasCol(t, "hint_qty")) patch.hint_qty = (shopping().get(id) || {}).qty ?? null;
      if (t === "ingredients" && f === "unit") { patch.unit = String(v).trim() || "un"; const n = new Set(S.recipe_items.filter(i => i.ingredient_id === id).map(i => i.recipe_id)).size; if (n > 1) toast(`A unidade mudou neste ingrediente em todas as ${n} receitas que usam ele.`); }
      if (t === "ingredients" && f === "bf" && !v && (get(t, id) || {}).when_buy === BF) patch.when_buy = "Antes da viagem";
      if (ui.tab !== "fun" && ((t === "extras" && f === "buy") || (t === "ingredients" && f === "from_home"))) toast((t === "extras") === !!v ? "Foi para a lista de compras." : "Foi para a lista de levar.");
      update(t, id, patch, force);
    } else if (act === "veg-sw") {
      update("recipe_items", el.dataset.id, { veg: el.checked ? "sim" : "" }, true);
    } else if (act === "owner") {
      const { t, id, name } = el.dataset, row = get(t, id), fld = el.dataset.fld || "owner"; if (!row) return;
      const lineBuy = t === "recipe_items" && fld === "src_by" && !row.src;
      if (lineBuy) spreadOwner(get("ingredients", row.ingredient_id));   // esta receita ganha nome próprio; as outras ficam com quem já estava
      const base = row[fld];   // no ingrediente (Compras), o nome vale só para o que ainda não tem dono nas receitas
      let v;
      if (name === "Todos") v = el.checked ? "Todos" : "";
      else {
        const cur = owners(base).filter(n => n !== "Todos" && n !== name);
        if (el.checked) cur.push(name);
        const order = peopleNames();
        v = cur.sort((a, b) => ((order.indexOf(a) + 999) % 999) - ((order.indexOf(b) + 999) % 999)).join(", ");
      }
      if (lineBuy) { row.src_by = v; persistPatch(t, id, { src_by: v }); if (!ui.open.has("solo-" + id)) normOwner(get("ingredients", row.ingredient_id)); return render(true); }
      if (t === "recipe_items" && fld === "src_by" && row.src === "take" && !v) { const g2 = get("ingredients", row.ingredient_id), u1 = g2 && snapIng(g2); ui.open.delete("own-" + id); update(t, id, { src: "", src_by: "", src_done: false }, true); return toast("Sem ninguém para trazer, essa parte voltou para as compras.", null, u1 ? undoFor(u1) : null); }
      update(t, id, { [fld]: v }, true);
    } else if (act === "line-all") {
      const it = get("recipe_items", el.dataset.id), g = it && get("ingredients", it.ingredient_id); if (!g) return;
      if (!el.checked) { ui.open.add("solo-" + it.id); return render(true); }   // só desmarca: nada muda nos dados até trocar a pessoa ou o modo
      const u0 = snapIng(g); ui.open.delete("solo-" + it.id); unwhole(g); if (!it.src) spreadOwner(g);
      const src = it.src || "", by = src === "house" ? "" : it.src_by || "";
      S.recipe_items.filter(x => x.ingredient_id === g.id && x.id !== it.id && ((x.src || "") !== src || (x.src_by || "") !== by)).forEach(x => { const q = { src, src_by: by, src_done: (x.src || "") === src ? !!x.src_done : false }; Object.assign(x, q); persistPatch("recipe_items", x.id, q); });
      if (!src) normOwner(g);
      render(true); toast(`Agora vale para todas as receitas com ${g.name}.`, null, undoFor(u0));
    } else if (act === "weekly-sw") {
      const r = get("recipes", el.dataset.id); if (!r) return;
      if (!el.checked) S.menu.filter(m => m.recipe_id === r.id).forEach(m => { removeLocal("menu", m.id); persistDelete("menu", m.id); });
      toast(el.checked ? `${r.name} entrou no cardápio da semana.` : `${r.name} saiu do cardápio, de todos os dias e das compras.`); update("recipes", r.id, { weekly: el.checked }, true);
    } else if (act === "cups") {
      const it = get("recipe_items", el.dataset.id), ing = it && get("ingredients", it.ingredient_id), d = dens(ing), n = parseFloat(String(el.value).replace(",", "."));
      if (!d || !(n > 0)) return render(true);
      const q = Math.round(n * d); toast(`${nf.format(n)} ${n <= 1 ? "xícara" : "xícaras"} de ${ing.name}: ${q} ${ing.unit}.`); update("recipe_items", it.id, CK() ? { qty: q } : { qty: q, suggested: false }, true);
    } else if (act === "repoint") {
      const it = get("recipe_items", el.dataset.id), name = el.value.trim();
      if (!it || !name) return render(true);
      const cur = get("ingredients", it.ingredient_id);
      if (cur && cur.name === name) return;
      // só mudou maiúscula ou acento, ou o nome é novo e o ingrediente só existe nesta linha: renomeia o próprio ingrediente
      const alone = cur && S.recipe_items.filter(i => i.ingredient_id === cur.id).length === 1;
      if (cur && (norm(cur.name) === norm(name) || (alone && !findIng(name)))) return update("ingredients", cur.id, { name }, true);
      const ing = ensureIngredient(name, cur && cur.unit);
      update("recipe_items", it.id, { ingredient_id: ing.id }, true);
    } else if (act === "menu-add") {
      if (el.value) add("menu", { id: uid(), day_id: el.dataset.day, recipe_id: el.value, pos: nextPos("menu") });
    } else if (act === "ui") {
      ui[el.dataset.f] = el.type === "checkbox" ? el.checked : el.value; render(true);
    }
  });
  view.addEventListener("input", e => {
    const el = e.target;
    if (el.id === "find-q") { ui.fq = el.value; const o = document.getElementById("find-out"); if (o) o.innerHTML = findOut(); }
    if (el.id === "shop-q") { ui.q = el.value; filterShop(); }
    if (el.id === "rec-q") { ui.rq = el.value; filterRecipes(); }
    if (el.id === "pend-q") { const k = norm(el.value); view.querySelectorAll(".pgrp").forEach(g => { let n = 0; g.querySelectorAll(":scope > .pend > li").forEach(li => { li.hidden = !!k && !li.dataset.txt.includes(k); n += !li.hidden; }); g.hidden = !n; }); }
    if (el.classList.contains("lk-q")) { const k = norm(el.value); el.parentNode.querySelectorAll("[data-name]").forEach(b => { b.hidden = !!k && !b.dataset.name.includes(k); }); }
    if (el.dataset.act === "ing-hint") {
      const u = el.form.elements.unit, g = findIng(el.value);
      // sugere a unidade da lista, sem travar: quem escreveu outra unidade fica com a sua
      if (!u.value || u.dataset.auto === u.value) u.value = g ? g.unit : "";
      u.dataset.auto = g ? g.unit : "";
      // ingrediente novo: mostra a seção com o palpite; sem palpite, pede para escolher
      const sp = el.form.querySelector(".secpick"), ss = sp && sp.querySelector("select");
      if (sp) { const isNew = !g && el.value.trim().length > 1; sp.hidden = !isNew; if (isNew && !ss.dataset.touched) ss.value = guessRaw(el.value); sp.classList.toggle("ask", isNew && !ss.value); }
    }
  });
  function closeSheet() {
    const id = ui.sheet; if (!id) return;
    ui.sheet = null; render(true);
    const b = view.querySelector(`[data-act="sheet-day"][data-id="${id}"]`); if (b) b.focus();   // devolve o foco ao dia de origem
  }
  document.addEventListener("click", e => { if (ui.open.has("acct") && !e.target.closest(".acctbox")) { ui.open.delete("acct"); render(true); } }, true);
  document.addEventListener("keydown", e => { if (e.key !== "Escape" || sugFor) return; if (ui.open.has("acct")) { ui.open.delete("acct"); return render(true); } if (ui.find || ui.notes) { ui.find = ui.notes = false; render(true); } else if (ui.sheet) closeSheet(); else if (ui.fsheet) { ui.fsheet = false; render(true); } });

  // Sugestões próprias: o <datalist> do navegador não abre no Android.
  const SUG_UNITS = ["g", "kg", "ml", "L", "un", "xícara", "colher de sopa", "lata", "pacote", "maço", "garrafa", "caixa"];
  const sugBox = document.createElement("div"); sugBox.className = "sugbox"; sugBox.hidden = true; sugBox.setAttribute("role", "listbox"); document.body.appendChild(sugBox);
  let sugFor = null;
  const sugSrc = kind => kind === "ings" ? S.ingredients.map(i => i.name)
    : kind === "stores" ? [...new Set([...S.ingredients, ...S.extras].map(i => i.store).filter(Boolean))]
    : kind === "sectors" ? [...new Set(SECTORS.concat(S.ingredients.map(secOf).filter(Boolean)))]
    : [...new Set(SUG_UNITS.concat(S.ingredients.map(i => i.unit).filter(Boolean)))];
  function sugHide() { sugBox.hidden = true; sugFor = null; }
  function sugShow(el) {
    const kind = el.dataset.sug, k = norm(el.value);
    if (kind === "mention") {
      const m = el.value.match(/@([^\s@]*)$/); if (!m) return sugHide();
      const names = peopleNames().filter(n => norm(n).startsWith(norm(m[1]))); if (!names.length) return sugHide();
      sugBox.innerHTML = names.map(o => `<button type="button" role="option" data-v="${esc(o)}">@${esc(o)}</button>`).join("");
      const r = el.getBoundingClientRect();
      sugBox.style.left = Math.max(8, Math.min(r.left, innerWidth - 188)) + scrollX + "px"; sugBox.style.top = r.bottom + scrollY + 4 + "px"; sugBox.style.minWidth = "180px";
      sugBox.hidden = false; sugFor = el; return;
    }
    if (kind === "ings" && !k) return sugHide();               // ingrediente: só sugere depois de digitar
    const seen = new Set(); let list = sugSrc(kind).filter(o => { const n = norm(o); return !seen.has(n) && seen.add(n); });
    // unidade, loja e seção abrem com tudo; ao digitar algo diferente do que já estava, filtram
    const typed = k && el.dataset.sugTyped === "1";
    if (kind === "ings" || typed) list = list.filter(o => norm(o).includes(k)).sort((a, b) => (norm(b).startsWith(k) - norm(a).startsWith(k)) || a.localeCompare(b, "pt"));
    else list = kind === "units" ? list : list.sort((a, b) => a.localeCompare(b, "pt"));
    list = list.filter(o => norm(o) !== k || !typed && kind !== "ings").slice(0, kind === "ings" ? 8 : 30);
    if (!list.length) return sugHide();
    sugBox.innerHTML = list.map(o => `<button type="button" role="option" data-v="${esc(o)}"${norm(o) === k ? ' aria-selected="true"' : ""}>${esc(o)}</button>`).join("");
    const r = el.getBoundingClientRect();
    sugBox.style.left = Math.max(8, Math.min(r.left, innerWidth - 8 - Math.max(r.width, 180))) + scrollX + "px";
    sugBox.style.top = r.bottom + scrollY + 4 + "px"; sugBox.style.minWidth = Math.max(r.width, 180) + "px";
    sugBox.hidden = false; sugFor = el;
  }
  document.addEventListener("focusin", e => { const el = e.target; if (el.dataset && el.dataset.sug) { el.dataset.sugTyped = ""; sugShow(el); } });
  document.addEventListener("input", e => { const el = e.target; if (el.dataset && el.dataset.sug) { el.dataset.sugTyped = "1"; sugShow(el); } });
  document.addEventListener("focusout", e => { if (e.target === sugFor) setTimeout(() => { if (document.activeElement !== sugFor) sugHide(); }, 200); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && sugFor) sugHide(); });
  document.addEventListener("click", e => { const el = e.target; if (el.dataset && el.dataset.sug && sugBox.hidden) { el.dataset.sugTyped = ""; sugShow(el); } });
  document.addEventListener("pointerdown", e => { if (sugFor && e.target !== sugFor && !sugBox.contains(e.target)) sugHide(); });
  sugBox.addEventListener("pointerdown", e => e.preventDefault());   // não tira o foco do campo
  sugBox.addEventListener("click", e => {
    const b = e.target.closest("button"), el = sugFor; if (!b || !el) return;
    if (!el.isConnected) return sugHide();
    if (el.dataset.sug === "mention") { el.value = el.value.replace(/@([^\s@]*)$/, "@" + b.dataset.v + " "); sugHide(); return el.focus(); }
    el.value = b.dataset.v; sugHide();
    el.dispatchEvent(new Event("input", { bubbles: true })); sugHide();
    if (el.dataset.act && el.dataset.act !== "ing-hint") el.dispatchEvent(new Event("change", { bubbles: true }));
    else { const f = el.form, nx = f && [...f.elements].find(x => x !== el && x.tagName === "INPUT" && !x.value); if (nx) nx.focus(); }
  });

  view.addEventListener("focusout", () => setTimeout(() => { if (renderPending) render(false); }, 350));
  document.addEventListener("click", e => {
    const g = e.target.closest("[data-go]"); if (g) return go(g.dataset.go);
    const el = e.target.closest("[data-act]"); if (!el || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
    const act = el.dataset.act;
    if (act === "open") { const k = el.dataset.key; ui.open.has(k) ? ui.open.delete(k) : ui.open.add(k); render(true); }
    else if (act === "back") { ui.back = null; go("menu"); }
    else if (act === "open-recipe") { [...ui.open].filter(k => /^(cm-|ep-|ec-|lk-|own-|x-|q-|bulk-)/.test(k)).forEach(k => ui.open.delete(k)); ui.sheet = null; ui.find = false; ui.rq = ui.rBlock = ui.rIn = ui.rRev = ""; ui.back = ui.tab === "menu" ? el.dataset.id : null; ui.tab = (get("recipes", el.dataset.id) || {}).block === "Casa" ? "home" : "recipes"; ui.rec = el.dataset.id; render(true); window.scrollTo(0, 0); }
    else if (act === "scroll-right" || act === "scroll-left") { const sc = el.parentNode.firstElementChild; sc.scrollBy({ left: sc.clientWidth * 0.8 * (act === "scroll-left" ? -1 : 1), behavior: "smooth" }); }
    else if (act === "rec-open") { ui.rec = el.dataset.id; ui.back = null; render(true); window.scrollTo(0, 0); }
    else if (act === "rec-close") { ui.rec = null; render(true); }
    else if (act === "pend-link") { const r = get("recipes", el.dataset.r); if (r) { ui.open.delete("lk-" + el.dataset.id); toast(`A dúvida foi para a receita ${r.name}.`); update("pendencias", el.dataset.id, { recipe_id: r.id }, true); } }
    else if (act === "del") remove(el.dataset.t, el.dataset.id);
    else if (act === "bulk-owner") {
      const b = bulk.get(el.dataset.key), who2 = el.closest(".bulk").querySelector("select").value; if (!b) return;
      let n = 0;
      b.list.forEach(en => { if (el.dataset.mode === "all" || !ownOf(en)) { if (en.k === "i" && SRC()) S.recipe_items.filter(x => x.ingredient_id === en.r.id && !x.src && x.src_by).forEach(x => { x.src_by = ""; persistPatch("recipe_items", x.id, { src_by: "" }); }); en.r.owner = who2; persistPatch(tableOf(en), en.r.id, { [en.k === "l" ? "src_by" : en.k === "p" ? "who" : "owner"]: who2 }); if (en.k === "l") { const it = get("recipe_items", en.r.id); if (it) it.src_by = who2; } if (en.k === "p") { const b2 = get("buys", en.r.id); if (b2) b2.who = who2; } n++; } });
      ui.open.delete("bulk-" + el.dataset.key); render(true); toast(`${who2} agora é responsável por ${n} ${n === 1 ? "item" : "itens"}.`);
    }
    else if (act === "copy-list") {
      const b = bulk.get(el.dataset.key); if (!b) return;
      const tot = shopping(), rid = el.dataset.key.startsWith("r-") ? el.dataset.key.slice(2) : null;
      const whole = !!rid || el.dataset.key === "shown", todo2 = whole ? b.list : b.list.filter(en => !isDone(en));
      const fw = el.dataset.key === "shown" && ui.tab === "shop" && ui.fWho && ui.fWho !== "-" ? ui.fWho : "";
      const qtyOf = en => fw && shareOf(en.r, fw) > 0 ? shareOf(en.r, fw) : rid ? S.recipe_items.filter(i => i.recipe_id === rid && i.ingredient_id === en.r.id).reduce((a, i) => a + (Number(i.qty) || 0), 0) : whole(buyState("i", en.r, (tot.get(en.r.id) || {}).qty).T, en.r.unit);
      const line = en => en.k === "i" ? `- ${en.r.name}: ${fmtQty(qtyOf(en), en.r.unit)}${en.r.buy_hint ? ` (${en.r.buy_hint})` : ""}` : en.k === "r" ? `- ${en.r.name} (pronto)` : en.k === "l" ? `- ${en.r.name}: ${fmtQty(en.r.qty, en.r.unit)} (para ${en.r.rec.name})` : en.k === "p" ? `- ${en.r.name}: ${fmtQty(en.r.qty, en.r.unit)}` : `- ${en.r.item}`;
      const text = `${b.name}\n${todo2.map(line).join("\n")}`;
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast(`Lista copiada: ${todo2.length} ${todo2.length === 1 ? "item" : "itens"}${whole ? "" : " que faltam"}.`), () => toast("Não foi possível copiar neste navegador."));
    }
    else if (act === "backup") downloadBackup();
    else if (act === "log-more") loadLog(true);
    else if (act === "line-src") {
      const it = get("recipe_items", el.dataset.id), g = it && get("ingredients", it.ingredient_id); if (!g) return;
      const v = el.dataset.v || "", whole = isAtHouse(g) ? "house" : isHome(g) ? "take" : "", gOwner = g.owner || "", u0 = snapIng(g);
      // o ingrediente inteiro estava como "alguém traz" ou "a casa tem": passa a valer receita por receita
      // tocar no que já está escolhido não muda nada (não converte nem desmarca o "separado"); só "Quem traz?" pede a troca de pessoa
      if (v === (it.src || whole) && !el.dataset.pick) return;
      if (it.src && v === it.src) { ui.open.add("own-" + it.id); return render(true); }
      // "alguém traz" só vale com a pessoa escolhida e "a casa já tem" só depois de confirmar: antes disso nada muda
      const by = v !== "take" ? "" : el.dataset.by || (it.src === "take" ? it.src_by || "" : whole === "take" ? gOwner : "");
      if (!el.dataset.ok && !el.dataset.pick && ((v === "take" && !by) || v === "house")) { ui.lpend = { id: it.id, v }; return render(true); }
      ui.lpend = null;
      const was = whole === "take" && iDone(g);   // já estava separado: as receitas herdam a marca
      if (whole) {
        S.recipe_items.filter(x => x.ingredient_id === g.id && x.id !== it.id && !x.src).forEach(x => { const q = { src: whole, src_by: whole === "take" ? g.owner || "" : "", src_done: was }; Object.assign(x, q); persistPatch("recipe_items", x.id, q); });
        const gp = { from_home: false }; if (hasHouse()) gp.at_house = false; if (g.when_buy === HOME) gp.when_buy = "A definir";
        // quem trazia e o "separado" passaram para as receitas: o ingrediente volta às compras sem comprador e sem marca de comprado
        if (whole === "take") { gp.owner = ""; gp.bought = false; buysOf("i", g.id).forEach(b => { removeLocal("buys", b.id); persistDelete("buys", b.id); }); }
        Object.assign(g, gp); persistPatch("ingredients", g.id, gp);
      }
      if ((v === "take" && !by) || el.dataset.pick) ui.open.add("own-" + it.id); else ui.open.delete("own-" + it.id);
      update("recipe_items", it.id, { src: v, src_by: by, src_done: v === whole && was }, true);
      toast(v === "take" ? `${by === "Todos" ? "Todos trazem" : by + " traz"} a parte desta receita.` : v === "house" ? "A casa tem a parte desta receita: saiu das compras." : "A parte desta receita voltou para as compras.", null, undoFor(u0));
    }
    else if (act === "lpend-cancel") { ui.lpend = null; render(true); }
    else if (act === "mv-cancel") { ui.mv = null; render(true); }
    else if (act === "mv-apply") {
      const g = get("ingredients", el.dataset.id), box = el.closest(".mvbox"), to = ui.mv && ui.mv.v; if (!g || !box || !to) return;
      const sel = box.querySelector("select"), who2 = to === "take" && sel ? sel.value : "";
      if (to === "take" && !who2) return toast("Escolha quem traz.");
      const u0 = snapIng(g);
      const st0 = iState(g), buyNow = !isHome(g) && !isAtHouse(g), restAll = el.dataset.v === "all" && buyNow && PARTS() && (st0.got > 0 || st0.off > 0);   // já tem compra ou parte: "tudo" vira "tudo o que falta"
      if (restAll && !(st0.rest > 0)) { ui.mv = null; render(true); return toast("Não falta mais nada desse item."); }
      if (el.dataset.v === "qty" || el.dataset.v === "qtyall" || restAll) {
        const all = el.dataset.v === "qtyall", q = restAll ? whole(round3(st0.rest), g.unit) : round3(num((box.querySelector(".mvq") || {}).value || "")), st = st0;
        if (!(q > 0)) return toast("Escreva a quantidade.");
        ui.mv = null;
        const b = { id: uid(), ingredient_id: g.id, extra_id: null, who: who2, qty: q, paid: 0, pos: nextPos("buys"), kind: all ? to + "_all" : to, done: false }; S.buys.push(b); persist("buys", b);
        if (buysOf("i", g.id).length) syncFlag("i", "ingredients", "bought", g); render(true);
        if (all) return toast(`${to === "take" ? who2 + " traz" : "A casa tem"} ${plainNum(q)}, e isso já resolve. Saiu das compras.`, null, undoFor(u0));
        // pode passar do que faltava (garrafa inteira, pacote fechado): cobre o resto e o item sai das compras
        const over = round3(q - st.rest), tail = over > EPS ? `Cobre o que faltava e sobram ${fmtQty(over, g.unit)}.` : over > -EPS ? "Cobre tudo o que faltava." : `Falta comprar ${fmtQty(st.rest - q, g.unit)}.`;
        return toast(`${to === "take" ? who2 + " traz" : "A casa tem"} ${fmtQty(q, g.unit)}. ${tail}`, null, undoFor(u0));
      }
      ui.mv = null;
      if (to === "take") { g.owner = who2; persistPatch("ingredients", g.id, { owner: who2 }); }
      planApply(g, to);
      toast(to === "take" ? `${who2} traz tudo: foi para Levar.` : "A casa já tem tudo: saiu das compras. Fica na aba Tem na casa.", null, undoFor(u0));
    }
    else if (act === "ask-buy") {
      const g = get("ingredients", el.dataset.id); if (!g) return;
      const u0 = snapIng(g), st = iState(g), mine = askMine(g, st); ui.open.delete("ask-" + g.id);
      if (el.dataset.v === "mine" && mine > 0) { newBuy("i", g.id, mine); syncFlag("i", "ingredients", "bought", g); render(true); toast(`Anotado: você comprou ${fmtQty(mine, g.unit)}. O resto continua na lista dos outros.`, null, undoFor(u0)); }
      else { toggleDone("i", g.id, true, true); toast("Anotado: comprado tudo o que faltava.", null, undoFor(u0)); }
    }
    else if (act === "xhouse") update("extras", el.dataset.id, { at_house: false }, true);
    else if (act === "plan-quick") {
      const g = get("ingredients", el.dataset.id); if (!g) return;
      const cur0 = isAtHouse(g) ? "house" : isHome(g) ? "take" : "buy", to = el.dataset.v;
      if (to !== "buy" && cur0 !== to) { ui.mv = ui.mv && ui.mv.id === g.id && ui.mv.v === to ? null : { id: g.id, v: to }; return render(true); }   // abre a pergunta; nada muda ainda
      ui.mv = null; if (to === cur0) return;
      const u0 = snapIng(g);
      const w = realWhen(g); planApply(g, to === "buy" ? "w:" + (WHEN.includes(w) ? w : "A definir") : to);
      toast(to === "buy" ? "Voltou para a lista de compras." : to === "take" ? "Foi para a lista de levar." : "A casa já tem: saiu das compras.", null, undoFor(u0));
    }
    else if (act === "buy-add") {
      const k = el.dataset.k, id = el.dataset.id, t = k === "i" ? "ingredients" : "extras", r = get(t, id); if (!r) return;
      const st = buyState(k, r, k === "i" ? (shopping().get(id) || {}).qty : 0);
      // item com total e ainda aberto: a linha nasce com 0 e o cursor na quantidade, para a pessoa escrever quanto pegou
      const part = k === "i" && st.T > 0 && !st.done, nb = newBuy(k, id, part ? 0 : null); syncFlag(k, t, k === "i" ? "bought" : "done", r); render(true);
      if (part) { const q = [...view.querySelectorAll('input[data-act="buy-set"][data-f="qty"]')].find(x => x.dataset.id === nb.id); if (q) { q.focus(); q.select(); } }
    }
    else if (act === "part-del") {
      const b = get("buys", el.dataset.id), g = b && get("ingredients", b.ingredient_id); if (!g) return;
      const u0 = snapIng(g); removeLocal("buys", b.id); persistDelete("buys", b.id); if (buysOf("i", g.id).length) syncFlag("i", "ingredients", "bought", g); render(true);
      toast(`${fmtQty(Number(b.qty) || 0, g.unit)} de ${g.name} voltou para as compras.`, null, undoFor(u0));
    }
    else if (act === "buy-del") {
      const b = get("buys", el.dataset.id); if (!b) return;
      const [k, t, fl, r] = buyParent(b); removeLocal("buys", b.id); persistDelete("buys", b.id); syncFlag(k, t, fl, r); render(true);
    }
    else if (act === "install") { const ev = installEvt; if (ev) { installEvt = null; ev.prompt(); ev.userChoice.then(() => render(), () => render()); } }
    else if (act === "how-install") { go("help"); requestAnimationFrame(() => { const h = view.querySelector(".howinst, [data-act=install]"); if (h) h.scrollIntoView({ block: "center" }); }); }
    else if (act === "bk-cancel") { ui.bk = null; render(true); }
    else if (act === "bk-restore") { el.disabled = true; el.textContent = "Restaurando…"; restoreBackup(); }
    else if (act === "xlsx") exportXlsx();
    else if (act === "undo-fn") { $("#toast").classList.remove("on"); const fn = toast.undo; toast.undo = null; if (fn) fn(); }
    else if (act === "restore") { $("#toast").classList.remove("on"); restore(el.dataset.id); }
    else if (act === "pend-out") update("pendencias", el.dataset.id, { recipe_id: null }, true);
    else if (act === "toggle-bf") { const d = get("days", el.dataset.d); if (d) update("days", d.id, { breakfast: !d.breakfast }, true); }
    else if (act === "toggle-day") {
      const m = S.menu.find(x => x.day_id === el.dataset.d && x.recipe_id === el.dataset.r);
      if (m) remove("menu", m.id); else add("menu", { id: uid(), day_id: el.dataset.d, recipe_id: el.dataset.r, pos: nextPos("menu") });
    }
    else if (act === "weekly") { const r = get("recipes", el.dataset.id), on = el.dataset.v === "1"; if (r) { toast(on ? `${r.name} entrou na semana toda.` : `${r.name} virou ideia e saiu das compras.`); update("recipes", r.id, { weekly: on }, true); } }
    else if (act === "unhouse") { const g = get("ingredients", el.dataset.id); if (!g) return; const u0 = snapIng(g); update("ingredients", g.id, { at_house: false, from_home: false }, true); toast("Voltou para a lista de compras.", null, undoFor(u0)); }
    else if (act === "check") {
      const it = get("recipe_items", el.dataset.id); if (!it) return;
      const me = who || "eu", by = checkers(it), has = by.some(n => norm(n) === norm(me));
      if (el.dataset.close) ui.open.delete(it.id);
      const ph = n => norm(n) === "caderno", onlyPh = by.length > 0 && by.every(ph);
      // só o marcador da importação: o toque desmarca; com o meu nome: sai o meu nome e o marcador; senão entra o meu nome
      update("recipe_items", it.id, { checked_by: (onlyPh ? [] : has ? by.filter(n => norm(n) !== norm(me) && !ph(n)) : by.concat(me)).join(", ") }, true);
    }
    else if (act === "check-all") {
      const me = who || "eu", l = S.recipe_items.filter(i => i.recipe_id === el.dataset.id && !isChk(i));
      l.forEach(it => { it.checked_by = me; persistPatch("recipe_items", it.id, { checked_by: me }); });
      render(true); toast(`${l.length} ${l.length === 1 ? "ingrediente conferido" : "ingredientes conferidos"} no seu nome.`);
    }
    else if (act === "review") update("recipes", el.dataset.id, { reviewed: el.dataset.v === "1", reviewed_by: el.dataset.v === "1" ? who : "" }, true);
    else if (act === "ui-set") { ui[el.dataset.f] = el.dataset.v; if (el.dataset.f === "menuView") localStorage.setItem("an-menu-view", el.dataset.v); render(true); }
    else if (act === "goto-day" || act === "sheet-day") { ui.tab = "menu"; localStorage.setItem("an-tab", "menu"); ui.sheet = el.dataset.id; render(true); const x = document.getElementById("sheet-x"); if (x) x.focus(); }
    else if (act === "sheet-close") closeSheet();
    else if (act === "clear-mine") { ui.mSector = ui.mStatus = ""; render(true); }
    else if (act === "clear-rec") { ui.rBlock = ui.rIn = ui.rRev = ""; render(true); }
    else if (act === "clear-take") { ui.tWho = ui.tStatus = ""; render(true); }
    else if (act === "fsheet") { ui.fsheet = !!el.dataset.v; render(true); const x = document.getElementById("sheet-x"); if (x) x.focus(); else { const b = view.querySelector(".fbtn"); if (b) b.focus(); } }
    else if (act === "intro-ok") { try { localStorage.setItem("an-intro", "1"); } catch { /* vale só nesta visita */ } ui.introOk = true; render(true); }
    else if (act === "my-go") {
      const me = meName(), t = el.dataset.t, all = !!el.dataset.all, st = el.dataset.s || "";
      if (t === "shop") { ui.fRev = ui.fSector = ui.fStore = ui.fWhen = ui.fType = ui.fNoQty = ""; ui.q = ""; ui.fWho = all ? "-" : me; ui.fStatus = all ? "todo" : st || "done"; }
      else { ui.q = ""; ui.tWho = all ? "-" : me; ui.tStatus = all ? "todo" : st || "done"; }
      go(t);
    }
    else if (act === "go-mentions" || act === "pend-go") { ui.pTab = el.dataset.tab || "me"; go("pend"); if (el.dataset.key) { ui.open.add(el.dataset.key); render(true); } }
    else if (act === "pend-done") update("pendencias", el.dataset.id, { done: el.dataset.v === "1" }, true);
    else if (act === "notes") {
      ui.notes = !!el.dataset.v;
      if (ui.notes) { ui.noteSince = seenAt(); markSeen(); ui.find = false; ui.sheet = null; ui.fsheet = false; ui.open.delete("acct"); }
      render(true); const x = document.getElementById("sheet-x"); if (x && ui.notes) x.focus();
    }
    else if (act === "note-go") { const p = get("pendencias", el.dataset.id); ui.pTab = p && p.done ? "done" : "all"; ui.pRec = ""; go("pend"); ui.open.add("p-" + el.dataset.id); render(true); flashPend(el.dataset.id); }
    else if (act === "find") { ui.find = !!el.dataset.v; if (ui.find) { ui.notes = false; ui.fq = ""; ui.sheet = null; ui.fsheet = false; ui.open.delete("acct"); } render(true); const q = document.getElementById("find-q"); if (q) q.focus(); }
    else if (act === "find-go") {
      const k = el.dataset.k, v = el.dataset.v || "";
      const clearShop = () => { ui.fWho = ui.fStatus = ui.fRev = ui.fSector = ui.fStore = ui.fWhen = ui.fType = ui.fNoQty = ""; ui.q = ""; };
      if (k === "sector") { clearShop(); ui.fSector = v; go("shop"); }
      else if (k === "block") { ui.rq = ui.rIn = ui.rRev = ""; ui.rBlock = v; ui.open.delete("rb-" + v); go("recipes"); }
      else if (k === "item") { clearShop(); ui.tWho = ui.tStatus = ""; if (el.dataset.id) ui.open.add(el.dataset.id); go(el.dataset.tab); flashRow(v); }
      
    }
    else if (act === "clear-filters") { ui.fWho = ui.fStatus = ui.fRev = ui.fSector = ui.fStore = ui.fWhen = ui.fType = ui.fNoQty = ""; render(true); }
    else if (act === "logout") { queue = queue.filter(j => j.table !== "private"); saveQueue(); client.auth.signOut().then(() => location.reload()); }
  });
  view.addEventListener("submit", e => {
    e.preventDefault();
    const f = e.target; f.dataset.sent = "1";
    const kind = f.dataset.form, v = n => f.querySelector(`[name="${n}"]`).value.trim();
    if (kind === "add-item") {
      let unit = v("unit"), qty = num(v("qty")); const cu = cupUnit(unit), old = findIng(v("name"));
      if (cu) {
        const d = old ? dens(old) : densByName(v("name"));
        if (d) { const n = qty || 1; qty = Math.round(n * cu * d); unit = old ? old.unit : isLiquid(v("name")) ? "ml" : "g"; toast(`${nf.format(n)} ${unit0(cu, n)} de ${v("name")}: ${qty} ${unit}.`); }
        else unit = cu === 1 ? "xícara" : "colher de sopa";
      }
      const sameU = (a, b) => { const k = x => norm(x).replace(/^(unidade|unidades|und|unid)$/, "un").replace(/s$/, ""); return k(a) === k(b); };
      let ing;
      if (old && unit && !sameU(unit, old.unit || "un")) {
        // mesma comida em outra medida: não dá para somar g com unidade na lista de compras
        if (!S.recipe_items.some(i => i.ingredient_id === old.id)) { update("ingredients", old.id, { unit }); ing = old; }
        else { ing = ensureIngredient(`${old.name} (${unit})`, unit); toast(`${old.name} já está na lista em ${old.unit}. Criei "${ing.name}" para não misturar as medidas.`); }
      } else ing = ensureIngredient(v("name"), unit, f.querySelector('[name="sector"]') ? v("sector") : "");
      const row = { id: uid(), recipe_id: f.dataset.id, ingredient_id: ing.id, qty, suggested: false, veg: "", note: "", pos: nextPos("recipe_items") };
      if (hasCol("recipe_items", "kind") && f.querySelector('[name="kind"]')) row.kind = v("kind");
      const sv = f.querySelector('[name="src"]') ? v("src") : "";
      if (sv) { row.src = sv === "house" ? "house" : "take"; row.src_by = sv.startsWith("take:") ? sv.slice(5) : ""; row.src_done = false; }
      add("recipe_items", row);
      toast(`${ing.name} adicionado${row.src === "house" ? ": a casa já tem, fica fora das compras" : row.src === "take" ? `: ${row.src_by || "alguém"} traz, fica fora das compras` : ""}.`);
      requestAnimationFrame(() => { const n = view.querySelector(`form.additem[data-id="${f.dataset.id}"] [name="name"]`); if (n) n.focus(); });
    } else if (kind === "new-recipe") {
      const r = { id: uid(), name: v("name"), block: v("block"), reviewed: false, reviewed_by: "", serves: "", weekly: false, notes: "", prep: "", pos: nextPos("recipes") };
      const here = ui.tab === "recipes";
      ui.open.delete("newrec"); ui.open.delete("newrec-" + r.block); if (here) ui.rec = r.id; add("recipes", r); if (here) window.scrollTo(0, 0);
      toast(!here ? `${r.name} criada, ainda desligada. Ligue a chave para ela entrar no cardápio.` : "Receita criada. Ponha os ingredientes e marque um dia do cardápio para ela contar nas compras.");
      const n = document.getElementById("r-" + r.id); if (n) n.scrollIntoView({ block: "center" });
    } else if (kind === "add-pend") {
      if (f.dataset.item) { ui.open.delete("q-" + f.dataset.item); toast("Dúvida aberta. Ela aparece no fim da receita e em Dúvidas."); }
      const row = { id: uid(), kind: "Dúvida", subject: (f.dataset.about ? f.dataset.about + ": " : "") + v("subject"), detail: f.querySelector('[name="detail"]') ? v("detail") : "", answer: "", done: false, pos: nextPos("pendencias") };
      if (f.dataset.recipe) row.recipe_id = f.dataset.recipe;
      if (hasCol("pendencias", "created_at")) { row.author = myName(); row.created_at = new Date().toISOString(); }
      add("pendencias", row);
    } else if (kind === "add-private") {
      add("private", { id: uid(), item: v("item"), done: false, pos: nextPos("private") });
    } else if (kind === "add-extra") {
      add("extras", { id: uid(), grp: "Levar", item: v("item"), owner: "", done: false, buy: f.dataset.buy === "1", activity_id: f.dataset.activity || (f.querySelector('[name="activity"]') ? v("activity") : "") || null, pos: nextPos("extras") });
    } else if (kind === "new-activity") {
      const a = { id: uid(), name: v("name"), notes: "", pos: nextPos("activities") };
      ui.open.add(a.id); add("activities", a);
    } else if (kind === "edit-pend") {
      ui.open.delete("ep-" + f.dataset.id); update("pendencias", f.dataset.id, { subject: v("subject"), detail: v("detail") }, true);
    } else if (kind === "edit-comment") {
      ui.open.delete("ec-" + f.dataset.id); update("comments", f.dataset.id, { body: v("body") }, true);
    } else if (kind === "add-comment") {
      ui.open.delete("cm-" + f.dataset.pend);
      add("comments", { id: uid(), pend_id: f.dataset.pend, author: who || myName(), body: v("body"), created_at: new Date().toISOString() });
    } else if (kind === "paste-items") {
      const lines = v("text").split("\n").map(parseLine).filter(Boolean);
      if (!lines.length) { delete f.dataset.sent; return toast("Não encontrei ingredientes no texto."); }
      const r = get("recipes", f.dataset.id); if (!r) return;
      let novos = 0, pos = nextPos("recipe_items");
      for (const l of lines) {
        let ing = findIng(l.name), qty = l.qty;
        const cup = l.unit === "xícara" ? 1 : l.unit === "colher" ? 1 / 16 : 0;
        if (cup) { const d = dens(ing || { name: l.name, unit: "g" }); if (d) { qty = Math.round(l.qty * cup * d); l.unit = "g"; } }
        if (ing) { const a = l.unit.toLowerCase(), b = String(ing.unit).toLowerCase(); if ((a === "kg" && b === "g") || (a === "l" && b === "ml")) qty *= 1000; if ((a === "g" && b === "kg") || (a === "ml" && b === "l")) qty /= 1000; }
        else { novos++; ing = { id: uid(), name: l.name, unit: l.unit || "un", sector: guessSector(l.name), when_buy: "Antes da viagem", buy_hint: "", bought: false, from_home: false, owner: "", note: "" }; S.ingredients.push(ing); persist("ingredients", ing); }
        const it = { id: uid(), recipe_id: r.id, ingredient_id: ing.id, qty, suggested: false, veg: "", note: "", pos: pos++ };
        S.recipe_items.push(it); persist("recipe_items", it);
      }
      ui.open.delete("add-paste-" + r.id); render(true);
      toast(`${lines.length} ${lines.length === 1 ? "ingrediente adicionado" : "ingredientes adicionados"}${novos ? `, ${novos} ${novos === 1 ? "novo" : "novos"} na lista de compras` : ""}. Confira as quantidades.`);
    } else if (kind === "add-person") {
      const name = v("name");
      if (S.people.some(p => norm(p.name) === norm(name))) { delete f.dataset.sent; return toast(`${name} já está na lista.`); }
      add("people", { id: uid(), name, pos: nextPos("people") });
    }
  });
  function go(t) {
    noDraft = true;
    if (t === "plano") t = localStorage.getItem("an-plano") || "menu";
    if (!TABS.includes(t)) t = "start";
    if (t === "log") ui.log = null;   // relê o histórico a cada visita
    ui.find = ui.notes = false;
    if (t !== ui.tab) ui.q = "";   // a busca de Compras não acompanha para Levar (e vice-versa)
    ui.tab = t; localStorage.setItem("an-tab", t); ui.back = null; ui.sheet = null; ui.fsheet = false; ui.rec = null; ui.open.delete("acct");
    [...ui.open].filter(k => /^(q-|ep-|ec-|lk-|bulk-|add-|new)/.test(k)).forEach(k => ui.open.delete(k));
    [...ui.open].filter(k => /^(cm-|x-|ed-|ai-)/.test(k)).forEach(k => ui.open.delete(k));
    if (SEC[t] === "plano") localStorage.setItem("an-plano", t);
    [...ui.open].filter(k => k.startsWith("own-")).forEach(k => ui.open.delete(k)); render(true); window.scrollTo(0, 0);
  }
  for (const id of ["#tabs", "#sub"]) $(id).addEventListener("click", e => { const b = e.target.closest("button"); if (b) go(b.dataset.tab); });

  /* ---------- início ---------- */
  async function start() {
    try { await loadAll(); await loadSeen(); } catch (err) { console.error(err); $("#app").hidden = false; view.innerHTML = `<p class="empty">Não foi possível carregar os dados. Recarregue a página; se continuar, confira se o projeto do Supabase está ativo.</p>`; return; }
    if (client && who && !needsSetup && !S.people.some(p => norm(p.name) === norm(who))) {
      const me = { id: uid(), name: who, pos: nextPos("people") }; S.people.push(me); persist("people", me);
    }
    if (!noTrash) S.trash.filter(t => Date.now() - new Date(t.deleted_at) > 7 * 864e5).forEach(t => { removeLocal("trash", t.id); persistDelete("trash", t.id); });
    if (client && S.ingredients[0] && "hint_qty" in S.ingredients[0]) { const tot = shopping(); S.ingredients.filter(i => i.buy_hint && i.hint_qty == null && tot.has(i.id)).forEach(i => { i.hint_qty = tot.get(i.id).qty; persistPatch("ingredients", i.id, { hint_qty: i.hint_qty }); }); }
    if (!sessionStorage.getItem("an-seen")) ui.tab = "start";
    sessionStorage.setItem("an-seen", "1");
    $("#login").hidden = true; $("#app").hidden = false; render(true); syncBadge();
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
    window.addEventListener("online", refresh);
    setInterval(() => { if (queue.length) flush(); }, 20000);
  }
  async function boot() {
    if (CFG.supabaseUrl && CFG.supabaseKey && window.supabase) {
      client = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey);
      const { data } = await client.auth.getSession();
      const setWho = u => { const n = ((u && u.email) || "").split("@")[0]; who = n ? n[0].toUpperCase() + n.slice(1) : ""; userId = (u && u.id) || null; };
      if (data.session) { setWho(data.session.user); return start(); }
      $("#login").hidden = false; $("#who").focus();
      $("#pw-show").addEventListener("click", e => { const p = $("#pw"), show = p.type === "password"; p.type = show ? "text" : "password"; e.currentTarget.textContent = show ? "Ocultar" : "Mostrar"; e.currentTarget.setAttribute("aria-pressed", show); });
      $("#login-form").addEventListener("submit", async e => {
        e.preventDefault(); $("#login-err").textContent = "";
        const slug = $("#who").value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
        if (!slug) { $("#login-err").textContent = "Digite seu username."; return; }
        const btn = $("#login-form button[type=submit]"); btn.disabled = true; btn.textContent = "Entrando…";
        const { data: auth, error } = await client.auth.signInWithPassword({ email: `${slug}@${CFG.loginDomain}`, password: $("#pw").value });
        btn.disabled = false; btn.textContent = "Entrar";
        if (!error) setWho(auth.user);
        if (error) { $("#login-err").textContent = /invalid/i.test(error.message) ? "Nome ou senha não conferem. Confira com o grupo e tente de novo." : "Não foi possível entrar. Confira a conexão e tente de novo."; return; }
        start();
      });
    } else start();
  }
  boot();
})();
