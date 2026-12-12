"""Versioned updates for client lifecycle and assignment rows already locked by the caller."""

from sqlalchemy import ARRAY, Integer, Uuid, bindparam, column, func, update

from app.api.session_mutation_journal import remember_locked
from app.authorization import conflict


def apply_locked(session, model, changes, field, kind, **fixed):
    """Apply the locked rows with one version predicate per ID and refresh the identity map."""
    if not changes:
        return
    remember_locked(session, changes)
    if len(changes) == 1:
        row, value = next(iter(changes.items()))
        setattr(row, field.key, value)
        for name, data in fixed.items():
            setattr(row, name, data)
        row.version += 1
        return
    inputs = (
        func.unnest(
            bindparam("row_ids", [row.id for row in changes], type_=ARRAY(Uuid)),
            bindparam("prior_versions", [row.version for row in changes], type_=ARRAY(Integer)),
            bindparam("replacements", list(changes.values()), type_=ARRAY(kind)),
        )
        .table_valued(column("id", Uuid), column("version", Integer), column("replacement", kind))
        .render_derived()
    )
    command = (
        update(model)
        .where(model.id == inputs.c.id, model.version == inputs.c.version)
        .values({field: inputs.c.replacement, model.version: model.version + 1, **fixed})
        .returning(model)
        .execution_options(synchronize_session=False, populate_existing=True)
    )
    updated = session.scalars(command).all()
    if {row.id for row in updated} != {row.id for row in changes}:
        raise conflict()
