package wallet

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Account struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Type      string `json:"type"`
	Color     string `json:"color"`
	CreatedAt int64  `json:"createdAt"`
}

type Transaction struct {
	ID          string  `json:"id"`
	AccountID   *string `json:"accountId"`
	ToAccountID *string `json:"toAccountId"`
	Type        string  `json:"type"`
	Amount      float64 `json:"amount"`
	Category    string  `json:"category"`
	Note        string  `json:"note"`
	Date        string  `json:"date"`
	IsStart     bool    `json:"isStart"`
	CreatedAt   int64   `json:"createdAt"`
}

type Data struct {
	Accounts     []*Account     `json:"accounts"`
	Transactions []*Transaction `json:"transactions"`
}

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool}
}

func (r *Repository) GetData(ctx context.Context, userID string) (*Data, error) {
	accounts, err := r.Accounts(ctx, userID)
	if err != nil {
		return nil, err
	}

	transactions, err := r.Transactions(ctx, userID)
	if err != nil {
		return nil, err
	}

	return &Data{Accounts: accounts, Transactions: transactions}, nil
}

func (r *Repository) Accounts(ctx context.Context, userID string) ([]*Account, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, name, type, color, created_at
		FROM wallet_accounts
		WHERE user_id = $1
		ORDER BY created_at ASC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []*Account{}

	for rows.Next() {
		var a Account
		var createdAt time.Time

		if err := rows.Scan(&a.ID, &a.Name, &a.Type, &a.Color, &createdAt); err != nil {
			return nil, err
		}

		a.CreatedAt = createdAt.UnixMilli()
		out = append(out, &a)
	}

	return out, rows.Err()
}

func (r *Repository) CreateAccount(ctx context.Context, userID string, a *Account) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO wallet_accounts (id, user_id, name, type, color, created_at)
		VALUES ($1, $2, $3, $4, $5, $6)
	`, a.ID, userID, a.Name, a.Type, a.Color, time.UnixMilli(a.CreatedAt))

	return err
}

func (r *Repository) UpdateAccount(ctx context.Context, userID, id string, a *Account) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE wallet_accounts
		SET name = $3, type = $4, color = $5
		WHERE id = $1 AND user_id = $2
	`, id, userID, a.Name, a.Type, a.Color)

	return err
}

func (r *Repository) DeleteAccount(ctx context.Context, userID, id string) error {
	_, err := r.pool.Exec(ctx, `
		DELETE FROM wallet_accounts
		WHERE id = $1 AND user_id = $2
	`, id, userID)

	return err
}

func (r *Repository) Transactions(ctx context.Context, userID string) ([]*Transaction, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, account_id, to_account_id, type, amount, category, note, date, is_start, created_at
		FROM wallet_transactions
		WHERE user_id = $1
		ORDER BY date DESC, created_at DESC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []*Transaction{}

	for rows.Next() {
		var t Transaction
		var date, createdAt time.Time

		err := rows.Scan(
			&t.ID, &t.AccountID, &t.ToAccountID, &t.Type, &t.Amount,
			&t.Category, &t.Note, &date, &t.IsStart, &createdAt,
		)
		if err != nil {
			return nil, err
		}

		t.Date = date.Format("2006-01-02")
		t.CreatedAt = createdAt.UnixMilli()
		out = append(out, &t)
	}

	return out, rows.Err()
}

func parseDate(s string) time.Time {
	t, err := time.Parse("2006-01-02", s)
	if err != nil {
		return time.Now()
	}

	return t
}

func (r *Repository) CreateTransaction(ctx context.Context, userID string, t *Transaction) error {
	_, err := r.pool.Exec(ctx, `
		INSERT INTO wallet_transactions
			(id, user_id, account_id, to_account_id, type, amount, category, note, date, is_start, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
	`,
		t.ID, userID, t.AccountID, t.ToAccountID, t.Type, t.Amount,
		t.Category, t.Note, parseDate(t.Date), t.IsStart, time.UnixMilli(t.CreatedAt),
	)

	return err
}

func (r *Repository) UpdateTransaction(ctx context.Context, userID, id string, t *Transaction) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE wallet_transactions
		SET account_id = $3, to_account_id = $4, type = $5, amount = $6,
			category = $7, note = $8, date = $9, is_start = $10
		WHERE id = $1 AND user_id = $2
	`,
		id, userID,
		t.AccountID, t.ToAccountID, t.Type, t.Amount,
		t.Category, t.Note, parseDate(t.Date), t.IsStart,
	)

	return err
}

func (r *Repository) DeleteTransaction(ctx context.Context, userID, id string) error {
	_, err := r.pool.Exec(ctx, `
		DELETE FROM wallet_transactions
		WHERE id = $1 AND user_id = $2
	`, id, userID)

	return err
}

func (r *Repository) DeductFunds(ctx context.Context, userID string, amount float64, reason string, accountID string) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("failed to begin transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	var exists bool
	err = tx.QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM wallet_accounts WHERE id = $1 AND user_id = $2
		)
	`, accountID, userID).Scan(&exists)
	if err != nil {
		return fmt.Errorf("failed to verify account: %w", err)
	}
	if !exists {
		return fmt.Errorf("account not found or does not belong to user")
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO wallet_transactions
			(user_id, account_id, type, amount, category, note, date, is_start)
		VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE)
	`,
		userID, accountID, "expense", amount, "API", reason, time.Now().Format("2006-01-02"),
	)
	if err != nil {
		return fmt.Errorf("failed to record deduct transaction: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("failed to commit transaction: %w", err)
	}

	return nil
}
