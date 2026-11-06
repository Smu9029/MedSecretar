"""Restore bundled, unmodified blank forms without network access."""
import hashlib
from pathlib import Path
import tarfile


def restore_library():
    archive = Path(__file__).resolve().parent.parent / "library.bundle.tar.xz"
    destination = Path(__file__).resolve().parent / "library"
    if not archive.exists():
        if not (destination / "catalog.json").exists():
            raise RuntimeError("Отсутствует архив библиотеки library.bundle.tar.xz")
        return
    fingerprint = hashlib.sha256(archive.read_bytes()).hexdigest()
    marker = destination / ".bundle-sha256"
    if marker.exists() and marker.read_text() == fingerprint:
        return
    destination.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive, "r:xz") as bundle:
        members = bundle.getmembers()
        if sum(member.size for member in members) > 100 * 1024 * 1024:
            raise RuntimeError("Архив библиотеки слишком велик")
        for member in members:
            target = (destination / member.name).resolve()
            if not target.is_relative_to(destination.resolve()) or not member.isfile():
                raise RuntimeError("Некорректный путь в архиве библиотеки")
            target.parent.mkdir(parents=True, exist_ok=True)
            with bundle.extractfile(member) as source:
                target.write_bytes(source.read())
    marker.write_text(fingerprint)
