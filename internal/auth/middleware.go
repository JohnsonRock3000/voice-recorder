package auth

import (
	"net/http"
	"strings"
)

func Middleware(auth *Auth, logger interface {
	Warn(string, map[string]any)
}) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			header := r.Header.Get("Authorization")
			if header == "" {
				http.Error(w, `{"error":"missing authorization header"}`, http.StatusUnauthorized)
				return
			}

			parts := strings.SplitN(header, " ", 2)
			if len(parts) != 2 || parts[0] != "Bearer" {
				http.Error(w, `{"error":"invalid authorization header"}`, http.StatusUnauthorized)
				return
			}

			userID, err := auth.ParseToken(parts[1])
			if err != nil {
				if logger != nil {
					logger.Warn("auth_failed", map[string]any{
						"error":  err.Error(),
						"remote": r.RemoteAddr,
					})
				}
				http.Error(w, `{"error":"invalid token"}`, http.StatusUnauthorized)
				return
			}

			r.Header.Set("X-User-ID", userID)
			next.ServeHTTP(w, r)
		})
	}
}

func GetUserID(r *http.Request) string {
	return r.Header.Get("X-User-ID")
}
