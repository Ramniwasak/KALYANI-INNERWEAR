# One server for the screens and the data
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
RUN npm run build:server

FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend ./
COPY --from=web /web/dist /app/frontend/dist
RUN python -m whitenoise.compress --no-brotli -q /app/frontend/dist
RUN useradd -m app
USER app
CMD ["sh", "-c", "python manage.py make_tables && python manage.py setup_admin && exec gunicorn server.wsgi --workers 1 --threads 8 --bind 0.0.0.0:${PORT:-8000}"]
