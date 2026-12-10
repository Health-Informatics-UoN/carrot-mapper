"""
Quick validation of an uploaded SSSOM/TSV file's metadata, run inside the
request.

Only the YAML metadata block is checked: the file itself, the set's id,
version, title and license, and whether the uploader may add this version to
the set. These are the mistakes uploaders make most often, they need the
database, and they give the preview the upload UI shows. The mappings table
(its columns, prefixes and every row) is left to the registry_import DAG,
which checks the whole file, so a file that passes here can still fail there.

The version, license and set-identity rules and their issue codes follow the
DAG's ``libs/registry_import/full_validate_and_load_checks.py`` and
``set_versions.py``, which this API cannot import, so keep the two in step.
Requiring a mapping_set_id, and a mapping_set_title for a set's first version,
is the upload API's own rule (the DAG falls back to a new Carrot set id, and to
the set id as the title). Later versions keep the first version's title and
description, as direct publish does (apply_set_title).
"""

from __future__ import annotations

import hashlib
import re
import uuid
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

import yaml
from django.conf import settings
from django.core.files.uploadedfile import UploadedFile
from django.db.models import Q, QuerySet
from django.utils import timezone
from mapping.models import ScanReport

from registry.models import (
    CARROT_MAPPING_SET_NAMESPACE,
    ImportJob,
    ImportJobStatus,
    License,
    MappingSet,
    MappingSetSeries,
)

ERROR = "error"
WARNING = "warning"

MAX_ISSUES = 200
# YAML is slow to parse, so a metadata block can't be as large as the file.
MAX_METADATA_BYTES = 1024 * 1024
ALLOWED_EXTENSIONS = (".sssom.tsv", ".tsv")

# Problems with the set's identity rather than the file's content: HTTP 409.
CONFLICT_CODES = frozenset(
    {
        "set_uri_not_owned",
        "set_uri_reserved",
        "set_version_exists",
        "set_version_not_newer",
        "set_version_scheme_mismatch",
        "version_in_flight",
    }
)


# Set versions, as in the DAG's libs/registry_import/set_versions.py: SemVer or
# an ISO date, the same scheme for every version of a set_uri, each new version
# higher than all the others.
_SEMVER = re.compile(r"(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})")
_ISO_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
VERSION_FORMAT_HINT = (
    "SemVer MAJOR.MINOR.PATCH (e.g. 1.0.0) or an ISO date (YYYY-MM-DD)"
)


# Uploads must name their set: without a mapping_set_id the DAG would store the
# file as a new set under a new Carrot set id, which the downloadable file
# wouldn't carry. A set's first version also needs a title (apply_set_title).
REQUIRED_SET_SLOTS = (
    "mapping_set_id",
    "mapping_set_version",
    "license",
)
# Column widths in the registry tables.
MAX_LENGTHS = {
    "set_uri": 500,
    "set_version": 100,
    "title": 500,
}


@dataclass
class ValidationReport:
    """The outcome of checking one uploaded file."""

    data: bytes = b""
    sha256: str = ""
    issues: list[dict[str, Any]] = field(default_factory=list)
    errors: int = 0
    dropped: int = 0
    set_uri: str = ""
    set_version: str = ""
    title: str = ""
    license_id: str | None = None
    description: str = ""
    # True when title and description are the set's (apply_set_title), and so
    # are sent to the DAG to use in place of the file's.
    title_from_set: bool = False

    @property
    def valid(self) -> bool:
        return self.errors == 0

    @property
    def has_content_errors(self) -> bool:
        return any(
            issue["level"] == ERROR and issue["code"] not in CONFLICT_CODES
            for issue in self.issues
        )

    def add(self, level, code, message, line=None, column=None) -> None:
        if level == ERROR:
            self.errors += 1
        if len(self.issues) >= MAX_ISSUES:
            self.dropped += 1
            return
        issue: dict[str, Any] = {"level": level, "code": code, "message": message}
        if line is not None:
            issue["line"] = line
        if column is not None:
            issue["column"] = column
        self.issues.append(issue)

    def error(self, code, message, line=None, column=None) -> None:
        self.add(ERROR, code, message, line, column)

    def warning(self, code, message, line=None, column=None) -> None:
        self.add(WARNING, code, message, line, column)

    def as_dict(self) -> dict[str, Any]:
        issues = list(self.issues)
        if self.dropped:
            issues.append(
                {
                    "level": WARNING,
                    "code": "issues_truncated",
                    "message": f"{self.dropped} more issues were not listed",
                }
            )
        return {
            "valid": self.valid,
            "issues": issues,
            "set_uri": self.set_uri,
            "set_version": self.set_version,
            "title": self.title,
            "license": self.license_id,
            "description": self.description,
        }


