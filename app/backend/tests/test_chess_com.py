import asyncio
import os
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import chess.pgn  # noqa: E402

from chess_com import (  # noqa: E402
    ChessComError,
    fetch_pgn_from_url,
    parse_chesscom_url,
)


class TestUrlParsing(unittest.TestCase):
    def test_live_url(self):
        parsed = parse_chesscom_url("https://www.chess.com/game/live/147381135106")
        self.assertEqual(parsed.game_id, "147381135106")
        self.assertEqual(parsed.game_type, "live")
        self.assertIsNone(parsed.username)

    def test_daily_and_analysis_urls(self):
        p1 = parse_chesscom_url("https://www.chess.com/game/daily/99887766")
        self.assertEqual((p1.game_id, p1.game_type), ("99887766", "daily"))
        p2 = parse_chesscom_url(
            "https://www.chess.com/analysis/game/live/123456/789012?username=hikaru"
        )
        self.assertEqual(p2.game_id, "123456")
        self.assertEqual(p2.username, "hikaru")

    def test_scheme_optional_and_username_override(self):
        parsed = parse_chesscom_url(
            "chess.com/game/live/55555555",
            username_override="MagnusCarlsen",
            year_override=2024,
            month_override=1,
        )
        self.assertEqual(parsed.username, "MagnusCarlsen")
        self.assertEqual((parsed.year, parsed.month), (2024, 1))

    def test_invalid_urls_rejected(self):
        bad = [
            "",
            "https://example.com/game/live/123",
            "https://chess.com.evil.org/game/live/123",
            "https://www.chess.com/",
            "not a url at all",
            "https://www.chess.com/game/live/abc",
        ]
        for u in bad:
            with self.assertRaises(ChessComError, msg=u) as ctx:
                parse_chesscom_url(u)
            self.assertEqual(ctx.exception.message, "Please provide a valid Chess.com game URL")


class TestPubApiFetch(unittest.TestCase):
    def test_live_fetch_with_username(self):
        # Real public game from Hikaru's December 2025 PubAPI archive.
        pgn, parsed, src = asyncio.run(
            fetch_pgn_from_url(
                "https://www.chess.com/game/live/147381135106",
                username="hikaru",
                year=2025,
                month=12,
            )
        )
        game = chess.pgn.read_game(__import__("io").StringIO(pgn))
        self.assertIsNotNone(game)
        self.assertEqual(src, "https://www.chess.com/game/live/147381135106")
        self.assertIn("chess.com/game/", game.headers.get("Link") or "")

    def test_missing_username_returns_exact_spec_error(self):
        with self.assertRaises(ChessComError) as ctx:
            asyncio.run(
                fetch_pgn_from_url(
                    "https://www.chess.com/game/live/147381135106", year=2025, month=12
                )
            )
        # Cloudflare may block the web fallback from datacenter IPs; PubAPI alone cannot
        # resolve numeric IDs without a player. Either way message matches spec.
        self.assertEqual(
            ctx.exception.message,
            "Could not fetch game. Check URL or paste PGN manually.",
        )


if __name__ == "__main__":
    unittest.main()
