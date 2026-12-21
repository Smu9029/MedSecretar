"""Restore bundled, unmodified blank forms without network access."""
import hashlib
from pathlib import Path
import tarfile
import os
import shutil
import tempfile


def _restore(archive_name, marker_name, catalog_name):
    archive = Path(__file__).resolve().parent.parent / archive_name
    destination = Path(__file__).resolve().parent / "library"
    if not archive.exists():
        if not (destination / catalog_name).exists():
            raise RuntimeError(f"Отсутствует архив библиотеки {archive_name}")
        return
    digest=hashlib.sha256()
    with archive.open("rb") as source:
        for chunk in iter(lambda:source.read(1 << 20),b""):digest.update(chunk)
    fingerprint=digest.hexdigest()
    marker = destination / marker_name
    if marker.exists() and (destination / catalog_name).is_file() and marker.read_text() == fingerprint:
        return
    destination.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive, "r:xz") as bundle:
        members = bundle.getmembers()
        if sum(member.size for member in members) > 100 * 1024 * 1024:
            raise RuntimeError("Архив библиотеки слишком велик")
        for member in sorted(members,key=lambda m:m.name==catalog_name):
            target = (destination / member.name).resolve()
            if not target.is_relative_to(destination.resolve()) or not member.isfile():
                raise RuntimeError("Некорректный путь в архиве библиотеки")
            target.parent.mkdir(parents=True, exist_ok=True)
            with bundle.extractfile(member) as source:
                _atomic_copy(source,target)
    from io import BytesIO
    _atomic_copy(BytesIO(fingerprint.encode()),marker)


def _atomic_copy(source,target):
    # Readers never observe a half-copied PDF or JSON if two workers start together.
    with tempfile.NamedTemporaryFile(dir=target.parent,delete=False) as output:
        temp=Path(output.name)
        try:
            shutil.copyfileobj(source,output,length=1<<20)
            output.flush();output.close()
            os.replace(temp,target)
        finally:temp.unlink(missing_ok=True)


def restore_library():
    _restore("library.bundle.tar.xz", ".bundle-sha256", "catalog.json")
    _restore("library.supplement.bundle.tar.xz", ".supplement-sha256", "catalog_202612.json")
