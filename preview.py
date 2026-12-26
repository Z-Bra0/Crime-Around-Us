"""Serve the static map locally with its deployed 404 page."""

import argparse
import re
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent


class PreviewHandler(SimpleHTTPRequestHandler):
    def send_error(self, code, message=None, explain=None):
        if code != HTTPStatus.NOT_FOUND:
            return super().send_error(code, message, explain)

        template = (ROOT / "404.html").read_text(encoding="utf-8")
        page = re.sub(r"{{ '(/[^']*)' \| relative_url }}", r"\1", template.removeprefix("---\n---\n"))
        page = page.encode("utf-8")
        self.send_response(HTTPStatus.NOT_FOUND)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(page)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(page)


class PreviewServer(ThreadingHTTPServer):
    request_queue_size = 64


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4177, help="Local port (default: 4177)")
    args = parser.parse_args()
    handler = partial(PreviewHandler, directory=str(ROOT))
    with PreviewServer(("127.0.0.1", args.port), handler) as server:
        print(f"Preview at http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
