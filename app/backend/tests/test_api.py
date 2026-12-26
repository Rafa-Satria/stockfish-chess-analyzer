import os
import sys
import time
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient  # noqa: E402
from main import app  # noqa: E402


class TestApiContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._cm = TestClient(app)
        cls.client = cls._cm.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls._cm.__exit__(None, None, None)

    def test_health(self):
        r = self.client.get("/api/health")
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertIn("stockfish", body)
        self.assertIn("available", body["stockfish"])

    def test_sync_analyze_pgn_schema(self):
        pgn = '[Event "API Test"]\n[White "Alice"]\n[Black "Bob"]\n[Date "2024.01.15"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 1-0'
        r = self.client.post("/api/analyze-pgn", json={"pgn": pgn, "depth": 10})
        self.assertEqual(r.status_code, 200, r.text)
        data = r.json()
        self.assertTrue(data["success"])
        self.assertEqual(data["game"]["white"], "Alice")
        self.assertEqual(data["game"]["date"], "2024-01-15")
        self.assertEqual(len(data["analysis"]), 5)
        item = data["analysis"][0]
        for key in (
            "moveNumber", "player", "san", "fen", "evaluation",
            "bestMove", "classification", "centipawnLoss", "pv",
        ):
            self.assertIn(key, item)
        self.assertIn("white", data["accuracy"])
        self.assertIn("black", data["accuracy"])

    def test_invalid_url_exact_message(self):
        r = self.client.post("/api/analyze", json={"url": "https://lichess.org/abcd1234"})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json()["detail"], "Please provide a valid Chess.com game URL")

    def test_invalid_pgn_returns_422(self):
        r = self.client.post("/api/analyze-pgn", json={"pgn": "hello world not chess", "depth": 10})
        self.assertEqual(r.status_code, 422)

    def test_async_job_progress_and_completion(self):
        pgn = '[Event "Job"]\n[White "A"]\n[Black "B"]\n[Result "*"]\n\n1. e4 e5 2. Nf3 Nc6 3. d4 d6 *'
        r = self.client.post("/api/jobs", json={"pgn": pgn, "depth": 10})
        self.assertEqual(r.status_code, 202)
        job_id = r.json()["jobId"]
        deadline = time.time() + 30
        final = None
        while time.time() < deadline:
            s = self.client.get(f"/api/jobs/{job_id}").json()
            if s["status"] in ("completed", "failed", "cancelled"):
                final = s
                break
            time.sleep(0.1)
        self.assertIsNotNone(final, "job did not finish in time")
        self.assertEqual(final["status"], "completed", final)
        self.assertEqual(final["progress"]["percent"], 100)
        self.assertEqual(len(final["result"]["analysis"]), 6)

    def test_ambiguous_job_rejected(self):
        r = self.client.post("/api/jobs", json={"url": "https://www.chess.com/game/live/1", "pgn": "1. e4"})
        self.assertEqual(r.status_code, 400)


if __name__ == "__main__":
    unittest.main()
