include .env
export

export PROJECT_ROOT=${shell pwd}

env-cleanup:
	@read -p "Очистить все log файлы? Опасность утери логов. [y/N]: " ans; \
	if [ "$$ans" = "y" ] || [ "$$ans" = "Y" ]; then \
		sudo rm -rf ${PROJECT_ROOT}/logs && \
		echo "Файлы логов очищены"; \
	else \
		echo "Команда отменена"; \
	fi

voice-recorder-run:
	@go run ${PROJECT_ROOT}/cmd/server/main.go

voice-recorder-build:
	@go mod tidy && \
	go build -o ${PROJECT_ROOT}/bin/voice-recorder ${PROJECT_ROOT}/cmd/server

voice-recorder-deploy:
	@docker compose up -d --build voice-recorder

voice-recorder-undeploy:
	@docker compose down voice-recorder

voice-recorder-logs:
	@docker compose logs -f voice-recorder

ps:
	@docker compose ps