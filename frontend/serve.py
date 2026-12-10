import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
from urllib.parse import urlsplit


class FrontendHandler(SimpleHTTPRequestHandler):
    def send_head(self):
        path = urlsplit(self.path).path.rstrip("/") or "/"
        app_pages = {
            "/", "/login", "/register", "/dashboard", "/verify-email",
            "/forgot-password", "/reset-password", "/auth/google/callback",
        }
        if path in app_pages or re.fullmatch(r"/links/\d+", path):
            self.path = "/index.html"
        return super().send_head()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Serve the Linkline frontend locally.")
    parser.add_argument("--port", type=int, default=5173)
    args = parser.parse_args()
    handler = partial(FrontendHandler, directory=Path(__file__).resolve().parent)
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        print(f"Linkline is running at http://127.0.0.1:{server.server_port}", flush=True)
        server.serve_forever()
