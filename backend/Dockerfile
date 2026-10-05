FROM python:3.12-slim
WORKDIR /app
COPY requirements*.txt ./
ARG INSTALL_AUDIO=false
RUN if [ "$INSTALL_AUDIO" = "true" ]; then apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*; fi
RUN if [ "$INSTALL_AUDIO" = "true" ]; then pip install --no-cache-dir -r requirements-audio.txt; else pip install --no-cache-dir -r requirements.txt; fi
COPY app ./app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
