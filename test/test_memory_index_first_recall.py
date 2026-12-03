"""What a store's first recall does with the index on, before the index exists.

The index is on by default, so every store's first recall passes through here on
every install. Two things it must never do: wait for another connection's write
lock (the recall falls back to the full scan instead), and write to the store for an
index whose backend cannot open on this interpreter.
"""

from __future__ import annotations

import sqlite3

import pytest
from test_memory_edit import store  # noqa: F401  (the v1 / v2 store fixture)

from kiro_crew.memory_index import changelog, store_index
from kiro_crew.memory_index.store_index import IndexSettings, index_for


def _index(store, monkeypatch, missing: str = ""):  # noqa: F811
    monkeypatch.setattr(store_index, "missing_dependency", lambda _name: missing)
    store._index_settings = IndexSettings(mode="on")
    return index_for(store)


@pytest.mark.parametrize("store", ["v2"], indirect=True)
def test_a_first_recall_never_waits_for_another_writer(store, monkeypatch):  # noqa: F811
    index = _index(store, monkeypatch)
    statements: list[str] = []
    store.db.set_trace_callback(statements.append)
    other = sqlite3.connect(str(store._db_path), isolation_level=None)
    try:
        other.execute("BEGIN IMMEDIATE")
        assert index._usable() is None, "a busy store answers by scanning"
        assert not changelog.is_installed(store.db, store._lineage)
    finally:
        other.execute("ROLLBACK")
        other.close()
        store.db.set_trace_callback(None)
    begin = statements.index("BEGIN IMMEDIATE")
    assert "PRAGMA busy_timeout=0" in statements[:begin], "the attempt must not wait"
    assert statements[begin + 1 :].count("PRAGMA busy_timeout=5000") == 1
    # The next recall, with the lock free, installs the log.
    assert index._ensure_log()
    assert changelog.is_installed(store.db, store._lineage)


@pytest.mark.parametrize("store", ["v2"], indirect=True)
def test_a_backend_that_cannot_open_never_writes_a_change_log(store, monkeypatch):  # noqa: F811
    index = _index(store, monkeypatch, missing="usearch is not installed")

    assert index._usable() is None
    assert index._usable() is None

    assert not changelog.is_installed(store.db, store._lineage)
    assert index._open_failed and index._failed == "usearch is not installed"


@pytest.mark.parametrize("store", ["v2"], indirect=True)
def test_the_probe_runs_once_per_install(store, monkeypatch):  # noqa: F811
    index = _index(store, monkeypatch)
    asked: list[str] = []

    def probe(name: str) -> str:
        asked.append(name)
        return "usearch is not installed"

    monkeypatch.setattr(store_index, "missing_dependency", probe)
    index._usable()
    index._usable()
    assert asked == ["local"], "a missing backend is not probed on every recall"

    store_index.note_backend_installed()
    index._usable()
    assert asked == ["local", "local"], "an install makes the next recall look again"
