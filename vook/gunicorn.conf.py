# SQLite: um processo com várias threads (escritas serializadas com BEGIN IMMEDIATE).
import os
bind = f"0.0.0.0:{os.environ.get('PORT', '8000')}"
workers = 1
threads = int(os.environ.get("VOOK_THREADS", "8"))
timeout = 60
graceful_timeout = 20
accesslog = None  # o app já gera logs estruturados em JSON
errorlog = "-"
forwarded_allow_ips = "*"
