package yandex

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go/aws"
	"github.com/aws/aws-sdk-go/aws/credentials"
	"github.com/aws/aws-sdk-go/aws/session"
	"github.com/aws/aws-sdk-go/service/s3"
)

type Client struct {
	apiKey     string
	folderID   string
	language   string
	bucketName string
	accessKey  string
	secretKey  string
	httpClient *http.Client
	timeout    time.Duration
}

func New(apiKey, folderID, language, bucketName, accessKey, secretKey string, timeoutSec int) *Client {
	return &Client{
		apiKey:     apiKey,
		folderID:   folderID,
		language:   language,
		bucketName: bucketName,
		accessKey:  accessKey,
		secretKey:  secretKey,
		httpClient: &http.Client{Timeout: 30 * time.Second},
		timeout:    time.Duration(timeoutSec) * time.Second,
	}
}

type operationError struct {
	Message string `json:"message"`
}

type alternative struct {
	Text string `json:"text"`
}

type chunk struct {
	Text         string        `json:"text"`
	Alternatives []alternative `json:"alternatives"`
}

type recognitionResponse struct {
	Text   string  `json:"text"`
	Chunks []chunk `json:"chunks"`
}

type operation struct {
	ID       string              `json:"id"`
	Done     bool                `json:"done"`
	Error    *operationError     `json:"error"`
	Response recognitionResponse `json:"response"`
}

func (c *Client) Transcribe(ctx context.Context, audio []byte) (string, error) {
	if c.apiKey == "" || c.folderID == "" {
		return "", errors.New("YANDEX_API_KEY and YANDEX_FOLDER_ID are not configured")
	}

	if c.bucketName == "" || c.accessKey == "" || c.secretKey == "" {
		return "", errors.New("YANDEX_BUCKET_NAME, YANDEX_ACCESS_KEY, and YANDEX_SECRET_KEY are not configured")
	}

	objectKey := fmt.Sprintf("audio-%d.wav", time.Now().UnixNano())

	s3URL, err := c.uploadToS3(ctx, audio, objectKey)
	if err != nil {
		return "", fmt.Errorf("failed to upload audio: %w", err)
	}

	defer c.deleteFromS3(context.Background(), objectKey)

	operationID, err := c.startRecognition(ctx, s3URL)
	if err != nil {
		return "", fmt.Errorf("failed to start recognition: %w", err)
	}

	text, err := c.waitForResult(ctx, operationID)
	if err != nil {
		return "", fmt.Errorf("recognition failed: %w", err)
	}

	return text, nil
}

func (c *Client) uploadToS3(ctx context.Context, data []byte, key string) (string, error) {
	sess, err := session.NewSession(&aws.Config{
		Region:   aws.String("ru-central1"),
		Endpoint: aws.String("https://storage.yandexcloud.net"),
		Credentials: credentials.NewStaticCredentials(
			c.accessKey,
			c.secretKey,
			"",
		),
	})
	if err != nil {
		return "", err
	}

	svc := s3.New(sess)

	_, err = svc.PutObjectWithContext(ctx, &s3.PutObjectInput{
		Bucket: aws.String(c.bucketName),
		Key:    aws.String(key),
		Body:   bytes.NewReader(data),
	})
	if err != nil {
		return "", err
	}

	s3URL := fmt.Sprintf(
		"https://%s.storage.yandexcloud.net/%s",
		c.bucketName,
		key,
	)

	return s3URL, nil
}

func (c *Client) deleteFromS3(ctx context.Context, key string) {
	sess, err := session.NewSession(&aws.Config{
		Region:   aws.String("ru-central1"),
		Endpoint: aws.String("https://storage.yandexcloud.net"),
		Credentials: credentials.NewStaticCredentials(
			c.accessKey,
			c.secretKey,
			"",
		),
	})
	if err != nil {
		return
	}

	svc := s3.New(sess)

	_, _ = svc.DeleteObjectWithContext(ctx, &s3.DeleteObjectInput{
		Bucket: aws.String(c.bucketName),
		Key:    aws.String(key),
	})
}

