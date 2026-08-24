import { authHeaders } from "./api.js";

export async function getWallet() {
  const response = await fetch("/api/wallet", {
    headers: authHeaders()
  });

  if (!response.ok) {
    throw new Error(`Failed to load wallet: ${response.status}`);
  }

  return await response.json();
}

export async function createAccount(account) {
  const response = await fetch("/api/wallet/accounts", {
    method: "POST",
    headers: authHeaders("application/json"),
    body: JSON.stringify(account)
  });

  if (!response.ok) {
    throw new Error(`Failed to create account: ${response.status}`);
  }

  return await response.json();
}

export async function updateAccount(id, account) {
  const response = await fetch(`/api/wallet/accounts/${id}`, {
    method: "PUT",
    headers: authHeaders("application/json"),
    body: JSON.stringify(account)
  });

  if (!response.ok) {
    throw new Error(`Failed to update account: ${response.status}`);
  }

  return await response.json();
}

export async function deleteAccount(id) {
  const response = await fetch(`/api/wallet/accounts/${id}`, {
    method: "DELETE",
    headers: authHeaders()
  });

  if (!response.ok) {
    throw new Error(`Failed to delete account: ${response.status}`);
  }

  return await response.json();
}

export async function createTransaction(transaction) {
  const response = await fetch("/api/wallet/transactions", {
    method: "POST",
    headers: authHeaders("application/json"),
    body: JSON.stringify(transaction)
  });

  if (!response.ok) {
    throw new Error(`Failed to create transaction: ${response.status}`);
  }

  return await response.json();
}

export async function updateTransaction(id, transaction) {
  const response = await fetch(`/api/wallet/transactions/${id}`, {
    method: "PUT",
    headers: authHeaders("application/json"),
    body: JSON.stringify(transaction)
  });

  if (!response.ok) {
    throw new Error(`Failed to update transaction: ${response.status}`);
  }

  return await response.json();
}

export async function deleteTransaction(id) {
  const response = await fetch(`/api/wallet/transactions/${id}`, {
    method: "DELETE",
    headers: authHeaders()
  });

  if (!response.ok) {
    throw new Error(`Failed to delete transaction: ${response.status}`);
  }

  return await response.json();
}