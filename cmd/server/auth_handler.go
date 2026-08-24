package main

import (
	"encoding/json"
	"net/http"
	"strings"

	"voice-recorder/internal/auth"
	"voice-recorder/internal/logger"
	"voice-recorder/internal/user"
)

type authHandler struct {
	auth      *auth.Auth
	userRepo  *user.Repository
	appLogger *logger.Logger
}

func newAuthHandler(a *auth.Auth, repo *user.Repository, log *logger.Logger) *authHandler {
	return &authHandler{auth: a, userRepo: repo, appLogger: log}
}

type registerRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type authResponse struct {
	Token    string `json:"token"`
	UserID   string `json:"user_id"`
	Username string `json:"username"`
}

func (h *authHandler) register(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{
			"error": "method not allowed",
		})
		return
	}

	var req registerRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": "invalid request body",
		})
		return
	}

	username := strings.TrimSpace(req.Username)
	password := req.Password

	if len(username) < 3 || len(username) > 100 {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": "username must be 3-100 characters",
		})
		return
	}

	if len(password) < 6 {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": "password must be at least 6 characters",
		})
		return
	}

	passwordHash, err := h.auth.HashPassword(password)
	if err != nil {
		h.appLogger.Error("password_hash_error", map[string]any{
			"error": err.Error(),
		})
		writeJSON(w, http.StatusInternalServerError, map[string]string{
			"error": "failed to hash password",
		})
		return
	}

	created, err := h.userRepo.Create(r.Context(), username, passwordHash)
	if err != nil {
		if strings.Contains(err.Error(), "duplicate key") ||
			strings.Contains(err.Error(), "unique constraint") ||
			strings.Contains(err.Error(), "23505") {
			writeJSON(w, http.StatusConflict, map[string]string{
				"error": "username already exists",
			})
			return
		}
		h.appLogger.Error("user_create_error", map[string]any{
			"error": err.Error(),
		})
		writeJSON(w, http.StatusInternalServerError, map[string]string{
			"error": "failed to create user",
		})
		return
	}

	token, err := h.auth.GenerateToken(created.ID)
	if err != nil {
		h.appLogger.Error("token_generate_error", map[string]any{
			"error": err.Error(),
		})
		writeJSON(w, http.StatusInternalServerError, map[string]string{
			"error": "failed to generate token",
		})
		return
	}

	h.appLogger.Info("user_registered", map[string]any{
		"user_id":  created.ID,
		"username": created.Username,
	})

	writeJSON(w, http.StatusCreated, authResponse{
		Token:    token,
		UserID:   created.ID,
		Username: created.Username,
	})
}

func (h *authHandler) login(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{
			"error": "method not allowed",
		})
		return
	}

	var req loginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{
			"error": "invalid request body",
		})
		return
	}

	username := strings.TrimSpace(req.Username)
	password := req.Password

	found, err := h.userRepo.GetByUsername(r.Context(), username)
	if err != nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{
			"error": "invalid username or password",
		})
		return
	}

	if err := h.auth.CheckPassword(password, found.PasswordHash); err != nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{
			"error": "invalid username or password",
		})
		return
	}

	token, err := h.auth.GenerateToken(found.ID)
	if err != nil {
		h.appLogger.Error("token_generate_error", map[string]any{
			"error": err.Error(),
		})
		writeJSON(w, http.StatusInternalServerError, map[string]string{
			"error": "failed to generate token",
		})
		return
	}

	h.appLogger.Info("user_logged_in", map[string]any{
		"user_id":  found.ID,
		"username": found.Username,
	})

	writeJSON(w, http.StatusOK, authResponse{
		Token:    token,
		UserID:   found.ID,
		Username: found.Username,
	})
}
