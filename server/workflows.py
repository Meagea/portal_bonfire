import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG = json.loads((ROOT / "workflow-config.json").read_text(encoding="utf-8"))
QUEUES = CONFIG["queues"]
ROLES = CONFIG["roles"]
ACTION_STATUS = CONFIG["actionStatus"]
TEAM_ROLES = tuple(role for role in ROLES if role != "player")
CLOSED = {"done", "rejected"}


class RequestError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def discord_id(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9]{17,20}", value) is not None


def available_actions(item, role):
    kind, status = item["type"], item["status"]
    if role == "player":
        if status == "waiting":
            return {"resubmit", "comment"}
        return set() if status in CLOSED else {"comment"}
    if QUEUES[kind]["role"] != role:
        return set()
    if status in CLOSED:
        return {"reopen"} if kind == "ticket" else set()
    actions = {"release" if item["assignee"] else "claim", "comment"}
    if status == "new":
        actions.add("start")
    if status != "waiting":
        actions.update(("return", "finish"))
        if kind == "historia":
            actions.add("reject")
    return actions
