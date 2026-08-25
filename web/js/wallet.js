import * as ws from "./wallet-storage.js";
import { sendLog } from "./api.js";
import { requireAuth, bindLogout } from "./auth.js";


const COLORS = [
  "#f43f5e", "#f97316", "#eab308", "#22c55e",
  "#14b8a6", "#38bdf8", "#6366f1", "#a855f7"
];

const CHART_COLORS = [
  "#38bdf8", "#f43f5e", "#22c55e", "#eab308",
  "#a855f7", "#f97316", "#14b8a6", "#6366f1"
];

const ICON_OPTIONS = ["🏷️", "💰", "🪙", "📈", "🎯", "🧾", "", ""];

const addTxButton = document.getElementById("addTxButton");
const addAccountButton = document.getElementById("addAccountButton");
const accountList = document.getElementById("accountList");
const totalBalance = document.getElementById("totalBalance");
const monthIncome = document.getElementById("monthIncome");
const monthExpense = document.getElementById("monthExpense");
const prevMonth = document.getElementById("prevMonth");
const nextMonth = document.getElementById("nextMonth");
const monthLabel = document.getElementById("monthLabel");
const donutWrap = document.getElementById("donutWrap");
const topCategories = document.getElementById("topCategories");
const txList = document.getElementById("txList");
const txEmpty = document.getElementById("txEmpty");
const txListTitle = document.getElementById("txListTitle");

const txModalOverlay = document.getElementById("txModalOverlay");
const txModalTitle = document.getElementById("txModalTitle");
const txTypeSwitch = document.getElementById("txTypeSwitch");
const txAmountInput = document.getElementById("txAmountInput");
const txAmountError = document.getElementById("txAmountError");
const txAccountField = document.getElementById("txAccountField");
const txAccountSelect = document.getElementById("txAccountSelect");
const txCategoryField = document.getElementById("txCategoryField");
const txCategorySelect = document.getElementById("txCategorySelect");
const txCustomCategoryInput = document.getElementById("txCustomCategoryInput");
const txFromField = document.getElementById("txFromField");
const txFromSelect = document.getElementById("txFromSelect");
const txToField = document.getElementById("txToField");
const txToSelect = document.getElementById("txToSelect");
const txNoteInput = document.getElementById("txNoteInput");
const txDateInput = document.getElementById("txDateInput");
const txSaveButton = document.getElementById("txSaveButton");
const txCancelModal = document.getElementById("txCancelModal");

const accountModalOverlay = document.getElementById("accountModalOverlay");
const accountModalTitle = document.getElementById("accountModalTitle");
const accountNameInput = document.getElementById("accountNameInput");
const accountNameError = document.getElementById("accountNameError");
const accountTypeSelect = document.getElementById("accountTypeSelect");
const customTypeInput = document.getElementById("customTypeInput");
const iconPicker = document.getElementById("iconPicker");
const colorPicker = document.getElementById("colorPicker");
const startBalanceInput = document.getElementById("startBalanceInput");
const passwordField = document.getElementById("passwordField");
const passwordLabel = document.getElementById("passwordLabel");
const accountPasswordInput = document.getElementById("accountPasswordInput");
const accountPasswordError = document.getElementById("accountPasswordError");
const accountSaveButton = document.getElementById("accountSaveButton");
const accountCancelModal = document.getElementById("accountCancelModal");
const accountDeleteButton = document.getElementById("accountDeleteButton");

const txDetailOverlay = document.getElementById("txDetailOverlay");
const txDetailTitle = document.getElementById("txDetailTitle");
const txDetailBody = document.getElementById("txDetailBody");
const txDetailEditButton = document.getElementById("txDetailEditButton");
const txDetailDeleteButton = document.getElementById("txDetailDeleteButton");
const txDetailClose = document.getElementById("txDetailClose");

const now = new Date();

let viewYear = now.getFullYear();
let viewMonth = now.getMonth();
let selectedAccountId = null;

