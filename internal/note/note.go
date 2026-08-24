package note

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Note struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Theme       string `json:"theme"`
	Description string `json:"description"`
	Content     string `json:"content"`
	CreatedAt   int64  `json:"createdAt"`
	UpdatedAt   int64  `json:"updatedAt"`
}

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool}
}

const selectColumns = `id, title, theme, description, content, created_at, updated_at`

type scanner interface {
	Scan(dest ...any) error
}

func scanNote(row scanner) (*Note, error) {
	var n Note
	var createdAt, updatedAt time.Time

	err := row.Scan(
		&n.ID, &n.Title, &n.Theme, &n.Description, &n.Content,
		&createdAt, &updatedAt,
	)
	if err != nil {
		return nil, err
	}

	n.CreatedAt = createdAt.UnixMilli()
	n.UpdatedAt = updatedAt.UnixMilli()

	return &n, nil
}

func (r *Repository) List(ctx context.Context, userID string) ([]*Note, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT `+selectColumns+`
		FROM notes
		WHERE user_id = $1
		ORDER BY created_at DESC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []*Note{}

	for rows.Next() {
		n, err := scanNote(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, n)
	}

	return out, rows.Err()
}

func (r *Repository) Create(ctx context.Context, userID string, n *Note) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO notes (id, user_id, title, theme, description, content, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
	`,
		n.ID, userID, n.Title, n.Theme, n.Description, n.Content,
		time.UnixMilli(n.CreatedAt), time.UnixMilli(n.UpdatedAt),
	)

	return err
}

func (r *Repository) Update(ctx context.Context, userID, id string, n *Note) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE notes
		SET title = $3, theme = $4, description = $5, content = $6, updated_at = $7
		WHERE id = $1 AND user_id = $2
	`,
		id, userID,
		n.Title, n.Theme, n.Description, n.Content,
		time.UnixMilli(n.UpdatedAt),
	)

	return err
}

func (r *Repository) Delete(ctx context.Context, userID, id string) error {
	_, err := r.pool.Exec(ctx, `
		DELETE FROM notes
		WHERE id = $1 AND user_id = $2
	`, id, userID)

	return err
}
