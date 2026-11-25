"""Deterministic app icon, no external art/font dependency. Replace for a new app."""
from pathlib import Path
import struct
import zlib


def chunk(kind, body):
    return struct.pack('!I', len(body)) + kind + body + struct.pack('!I', zlib.crc32(kind + body) & 0xffffffff)


def icon(size):
    # Rounded green tile with a cream B in the template palette.
    points = [
        (.35, .50), (.35, .25), (.54, .25), (.62, .285), (.65, .36),
        (.62, .45), (.54, .50), (.35, .50), (.35, .75), (.55, .75),
        (.65, .71), (.685, .625), (.65, .54), (.54, .50),
    ]
    lines = list(zip(points, points[1:]))
    data = bytearray()
    for y in range(size):
        data.append(0)
        for x in range(size):
            px, py = (x + .5) / size, (y + .5) / size
            corner_x = max(.18 - px, 0, px - .82)
            corner_y = max(.18 - py, 0, py - .82)
            color = (23, 75, 59) if corner_x ** 2 + corner_y ** 2 < .18 ** 2 else (246, 245, 239)
            for (ax, ay), (bx, by) in lines:
                dx, dy = bx - ax, by - ay
                t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
                if (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2 < .026 ** 2:
                    color = (246, 245, 239)
            data.extend(color)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('!2I5B', size, size, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(bytes(data))) + chunk(b'IEND', b'')


output = Path(__file__).resolve().parents[1] / 'public'
output.mkdir(exist_ok=True)
for size in (192, 512):
    (output / f'icon-{size}.png').write_bytes(icon(size))
