// FinTrack: AI chatbox. Loaded after splitinhalf.js, so it can read the same variables as script.js.
// It sends a SMALL summary of your numbers plus your question to your own proxy (worker.js), which holds
// the Gemini key. The key is never in this file.
(function () {
  // 1) After deploying worker.js, paste its address here (no trailing slash).
  var AI_URL = "https://fintrack-ai.eyeamkedar.workers.dev";

  var history = [], busy = false;
  var $c = function (id) { return document.getElementById(id); };

  // ---------- Styles (uses the app's own theme variables, so dark/light mode just works) ----------
  var st = document.createElement("style");
  st.textContent =
    "#ai-fab{position:fixed;right:20px;bottom:84px;z-index:900;width:54px;height:54px;border-radius:50%;border:none;background:var(--accent);color:var(--accent-text);font-size:24px;box-shadow:0 6px 20px rgba(0,0,0,.3);cursor:pointer}" +
    "#ai-panel{position:fixed;right:16px;bottom:16px;z-index:950;width:min(390px,calc(100vw - 32px));height:min(560px,calc(100vh - 32px));display:flex;flex-direction:column;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:18px;box-shadow:0 20px 60px rgba(0,0,0,.35);overflow:hidden}" +
    "#ai-panel[hidden]{display:none}" +
    "#ai-head{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid var(--border);font-weight:700}" +
    "#ai-head button{background:none;border:none;color:var(--muted);font-size:20px;cursor:pointer;padding:2px 8px}" +
    "#ai-log{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px}" +
    ".ai-msg{max-width:88%;padding:9px 12px;border-radius:14px;line-height:1.45;font-size:.93rem;word-wrap:break-word}" +
    ".ai-msg.me{align-self:flex-end;background:var(--accent);color:var(--accent-text);border-bottom-right-radius:4px}" +
    ".ai-msg.bot{align-self:flex-start;background:var(--bg);border:1px solid var(--border);border-bottom-left-radius:4px}" +
    "#ai-chips{display:flex;flex-wrap:wrap;gap:6px;padding:0 12px 8px}" +
    "#ai-chips button{font:inherit;font-size:.8rem;padding:5px 10px;border-radius:999px;border:1px solid var(--border);background:var(--bg);color:var(--text);cursor:pointer}" +
    "#ai-form{display:flex;gap:8px;padding:10px;border-top:1px solid var(--border)}" +
    "#ai-input{flex:1;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg);color:var(--text);font:inherit}" +
    ".ai-confirm{align-self:flex-start;max-width:94%;border:1px solid var(--accent);border-radius:14px;padding:10px 12px;background:var(--surface);font-size:.9rem}" +
    ".ai-confirm ul{margin:6px 0 10px;padding-left:18px}" +
    ".ai-confirm button{font:inherit;padding:7px 14px;border-radius:9px;border:1px solid var(--border);background:var(--bg);color:var(--text);cursor:pointer;margin-right:8px}" +
    ".ai-confirm button.go{background:var(--accent);border-color:var(--accent);color:var(--accent-text);font-weight:700}" +
    "#ai-note{font-size:.72rem;color:var(--muted);padding:0 12px 8px}";
  document.head.appendChild(st);

  var fab = document.createElement("button");
  fab.id = "ai-fab"; fab.type = "button"; fab.title = "Ask FinTrack AI"; fab.setAttribute("aria-label", "Open AI assistant"); fab.textContent = "💬";
  var panel = document.createElement("div");
  panel.id = "ai-panel"; panel.hidden = true; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "FinTrack AI assistant");
  panel.innerHTML =
    '<div id="ai-head"><span>FinTrack AI</span><button type="button" id="ai-close" aria-label="Close">×</button></div>' +
    '<div id="ai-log" aria-live="polite"></div>' +
    '<div id="ai-chips"></div>' +
    '<div id="ai-note">Free Gemini tier: Google may use chats to improve its products. Only a summary of your numbers is sent.</div>' +
    '<form id="ai-form"><input id="ai-input" maxlength="500" autocomplete="off" placeholder="Ask about your money..."><button class="primary-btn" type="submit">Send</button></form>';
  document.body.appendChild(fab); document.body.appendChild(panel);

  var log = $c("ai-log");
  function html(s) { return escapeHtml(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>"); }
  function add(role, text) {
    var d = document.createElement("div"); d.className = "ai-msg " + role;
    d.innerHTML = role === "bot" ? html(text) : escapeHtml(text);
    log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
  }

  ["How much did I spend this month?", "Where can I cut spending?", "Am I over budget anywhere?", "Which bills are still unpaid?", "Add expense: lunch 12"].forEach(function (q) {
    var b = document.createElement("button"); b.type = "button"; b.textContent = q;
    b.onclick = function () { send(q); };
    $c("ai-chips").appendChild(b);
  });

  function openPanel() {
    panel.hidden = false; fab.hidden = true;
    if (!log.children.length) add("bot", "Hi! Ask me about your spending, budget, bills or goals, or tell me an expense to add (like \"coffee 4.50 yesterday\"). I can only see a summary of your FinTrack data.");
    $c("ai-input").focus();
  }
  function closePanel() { panel.hidden = true; fab.hidden = false; }
  fab.onclick = openPanel; $c("ai-close").onclick = closePanel;
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hidden) closePanel(); });

  // ---------- The summary that is sent with each question ----------
  function monthList() {
    var d = new Date(), out = [];
    for (var i = 0; i < 3; i++) { var x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push(x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0")); }
    return out;
  }
  function buildContext() {
    var months = monthList(), cur = months[0], ctx = { today: today(), currency: currentCurrency, months: {} };
    months.forEach(function (m) {
      var t = monthTotals(m);
      ctx.months[m] = { income: t.income, expenses: t.expenses, spentBudgetItems: t.budgetUsed, byCategory: t.byCategory, savedToSavings: t.saved, plannedBudget: budgets[m] || {} };
    });
    ctx.expenseCategories = getExpenseCategories(); ctx.incomeCategories = INCOME_CATEGORIES;
    ctx.accounts = accounts.map(function (a) { return { name: a.name, type: a.kind, balance: a.balance }; });
    ctx.goals = goals.map(function (g) { return { name: g.name, target: g.target, saved: g.saved }; });
    ctx.bills = bills.map(function (b) { return { name: b.name, amount: b.amount, dueDay: b.day, paidThisMonth: !!(b.paid && b.paid[cur]) }; });
    ctx.loans = {
      owedToMe: round2(sum(loans.filter(function (l) { return l.kind === "lent"; }).map(remaining))),
      iOwe: round2(sum(loans.filter(function (l) { return l.kind !== "lent"; }).map(remaining)))
    };
    var since = new Date(Date.now() - 45 * 86400000), s = since.getFullYear() + "-" + String(since.getMonth() + 1).padStart(2, "0") + "-" + String(since.getDate()).padStart(2, "0");
    ctx.recentTransactions = transactions.filter(function (t) { return t.date >= s; })
      .sort(function (a, b) { return b.date.localeCompare(a.date); }).slice(0, 60)
      .map(function (t) { return { date: t.date, type: t.type, amount: t.amount, category: t.category, note: String(t.description || "").slice(0, 40) }; });
    return ctx;
  }

  // ---------- Adding transactions (always asks first) ----------
  function cleanTx(t) {
    var type = t.type === "income" ? "income" : "expense", amount = Math.round(Number(t.amount) * 100) / 100;
    if (!(amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(t.date || "")) return null;
    var list = type === "income" ? INCOME_CATEGORIES : getExpenseCategories();
    var cat = list.find(function (x) { return x.toLowerCase() === String(t.category || "").toLowerCase(); }) || "Other";
    var acc = accounts.find(function (a) { return a.name.toLowerCase() === String(t.account || "").toLowerCase(); }) ||
      accounts.find(function (a) { return a.id === ($c("account") && $c("account").value); }) || accounts[0];
    return { type: type, amount: amount, category: cat, description: String(t.description || cat).trim().slice(0, 60) || cat, date: t.date, accountId: acc ? acc.id : "" };
  }
  function confirmAdd(raw) {
    var items = raw.map(cleanTx).filter(Boolean);
    if (!items.length) return;
    var box = document.createElement("div"); box.className = "ai-confirm";
    box.innerHTML = "<strong>Add " + (items.length > 1 ? items.length + " transactions" : "this transaction") + "?</strong><ul>" +
      items.map(function (t) { return "<li>" + (t.type === "income" ? "Income" : "Expense") + " " + escapeHtml(formatMoney(t.amount)) + " · " + escapeHtml(t.category) + " · " + escapeHtml(t.description) + " · " + escapeHtml(t.date) + " · " + escapeHtml(accountName(t.accountId)) + "</li>"; }).join("") +
      '</ul><button type="button" class="go">Add</button><button type="button" class="no">Cancel</button>';
    box.querySelector(".go").onclick = function () {
      items.forEach(function (t, i) {
        var tx = Object.assign({ id: Date.now() + i }, t);
        transactions.push(tx); applyEffect(tx, 1);
      });
      saveData(); render();
      box.innerHTML = "✅ Added " + items.length + (items.length > 1 ? " transactions." : " transaction.");
      showToast("Transaction saved");
    };
    box.querySelector(".no").onclick = function () { box.innerHTML = "Cancelled. Nothing was added."; };
    log.appendChild(box); log.scrollTop = log.scrollHeight;
  }

  // ---------- Sending ----------
  async function send(text) {
    text = String(text || "").trim();
    if (!text || busy) return;
    if (!cloudUser) { add("me", text); add("bot", "Please log in to an account (not guest mode) to use the AI assistant."); return; }
    if (AI_URL.indexOf("YOUR-SUBDOMAIN") !== -1) { add("bot", "The AI address is not set yet. Paste your worker address into AI_URL at the top of chat.js."); return; }
    busy = true; $c("ai-input").value = ""; $c("ai-chips").hidden = true;
    add("me", text); history.push({ role: "user", text: text });
    var wait = add("bot", "Thinking...");
    try {
      var token = await cloudUser.getIdToken();
      var res = await fetch(AI_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        body: JSON.stringify({ messages: history.slice(-8), context: buildContext() })
      });
      var data = await res.json().catch(function () { return {}; });
      if (res.status === 429) throw new Error("You are asking too fast. Wait a minute and try again.");
      if (!res.ok) throw new Error(data.error || "The assistant is unavailable right now.");
      wait.innerHTML = html(data.reply || "I could not come up with an answer.");
      history.push({ role: "model", text: data.reply || "" });
      if (data.transactions && data.transactions.length) confirmAdd(data.transactions);
    } catch (e) {
      wait.innerHTML = html(e && e.message ? e.message : "Could not reach the assistant. Check your connection.");
      history.pop();
    }
    busy = false; log.scrollTop = log.scrollHeight;
  }
  $c("ai-form").onsubmit = function (e) { e.preventDefault(); send($c("ai-input").value); };
})();
