"""The session scratch variable is not the gateway's name.

The self-kill floor reads the product name as text. ``$KIROCREW_SCRATCH`` carries
that text in its NAME, so ``pkill -f "$KIROCREW_SCRATCH/run.sh"`` (stopping the
session's own background jobs) was refused as a kill of the gateway. The variable
holds the session's own scratch directory, never the gateway's name or binary.

The command is split into shell words (quotes removed, comments kept), and the reads
are masked only when EVERY word that carries the product name is exactly a read of a
descendant path, ``$KIROCREW_SCRATCH/name`` or ``${KIROCREW_SCRATCH}/name`` (upper
case, path characters only). So a bare read, a read glued to other text inside or
outside its quotes (``"$V/x |.*"``, ``"$V/x"'|.*'``), a nested ``bash -c`` payload,
an assignment, ``export``, ``read``, ``declare``, a ``:=`` modifier, a computed name
and every other ``KIROCREW_*`` variable leave the command judged exactly as before.

The read is only the scratch folder while the variable is still bound, so nothing is
masked when the command runs anything that can start a program with another
environment (``env``, ``sudo``, ``ssh``, ``exec`` ...), or puts a variable where a
program name goes (``$E -i pkill ...``): with the variable unset, ``/name`` alone
could match the gateway's own command line.

shortcut: a value planted by code the command fetches at run time (``eval`` of a
remote body) is not visible to text matching; the floor never saw that either.
"""

from __future__ import annotations

import os
import re
import shlex

_SCRATCH_READ_RE = re.compile(r"\$(?:KIROCREW_SCRATCH(?![A-Za-z0-9_])|\{KIROCREW_SCRATCH\})")
_STRICT_WORD_RE = re.compile(
    r"\$(?:KIROCREW_SCRATCH|\{KIROCREW_SCRATCH\})(?:/[A-Za-z0-9_][A-Za-z0-9_.-]*)+"
)
# Programs that can run their argument with another environment, or run a string.
_ENV_CHANGERS = frozenset(
    "env sudo su doas runuser pkexec ssh systemd-run machinectl setpriv chroot nsenter "
    "unshare flatpak-spawn exec eval source . sg newgrp script".split()
)
# Words after which the next word is a program name.
_PROGRAM_LEADERS = frozenset(
    "; ;; | || & && ( { ! do then else elif while until time nohup nice timeout setsid "
    "command builtin stdbuf ionice taskset xargs".split()
)


def _blank(match: "re.Match[str]") -> str:
    """The same-width stand-in, so every offset the diagnostic reports stays valid.

    A name cannot start with a digit, so no assignment in the command can bind it.
    """
    text = match.group(0)
    return "${" + "0" * (len(text) - 3) + "}" if text[1] == "{" else "$" + "0" * (len(text) - 1)


def _only_scratch_path_reads(raw_text: str) -> bool:
    """True when the scratch reads are whole path words in a frame that keeps the variable."""
    lexer = shlex.shlex(raw_text, posix=True, punctuation_chars=True)
    lexer.commenters = ""
    lexer.whitespace_split = True
    try:
        words = list(lexer)
    except ValueError:
        return False
    previous = ";"
    for word in words:
        if "kirocrew" in word.lower() and not _STRICT_WORD_RE.fullmatch(word):
            return False
        names = {os.path.basename(part) for part in re.split(r"[\s=]+", word) if part}
        if names & _ENV_CHANGERS:
            return False
        at_program = previous in _PROGRAM_LEADERS or "=" in previous
        if word.startswith(("$", "`")) and word != "$" and at_program:
            return False
        previous = word
    return True


def mask_scratch_var_reads(lower: str, raw_text: "str | None") -> "tuple[str, str | None]":
    """``(lower, raw_text)`` with each scratch-folder path read blanked, or unchanged.

    Needs the command as submitted: bash variable names are case-sensitive, and
    *lower* has lost the case. Returns both unchanged when *raw_text* is absent or is
    not the same text at the same width.
    """
    if raw_text is None or len(raw_text) != len(lower) or raw_text.lower() != lower:
        return lower, raw_text
    if not _SCRATCH_READ_RE.search(raw_text) or not _only_scratch_path_reads(raw_text):
        return lower, raw_text
    masked = _SCRATCH_READ_RE.sub(_blank, raw_text)
    return masked.lower(), masked
