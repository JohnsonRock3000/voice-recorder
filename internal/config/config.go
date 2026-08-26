package config

import (
	"bufio"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Port             string
	YandexAPIKey     string
	YandexFolderID   string
	YandexTimeoutSec int `env:"YANDEX_TIMEOUT_SEC" envDefault:"600"`
	Language         string
	YandexBucketName string
	YandexAccessKey  string
	YandexSecretKey  string
	LLMModel         string
	Host             string

	PostgresHost     string
	PostgresUser     string
	PostgresPassword string
	PostgresDB       string
	JWTSecret        string
	JWTTTL           time.Duration
	DataDir          string

	TelegramBotToken string
	TelegramChatID   string
}

func Load() Config {
	loadDotEnv(".env")

	jwtTTLHours, _ := strconv.Atoi(getEnv("JWT_TTL_HOURS", "168")) // 7 дней

	return Config{
		Port:             getEnv("PORT", "8080"),
		YandexAPIKey:     os.Getenv("YANDEX_API_KEY"),
		YandexFolderID:   os.Getenv("YANDEX_FOLDER_ID"),
		YandexTimeoutSec: getEnvInt("YANDEX_TIMEOUT_SEC", 600),
		Language:         getEnv("TRANSCRIBE_LANGUAGE", "ru-RU"),
		YandexBucketName: os.Getenv("YANDEX_BUCKET_NAME"),
		YandexAccessKey:  os.Getenv("YANDEX_ACCESS_KEY"),
		YandexSecretKey:  os.Getenv("YANDEX_SECRET_KEY"),
		LLMModel:         getEnv("YANDEX_LLM_MODEL", "yandexgpt"),
		Host:             getEnv("HOST", "127.0.0.1"),

		PostgresHost:     getEnv("POSTGRES_HOST", "localhost"),
		PostgresUser:     os.Getenv("POSTGRES_USER"),
		PostgresPassword: os.Getenv("POSTGRES_PASSWORD"),
		PostgresDB:       os.Getenv("POSTGRES_DB"),
		JWTSecret:        getEnv("JWT_SECRET", "change_me_in_production_12345"),
		JWTTTL:           time.Duration(jwtTTLHours) * time.Hour,
		DataDir:          getEnv("DATA_DIR", "data"),

		TelegramBotToken: getEnv("TELEGRAM_BOT_TOKEN", ""),
		TelegramChatID:   getEnv("TELEGRAM_CHAT_ID", ""),
	}
}

func getEnv(key, defaultValue string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}

	return defaultValue
}

func getEnvInt(key string, defaultValue int) int {
	if value := os.Getenv(key); value != "" {
		if i, err := strconv.Atoi(value); err == nil {
			return i
		}
	}
	return defaultValue
}

func loadDotEnv(path string) {
	file, err := os.Open(path)
	if err != nil {
		return
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())

		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}

		parts := strings.SplitN(line, "=", 2)
		if len(parts) != 2 {
			continue
		}

		key := strings.TrimSpace(parts[0])
		value := strings.TrimSpace(parts[1])

		value = trimQuotes(value)

		if os.Getenv(key) == "" {
			os.Setenv(key, value)
		}
	}

	if err := scanner.Err(); err != nil {
		return
	}
}

func trimQuotes(value string) string {
	if len(value) >= 2 {
		if (value[0] == '"' && value[len(value)-1] == '"') ||
			(value[0] == '\'' && value[len(value)-1] == '\'') {
			return value[1 : len(value)-1]
		}
	}

	return value
}
