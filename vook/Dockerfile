FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 VOOK_ENV=production VOOK_DB=/data/vook.sqlite VOOK_BACKUP_DIR=/data/backups VOOK_TRUST_PROXY=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home vook && mkdir -p /data && chown vook /data
COPY --chown=vook . .
USER vook
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request,os;urllib.request.urlopen('http://127.0.0.1:'+os.environ.get('PORT','8000')+'/healthz',timeout=4)"
CMD ["gunicorn", "-c", "gunicorn.conf.py", "wsgi:application"]
