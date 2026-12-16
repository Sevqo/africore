import unittest

from domain.services_engine import (
    classify_cash_flow_statement,
    compute_deep_intelligence,
    compute_forecast_compare,
    smart_reconcile_match,
)


class ServicesEngineTests(unittest.TestCase):
    def test_smart_reconcile_exact_fee_tolerance_and_installments(self):
        result = smart_reconcile_match(
            {
                "currency": "KES",
                "inflows": [
                    {
                        "id": "inf-1",
                        "source_type": "payment_event",
                        "reference": "MPESA INV-1001",
                        "counterparty": "Acme Traders",
                        "amount_minor": 495_000,  # KES 4,950 (50 KES M-Pesa fee on 5,000 invoice)
                        "occurred_at": "2026-12-10",
                    },
                    {
                        "id": "inf-2",
                        "source_type": "transaction",
                        "reference": "TXN-A",
                        "counterparty": "Savannah Co",
                        "amount_minor": 100_000,
                        "occurred_at": "2026-12-11",
                    },
                    {
                        "id": "inf-3",
                        "source_type": "transaction",
                        "reference": "TXN-B",
                        "counterparty": "Savannah Co",
                        "amount_minor": 150_000,
                        "occurred_at": "2026-12-12",
                    },
                ],
                "invoices": [
                    {
                        "id": "inv-1",
                        "reference": "INV-1001",
                        "customer_name": "Acme Traders",
                        "outstanding_minor": 500_000,
                        "currency": "KES",
                        "due_date": "2026-12-12",
                    },
                    {
                        "id": "inv-2",
                        "reference": "INV-2002",
                        "customer_name": "Savannah Co",
                        "outstanding_minor": 250_000,
                        "currency": "KES",
                        "due_date": "2026-12-15",
                    },
                ],
            }
        )
        self.assertEqual(result["matched_count"], 3)
        top = next(m for m in result["matches"] if m["inflow_id"] == "inf-1")
        self.assertEqual(top["best_match"]["invoice_id"], "inv-1")
        self.assertEqual(top["best_match"]["fee_variance_minor"], 5_000)
        self.assertEqual(top["best_match"]["recommended_action"], "allocate_with_fee_writeoff")
        self.assertTrue(any(g["invoice_id"] == "inv-2" for g in result["installment_groups"]))

    def test_deep_intelligence_metrics_and_anomalies(self):
        res = compute_deep_intelligence(
            {
                "currency": "KES",
                "window_days": 90,
                "cash_balance_minor": 1_200_000,
                "as_of": "2026-12-15",
                "invoices": [
                    {"total_minor": 900_000, "outstanding_minor": 300_000, "overdue": True, "issued_at": "2026-12-01"},
                    {"total_minor": 600_000, "outstanding_minor": 0, "overdue": False, "issued_at": "2026-11-05"},
                ],
                "expenses": [
                    {"category": "logistics", "amount_minor": 40_000, "occurred_at": "2026-11-10"},
                    {"category": "logistics", "amount_minor": 42_000, "occurred_at": "2026-11-20"},
                    {"category": "logistics", "amount_minor": 250_000, "occurred_at": "2026-12-10"},
                ],
                "procurement_bills": [
                    {"total_minor": 300_000, "outstanding_minor": 150_000},
                ],
                "pay_intents": [
                    {"status": "succeeded", "rail": "mpesa_stk", "amount_minor": 800_000, "fee_minor": 4_000},
                ],
                "subscriptions": [
                    {"status": "active", "amount_minor": 120_000, "billing_interval": "monthly"},
                ],
            }
        )
        self.assertGreater(res["kpis"]["dso_days"], 0)
        self.assertEqual(res["kpis"]["mrr_minor"], 120_000)
        self.assertEqual(res["kpis"]["arr_minor"], 1_440_000)
        self.assertTrue(any(a["code"] == "expense_spike" for a in res["anomalies"]))
        self.assertGreaterEqual(res["health_score"], 15)
        self.assertLessEqual(res["health_score"], 100)

    def test_forecast_compare_multi_scenario_and_bands(self):
        res = compute_forecast_compare(
            {
                "currency": "KES",
                "horizon_days": 90,
                "starting_balance_minor": 200_000,
                "as_of": "2026-12-15",
                "open_invoices": [{"outstanding_minor": 300_000, "due_date": "2026-12-25"}],
                "obligations": [{"amount_minor": 180_000, "next_due_date": "2026-12-20", "cadence": "monthly"}],
                "subscriptions_mrr_minor": 100_000,
            }
        )
        self.assertIn("conservative", res["scenarios"])
        self.assertIn("expected", res["scenarios"])
        self.assertIn("optimistic", res["scenarios"])
        self.assertGreater(
            res["scenarios"]["optimistic"]["ending_balance_minor"],
            res["scenarios"]["conservative"]["ending_balance_minor"],
        )
        self.assertGreaterEqual(len(res["scenarios"]["expected"]["weekly"]), 12)

    def test_cash_flow_statement_classification(self):
        res = classify_cash_flow_statement(
            {
                "currency": "KES",
                "inflows": [
                    {"category": "sales", "description": "Invoice settlement", "amount_minor": 500_000},
                    {"category": "loan", "description": "Working capital loan", "amount_minor": 200_000},
                ],
                "outflows": [
                    {"category": "rent", "description": "Office rent", "amount_minor": 100_000},
                    {"category": "equipment", "description": "POS hardware purchase", "amount_minor": 80_000},
                ],
                "obligations": [
                    {"status": "active", "amount_minor": 100_000, "cadence": "monthly"},
                ],
            }
        )
        self.assertEqual(res["operating"]["net_minor"], 400_000)
        self.assertEqual(res["investing"]["net_minor"], -80_000)
        self.assertEqual(res["financing"]["net_minor"], 200_000)
        self.assertEqual(res["net_cash_movement_minor"], 520_000)
        self.assertEqual(res["monthly_recurring_obligations_minor"], 100_000)


if __name__ == "__main__":
    unittest.main()
