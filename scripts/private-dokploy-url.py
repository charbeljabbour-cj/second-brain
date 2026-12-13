"""Keep the existing deployment hook's path and secret on the private VPS endpoint."""

import os
import sys
from urllib.parse import urlsplit, urlunsplit


def main() -> None:
    original = urlsplit(os.environ[sys.argv[1]])
    if (
        original.scheme not in ("http", "https")
        or original.hostname != "dokploy.example.com"
        or original.username
        or original.password
        or original.path in ("", "/")
        or original.fragment
    ):
        raise SystemExit("Unexpected Dokploy hook URL; refusing to send deployment payload")
    print(urlunsplit(("http", "100.64.0.10:3000", original.path, original.query, "")))


if __name__ == "__main__":
    main()