def version_key(version: str) -> tuple[str, tuple[int, ...]] | None:
    """(scheme, sortable parts) of a valid set version, None for any other text."""
    if match := _SEMVER.fullmatch(version):
        return "semver", tuple(int(part) for part in match.groups())
    if _ISO_DATE.fullmatch(version):
        try:
            day = date.fromisoformat(version)
        except ValueError:
            return None
        return "date", (day.year, day.month, day.day)
    return None


def set_version_error(version: str, existing: list[str]) -> tuple[str, str] | None:
    """(issue code, message) if ``version`` can't follow ``existing``, else None."""
    key = version_key(version)
    if key is None:
        return None
    if version in existing:
        return (
            "set_version_exists",
            f"Version {version} already exists; publish corrections as a new "
            "mapping_set_version",
        )
    keyed = [(k, v) for v in existing if (k := version_key(v)) is not None]
    other_schemes = sorted({v for k, v in keyed if k[0] != key[0]})
    if other_schemes:
        scheme = "a SemVer version" if key[0] == "semver" else "an ISO date"
        return (
            "set_version_scheme_mismatch",
            f"Version {version} is {scheme}, but this mapping set already has "
            f"version {other_schemes[0]}; keep the same scheme",
        )
    if keyed:
        highest_key, highest = max(keyed)
        if key <= highest_key:
            return (
                "set_version_not_newer",
                f"Version {version} is not higher than the latest version "
                f"{highest}; a new version must be higher than every existing one",
            )
    return None


# As the DAG's full_validate_and_load_checks.license_iri_key and match_license.
_LICENSE_IRI_SUFFIX = re.compile(r"(/legalcode(\.[a-z-]+)?|\.html|\.json|\.txt)$")


def license_iri_key(iri: str) -> str:
    """A license IRI ignoring case, scheme, ``www.``, a trailing slash and page suffixes."""
    key = iri.strip().lower()
    key = re.sub(r"^https?://(www\.)?", "", key).rstrip("/")
    return _LICENSE_IRI_SUFFIX.sub("", key).rstrip("/")


def find_license(iri: str) -> str | None:
    """
    The id of the License a file's license IRI stands for, as the DAG decides
    it: an exact license_iri, then an exact see_also, then the same IRI up to
    license_iri_key, preferring a License SPDX hasn't deprecated.
    """
    if not iri:
        return None
    key = license_iri_key(iri)
    best: tuple | None = None
    # Only Licenses a new set may use, as the DAG's get_license_iris_query: a
    # retired License, kept because an existing set uses it, must not match.
    rows = License.objects.filter(is_open=True, is_deprecated=False).values_list(
        "id", "license_iri", "see_also", "is_deprecated"
    )
    for license_id, license_iri, see_also, is_deprecated in rows:
        see_also = see_also or ()
        if license_iri == iri:
            rank = 0
        elif iri in see_also:
            rank = 1
        elif license_iri_key(license_iri) == key:
            rank = 2
        elif any(license_iri_key(alias) == key for alias in see_also):
            rank = 3
        else:
            continue
        candidate = (rank, is_deprecated, license_id)
        if best is None or candidate < best:
            best = candidate
    return best[2] if best else None


