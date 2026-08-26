package llm

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"voice-recorder/internal/logger"
)

const chunkLimit = 6000

type Client struct {
	apiKey     string
	folderID   string
	model      string
	logger     *logger.Logger
	httpClient *http.Client
}

func New(apiKey, folderID, model string, log *logger.Logger) *Client {
	if model == "" {
		model = "yandexgpt"
	}

	return &Client{
		apiKey:   apiKey,
		folderID: folderID,
		model:    model,
		logger:   log,
		httpClient: &http.Client{
			Timeout: 120 * time.Second,
		},
	}
}

type Message struct {
	Role string `json:"role"`
	Text string `json:"text"`
}

type completionOptions struct {
	Stream      bool    `json:"stream"`
	Temperature float64 `json:"temperature"`
	MaxTokens   string  `json:"maxTokens"`
}

type completionRequest struct {
	ModelUri          string            `json:"modelUri"`
	CompletionOptions completionOptions `json:"completionOptions"`
	Messages          []Message         `json:"messages"`
}

type completionResponse struct {
	Result struct {
		Alternatives []struct {
			Message Message `json:"message"`
		} `json:"alternatives"`
	} `json:"result"`
}

const systemClean = `Ты — профессиональный редактор. Тебе передают текст, автоматически распознанный из русской речи. В нём есть ошибки, отсутствует пунктуация, есть слова-паразиты.
Твоя задача: вернуть тот же текст, но очищенный: расставь пунктуацию и заглавные буквы, убери слова-паразиты и повторы, исправь очевидные ошибки распознавания по смыслу, разбей на абзацы.
Сохрани весь смысл, факты и детали. Не добавляй ничего от себя. Верни только текст, без комментариев.`

func summarizeSystem(detail string) string {
	switch detail {
	case "brief":
		return "Ты — аналитик. Составь краткий конспект текста: 5–7 ключевых тезисов списком в markdown. Пиши на русском."

	case "medium":
		return "Ты — аналитик. Составь структурированный конспект текста на русском в markdown: основные разделы (##), ключевые пункты списками, выводы. Средняя детализация."

	default:
		return `Ты — аналитик. Составь максимально полный и структурированный конспект текста на русском языке в формате markdown.
Требования:
- заголовки (##) и подзаголовки (###), отражающие структуру темы;
- группируй связанные идеи в логические блоки;
- отражай логические связи и последовательность;
- включи все важные факты, определения, термины, цифры и выводы;
- если есть задачи, действия или планы — отдельный блок;
- в конце — блок «Выводы».
Не опускай важные детали. Пиши на русском.`
	}
}

func mergeSystem(detail string) string {
	return "Тебе передают конспекты отдельных частей одного текста, разделённые линией ---. Объедини их в единый связный структурированный конспект на русском в markdown: убери повторы, выстрой логичный порядок и связи, сохрани максимальную полноту. Уровень детализации: " + detail + "."
}

func (c *Client) complete(ctx context.Context, system string, user string, temperature float64, maxTokens string) (string, error) {
	payload := completionRequest{
		ModelUri: fmt.Sprintf("gpt://%s/%s/latest", c.folderID, c.model),
		CompletionOptions: completionOptions{
			Stream:      false,
			Temperature: temperature,
			MaxTokens:   maxTokens,
		},
		Messages: []Message{
			{Role: "system", Text: system},
			{Role: "user", Text: user},
		},
	}

	body, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}

	req, err := http.NewRequestWithContext(
		ctx,
		http.MethodPost,
		"https://llm.api.cloud.yandex.net/foundationModels/v1/completion",
		bytes.NewReader(body),
	)
	if err != nil {
		return "", err
	}

	req.Header.Set("Authorization", "Api-Key "+c.apiKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", errors.New("нет интернета или сервис YandexGPT недоступен")
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", err
	}

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf(
			"YandexGPT: %s",
			friendlyError(resp.StatusCode, raw),
		)
	}

	var parsed completionResponse

	if err := json.Unmarshal(raw, &parsed); err != nil {
		return "", err
	}

	if len(parsed.Result.Alternatives) == 0 ||
		parsed.Result.Alternatives[0].Message.Text == "" {
		return "", errors.New("YandexGPT вернул пустой ответ")
	}

	return strings.TrimSpace(parsed.Result.Alternatives[0].Message.Text), nil
}

func friendlyError(status int, raw []byte) string {
	details := truncate(string(raw), 200)

	switch status {
	case http.StatusForbidden:
		return "доступ запрещён — выдай сервисному аккаунту роль ai.editor. " + details
	case http.StatusUnauthorized:
		return "неверный API-ключ. " + details
	case http.StatusTooManyRequests:
		return "превышен лимит запросов, попробуй позже. " + details
	default:
		return fmt.Sprintf("ошибка %d: %s", status, details)
	}
}

