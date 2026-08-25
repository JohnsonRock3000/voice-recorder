package main

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"time"
	"voice-recorder/internal/auth"
	"voice-recorder/internal/logger"
	"voice-recorder/internal/recording"
	"voice-recorder/internal/telegram"
)

type recordingsHandler struct {
	repo    *recording.Repository
	log     *logger.Logger
	dataDir string
	tg      *telegram.Bot
}

func newRecordingsHandler(repo *recording.Repository, log *logger.Logger, dataDir string, tg *telegram.Bot) *recordingsHandler {
	return &recordingsHandler{repo: repo, log: log, dataDir: dataDir, tg: tg}
}

func (h *recordingsHandler) notify(title string, ctx map[string]any) {
	if h.tg != nil {
		go h.tg.SendError("ERROR", title, ctx)
	}
}

func extFromMime(mime string) string {
	switch mime {
	case "audio/webm":
		return ".webm"
	case "audio/wav", "audio/x-wav", "audio/wave":
		return ".wav"
	case "audio/mp4":
		return ".mp4"
	case "audio/mpeg":
		return ".mp3"
	case "audio/ogg":
		return ".ogg"
	default:
		return ".bin"
	}
}

func (h *recordingsHandler) withAudioURL(rec *recording.Recording) *recording.Recording {
	if rec.HasAudio {
		rec.AudioURL = "/api/recordings/" + rec.ID + "/audio"
	}
	return rec
}

func (h *recordingsHandler) route(w http.ResponseWriter, r *http.Request) {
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

func (h *recordingsHandler) routeSub(w http.ResponseWriter, r *http.Request) {
	userID := auth.GetUserID(r)

	rest := strings.TrimPrefix(r.URL.Path, "/api/recordings/")
	parts := strings.Split(rest, "/")

	if len(parts) == 2 && parts[1] == "audio" && r.Method == http.MethodGet {
		h.serveAudio(w, r, userID, parts[0])
		return
	}

	if len(parts) == 1 {
		switch r.Method {
		case http.MethodPut:
			h.update(w, r, userID, parts[0])
			return
		case http.MethodDelete:
			h.delete(w, r, userID, parts[0])
			return
		}
	}

	writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
}

func (h *recordingsHandler) list(w http.ResponseWriter, r *http.Request, userID string) {
	list, err := h.repo.List(r.Context(), userID)
	if err != nil {
		h.log.Error("recordings_list_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to list recordings"})
		return
	}

	for _, rec := range list {
		h.withAudioURL(rec)
	}

	writeJSON(w, http.StatusOK, list)
}

func (h *recordingsHandler) create(w http.ResponseWriter, r *http.Request, userID string) {
	r.Body = http.MaxBytesReader(w, r.Body, 300<<20)

	if err := r.ParseMultipartForm(64 << 20); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid multipart form"})
		return
	}

	id := r.FormValue("id")
	if id == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "id is required"})
		return
	}

	duration, _ := strconv.Atoi(r.FormValue("duration"))
	createdAt, _ := strconv.ParseInt(r.FormValue("createdAt"), 10, 64)

	if createdAt == 0 {
		createdAt = time.Now().UnixMilli()
	} else if createdAt < 1000000000000 {
		// меньше 13 цифр — это секунды, переведём в миллисекунды
		createdAt *= 1000
	}

	rec := &recording.Recording{
		ID:        id,
		Title:     r.FormValue("title"),
		Duration:  duration,
		MimeType:  r.FormValue("mimeType"),
		Text:      r.FormValue("text"),
		Summary:   r.FormValue("summary"),
		Source:    r.FormValue("source"),
		CreatedAt: createdAt,
	}

	if v := r.FormValue("transcribedAt"); v != "" {
		if ms, err := strconv.ParseInt(v, 10, 64); err == nil {
			rec.TranscribedAt = &ms
		}
	}

	if v := r.FormValue("summarizedAt"); v != "" {
		if ms, err := strconv.ParseInt(v, 10, 64); err == nil {
			rec.SummarizedAt = &ms
		}
	}

	file, _, err := r.FormFile("audio")
	if err == nil {
		defer file.Close()

		dir := filepath.Join(h.dataDir, "audio", userID)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			h.log.Error("audio_mkdir_error", map[string]any{"error": err.Error()})
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to save audio"})
			return
		}

		path := filepath.Join(dir, id+extFromMime(rec.MimeType))

		dst, err := os.Create(path)
		if err != nil {
			h.log.Error("audio_create_error", map[string]any{"error": err.Error()})
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to save audio"})
			return
		}

		if _, err := io.Copy(dst, file); err != nil {
			dst.Close()
			h.log.Error("audio_copy_error", map[string]any{"error": err.Error()})
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to save audio"})
			return
		}
		dst.Close()

		rec.AudioPath = path
		rec.HasAudio = true
	}

	if err := h.repo.Create(r.Context(), userID, rec); err != nil {
		h.log.Error("recording_create_error", map[string]any{"error": err.Error()})
		if tgBot != nil {
			go tgBot.SendError("ERROR", "Ошибка создания записи", map[string]any{
				"error": err.Error(),
				"user":  userID,
			})
		}
		return
	}

	h.log.Info("recording_created", map[string]any{"id": rec.ID, "user": userID})

	writeJSON(w, http.StatusCreated, h.withAudioURL(rec))
}

func (h *recordingsHandler) update(w http.ResponseWriter, r *http.Request, userID, id string) {
	var rec recording.Recording

	if err := json.NewDecoder(r.Body).Decode(&rec); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid body"})
		return
	}

	if err := h.repo.Update(r.Context(), userID, id, &rec); err != nil {
		h.log.Error("recording_update_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to update recording"})
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *recordingsHandler) delete(w http.ResponseWriter, r *http.Request, userID, id string) {
	audioPath, err := h.repo.Delete(r.Context(), userID, id)
	if err != nil {
		h.log.Error("recording_delete_error", map[string]any{"error": err.Error()})
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to delete recording"})
		return
	}

	if audioPath != "" {
		_ = os.Remove(audioPath)
	}

	h.log.Info("recording_deleted", map[string]any{"id": id, "user": userID})

	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *recordingsHandler) serveAudio(w http.ResponseWriter, r *http.Request, userID, id string) {
	path, err := h.repo.GetAudioPath(r.Context(), userID, id)
	if err != nil || path == "" {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "audio not found"})
		return
	}

	http.ServeFile(w, r, path)
}
