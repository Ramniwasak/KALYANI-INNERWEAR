"""The words of a WebSocket (RFC 6455), as far as we need them: small texts both ways, and a sign that the other end is there."""
import base64
import hashlib

TEXT, CLOSE, PING, PONG = 1, 8, 9, 10
MOST = 2048  # bytes that a browser may send at once. It only says who is typing; everything else is an own call
WRONG, TOO_BIG, AWAY = 1002, 1009, 1001


class Broken(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


def accept(key):
    return base64.b64encode(hashlib.sha1(key.encode() + b'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest()).decode()


def good_key(key):
    try:
        return len(base64.b64decode(key, validate=True)) == 16
    except ValueError:
        return False


def frame(data, kind=TEXT):
    size = len(data)
    head = bytes([size]) if size < 126 else b'\x7e' + size.to_bytes(2) if size < 65536 else b'\x7f' + size.to_bytes(8)
    return bytes([0x80 | kind]) + head + data


def closing(code):
    return frame(code.to_bytes(2), CLOSE)


class Reader:
    """Cuts what came into frames. A piece that is not complete waits for the next one."""

    def __init__(self):
        self.rest = b''

    def read(self, data):
        self.rest += data
        out = []
        while len(self.rest) >= 2:
            first, second = self.rest[0], self.rest[1]
            kind, size, start = first & 15, second & 127, 2
            # Browsers mask all they send, and our texts are so short that they come in one piece
            if first & 0x70 or not first & 0x80 or not second & 0x80 or kind not in (TEXT, CLOSE, PING, PONG):
                raise Broken(WRONG)
            if size == 127 or kind != TEXT and size > 125:
                raise Broken(TOO_BIG)
            if size == 126:
                if len(self.rest) < 4:
                    break
                size, start = int.from_bytes(self.rest[2:4]), 4
            if size > MOST:
                raise Broken(TOO_BIG)
            if len(self.rest) < start + 4 + size:
                break
            mask, body = self.rest[start:start + 4], self.rest[start + 4:start + 4 + size]
            self.rest = self.rest[start + 4 + size:]
            out.append((kind, bytes(b ^ mask[i % 4] for i, b in enumerate(body))))
        return out
