package telegram

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"time"
)

type Bot struct {
	token  string
	chatID string
	client *http.Client
}

func New(token, chatID string) *Bot {
	return &Bot{
		token:  token,
		chatID: chatID,
		client: &http.Client{
			Timeout: 10 * time.Second,
			Transport: &http.Transport{
				Proxy: http.ProxyFromEnvironment,
			},
		},
	}
}

func (b *Bot) SendError(level, message string, context map[string]any) error {
	return b.send(level, message, context)
}

func (b *Bot) SendInfo(message string, context map[string]any) error {
	return b.send("INFO", message, context)
}

func (b *Bot) send(level, message string, context map[string]any) error {
	if b.token == "" || b.chatID == "" {
		return nil
	}

	var text string
	if level == "INFO" {
		text = fmt.Sprintf("✨ *%s*\n\n*Детали:*\n", message)
	} else {
		text = fmt.Sprintf("🚨 *Ошибка %s*\n\n*%s*\n\n*Контекст:*\n", level, message)
	}

	for k, v := range context {
		text += fmt.Sprintf("• %s: %v\n", k, v)
	}

	text += fmt.Sprintf("\n*Время:* %s", time.Now().Format("2006-01-02 15:04:05"))

	payload := map[string]string{
		"chat_id":    b.chatID,
		"text":       text,
		"parse_mode": "Markdown",
	}

	body, _ := json.Marshal(payload)

	resp, err := b.client.Post(
		fmt.Sprintf("https://api.telegram.org/bot%s/sendMessage", b.token),
		"application/json",
		bytes.NewReader(body),
	)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("telegram api: %d", resp.StatusCode)
	}

	return nil
}
