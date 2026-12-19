#!/bin/sh
# Shared identity rules. The only allowed author/committer is sujayiyer;
# the only allowed co-author trailer is Claude.
ALLOWED_NAME="Sujay"
ALLOWED_EMAIL="210415630+sujayiyer@users.noreply.github.com"
ALLOWED_COAUTHOR="Co-Authored-By: Claude"

fail() { echo "✋ identity guard: $1" >&2; exit 1; }

check_ident() { # $1 = label, $2 = "Name <email> ts tz"
  name=$(printf '%s' "$2" | sed -E 's/ <.*//')
  email=$(printf '%s' "$2" | sed -E 's/.*<([^>]*)>.*/\1/')
  [ "$name" = "$ALLOWED_NAME" ] && [ "$email" = "$ALLOWED_EMAIL" ] ||
    fail "$1 is '$name <$email>', expected '$ALLOWED_NAME <$ALLOWED_EMAIL>'."
}

check_trailers() { # stdin = commit message
  grep -i '^co-authored-by:' | grep -v -i "^$ALLOWED_COAUTHOR" >/dev/null &&
    fail "only Claude may be listed as co-author."
  return 0
}
