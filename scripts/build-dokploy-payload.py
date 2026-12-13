#!/usr/bin/env python3

import json
import os
import pathlib
import subprocess


def lines_from_command(*args: str) -> list[str]:
    output = subprocess.check_output(args, text=True).splitlines()
    return [line for line in output if line]


def main() -> None:
    ref = os.environ["GITHUB_REF"]
    sha = os.environ["GITHUB_SHA"]
    message = os.environ.get("GITHUB_EVENT_HEAD_COMMIT_MESSAGE") or f"Deploy {sha}"
    modified_paths: list[str] = []

    event_name = os.environ.get("GITHUB_EVENT_NAME")
    event_path = os.environ.get("GITHUB_EVENT_PATH")
    if event_name == "push" and event_path and pathlib.Path(event_path).exists():
        event = json.loads(pathlib.Path(event_path).read_text())
        ref = event.get("ref") or ref
        head_commit = event.get("head_commit") or {}
        sha = head_commit.get("id") or sha
        message = head_commit.get("message") or message

        for commit in event.get("commits") or []:
            modified_paths.extend(commit.get("added") or [])
            modified_paths.extend(commit.get("modified") or [])
            modified_paths.extend(commit.get("removed") or [])
    else:
        modified_paths = lines_from_command("git", "show", "--pretty=", "--name-only", "HEAD")

    payload = {
        "ref": ref,
        "head_commit": {
            "message": message,
            "id": sha,
        },
        "commits": [
            {
                "modified": modified_paths or [".github/workflows/deploy.yml"],
            }
        ],
    }
    print(json.dumps(payload, separators=(",", ":")))


if __name__ == "__main__":
    main()
