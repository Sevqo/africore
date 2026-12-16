"""AfriCore Platform Services Engine (Reconciliation, Deep Intelligence, Forecasts, Cash Flow).

Exact integer minor-unit financial computations with zero external dependencies.
Invoked via stdin/stdout JSON from Node TypeScript service modules.
"""

from __future__ import annotations

import datetime as dt
import json
import math
import re
import statistics
import sys
from collections import defaultdict
from itertools import combinations
from typing import Any


def _safe_int(value: Any, default: int = 0) -> int:
    try:
        if value is None or isinstance(value, bool):
            return default
        return int(round(float(value)))
    except (ValueError, TypeError):
        return default


def _tokens(text: str) -> set[str]:
    if not text:
        return set()
    cleaned = re.sub(r"[^a-z0-9]+", " ", str(text).lower()).strip()
    return {t for t in cleaned.split() if len(t) >= 2}


def _parse_date(value: Any) -> dt.date | None:
    if not value:
        return None
    s = str(value).strip()[:10]
    try:
        return dt.date.fromisoformat(s)
    except ValueError:
        return None


def smart_reconcile_match(payload: dict[str, Any]) -> dict[str, Any]:
    """Score unmatched payment events & imported transactions against open invoices/expenses."""
    currency = str(payload.get("currency") or "KES").upper()
    fee_tol_bps = _safe_int(payload.get("fee_tolerance_bps"), 200)  # 2.00%
    fee_tol_cap = _safe_int(payload.get("fee_tolerance_cap_minor"), 10_000)  # KES 100.00

    inflows = [
        x for x in (payload.get("inflows") or [])
        if str(x.get("currency") or currency).upper() == currency
        and _safe_int(x.get("amount_minor")) > 0
    ]
    invoices = [
        inv for inv in (payload.get("invoices") or [])
        if str(inv.get("currency") or currency).upper() == currency
        and _safe_int(inv.get("outstanding_minor")) > 0
    ]

    matches: list[dict[str, Any]] = []
    matched_inflow_ids: set[str] = set()

    for inf in inflows:
        inf_id = str(inf.get("id") or "")
        inf_amt = _safe_int(inf.get("amount_minor"))
        inf_ref = str(inf.get("reference") or "").upper()
        inf_text_tokens = _tokens(
            f"{inf.get('reference', '')} {inf.get('counterparty', '')} {inf.get('description', '')}"
        )
        inf_date = _parse_date(inf.get("occurred_at"))

        candidates: list[dict[str, Any]] = []
        for inv in invoices:
            inv_id = str(inv.get("id") or "")
            inv_out = _safe_int(inv.get("outstanding_minor"))
            inv_ref = str(inv.get("reference") or inv.get("number") or "").upper()
            inv_tokens = _tokens(
                f"{inv_ref} {inv.get('customer_name', '')} {inv.get('customer_phone', '')}"
            )
            inv_date = _parse_date(inv.get("due_date") or inv.get("issued_at"))

            score = 0
            reasons: list[str] = []
            fee_variance_minor = 0

            # 1. Reference match
            if inv_ref and len(inv_ref) >= 3 and (inv_ref in inf_ref or inv_ref.lower() in inf_text_tokens):
                score += 55
                reasons.append(f"Reference matches {inv_ref}")

            # 2. Amount match / M-Pesa fee tolerance
            diff = inv_out - inf_amt
            tol_limit = max(int(inv_out * fee_tol_bps / 10_000), fee_tol_cap)
            if diff == 0:
                score += 35
                reasons.append("Exact amount match")
            elif 0 < diff <= tol_limit:
                score += 28
                fee_variance_minor = diff
                reasons.append(f"Within mobile-money/bank fee tolerance ({diff} minor)")
            elif abs(diff) <= max(100, int(inv_out * 50 / 10_000)):
                score += 20
                fee_variance_minor = diff
                reasons.append("Near-exact amount match")
            elif inf_amt < inv_out and inf_amt >= int(inv_out * 0.25):
                score += 10
                reasons.append("Eligible partial payment")

            # 3. Counterparty fuzzy match
            overlap = inf_text_tokens & inv_tokens
            if overlap:
                pts = min(20, 8 * len(overlap))
                score += pts
                reasons.append(f"Counterparty match ({', '.join(sorted(overlap)[:3])})")

            # 4. Date proximity
            if inf_date and inv_date:
                days_apart = abs((inf_date - inv_date).days)
                if days_apart <= 7:
                    score += 10
                    reasons.append("Within 7 days of invoice date")
                elif days_apart <= 30:
                    score += 5
                    reasons.append("Within 30 days of invoice date")

            if score >= 35:
                confidence = "high" if score >= 75 else "medium" if score >= 50 else "low"
                rec_action = (
                    "auto_allocate"
                    if score >= 75 and fee_variance_minor == 0
                    else "allocate_with_fee_writeoff"
                    if score >= 70 and fee_variance_minor > 0
                    else "manual_review"
                )
                candidates.append(
                    {
                        "invoice_id": inv_id,
                        "invoice_reference": inv_ref or inv_id[:8],
                        "customer_name": str(inv.get("customer_name") or ""),
                        "outstanding_minor": inv_out,
                        "suggested_allocate_minor": min(inf_amt, inv_out),
                        "fee_variance_minor": fee_variance_minor,
                        "score": min(100, score),
                        "confidence": confidence,
                        "recommended_action": rec_action,
                        "reasons": reasons,
                    }
                )

        candidates.sort(key=lambda c: (-c["score"], abs(c["fee_variance_minor"])))
        if candidates:
            top = candidates[0]
            if top["score"] >= 70:
                matched_inflow_ids.add(inf_id)
            matches.append(
                {
                    "inflow_id": inf_id,
                    "source_type": str(inf.get("source_type") or "payment_event"),
                    "reference": str(inf.get("reference") or ""),
                    "counterparty": str(inf.get("counterparty") or ""),
                    "amount_minor": inf_amt,
                    "occurred_at": inf.get("occurred_at"),
                    "best_match": top,
                    "candidates": candidates[:5],
                }
            )

    # 5. Subset-sum installment detection for remaining unmatched inflows (2 or 3 inflows -> 1 invoice)
    remaining = [inf for inf in inflows if str(inf.get("id") or "") not in matched_inflow_ids][:20]
    installment_groups: list[dict[str, Any]] = []
    if len(remaining) >= 2 and invoices:
        for inv in invoices[:25]:
            inv_out = _safe_int(inv.get("outstanding_minor"))
            tol_limit = max(int(inv_out * fee_tol_bps / 10_000), fee_tol_cap)
            found = False
            for r in (2, 3):
                if found or len(remaining) < r:
                    break
                for combo in combinations(remaining, r):
                    total = sum(_safe_int(c.get("amount_minor")) for c in combo)
                    if 0 <= inv_out - total <= tol_limit:
                        installment_groups.append(
                            {
                                "invoice_id": str(inv.get("id") or ""),
                                "invoice_reference": str(inv.get("reference") or inv.get("id", "")[:8]),
                                "customer_name": str(inv.get("customer_name") or ""),
                                "outstanding_minor": inv_out,
                                "inflow_ids": [str(c.get("id") or "") for c in combo],
                                "combined_amount_minor": total,
                                "fee_variance_minor": inv_out - total,
                                "confidence": "high" if total == inv_out else "medium",
                                "reason": f"{r} inflows combine to settle invoice",
                            }
                        )
                        found = True
                        break

    high_count = sum(1 for m in matches if m["best_match"]["confidence"] == "high")
    return {
        "currency": currency,
        "inflows_analyzed": len(inflows),
        "open_invoices": len(invoices),
        "matched_count": len(matches),
        "high_confidence_count": high_count,
        "matches": matches,
        "installment_groups": installment_groups[:10],
    }


