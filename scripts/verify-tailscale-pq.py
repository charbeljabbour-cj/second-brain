"""Refuse deployment unless the intended Tailscale peer is online using hybrid PQ."""

import json
import sys


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("Usage: verify-tailscale-pq.py PEER_IP < tailscale-status.json")
    try:
        status = json.load(sys.stdin)
    except (ValueError, OSError):
        raise SystemExit("Could not read valid Tailscale status JSON") from None

    if not isinstance(status, dict) or status.get("BackendState") != "Running":
        raise SystemExit("Tailscale is not running; refusing deployment")
    peers = status.get("Peer")
    if not isinstance(peers, dict):
        raise SystemExit("Tailscale peer status is unavailable; refusing deployment")
    matches = [
        peer
        for peer in peers.values()
        if isinstance(peer, dict)
        and isinstance(peer.get("TailscaleIPs"), list)
        and sys.argv[1] in peer["TailscaleIPs"]
    ]
    if len(matches) != 1:
        raise SystemExit("Expected deployment peer was not uniquely identified")
    peer = matches[0]
    if peer.get("Online") is not True or peer.get("Protocol") != "wg-v1-ts-pqh-v1":
        raise SystemExit("Deployment peer is not online using hybrid PQ; refusing deployment")
    print("Private deployment peer verified: hybrid PQ (wg-v1-ts-pqh-v1)")


if __name__ == "__main__":
    main()
