package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"voice-recorder/internal/auth"
	"voice-recorder/internal/logger"
	"voice-recorder/internal/wallet"
)

type walletHandler struct {
	repo *wallet.Repository
	log  *logger.Logger
}

func newWalletHandler(repo *wallet.Repository, log *logger.Logger) *walletHandler {
	return &walletHandler{repo: repo, log: log}
}

func (h *walletHandler) route(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
		return
	}

	data, err := h.repo.GetData(r.Context(), auth.GetUserID(r))
	if err != nil {
		h.log.Error("wallet_get_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load wallet"})
		return
	}

	writeJSON(w, http.StatusOK, data)
}

func (h *walletHandler) routeSub(w http.ResponseWriter, r *http.Request) {
	userID := auth.GetUserID(r)

	rest := strings.TrimPrefix(r.URL.Path, "/api/wallet/")
	parts := strings.Split(rest, "/")

	switch {
	case parts[0] == "accounts" && len(parts) == 1 && r.Method == http.MethodPost:
		h.createAccount(w, r, userID)
	case parts[0] == "accounts" && len(parts) == 2 && r.Method == http.MethodPut:
		h.updateAccount(w, r, userID, parts[1])
	case parts[0] == "accounts" && len(parts) == 2 && r.Method == http.MethodDelete:
		h.deleteAccount(w, r, userID, parts[1])
	case parts[0] == "transactions" && len(parts) == 1 && r.Method == http.MethodPost:
		h.createTransaction(w, r, userID)
	case parts[0] == "transactions" && len(parts) == 2 && r.Method == http.MethodPut:
		h.updateTransaction(w, r, userID, parts[1])
	case parts[0] == "transactions" && len(parts) == 2 && r.Method == http.MethodDelete:
		h.deleteTransaction(w, r, userID, parts[1])
	case parts[0] == "deduct" && len(parts) == 1 && r.Method == http.MethodPost:
		h.deduct(w, r, userID)
	default:
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
	}
}

func (h *walletHandler) createAccount(w http.ResponseWriter, r *http.Request, userID string) {
	var a wallet.Account

	if err := json.NewDecoder(r.Body).Decode(&a); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}

	if a.ID == "" || a.Name == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "id and name are required"})
		return
	}

	if a.CreatedAt == 0 {
		a.CreatedAt = time.Now().UnixMilli()
	}

	if err := h.repo.CreateAccount(r.Context(), userID, &a); err != nil {
		h.log.Error("wallet_account_create_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to create account"})
		return
	}

	writeJSON(w, http.StatusCreated, a)
}

func (h *walletHandler) updateAccount(w http.ResponseWriter, r *http.Request, userID, id string) {
	var a wallet.Account

	if err := json.NewDecoder(r.Body).Decode(&a); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}

	if err := h.repo.UpdateAccount(r.Context(), userID, id, &a); err != nil {
		h.log.Error("wallet_account_update_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to update account"})
		return
	}

	writeJSON(w, http.StatusOK, a)
}

func (h *walletHandler) deleteAccount(w http.ResponseWriter, r *http.Request, userID, id string) {
	if err := h.repo.DeleteAccount(r.Context(), userID, id); err != nil {
		h.log.Error("wallet_account_delete_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to delete account"})
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *walletHandler) createTransaction(w http.ResponseWriter, r *http.Request, userID string) {
	var t wallet.Transaction

	if err := json.NewDecoder(r.Body).Decode(&t); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}

	if t.ID == "" || t.Amount <= 0 || t.Type == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "id, amount and type are required"})
		return
	}

	if t.CreatedAt == 0 {
		t.CreatedAt = time.Now().UnixMilli()
	}

	if err := h.repo.CreateTransaction(r.Context(), userID, &t); err != nil {
		h.log.Error("wallet_tx_create_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to create transaction"})
		return
	}

	writeJSON(w, http.StatusCreated, t)
}

func (h *walletHandler) updateTransaction(w http.ResponseWriter, r *http.Request, userID, id string) {
	var t wallet.Transaction

	if err := json.NewDecoder(r.Body).Decode(&t); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}

	if err := h.repo.UpdateTransaction(r.Context(), userID, id, &t); err != nil {
		h.log.Error("wallet_tx_update_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to update transaction"})
		return
	}

	writeJSON(w, http.StatusOK, t)
}

func (h *walletHandler) deleteTransaction(w http.ResponseWriter, r *http.Request, userID, id string) {
	if err := h.repo.DeleteTransaction(r.Context(), userID, id); err != nil {
		h.log.Error("wallet_tx_delete_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to delete transaction"})
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *walletHandler) deduct(w http.ResponseWriter, r *http.Request, userID string) {
	var req struct {
		Amount    float64 `json:"amount"`
		Reason    string  `json:"reason"`
		AccountID string  `json:"accountId"` // С какого счета списываем
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request"})
		return
	}

	if req.Amount <= 0 || req.AccountID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "amount must be positive and accountId is required"})
		return
	}

	err := h.repo.DeductFunds(r.Context(), userID, req.Amount, req.Reason, req.AccountID)
	if err != nil {
		h.log.Error("wallet_deduct_error", map[string]any{
			"error": err.Error(),
			"user":  userID,
		})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to deduct funds"})
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{"status": "success"})
}
