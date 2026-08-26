package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"voice-recorder/internal/auth"
	"voice-recorder/internal/config"
	"voice-recorder/internal/db"
	"voice-recorder/internal/llm"
	"voice-recorder/internal/logger"
	"voice-recorder/internal/note"
	"voice-recorder/internal/ratelimit"
	"voice-recorder/internal/recording"
	"voice-recorder/internal/telegram"
	"voice-recorder/internal/user"
	"voice-recorder/internal/wallet"
	"voice-recorder/internal/yandex"
)

type statusRecorder struct {
	http.ResponseWriter
	statusCode int
}

var tgBot *telegram.Bot

func (sr *statusRecorder) WriteHeader(code int) {
	sr.statusCode = code
	sr.ResponseWriter.WriteHeader(code)
}

func loggingMiddleware(next http.Handler, appLogger *logger.Logger) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/logs" {
			next.ServeHTTP(w, r)
			return
		}

		start := time.Now()
		recorder := &statusRecorder{
			ResponseWriter: w,
			statusCode:     http.StatusOK,
		}

		next.ServeHTTP(recorder, r)

		duration := time.Since(start).String()

		fields := map[string]any{
			"method":   r.Method,
			"path":     r.URL.Path,
			"status":   recorder.statusCode,
			"duration": duration,
			"remote":   r.RemoteAddr,
		}

		if recorder.statusCode >= http.StatusInternalServerError {
			appLogger.Error("http_request", fields)
		} else {
			appLogger.Info("http_request", fields)
		}
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(payload)
}

var tgTitles = map[string]string{
	"upload_error":           "📤 Не удалось загрузить аудиофайл с компьютера",
	"recording_save_error":   "🎙 Не удалось сохранить запись на сервер",
	"load_recordings_error":  "📋 Не удалось загрузить список записей",
	"recording_rename_error": "✏️ Не удалось переименовать запись",
	"recording_delete_error": "🗑 Не удалось удалить запись",
	"transcription_error":    "🎧 Ошибка распознавания речи (Yandex)",
	"summary_error":          "📝 Ошибка создания конспекта (YandexGPT)",
	"text_edited_error":      "✏️ Не удалось сохранить текст",
	"summary_edited_error":   "✏️ Не удалось сохранить конспект",
	"transcription_done":     "✅ Текст распознан",
	"summary_done":           "📝 Конспект готов",
}

func notifyTelegram(tgBot *telegram.Bot, appLogger *logger.Logger, message string, ctx map[string]any) {
	if tgBot == nil {
		return
	}

	title := tgTitles[message]
	if title == "" {
		title = "⚠️ Ошибка: " + message
	}

	go func() {
		if err := tgBot.SendError("ERROR", title, ctx); err != nil {
			appLogger.Warn("telegram_send_failed", map[string]any{"error": err.Error()})
		}
	}()
}

func notifyTelegramInfo(tgBot *telegram.Bot, appLogger *logger.Logger, message string, ctx map[string]any) {
	if tgBot == nil {
		return
	}

	title := tgTitles[message]
	if title == "" {
		title = message
	}

	go func() {
		if err := tgBot.SendInfo(title, ctx); err != nil {
			appLogger.Warn("telegram_send_failed", map[string]any{"error": err.Error()})
		}
	}()
}

func healthHandler(appLogger *logger.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		appLogger.Debug("health_check", map[string]any{
			"path": r.URL.Path,
		})

		writeJSON(w, http.StatusOK, map[string]string{
			"status":  "ok",
			"service": "voice-recorder",
		})
	}
}

type clientLogRequest struct {
	Level   string         `json:"level"`
	Message string         `json:"message"`
	Context map[string]any `json:"context"`
}