func splitChunks(text string, limit int) []string {
	runes := []rune(text)

	if len(runes) <= limit {
		return []string{text}
	}

	var chunks []string

	start := 0

	for start < len(runes) {
		end := start + limit

		if end >= len(runes) {
			chunks = append(chunks, string(runes[start:]))
			break
		}

		boundary := -1

		for i := end; i > start+limit/2; i-- {
			current := runes[i]
			previous := runes[i-1]

			if current == '\n' ||
				(current == ' ' && (previous == '.' || previous == '!' || previous == '?')) {
				boundary = i + 1
				break
			}
		}

		if boundary == -1 {
			boundary = end
		}

		chunks = append(chunks, string(runes[start:boundary]))
		start = boundary
	}

	return chunks
}

func (c *Client) Clean(ctx context.Context, text string) (string, error) {
	chunks := splitChunks(text, chunkLimit)

	cleanedParts := make([]string, 0, len(chunks))

	for i, chunk := range chunks {
		cleaned, err := c.complete(ctx, systemClean, chunk, 0.2, "4000")
		if err != nil {
			return "", fmt.Errorf("очистка текста (часть %d/%d): %w", i+1, len(chunks), err)
		}

		if c.logger != nil {
			c.logger.Info("llm_clean_chunk", map[string]any{
				"part":   i + 1,
				"total":  len(chunks),
				"length": len([]rune(cleaned)),
			})
		}

		cleanedParts = append(cleanedParts, cleaned)
	}

	return strings.Join(cleanedParts, "\n\n"), nil
}

func (c *Client) Summarize(
	ctx context.Context,
	text string,
	detail string,
	onProgress func(stage string, progress int),
) (string, string, error) {
	if c.apiKey == "" || c.folderID == "" {
		return "", "", errors.New(
			"YandexGPT не настроен: проверь YANDEX_API_KEY и YANDEX_FOLDER_ID в .env",
		)
	}

	report := func(stage string, progress int) {
		if progress > 100 {
			progress = 100
		}
		if onProgress != nil {
			onProgress(stage, progress)
		}
	}

	chunks := splitChunks(text, chunkLimit)
	totalSteps := len(chunks)*3 - 1
	if totalSteps < 1 {
		totalSteps = 1
	}

	cleanedParts := make([]string, 0, len(chunks))
	notesParts := make([]string, 0, len(chunks))

	for i, chunk := range chunks {
		report(
			fmt.Sprintf("Очистка текста: часть %d/%d", i+1, len(chunks)),
			(i*100)/totalSteps,
		)

		cleaned, err := c.complete(ctx, systemClean, chunk, 0.2, "4000")
		if err != nil {
			return "", "", fmt.Errorf(
				"очистка текста (часть %d/%d): %w",
				i+1, len(chunks), err,
			)
		}

		if c.logger != nil {
			c.logger.Info("llm_clean_chunk", map[string]any{
				"part":   i + 1,
				"total":  len(chunks),
				"length": len([]rune(cleaned)),
			})
		}

		cleanedParts = append(cleanedParts, cleaned)
	}

	for i, chunk := range chunks {
		report(
			fmt.Sprintf("Создание конспекта: часть %d/%d", i+1, len(chunks)),
			((len(chunks)+i)*100)/totalSteps,
		)

		notes, err := c.complete(ctx, summarizeSystem(detail), chunk, 0.3, "4000")
		if err != nil {
			return "", "", fmt.Errorf(
				"конспект фрагмента (часть %d/%d): %w",
				i+1, len(chunks), err,
			)
		}

		if c.logger != nil {
			c.logger.Info("llm_summary_chunk", map[string]any{
				"part":  i + 1,
				"total": len(chunks),
			})
		}

		notesParts = append(notesParts, notes)
	}

	cleanedText := strings.Join(cleanedParts, "\n\n")

	mergeStep := 0
	for len(notesParts) > 1 {
		var next []string

		for i := 0; i < len(notesParts); i += 2 {
			mergeStep++
			report(
				"Объединение конспекта",
				((len(chunks)*2+mergeStep)*100)/totalSteps,
			)

			if i+1 < len(notesParts) {
				merged, err := c.complete(
					ctx,
					mergeSystem(detail),
					notesParts[i]+"\n\n---\n\n"+notesParts[i+1],
					0.3,
					"4000",
				)
				if err != nil {
					return "", "", fmt.Errorf("объединение конспекта: %w", err)
				}

				if c.logger != nil {
					c.logger.Info("llm_merge", map[string]any{
						"parts": 2,
					})
				}

				next = append(next, merged)
			} else {
				next = append(next, notesParts[i])
			}
		}

		notesParts = next
	}

	summary := ""
	if len(notesParts) > 0 {
		summary = notesParts[0]
	}

	return cleanedText, summary, nil
}

func truncate(value string, max int) string {
	if len(value) <= max {
		return value
	}

	return value[:max] + "..."
}
