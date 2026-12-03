"""``browser_harness.sign_in_guard``: what the 30 s renew window holds off.

The window stops a sign -> re-open -> bounce loop. A sign that started at the origin
with no sign-in URL (a page's own request) must not hold off the bounce that carries
the host's own sign-in URL, the step the earlier sign never ran; that URL-bearing
sign then holds off every next one. Faked as in ``test_browser_sign_in_guard``: no
browser, no network, no sleeps.
"""

from __future__ import annotations

import asyncio
import threading
import time
from types import SimpleNamespace
from typing import Any

import pytest
from test_browser_sign_in_guard import _HANG, IDP, SID, TAB, Relay, _guard
from test_browser_sign_in_page_move import _navigate, _wired
from test_browser_sign_in_page_request import PageProvider, _fetch

from kiro_crew.browser_harness import sign_in, sign_in_guard

SIGNER = "https://signer.example.com"
STEP = f"{SIGNER}/v2/sign?t=app"
#: The console the agent opens; its page names the signer and moves the tab there.
CONSOLE = "https://app.example.com/console"
#: The signer's own sign-in URL, named by its 3xx ``Location``.
SIGN_URL = f"https://{IDP}/SSO/redirect?client_id={SIGNER}:443&redirect_uri={SIGNER}/cb"


def _bounce(rid: str = "R3") -> dict[str, Any]:
    """The signer's sign step answering 307 to the sign-in host."""
    return {
        "method": "Fetch.requestPaused",
        "params": {
            "requestId": rid,
            "frameId": TAB,
            "resourceType": "Document",
            "request": {"url": STEP},
            "responseStatusCode": 307,
            "responseHeaders": [{"name": "Location", "value": SIGN_URL}],
        },
    }


def _script_to_sign_in() -> dict[str, Any]:
    """The page sending the tab to the sign-in host itself: a URL the page built."""
    return {
        "method": "Fetch.requestPaused",
        "params": {
            "requestId": "R4",
            "frameId": TAB,
            "resourceType": "Document",
            "request": {"url": SIGN_URL + "&built=1"},
        },
    }


def _asked(provider: PageProvider) -> list[tuple[str, str]]:
    return [(target.reason, url) for target, _origin, url, _site in provider.asked]


@pytest.mark.asyncio
async def test_a_page_requests_sign_does_not_hold_off_the_signers_own_sign_step() -> None:
    relay, provider = Relay(tab_url=STEP), PageProvider()
    guard = _guard(relay, provider)
    await guard.on_event(TAB, SID, _fetch(SIGNER))
    await guard.on_event(TAB, SID, _bounce())
    # The page request started at the origin; the bounce's own URL reaches the provider.
    assert _asked(provider) == [("page_request", ""), ("renew", SIGN_URL)]
    outcomes = guard.take(TAB)
    assert [(o["outcome"], o.get("via")) for o in outcomes] == [
        ("signed_in", "page_request"),
        ("signed_in", None),
    ]
    # Signed for its own step, the page is opened there again.
    assert relay.methods("Page.navigate") == [{"url": STEP}]


@pytest.mark.asyncio
async def test_after_the_url_bearing_sign_every_next_one_is_held_off() -> None:
    relay, provider = Relay(tab_url=STEP), PageProvider()
    guard = _guard(relay, provider)
    await guard.on_event(TAB, SID, _fetch(SIGNER))
    await guard.on_event(TAB, SID, _bounce("R3"))
    # The loop the window exists for: the site bounces again, of either kind.
    await guard.on_event(TAB, SID, _bounce("R5"))
    await guard.on_event(TAB, SID, _fetch(SIGNER))
    await guard.on_event(TAB, SID, _script_to_sign_in())
    await guard.on_event(TAB, SID, _bounce("R6"))
    assert len(provider.asked) == 2
    reasons = [o.get("reason") for o in guard.take(TAB)]
    assert reasons[:2] == [None, None]
    assert reasons[2:] == ["still_redirected", "still_redirected", "still_redirected"]


@pytest.mark.asyncio
async def test_a_sign_with_no_url_still_holds_off_another_with_no_url() -> None:
    relay, provider = Relay(tab_url=STEP), PageProvider()
    guard = _guard(relay, provider)
    await guard.on_event(TAB, SID, _fetch(SIGNER))
    # The page goes to the sign-in host itself: a URL it built, so no URL is handed on.
    await guard.on_event(TAB, SID, _script_to_sign_in())
    assert _asked(provider) == [("page_request", "")]
    assert guard.take(TAB)[-1]["reason"] == "still_redirected"