let txType = "expense";
let editingTxId = null;

let editingAccountId = null;
let selectedColor = COLORS[5];
let selectedIcon = "🏷️";
let originalStart = 0;
let deleteAccountArmed = false;
let deleteTxArmed = false;
let detailTxId = null;

bindLogout();

if (requireAuth()) {
  init();
}
async function init() {
  await ws.initWallet();
  bindTxModal();
  bindAccountModal();
  bindTxDetail();

  on(prevMonth, "click", () => {
    viewMonth -= 1;
    if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
    renderAll();
  });

  on(nextMonth, "click", () => {
    viewMonth += 1;
    if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
    renderAll();
  });

  renderAll();
}

function on(element, event, handler) {
  if (element) element.addEventListener(event, handler);
}

function fmtMoney(value) {
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(value);
}

function fmtSigned(value, kind) {
  if (kind === "income") return "+ " + fmtMoney(value);
  if (kind === "expense") return "− " + fmtMoney(value);
  return "→ " + fmtMoney(value);
}

function parseAmount(raw) {
  const cleaned = (raw || "").trim().replace(/\s/g, "").replace(",", ".");
  if (!cleaned) return null;

  const value = Number(cleaned);
  if (!isFinite(value) || value <= 0) return null;

  return Math.round(value * 100) / 100;
}

function parseBalance(raw) {
  const cleaned = (raw || "").trim().replace(/\s/g, "").replace(",", ".");
  if (!cleaned) return 0;

  const value = Number(cleaned);
  if (!isFinite(value) || value < 0) return null;

  return Math.round(value * 100) / 100;
}

function showNotification(message) {
  let container = document.getElementById("notifications");

  if (!container) {
    container = document.createElement("div");
    container.id = "notifications";
    container.className = "notifications";
    document.body.appendChild(container);
  }

  const notification = document.createElement("div");
  notification.className = "notification";
  notification.textContent = message;

  container.appendChild(notification);

  setTimeout(() => notification.classList.add("show"), 10);

  setTimeout(() => {
    notification.classList.remove("show");
    setTimeout(() => notification.remove(), 300);
  }, 3000);
}

function monthName(year, month) {
  return new Date(year, month, 1)
    .toLocaleDateString("ru-RU", { month: "long", year: "numeric" })
    .replace(" г.", "");
}

