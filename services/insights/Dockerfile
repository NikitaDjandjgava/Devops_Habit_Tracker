FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PORT=8000

WORKDIR /app

COPY services/insights/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir --requirement requirements.txt

ARG GIT_SHA=local
ENV GIT_SHA=${GIT_SHA}

COPY services/__init__.py ./services/__init__.py
COPY services/insights/__init__.py ./services/insights/__init__.py
COPY services/insights/app.py ./services/insights/app.py
COPY services/insights/wsgi.py ./services/insights/wsgi.py
COPY services/insights/migrations ./services/insights/migrations
COPY insights/__init__.py ./insights/__init__.py
COPY insights/stats.py ./insights/stats.py

RUN useradd --system --no-create-home appuser
USER appuser

EXPOSE 8000

CMD ["sh", "-c", "exec gunicorn --bind 0.0.0.0:${PORT:-8000} --workers 1 services.insights.wsgi:app"]
