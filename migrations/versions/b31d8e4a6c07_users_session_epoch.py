"""server-side session revocation and temporary-password expiry: session_epoch, temp_password_set_at on users

Revision ID: b31d8e4a6c07
Revises: a19d4f7b2c85
Create Date: 2026-12-13 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b31d8e4a6c07'
down_revision: Union[str, Sequence[str], None] = 'a19d4f7b2c85'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_TABLE = 'users'


def _columns(bind) -> set:
    insp = sa.inspect(bind)
    if _TABLE not in insp.get_table_names():
        return set()
    return {c['name'] for c in insp.get_columns(_TABLE)}


def upgrade() -> None:
    cols = _columns(op.get_bind())
    if not cols:
        return
    # The SQLite dev-startup backfill may already have added the columns.
    if 'session_epoch' not in cols:
        op.add_column(_TABLE, sa.Column('session_epoch', sa.Integer(), nullable=False, server_default='0'))
    if 'temp_password_set_at' not in cols:
        op.add_column(_TABLE, sa.Column('temp_password_set_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    cols = _columns(op.get_bind())
    to_drop = [c for c in ('temp_password_set_at', 'session_epoch') if c in cols]
    if not to_drop:
        return
    with op.batch_alter_table(_TABLE) as batch:
        for c in to_drop:
            batch.drop_column(c)
