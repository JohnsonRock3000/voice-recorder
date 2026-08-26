include .env
export

export PROJECT_ROOT=${shell pwd}

# Универсально: docker-compose (сервер) или docker compose (локально)
DC := $(shell command -v docker-compose >/dev/null 2>&1 && echo docker-compose || echo docker compose)

env-up:
	@$(DC) up -d voice-recorder-postgres

env-down:
	@$(DC) down voice-recorder-postgres

env-cleanup:
	@read -p "Очистить все volume файлы окружения? Опасность утери данных. [y/N]: " ans; \
	if [ "$$ans" = "y" ] || [ "$$ans" = "Y" ]; then \
		$(DC) down -v && \
		echo "Файлы окружения очищены"; \
	else \
		echo "Команда отменена"; \
	fi

env-port-forward:
	@$(DC) up -d port-forwarder

env-port-close:
	@$(DC) down port-forwarder

migrate-create:
	@if [ -z "$(seq)" ]; then \
		echo "Отсутствует необходимый параметр seq. Пример: make migrate-create seq=init"; \
		exit 1; \
	fi
	$(DC) run --rm --user "$(shell id -u):$(shell id -g)" voice-recorder-postgres-migrate \
		create \
		-ext sql \
		-dir /migrations \
		-seq "$(seq)"

migrate-up:
	@make migrate-action action=up

migrate-down:
	@make migrate-action action=down

migrate-action:
	@if [ -z "$(action)" ]; then \
		echo "Отсутствует необходимый параметр action. Пример: make migrate-action action='down 1'"; \
		exit 1; \
	fi
	$(DC) run --rm --user "$(shell id -u):$(shell id -g)" voice-recorder-postgres-migrate \
		-path /migrations \
		-database postgres://$(POSTGRES_USER):$(POSTGRES_PASSWORD)@voice-recorder-postgres:5432/$(POSTGRES_DB)?sslmode=disable \
		$(action)

logs-cleanup:
	@read -p "Очистить все log файлы? Опасность утери логов. [y/N]: " ans; \
	if [ "$$ans" = "y" ] || [ "$$ans" = "Y" ]; then \
		sudo rm -rf ${PROJECT_ROOT}/logs && \
		echo "Файлы логов очищены"; \
	else \
		echo "Команда отменена"; \
	fi

voice-recorder-run:
	@go run ${PROJECT_ROOT}/cmd/server

voice-recorder-build:
	@go mod tidy && \
	go build -o ${PROJECT_ROOT}/bin/voice-recorder ${PROJECT_ROOT}/cmd/server

voice-recorder-deploy:
	@$(DC) up -d --build voice-recorder

voice-recorder-undeploy:
	@$(DC) down voice-recorder

voice-recorder-logs:
	@$(DC) logs -f voice-recorder

ps:
	@$(DC) ps

serv-run:
	@make env-up && make env-port-forward && make migrate-up && make voice-recorder-run