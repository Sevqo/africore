"""CLI / JSON-RPC runtime entrypoint for the AfriCore Python Autonomous Agent.

Invoked via: python3 -I engines/agent/runtime.py
Reads a single JSON payload from stdin and writes structured JSON to stdout.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

# Isolated mode (-I) omits script directories from sys.path; add engines/ explicitly.
_ENGINES_ROOT = str(Path(__file__).resolve().parents[1])
if _ENGINES_ROOT not in sys.path:
    sys.path.insert(0, _ENGINES_ROOT)

from agent.analyzer import analyze_workspace_operations  # noqa: E402
from agent.billing import AGENT_CREDIT_COSTS, evaluate_credit_charge, summarize_billing  # noqa: E402
from agent.computer_use import build_execution_steps  # noqa: E402
from agent.discussion import handle_discussion_mention  # noqa: E402
from agent.isolation import check_target_access, evaluate_boundary  # noqa: E402
from agent.memory import (  # noqa: E402
    extract_turn_memories,
    search_episodic_sessions,
    summarize_memory_blocks,
)
from agent.multimodal import analyze_attachments  # noqa: E402
from agent.planner import (  # noqa: E402
    default_permissions_for_kind,
    evaluate_permissions_update,
    optional_llm_narrative,
    plan_agent_run,
    tools_for_kind,
)
from agent.privacy import check_prompt_guardrails, sanitize_for_external_llm  # noqa: E402
from agent.skills import skills_for_kind  # noqa: E402


def dispatch(payload: dict[str, Any]) -> dict[str, Any]:
    op = str(payload.get("op") or "")
    if op == "evaluate_boundary":
        return evaluate_boundary(payload)
    if op == "check_target_access":
        boundary = evaluate_boundary(payload.get("boundary_input") or {})
        verdict = check_target_access(
            boundary,
            str(payload.get("target_workspace_id") or ""),
            payload.get("target_kind"),
        )
        return {"boundary": boundary, **verdict}
    if op == "list_tools":
        kind = str(payload.get("workspace_kind") or "business")
        tools = tools_for_kind(kind)
        return {
            "tools": [
                {**t, "credit_cost": AGENT_CREDIT_COSTS[t["credit_category"]]}
                for t in tools
            ],
            "defaults": default_permissions_for_kind(kind),
            "skills": skills_for_kind(kind),
        }
    if op == "plan_run":
        return plan_agent_run(payload)
    if op == "analyze_operations":
        return analyze_workspace_operations(payload)
    if op == "handle_discussion_mention":
        return handle_discussion_mention(payload)
    if op == "evaluate_permissions":
        return evaluate_permissions_update(payload)
    if op == "summarize_billing":
        return summarize_billing(payload)
    if op == "evaluate_credit_charge":
        return evaluate_credit_charge(payload)
    if op == "consolidate_memory":
        return extract_turn_memories(
            prompt=str(payload.get("prompt") or ""),
            summary=str(payload.get("summary") or ""),
            tool_id=str(payload.get("tool_id") or ""),
            workspace_kind=str(payload.get("workspace_kind") or "business"),
            existing_memories=list(payload.get("existing_memories") or []),
            params=dict(payload.get("params") or {}),
        )
    if op == "summarize_memory":
        return summarize_memory_blocks(list(payload.get("memories") or []))
    if op == "search_sessions":
        return {
            "hits": search_episodic_sessions(
                str(payload.get("query") or ""),
                list(payload.get("past_runs") or []),
                int(payload.get("limit") or 4),
            )
        }
    if op == "analyze_attachments":
        return analyze_attachments(
            attachments=list(payload.get("attachments") or []),
            prompt=str(payload.get("prompt") or ""),
            workspace_kind=str(payload.get("workspace_kind") or "business"),
            currency=str(payload.get("currency") or "KES"),
        )
    if op == "check_guardrails":
        return check_prompt_guardrails(str(payload.get("text") or ""))
    if op == "preview_privacy_shield":
        shield = sanitize_for_external_llm(
            str(payload.get("prompt") or ""),
            str(payload.get("summary") or ""),
            dict(payload.get("evidence") or {}),
        )
        return {
            "blocked": shield["blocked"],
            "block_reason": shield["block_reason"],
            "stats": shield["stats"],
            "safe_prompt": shield["safe_prompt"],
        }
    if op == "synthesize_trace":
        steps = build_execution_steps(
            tool_id=str(payload.get("tool_id") or ""),
            target_tab=str(payload.get("target_tab") or "Overview"),
            target_app=payload.get("target_app"),
            isolation_label=str(payload.get("isolation_label") or "Sandboxed"),
            preview_fields=dict(payload.get("preview_fields") or {}),
            verify_detail=str(payload.get("verify_detail") or "Verified canonical workspace record."),
        )
        narrative = optional_llm_narrative(
            str(payload.get("prompt") or ""),
            str(payload.get("summary") or ""),
            dict(payload.get("evidence") or {}),
            bool(payload.get("consent_to_provider", False)),
        )
        return {"steps": steps, "llm_narrative": narrative}
    return {"error": f"Unknown agent engine op: {op}"}


def _serve_ndjson() -> None:
    """Persistent line-delimited JSON worker mode (`--server`).
    Eliminates ~200ms Python interpreter startup overhead per call."""
    for line in sys.stdin:
        text = line.strip()
        if not text:
            continue
        req_id = None
        try:
            envelope = json.loads(text)
            if isinstance(envelope, dict) and "payload" in envelope:
                req_id = envelope.get("id")
                payload = envelope["payload"]
            else:
                payload = envelope
            result = dispatch(payload)
            sys.stdout.write(json.dumps({"id": req_id, "ok": True, "result": result}) + "\n")
            sys.stdout.flush()
        except Exception as exc:  # pragma: no cover
            sys.stdout.write(
                json.dumps({"id": req_id, "ok": False, "error": str(exc)[:300]}) + "\n"
            )
            sys.stdout.flush()


def main() -> None:
    if "--server" in sys.argv[1:]:
        _serve_ndjson()
        return
    raw = sys.stdin.read()
    if not raw.strip():
        print(json.dumps({"error": "Empty agent engine input"}))
        return
    try:
        payload = json.loads(raw)
        result = dispatch(payload)
        print(json.dumps(result))
    except Exception as exc:  # pragma: no cover
        print(json.dumps({"error": str(exc)[:300]}))
        sys.exit(1)


if __name__ == "__main__":
    main()
