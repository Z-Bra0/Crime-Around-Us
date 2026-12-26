"""Serve the static map locally with its deployed 404 page."""

import argparse
import re
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]


class PreviewHandler(SimpleHTTPRequestHandler):
    def send_head(self):
        path = Path(self.translate_path(self.path))
        if path.is_dir() and urlsplit(self.path).path.endswith("/"):
            path /= "index.html"
        if path.suffix == ".html" and path.is_file():
            source = path.read_text(encoding="utf-8")
            front_matter = re.match(r"\A---\n.*?^---\n", source, re.M | re.S)
            if front_matter:
                page = source[front_matter.end():]
                page = re.sub(r"^[ \t]*{% include social-preview\.html [^\n]*%}\n", "", page, flags=re.M)
                return self.html_response(HTTPStatus.OK, page)
        return super().send_head()

    def html_response(self, status, page):
        body = page.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        return BytesIO(body)

    def send_error(self, code, message=None, explain=None):
        if code != HTTPStatus.NOT_FOUND:
            return super().send_error(code, message, explain)

        template = (ROOT / "404.html").read_text(encoding="utf-8")
        page = re.sub(r"{{ '(/[^']*)' \| relative_url }}", r"\1", template.removeprefix("---\n---\n"))
        with self.html_response(HTTPStatus.NOT_FOUND, page) as body:
            if self.command != "HEAD":
                self.copyfile(body, self.wfile)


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
