"""AfriCore Pay v2 — Pure Deterministic Payment Orchestration, Radar Risk & Split Engine.

All monetary arithmetic strictly uses integer minor units and integer basis points (10,000 bps = 100%).
Zero external dependencies; runs in bounded single-batch subprocess calls from TypeScript.
"""
from __future__ import annotations

import json
import sys
from typing import Any

# Supported multi-rail catalogue for African & global commerce (fee in bps + fixed minor units)
PAYMENT_RAILS: list[dict[str, Any]] = [
    {
        "id": "mpesa_stk",
        "name": "M-Pesa STK Push",
        "kind": "mobile_money",
        "currencies": ["KES", "TZS"],
        "fee_bps": 100,  # 1.00%
        "fixed_minor": 0,
        "settlement_label": "Instant / T+0",
        "base_approval_bps": 9750,
    },
    {
        "id": "airtel_money",
        "name": "Airtel Money",
        "kind": "mobile_money",
        "currencies": ["KES", "UGX", "TZS", "RWF"],
        "fee_bps": 125,  # 1.25%
        "fixed_minor": 0,
        "settlement_label": "Instant / T+0",
        "base_approval_bps": 9580,
    },
    {
        "id": "mtn_momo",
        "name": "MTN MoMo",
        "kind": "mobile_money",
        "currencies": ["UGX", "RWF"],
        "fee_bps": 120,  # 1.20%
        "fixed_minor": 0,
        "settlement_label": "Instant / T+0",
        "base_approval_bps": 9640,
    },
    {
        "id": "pesalink_bank",
        "name": "PesaLink / Instant Bank",
        "kind": "bank_transfer",
        "currencies": ["KES", "UGX", "TZS", "RWF", "USD", "EUR", "GBP"],
        "fee_bps": 50,  # 0.50%
        "fixed_minor": 2500,  # e.g. KES 25.00
        "settlement_label": "Same-day / T+0",
        "base_approval_bps": 9820,
    },
    {
        "id": "card_3ds",
        "name": "Visa / Mastercard (3DS)",
        "kind": "card",
        "currencies": ["KES", "UGX", "TZS", "RWF", "USD", "EUR", "GBP"],
        "fee_bps": 290,  # 2.90%
        "fixed_minor": 3000,
        "settlement_label": "T+1 / T+2",
        "base_approval_bps": 9450,
    },
    {
        "id": "protected_escrow",
        "name": "AfriCore Protected Escrow",
        "kind": "escrow",
        "currencies": ["KES", "UGX", "TZS", "RWF", "USD", "EUR", "GBP"],
        "fee_bps": 150,  # 1.50%
        "fixed_minor": 0,
        "settlement_label": "Released on POD / Acceptance",
        "base_approval_bps": 9900,
    },
]


def _fee_minor(amount_minor: int, fee_bps: int, fixed_minor: int) -> int:
    if amount_minor <= 0:
        return 0
    # Half-up integer division for basis points
    pct = (amount_minor * fee_bps + 5000) // 10000
    return min(amount_minor, pct + max(0, fixed_minor))


def score_rail_routing(payload: dict[str, Any]) -> dict[str, Any]:
    currency = str(payload.get("currency") or "KES").upper()
    amount_minor = max(0, int(payload.get("amount_minor") or 0))
    preferred = str(payload.get("preferred_rail") or "").strip().lower()
    stats = dict(payload.get("rail_stats") or {})

    eligible: list[dict[str, Any]] = []
    for rail in PAYMENT_RAILS:
        if currency not in rail["currencies"]:
            continue
        rid = rail["id"]
        fee = _fee_minor(amount_minor, rail["fee_bps"], rail["fixed_minor"])
        st = stats.get(rid) or {}
        attempts = int(st.get("attempts") or 0)
        succeeded = int(st.get("succeeded") or 0)
        live_approval_bps = (
            int(round((succeeded / attempts) * 10000)) if attempts >= 3 else rail["base_approval_bps"]
        )
        # Composite score: reliability (60%) + low-cost efficiency (30%) + preferred bonus (10%)
        cost_ratio = (fee / amount_minor) if amount_minor > 0 else 0.0
        cost_score = max(0, int(round((1.0 - min(0.10, cost_ratio) * 10.0) * 30)))
        rel_score = int(round((live_approval_bps / 10000.0) * 60))
        pref_bonus = 12 if preferred and rid == preferred else 0
        # For large tickets (> 150,000 KES equivalent), bank/escrow gets a natural boost
        ticket_bonus = 4 if amount_minor >= 15_000_000 and rail["kind"] in ("bank_transfer", "escrow") else 0
        score = min(100, rel_score + cost_score + pref_bonus + ticket_bonus)
        eligible.append(
            {
                "id": rid,
                "name": rail["name"],
                "kind": rail["kind"],
                "fee_bps": rail["fee_bps"],
                "fixed_minor": rail["fixed_minor"],
                "estimated_fee_minor": fee,
                "estimated_net_minor": max(0, amount_minor - fee),
                "approval_rate_bps": live_approval_bps,
                "settlement_label": rail["settlement_label"],
                "routing_score": score,
            }
        )

    eligible.sort(key=lambda r: (-r["routing_score"], r["estimated_fee_minor"], r["id"]))
    primary = eligible[0] if eligible else None
    failover = [r["id"] for r in eligible[1:3]]
    return {
        "currency": currency,
        "amount_minor": amount_minor,
        "recommended_rail": primary,
        "failover_chain": failover,
        "rails": eligible,
    }


