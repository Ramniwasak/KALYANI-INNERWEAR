# One server for the screens and the data
FROM node:22-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web ./
RUN npm run build

FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend ./
COPY --from=web /web/dist /app/web/dist
RUN useradd -m app
USER app
CMD ["sh", "-c", "python manage.py migrate && python manage.py createcachetable && python manage.py setup_admin && exec gunicorn server.wsgi --workers 2 --bind 0.0.0.0:${PORT:-8000}"]
