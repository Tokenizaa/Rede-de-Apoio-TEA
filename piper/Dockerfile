FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIPER_VOICE_DIR=/voices

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir "piper-tts==1.9.0" "flask>=3,<4" "gunicorn>=23,<24"

WORKDIR /voices
RUN set -eux; \
    for voice in pt_BR-cadu-medium pt_BR-jeff-medium pt_BR-faber-medium; do \
      python -m piper_tts.download_voices "$voice"; \
    done; \
    mkdir -p licenses; \
    curl -fsSL "https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/cadu/medium/MODEL_CARD" -o licenses/pt_BR-cadu-medium-MODEL_CARD; \
    curl -fsSL "https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/jeff/medium/MODEL_CARD" -o licenses/pt_BR-jeff-medium-MODEL_CARD; \
    curl -fsSL "https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/faber/medium/MODEL_CARD" -o licenses/pt_BR-faber-medium-MODEL_CARD

WORKDIR /app
COPY server.py ./server.py
EXPOSE 5000
CMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "1", "--threads", "4", "--timeout", "90", "server:app"]
