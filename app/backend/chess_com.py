"""Chess.com URL parsing and PGN retrieval via the official PubAPI.

Official PubAPI monthly archives are the primary source. Chess.com numeric game URLs
(/game/live/123) do not embed a username or date, so this module supports:
  1. Explicit username (+ optional year/month) lookup against PubAPI archives.
  2. Username/date hints embedded in query params or the public game page (when reachable).
  3. Best-effort direct PGN recovery from the public game page, with a clear manual-PGN
     fallback message when Cloudflare blocks server-side page access.
"""

from __future__ import annotations

import asyncio
import datetime as dt
import json
import logging
import os
import re
import time
from dataclasses import dataclass
from typing import Any, Optional
from urllib.parse import parse_qs, urlsplit

import httpx

logger = logging.getLogger(__name__)

INVALID_URL_MESSAGE = "Please provide a valid Chess.com game URL"
GAME_NOT_FOUND_MESSAGE = "Could not fetch game. Check URL or paste PGN manually."
RATE_LIMIT_MESSAGE = "Chess.com API rate limit. Wait 5 minutes or paste PGN."

USERNAME_RE = re.compile(r"^[A-Za-z0-9_-]{1,25}$")
GAME_PATH_RE = re.compile(r"^/(?:analysis/)?games?/(?:(live|daily|view)/)?(\d+)(?:/|$)")
PGN_GAME_LINK_RE_TEMPLATE = r"(?:live|daily|game)/{game_id}(?:\D|$)"

_MONTH_CACHE_TTL_SECONDS = 30 * 60
_month_cache: dict[tuple[str, int, int], tuple[float, list[dict[str, Any]]]] = {}
_month_locks: dict[tuple[str, int, int], asyncio.Lock] = {}


