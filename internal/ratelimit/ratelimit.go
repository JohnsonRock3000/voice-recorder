package ratelimit

import (
	"net"
	"net/http"
	"sync"
	"time"
)

type entry struct {
	count     int
	firstSeen time.Time
}

type Limiter struct {
	mu       sync.Mutex
	requests map[string]*entry
	limit    int
	window   time.Duration
}

func New(limit int, window time.Duration) *Limiter {
	l := &Limiter{
		requests: make(map[string]*entry),
		limit:    limit,
		window:   window,
	}
	go l.cleanupLoop()
	return l
}

func clientIP(r *http.Request) string {
	if ip := r.Header.Get("X-Forwarded-For"); ip != "" {
		return ip
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func (l *Limiter) Allow(r *http.Request) bool {
	ip := clientIP(r)

	l.mu.Lock()
	defer l.mu.Unlock()

	now := time.Now()
	e, ok := l.requests[ip]

	if !ok || now.Sub(e.firstSeen) > l.window {
		l.requests[ip] = &entry{count: 1, firstSeen: now}
		return true
	}

	e.count++
	return e.count <= l.limit
}

func (l *Limiter) cleanupLoop() {
	ticker := time.NewTicker(1 * time.Minute)
	defer ticker.Stop()

	for range ticker.C {
		l.mu.Lock()
		now := time.Now()
		for ip, e := range l.requests {
			if now.Sub(e.firstSeen) > l.window*2 {
				delete(l.requests, ip)
			}
		}
		l.mu.Unlock()
	}
}

func Middleware(l *Limiter) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !l.Allow(r) {
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(http.StatusTooManyRequests)
				w.Write([]byte(`{"error":"too many requests, try again in a minute"}`))
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