func (c *Client) startRecognition(ctx context.Context, audioURL string) (string, error) {
	payload := map[string]any{
		"config": map[string]any{
			"specification": map[string]any{
				"languageCode":      c.language,
				"profanityFilter":   false,
				"model":             "general",
				"audioEncoding":     "LINEAR16_PCM",
				"sampleRateHertz":   16000,
				"audioChannelCount": 1,
			},
		},
		"audio": map[string]any{
			"uri": audioURL,
		},
	}

	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}

	endpoint := "https://transcribe.api.cloud.yandex.net/speech/stt/v2/longRunningRecognize"

	req, err := http.NewRequestWithContext(
		ctx,
		http.MethodPost,
		endpoint,
		bytes.NewReader(payloadBytes),
	)
	if err != nil {
		return "", err
	}

	req.Header.Set("Authorization", "Api-Key "+c.apiKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-folder-id", c.folderID)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("нет интернета или сервис Yandex недоступен: %w", err)
	}
	defer resp.Body.Close()

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", err
	}

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf(
			"yandex start request failed with status %d: %s",
			resp.StatusCode,
			truncate(string(bodyBytes), 300),
		)
	}

	var op operation

	if err := json.Unmarshal(bodyBytes, &op); err != nil {
		return "", err
	}

	if op.ID == "" {
		return "", errors.New("yandex did not return operation id")
	}

	if op.Error != nil {
		return "", errors.New(op.Error.Message)
	}

	return op.ID, nil
}

func (c *Client) waitForResult(ctx context.Context, operationID string) (string, error) {
	deadline := time.After(c.timeout)
	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return "", ctx.Err()

		case <-deadline:
			return "", errors.New("transcription timeout")

		case <-ticker.C:
			currentOperation, err := c.getOperation(ctx, operationID)
			if err != nil {
				if isTransient(err) {
					continue
				}
				return "", err
			}

			if currentOperation.Error != nil {
				return "", errors.New(currentOperation.Error.Message)
			}

			if currentOperation.Done {
				text := extractText(currentOperation.Response)
				if text == "" {
					return "", errors.New("yandex returned empty transcription")
				}

				return text, nil
			}
		}
	}
}

func isTransient(err error) bool {
	if err == nil {
		return false
	}

	message := err.Error()

	return strings.Contains(message, "DNS") ||
		strings.Contains(message, "server misbehaving") ||
		strings.Contains(message, "no such host") ||
		strings.Contains(message, "i/o timeout") ||
		strings.Contains(message, "Client.Timeout") ||
		strings.Contains(message, "context deadline exceeded") ||
		strings.Contains(message, "connection reset") ||
		strings.Contains(message, "EOF") ||
		strings.Contains(message, "temporary failure")
}

func (c *Client) getOperation(ctx context.Context, operationID string) (operation, error) {
	endpoint := "https://operation.api.cloud.yandex.net/operations/" +
		url.PathEscape(operationID)

	maxRetries := 3
	var lastErr error

	for attempt := 0; attempt < maxRetries; attempt++ {
		req, err := http.NewRequestWithContext(
			ctx,
			http.MethodGet,
			endpoint,
			nil,
		)
		if err != nil {
			return operation{}, err
		}

		req.Header.Set("Authorization", "Api-Key "+c.apiKey)

		resp, err := c.httpClient.Do(req)
		if err != nil {
			lastErr = err

			if isTransient(err) && attempt < maxRetries-1 {
				time.Sleep(time.Duration(attempt+1) * 2 * time.Second)
				continue
			}

			return operation{}, fmt.Errorf(
				"нет интернета или Yandex API недоступен: %w",
				err,
			)
		}

		bodyBytes, err := io.ReadAll(resp.Body)
		resp.Body.Close()

		if err != nil {
			return operation{}, err
		}

		if resp.StatusCode != http.StatusOK {
			return operation{}, fmt.Errorf(
				"yandex operation request failed with status %d: %s",
				resp.StatusCode,
				truncate(string(bodyBytes), 300),
			)
		}

		var op operation

		if err := json.Unmarshal(bodyBytes, &op); err != nil {
			return operation{}, err
		}

		return op, nil
	}

	return operation{}, lastErr
}

func extractText(response recognitionResponse) string {
	if response.Text != "" {
		return response.Text
	}

	var parts []string

	for _, chunk := range response.Chunks {
		if chunk.Text != "" {
			parts = append(parts, chunk.Text)
			continue
		}

		if len(chunk.Alternatives) > 0 {
			parts = append(parts, chunk.Alternatives[0].Text)
		}
	}

	return joinParts(parts)
}

func joinParts(parts []string) string {
	result := ""
	for i, part := range parts {
		if i == 0 {
			result = part
		} else {
			if len(result) > 0 && result[len(result)-1] != ' ' &&
				len(part) > 0 && part[0] != ' ' {
				result += " "
			}
			result += part
		}
	}
	return result
}

func truncate(value string, max int) string {
	if len(value) <= max {
		return value
	}

	return value[:max] + "..."
}
