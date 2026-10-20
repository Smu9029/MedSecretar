FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt requirements-audio.txt ./
ARG INSTALL_AUDIO=false
ARG INSTALL_DIARIZATION=false
RUN if [ "$INSTALL_AUDIO" = "true" ] || [ "$INSTALL_DIARIZATION" = "true" ]; then apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*; fi
RUN if [ "$INSTALL_AUDIO" = "true" ] || [ "$INSTALL_DIARIZATION" = "true" ]; then pip install --no-cache-dir -r requirements-audio.txt; else pip install --no-cache-dir -r requirements.txt; fi
# Install CPU wheels first so Linux builds do not download the CUDA runtime.
RUN if [ "$INSTALL_DIARIZATION" = "true" ]; then pip install --no-cache-dir --timeout 120 --retries 5 torch==2.11.0 torchaudio==2.11.0 --index-url https://download.pytorch.org/whl/cpu; fi
COPY requirements-diarization.txt ./
RUN if [ "$INSTALL_DIARIZATION" = "true" ]; then pip install --no-cache-dir --timeout 120 --retries 5 -r requirements-diarization.txt; fi
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY app ./app
EXPOSE 8000
CMD ["uvicorn", "app.integrated:app", "--host", "0.0.0.0", "--port", "8000"]
