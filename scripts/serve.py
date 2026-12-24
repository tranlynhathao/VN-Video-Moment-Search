"""Local preview server with HTTP Range support, which video seeking needs (GitHub Pages has it)."""
import os, re, sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Handler(SimpleHTTPRequestHandler):
    def send_head(self):
        self.span = None
        match = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
        path = self.translate_path(self.path)
        if not match or not os.path.isfile(path):
            return super().send_head()
        size = os.path.getsize(path)
        start, end = int(match[1]), min(int(match[2] or size - 1), size - 1)
        if start > end:
            self.send_error(416)
            return None
        f = open(path, "rb")
        f.seek(start)
        self.span = end - start + 1
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(self.span))
        self.end_headers()
        return f

    def copyfile(self, source, out):
        try:
            if self.span is None:
                return super().copyfile(source, out)
            left = self.span
            while left and (chunk := source.read(min(left, 1 << 16))):
                out.write(chunk)
                left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass  # the player drops requests while seeking


root = Path(__file__).resolve().parent.parent / "web"
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8813
print(f"http://127.0.0.1:{port}")
ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=str(root))).serve_forever()
