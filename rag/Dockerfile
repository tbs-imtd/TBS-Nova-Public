FROM python:3.12 AS main

WORKDIR /app

# Install pandoc and netcat
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
    pandoc \
    netcat-openbsd \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --upgrade pip
RUN pip install --no-cache-dir -r requirements.txt

ENV NLTK_DATA=/app/nltk_data

# Download standard NLTK data, to prevent unstructured from downloading packages at runtime.
# NLTK 3.10+ requires the destination to be registered before the downloader starts.
RUN mkdir -p "$NLTK_DATA" \
    && python -m nltk.downloader -d "$NLTK_DATA" punkt_tab averaged_perceptron_tagger_eng

ENV UVICORN_WORKERS=2
ENV RAG_THREAD_POOL_SIZE=2
ENV OCR_THREAD_POOL_SIZE=2

# Disable Unstructured analytics
ENV SCARF_NO_ANALYTICS=true

COPY . .

RUN python scripts/verify_lfs_assets.py

# start the app with the specified number of workers
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${RAG_PORT:-8000} --workers ${UVICORN_WORKERS}"]
