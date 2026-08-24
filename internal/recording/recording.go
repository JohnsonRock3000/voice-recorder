package recording

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Recording struct {
	ID            string `json:"id"`
	Title         string `json:"title"`
	Duration      int    `json:"duration"`
	MimeType      string `json:"mimeType"`
	HasAudio      bool   `json:"hasAudio"`
	AudioURL      string `json:"audioUrl,omitempty"`
	Text          string `json:"text"`
	Summary       string `json:"summary"`
	Source        string `json:"source"`
	CreatedAt     int64  `json:"createdAt"`
	TranscribedAt *int64 `json:"transcribedAt"`
	SummarizedAt  *int64 `json:"summarizedAt"`

	AudioPath string `json:"-"`
}

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool}
}

const selectColumns = `id, title, duration, mime_type, COALESCE(audio_path, ''), text, summary, source, created_at, transcribed_at, summarized_at`

type scanner interface {
	Scan(dest ...any) error
}

func msToTime(ms *int64) any {
	if ms == nil {
		return nil
	}
	return time.UnixMilli(*ms)
}

func scanRecording(row scanner) (*Recording, error) {
	var rec Recording
	var createdAt time.Time
	var transcribedAt, summarizedAt *time.Time

	err := row.Scan(
		&rec.ID, &rec.Title, &rec.Duration, &rec.MimeType, &rec.AudioPath,
		&rec.Text, &rec.Summary, &rec.Source,
		&createdAt, &transcribedAt, &summarizedAt,
	)
	if err != nil {
		return nil, err
	}

	rec.CreatedAt = createdAt.UnixMilli()

	if transcribedAt != nil {
		v := transcribedAt.UnixMilli()
		rec.TranscribedAt = &v
	}

	if summarizedAt != nil {
		v := summarizedAt.UnixMilli()
		rec.SummarizedAt = &v
	}

	rec.HasAudio = rec.AudioPath != ""

	return &rec, nil
}

func (r *Repository) List(ctx context.Context, userID string) ([]*Recording, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT `+selectColumns+`
		FROM recordings
		WHERE user_id = $1
		ORDER BY created_at DESC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []*Recording{}

	for rows.Next() {
		rec, err := scanRecording(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, rec)
	}

	return out, rows.Err()
}

func (r *Repository) Create(ctx context.Context, userID string, rec *Recording) error {
	var audioPath any
	if rec.AudioPath != "" {
		audioPath = rec.AudioPath
	}

	_, err := r.pool.Exec(ctx, `
		INSERT INTO recordings
			(id, user_id, title, duration, mime_type, audio_path, text, summary, source, created_at, transcribed_at, summarized_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
	`,
		rec.ID, userID, rec.Title, rec.Duration, rec.MimeType, audioPath,
		rec.Text, rec.Summary, rec.Source,
		time.UnixMilli(rec.CreatedAt),
		msToTime(rec.TranscribedAt),
		msToTime(rec.SummarizedAt),
	)

	return err
}

func (r *Repository) Update(ctx context.Context, userID, id string, rec *Recording) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE recordings
		SET title = $3, text = $4, summary = $5, transcribed_at = $6, summarized_at = $7
		WHERE id = $1 AND user_id = $2
	`,
		id, userID,
		rec.Title, rec.Text, rec.Summary,
		msToTime(rec.TranscribedAt),
		msToTime(rec.SummarizedAt),
	)

	return err
}

func (r *Repository) Delete(ctx context.Context, userID, id string) (string, error) {
	var audioPath *string

	err := r.pool.QueryRow(ctx, `
		DELETE FROM recordings
		WHERE id = $1 AND user_id = $2
		RETURNING audio_path
	`, id, userID).Scan(&audioPath)
	if err != nil {
		return "", err
	}

	if audioPath != nil {
		return *audioPath, nil
	}

	return "", nil
}

func (r *Repository) GetAudioPath(ctx context.Context, userID, id string) (string, error) {
	var audioPath *string

	err := r.pool.QueryRow(ctx, `
		SELECT audio_path
		FROM recordings
		WHERE id = $1 AND user_id = $2
	`, id, userID).Scan(&audioPath)
	if err != nil {
		return "", err
	}

	if audioPath != nil {
		return *audioPath, nil
	}

	return "", nil
}
