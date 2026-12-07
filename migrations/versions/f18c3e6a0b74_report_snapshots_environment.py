"""report_snapshots.environment: versions are numbered per (product, environment) (user round 2026-12-07, item h)

Revision ID: f18c3e6a0b74
Revises: e17b2d5f9a63
Create Date: 2026-12-07 15:00:00.000000

Every existing row gets environment '' (none). The unique key (product_id, version) becomes (product_id, environment, version).
SQLite: table rebuild (backend.services.sqlite_schema.add_snapshot_environment; the dev-startup backfill may have done it already).
PostgreSQL: add the column, swap the unique constraint.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

from backend.services.sqlite_schema import add_snapshot_environment

# revision identifiers, used by Alembic.
revision: str = 'f18c3e6a0b74'
down_revision: Union[str, Sequence[str], None] = 'e17b2d5f9a63'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_TABLE = 'report_snapshots'
_NEW_UNIQUE = 'uq_snapshots_product_env_version'


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if _TABLE not in insp.get_table_names():
        return
    if bind.dialect.name == 'sqlite':
        add_snapshot_environment(bind)
        return
    cols = {c['name'] for c in insp.get_columns(_TABLE)}
    if 'environment' not in cols:
        op.add_column(_TABLE, sa.Column('environment', sa.String(length=20), nullable=False, server_default=''))
        op.create_index('ix_report_snapshots_environment', _TABLE, ['environment'])
    uniques = {u['name']: u for u in insp.get_unique_constraints(_TABLE)}
    for name, u in uniques.items():
        if list(u['column_names']) == ['product_id', 'version']:
            op.drop_constraint(name, _TABLE, type_='unique')
    if _NEW_UNIQUE not in uniques:
        op.create_unique_constraint(_NEW_UNIQUE, _TABLE, ['product_id', 'environment', 'version'])


def downgrade() -> None:
    bind = op.get_bind()
    if _TABLE not in sa.inspect(bind).get_table_names():
        return
    if bind.dialect.name == 'sqlite':
        # Restoring the pre-environment backup is the way back on SQLite (two versions with one number would violate the old key).
        return
    op.drop_constraint(_NEW_UNIQUE, _TABLE, type_='unique')
    op.create_unique_constraint('report_snapshots_product_id_version_key', _TABLE, ['product_id', 'version'])
    op.drop_index('ix_report_snapshots_environment', table_name=_TABLE)
    op.drop_column(_TABLE, 'environment')
