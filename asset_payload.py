"""Encode a static JSON asset for the browser without server-side compression."""

import base64
import gzip
import json


def pack_json(value):
    payload = json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return base64.b64encode(gzip.compress(payload, mtime=0)).decode("ascii")


def unpack_json(payload):
    return json.loads(gzip.decompress(base64.b64decode(payload)))
