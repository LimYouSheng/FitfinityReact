"""Versioned updates for rows already locked by the caller."""

from sqlalchemy import ARRAY, Integer, Uuid, bindparam, column, func, update

from app.api.session_mutation_journal import remember_locked
from app.authorization import conflict


def apply_locked(session, model, changes, field, kind, **fixed):
    apply_columns(
        session, model, {row: (value,) for row, value in changes.items()}, [(field, kind)], **fixed
    )


def apply_columns(session, model, changes, fields, **fixed):
    """Apply the locked rows with one version predicate per ID and refresh the identity map."""
    if not changes:
        return
    remember_locked(session, changes)
    if len(changes) == 1:
        row, values = next(iter(changes.items()))
        for (field, _), value in zip(fields, values, strict=True):
            setattr(row, field.key, value)
        for name, data in fixed.items():
            setattr(row, name, data)
        row.version += 1
        return
    replacements = zip(*changes.values(), strict=True)
    inputs = (
        func.unnest(
            bindparam("row_ids", [row.id for row in changes], type_=ARRAY(Uuid)),
            bindparam("prior_versions", [row.version for row in changes], type_=ARRAY(Integer)),
            *(
                bindparam(f"replacement_{field.key}", list(values), type_=ARRAY(kind))
                for (field, kind), values in zip(fields, replacements, strict=True)
            ),
        )
        .table_valued(
            column("id", Uuid),
            column("version", Integer),
            *(column(field.key, kind) for field, kind in fields),
        )
        .render_derived()
    )
    assignments = {field: inputs.c[field.key] for field, _ in fields}
    command = (
        update(model)
        .where(model.id == inputs.c.id, model.version == inputs.c.version)
        .values({**assignments, model.version: model.version + 1, **fixed})
        .returning(model)
        .execution_options(synchronize_session=False, populate_existing=True)
    )
    updated = session.scalars(command).all()
    if {row.id for row in updated} != {row.id for row in changes}:
        raise conflict()
