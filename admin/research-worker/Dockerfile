FROM python:3.11-slim

ARG OPEN_DEEP_RESEARCH_REF=0dd30bd47ed6ed3ac4d2b678997662830f227a14

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    RESEARCH_WORKER_HOST=0.0.0.0 \
    RESEARCH_WORKER_PORT=3210

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends git build-essential \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt \
    && pip install --no-cache-dir "open_deep_research @ git+https://github.com/langchain-ai/open_deep_research.git@${OPEN_DEEP_RESEARCH_REF}" \
    && pip install --no-cache-dir "starlette==0.46.2"

COPY src /app/src

CMD ["sh", "-c", "uvicorn src.main:app --host ${RESEARCH_WORKER_HOST} --port ${RESEARCH_WORKER_PORT}"]
