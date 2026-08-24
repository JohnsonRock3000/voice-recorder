FROM golang:1.26.5-bookworm AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /app/voice-recorder /app/cmd/server

FROM alpine:3.24
WORKDIR /app
COPY --from=builder /app/voice-recorder /app
COPY --from=builder /app/web /app/web
ENV TZ=Europe/Moscow
CMD ["/app/voice-recorder"]