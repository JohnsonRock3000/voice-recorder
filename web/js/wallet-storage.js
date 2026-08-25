import * as walletApi from "./wallet-api.js";

const LOCAL_KEY = "voice-recorder-wallet-local";

const BASE_ACCOUNT_TYPES = [
  { key: "card", label: "Карта", icon: "💳" },
  { key: "cash", label: "Наличные", icon: "💵" },
  { key: "piggy", label: "Копилка", icon: "🐷" },
  { key: "bank", label: "Счёт", icon: "🏦" },
  { key: "other", label: "Другое", icon: "📦" }
];

const PRESET_CATEGORIES = {
  expense: [
    { name: "Продукты", icon: "🛒" },
    { name: "Транспорт", icon: "🚌" },
    { name: "Кафе", icon: "☕" },
    { name: "Жильё", icon: "🏠" },
    { name: "Связь", icon: "📱" },
    { name: "Здоровье", icon: "💊" },
    { name: "Развлечения", icon: "🎮" },
    { name: "Одежда", icon: "👕" }
  ],
  income: [
    { name: "Зарплата", icon: "💼" },
    { name: "Подарок", icon: "🎁" },
    { name: "Продажа", icon: "🏷️" }
  ]
};

let wallet = {
  accounts: [],
  transactions: [],
  customCategories: [],
  customAccountTypes: []
};

function loadLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    const parsed = raw ? JSON.parse(raw) : null;

    if (parsed && typeof parsed === "object") {
      return {
        customCategories: Array.isArray(parsed.customCategories) ? parsed.customCategories : [],
        customAccountTypes: Array.isArray(parsed.customAccountTypes) ? parsed.customAccountTypes : []
      };
    }
  } catch (error) {
    console.error(error);
  }

  return {
    customCategories: [],
    customAccountTypes: []
  };
}

function persistLocal() {
  localStorage.setItem(LOCAL_KEY, JSON.stringify({
    customCategories: wallet.customCategories,
    customAccountTypes: wallet.customAccountTypes
  }));
}

export async function initWallet() {
  const local = loadLocal();
  wallet.customCategories = local.customCategories;
  wallet.customAccountTypes = local.customAccountTypes;

  const data = await walletApi.getWallet();
  wallet.accounts = data.accounts || [];
  wallet.transactions = data.transactions || [];
}

export function createId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  
  // Fallback для старых браузеров
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function round2(value) {
  return Math.round(value * 100) / 100;
}

export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function accountTypes() {
  return BASE_ACCOUNT_TYPES.concat(wallet.customAccountTypes);
}

export function typeInfo(key) {
  return accountTypes().find((t) => t.key === key) ||
    { key, label: key, icon: "🏷️" };
}

export function addCustomAccountType(label, icon) {
  const trimmed = (label || "").trim();
  if (!trimmed) return null;

  const key = "custom-" + trimmed.toLowerCase();
  const existing = accountTypes().find((t) => t.key === key);
  if (existing) return existing;

  const type = { key, label: trimmed, icon: icon || "🏷️" };
  wallet.customAccountTypes.push(type);
  persistLocal();
  return type;
}

export function categories(kind) {
  const presets = PRESET_CATEGORIES[kind] || [];
  return presets.concat(wallet.customCategories.filter((c) => c.kind === kind));
}

export function categoryInfo(kind, name) {
  return categories(kind).find((c) => c.name === name) ||
    { name, icon: "🏷️" };
}

export function addCustomCategory(kind, name) {
  const trimmed = (name || "").trim();
  if (!trimmed) return null;

  const existing = categories(kind).find(
    (c) => c.name.toLowerCase() === trimmed.toLowerCase()
  );
  if (existing) return existing;

  const category = { kind, name: trimmed, icon: "🏷️" };
  wallet.customCategories.push(category);
  persistLocal();
  return category;
}

export function getAccounts() {
  return wallet.accounts.slice().sort((a, b) => a.createdAt - b.createdAt);
}

export function getAccount(id) {
  return wallet.accounts.find((a) => a.id === id) || null;
}

export async function createAccount({ name, type, color }) {
  const account = {
    id: createId(),
    name,
    type,
    color,
    createdAt: Date.now()
  };

  const created = await walletApi.createAccount(account);
  wallet.accounts.push(created);
  return created;
}

export async function updateAccount(id, patch) {
  const account = getAccount(id);
  if (!account) return null;

  Object.assign(account, patch);
  const updated = await walletApi.updateAccount(id, account);
  Object.assign(account, updated);
  return account;
}

export async function deleteAccount(id) {
  await walletApi.deleteAccount(id);
  wallet.accounts = wallet.accounts.filter((a) => a.id !== id);
  wallet.transactions = wallet.transactions.filter(
    (t) => t.accountId !== id && t.toAccountId !== id
  );
}

