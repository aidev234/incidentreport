#!/usr/bin/env python3
"""Serve the incident report locally and open it in a browser."""

from __future__ import annotations

import http.server
import mimetypes
import socket
import threading
import time
import urllib.parse
import webbrowser
from pathlib import Path

from pdf_report import generate_pdf_bytes


HOST = "127.0.0.1"
PORT = 8000


def is_port_in_use(host: str, port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        return sock.connect_ex((host, port)) == 0


class ReportRequestHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, directory: str, **kwargs) -> None:
        super().__init__(*args, directory=directory, **kwargs)

    def do_GET(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/report.pdf":
            self.serve_pdf(parsed.query)
            return
        super().do_GET()

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def serve_pdf(self, query_string: str) -> None:
        params = urllib.parse.parse_qs(query_string)
        filename = params.get("download", ["osint-incident-report.pdf"])[0]
        safe_filename = Path(filename).name or "osint-incident-report.pdf"
        pdf_bytes = generate_pdf_bytes()

        self.send_response(200)
        self.send_header("Content-Type", "application/pdf")
        self.send_header("Content-Length", str(len(pdf_bytes)))
        self.send_header("Content-Disposition", f'attachment; filename="{safe_filename}"')
        self.end_headers()
        self.wfile.write(pdf_bytes)

    def guess_type(self, path: str) -> str:
        if path.endswith(".json"):
            return "application/json"
        return mimetypes.guess_type(path)[0] or "application/octet-stream"


def main() -> None:
    root_dir = Path(__file__).resolve().parent
    handler = lambda *args, **kwargs: ReportRequestHandler(  # noqa: E731
        *args, directory=str(root_dir), **kwargs
    )

    if is_port_in_use(HOST, PORT):
        print(f"Port {PORT} is already in use. Stop that process or change PORT in briefer.py.")
        raise SystemExit(1)

    server = http.server.ThreadingHTTPServer((HOST, PORT), handler)
    url = f"http://{HOST}:{PORT}/index.html"

    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    print(f"Incident report running at {url}")
    print("Press Ctrl+C to stop.")

    time.sleep(0.3)
    webbrowser.open(url)

    try:
        thread.join()
    except KeyboardInterrupt:
        print("\nShutting down...")
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