func logsHandler(appLogger *logger.Logger, tgBot *telegram.Bot) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{
				"error": "method not allowed",
			})
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
		defer r.Body.Close()

		var request clientLogRequest

		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			appLogger.Warn("client_log_invalid", map[string]any{
				"error": err.Error(),
			})

			writeJSON(w, http.StatusBadRequest, map[string]string{
				"error": "invalid log payload",
			})
			return
		}

		if request.Message == "" {
			request.Message = "client_event"
		}

		switch request.Level {
		case "debug":
			appLogger.Debug(request.Message, request.Context)
		case "warn":
			appLogger.Warn(request.Message, request.Context)
		case "error":
			appLogger.Error(request.Message, request.Context)
			notifyTelegram(tgBot, appLogger, request.Message, request.Context)
		default:
			appLogger.Info(request.Message, request.Context)
		}

		writeJSON(w, http.StatusOK, map[string]string{
			"status": "logged",
		})
	}
}

func transcribeHandler(appLogger *logger.Logger, yandexClient *yandex.Client, llmClient *llm.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{
				"error": "method not allowed",
			})
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 100<<20)

		if err := r.ParseMultipartForm(100 << 20); err != nil {
			appLogger.Error("transcribe_parse_error", map[string]any{
				"error": err.Error(),
			})

			writeJSON(w, http.StatusBadRequest, map[string]string{
				"error": "too large request or invalid multipart form",
			})
			return
		}

		file, header, err := r.FormFile("file")
		if err != nil {
			appLogger.Error("transcribe_file_missing", map[string]any{
				"error": err.Error(),
			})

			writeJSON(w, http.StatusBadRequest, map[string]string{
				"error": "file is required",
			})
			return
		}
		defer file.Close()

		audio, err := io.ReadAll(file)
		if err != nil {
			appLogger.Error("transcribe_read_error", map[string]any{
				"error": err.Error(),
			})

			writeJSON(w, http.StatusInternalServerError, map[string]string{
				"error": "failed to read audio file",
			})
			return
		}

		if !isValidAudioHeader(audio) {
			appLogger.Warn("transcribe_invalid_audio", map[string]any{
				"file": header.Filename,
			})
			writeJSON(w, http.StatusBadRequest, map[string]string{
				"error": "invalid audio file format",
			})
			return
		}

		appLogger.Info("transcription_started", map[string]any{
			"file": header.Filename,
			"size": len(audio),
		})

		ctx, cancel := context.WithTimeout(r.Context(), 10*time.Minute)
		defer cancel()

		text, err := yandexClient.Transcribe(ctx, audio)
		if err != nil {
			appLogger.Error("transcription_failed", map[string]any{
				"error": err.Error(),
			})

			writeJSON(w, http.StatusBadGateway, map[string]string{
				"error": "transcription failed: " + err.Error(),
			})
			return
		}

		appLogger.Info("transcription_success", map[string]any{
			"file":       header.Filename,
			"textLength": len(text),
		})

		notifyTelegramInfo(tgBot, appLogger, "transcription_done", map[string]any{
			"file":       header.Filename,
			"textLength": len(text),
		})

		cleaned, cleanErr := llmClient.Clean(ctx, text)
		if cleanErr != nil {
			appLogger.Warn("transcribe_clean_failed", map[string]any{
				"error": cleanErr.Error(),
			})
		} else {
			text = cleaned
		}

		writeJSON(w, http.StatusOK, map[string]string{
			"text": text,
		})
	}
}

type summarizeRequest struct {
	Text   string `json:"text"`
	Detail string `json:"detail"`
}

type SummarizeOperation struct {
	ID       string           `json:"id"`
	Status   string           `json:"status"`
	Progress int              `json:"progress"`
	Stage    string           `json:"stage"`
	Result   *SummarizeResult `json:"result,omitempty"`
	Error    string           `json:"error,omitempty"`
}

type SummarizeResult struct {
	Cleaned string `json:"cleaned"`
	Summary string `json:"summary"`
}

var summarizeOperations = make(map[string]*SummarizeOperation)
var summarizeOpsMutex sync.RWMutex