def compute_deep_intelligence(payload: dict[str, Any]) -> dict[str, Any]:
    """Compute CFO-grade DSO, DPO, burn, runway, margins, anomalies, Pay mix & health score."""
    currency = str(payload.get("currency") or "KES").upper()
    window_days = max(1, _safe_int(payload.get("window_days"), 90))
    opening_cash = _safe_int(payload.get("cash_balance_minor"), 0)

    invoices = payload.get("invoices") or []
    expenses = payload.get("expenses") or []
    bills = payload.get("procurement_bills") or []
    pay_intents = payload.get("pay_intents") or []
    pay_disputes = payload.get("pay_disputes") or []
    subscriptions = payload.get("subscriptions") or []

    total_invoiced = sum(_safe_int(i.get("total_minor")) for i in invoices)
    total_ar = sum(_safe_int(i.get("outstanding_minor")) for i in invoices)
    overdue_ar = sum(
        _safe_int(i.get("outstanding_minor")) for i in invoices if bool(i.get("overdue"))
    )
    total_expenses = sum(_safe_int(e.get("amount_minor")) for e in expenses)
    total_ap_billed = sum(_safe_int(b.get("total_minor")) for b in bills)
    total_ap_open = sum(_safe_int(b.get("outstanding_minor")) for b in bills)

    # Pay v2 breakdown
    pay_succeeded = [p for p in pay_intents if p.get("status") == "succeeded"]
    pay_volume = sum(_safe_int(p.get("amount_minor")) for p in pay_succeeded)
    pay_fees = sum(_safe_int(p.get("fee_minor")) for p in pay_succeeded)
    pay_review = sum(1 for p in pay_intents if p.get("status") == "requires_review")
    pay_blocked = sum(1 for p in pay_intents if p.get("status") == "blocked")
    rail_mix: dict[str, dict[str, int]] = defaultdict(lambda: {"count": 0, "volume_minor": 0, "fee_minor": 0})
    for p in pay_succeeded:
        rail = str(p.get("rail") or "other")
        rail_mix[rail]["count"] += 1
        rail_mix[rail]["volume_minor"] += _safe_int(p.get("amount_minor"))
        rail_mix[rail]["fee_minor"] += _safe_int(p.get("fee_minor"))

    # Subscriptions MRR
    mrr_minor = 0
    active_subs = 0
    for s in subscriptions:
        if str(s.get("status") or "").lower() in ("active", "trialing"):
            active_subs += 1
            amt = _safe_int(s.get("amount_minor") or s.get("price_minor"))
            interval = str(s.get("billing_interval") or "monthly").lower()
            if interval == "yearly":
                mrr_minor += amt // 12
            elif interval == "quarterly":
                mrr_minor += amt // 3
            elif interval == "weekly":
                mrr_minor += int(amt * 52 / 12)
            else:
                mrr_minor += amt

    # Revenue proxy: max(invoiced, pay_volume) + settled receipts
    revenue_minor = max(total_invoiced, pay_volume)
    total_outflow_minor = total_expenses + total_ap_billed

    # DSO & DPO
    daily_sales = revenue_minor / window_days if revenue_minor > 0 else 0.0
    dso_days = round(total_ar / daily_sales, 1) if daily_sales > 0 else 0.0
    daily_ap = total_ap_billed / window_days if total_ap_billed > 0 else 0.0
    dpo_days = round(total_ap_open / daily_ap, 1) if daily_ap > 0 else 0.0

    # Monthly burn & runway
    months_in_window = max(1.0, window_days / 30.0)
    monthly_revenue_minor = int(round(revenue_minor / months_in_window))
    monthly_expense_minor = int(round(total_outflow_minor / months_in_window))
    monthly_net_burn_minor = max(0, monthly_expense_minor - monthly_revenue_minor)
    effective_cash = opening_cash if opening_cash > 0 else max(0, pay_volume - total_expenses)
    runway_months: float | None = None
    if monthly_net_burn_minor > 0:
        runway_months = round(effective_cash / monthly_net_burn_minor, 1)
    elif effective_cash > 0 and monthly_revenue_minor >= monthly_expense_minor:
        runway_months = 99.0  # Cash-flow positive

    # Net margin
    net_margin_bps = (
        int(round(((revenue_minor - total_outflow_minor) / revenue_minor) * 10_000))
        if revenue_minor > 0
        else 0
    )

    # MoM trend (split expenses/invoices into current 30d vs previous 30d)
    today = _parse_date(payload.get("as_of")) or dt.date.today()
    cur_start = today - dt.timedelta(days=30)
    prev_start = today - dt.timedelta(days=60)

    def _period_sum(rows: list[dict[str, Any]], amt_key: str, date_key: str) -> tuple[int, int]:
        cur_s, prev_s = 0, 0
        for row in rows:
            d = _parse_date(row.get(date_key))
            if not d:
                continue
            val = _safe_int(row.get(amt_key))
            if d >= cur_start:
                cur_s += val
            elif d >= prev_start:
                prev_s += val
        return cur_s, prev_s

    rev_cur, rev_prev = _period_sum(invoices, "total_minor", "issued_at")
    exp_cur, exp_prev = _period_sum(expenses, "amount_minor", "occurred_at")
    rev_mom_bps = int(round(((rev_cur - rev_prev) / rev_prev) * 10_000)) if rev_prev > 0 else 0
    exp_mom_bps = int(round(((exp_cur - exp_prev) / exp_prev) * 10_000)) if exp_prev > 0 else 0

    # Category spend anomaly detection (IQR / Median ratio)
    cat_amounts: dict[str, list[int]] = defaultdict(list)
    for e in expenses:
        cat = str(e.get("category") or "general").strip().lower()
        amt = _safe_int(e.get("amount_minor"))
        if amt > 0:
            cat_amounts[cat].append(amt)

    anomalies: list[dict[str, Any]] = []
    category_breakdown: list[dict[str, Any]] = []
    for cat, vals in sorted(cat_amounts.items(), key=lambda kv: -sum(kv[1])):
        total_cat = sum(vals)
        med = int(statistics.median(vals))
        max_v = max(vals)
        category_breakdown.append(
            {
                "category": cat,
                "count": len(vals),
                "total_minor": total_cat,
                "median_minor": med,
                "max_minor": max_v,
            }
        )
        if len(vals) >= 3 and med > 0 and max_v >= med * 2.5 and (max_v - med) >= 50_000:
            ratio = round(max_v / med, 1)
            anomalies.append(
                {
                    "code": "expense_spike",
                    "severity": "high" if ratio >= 4.0 else "medium",
                    "category": cat,
                    "title": f"Unusual {cat} spend ({ratio}x median)",
                    "detail": f"Single {cat} expense reached {max_v / 100:,.2f} {currency} vs median {med / 100:,.2f} {currency}.",
                    "amount_minor": max_v,
                    "median_minor": med,
                }
            )

    if overdue_ar > 0 and total_ar > 0 and (overdue_ar / total_ar) >= 0.4:
        anomalies.append(
            {
                "code": "overdue_receivables",
                "severity": "high",
                "category": "receivables",
                "title": "High overdue receivables share",
                "detail": f"{round((overdue_ar / total_ar) * 100)}% of open AR is past due.",
                "amount_minor": overdue_ar,
                "median_minor": total_ar,
            }
        )

    if pay_intents and (pay_blocked + pay_review) / len(pay_intents) >= 0.25:
        anomalies.append(
            {
                "code": "radar_friction",
                "severity": "medium",
                "category": "payments",
                "title": "Elevated AfriCore Pay Radar review/block rate",
                "detail": f"{pay_blocked + pay_review} of {len(pay_intents)} payment intents triggered Radar rules.",
                "amount_minor": pay_volume,
                "median_minor": 0,
            }
        )

    # Working capital ratio & composite health score (0-100)
    current_assets = effective_cash + total_ar
    working_capital_ratio = round(current_assets / total_ap_open, 2) if total_ap_open > 0 else None

    health_score = 72
    drivers: list[str] = []
    if net_margin_bps >= 1500:
        health_score += 12
        drivers.append("Healthy net margin (>=15%)")
    elif net_margin_bps < 0:
        health_score -= 15
        drivers.append("Negative net margin in period")
    if dso_days > 45:
        health_score -= 10
        drivers.append(f"Slow collections (DSO {dso_days}d)")
    elif dso_days > 0 and dso_days <= 21:
        health_score += 8
        drivers.append(f"Fast collections (DSO {dso_days}d)")
    if overdue_ar > 0 and total_ar > 0 and overdue_ar / total_ar >= 0.35:
        health_score -= 10
        drivers.append("Overdue AR exceeds 35% of open receivables")
    if mrr_minor > 0:
        health_score += 6
        drivers.append("Recurring subscription MRR active")
    if len(pay_disputes) > 0:
        health_score -= min(12, len(pay_disputes) * 4)
        drivers.append(f"{len(pay_disputes)} open/recorded Pay disputes")
    health_score = max(15, min(100, health_score))

    return {
        "currency": currency,
        "window_days": window_days,
        "health_score": health_score,
        "health_drivers": drivers,
        "kpis": {
            "revenue_minor": revenue_minor,
            "expenses_minor": total_outflow_minor,
            "net_margin_bps": net_margin_bps,
            "dso_days": dso_days,
            "dpo_days": dpo_days,
            "cash_conversion_days": round(dso_days - dpo_days, 1),
            "monthly_revenue_minor": monthly_revenue_minor,
            "monthly_burn_minor": monthly_net_burn_minor,
            "monthly_outflow_minor": monthly_expense_minor,
            "effective_cash_minor": effective_cash,
            "runway_months": runway_months,
            "ar_open_minor": total_ar,
            "ar_overdue_minor": overdue_ar,
            "ap_open_minor": total_ap_open,
            "working_capital_ratio": working_capital_ratio,
            "mrr_minor": mrr_minor,
            "arr_minor": mrr_minor * 12,
            "active_subscriptions": active_subs,
            "revenue_mom_bps": rev_mom_bps,
            "expense_mom_bps": exp_mom_bps,
        },
        "pay_intelligence": {
            "total_intents": len(pay_intents),
            "succeeded_count": len(pay_succeeded),
            "settled_volume_minor": pay_volume,
            "fees_minor": pay_fees,
            "review_count": pay_review,
            "blocked_count": pay_blocked,
            "disputes_count": len(pay_disputes),
            "rail_mix": [
                {"rail": rail, **stats}
                for rail, stats in sorted(rail_mix.items(), key=lambda kv: -kv[1]["volume_minor"])
            ],
        },
        "category_breakdown": category_breakdown[:12],
        "anomalies": anomalies,
    }