export function getTransactions() {
  return wallet.transactions;
}

export function getTransaction(id) {
  return wallet.transactions.find((t) => t.id === id) || null;
}

export async function addTransaction(data) {
  const tx = Object.assign(
    { id: createId(), createdAt: Date.now() },
    data
  );

  const created = await walletApi.createTransaction(tx);
  wallet.transactions.push(created);
  return created;
}

export async function updateTransaction(id, patch) {
  const tx = getTransaction(id);
  if (!tx) return null;

  Object.assign(tx, patch);
  const updated = await walletApi.updateTransaction(id, tx);
  Object.assign(tx, updated);
  return tx;
}

export async function deleteTransaction(id) {
  await walletApi.deleteTransaction(id);
  wallet.transactions = wallet.transactions.filter((t) => t.id !== id);
}

export function startTransaction(accountId) {
  return wallet.transactions.find(
    (t) => t.isStart && t.accountId === accountId
  ) || null;
}

export function getStartBalance(accountId) {
  const tx = startTransaction(accountId);
  return tx ? tx.amount : 0;
}

export async function setStartBalance(accountId, value, date) {
  const existing = startTransaction(accountId);

  if (value > 0) {
    if (existing) {
      existing.amount = value;
      await walletApi.updateTransaction(existing.id, existing);
    } else {
      const tx = {
        id: createId(),
        type: "income",
        accountId,
        amount: value,
        category: "Начальный баланс",
        note: "",
        date: date || todayISO(),
        isStart: true,
        createdAt: Date.now()
      };
      const created = await walletApi.createTransaction(tx);
      wallet.transactions.push(created);
    }
  } else if (existing) {
    await walletApi.deleteTransaction(existing.id);
    wallet.transactions = wallet.transactions.filter((t) => t !== existing);
  }
}

export function getBalance(accountId) {
  let balance = 0;

  for (const t of wallet.transactions) {
    if (t.type === "income" && t.accountId === accountId) {
      balance += t.amount;
    } else if (t.type === "expense" && t.accountId === accountId) {
      balance -= t.amount;
    } else if (t.type === "transfer") {
      if (t.accountId === accountId) balance -= t.amount;
      if (t.toAccountId === accountId) balance += t.amount;
    }
  }

  return round2(balance);
}

export function getTotalBalance() {
  return round2(
    wallet.accounts.reduce((sum, a) => sum + getBalance(a.id), 0)
  );
}

export function monthTransactions(year, month, accountId) {
  const prefix = `${year}-${String(month + 1).padStart(2, "0")}`;

  return wallet.transactions.filter((t) => {
    if (t.isStart) return false;
    if (!(t.date || "").startsWith(prefix)) return false;
    if (!accountId) return true;
    return t.accountId === accountId || t.toAccountId === accountId;
  });
}

export function monthStats(year, month, accountId) {
  let income = 0;
  let expense = 0;

  for (const t of monthTransactions(year, month, accountId)) {
    if (t.type === "income") {
      if (!accountId || t.accountId === accountId) income += t.amount;
    } else if (t.type === "expense") {
      if (!accountId || t.accountId === accountId) expense += t.amount;
    } else if (t.type === "transfer" && accountId) {
      if (t.toAccountId === accountId) income += t.amount;
      if (t.accountId === accountId) expense += t.amount;
    }
  }

  return { income: round2(income), expense: round2(expense) };
}

export function monthIncome(year, month) {
  return monthStats(year, month, null).income;
}

export function monthExpense(year, month) {
  return monthStats(year, month, null).expense;
}

export function categoryBreakdown(year, month, accountId) {
  const map = new Map();

  for (const t of monthTransactions(year, month, accountId)) {
    if (t.type !== "expense") continue;
    if (accountId && t.accountId !== accountId) continue;

    const key = t.category || "Прочее";
    map.set(key, (map.get(key) || 0) + t.amount);
  }

  return Array.from(map.entries())
    .map(([name, total]) => ({ name, total: round2(total) }))
    .sort((a, b) => b.total - a.total);
}

const LOCAL_PASSWORD_KEY = "voice-recorder-wallet-password";

export function hasPassword() {
  return !!localStorage.getItem(LOCAL_PASSWORD_KEY);
}

export async function hashPassword(password) {
  const data = new TextEncoder().encode(password);
  const digest = await crypto.subtle.digest("SHA-256", data);

  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function createPassword(password) {
  localStorage.setItem(LOCAL_PASSWORD_KEY, await hashPassword(password));
}

export async function checkPassword(password) {
  return localStorage.getItem(LOCAL_PASSWORD_KEY) === await hashPassword(password);
}