function dateTitle(iso) {
  const today = ws.todayISO();

  if (iso === today) return "Сегодня";

  const y = new Date();
  y.setDate(y.getDate() - 1);
  const yesterday = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;

  if (iso === yesterday) return "Вчера";

  const [yy, mm, dd] = iso.split("-").map(Number);
  return new Date(yy, mm - 1, dd)
    .toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

function renderAll() {
  renderAccounts();
  renderSummary();
  renderAnalytics();
  renderTxList();
}

function renderAccounts() {
  if (!accountList) return;

  accountList.innerHTML = "";

  const allButton = document.createElement("button");
  allButton.type = "button";
  allButton.className = "wallet-account" + (selectedAccountId === null ? " active" : "");
  allButton.innerHTML =
    `<span class="wallet-account-icon">💰</span>` +
    `<span class="wallet-account-name">Все счета</span>` +
    `<span class="wallet-account-balance">${fmtMoney(ws.getTotalBalance())}</span>`;
  allButton.addEventListener("click", () => {
    selectedAccountId = null;
    renderAll();
  });
  accountList.appendChild(allButton);

  for (const account of ws.getAccounts()) {
    const info = ws.typeInfo(account.type);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "wallet-account" + (selectedAccountId === account.id ? " active" : "");

    const icon = document.createElement("span");
    icon.className = "wallet-account-icon";
    icon.textContent = info.icon;

    const name = document.createElement("span");
    name.className = "wallet-account-name";
    name.textContent = account.name;
    name.style.borderLeft = `3px solid ${account.color}`;
    name.style.paddingLeft = "8px";

    const balance = document.createElement("span");
    balance.className = "wallet-account-balance";
    balance.textContent = fmtMoney(ws.getBalance(account.id));

    button.append(icon, name, balance);

    button.addEventListener("click", () => {
      selectedAccountId = selectedAccountId === account.id ? null : account.id;
      renderAll();
    });

    accountList.appendChild(button);
  }
}

function renderSummary() {
  const account = selectedAccountId ? ws.getAccount(selectedAccountId) : null;

  const label = document.getElementById("totalBalanceLabel");

  if (label) {
    label.textContent = account ? `Баланс: ${account.name}` : "Общий баланс";
  }

  if (totalBalance) {
    totalBalance.textContent = fmtMoney(
      account ? ws.getBalance(account.id) : ws.getTotalBalance()
    );
  }

  const stats = ws.monthStats(viewYear, viewMonth, selectedAccountId);

  if (monthIncome) monthIncome.textContent = "+ " + fmtMoney(stats.income);
  if (monthExpense) monthExpense.textContent = "− " + fmtMoney(stats.expense);
  if (monthLabel) monthLabel.textContent = monthName(viewYear, viewMonth);
}

function renderAnalytics() {
  const breakdown = ws.categoryBreakdown(viewYear, viewMonth, selectedAccountId);
  const total = ws.monthStats(viewYear, viewMonth, selectedAccountId).expense;

  if (!donutWrap || !topCategories) return;

  if (!breakdown.length || total <= 0) {
    donutWrap.innerHTML = `<div class="empty">Нет расходов за ${monthName(viewYear, viewMonth)}</div>`;
    topCategories.innerHTML = "";
    return;
  }

  const top = breakdown.slice(0, 5);
  const restTotal = ws.round2(breakdown.slice(5).reduce((s, x) => s + x.total, 0));
  const items = restTotal > 0
    ? top.concat([{ name: "Прочее", total: restTotal }])
    : top;

  let cumulative = 0;
  let circles = "";

  items.forEach((item, i) => {
    const percent = (item.total / total) * 100;
    const offset = 100 - cumulative + 25;

    circles += `<circle cx="21" cy="21" r="15.9155" fill="transparent"
      stroke="${CHART_COLORS[i % CHART_COLORS.length]}" stroke-width="6"
      stroke-dasharray="${percent} ${100 - percent}"
      stroke-dashoffset="${offset}"></circle>`;

    cumulative += percent;
  });

  donutWrap.innerHTML =
    `<svg viewBox="0 0 42 42" width="160" height="160">` +
    `<circle cx="21" cy="21" r="15.9155" fill="transparent" stroke="var(--surface-strong)" stroke-width="6"></circle>` +
    circles +
    `<text x="21" y="22.5" text-anchor="middle" class="donut-center">${fmtMoney(total)}</text>` +
    `</svg>`;

  topCategories.innerHTML = "";

  items.forEach((item, i) => {
    const row = document.createElement("div");
    row.className = "wallet-top-item";

    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = CHART_COLORS[i % CHART_COLORS.length];

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = item.name;

    const sum = document.createElement("span");
    sum.className = "sum";
    sum.textContent = fmtMoney(item.total);

    const percent = document.createElement("span");
    percent.className = "percent";
    percent.textContent = Math.round((item.total / total) * 100) + "%";

    row.append(dot, name, sum, percent);
    topCategories.appendChild(row);
  });
}

function filteredTx() {
  const prefix = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}`;

  return ws.getTransactions()
    .filter((t) => !t.isStart && (t.date || "").startsWith(prefix))
    .filter((t) => {
      if (!selectedAccountId) return true;
      return t.accountId === selectedAccountId || t.toAccountId === selectedAccountId;
    })
    .sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.createdAt - a.createdAt);
}

function renderTxList() {
  if (!txList || !txEmpty) return;

  txList.innerHTML = "";

  const list = filteredTx();

  if (txListTitle) {
    const account = selectedAccountId ? ws.getAccount(selectedAccountId) : null;
    txListTitle.textContent = account ? `Операции: ${account.name}` : "Операции";
  }

  txEmpty.style.display = list.length ? "none" : "block";

  let lastDate = null;

  for (const tx of list) {
    if (tx.date !== lastDate) {
      lastDate = tx.date;

      const groupTitle = document.createElement("div");
      groupTitle.className = "wallet-tx-group-title";
      groupTitle.textContent = dateTitle(tx.date);
      txList.appendChild(groupTitle);
    }

    txList.appendChild(createTxRow(tx));
  }
}

function createTxRow(tx) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "wallet-tx";

  const icon = document.createElement("span");
  icon.className = "wallet-tx-icon";

  const info = document.createElement("div");
  info.className = "wallet-tx-info";

  const title = document.createElement("div");
  title.className = "wallet-tx-title";

  const sub = document.createElement("div");
  sub.className = "wallet-tx-sub";

  const amount = document.createElement("span");
  amount.className = "wallet-tx-amount";

  const fromAccount = ws.getAccount(tx.accountId);
  const toAccount = tx.toAccountId ? ws.getAccount(tx.toAccountId) : null;

  if (tx.type === "transfer") {
    icon.textContent = "🔁";
    title.textContent = "Перевод";
    sub.textContent = `${fromAccount ? fromAccount.name : "?"} → ${toAccount ? toAccount.name : "?"}`;

    if (selectedAccountId === tx.toAccountId) {
      amount.classList.add("income");
      amount.textContent = fmtSigned(tx.amount, "income");
    } else if (selectedAccountId === tx.accountId) {
      amount.classList.add("expense");
      amount.textContent = fmtSigned(tx.amount, "expense");
    } else {
      amount.classList.add("neutral");
      amount.textContent = fmtSigned(tx.amount, "neutral");
    }
  } else {
    const cat = ws.categoryInfo(tx.type, tx.category);
    icon.textContent = cat.icon;
    title.textContent = tx.category || (tx.type === "income" ? "Доход" : "Расход");
    sub.textContent = tx.note || (fromAccount ? fromAccount.name : "");

    amount.classList.add(tx.type);
    amount.textContent = fmtSigned(tx.amount, tx.type);
  }

  info.append(title, sub);
  row.append(icon, info, amount);

  row.addEventListener("click", () => openTxDetail(tx.id));

  return row;
}

function openTxDetail(id) {
  const tx = ws.getTransaction(id);
  if (!tx) return;

  detailTxId = id;
  deleteTxArmed = false;
  txDetailDeleteButton.textContent = "Удалить";

  const fromAccount = ws.getAccount(tx.accountId);
  const toAccount = tx.toAccountId ? ws.getAccount(tx.toAccountId) : null;

  if (tx.type === "transfer") {
    txDetailTitle.textContent = "🔁 Перевод";
    txDetailBody.innerHTML =
      `<p><strong>${fmtMoney(tx.amount)}</strong></p>` +
      `<p>${fromAccount ? fromAccount.name : "?"} → ${toAccount ? toAccount.name : "?"}</p>` +
      (tx.note ? `<p>Комментарий: ${escapeHtml(tx.note)}</p>` : "") +
      `<p class="name-label">${dateTitle(tx.date)}</p>`;
  } else {
    const cat = ws.categoryInfo(tx.type, tx.category);
    txDetailTitle.textContent = `${cat.icon} ${tx.category || (tx.type === "income" ? "Доход" : "Расход")}`;
    txDetailBody.innerHTML =
      `<p><strong>${fmtSigned(tx.amount, tx.type)}</strong></p>` +
      `<p>Счёт: ${fromAccount ? fromAccount.name : "?"}</p>` +
      (tx.note ? `<p>Комментарий: ${escapeHtml(tx.note)}</p>` : "") +
      `<p class="name-label">${dateTitle(tx.date)}</p>`;
  }

  txDetailOverlay.hidden = false;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function bindTxDetail() {
  on(txDetailClose, "click", () => {
    txDetailOverlay.hidden = true;
  });

  on(txDetailOverlay, "click", (e) => {
    if (e.target === txDetailOverlay) txDetailOverlay.hidden = true;
  });

  on(txDetailEditButton, "click", () => {
    const id = detailTxId;
    txDetailOverlay.hidden = true;
    openTxModal(ws.getTransaction(id));
  });

  on(txDetailDeleteButton, "click", async () => {
    if (!deleteTxArmed) {
      deleteTxArmed = true;
      txDetailDeleteButton.textContent = "Точно удалить?";
      return;
    }

    await ws.deleteTransaction(detailTxId);
    txDetailOverlay.hidden = true;

    showNotification("Операция удалена");
    sendLog("info", "wallet_tx_deleted", { id: detailTxId });

    renderAll();
  });
}

function bindTxModal() {
  on(addTxButton, "click", () => openTxModal(null));
  on(txCancelModal, "click", () => { txModalOverlay.hidden = true; });
  on(txModalOverlay, "click", (e) => {
    if (e.target === txModalOverlay) txModalOverlay.hidden = true;
  });

  txTypeSwitch.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => {
      setTxType(button.dataset.type);
    });
  });

  on(txCategorySelect, "change", () => {
    txCustomCategoryInput.hidden = txCategorySelect.value !== "__custom";
  });

  on(txSaveButton, "click", saveTx);
}

function setTxType(type) {
  txType = type;

  txTypeSwitch.querySelectorAll("button").forEach((button) => {
    button.classList.toggle("active", button.dataset.type === type);
  });

  const isTransfer = type === "transfer";

  txAccountField.hidden = isTransfer;
  txCategoryField.hidden = isTransfer;
  txFromField.hidden = !isTransfer;
  txToField.hidden = !isTransfer;

  if (!isTransfer) {
    fillCategoryOptions();
  }
}

function fillAccountSelects() {
  const accounts = ws.getAccounts();

  for (const select of [txAccountSelect, txFromSelect, txToSelect]) {
    select.innerHTML = "";

    for (const account of accounts) {
      const option = document.createElement("option");
      option.value = account.id;
      option.textContent = account.name;
      select.appendChild(option);
    }
  }
}

function fillCategoryOptions() {
  txCategorySelect.innerHTML = "";

  for (const cat of ws.categories(txType)) {
    const option = document.createElement("option");
    option.value = cat.name;
    option.textContent = `${cat.icon} ${cat.name}`;
    txCategorySelect.appendChild(option);
  }

  const custom = document.createElement("option");
  custom.value = "__custom";
  custom.textContent = "＋ Своя категория...";
  txCategorySelect.appendChild(custom);

  txCustomCategoryInput.hidden = true;
}

function openTxModal(tx) {
  editingTxId = tx ? tx.id : null;

  txModalTitle.textContent = tx ? "Редактирование операции" : "Новая операция";

  if (!ws.getAccounts().length) {
    showNotification("Сначала создайте счёт");
    openAccountModal(null);
    return;
  }

  fillAccountSelects();

  const type = tx ? tx.type : "expense";
  setTxType(type);

  txAmountInput.value = tx ? String(tx.amount).replace(".", ",") : "";
  txNoteInput.value = tx ? (tx.note || "") : "";
  txDateInput.value = tx ? tx.date : ws.todayISO();

  txAmountError.textContent = "";

  if (type === "transfer") {
    if (tx) {
      txFromSelect.value = tx.accountId;
      txToSelect.value = tx.toAccountId;
    }
  } else {
    if (tx) txAccountSelect.value = tx.accountId;

    const names = ws.categories(type).map((c) => c.name);

    if (tx && names.includes(tx.category)) {
      txCategorySelect.value = tx.category;
      txCustomCategoryInput.hidden = true;
    } else if (tx) {
      txCategorySelect.value = "__custom";
      txCustomCategoryInput.hidden = false;
      txCustomCategoryInput.value = tx.category || "";
    }
  }

  txModalOverlay.hidden = false;
  txAmountInput.focus();
}

async function saveTx() {
  const amount = parseAmount(txAmountInput.value);

  if (amount === null) {
    txAmountError.textContent = "Введите сумму больше нуля";
    return;
  }

  txAmountError.textContent = "";

  const date = txDateInput.value || ws.todayISO();
  const note = txNoteInput.value.trim();

  let data;

  if (txType === "transfer") {
    const from = txFromSelect.value;
    const to = txToSelect.value;

    if (!from || !to || from === to) {
      showNotification("Выберите два разных счёта");
      return;
    }

    data = { type: "transfer", accountId: from, toAccountId: to, amount, note, date };
  } else {
    const accountId = txAccountSelect.value;

    if (!accountId) {
      showNotification("Выберите счёт");
      return;
    }

    let category;

    if (txCategorySelect.value === "__custom") {
      const created = ws.addCustomCategory(txType, txCustomCategoryInput.value);
      if (!created) {
        showNotification("Введите название категории");
        return;
      }
      category = created.name;
    } else {
      category = txCategorySelect.value;
    }

    data = { type: txType, accountId, amount, category, note, date };
  }

  if (editingTxId) {
    await ws.updateTransaction(editingTxId, data);
    showNotification("Операция обновлена");
    sendLog("info", "wallet_tx_updated", { id: editingTxId });
  } else {
    await ws.addTransaction(data);
    showNotification(txType === "expense" ? "Расход добавлен" : txType === "income" ? "Доход добавлен" : "Перевод добавлен");
    sendLog("info", "wallet_tx_created", { type: txType, amount });
  }

  txModalOverlay.hidden = true;
  renderAll();
}

function bindAccountModal() {
  on(addAccountButton, "click", () => openAccountModal(null));
  on(accountCancelModal, "click", () => { accountModalOverlay.hidden = true; });
  on(accountModalOverlay, "click", (e) => {
    if (e.target === accountModalOverlay) accountModalOverlay.hidden = true;
  });

  on(accountTypeSelect, "change", () => {
    const isCustom = accountTypeSelect.value === "__custom";
    customTypeInput.hidden = !isCustom;
    iconPicker.hidden = !isCustom;
  });

  on(startBalanceInput, "input", updatePasswordField);

  on(accountSaveButton, "click", saveAccount);

  on(accountDeleteButton, "click", async () => {
    if (!editingAccountId) return;

    if (!deleteAccountArmed) {
      deleteAccountArmed = true;

      const count = ws.getTransactions().filter(
        (t) => t.accountId === editingAccountId || t.toAccountId === editingAccountId
      ).length;

      accountDeleteButton.textContent = `Удалить счёт и ${count} оп.?`;
      return;
    }

    await ws.deleteAccount(editingAccountId);
    accountModalOverlay.hidden = true;

    if (selectedAccountId === editingAccountId) selectedAccountId = null;

    showNotification("Счёт удалён");
    sendLog("info", "wallet_account_deleted", { id: editingAccountId });

    renderAll();
  });
}

function buildColorPicker() {
  colorPicker.innerHTML = "";

  for (const color of COLORS) {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = "color-dot" + (color === selectedColor ? " selected" : "");
    dot.style.background = color;

    dot.addEventListener("click", () => {
      selectedColor = color;
      buildColorPicker();
    });

    colorPicker.appendChild(dot);
  }
}

function buildIconPicker() {
  iconPicker.innerHTML = "";

  for (const icon of ICON_OPTIONS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = icon;
    button.className = icon === selectedIcon ? "selected" : "";

    button.addEventListener("click", () => {
      selectedIcon = icon;
      buildIconPicker();
    });

    iconPicker.appendChild(button);
  }
}

function updatePasswordField() {
  const parsed = parseBalance(startBalanceInput.value);

  const changed = parsed !== null && parsed !== originalStart;

  passwordField.hidden = !changed;

  if (changed) {
    passwordLabel.textContent = ws.hasPassword()
      ? "Пароль для изменения стартового баланса *"
      : "Придумайте пароль (защита стартового баланса) *";
  }

  accountPasswordError.textContent = "";
}

function fillTypeOptions() {
  accountTypeSelect.innerHTML = "";

  for (const type of ws.accountTypes()) {
    const option = document.createElement("option");
    option.value = type.key;
    option.textContent = `${type.icon} ${type.label}`;
    accountTypeSelect.appendChild(option);
  }

  const custom = document.createElement("option");
  custom.value = "__custom";
  custom.textContent = "＋ Свой тип...";
  accountTypeSelect.appendChild(custom);
}

function openAccountModal(account) {
  editingAccountId = account ? account.id : null;
  deleteAccountArmed = false;

  accountModalTitle.textContent = account ? "Редактирование счёта" : "Новый счёт";
  accountDeleteButton.hidden = !account;
  accountDeleteButton.textContent = "Удалить";

  fillTypeOptions();
  buildColorPicker();
  buildIconPicker();

  accountNameInput.value = account ? account.name : "";
  accountNameError.textContent = "";

  if (account) {
    const known = ws.accountTypes().some((t) => t.key === account.type);
    accountTypeSelect.value = known ? account.type : "__custom";
    customTypeInput.hidden = known;
    iconPicker.hidden = known;
    if (!known) {
      const info = ws.typeInfo(account.type);
      customTypeInput.value = info.label;
      selectedIcon = info.icon;
      buildIconPicker();
    }
    selectedColor = account.color || COLORS[5];
    buildColorPicker();
  } else {
    accountTypeSelect.value = "card";
    customTypeInput.hidden = true;
    iconPicker.hidden = true;
    selectedColor = COLORS[5];
    buildColorPicker();
  }

  originalStart = account ? ws.getStartBalance(account.id) : 0;
  startBalanceInput.value = originalStart ? String(originalStart).replace(".", ",") : "";

  accountPasswordInput.value = "";
  updatePasswordField();

  accountModalOverlay.hidden = false;
  accountNameInput.focus();
}

async function saveAccount() {
  const name = accountNameInput.value.trim();

  if (!name) {
    accountNameError.textContent = "Название обязательно";
    return;
  }

  accountNameError.textContent = "";

  let typeKey;

  if (accountTypeSelect.value === "__custom") {
    const created = ws.addCustomAccountType(customTypeInput.value, selectedIcon);
    if (!created) {
      showNotification("Введите название типа счёта");
      return;
    }
    typeKey = created.key;
  } else {
    typeKey = accountTypeSelect.value;
  }

  const startValue = parseBalance(startBalanceInput.value);

  if (startValue === null) {
    showNotification("Некорректный стартовый баланс");
    return;
  }

  const startChanged = startValue !== originalStart;

  if (startChanged) {
    const password = accountPasswordInput.value;

    if (!password) {
      accountPasswordError.textContent = "Введите пароль";
      return;
    }

    if (ws.hasPassword()) {
      const ok = await ws.checkPassword(password);
      if (!ok) {
        accountPasswordError.textContent = "Неверный пароль";
        return;
      }
    } else {
      await ws.createPassword(password);
    }
  }

  let accountId = editingAccountId;

  if (accountId) {
    await ws.updateAccount(accountId, { name, type: typeKey, color: selectedColor });
    showNotification("Счёт обновлён");
    sendLog("info", "wallet_account_updated", { id: accountId });
  } else {
    const account = await ws.createAccount({ name, type: typeKey, color: selectedColor });
    accountId = account.id;
    showNotification("Счёт создан");
    sendLog("info", "wallet_account_created", { id: accountId, type: typeKey });
  }

   if (startChanged) {
    await ws.setStartBalance(accountId, startValue);
  }

  accountModalOverlay.hidden = true;
  renderAll();
}