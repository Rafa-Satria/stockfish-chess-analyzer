"""Unit tests for CPL sign math, classification thresholds, and real Stockfish runs."""

import os
import sys
import threading
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from analyzer import (  # noqa: E402
    AnalysisCancelledError,
    StockfishManager,
    analyze_pgn,
    classify_cpl,
)


class TestThresholds(unittest.TestCase):
    def test_spec_boundaries(self):
        cases = [
            (0, "Best"),
            (10, "Best"),
            (11, "Excellent"),
            (25, "Excellent"),
            (26, "Good"),
            (50, "Good"),
            (51, "Inaccuracy"),
            (100, "Inaccuracy"),
            (101, "Mistake"),
            (300, "Mistake"),
            (301, "Blunder"),
            (900, "Blunder"),
        ]
        for cpl, expected in cases:
            self.assertEqual(classify_cpl(cpl), expected, f"CPL={cpl}")


class TestStockfishAnalysis(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manager = StockfishManager(pool_size=1)
        if not cls.manager.status()["available"]:
            raise unittest.SkipTest("Stockfish binary not installed")

    @classmethod
    def tearDownClass(cls):
        cls.manager.close_all()

    def test_white_blunder_has_positive_cpl(self):
        pgn = (
            '[Event "Test"]\n[Site "Local"]\n[White "White"]\n[Black "Black"]\n'
            '[Result "*"]\n\n1. e4 e5 2. Qh5 Nc6 3. Qxf7+ Kxf7 *'
        )
        res = analyze_pgn(pgn, depth=14, manager=self.manager)
        self.assertTrue(res["success"])
        self.assertEqual(len(res["analysis"]), 6)
        self.assertEqual(len(res["evalHistory"]), 7)
        m3 = res["analysis"][4]
        self.assertEqual(m3["san"], "Qxf7+")
        self.assertEqual(m3["player"], "white")
        self.assertEqual(m3["classification"], "Blunder")
        self.assertGreater(m3["centipawnLoss"], 300)
        self.assertLess(m3["evaluation"], -3.0)
        self.assertIsNotNone(m3["bestMoveUci"])
        self.assertTrue(m3["pv"])
        self.assertTrue(m3["pvAfter"])
        # Exact best move has zero/near-zero loss and Best classification.
        move1 = res["analysis"][0]
        self.assertIn(move1["classification"], ("Best", "Excellent", "Good"))

    def test_black_blunder_has_positive_cpl(self):
        pgn = (
            '[Event "Test"]\n[White "W"]\n[Black "B"]\n[Result "1-0"]\n\n'
            "1. e4 e5 2. g3 Qh4 3. gxh4 1-0"
        )
        res = analyze_pgn(pgn, depth=14, manager=self.manager)
        black_blunder = res["analysis"][3]
        self.assertEqual(black_blunder["san"], "Qh4")
        self.assertEqual(black_blunder["player"], "black")
        self.assertEqual(black_blunder["classification"], "Blunder")
        self.assertGreater(black_blunder["centipawnLoss"], 400)
        self.assertGreater(black_blunder["evaluation"], 4.0)
        self.assertNotEqual(black_blunder["bestMoveUci"], black_blunder["uci"])
        # White's recapture of the queen should NOT be penalized (regression for POV sign bug).
        recapture = res["analysis"][4]
        self.assertEqual(recapture["san"], "gxh4")
        self.assertLessEqual(recapture["centipawnLoss"], 50)
        self.assertIn(recapture["classification"], ("Best", "Excellent", "Good"))

    def test_checkmate_position_handled_without_engine_crash(self):
        pgn = '[Event "Mate"]\n[White "A"]\n[Black "B"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nd4 4. Qxf7# *'
        # Note: final move is mate -> after-position is terminal checkmate; also test Fool's mate for black.
        res = analyze_pgn(
            '[Event "FM"]\n[White "A"]\n[Black "B"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1',
            depth=10,
            manager=self.manager,
        )
        last = res["analysis"][-1]
        self.assertEqual(last["san"], "Qh4#")
        self.assertTrue(res["evalHistory"][-1] < -10)
        _ = pgn

    def test_cancellation_between_moves(self):
        cancel = threading.Event()
        calls = {"n": 0}

        def cb(cur, total, san):
            calls["n"] += 1
            if cur >= 2:
                cancel.set()

        pgn = '[Event "C"]\n[Result "*"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 *'
        with self.assertRaises(AnalysisCancelledError):
            analyze_pgn(pgn, depth=10, manager=self.manager, progress_cb=cb, cancel_event=cancel)


if __name__ == "__main__":
    unittest.main()
