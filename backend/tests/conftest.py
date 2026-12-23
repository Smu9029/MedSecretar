"""Create isolated storage before application modules are imported during collection."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory

import pytest

_storage = TemporaryDirectory(prefix="priem-test-suite-")
_root = Path(_storage.name)
os.environ["PRIEM_DATA_DIR"] = str(_root / "workspace")
os.environ["DATABASE_URL"] = os.environ.get("MEDSECRETAR_TEST_POSTGRES_URL") or "sqlite:///" + str(_root / "medical.db")


@pytest.fixture(scope="session", autouse=True)
def isolated_storage():
    yield
    _storage.cleanup()