class RefusesTheStep(PageProvider):
    """Signs a page request; refuses every ask that carries the sign-in URL."""

    def sign_in_for_origin(self, target: Any, origin: str, sign_in_url: str, **kw: Any) -> Any:
        answer = super().sign_in_for_origin(target, origin, sign_in_url, **kw)
        return {"ok": False, "reason": "refused"} if sign_in_url else answer


@pytest.mark.asyncio
async def test_a_refused_url_bearing_ask_grants_no_second_one_in_the_window() -> None:
    relay, provider = Relay(tab_url=STEP), RefusesTheStep()
    guard = _guard(relay, provider)
    await guard.on_event(TAB, SID, _fetch(SIGNER))
    await guard.on_event(TAB, SID, _bounce("R3"))
    await guard.on_event(TAB, SID, _bounce("R5"))
    await guard.on_event(TAB, SID, _bounce("R6"))
    assert _asked(provider) == [("page_request", ""), ("renew", SIGN_URL)]
    reasons = [o.get("reason") for o in guard.take(TAB)]
    assert reasons == [None, "refused", "still_redirected", "still_redirected"]


class RefusesTheFirstStep(PageProvider):
    """Refuses the first ask that carries the sign-in URL; signs everything else."""

    def __init__(self) -> None:
        super().__init__()
        self.refused = False

    def sign_in_for_origin(self, target: Any, origin: str, sign_in_url: str, **kw: Any) -> Any:
        answer = super().sign_in_for_origin(target, origin, sign_in_url, **kw)
        if sign_in_url and not self.refused:
            self.refused = True
            return {"ok": False, "reason": "refused"}
        return answer


@pytest.mark.asyncio
async def test_a_url_bearing_ask_refused_before_any_sign_spends_no_upgrade() -> None:
    # Refused with no window open, then the page request signs from the origin: the
    # signer's own step is still the upgrade the origin sign leaves room for.
    relay, provider = Relay(tab_url=STEP), RefusesTheFirstStep()
    guard = _guard(relay, provider)
    await guard.on_event(TAB, SID, _bounce("R3"))
    await guard.on_event(TAB, SID, _fetch(SIGNER))
    await guard.on_event(TAB, SID, _bounce("R5"))
    assert _asked(provider) == [("renew", SIGN_URL), ("page_request", ""), ("renew", SIGN_URL)]
    assert [o.get("reason") for o in guard.take(TAB)] == ["refused", None, None]


class SlowPageRequest(PageProvider):
    """Holds a page request's sign until released, so it finishes after a bounce's."""

    def __init__(self) -> None:
        super().__init__()
        self.loop = asyncio.get_running_loop()
        self.entered, self.release = asyncio.Event(), threading.Event()

    def sign_in_for_origin(self, target: Any, origin: str, sign_in_url: str, **kw: Any) -> Any:
        if target.reason == "page_request" and not self.entered.is_set():
            # Only the first origin start is held. Runs in the guard's worker thread;
            # the test waits on the loop, not a thread.
            self.loop.call_soon_threadsafe(self.entered.set)
            assert self.release.wait(_HANG)
        return super().sign_in_for_origin(target, origin, sign_in_url, **kw)


@pytest.mark.asyncio
async def test_a_page_request_finishing_last_grants_no_second_url_bearing_ask() -> None:
    relay, provider = Relay(tab_url=STEP), SlowPageRequest()
    guard = _guard(relay, provider)
    page = asyncio.ensure_future(guard.on_event(TAB, SID, _fetch(SIGNER)))
    await asyncio.wait_for(provider.entered.wait(), _HANG)
    await guard.on_event(TAB, SID, _bounce("R3"))  # signs with the URL meanwhile
    provider.release.set()
    await asyncio.wait_for(page, _HANG)
    await guard.on_event(TAB, SID, _bounce("R5"))
    assert sorted(_asked(provider)) == [("page_request", ""), ("renew", SIGN_URL)]
    assert guard.take(TAB)[-1]["reason"] == "still_redirected"


class Clock:
    """The guard module's clock, moved by hand: the provider's ask takes 10 s."""

    def __init__(self) -> None:
        self.now = 1000.0

    def monotonic(self) -> float:
        return self.now


class SlowStep(PageProvider):
    def __init__(self, clock: Clock) -> None:
        super().__init__()
        self.clock = clock

    def sign_in_for_origin(self, target: Any, origin: str, sign_in_url: str, **kw: Any) -> Any:
        if sign_in_url:
            self.clock.now += 10.0  # the URL-bearing sign answers 10 s after it was asked
        return super().sign_in_for_origin(target, origin, sign_in_url, **kw)


