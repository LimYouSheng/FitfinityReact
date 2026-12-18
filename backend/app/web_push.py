"""RFC 8291 single-record Web Push and RFC 8292 VAPID. No redirects or retries."""

import base64
import json
import os
import re
import time
from http.client import HTTPSConnection
from urllib.parse import urlsplit

import jwt
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF


def encode(value):
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def decode(value, length):
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", value):
        raise ValueError("Invalid key")
    result = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    if len(result) != length or encode(result) != value:
        raise ValueError("Invalid key")
    return result


def endpoint_origin(endpoint):
    """Capabilities are user input. Allow only known vendor origins and paths."""
    if not re.fullmatch(r"[!-~]{1,2048}", endpoint) or any(x in endpoint for x in "#\\"):
        raise ValueError("Invalid endpoint")
    url = urlsplit(endpoint)
    prefixes = {
        "fcm.googleapis.com": ("/fcm/send/", "/wp/"),
        "updates.push.services.mozilla.com": ("/wpush/",),
        "web.push.apple.com": ("/",),
    }
    allowed = prefixes.get(url.netloc, ())
    if re.fullmatch(r"[a-z0-9-]+\.notify\.windows\.com", url.netloc):
        allowed = ("/w/",)
    if url.scheme != "https" or not url.path.startswith(allowed) or len(url.path) < 2:
        raise ValueError("Unexpected push service")
    return "https://" + url.netloc


def public_bytes(key):
    return key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )


def browser_keys(keys):
    raw = decode(keys["p256dh"], 65)
    public = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), raw)
    return raw, public, decode(keys["auth"], 16)


def encrypt(keys, payload):
    """Use fresh ephemeral ECDH and salt per RFC 8291 sections 3 and 4."""
    receiver, point, auth = browser_keys(keys)
    ephemeral = ec.generate_private_key(ec.SECP256R1())
    sender = public_bytes(ephemeral)
    shared = ephemeral.exchange(ec.ECDH(), point)
    info = b"WebPush: info\0" + receiver + sender
    ikm = HKDF(hashes.SHA256(), 32, auth, info).derive(shared)
    salt = os.urandom(16)
    key = HKDF(hashes.SHA256(), 16, salt, b"Content-Encoding: aes128gcm\0").derive(ikm)
    nonce = HKDF(hashes.SHA256(), 12, salt, b"Content-Encoding: nonce\0").derive(ikm)
    data = json.dumps(payload, separators=(",", ":")).encode() + b"\x02"
    header = salt + (4096).to_bytes(4) + bytes([len(sender)]) + sender
    if len(header) + len(data) + 16 > 4096:
        raise ValueError("Oversized push")
    return header + AESGCM(key).encrypt(nonce, data, None)


class WebPush:
    def __init__(self, key, contact):
        if not re.fullmatch(r"mailto:[^@\s]+@[^@\s]+", contact):
            raise ValueError("VAPID contact required")
        self.contact = contact
        self.key = ec.derive_private_key(int.from_bytes(decode(key, 32), "big"), ec.SECP256R1())
        self.public = encode(public_bytes(self.key))

    def send(self, device, payload, timeout):
        endpoint = device["endpoint"]
        origin = endpoint_origin(endpoint)
        token = jwt.encode(
            {"aud": origin, "exp": int(time.time()) + 300, "sub": self.contact},
            self.key,
            algorithm="ES256",
        )
        content = encrypt(device["keys"], payload)
        connection = HTTPSConnection(urlsplit(endpoint).hostname, timeout=timeout)
        try:
            connection.request(
                "POST",
                endpoint[len(origin) :],
                content,
                {
                    "Authorization": f"vapid t={token}, k={self.public}",
                    "Content-Encoding": "aes128gcm",
                    "Content-Type": "application/octet-stream",
                    "TTL": str(payload["ttl"]),
                },
            )
            return connection.getresponse().status
        finally:
            connection.close()