class ChessComError(Exception):
    def __init__(
        self,
        message: str,
        *,
        status_code: int = 502,
        code: str = "CHESSCOM_ERROR",
        hint: Optional[str] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.code = code
        self.hint = hint


@dataclass(frozen=True)
class ParsedGameUrl:
    game_id: str
    game_type: str  # "live" | "daily" | "view"
    username: Optional[str]
    year: Optional[int]
    month: Optional[int]
    canonical_url: str


def _valid_username(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    value = value.strip()
    return value if USERNAME_RE.match(value) else None


def _valid_year(value: Optional[int]) -> Optional[int]:
    if value is None:
        return None
    return int(value) if 1990 <= int(value) <= 2100 else None


def _valid_month(value: Optional[int]) -> Optional[int]:
    if value is None:
        return None
    return int(value) if 1 <= int(value) <= 12 else None


def parse_chesscom_url(
    raw_url: str,
    *,
    username_override: Optional[str] = None,
    year_override: Optional[int] = None,
    month_override: Optional[int] = None,
) -> ParsedGameUrl:
    """Parse and validate a Chess.com game URL, extracting game ID and optional hints."""
    if not raw_url or not raw_url.strip():
        raise ChessComError(INVALID_URL_MESSAGE, status_code=400, code="INVALID_URL")

    text = raw_url.strip()
    if not re.match(r"^https?://", text, re.IGNORECASE):
        text = "https://" + text

    try:
        parts = urlsplit(text)
        host = (parts.hostname or "").lower()
    except ValueError:
        raise ChessComError(INVALID_URL_MESSAGE, status_code=400, code="INVALID_URL") from None

    if not (host == "chess.com" or host.endswith(".chess.com")):
        raise ChessComError(INVALID_URL_MESSAGE, status_code=400, code="INVALID_URL")

    match = GAME_PATH_RE.match(parts.path)
    if not match:
        raise ChessComError(INVALID_URL_MESSAGE, status_code=400, code="INVALID_URL")

    game_type = match.group(1) or "live"
    game_id = match.group(2)
    query = parse_qs(parts.query)

    query_username = _valid_username(
        (query.get("username") or query.get("player") or [None])[0]
    )
    username = (
        _valid_username(username_override)
        or query_username
        or None
    )
    if username_override and not _valid_username(username_override):
        raise ChessComError(
            "Invalid Chess.com username format.",
            status_code=400,
            code="INVALID_USERNAME",
            hint="Chess.com usernames use 1-25 letters, numbers, hyphens, or underscores.",
        )

    year = _valid_year(year_override)
    month = _valid_month(month_override)
    if year is None:
        q_year = (query.get("year") or [None])[0]
        year = _valid_year(int(q_year)) if q_year and q_year.isdigit() else None
    if month is None:
        q_month = (query.get("month") or [None])[0]
        month = _valid_month(int(q_month)) if q_month and q_month.isdigit() else None

    if (year is None) != (month is None):
        raise ChessComError(
            INVALID_URL_MESSAGE,
            status_code=400,
            code="INCOMPLETE_MONTH",
            hint="Provide both year and month together, or leave both blank.",
        )

    canonical_url = f"https://www.chess.com/game/{game_type}/{game_id}"
    return ParsedGameUrl(
        game_id=game_id,
        game_type=game_type,
        username=username,
        year=year,
        month=month,
        canonical_url=canonical_url,
    )


def _game_matches(game: dict[str, Any], game_id: str) -> bool:
    url = str(game.get("url") or "").rstrip("/")
    if url and url.endswith("/" + game_id):
        return True
    if game.get("uuid") == game_id or str(game.get("game_id") or "") == game_id:
        return True
    pgn = str(game.get("pgn") or "")
    if not pgn:
        return False
    pattern = PGN_GAME_LINK_RE_TEMPLATE.format(game_id=re.escape(game_id))
    return re.search(pattern, pgn) is not None


async def _get_month_games(
    client: httpx.AsyncClient, username: str, year: int, month: int
) -> list[dict[str, Any]]:
    key = (username.lower(), year, month)
    now = time.monotonic()
    cached = _month_cache.get(key)
    if cached and now - cached[0] < _MONTH_CACHE_TTL_SECONDS:
        return cached[1]

    lock = _month_locks.setdefault(key, asyncio.Lock())
    async with lock:
        cached = _month_cache.get(key)
        if cached and time.monotonic() - cached[0] < _MONTH_CACHE_TTL_SECONDS:
            return cached[1]
        api_url = (
            f"https://api.chess.com/pub/player/"
            f"{username.lower()}/games/{year:04d}/{month:02d}"
        )
        try:
            resp = await client.get(api_url)
        except httpx.RequestError:
            return []

        if resp.status_code == 429:
            raise ChessComError(
                RATE_LIMIT_MESSAGE, status_code=429, code="RATE_LIMIT"
            )
        if resp.status_code == 404:
            games: list[dict[str, Any]] = []
        elif resp.status_code >= 400:
            return []
        else:
            try:
                payload = resp.json()
            except ValueError:
                return []
            games = payload.get("games", []) if isinstance(payload, dict) else []
            if not isinstance(games, list):
                games = []

        _month_cache[key] = (time.monotonic(), games)
        return games


async def _get_archive_months(
    client: httpx.AsyncClient, username: str
) -> Optional[list[tuple[int, int]]]:
    api_url = f"https://api.chess.com/pub/player/{username.lower()}/games/archives"
    try:
        resp = await client.get(api_url)
    except httpx.RequestError:
        return None
    if resp.status_code == 429:
        raise ChessComError(RATE_LIMIT_MESSAGE, status_code=429, code="RATE_LIMIT")
    if resp.status_code >= 400:
        return None
    try:
        archives = resp.json().get("archives", [])
    except ValueError:
        return None

    months: list[tuple[int, int]] = []
    for url in archives:
        m = re.search(r"/games/(\d{4})/(\d{1,2})/?$", str(url))
        if m:
            months.append((int(m.group(1)), int(m.group(2))))
    # PubAPI archives can lag the in-progress current month; ensure it is searchable.
    today = dt.datetime.now(tz=dt.timezone.utc)
    current_ym = (today.year, today.month)
    if current_ym not in months:
        months.append(current_ym)
    months.sort(reverse=True)
    return months


async def _search_username_archives(
    client: httpx.AsyncClient,
    username: str,
    game_id: str,
    year: Optional[int],
    month: Optional[int],
    max_months: int,
) -> tuple[Optional[str], Optional[dict[str, Any]]]:
    """Search a player's PubAPI monthly archives, newest first in small batches."""
    months = await _get_archive_months(client, username)
    if months is None:
        # Fallback direct current month attempt (e.g., brand-new account or transient archives failure).
        today = dt.datetime.now(tz=dt.timezone.utc)
        months = [(today.year, today.month)]

    if year is not None and month is not None:
        target_months = [(year, month)]
    else:
        target_months = months[:max_months]

    # Return immediately on first match while cancelling outstanding batch requests.
    for i in range(0, len(target_months), 4):
        batch = target_months[i : i + 4]
        tasks = [
            asyncio.create_task(_get_month_games(client, username, y, m))
            for (y, m) in batch
        ]
        try:
            for completed in asyncio.as_completed(tasks):
                games = await completed
                for g in games:
                    if _game_matches(g, game_id):
                        pgn = g.get("pgn")
                        if isinstance(pgn, str) and pgn.strip():
                            return pgn, g
        finally:
            for t in tasks:
                if not t.done():
                    t.cancel()
            # Allow cancellation cleanup to settle without surfacing CancelledError.
            if tasks:
                await asyncio.gather(*tasks, return_exceptions=True)
    return None, None


def _extract_pgn_from_text(text: str) -> Optional[str]:
    """Find a PGN string inside JSON or HTML-embedded JSON payloads."""
    # Direct JSON objects.
    try:
        data = json.loads(text)
    except ValueError:
        data = None

    def walk(node: Any, depth: int = 0) -> Optional[str]:
        if depth > 8:
            return None
        if isinstance(node, dict):
            for key in ("pgn", "PGN"):
                val = node.get(key)
                if isinstance(val, str) and "[Event" in val and len(val) > 40:
                    return val
            for val in node.values():
                found = walk(val, depth + 1)
                if found:
                    return found
        elif isinstance(node, list):
            for item in node[:20]:
                found = walk(item, depth + 1)
                if found:
                    return found
        return None

    found = walk(data)
    if found:
        return found

    # Escaped "pgn":"..." string inside HTML/JS.
    m = re.search(r'"pgn"\s*:\s*"((?:[^"\\]|\\.)*)"', text)
    if m:
        try:
            candidate = json.loads('"' + m.group(1) + '"')
            if "[Event" in candidate and len(candidate) > 40:
                return candidate
        except ValueError:
            pass
    return None


def _extract_players_and_time(html: str) -> tuple[list[str], Optional[tuple[int, int]]]:
    usernames: list[str] = []
    for pattern in (
        r'"white"\s*:\s*\{[^{}]{0,600}?"username"\s*:\s*"([A-Za-z0-9_-]{1,25})"',
        r'"black"\s*:\s*\{[^{}]{0,600}?"username"\s*:\s*"([A-Za-z0-9_-]{1,25})"',
        r'"username"\s*:\s*"([A-Za-z0-9_-]{1,25})"',
    ):
        for name in re.findall(pattern, html):
            if name not in usernames and name.lower() not in {"guest", "stockfish"}:
                usernames.append(name)
        if len(usernames) >= 2 and pattern.startswith('"white"'):
            pass

    ym: Optional[tuple[int, int]] = None
    ts_match = re.search(r'"end_time"\s*:\s*(\d{10})', html) or re.search(
        r'"endTime"\s*:\s*"?(\d{10})"?', html
    )
    if ts_match:
        d = dt.datetime.fromtimestamp(int(ts_match.group(1)), tz=dt.timezone.utc)
        ym = (d.year, d.month)
    else:
        date_match = re.search(r'\[Date\s+"(\d{4})\.(\d{2})\.(\d{2})"\]', html)
        if date_match:
            ym = (int(date_match.group(1)), int(date_match.group(2)))
    return usernames[:2], ym


async def fetch_pgn_from_url(
    raw_url: str,
    *,
    username: Optional[str] = None,
    year: Optional[int] = None,
    month: Optional[int] = None,
) -> tuple[str, ParsedGameUrl, Optional[str]]:
    """Fetch a game's PGN from a Chess.com URL.

    Returns (pgn, parsed_url, source_url).
    Raises ChessComError with user-facing spec error messages on failure.
    """
    parsed = parse_chesscom_url(
        raw_url,
        username_override=username,
        year_override=year,
        month_override=month,
    )

    user_agent = os.getenv(
        "CHESSCOM_USER_AGENT", "ChessAnalyzer/1.0 (your@email.com)"
    )
    max_months = int(os.getenv("CHESSCOM_MAX_MONTHS", "12"))
    headers = {"User-Agent": user_agent, "Accept": "application/json, text/html;q=0.9"}

    pubapi_timeout = httpx.Timeout(15.0, connect=8.0)
    last_hint: Optional[str] = None

    async with httpx.AsyncClient(
        headers=headers, timeout=pubapi_timeout, follow_redirects=True
    ) as client:
        usernames_to_try: list[str] = []
        for candidate in (parsed.username, username):
            v = _valid_username(candidate)
            if v and v.lower() not in [u.lower() for u in usernames_to_try]:
                usernames_to_try.append(v)

        # 1. PubAPI lookup by known username(s).
        for uname in usernames_to_try:
            pgn, meta = await _search_username_archives(
                client, uname, parsed.game_id, parsed.year, parsed.month, max_months
            )
            if pgn:
                return pgn, parsed, parsed.canonical_url

        # 2. Best-effort public page fetch (may be blocked by Cloudflare from servers).
        # Skip if caller already forced a specific month with a different scope, still safe to try.
        browser_headers = {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
            ),
            "Accept": "text/html,application/json;q=0.9,*/*;q=0.8",
        }
        page_urls: list[str] = []
        if parsed.game_type in ("live", "view"):
            page_urls.append(
                f"https://www.chess.com/callback/live/game/{parsed.game_id}"
            )
        page_urls.append(parsed.canonical_url)

        extra_usernames: list[str] = []
        extracted_ym: Optional[tuple[int, int]] = None
        page_blocked = False
        for page_url in page_urls:
            try:
                resp = await client.get(page_url, headers=browser_headers, timeout=10.0)
            except httpx.RequestError:
                continue
            if resp.status_code == 429:
                # Only treat PubAPI 429 as API rate limit; web 429 falls back cleanly.
                continue
            if resp.status_code in (403, 503) and "Just a moment" in resp.text[:1500]:
                page_blocked = True
                continue
            if resp.status_code >= 400:
                continue

            text = resp.text
            pgn_direct = _extract_pgn_from_text(text)
            if pgn_direct:
                return pgn_direct, parsed, parsed.canonical_url

            users, ym = _extract_players_and_time(text)
            for u in users:
                if u.lower() not in [x.lower() for x in extra_usernames]:
                    extra_usernames.append(u)
            if extracted_ym is None and ym is not None:
                extracted_ym = ym

        # If the page revealed usernames (and maybe exact end month), search PubAPI with them.
        target_ym = extracted_ym or (
            (parsed.year, parsed.month) if parsed.year and parsed.month else None
        )
        for uname in extra_usernames:
            pgn, meta = await _search_username_archives(
                client,
                uname,
                parsed.game_id,
                target_ym[0] if target_ym else None,
                target_ym[1] if target_ym else None,
                max_months,
            )
            if pgn:
                return pgn, parsed, parsed.canonical_url

        if not usernames_to_try and not extra_usernames:
            last_hint = (
                "Chess.com numeric game links don't include a player name. Enter a player's "
                "Chess.com username (plus year/month if the game is older than the last "
                f"{max_months} months) above, or paste the PGN directly."
            )
        elif parsed.year is None and last_hint is None:
            last_hint = (
                f"Searched the last {max_months} months. If the game is older, add the game's "
                "year and month (or paste the PGN manually)."
            )
        if page_blocked:
            last_hint = (last_hint or "") + " (Chess.com web page was protected by a browser challenge.)"

    raise ChessComError(
        GAME_NOT_FOUND_MESSAGE,
        status_code=404,
        code="GAME_NOT_FOUND",
        hint=last_hint,
    )
