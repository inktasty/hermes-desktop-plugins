"""Usage Kit — unified Hermes Agent + Desktop plugin package.

The agent side has no tools or hooks of its own; this module anchors package
discovery, provenance tracking, and `hermes plugins doctor`. Backend API routes
live under `dashboard/plugin_api.py`.
"""

from __future__ import annotations


def register(ctx) -> None:
    """No-op agent registration for the Usage Kit package."""
    del ctx