@pytest.mark.asyncio
async def test_the_window_after_a_url_bearing_sign_runs_from_the_sign(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clock = Clock()
    monkeypatch.setattr(
        sign_in_guard, "time", SimpleNamespace(monotonic=clock.monotonic, time=time.time)
    )
    relay, provider = Relay(tab_url=STEP), SlowStep(clock)
    guard = _guard(relay, provider)
    await guard.on_event(TAB, SID, _fetch(SIGNER))
    await guard.on_event(TAB, SID, _bounce("R3"))  # asked at 1000, signed at 1010
    clock.now = 1031.0  # 31 s after the ask, 21 s after the sign
    await guard.on_event(TAB, SID, _bounce("R5"))
    assert len(provider.asked) == 2
    assert guard.take(TAB)[-1]["reason"] == "still_redirected"


@pytest.mark.asyncio
async def test_two_origin_starts_then_the_upgrade_are_bounded_and_then_held() -> None:
    # A page request and a page-built navigation both start from the origin, then the
    # host's own step upgrades: three asks, each kind once, and nothing after that.
    relay, provider = Relay(tab_url=STEP), SlowPageRequest()
    guard = _guard(relay, provider)
    page = asyncio.ensure_future(guard.on_event(TAB, SID, _fetch(SIGNER)))
    await asyncio.wait_for(provider.entered.wait(), _HANG)
    await guard.on_event(TAB, SID, _script_to_sign_in())
    provider.release.set()
    await asyncio.wait_for(page, _HANG)
    await guard.on_event(TAB, SID, _bounce("R5"))
    await guard.on_event(TAB, SID, _bounce("R6"))
    await guard.on_event(TAB, SID, _script_to_sign_in())
    await guard.on_event(TAB, SID, _fetch(SIGNER))
    assert sorted(_asked(provider)) == [
        ("page_request", ""),
        ("page_request", ""),
        ("renew", SIGN_URL),
    ]
    assert [o.get("reason") for o in guard.take(TAB)][-2:] == [
        "still_redirected",
        "still_redirected",
    ]


@pytest.fixture
def no_grace(monkeypatch: pytest.MonkeyPatch) -> None:
    """A re-open waits for no late sign: every sign here is fed during the load."""
    monkeypatch.setattr(sign_in, "LOAD_GRACE_S", 0.0)


@pytest.mark.asyncio
async def test_during_a_navigate_the_upgrade_reopens_the_page_once(
    monkeypatch: pytest.MonkeyPatch, no_grace: None
) -> None:
    # The sage order inside the agent's navigate: the page's request signs the signer
    # from its origin, the op re-opens, the signer's own step upgrades during that
    # re-open, and the op opens the page once more.
    relay, provider = Relay(tab_url=STEP), PageProvider()
    guard = _guard(relay, provider)
    opened = _wired(monkeypatch, guard, [_fetch(SIGNER)], [[_bounce("R3")]])
    result = await _navigate(guard, CONSOLE)
    assert _asked(provider) == [("page_request", ""), ("navigate", SIGN_URL)]
    assert opened == [CONSOLE, CONSOLE]
    assert result["ok"] is True and result["sign_in"]["reason"] is None
    assert "upgrade" not in result["sign_in"]  # internal, never told to the agent


@pytest.mark.asyncio
async def test_an_upgrade_earns_one_reopen_not_one_per_bounce(
    monkeypatch: pytest.MonkeyPatch, no_grace: None
) -> None:
    relay, provider = Relay(tab_url=STEP), PageProvider()
    guard = _guard(relay, provider)

    def forget() -> None:  # lets the same host upgrade again during the next re-open
        guard._url_asked.clear()

    opened = _wired(
        monkeypatch, guard, [_fetch(SIGNER)], [[_bounce("R3")], [forget, _bounce("R5")]]
    )
    await _navigate(guard, CONSOLE)
    # The second upgrade of the same host buys no third open.
    assert opened == [CONSOLE, CONSOLE]


@pytest.mark.asyncio
async def test_a_url_bearing_sign_first_holds_off_a_later_page_request_and_bounce() -> None:
    relay, provider = Relay(tab_url=STEP), PageProvider()
    guard = _guard(relay, provider)
    guard.begin(TAB, STEP)
    await guard.on_event(TAB, SID, _bounce("R3"))
    guard.end(TAB)
    await guard.on_event(TAB, SID, _fetch(SIGNER))
    await guard.on_event(TAB, SID, _bounce("R5"))
    assert _asked(provider) == [("navigate", SIGN_URL)]
    assert guard.take(TAB)[-1]["reason"] == "still_redirected"
