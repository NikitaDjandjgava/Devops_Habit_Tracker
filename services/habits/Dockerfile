FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PORT=8000

WORKDIR /app

COPY services/habits/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir --requirement requirements.txt

ARG GIT_SHA=local
ENV GIT_SHA=${GIT_SHA}

COPY services/__init__.py ./services/__init__.py
COPY services/habits/__init__.py ./services/habits/__init__.py
COPY services/habits/app.py ./services/habits/app.py
COPY services/habits/wsgi.py ./services/habits/wsgi.py
COPY services/habits/migrations ./services/habits/migrations
COPY habits/__init__.py ./habits/__init__.py
COPY habits/schedule.py ./habits/schedule.py

RUN useradd --system --no-create-home appuser
USER appuser

EXPOSE 8000

CMD ["sh", "-c", "exec gunicorn --bind 0.0.0.0:${PORT:-8000} --workers 1 services.habits.wsgi:app"]
