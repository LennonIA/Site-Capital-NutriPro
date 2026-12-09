FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 VOOK_ENV=production VOOK_MODE=rh VOOK_DB=/data/vook.sqlite VOOK_BACKUP_DIR=/data/backups VOOK_TRUST_PROXY=1
WORKDIR /app
COPY requirements.txt .
# OCR no servidor (PDF escaneado e fotos de currículo): gratuito, sem API. Se faltar, a equipe lê a foto no navegador.
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-por poppler-utils && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home vook && mkdir -p /data && chown vook /data
COPY --chown=vook . .
USER vook
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request,os;urllib.request.urlopen('http://127.0.0.1:'+os.environ.get('PORT','8000')+'/healthz',timeout=4)"
CMD ["gunicorn", "-c", "gunicorn.conf.py", "wsgi:application"]
