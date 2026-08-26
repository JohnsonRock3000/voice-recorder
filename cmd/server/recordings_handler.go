package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"time"
	"voice-recorder/internal/auth"
	"voice-recorder/internal/logger"
	"voice-recorder/internal/recording"
	"voice-recorder/internal/telegram"
)

var validIDRegex = regexp.MustCompile(`^[a-zA-Z0-9_-]+$`)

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

func isValidAudioHeader(header []byte) bool {
	// Проверка магических чисел для основных аудиоформатов
	if len(header) < 12 {
		return false
	}

	// MP3 с ID3 тегом
	if bytes.HasPrefix(header, []byte("ID3")) {
		return true
	}

	// MP3 без тега (синхро-слово 0xFF 0xFB)
	if len(header) >= 2 && header[0] == 0xFF && (header[1]&0xE0) == 0xE0 {
		return true
	}

	// WAV (RIFF....WAVE)
	if bytes.HasPrefix(header, []byte("RIFF")) && len(header) >= 12 && bytes.Equal(header[8:12], []byte("WAVE")) {
		return true
	}

	// OGG
	if bytes.HasPrefix(header, []byte("OggS")) {
		return true
	}

	// FLAC (fLaC)
	if bytes.HasPrefix(header, []byte("fLaC")) {
		return true
	}

	// M4A/AAC (ftyp)
	if len(header) >= 8 && bytes.Equal(header[4:8], []byte("ftyp")) {
		return true
	}

	return false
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

	if !validIDRegex.MatchString(id) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid recording id format"})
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

		// Читаем первые 512 байт для проверки типа файла
		header := make([]byte, 512)
		n, err := file.Read(header)
		if err != nil {
			h.log.Error("audio_read_header_error", map[string]any{"error": err.Error()})
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to read audio file"})
			return
		}

		// Проверяем, действительно ли это аудиофайл
		if !isValidAudioHeader(header[:n]) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid audio file format"})
			return
		}

		// Возвращаем указатель файла в начало перед копированием
		if _, err := file.Seek(0, 0); err != nil {
			h.log.Error("audio_seek_error", map[string]any{"error": err.Error()})
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to process audio file"})
			return
		}

		dir := filepath.Join(h.dataDir, "audio", userID)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			h.log.Error("audio_mkdir_error", map[string]any{"error": err.Error()})
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to save audio"})
			return
		}

		safeID := filepath.Base(id)
		path := filepath.Join(dir, safeID+extFromMime(rec.MimeType))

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
		h.notify("💾 Ошибка сохранения записи в базу данных", map[string]any{"error": err.Error()})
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
