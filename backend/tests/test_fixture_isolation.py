"""Schema reuse must never reuse scenario data or bypass fresh migration coverage."""

from uuid import uuid4

import psycopg
import pytest
from sqlalchemy.engine import make_url

from tests.conftest import isolated_database


def connect(url):
    return psycopg.connect(
        make_url(url).set(drivername="postgresql").render_as_string(hide_password=False)
    )


def test_domain_template_clones_have_real_schema_and_isolated_writes(migrated_template):
    with isolated_database(template=migrated_template) as first:
        with connect(first) as connection:
            assert (
                connection.execute("SELECT version_num FROM alembic_version").fetchone()[0]
                == "20261215_0065"
            )
            assert connection.execute("SELECT count(*) FROM staff_users").fetchone()[0] == 0
            connection.execute("CREATE TABLE scenario_isolation_probe (value integer)")
            connection.execute("INSERT INTO scenario_isolation_probe VALUES (42)")
        with isolated_database(template=migrated_template) as second:
            assert first != second
            with connect(second) as connection:
                assert (
                    connection.execute("SELECT to_regclass('scenario_isolation_probe')").fetchone()[
                        0
                    ]
                    is None
                )
                assert connection.execute("SELECT count(*) FROM staff_users").fetchone()[0] == 0
                assert (
                    connection.execute(
                        "SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal"
                    ).fetchone()[0]
                    == 255
                )
        with connect(first) as connection:
            assert (
                connection.execute("SELECT value FROM scenario_isolation_probe").fetchone()[0] == 42
            )


def test_direct_migration_fixture_still_starts_without_schema(database_url, migrate):
    with connect(database_url) as connection:
        assert connection.execute("SELECT to_regclass('alembic_version')").fetchone()[0] is None
    migrate()
    with connect(database_url) as connection:
        assert (
            connection.execute("SELECT version_num FROM alembic_version").fetchone()[0]
            == "20261215_0065"
        )


@pytest.mark.parametrize("status", ["active", "inactive"])
def test_library_upgrade_leaves_existing_catalogues_untouched(database_url, migrate, status):
    migrate("upgrade", "20261213_0061")
    with connect(database_url) as connection:
        connection.execute(
            "INSERT INTO exercises (id, category, name, status) VALUES (%s, 'Core', %s, %s)",
            (uuid4(), "Owner movement", status),
        )
        before = connection.execute("SELECT * FROM exercises").fetchall()
    migrate()
    with connect(database_url) as connection:
        assert connection.execute("SELECT * FROM exercises").fetchall() == before


def test_library_starts_once_and_keeps_owner_changes(database_url, migrate):
    migrate("upgrade", "20261213_0061")
    with connect(database_url) as connection:
        assert connection.execute("SELECT count(*) FROM exercises").fetchone()[0] == 0
    migrate()
    with connect(database_url) as connection:
        rows = connection.execute(
            "SELECT category, name, status, version FROM exercises ORDER BY id"
        ).fetchall()
        assert len(rows) == len({row[1].casefold() for row in rows}) == 49
        assert rows[0] == ("Full Body", "Dumbbell renegade row", "active", 1)
        assert rows[-1] == ("Cardio", "Battle Ropes", "active", 1)
        assert all(row[2:] == ("active", 1) for row in rows)
        connection.execute(
            "UPDATE exercises SET name = 'Owner rename', status = 'inactive', version = 2 "
            "WHERE name = 'Smith back squat'"
        )
        saved = connection.execute("SELECT * FROM exercises ORDER BY id").fetchall()
        assert any("Owner rename" in row for row in saved)
    migrate("downgrade", "20261213_0061")
    migrate()
    migrate()
    with connect(database_url) as connection:
        assert connection.execute("SELECT * FROM exercises ORDER BY id").fetchall() == saved
