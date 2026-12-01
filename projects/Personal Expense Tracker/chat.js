// FinTrack: Kedar's AI. Loaded after splitinhalf.js, so it can read and change the same data as script.js.
// It sends a SMALL summary of your numbers plus your question to your own proxy (worker.js), which holds the
// Gemini key. Answers stream in word by word. Anything that changes your data is shown first and only happens
// after you tap Add (or press Enter), and every change can be undone.
(function () {
  // After deploying worker.js, its address goes here (no trailing slash).
  var AI_URL = "https://fintrack-ai.eyeamkedar.workers.dev";
  var NAME = "Kedar's AI", MARK = "@@ACTIONS@@";

  var history = [], busy = false, pending = null, seq = 0;
  var $c = function (id) { return document.getElementById(id); };
  var nid = function () { return Date.now() + (seq++); };
  var num = function (v) { return Math.round(Number(v) * 100) / 100; };
  var dateOk = function (s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")); };
  var ci = function (a, b) { return String(a).toLowerCase() === String(b).toLowerCase(); };

  // ---------- Styles (the app's own theme variables, so dark and light mode just work) ----------
  var st = document.createElement("style");
  st.textContent =
    "#ai-fab{position:fixed;right:20px;bottom:84px;z-index:900;height:54px;padding:0 18px;border-radius:999px;border:none;background:var(--accent);color:var(--accent-text);font:inherit;font-weight:700;font-size:.95rem;box-shadow:0 6px 20px rgba(0,0,0,.3);cursor:pointer}" +
    "#ai-panel{position:fixed;right:16px;bottom:16px;z-index:950;width:min(400px,calc(100vw - 32px));height:min(580px,calc(100vh - 32px));display:flex;flex-direction:column;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:18px;box-shadow:0 20px 60px rgba(0,0,0,.35);overflow:hidden}" +
    "#ai-panel[hidden]{display:none}" +
    "#ai-head{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid var(--border);font-weight:700}" +
    "#ai-head button{background:none;border:none;color:var(--muted);font-size:20px;cursor:pointer;padding:2px 8px}" +
    "#ai-log{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px}" +
    ".ai-msg{max-width:88%;padding:9px 12px;border-radius:14px;line-height:1.45;font-size:.93rem;word-wrap:break-word}" +
    ".ai-msg.me{align-self:flex-end;background:var(--accent);color:var(--accent-text);border-bottom-right-radius:4px}" +
    ".ai-msg.bot{align-self:flex-start;background:var(--bg);border:1px solid var(--border);border-bottom-left-radius:4px}" +
    ".ai-dots i{display:inline-block;width:6px;height:6px;margin:0 2px;border-radius:50%;background:var(--muted);animation:aidot 1s infinite}" +
    ".ai-dots i:nth-child(2){animation-delay:.15s}.ai-dots i:nth-child(3){animation-delay:.3s}" +
    "@keyframes aidot{0%,80%,100%{opacity:.25}40%{opacity:1}}" +
    "#ai-chips{display:flex;flex-wrap:wrap;gap:6px;padding:0 12px 8px}" +
    "#ai-chips button{font:inherit;font-size:.8rem;padding:5px 10px;border-radius:999px;border:1px solid var(--border);background:var(--bg);color:var(--text);cursor:pointer}" +
    "#ai-form{display:flex;gap:8px;padding:10px;border-top:1px solid var(--border)}" +
    "#ai-input{flex:1;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg);color:var(--text);font:inherit}" +
    ".ai-confirm{align-self:flex-start;max-width:94%;border:1px solid var(--accent);border-radius:14px;padding:10px 12px;background:var(--surface);font-size:.9rem}" +
    ".ai-confirm ul{margin:6px 0 10px;padding-left:18px}" +
    ".ai-confirm button{font:inherit;padding:7px 14px;border-radius:9px;border:1px solid var(--border);background:var(--bg);color:var(--text);cursor:pointer;margin-right:8px}" +
    ".ai-confirm button.go{background:var(--accent);border-color:var(--accent);color:var(--accent-text);font-weight:700}" +
    ".ai-confirm small{display:block;margin-top:6px;color:var(--muted)}" +
    "#ai-note{font-size:.72rem;color:var(--muted);padding:0 12px 8px}";
  document.head.appendChild(st);

  var fab = document.createElement("button");
  fab.id = "ai-fab"; fab.type = "button"; fab.title = "Ask " + NAME; fab.setAttribute("aria-label", "Open " + NAME); fab.textContent = "✨ " + NAME;
  var panel = document.createElement("div");
  panel.id = "ai-panel"; panel.hidden = true; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", NAME);
  panel.innerHTML =
    '<div id="ai-head"><span>✨ ' + NAME + '</span><span><button type="button" id="ai-new" aria-label="New chat" title="New chat">↺</button><button type="button" id="ai-close" aria-label="Close">×</button></span></div>' +
    '<div id="ai-log" aria-live="polite"></div>' +
    '<div id="ai-chips"></div>' +
    '<div id="ai-note">' + NAME + ' · powered by Gemini. On the free tier, Google may use chats to improve its products.</div>' +
    '<form id="ai-form"><input id="ai-input" maxlength="500" autocomplete="off" placeholder="Ask, or tell me what to do..."><button class="primary-btn" type="submit">Send</button></form>';
  document.body.appendChild(fab); document.body.appendChild(panel);

  var log = $c("ai-log");
  function html(s) { return escapeHtml(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>"); }
  function add(role, text) {
    var d = document.createElement("div"); d.className = "ai-msg " + role;
    d.innerHTML = role === "bot" ? html(text) : escapeHtml(text);
    log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
  }

  // ---------- Instant answers (no AI call, so they appear immediately) ----------
  function localMonth() {
    var m = today().slice(0, 7), t = monthTotals(m), plan = budgets[m] || {}, planned = sum(Object.values(plan));
    var top = Object.keys(t.byCategory).sort(function (a, b) { return t.byCategory[b] - t.byCategory[a]; }).slice(0, 3);
    var out = ["**" + monthName(m) + "**", "Income: " + formatMoney(t.income), "Spent: " + formatMoney(t.expenses)];
    if (top.length) out.push("Top: " + top.map(function (k) { return k + " " + formatMoney(t.byCategory[k]); }).join(", "));
    if (planned) out.push("Budget left: " + formatMoney(round2(planned - t.budgetUsed)));
    return out.join("\n");
  }
  function localBills() {
    var cur = today().slice(0, 7), un = bills.filter(function (b) { return !(b.paid && b.paid[cur]); }).sort(function (a, b) { return a.day - b.day; });
    if (!bills.length) return "You have no bills set up yet.";
    if (!un.length) return "All bills are paid this month. ✅";
    return "**Unpaid bills**\n" + un.map(function (b) { return "• " + b.name + " · " + formatMoney(b.amount) + " · due day " + b.day; }).join("\n");
  }
  var CHIPS = [
    { label: "⚡ This month", local: localMonth },
    { label: "⚡ Unpaid bills", local: localBills },
    { label: "Where can I cut spending?" },
    { label: "Add expense: coffee 4.50", ask: "Add expense: coffee 4.50" }
  ];
  CHIPS.forEach(function (ch) {
    var b = document.createElement("button"); b.type = "button"; b.textContent = ch.label;
    b.onclick = function () {
      if (ch.local) { $c("ai-chips").hidden = true; add("me", ch.label.replace("⚡ ", "")); add("bot", ch.local()); }
      else send(ch.ask || ch.label);
    };
    $c("ai-chips").appendChild(b);
  });

  function greet() { add("bot", "Hi! Ask about your money, or tell me what to do: \"coffee 4.50 yesterday\", \"set food budget to 300\", \"add Netflix bill 15 on the 12th\", \"open reports\"."); }
  function openPanel() { panel.hidden = false; fab.hidden = true; if (!log.children.length) greet(); $c("ai-input").focus(); }
  function closePanel() { panel.hidden = true; fab.hidden = false; }
  function newChat() { history = []; log.innerHTML = ""; if (pending) pending = null; $c("ai-chips").hidden = false; greet(); }
  fab.onclick = openPanel; $c("ai-close").onclick = closePanel; $c("ai-new").onclick = newChat;
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hidden) closePanel(); });

  // ---------- The summary sent with each question (kept small so answers come back fast) ----------
  function monthList() {
    var d = new Date(), out = [];
    for (var i = 0; i < 3; i++) { var x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push(x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0")); }
    return out;
  }
  function buildContext() {
    var months = monthList(), cur = months[0], ctx = { today: today(), currency: currentCurrency, expenseCategories: getExpenseCategories(), incomeCategories: INCOME_CATEGORIES, months: {} };
    months.forEach(function (m) {
      var t = monthTotals(m);
      ctx.months[m] = { income: t.income, expenses: t.expenses, byCategory: t.byCategory, savedToSavings: t.saved, plannedBudget: budgets[m] || {} };
    });
    ctx.accounts = accounts.map(function (a) { return { name: a.name, type: a.kind, balance: a.balance }; });
    ctx.goals = goals.map(function (g) { return { name: g.name, target: g.target, saved: g.saved }; });
    ctx.bills = bills.map(function (b) { return { name: b.name, amount: b.amount, dueDay: b.day, paidThisMonth: !!(b.paid && b.paid[cur]) }; });
    ctx.loans = {
      owedToMe: round2(sum(loans.filter(function (l) { return l.kind === "lent"; }).map(remaining))),
      iOwe: round2(sum(loans.filter(function (l) { return l.kind !== "lent"; }).map(remaining)))
    };
    var since = new Date(Date.now() - 45 * 86400000), s = since.getFullYear() + "-" + String(since.getMonth() + 1).padStart(2, "0") + "-" + String(since.getDate()).padStart(2, "0");
    ctx.recentTransactions = transactions.filter(function (t) { return t.date >= s; })
      .sort(function (a, b) { return b.date.localeCompare(a.date); }).slice(0, 40)
      .map(function (t) { return { id: t.id, date: t.date, type: t.type, amount: t.amount, category: t.category, note: String(t.description || "").slice(0, 40) }; });
    return ctx;
  }

  // ---------- Actions: check each one, describe it, and only run it after the user confirms ----------
  var PAGES = ["dashboard", "add", "history", "budget", "networth", "contacts", "loans", "reports"];
  function accByName(n) { n = String(n || "").trim(); return n ? accounts.find(function (a) { return ci(a.name, n); }) : null; }
  function defAcc() { var s = $c("account"); return getAccount(s && s.value) || accounts[0]; }
  function matchCat(type, name) {
    var list = type === "income" ? INCOME_CATEGORIES : getExpenseCategories();
    return list.find(function (x) { return ci(x, name || ""); }) || "Other";
  }
  function findTx(id) { return transactions.find(function (t) { return String(t.id) === String(id); }); }
  var tl = function (t) { return (t.type === "income" ? "income " : "expense ") + formatMoney(t.amount) + " · " + t.category + " · " + t.description + " · " + t.date; };

  // Returns { instant } for harmless moves, { text, run } for changes, or { err } when it cannot be done.
  function plan(a) {
    var d = String((a && a.do) || ""), amt;
    if (d === "go") { if (PAGES.indexOf(a.page) < 0) return { err: "unknown page" }; return { instant: function () { showView(a.page); } }; }
    if (d === "month") { if (!/^\d{4}-\d{2}$/.test(a.month || "")) return { err: "bad month" }; return { instant: function () { selectedMonth = a.month; render(); } }; }
    if (d === "theme") { if (a.mode !== "dark" && a.mode !== "light") return { err: "bad theme" }; return { instant: function () { applyTheme(a.mode); } }; }

    if (d === "add_tx") {
      var type = a.type === "income" ? "income" : "expense"; amt = num(a.amount);
      if (!(amt > 0 && amt < 1e7)) return { err: "I need an amount" };
      if (!dateOk(a.date)) return { err: "I need a date" };
      var cat = matchCat(type, a.category), acc = accByName(a.account) || defAcc(), desc = String(a.description || cat).trim().slice(0, 60) || cat;
      return {
        text: "Add " + tl({ type: type, amount: amt, category: cat, description: desc, date: a.date }) + " · " + (acc ? acc.name : ""),
        run: function () { var tx = { id: nid(), type: type, amount: amt, category: cat, description: desc, date: a.date, accountId: acc ? acc.id : "" }; transactions.push(tx); applyEffect(tx, 1); }
      };
    }
    if (d === "edit_tx") {
      var tx0 = findTx(a.id); if (!tx0) return { err: "I could not find that transaction" };
      if (tx0.goalId) return { err: "that one was paid from a savings goal; edit it in History" };
      var p = {};
      if (a.amount !== undefined && a.amount !== null && a.amount !== "") { amt = num(a.amount); if (!(amt > 0 && amt < 1e7)) return { err: "bad amount" }; p.amount = amt; }
      if (a.category) p.category = matchCat(tx0.type, a.category);
      if (a.description) p.description = String(a.description).trim().slice(0, 60);
      if (a.date) { if (!dateOk(a.date)) return { err: "bad date" }; p.date = a.date; }
      if (a.account) { var ac = accByName(a.account); if (!ac) return { err: "unknown account " + a.account }; p.accountId = ac.id; }
      var keys = Object.keys(p); if (!keys.length) return { err: "nothing to change" };
      return {
        text: "Change " + tl(tx0) + " → " + keys.map(function (k) { return k === "accountId" ? "account " + accountName(p.accountId) : k === "amount" ? formatMoney(p.amount) : p[k]; }).join(", "),
        run: function () { var t = findTx(tx0.id); if (!t) return; applyEffect(t, -1); Object.assign(t, p); applyEffect(t, 1); }
      };
    }
    if (d === "delete_tx") {
      var tx1 = findTx(a.id); if (!tx1) return { err: "I could not find that transaction" };
      return {
        text: "Delete " + tl(tx1),
        run: function () {
          var t = findTx(tx1.id); if (!t) return;
          applyEffect(t, -1);
          if (t.goalId) { var g = goals.find(function (x) { return x.id === t.goalId; }); if (g) { g.saved = round2(g.saved + t.amount); (g.history = g.history || []).push({ id: nid(), date: today(), amount: t.amount, accountId: "", kind: "refund" }); } }
          transactions = transactions.filter(function (x) { return x.id !== t.id; });
        }
      };
    }
    if (d === "set_budget") {
      var m = /^\d{4}-\d{2}$/.test(a.month || "") ? a.month : today().slice(0, 7), nm = String(a.category || "").trim().slice(0, 40); amt = num(a.amount);
      if (!nm) return { err: "which category?" }; if (!(amt >= 0 && amt < 1e8)) return { err: "bad budget amount" };
      var ex = getExpenseCategories().find(function (x) { return ci(x, nm); }); if (ex) nm = ex;
      return {
        text: amt === 0 ? "Remove " + nm + " from the " + monthName(m) + " plan" : "Budget for " + monthName(m) + ": " + nm + " → " + formatMoney(amt),
        run: function () {
          if (amt === 0) { if (budgets[m]) { delete budgets[m][nm]; if (!Object.keys(budgets[m]).length) delete budgets[m]; } return; }
          if (!ex && expenseNames.indexOf(nm) < 0) expenseNames.push(nm);
          (budgets[m] = budgets[m] || {})[nm] = amt;
        }
      };
    }
    if (d === "add_bill") {
      var bn = String(a.name || "").trim().slice(0, 40), day = parseInt(a.day, 10); amt = num(a.amount);
      if (!bn) return { err: "bill name?" }; if (!(amt > 0 && amt < 1e7)) return { err: "bill amount?" }; if (!(day >= 1 && day <= 31)) return { err: "due day must be 1 to 31" };
      var bacc = accByName(a.account) || defAcc();
      return { text: "Add bill " + bn + " · " + formatMoney(amt) + " · due day " + day + " · " + (bacc ? bacc.name : ""), run: function () { bills.push({ id: nid(), name: bn, amount: amt, day: day, method: bacc ? bacc.id : "", paid: {} }); } };
    }
    if (d === "delete_bill") {
      var bl = bills.find(function (b) { return ci(b.name, a.name || ""); }); if (!bl) return { err: "no bill called " + a.name };
      return { text: "Delete bill " + bl.name, run: function () { bills = bills.filter(function (b) { return b.id !== bl.id; }); } };
    }
    if (d === "add_goal") {
      var gn = String(a.name || "").trim().slice(0, 40); amt = num(a.target);
      if (!gn) return { err: "goal name?" }; if (!(amt > 0 && amt < 1e9)) return { err: "goal target?" };
      var gd = dateOk(a.date) && a.date >= today() ? a.date : "";
      return { text: "Add savings goal " + gn + " · target " + formatMoney(amt) + (gd ? " · by " + gd : ""), run: function () { goals.push({ id: nid(), name: gn, target: amt, saved: 0, date: gd, history: [] }); } };
    }
    if (d === "add_contact") {
      var cn = String(a.name || "").trim().slice(0, 30); if (!cn) return { err: "contact name?" };
      if (contacts.some(function (c) { return ci(c.name, cn); })) return { err: cn + " is already in contacts" };
      return { text: "Add contact " + cn, run: function () { contacts.push({ id: "c" + nid(), name: cn }); } };
    }
    if (d === "transfer") {
      var from = accByName(a.from), to = accByName(a.to); amt = num(a.amount);
      if (!from || !to || from === to) return { err: "I need two different accounts" };
      if (from.kind === "credit") return { err: "you cannot move money out of a credit card" };
      if (!(amt > 0)) return { err: "transfer amount?" };
      if (from.balance < amt) return { err: "not enough money in " + from.name };
      if (to.kind === "credit" && amt > to.balance) return { err: "that is more than you owe on " + to.name };
      return {
        text: "Move " + formatMoney(amt) + " from " + from.name + " to " + to.name,
        run: function () {
          var f = getAccount(from.id), t = getAccount(to.id); if (!f || !t) return;
          moveMoney(f, -amt); moveMoney(t, amt);
          transfers.push({ id: nid(), date: today(), from: f.name, to: t.name, fromId: f.id, toId: t.id, amount: amt, note: NAME });
        }
      };
    }
    return { err: "unknown action" };
  }

  function refreshApp() {
    saveData(); render();
    if (typeof fillCategories === "function") fillCategories();
    if (typeof fillAccountSelects === "function") fillAccountSelects();
  }

  function confirmActions(items) {
    if (pending) pending.cancel();
    var box = document.createElement("div"); box.className = "ai-confirm";
    box.innerHTML = "<strong>" + (items.length > 1 ? "Make these " + items.length + " changes?" : "Make this change?") + "</strong><ul>" +
      items.map(function (p) { return "<li>" + escapeHtml(p.text) + "</li>"; }).join("") +
      '</ul><button type="button" class="go">Add</button><button type="button" class="no">Cancel</button><small>Press Enter to confirm</small>';
    function done() { pending = null; }
    var me = {
      cancel: function () { box.innerHTML = "Skipped. Nothing was changed."; done(); },
      go: function () {
        var snap = JSON.stringify(getState());
        items.forEach(function (p) { try { p.run(); } catch (e) { console.warn("Kedar's AI action failed:", e); } });
        refreshApp(); done();
        box.innerHTML = "✅ Done (" + items.length + (items.length > 1 ? " changes" : " change") + '). <button type="button" class="undo">Undo</button>';
        box.querySelector(".undo").onclick = function () {
          try { loadState(JSON.parse(snap)); refreshApp(); box.innerHTML = "↩️ Undone."; } catch (e) { box.innerHTML = "Could not undo."; }
        };
        showToast("Done");
      }
    };
    pending = me;
    box.querySelector(".go").onclick = me.go; box.querySelector(".no").onclick = me.cancel;
    log.appendChild(box); log.scrollTop = log.scrollHeight;
  }

  function parseActions(tail) {
    tail = String(tail || "").replace(/```(?:json)?/g, "");
    var i = tail.indexOf("["), j = tail.lastIndexOf("]");
    if (i < 0 || j <= i) return [];
    try { var v = JSON.parse(tail.slice(i, j + 1)); return Array.isArray(v) ? v.slice(0, 8) : []; } catch (e) { return []; }
  }
  function visible(full) {
    var k = full.indexOf(MARK);
    if (k >= 0) return full.slice(0, k).trim();
    for (var n = Math.min(MARK.length - 1, full.length); n > 0; n--) if (full.endsWith(MARK.slice(0, n))) return full.slice(0, full.length - n);
    return full;
  }

  // ---------- Sending (streamed) ----------
  async function send(text) {
    text = String(text || "").trim();
    if (!text || busy) return;
    if (!cloudUser) { add("me", text); add("bot", "Please log in to an account (not guest mode) to use " + NAME + "."); return; }
    if (AI_URL.indexOf("YOUR-SUBDOMAIN") !== -1) { add("bot", "The AI address is not set yet. Paste your worker address into AI_URL at the top of chat.js."); return; }
    if (pending) pending.cancel();
    busy = true; $c("ai-input").value = ""; $c("ai-chips").hidden = true;
    add("me", text); history.push({ role: "user", text: text });
    var bubble = add("bot", ""); bubble.innerHTML = '<span class="ai-dots"><i></i><i></i><i></i></span>';
    var full = "";
    try {
      var token = await cloudUser.getIdToken();
      var res = await fetch(AI_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        body: JSON.stringify({ messages: history.slice(-8), context: buildContext() })
      });
      if (!res.ok) {
        var err = await res.json().catch(function () { return {}; });
        throw new Error(res.status === 429 ? (err.error || "Too many requests. Wait a minute and try again.") : (err.error || "The assistant is unavailable right now."));
      }
      if (res.body && res.body.getReader) {
        var reader = res.body.getReader(), dec = new TextDecoder();
        for (;;) {
          var r = await reader.read();
          if (r.done) break;
          full += dec.decode(r.value, { stream: true });
          var v = visible(full); if (v) { bubble.innerHTML = html(v); log.scrollTop = log.scrollHeight; }
        }
        full += dec.decode();
      } else full = await res.text();

      var reply = visible(full), k = full.indexOf(MARK), acts = k >= 0 ? parseActions(full.slice(k + MARK.length)) : [];
      var changes = [], errs = [];
      acts.forEach(function (a) {
        var p = plan(a);
        if (p.instant) { try { p.instant(); } catch (e) {} } else if (p.run) changes.push(p); else if (p.err) errs.push(p.err);
      });
      if (!reply) reply = changes.length ? "Here is what I will do:" : (errs.length ? "I could not do that." : "I could not come up with an answer.");
      bubble.innerHTML = html(reply);
      history.push({ role: "model", text: reply });
      if (errs.length) add("bot", "Skipped: " + errs.join("; ") + ".");
      if (changes.length) confirmActions(changes);
    } catch (e) {
      bubble.innerHTML = html(e && e.message ? e.message : "Could not reach the assistant. Check your connection.");
      history.pop();
    }
    busy = false; log.scrollTop = log.scrollHeight;
  }
  $c("ai-form").onsubmit = function (e) {
    e.preventDefault();
    var t = $c("ai-input").value.trim();
    if (!t && pending) { pending.go(); return; }   // Enter on an empty box confirms
    send(t);
  };
})();
