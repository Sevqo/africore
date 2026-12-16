import unittest
from engines.domain.pay_engine import (
    compute_payment_splits,
    evaluate_radar_risk,
    score_rail_routing,
    summarize_pay_treasury,
)


class PayEngineTests(unittest.TestCase):
    def test_rail_routing_recommends_mpesa_for_kes(self):
        res = score_rail_routing({"currency": "KES", "amount_minor": 250_000})
        self.assertIsNotNone(res["recommended_rail"])
        ids = [r["id"] for r in res["rails"]]
        self.assertIn("mpesa_stk", ids)
        self.assertNotIn("mtn_momo", ids)  # MTN MoMo is UGX/RWF, not KES

    def test_radar_blocks_above_custom_rule_threshold(self):
        res = evaluate_radar_risk(
            {
                "amount_minor": 600_000,
                "currency": "KES",
                "rail": "card_3ds",
                "rules": [
                    {
                        "id": "r1",
                        "name": "Block over 5000 KES",
                        "rule_type": "max_amount_minor",
                        "threshold_minor": 500_000,
                        "action": "block",
                        "enabled": True,
                    }
                ],
                "recent_intents": [],
            }
        )
        self.assertEqual(res["verdict"], "block")
        self.assertGreaterEqual(res["risk_score"], 50)
        self.assertEqual(len(res["matched_rules"]), 1)

    def test_splits_preserve_exact_integer_minor_sum(self):
        res = compute_payment_splits(
            {
                "amount_minor": 100_001,
                "fee_minor": 1_000,
                "split_rules": [
                    {"id": "s1", "recipient_name": "Supplier A", "share_type": "bps", "share_bps": 3333, "enabled": True},
                    {"id": "s2", "recipient_name": "Affiliate B", "share_type": "fixed_minor", "fixed_minor": 5000, "enabled": True},
                ],
            }
        )
        self.assertTrue(res["balanced"])
        self.assertEqual(
            res["fee_minor"] + res["splits_total_minor"] + res["merchant_net_minor"],
            100_001,
        )

    def test_treasury_summary_aggregates_cleanly(self):
        res = summarize_pay_treasury(
            {
                "currency": "KES",
                "intents": [
                    {"currency": "KES", "amount_minor": 100_000, "fee_minor": 1_000, "status": "succeeded", "rail": "mpesa_stk"},
                    {"currency": "KES", "amount_minor": 50_000, "fee_minor": 500, "status": "requires_review", "rail": "card_3ds"},
                    {"currency": "KES", "amount_minor": 20_000, "fee_minor": 200, "status": "failed", "rail": "airtel_money"},
                ],
                "disputes": [
                    {"currency": "KES", "amount_minor": 10_000, "status": "opened"},
                ],
            }
        )
        self.assertEqual(res["gross_volume_minor"], 100_000)
        self.assertEqual(res["provider_fees_minor"], 1_000)
        self.assertEqual(res["net_settlement_minor"], 99_000)
        self.assertEqual(res["pending_review_minor"], 50_000)
        self.assertEqual(res["disputed_open_minor"], 10_000)
        self.assertEqual(res["approval_rate_bps"], 5000)


if __name__ == "__main__":
    unittest.main()