def _read_metadata(text: str, report: ValidationReport) -> tuple[dict | None, str, int]:
    """The parsed metadata block (None if unusable), the table text, its offset."""
    lines: list[str] = []
    pos = 0
    while pos < len(text) and text.startswith("#", pos):
        end = text.find("\n", pos)
        end = len(text) if end == -1 else end + 1
        # Spreadsheet programs (Excel) save each '#' line as one cell of a
        # row padded with empty cells, i.e. trailing tabs YAML can't read.
        lines.append(text[pos + 1 : end].rstrip("\r\n\t"))
        pos = end
        if pos > MAX_METADATA_BYTES:
            report.error(
                "metadata_too_large",
                f"The metadata block is larger than {MAX_METADATA_BYTES} bytes",
            )
            return None, "", 0
    body, count = text[pos:], len(lines)
    if not lines:
        report.error(
            "missing_metadata",
            "File has no embedded metadata block ('#'-prefixed YAML)",
            line=1,
        )
        return {}, body, count

    indents = [len(line) - len(line.lstrip(" ")) for line in lines if line.strip()]
    indent = min(indents) if indents else 0
    document = "\n".join(line[indent:] for line in lines)
    try:
        # Aliases can expand enormously in whatever later walks the metadata,
        # and SSSOM metadata has no need for them.
        for event in yaml.parse(document, Loader=yaml.SafeLoader):
            if isinstance(event, yaml.AliasEvent):
                report.error(
                    "invalid_metadata", "YAML aliases are not allowed in metadata"
                )
                return None, body, count
        loaded = yaml.safe_load(document)
    except (yaml.YAMLError, RecursionError) as e:
        mark = getattr(e, "problem_mark", None)
        report.error(
            "invalid_metadata",
            f"Metadata block is not valid YAML: {e}",
            line=(mark.line + 1) if mark else None,
        )
        return None, body, count
    if loaded is None:
        loaded = {}
    if not isinstance(loaded, dict):
        report.error(
            "invalid_metadata",
            "Metadata block must be a YAML mapping of slot: value",
            line=1,
        )
        return None, body, count
    return loaded, body, count


def _slot_text(metadata: dict[str, Any], slot: str, report: ValidationReport) -> str:
    """A metadata slot as text; YAML reads ``1.0`` as a number."""
    value = metadata.get(slot)
    if value in (None, ""):
        return ""
    if isinstance(value, bool) or isinstance(value, (int, float)):
        report.warning(
            "coerced_value",
            f"Metadata slot {slot!r} should be a string; read {value!r} as "
            f"{str(value)!r}. Quote it in the YAML to be sure of the exact text.",
            column=slot,
        )
    return str(value)


def _check_set(metadata: dict[str, Any], report: ValidationReport) -> None:
    for slot in REQUIRED_SET_SLOTS:
        if metadata.get(slot) in (None, ""):
            report.error(
                "missing_metadata_slot",
                f"{slot} is required in the file's metadata",
                column=slot,
            )
    report.set_uri = _slot_text(metadata, "mapping_set_id", report)
    report.set_version = _slot_text(metadata, "mapping_set_version", report)
    # Required for a set's first version only: see apply_set_title.
    report.title = _slot_text(metadata, "mapping_set_title", report).strip()
    description = metadata.get("mapping_set_description")
    if description not in (None, ""):
        if isinstance(description, (dict, list)):
            report.error(
                "invalid_metadata",
                "mapping_set_description must be text",
                column="mapping_set_description",
            )
        else:
            report.description = _slot_text(metadata, "mapping_set_description", report)
    if report.set_version and version_key(report.set_version) is None:
        report.error(
            "invalid_set_version",
            f"mapping_set_version {report.set_version!r} must be {VERSION_FORMAT_HINT}",
            column="mapping_set_version",
        )
    for name, value, slot in (
        ("set_uri", report.set_uri, "mapping_set_id"),
        ("set_version", report.set_version, "mapping_set_version"),
        ("title", report.title, "mapping_set_title"),
    ):
        if len(value) > MAX_LENGTHS[name]:
            report.error(
                "value_too_long",
                f"{name} is {len(value)} characters; the registry allows "
                f"{MAX_LENGTHS[name]}",
                column=slot,
            )

    license_iri = metadata.get("license")
    if license_iri not in (None, ""):
        report.license_id = find_license(str(license_iri))
        if report.license_id is None:
            # As the DAG's resolve_license: the registry hosts open-licensed
            # sets only, so a licence that isn't one of its Licenses is refused.
            report.error(
                "license_not_allowed",
                f"The file's license {license_iri!r} is not one of the "
                "registry's open licences (see /registry/terms)",
                column="license",
            )


