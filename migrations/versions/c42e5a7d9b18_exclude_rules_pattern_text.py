"""exclude_rules.pattern: String(500) -> Text (multi-value filter rules)

Revision ID: c42e5a7d9b18
Revises: b31d8e4a6c07

A "title + path / resource / namespace" rule can now hold several second values, each with its own operator, inside the one
JSON text of `pattern` (see backend/services/exclude_matching.py). The JSON can pass 500 characters, so the column becomes Text.
The API still enforces its own caps (500 for a plain rule, 4000 for a pair rule). SQLite ignores VARCHAR lengths: nothing to do there.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'c42e5a7d9b18'
down_revision: Union[str, Sequence[str], None] = 'b31d8e4a6c07'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_TABLE = 'exclude_rules'


def _has_table() -> bool:
    return _TABLE in sa.inspect(op.get_bind()).get_table_names()


def upgrade() -> None:
    if not _has_table() or op.get_bind().dialect.name == 'sqlite':
        return
    op.alter_column(_TABLE, 'pattern', existing_type=sa.String(length=500), type_=sa.Text(), existing_nullable=False)


def downgrade() -> None:
    if not _has_table() or op.get_bind().dialect.name == 'sqlite':
        return
    # Rows longer than 500 would be refused by PostgreSQL: cut nothing silently, let the ALTER fail loudly.
    op.alter_column(_TABLE, 'pattern', existing_type=sa.Text(), type_=sa.String(length=500), existing_nullable=False)
