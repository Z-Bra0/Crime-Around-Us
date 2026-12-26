"""Encode a static JSON asset for the browser without server-side compression."""

import base64
import gzip
import json


def pack_json(value):
    payload = json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return base64.b64encode(gzip.compress(payload, mtime=0)).decode("ascii")


def unpack_json(payload):
    return json.loads(gzip.decompress(base64.b64decode(payload)))


def pack_addresses(streets, rows):
    # Keep house-number order for binary search. Nearby houses on the same
    # street usually have small coordinate differences, even across rows.
    previous = {}
    columns = [[] for _ in range(6)]
    for house, street, borough, zipcode, x, y in rows:
        last_x, last_y = previous.get(street, (0, 0))
        previous[street] = x, y
        for column, value in zip(columns, (house, street, borough, zipcode, x - last_x, y - last_y)):
            column.append(value)
    return pack_json([streets, columns])


def unpack_addresses(payload):
    streets, columns = unpack_json(payload)
    previous = {}
    rows = []
    for house, street, borough, zipcode, dx, dy in zip(*columns):
        x, y = previous.get(street, (0, 0))
        x, y = x + dx, y + dy
        previous[street] = x, y
        rows.append([house, street, borough, zipcode, x, y])
    return streets, rows


def pack_buildings(rings):
    # Separate tile positions from the repeated edge patterns.
    return pack_json([[ring[0] for ring in rings], [ring[1] for ring in rings],
                      [ring[2:] for ring in rings]])
