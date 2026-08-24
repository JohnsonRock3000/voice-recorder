package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"voice-recorder/internal/auth"
	"voice-recorder/internal/logger"
	"voice-recorder/internal/note"
)

type notesHandler struct {
	repo *note.Repository
	log  *logger.Logger
}

func newNotesHandler(repo *note.Repository, log *logger.Logger) *notesHandler {
	return &notesHandler{repo: repo, log: log}
}

func (h *notesHandler) route(w http.ResponseWriter, r *http.Request) {
	userID := auth.GetUserID(r)

	switch r.Method {
	case http.MethodGet:
		h.list(w, r, userID)
	case http.MethodPost:
		h.create(w, r, userID)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
	}
}

func (h *notesHandler) routeSub(w http.ResponseWriter, r *http.Request) {
	userID := auth.GetUserID(r)
	id := strings.TrimPrefix(r.URL.Path, "/api/notes/")

	switch r.Method {
	case http.MethodPut:
		h.update(w, r, userID, id)
	case http.MethodDelete:
		h.delete(w, r, userID, id)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
	}
}

func (h *notesHandler) list(w http.ResponseWriter, r *http.Request, userID string) {
	list, err := h.repo.List(r.Context(), userID)
	if err != nil {
		h.log.Error("notes_list_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to list notes"})
		return
	}

	writeJSON(w, http.StatusOK, list)
}

func (h *notesHandler) create(w http.ResponseWriter, r *http.Request, userID string) {
	var n note.Note

	if err := json.NewDecoder(r.Body).Decode(&n); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}

	if n.ID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "id is required"})
		return
	}

	if n.Title == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "title is required"})
		return
	}

	if n.CreatedAt == 0 {
		n.CreatedAt = time.Now().UnixMilli()
	}

	if n.UpdatedAt == 0 {
		n.UpdatedAt = n.CreatedAt
	}

	if err := h.repo.Create(r.Context(), userID, &n); err != nil {
		h.log.Error("note_create_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to create note"})
		return
	}

	h.log.Info("note_created", map[string]any{"id": n.ID, "user": userID})

	writeJSON(w, http.StatusCreated, n)
}

func (h *notesHandler) update(w http.ResponseWriter, r *http.Request, userID, id string) {
	var n note.Note

	if err := json.NewDecoder(r.Body).Decode(&n); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}

	n.UpdatedAt = time.Now().UnixMilli()

	if err := h.repo.Update(r.Context(), userID, id, &n); err != nil {
		h.log.Error("note_update_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to update note"})
		return
	}

	writeJSON(w, http.StatusOK, n)
}

func (h *notesHandler) delete(w http.ResponseWriter, r *http.Request, userID, id string) {
	if err := h.repo.Delete(r.Context(), userID, id); err != nil {
		h.log.Error("note_delete_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to delete note"})
		return
	}

	h.log.Info("note_deleted", map[string]any{"id": id, "user": userID})

	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