def evaluate_radar_risk(payload: dict[str, Any]) -> dict[str, Any]:
    amount_minor = max(0, int(payload.get("amount_minor") or 0))
    currency = str(payload.get("currency") or "KES").upper()
    rail = str(payload.get("rail") or "mpesa_stk").lower()
    payer_ref = str(payload.get("payer_ref") or "").strip().lower()
    rules = list(payload.get("rules") or [])
    recent = list(payload.get("recent_intents") or [])

    score = 8  # Baseline low-risk score
    factors: list[dict[str, Any]] = []
    verdict = "allow"

    # 1. Built-in velocity & anomaly signals
    recent_hour_count = len(recent)
    recent_failed = sum(1 for r in recent if str(r.get("status") or "") == "failed")
    same_payer_recent = (
        sum(1 for r in recent if payer_ref and str(r.get("payer_ref") or "").strip().lower() == payer_ref)
        if payer_ref
        else 0
    )

    if amount_minor >= 50_000_000:  # >= 500,000 KES (or 500k units)
        score += 24
        factors.append(
            {
                "code": "large_ticket",
                "weight": 24,
                "detail": "High-value payment ticket exceeds standard SME threshold",
            }
        )
    elif amount_minor >= 15_000_000:
        score += 12
        factors.append(
            {
                "code": "elevated_ticket",
                "weight": 12,
                "detail": "Elevated ticket size compared to typical counter/invoice payment",
            }
        )

    if same_payer_recent >= 4:
        score += 26
        factors.append(
            {
                "code": "payer_velocity",
                "weight": 26,
                "detail": f"Payer initiated {same_payer_recent} recent attempts in the last hour",
            }
        )

    if recent_failed >= 3:
        score += 22
        factors.append(
            {
                "code": "repeat_failures",
                "weight": 22,
                "detail": f"{recent_failed} recent failed payment attempts detected in workspace window",
            }
        )

    if rail == "card_3ds" and amount_minor >= 10_000_000:
        score += 10
        factors.append(
            {
                "code": "card_not_present_high",
                "weight": 10,
                "detail": "High-value card-not-present transaction requires 3DS authentication",
            }
        )

    # 2. Custom Owner/Admin Radar rules
    matched_rules: list[dict[str, Any]] = []
    for rule in rules:
        if rule.get("enabled") is False:
            continue
        rtype = str(rule.get("rule_type") or "")
        action = str(rule.get("action") or "review")
        triggered = False
        reason = ""

        if rtype == "max_amount_minor":
            threshold = int(rule.get("threshold_minor") or 0)
            if threshold > 0 and amount_minor > threshold:
                triggered = True
                reason = f"Amount exceeds Radar rule '{rule.get('name', 'Max amount')}'"
        elif rtype == "max_hourly_velocity":
            cap = int(rule.get("threshold_count") or 0)
            if cap > 0 and recent_hour_count >= cap:
                triggered = True
                reason = f"Hourly velocity ({recent_hour_count}) reached rule '{rule.get('name', 'Velocity cap')}'"
        elif rtype == "block_currency":
            target_cur = str(rule.get("match_value") or "").upper()
            if target_cur and target_cur == currency:
                triggered = True
                reason = f"Currency {currency} matched Radar rule '{rule.get('name', 'Currency rule')}'"
        elif rtype == "block_rail":
            target_rail = str(rule.get("match_value") or "").lower()
            if target_rail and target_rail == rail:
                triggered = True
                reason = f"Rail {rail} matched Radar rule '{rule.get('name', 'Rail rule')}'"

        if triggered:
            bump = 45 if action == "block" else 28
            score += bump
            matched_rules.append({"rule_id": rule.get("id"), "name": rule.get("name"), "action": action, "reason": reason})
            factors.append({"code": f"rule:{rtype}", "weight": bump, "detail": reason})
            if action == "block":
                verdict = "block"
            elif action == "review" and verdict != "block":
                verdict = "review"

    score = max(0, min(100, score))
    if verdict == "allow":
        if score >= 80:
            verdict = "block"
        elif score >= 50:
            verdict = "review"

    level = "high" if score >= 70 else ("elevated" if score >= 40 else "normal")
    return {
        "risk_score": score,
        "risk_level": level,
        "verdict": verdict,
        "factors": factors,
        "matched_rules": matched_rules,
    }