def compute_forecast_compare(payload: dict[str, Any]) -> dict[str, Any]:
    """Multi-scenario (conservative/expected/optimistic) forecast + P10/P50/P90 & 13-week view."""
    currency = str(payload.get("currency") or "KES").upper()
    horizon_days = max(7, min(180, _safe_int(payload.get("horizon_days"), 90)))
    starting_balance = _safe_int(payload.get("starting_balance_minor"), 0)
    today = _parse_date(payload.get("as_of")) or dt.date.today()

    invoices = payload.get("open_invoices") or []
    obligations = payload.get("obligations") or []
    ap_bills = payload.get("procurement_bills") or []
    crm_pipeline = payload.get("crm_pipeline") or []
    mrr_minor = _safe_int(payload.get("subscriptions_mrr_minor"), 0)
    daily_baseline_in = _safe_int(payload.get("daily_baseline_inflow_minor"), 0)
    daily_baseline_out = _safe_int(payload.get("daily_baseline_outflow_minor"), 0)
    daily_vol = max(0, _safe_int(payload.get("daily_volatility_minor"), int(daily_baseline_in * 0.25)))

    scenarios_cfg = {
        "conservative": {"collection_bps": 7200, "delay_days": 10, "outflow_bps": 11200, "pipeline_bps": 1500},
        "expected": {"collection_bps": 9000, "delay_days": 3, "outflow_bps": 10000, "pipeline_bps": 3500},
        "optimistic": {"collection_bps": 9800, "delay_days": 0, "outflow_bps": 9200, "pipeline_bps": 5500},
    }

    def _run_scenario(cfg: dict[str, int]) -> dict[str, Any]:
        daily_in = [daily_baseline_in * cfg["collection_bps"] // 10_000 for _ in range(horizon_days)]
        daily_out = [daily_baseline_out * cfg["outflow_bps"] // 10_000 for _ in range(horizon_days)]

        # Open invoices shifted by delay_days
        for inv in invoices:
            amt = _safe_int(inv.get("outstanding_minor"))
            if amt <= 0:
                continue
            due = _parse_date(inv.get("due_date")) or (today + dt.timedelta(days=14))
            idx = max(0, (due - today).days + cfg["delay_days"])
            if 0 <= idx < horizon_days:
                daily_in[idx] += amt * cfg["collection_bps"] // 10_000

        # Recurring MRR distributed on day 1, 31, 61...
        if mrr_minor > 0:
            for d_idx in range(0, horizon_days, 30):
                daily_in[d_idx] += mrr_minor * cfg["collection_bps"] // 10_000

        # Weighted CRM pipeline inflows (mid-horizon)
        for deal in crm_pipeline:
            val = _safe_int(deal.get("value_minor"))
            prob = min(100, max(5, _safe_int(deal.get("probability"), 30)))
            if val <= 0:
                continue
            close = _parse_date(deal.get("expected_close_date")) or (today + dt.timedelta(days=min(30, horizon_days - 1)))
            idx = max(0, (close - today).days + cfg["delay_days"])
            if 0 <= idx < horizon_days:
                daily_in[idx] += (val * prob // 100) * cfg["pipeline_bps"] // 10_000

        # Obligations
        for ob in obligations:
            amt = _safe_int(ob.get("amount_minor"))
            if amt <= 0:
                continue
            due = _parse_date(ob.get("next_due_date")) or (today + dt.timedelta(days=7))
            cadence = str(ob.get("cadence") or "once").lower()
            step = {"weekly": 7, "biweekly": 14, "monthly": 30, "quarterly": 90, "yearly": 365}.get(cadence, 0)
            cur = due
            while (cur - today).days < horizon_days:
                idx = (cur - today).days
                if idx >= 0:
                    daily_out[idx] += amt * cfg["outflow_bps"] // 10_000
                if step <= 0:
                    break
                cur = cur + dt.timedelta(days=step)

        # Procurement AP bills
        for bill in ap_bills:
            amt = _safe_int(bill.get("outstanding_minor"))
            if amt <= 0:
                continue
            due = _parse_date(bill.get("due_date")) or (today + dt.timedelta(days=15))
            idx = max(0, (due - today).days)
            if 0 <= idx < horizon_days:
                daily_out[idx] += amt * cfg["outflow_bps"] // 10_000

        # Build cumulative series + weekly buckets
        bal = starting_balance
        lowest_bal = starting_balance
        lowest_date = today.isoformat()
        zero_cash_date: str | None = None
        weekly: list[dict[str, Any]] = []
        week_in, week_out = 0, 0
        for i in range(horizon_days):
            bal += daily_in[i] - daily_out[i]
            week_in += daily_in[i]
            week_out += daily_out[i]
            cur_date = (today + dt.timedelta(days=i + 1)).isoformat()
            if bal < lowest_bal:
                lowest_bal = bal
                lowest_date = cur_date
            if bal < 0 and zero_cash_date is None:
                zero_cash_date = cur_date
            if (i + 1) % 7 == 0 or i == horizon_days - 1:
                spread = int(daily_vol * math.sqrt(i + 1) * 1.28)
                weekly.append(
                    {
                        "week": len(weekly) + 1,
                        "date": cur_date,
                        "inflow_minor": week_in,
                        "outflow_minor": week_out,
                        "net_minor": week_in - week_out,
                        "balance_minor": bal,
                        "p10_balance_minor": bal - spread,
                        "p50_balance_minor": bal,
                        "p90_balance_minor": bal + spread,
                    }
                )
                week_in, week_out = 0, 0

        return {
            "inflow_total_minor": sum(daily_in),
            "outflow_total_minor": sum(daily_out),
            "net_change_minor": sum(daily_in) - sum(daily_out),
            "ending_balance_minor": bal,
            "lowest_balance_minor": lowest_bal,
            "lowest_balance_date": lowest_date,
            "zero_cash_date": zero_cash_date,
            "weekly": weekly,
        }

    results = {name: _run_scenario(cfg) for name, cfg in scenarios_cfg.items()}
    return {
        "currency": currency,
        "horizon_days": horizon_days,
        "starting_balance_minor": starting_balance,
        "as_of": today.isoformat(),
        "scenarios": results,
    }


def classify_cash_flow_statement(payload: dict[str, Any]) -> dict[str, Any]:
    """Classify inflows/outflows into Operating, Investing, and Financing cash flow buckets."""
    currency = str(payload.get("currency") or "KES").upper()
    inflows = payload.get("inflows") or []
    outflows = payload.get("outflows") or []
    obligations = payload.get("obligations") or []

    investing_kw = {"equipment", "asset", "hardware", "vehicle", "machinery", "capex", "property", "investment"}
    financing_kw = {"loan", "debt", "equity", "dividend", "repayment", "capital", "interest", "investor"}

    def _bucket(category: str, desc: str) -> str:
        toks = _tokens(f"{category} {desc}")
        if toks & financing_kw:
            return "financing"
        if toks & investing_kw:
            return "investing"
        return "operating"

    buckets = {
        "operating": {"inflow_minor": 0, "outflow_minor": 0, "net_minor": 0},
        "investing": {"inflow_minor": 0, "outflow_minor": 0, "net_minor": 0},
        "financing": {"inflow_minor": 0, "outflow_minor": 0, "net_minor": 0},
    }

    for row in inflows:
        amt = _safe_int(row.get("amount_minor"))
        if amt <= 0:
            continue
        b = _bucket(str(row.get("category") or ""), str(row.get("description") or ""))
        buckets[b]["inflow_minor"] += amt

    for row in outflows:
        amt = _safe_int(row.get("amount_minor"))
        if amt <= 0:
            continue
        b = _bucket(str(row.get("category") or ""), str(row.get("description") or ""))
        buckets[b]["outflow_minor"] += amt

    for b in buckets.values():
        b["net_minor"] = b["inflow_minor"] - b["outflow_minor"]

    monthly_recurring_minor = 0
    for ob in obligations:
        if str(ob.get("status") or "active") != "active":
            continue
        amt = _safe_int(ob.get("amount_minor"))
        cadence = str(ob.get("cadence") or "monthly").lower()
        if cadence == "weekly":
            monthly_recurring_minor += int(amt * 52 / 12)
        elif cadence == "biweekly":
            monthly_recurring_minor += int(amt * 26 / 12)
        elif cadence == "monthly":
            monthly_recurring_minor += amt
        elif cadence == "quarterly":
            monthly_recurring_minor += amt // 3
        elif cadence == "yearly":
            monthly_recurring_minor += amt // 12

    net_total = sum(b["net_minor"] for b in buckets.values())
    return {
        "currency": currency,
        "operating": buckets["operating"],
        "investing": buckets["investing"],
        "financing": buckets["financing"],
        "net_cash_movement_minor": net_total,
        "monthly_recurring_obligations_minor": monthly_recurring_minor,
        "annual_recurring_obligations_minor": monthly_recurring_minor * 12,
    }


def dispatch(payload: dict[str, Any]) -> dict[str, Any]:
    op = str(payload.get("op") or "")
    if op == "smart_reconcile_match":
        return smart_reconcile_match(payload)
    if op == "compute_deep_intelligence":
        return compute_deep_intelligence(payload)
    if op == "compute_forecast_compare":
        return compute_forecast_compare(payload)
    if op == "classify_cash_flow_statement":
        return classify_cash_flow_statement(payload)
    raise ValueError(f"Unsupported services_engine op: {op}")


def main() -> None:
    raw = sys.stdin.read().strip()
    payload = json.loads(raw) if raw else {}
    result = dispatch(payload)
    sys.stdout.write(json.dumps(result))


if __name__ == "__main__":
    main()