def megabytes(size: int) -> str:
    """A file size for people: 31457280 -> '30 MB', 31500000 -> '30.04 MB'."""
    return f"{round(size / (1024 * 1024), 2):g} MB"


def validate_upload(upload: UploadedFile) -> ValidationReport:
    """Check an uploaded file and its metadata block. Touches nothing."""
    report = ValidationReport()
    name = (upload.name or "").lower()
    if not name.endswith(ALLOWED_EXTENSIONS):
        report.error(
            "invalid_file_type",
            f"The file must be named *{' or *'.join(ALLOWED_EXTENSIONS)}",
        )
    limit = settings.REGISTRY_UPLOAD_MAX_BYTES
    if upload.size > limit:
        report.error(
            "file_too_large",
            f"The file is {megabytes(upload.size)}; the limit is {megabytes(limit)}",
        )
    if not report.valid:
        return report

    report.data = upload.read()
    report.sha256 = hashlib.sha256(report.data).hexdigest()
    try:
        text = report.data.decode("utf-8")
    except UnicodeDecodeError as e:
        report.error("invalid_encoding", f"File is not valid UTF-8: {e}")
        return report
    if text.startswith("﻿"):
        text = text[1:]
        report.warning("byte_order_mark", "File starts with a byte order mark")

    metadata, _, _ = _read_metadata(text, report)
    if metadata is None:
        return report
    _check_set(metadata, report)
    return report


def unfinished_imports() -> QuerySet[ImportJob]:
    """
    Import jobs still under way: RUNNING, or PENDING and not stale.

    A job is created PENDING before its file is stored and its DAG run is
    triggered, so a worker that dies in between, or a run that never starts,
    leaves it PENDING for good. Such a job stops counting once it's older than
    REGISTRY_IMPORT_UNTRIGGERED_SECONDS without a DAG run id, or
    REGISTRY_IMPORT_STALE_PENDING_SECONDS with one, so it can't block its set
    version forever. It isn't changed: if its run does start late, the DAG's
    own checks under its set lock decide between it and any later import.
    """
    now = timezone.now()
    untriggered = now - timedelta(seconds=settings.REGISTRY_IMPORT_UNTRIGGERED_SECONDS)
    queued = now - timedelta(seconds=settings.REGISTRY_IMPORT_STALE_PENDING_SECONDS)
    stale = Q(status=ImportJobStatus.PENDING) & (
        Q(dag_run_id="", created_at__lt=untriggered) | Q(created_at__lt=queued)
    )
    return ImportJob.objects.filter(
        status__in=[ImportJobStatus.PENDING, ImportJobStatus.RUNNING]
    ).exclude(stale)


def _of_set(set_uri: str) -> Q:
    """Jobs importing a version of ``set_uri``, by either publish route."""
    return Q(params__set_uri=set_uri) | Q(params__overrides__set_uri=set_uri)


def in_flight_import(set_uri: str, set_version: str) -> ImportJob | None:
    """An unfinished import of this set version, from any publish route."""
    upload = Q(params__set_uri=set_uri, params__set_version=set_version)
    direct = Q(
        params__overrides__set_uri=set_uri,
        params__overrides__set_version=set_version,
    )
    return unfinished_imports().filter(upload | direct).order_by("created_at").first()