def compute_payment_splits(payload: dict[str, Any]) -> dict[str, Any]:
    amount_minor = max(0, int(payload.get("amount_minor") or 0))
    fee_minor = max(0, min(amount_minor, int(payload.get("fee_minor") or 0)))
    net_minor = amount_minor - fee_minor
    rules = [r for r in (payload.get("split_rules") or []) if r.get("enabled") is not False]

    allocations: list[dict[str, Any]] = []
    allocated = 0
    for r in rules:
        share_type = str(r.get("share_type") or "bps")
        if share_type == "fixed_minor":
            raw = max(0, int(r.get("fixed_minor") or 0))
        else:
            bps = max(0, min(10000, int(r.get("share_bps") or 0)))
            raw = (net_minor * bps + 5000) // 10000
        actual = min(raw, max(0, net_minor - allocated))
        allocated += actual
        allocations.append(
            {
                "rule_id": r.get("id"),
                "recipient_name": str(r.get("recipient_name") or "Recipient"),
                "recipient_account": str(r.get("recipient_account") or ""),
                "share_type": share_type,
                "share_bps": int(r.get("share_bps") or 0),
                "amount_minor": actual,
            }
        )

    merchant_remainder = max(0, net_minor - allocated)
    return {
        "gross_minor": amount_minor,
        "fee_minor": fee_minor,
        "net_minor": net_minor,
        "merchant_net_minor": merchant_remainder,
        "splits_total_minor": allocated,
        "allocations": allocations,
        "balanced": (fee_minor + allocated + merchant_remainder) == amount_minor,
    }


def summarize_pay_treasury(payload: dict[str, Any]) -> dict[str, Any]:
    currency = str(payload.get("currency") or "KES").upper()
    intents = list(payload.get("intents") or [])
    disputes = list(payload.get("disputes") or [])

    gross = 0
    fees = 0
    net = 0
    pending_review = 0
    succeeded_count = 0
    failed_count = 0
    blocked_count = 0
    by_rail: dict[str, dict[str, int]] = {}

    for it in intents:
        if str(it.get("currency") or currency).upper() != currency:
            continue
        amt = max(0, int(it.get("amount_minor") or 0))
        fee = max(0, int(it.get("fee_minor") or 0))
        status = str(it.get("status") or "pending")
        rail = str(it.get("rail") or "mpesa_stk")
        bucket = by_rail.setdefault(rail, {"attempts": 0, "succeeded": 0, "volume_minor": 0, "fee_minor": 0})
        bucket["attempts"] += 1

        if status == "succeeded":
            gross += amt
            fees += fee
            net += max(0, amt - fee)
            succeeded_count += 1
            bucket["succeeded"] += 1
            bucket["volume_minor"] += amt
            bucket["fee_minor"] += fee
        elif status == "requires_review":
            pending_review += amt
        elif status == "failed":
            failed_count += 1
        elif status == "blocked":
            blocked_count += 1

    disputed_open_minor = sum(
        max(0, int(d.get("amount_minor") or 0))
        for d in disputes
        if str(d.get("currency") or currency).upper() == currency
        and str(d.get("status") or "") in ("opened", "evidence_submitted", "under_review")
    )

    total_resolved = succeeded_count + failed_count
    approval_rate_bps = int(round((succeeded_count / total_resolved) * 10000)) if total_resolved > 0 else 10000

    return {
        "currency": currency,
        "gross_volume_minor": gross,
        "provider_fees_minor": fees,
        "net_settlement_minor": net,
        "pending_review_minor": pending_review,
        "disputed_open_minor": disputed_open_minor,
        "succeeded_count": succeeded_count,
        "failed_count": failed_count,
        "blocked_count": blocked_count,
        "approval_rate_bps": approval_rate_bps,
        "by_rail": by_rail,
    }


def dispatch(req: dict[str, Any]) -> dict[str, Any]:
    op = str(req.get("op") or "")
    if op == "score_rail_routing":
        return score_rail_routing(req)
    if op == "evaluate_radar_risk":
        return evaluate_radar_risk(req)
    if op == "compute_payment_splits":
        return compute_payment_splits(req)
    if op == "summarize_pay_treasury":
        return summarize_pay_treasury(req)
    raise ValueError(f"Unsupported pay_engine op: {op}")


if __name__ == "__main__":
    raw = sys.stdin.read()
    data = json.loads(raw or "{}")
    print(json.dumps(dispatch(data)))
