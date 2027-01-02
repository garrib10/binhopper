"""The committed Alembic migrations build exactly the tables in app/models.py."""

from pathlib import Path
from unittest.mock import MagicMock

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import create_engine, inspect

from app.config import settings
from app.db import Base

BACKEND = Path(__file__).resolve().parents[1]


def upgraded_engine(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'migrated.db'}"
    monkeypatch.setattr(settings, "database_url", url)  # migrations/env.py reads this
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "migrations"))
    command.upgrade(cfg, "head")
    return create_engine(url), cfg


def test_upgrade_head_creates_every_table(tmp_path, monkeypatch):
    engine, _ = upgraded_engine(tmp_path, monkeypatch)
    tables = set(inspect(engine).get_table_names()) - {"alembic_version"}
    assert tables == set(Base.metadata.tables)


def test_models_have_no_unmigrated_changes(tmp_path, monkeypatch):
    engine, _ = upgraded_engine(tmp_path, monkeypatch)
    with engine.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn), Base.metadata)
    assert diff == [], "models changed without a migration: run alembic revision --autogenerate"


def test_downgrade_base_removes_every_table(tmp_path, monkeypatch):
    engine, cfg = upgraded_engine(tmp_path, monkeypatch)
    command.downgrade(cfg, "base")
    assert set(inspect(engine).get_table_names()) <= {"alembic_version"}


def test_AC_01_directory_migration_backfills_existing_store_keys(tmp_path, monkeypatch):
    from sqlalchemy import text
    url = f"sqlite:///{tmp_path / 'legacy.db'}"
    monkeypatch.setattr(settings, 'database_url', url)
    cfg = Config(str(BACKEND / 'alembic.ini'))
    cfg.set_main_option('script_location', str(BACKEND / 'migrations'))
    command.upgrade(cfg, 'c49001')
    engine = create_engine(url)
    with engine.begin() as conn:
        identifier = conn.execute(text("INSERT INTO stores (name, lat, lng, source) VALUES ('Legacy fixture', 41, -72, 'manual')")).lastrowid
    command.upgrade(cfg, 'head')
    with engine.connect() as conn:
        row = conn.execute(text('SELECT id,shop_key,active,verified_at FROM stores')).one()
        assert row == (identifier, f'legacy-{identifier}', 1, None)


def test_names_migration_drops_discogs_numbers_and_fills_the_search_words(tmp_path, monkeypatch):  # #353
    from sqlalchemy import text
    url = f"sqlite:///{tmp_path / 'legacy.db'}"
    monkeypatch.setattr(settings, 'database_url', url)
    cfg = Config(str(BACKEND / 'alembic.ini'))
    cfg.set_main_option('script_location', str(BACKEND / 'migrations'))
    command.upgrade(cfg, 'c57001')  # before the word tables too, like an old backup
    engine = create_engine(url)
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO artists (id, name, discogs_artist_id) VALUES (1, 'Adele (3)', 11), (2, 'Live (Band)', 12), "
                          "(3, 'By hand (2)', NULL)"))
        conn.execute(text("INSERT INTO albums (id, artist_id, title, tracklist, cached_at) VALUES (1, 1, '21', '[]', '2026-01-01')"))
    with monkeypatch.context() as broken:  # it stops part way; the next deploy tries again
        broken.setattr('app.search_words.index_everything', MagicMock(side_effect=RuntimeError('connection lost')))
        with pytest.raises(RuntimeError):
            command.upgrade(cfg, 'head')
    command.upgrade(cfg, 'head')
    with engine.connect() as conn:
        assert conn.execute(text('SELECT name FROM artists ORDER BY id')).scalars().all() == ['Adele', 'Live (Band)', 'By hand (2)']
        assert conn.execute(text('SELECT word FROM artist_words WHERE artist_id = 1')).scalars().all() == ['adele']
        assert conn.execute(text('SELECT word FROM album_words')).scalars().all() == ['21']
    command.downgrade(cfg, 'c21501')


def test_bios_migration_replaces_discogs_codes(tmp_path, monkeypatch):  # #355
    from sqlalchemy import text
    url = f"sqlite:///{tmp_path / 'legacy.db'}"
    monkeypatch.setattr(settings, "database_url", url)
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "migrations"))
    command.upgrade(cfg, "c35301")
    engine = create_engine(url)
    bios = {1: "With [a12] and [a99]", 2: None, 3: "Plain [passed away 1987]", 4: "On [m=20] by [a=Tool (2)]" + "x" * 40000}
    with engine.begin() as conn:
        for id, bio in bios.items():
            conn.execute(text("INSERT INTO artists (id, name, bio, discogs_artist_id) VALUES (:id, :name, :bio, :discogs)"),
                         {"id": id, "name": f"Artist {id}", "bio": bio, "discogs": 10 + id})
        conn.execute(text("INSERT INTO albums (id, artist_id, title, tracklist, cached_at, discogs_master_id) "
                          "VALUES (1, 1, 'Second', '[]', '2026-01-01', 20)"))
    command.upgrade(cfg, "head")
    with engine.connect() as conn:
        assert dict(conn.execute(text("SELECT id, bio FROM artists")).all()) == {
            1: "With Artist 2 and another artist", 2: None, 3: bios[3], 4: "On Second by Tool" + "x" * 40000}


def test_apple_music_migration_can_be_tried_again(tmp_path, monkeypatch):  # #351
    from sqlalchemy import text
    url = f"sqlite:///{tmp_path / 'legacy.db'}"
    monkeypatch.setattr(settings, 'database_url', url)
    cfg = Config(str(BACKEND / 'alembic.ini'))
    cfg.set_main_option('script_location', str(BACKEND / 'migrations'))
    command.upgrade(cfg, 'c35501')
    engine = create_engine(url)
    with engine.begin() as conn:  # it stopped after the first column
        conn.execute(text('ALTER TABLE albums ADD COLUMN apple_music_url VARCHAR(300)'))
    command.upgrade(cfg, 'head')
    assert {'apple_music_url', 'apple_music_checked_at'} <= {c['name'] for c in inspect(engine).get_columns('albums')}
