"""Set a user's local sign-in password from the command line (the first admin, or a locked-out admin).

    docker exec -it cspm-report-builder python scripts/set_password.py you@example.com
    python scripts/set_password.py you@example.com                      # local, from the repo root
    python scripts/set_password.py new@example.com --role editor --temporary

The password is asked twice and never echoed, logged or stored outside the hash. The user is created when missing:
as admin when the users table is empty, otherwise only with an explicit --role. Without --temporary the password is
final (no forced change at the next sign-in). Setting a password also unlocks the account.
"""
from __future__ import annotations

import argparse
import getpass
import sys
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Set a user's local sign-in password.")
    parser.add_argument("email")
    parser.add_argument("--role", choices=["admin", "editor", "viewer"],
                        help="create the user with this role when missing (default: admin when no users exist)")
    parser.add_argument("--temporary", action="store_true", help="the user must choose a new password at the next sign-in")
    args = parser.parse_args(argv)
    email = args.email.strip().lower()
    if not sys.stdin.isatty():
        # without a terminal getpass would echo the password; `docker exec` needs -it
        print("error: run this in a terminal (docker exec -it ...), the password must not be echoed", file=sys.stderr)
        return 2
    # A character the terminal could not pass as UTF-8 arrives as a lone surrogate (e.g. a letter typed with another
    # keyboard layout); refuse it with a clear message instead of a database traceback.
    try:
        email.encode("utf-8")
        readable = True
    except UnicodeEncodeError:
        readable = False
    if not readable or not email.isascii() or not email.isprintable() or " " in email:
        print("error: the email contains characters that could not be read. Type it again in English letters only "
              "(check the keyboard language), e.g. you@example.com", file=sys.stderr)
        return 2
    if "@" not in email:
        print("error: not an email address", file=sys.stderr)
        return 2

    from app import app  # noqa: PLC0415 - the app's start-up also adds the password columns to an older DB
    from backend.database import db
    from backend.models import User
    from backend.services import password_service as pw
    from backend.services.audit_service import record_event

    with app.app_context():
        user = db.session.execute(db.select(User).where(User.email == email)).scalar_one_or_none()
        role = None
        if user is None:
            count = db.session.execute(db.select(db.func.count()).select_from(User)).scalar() or 0
            role = args.role or ("admin" if count == 0 else None)
            if role is None:
                print(f"error: {email} is not a user. Add --role admin|editor|viewer to create it.", file=sys.stderr)
                return 2

        password = getpass.getpass(f"New password for {email} (at least {pw.MIN_LENGTH} characters): ")
        reason = pw.policy_error(password, email)
        if reason:
            print(f"error: {reason.replace('_', ' ')} (minimum {pw.MIN_LENGTH}, maximum {pw.MAX_LENGTH} characters)",
                  file=sys.stderr)
            return 2
        if getpass.getpass("Repeat the password: ") != password:
            print("error: the two passwords differ", file=sys.stderr)
            return 2

        if user is None:
            user = User(email=email, role=role, created_at=datetime.now(UTC))
            db.session.add(user)
        pw.set_password(user, password, temporary=args.temporary)
        db.session.commit()
        record_event("user.password_set", "user", user.id,
                     details={"email": email, "temporary": args.temporary, "source": "cli", "created": role is not None})
        print(f"Password set for {email} (role {user.role}"
              f"{', must change it at the next sign-in' if args.temporary else ''}).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
