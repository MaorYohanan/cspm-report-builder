"""local password sign-in: password_hash, must_change_password, failed_logins, locked_until on users

Revision ID: a19d4f7b2c85
Revises: f18c3e6a0b74
Create Date: 2026-12-10 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a19d4f7b2c85'
down_revision: Union[str, Sequence[str], None] = 'f18c3e6a0b74'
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
    if 'password_hash' not in cols:
        op.add_column(_TABLE, sa.Column('password_hash', sa.String(length=255), nullable=True))
    if 'must_change_password' not in cols:
        op.add_column(_TABLE, sa.Column('must_change_password', sa.Boolean(), nullable=False, server_default=sa.false()))
    if 'failed_logins' not in cols:
        op.add_column(_TABLE, sa.Column('failed_logins', sa.Integer(), nullable=False, server_default='0'))
    if 'locked_until' not in cols:
        op.add_column(_TABLE, sa.Column('locked_until', sa.DateTime(), nullable=True))


def downgrade() -> None:
    cols = _columns(op.get_bind())
    to_drop = [c for c in ('locked_until', 'failed_logins', 'must_change_password', 'password_hash') if c in cols]
    if not to_drop:
        return
    with op.batch_alter_table(_TABLE) as batch:
        for c in to_drop:
            batch.drop_column(c)