func summarizeStreamHandler(appLogger *logger.Logger, llmClient *llm.Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{
				"error": "method not allowed",
			})
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 20<<20)
		defer r.Body.Close()

		var request summarizeRequest

		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{
				"error": "invalid summarize payload",
			})
			return
		}

		if strings.TrimSpace(request.Text) == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{
				"error": "пустой текст для конспекта",
			})
			return
		}

		operationID := fmt.Sprintf("op-%d", time.Now().UnixNano())

		summarizeOpsMutex.Lock()
		summarizeOperations[operationID] = &SummarizeOperation{
			ID:       operationID,
			Status:   "processing",
			Progress: 0,
			Stage:    "Начало обработки...",
		}
		summarizeOpsMutex.Unlock()

		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
			defer cancel()

			cleaned, summary, err := llmClient.Summarize(
				ctx,
				request.Text,
				request.Detail,
				func(stage string, progress int) {
					summarizeOpsMutex.Lock()
					if op, ok := summarizeOperations[operationID]; ok {
						op.Stage = stage
						op.Progress = progress
					}
					summarizeOpsMutex.Unlock()
				},
			)

			summarizeOpsMutex.Lock()
			op := summarizeOperations[operationID]

			if err != nil {
				op.Status = "error"
				op.Error = err.Error()
				appLogger.Error("summarize_failed", map[string]any{
					"operationId": operationID,
					"error":       err.Error(),
				})
			} else {
				op.Status = "done"
				op.Progress = 100
				op.Stage = "Готово"
				op.Result = &SummarizeResult{
					Cleaned: cleaned,
					Summary: summary,
				}
				appLogger.Info("summarize_success", map[string]any{
					"operationId":   operationID,
					"cleanedLength": len([]rune(cleaned)),
					"summaryLength": len([]rune(summary)),
				})

				notifyTelegramInfo(tgBot, appLogger, "summary_done", map[string]any{
					"operationId":   operationID,
					"summaryLength": len([]rune(summary)),
				})
			}
			summarizeOpsMutex.Unlock()
		}()

		writeJSON(w, http.StatusAccepted, map[string]string{
			"operationId": operationID,
		})
	}
}

func summarizeStatusHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		operationID := r.URL.Query().Get("id")

		if operationID == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{
				"error": "operation id is required",
			})
			return
		}

		summarizeOpsMutex.RLock()
		op, exists := summarizeOperations[operationID]
		summarizeOpsMutex.RUnlock()

		if !exists {
			writeJSON(w, http.StatusNotFound, map[string]string{
				"error": "operation not found",
			})
			return
		}

		summarizeOpsMutex.RLock()
		response := map[string]any{
			"status":   op.Status,
			"progress": op.Progress,
			"stage":    op.Stage,
		}

		if op.Result != nil {
			response["result"] = op.Result
		}

		if op.Error != "" {
			response["error"] = op.Error
		}
		summarizeOpsMutex.RUnlock()

		if response["status"] == "done" || response["error"] != nil {
			go func(id string) {
				time.Sleep(60 * time.Second)
				summarizeOpsMutex.Lock()
				delete(summarizeOperations, id)
				summarizeOpsMutex.Unlock()
			}(operationID)
		}

		writeJSON(w, http.StatusOK, response)
	}
}

