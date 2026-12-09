"""``dashboard.composer_spot_apps``: the owner's order of the startup apps that get a
box beside the docked composer's send button (``useComposerSpots``).

The loader keeps distinct app names in order, and the PATCH rule Settings writes
through refuses exactly what the loader would drop, so a saved order is the order
every tab reads.
"""

from __future__ import annotations

import re

import pytest

from kiro_crew.config.loader import _build_dashboard_config
from kiro_crew.config.sections import (
    COMPOSER_SPOT_APPS_MAX,
    coerce_composer_spot_apps,
)
from kiro_crew.dashboard.handlers.core import _EDITABLE_CONFIG
from kiro_crew.dashboard.handlers.core_config_patch import _str_list_problem


def test_an_absent_setting_is_an_empty_list() -> None:
    assert _build_dashboard_config(set(), {}).composer_spot_apps == []


def test_the_loader_keeps_distinct_app_names_in_order() -> None:
    dash = _build_dashboard_config(
        set(),
        {"composer_spot_apps": ["quick-prompts", "Bad Name", "timer", "quick-prompts", 7, None]},
    )

    assert dash.composer_spot_apps == ["quick-prompts", "timer"]


@pytest.mark.parametrize("raw", [None, "quick-prompts", {"quick-prompts": True}, 2])
def test_the_coercer_fails_closed_on_a_non_list(raw: object) -> None:
    assert coerce_composer_spot_apps(raw) == []


def test_the_coercer_caps_the_list_at_the_write_bound() -> None:
    raw = [f"app-{i}" for i in range(COMPOSER_SPOT_APPS_MAX + 5)]

    assert len(coerce_composer_spot_apps(raw)) == COMPOSER_SPOT_APPS_MAX


def test_the_patch_rule_refuses_what_the_loader_drops() -> None:
    spec = _EDITABLE_CONFIG["dashboard.composer_spot_apps"]

    assert spec["type"] == "str_list"
    assert spec["max_items"] == COMPOSER_SPOT_APPS_MAX
    for ok in ("quick-prompts", "timer_2", "a"):
        assert re.fullmatch(spec["item_pattern"], ok), ok
        assert coerce_composer_spot_apps([ok]) == [ok]
    for bad in ("Quick", "-lead", "has space", "../x", ""):
        assert not re.fullmatch(spec["item_pattern"], bad), bad
        assert coerce_composer_spot_apps([bad]) == [], bad


def test_the_patch_rule_accepts_an_order_and_refuses_a_long_list() -> None:
    spec = _EDITABLE_CONFIG["dashboard.composer_spot_apps"]

    assert _str_list_problem(["quick-prompts", "timer"], spec) == ""
    assert _str_list_problem([f"app-{i}" for i in range(COMPOSER_SPOT_APPS_MAX + 1)], spec)