def in_flight_versions(set_uri: str) -> list[str]:
    """The versions of ``set_uri`` that unfinished imports are loading."""
    versions = []
    for params in (
        unfinished_imports().filter(_of_set(set_uri)).values_list("params", flat=True)
    ):
        version = params.get("set_version") or params.get("overrides", {}).get(
            "set_version"
        )
        if version:
            versions.append(str(version))
    return versions


def apply_set_title(report: ValidationReport) -> None:
    """
    As direct publish (#1612): every version of a mapping set keeps its first
    version's title and description, so a later version's file may leave them
    out, and if it gives others they are replaced (with a warning). The first
    version must have a title.
    """
    first = (
        MappingSet.objects.filter(series__set_uri=report.set_uri)
        .order_by("created_at")
        .values("title", "description")
        .first()
    )
    if first is None:
        if not report.title:
            report.error(
                "missing_metadata_slot",
                "mapping_set_title is required for the first version of a mapping set",
                column="mapping_set_title",
            )
        return
    for name, slot in (
        ("title", "mapping_set_title"),
        ("description", "mapping_set_description"),
    ):
        given, kept = getattr(report, name), first[name]
        if given and given != kept:
            report.warning(
                "set_metadata_kept",
                f"{slot} {given!r} differs from the mapping set's {kept!r}: every "
                f"version of a set keeps its first version's {name}, so "
                f"{kept!r} is used",
                column=slot,
            )
        setattr(report, name, kept)
    report.title_from_set = True


def carrot_set_uuid(set_uri: str) -> uuid.UUID | None:
    """The uuid of a Carrot set id ({CARROT_MAPPING_SET_NAMESPACE}{uuid})."""
    if not set_uri.startswith(CARROT_MAPPING_SET_NAMESPACE):
        return None
    try:
        return uuid.UUID(set_uri[len(CARROT_MAPPING_SET_NAMESPACE) :].strip("/"))
    except ValueError:
        return None


def check_set_identity(report: ValidationReport, user) -> None:
    """Whether ``user`` may add this version to this set_uri (see the DAG's rules)."""
    set_uri, set_version = report.set_uri, report.set_version
    if not set_uri or not set_version:
        return
    set_uuid = carrot_set_uuid(set_uri)
    if set_uuid and ScanReport.objects.filter(uuid=set_uuid).exists():
        report.error(
            "set_uri_reserved",
            f"Mapping set {set_uri} belongs to a scan report on this Carrot "
            "instance; publish it from the scan report instead of uploading it",
            column="mapping_set_id",
        )
    elif (
        set_uuid
        and MappingSetSeries.objects.filter(pk=set_uuid)
        .exclude(set_uri=set_uri)
        .exists()
    ):
        # A Carrot set id's series takes its uuid as its id, so it can't reuse
        # the id another set already has.
        report.error(
            "set_uri_reserved",
            f"Mapping set {set_uri} uses the id of another mapping set; use "
            "another mapping_set_id",
            column="mapping_set_id",
        )
    series = MappingSetSeries.objects.filter(set_uri=set_uri).first()
    if series is not None and (
        series.publisher_id is None or series.publisher_id != user.pk
    ):
        report.error(
            "set_uri_not_owned",
            f"Mapping set {set_uri} already exists and was published by another "
            "user; only its publisher can add versions. Use another mapping_set_id",
            column="mapping_set_id",
        )
    existing = list(
        MappingSet.objects.filter(series__set_uri=set_uri).values_list(
            "set_version", flat=True
        )
    )
    error = set_version_error(set_version, existing)
    if error is None:
        # A version still being imported counts too, so two versions loaded
        # out of order are refused here rather than by the DAG later.
        error = set_version_error(set_version, existing + in_flight_versions(set_uri))
        if error:
            error = (error[0], f"{error[1]} (counting versions still being imported)")
    if error:
        code, message = error
        report.error(
            code, f"Mapping set {set_uri}: {message}", column="mapping_set_version"
        )
