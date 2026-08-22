package logger

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type Logger struct {
	mu   sync.Mutex
	dir  string
	file *os.File
}

func New(root string) (*Logger, error) {
	if err := os.MkdirAll(root, 0o755); err != nil {
		return nil, err
	}

	launchID := time.Now().Format("2006-01-02_15-04-05")
	path := filepath.Join(root, launchID+".log")

	file, err := os.OpenFile(
		path,
		os.O_CREATE|os.O_WRONLY|os.O_APPEND,
		0o644,
	)
	if err != nil {
		return nil, err
	}

	logger := &Logger{
		dir:  root,
		file: file,
	}

	logger.Info("logger_started", map[string]any{
		"log_file": path,
	})

	return logger, nil
}

func (l *Logger) Close() {
	l.mu.Lock()
	defer l.mu.Unlock()

	if l.file != nil {
		l.file.Close()
	}
}

func (l *Logger) Debug(message string, fields map[string]any) {
	l.write("debug", message, fields)
}

func (l *Logger) Info(message string, fields map[string]any) {
	l.write("info", message, fields)
}

func (l *Logger) Warn(message string, fields map[string]any) {
	l.write("warn", message, fields)
}

func (l *Logger) Error(message string, fields map[string]any) {
	l.write("error", message, fields)
}

func (l *Logger) write(level string, message string, fields map[string]any) {
	line := formatLine(level, message, fields)

	l.mu.Lock()

	if l.file != nil {
		l.file.WriteString(line + "\n")
	}

	l.mu.Unlock()

	fmt.Println(line)
}

func formatLine(level string, message string, fields map[string]any) string {
	timestamp := time.Now().Format(time.RFC3339)

	if len(fields) == 0 {
		return fmt.Sprintf(
			"[%s] [%s] %s",
			timestamp,
			strings.ToUpper(level),
			message,
		)
	}

	fieldsJSON, err := json.Marshal(fields)
	if err != nil {
		return fmt.Sprintf(
			"[%s] [%s] %s",
			timestamp,
			strings.ToUpper(level),
			message,
		)
	}

	return fmt.Sprintf(
		"[%s] [%s] %s %s",
		timestamp,
		strings.ToUpper(level),
		message,
		string(fieldsJSON),
	)
}
