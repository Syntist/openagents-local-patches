from unittest.mock import patch
import os
from app.services.local_quota import routing_limits


def test_shared_pools():
    agents = {"a": ("codex", None, "me"), "b": ("codex", None, "me"),
              "auto": ("antigravity", None, "me"),
              "c": ("antigravity", "Claude Sonnet", "me"),
              "g": ("antigravity", "Gemini", "me"),
              "other": ("codex", None, "else")}
    def snapshot(*labels):
        return {"windows": [dict(label=l, left=0) for l in labels]}
    with patch.dict(os.environ, LOCAL_QUOTA_WORKSPACE="w", LOCAL_QUOTA_OWNER="me"), \
            patch("app.services.local_quota._snapshot") as read:
        assert routing_limits("other", agents) == (set(), False)
        read.assert_not_called()
        for label in ("Weekly", "Session · 5 hours"):
            read.side_effect = [snapshot(label), None]
            assert routing_limits("w", agents) == ({"a", "b"}, True)
        third = "Claude and GPT models · 5 hours"
        gem = "Gemini Models · Weekly"
        for labels, expected in [((third,), {"c"}), ((gem,), {"g"}),
                                 ((gem, third), {"auto", "c", "g"}), ((), set())]:
            read.side_effect = [None, snapshot(*labels)]
            assert routing_limits("w", agents) == (expected, False)
        read.side_effect = [{"windows": [dict(label="Weekly", left=0, reset=1)]}, None]
        assert routing_limits("w", agents) == (set(), False)