func main() {
	cfg := config.Load()

	if cfg.JWTSecret == "" {
		panic("JWT_SECRET must be set in .env")
	}

	appLogger, err := logger.New("logs")
	if err != nil {
		panic(err)
	}
	defer appLogger.Close()

	// Подключение к БД
	connString := fmt.Sprintf(
		"postgres://%s:%s@%s:5432/%s?sslmode=disable",
		cfg.PostgresUser,
		cfg.PostgresPassword,
		cfg.PostgresHost,
		cfg.PostgresDB,
	)

	database, err := db.New(context.Background(), connString)
	if err != nil {
		appLogger.Error("db_connection_error", map[string]any{
			"error": err.Error(),
		})
		return
	}
	defer database.Close()

	appLogger.Info("db_connected", map[string]any{
		"host": cfg.PostgresHost,
	})

	if cfg.TelegramBotToken != "" && cfg.TelegramChatID != "" {
		tgBot = telegram.New(cfg.TelegramBotToken, cfg.TelegramChatID)
		appLogger.Info("telegram_enabled", map[string]any{})
	}

	// Инициализация auth
	authService := auth.New(cfg.JWTSecret, cfg.JWTTTL)
	userRepo := user.NewRepository(database.Pool())
	authH := newAuthHandler(authService, userRepo, appLogger)
	authMiddleware := auth.Middleware(authService, appLogger)

	recRepo := recording.NewRepository(database.Pool())
	recH := newRecordingsHandler(recRepo, appLogger, cfg.DataDir, tgBot)

	noteRepo := note.NewRepository(database.Pool())
	noteH := newNotesHandler(noteRepo, appLogger)

	walletRepo := wallet.NewRepository(database.Pool())
	walletH := newWalletHandler(walletRepo, appLogger)

	if cfg.YandexAPIKey == "" || cfg.YandexFolderID == "" {
		appLogger.Warn("yandex_config_missing", map[string]any{
			"message": "set YANDEX_API_KEY and YANDEX_FOLDER_ID in .env",
		})
	}

	yandexClient := yandex.New(
		cfg.YandexAPIKey,
		cfg.YandexFolderID,
		cfg.Language,
		cfg.YandexBucketName,
		cfg.YandexAccessKey,
		cfg.YandexSecretKey,
		cfg.YandexTimeoutSec,
	)

	llmClient := llm.New(
		cfg.YandexAPIKey,
		cfg.YandexFolderID,
		cfg.LLMModel,
		appLogger,
	)

	mux := http.NewServeMux()

	mux.HandleFunc("/api/health", healthHandler(appLogger))
	mux.HandleFunc("/api/logs", logsHandler(appLogger, tgBot))
	mux.HandleFunc("/api/transcribe", transcribeHandler(appLogger, yandexClient, llmClient))
	mux.HandleFunc("/api/summarize", summarizeStreamHandler(appLogger, llmClient))
	mux.HandleFunc("/api/summarize-status", summarizeStatusHandler())

	authLimiter := ratelimit.New(5, 1*time.Minute)
	rateLimitMw := ratelimit.Middleware(authLimiter)

	mux.Handle("/api/auth/register", rateLimitMw(http.HandlerFunc(authH.register)))
	mux.Handle("/api/auth/login", rateLimitMw(http.HandlerFunc(authH.login)))

	mux.Handle("/api/recordings", authMiddleware(http.HandlerFunc(recH.route)))
	mux.Handle("/api/recordings/", authMiddleware(http.HandlerFunc(recH.routeSub)))
	mux.Handle("/api/notes", authMiddleware(http.HandlerFunc(noteH.route)))
	mux.Handle("/api/notes/", authMiddleware(http.HandlerFunc(noteH.routeSub)))
	mux.Handle("/api/wallet", authMiddleware(http.HandlerFunc(walletH.route)))
	mux.Handle("/api/wallet/", authMiddleware(http.HandlerFunc(walletH.routeSub)))

	fileServer := http.FileServer(http.Dir("web"))
	mux.Handle("/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")
		w.Header().Set("Pragma", "no-cache")
		w.Header().Set("Expires", "0")
		fileServer.ServeHTTP(w, r)
	}))
	handler := loggingMiddleware(mux, appLogger)

	addr := cfg.Host + ":" + cfg.Port

	appLogger.Info("server_start", map[string]any{
		"addr":          addr,
		"language":      cfg.Language,
		"llmModel":      cfg.LLMModel,
		"yandexEnabled": cfg.YandexAPIKey != "" && cfg.YandexFolderID != "",
	})

	if err := http.ListenAndServe(addr, handler); err != nil {
		appLogger.Error("server_failed", map[string]any{
			"error": err.Error(),
		})
		os.Exit(1)
	}
}
