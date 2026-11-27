"""Entrada WSGI de produção: gunicorn -c gunicorn.conf.py wsgi:application"""
import app

app.initialize()
app.init_monitoring()
app.start_background()


def application(environ, start_response):
    try:
        length = int(environ.get("CONTENT_LENGTH") or 0)
    except ValueError:
        length = 0
    if length > 3_300_000:
        start_response("413 Payload Too Large", [("Content-Type", "text/plain")])
        return [b"Arquivo muito grande."]
    body = environ["wsgi.input"].read(length) if length else b""
    headers = {key[5:].replace("_", "-").title(): value for key, value in environ.items() if key.startswith("HTTP_")}
    if environ.get("CONTENT_TYPE"):
        headers["Content-Type"] = environ["CONTENT_TYPE"]
    target = environ.get("PATH_INFO", "/") + ("?" + environ["QUERY_STRING"] if environ.get("QUERY_STRING") else "")
    ip = environ.get("REMOTE_ADDR", "")
    if app.os.environ.get("VOOK_TRUST_PROXY") == "1" and environ.get("HTTP_X_FORWARDED_FOR"):
        ip = environ["HTTP_X_FORWARDED_FOR"].split(",")[0].strip()
    req = app.Request(environ["REQUEST_METHOD"], target, headers, body, ip)
    status, response_headers, payload = app.respond(req)
    reasons = {200: "OK", 302: "Found", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found",
               405: "Method Not Allowed", 409: "Conflict", 413: "Payload Too Large", 415: "Unsupported Media Type",
               429: "Too Many Requests", 500: "Internal Server Error"}
    start_response(f"{status} {reasons.get(status, 'OK')}", response_headers + [("Content-Length", str(len(payload)))])
    return [payload]
