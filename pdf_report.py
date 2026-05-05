#!/usr/bin/env python3
"""Generate a polished multi-page PDF incident report without external deps."""

from __future__ import annotations

import json
from collections import Counter
from datetime import datetime
from pathlib import Path


PAGE_WIDTH = 841.89
PAGE_HEIGHT = 595.28
MARGIN = 42.0

ROOT = Path(__file__).resolve().parent
REPORT_DATA_PATH = ROOT / "report_data.json"

COLORS = {
    "navy": (0.05, 0.11, 0.18),
    "navy_soft": (0.10, 0.18, 0.28),
    "paper": (0.982, 0.988, 0.996),
    "panel": (0.955, 0.972, 0.988),
    "panel_alt": (0.94, 0.958, 0.978),
    "line": (0.82, 0.86, 0.91),
    "ink": (0.10, 0.15, 0.23),
    "muted": (0.39, 0.47, 0.57),
    "accent": (0.12, 0.44, 0.71),
    "accent_soft": (0.88, 0.94, 0.99),
    "high": (0.76, 0.20, 0.31),
    "high_soft": (0.99, 0.91, 0.93),
    "medium": (0.73, 0.53, 0.07),
    "medium_soft": (1.0, 0.96, 0.87),
    "low": (0.13, 0.52, 0.38),
    "low_soft": (0.90, 0.97, 0.94),
}

SEVERITY_ORDER = {"high": 0, "medium": 1, "low": 2}


def pdf_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def load_report_data() -> dict:
    return json.loads(REPORT_DATA_PATH.read_text())


def reporting_month(report: dict) -> str:
    incidents = report.get("incidents", [])
    if not incidents:
        return "Current reporting period"

    latest = max(datetime.fromisoformat(item["date"]) for item in incidents)
    return latest.strftime("%B %Y")


def monthly_totals(report: dict) -> list[dict]:
    incidents = report.get("incidents", [])
    counts: Counter = Counter()
    for incident in incidents:
        month_key = incident["date"][:7]
        counts[month_key] += 1

    if not counts:
        return [{"month": "N/A", "total": 0}]

    ordered = sorted(counts.items())
    return [
        {
            "month": datetime.strptime(month_key, "%Y-%m").strftime("%b"),
            "total": total,
        }
        for month_key, total in ordered
    ]


def wrap_text(text: str, font_size: float, max_width: float) -> list[str]:
    words = text.split()
    if not words:
        return []

    avg_char_width = font_size * 0.50
    max_chars = max(8, int(max_width / avg_char_width))
    lines: list[str] = []
    current = words[0]

    for word in words[1:]:
        candidate = f"{current} {word}"
        if len(candidate) <= max_chars:
            current = candidate
        else:
            lines.append(current)
            current = word

    lines.append(current)
    return lines


def fit_text(text: str, font_size: float, max_width: float) -> str:
    avg_char_width = font_size * 0.50
    max_chars = max(8, int(max_width / avg_char_width))
    if len(text) <= max_chars:
        return text
    if max_chars <= 3:
        return text[:max_chars]
    return f"{text[: max_chars - 3].rstrip()}..."


class Canvas:
    def __init__(self, width: float = PAGE_WIDTH, height: float = PAGE_HEIGHT) -> None:
        self.width = width
        self.height = height
        self.parts: list[str] = []

    def _y(self, top_y: float, height: float = 0.0) -> float:
        return self.height - top_y - height

    def rect(
        self,
        x: float,
        y: float,
        width: float,
        height: float,
        *,
        fill: tuple[float, float, float] | None = None,
        stroke: tuple[float, float, float] | None = None,
        line_width: float = 1.0,
    ) -> None:
        if fill:
            r, g, b = fill
            self.parts.append(f"{r:.3f} {g:.3f} {b:.3f} rg")
        if stroke:
            r, g, b = stroke
            self.parts.append(f"{r:.3f} {g:.3f} {b:.3f} RG")
            self.parts.append(f"{line_width:.2f} w")
        operator = "B" if fill and stroke else "f" if fill else "S"
        self.parts.append(f"{x:.2f} {self._y(y, height):.2f} {width:.2f} {height:.2f} re {operator}")

    def line(
        self, x1: float, y1: float, x2: float, y2: float, color: tuple[float, float, float], line_width: float = 1.0
    ) -> None:
        r, g, b = color
        self.parts.append(f"{r:.3f} {g:.3f} {b:.3f} RG")
        self.parts.append(f"{line_width:.2f} w")
        self.parts.append(f"{x1:.2f} {self._y(y1):.2f} m {x2:.2f} {self._y(y2):.2f} l S")

    def circle(
        self,
        cx: float,
        cy: float,
        radius: float,
        *,
        fill: tuple[float, float, float] | None = None,
        stroke: tuple[float, float, float] | None = None,
        line_width: float = 1.0,
    ) -> None:
        k = 0.5522847498
        x0 = cx - radius
        x1 = cx - radius * k
        x2 = cx + radius * k
        x3 = cx + radius
        y0 = cy - radius
        y1 = cy - radius * k
        y2 = cy + radius * k
        y3 = cy + radius
        if fill:
            r, g, b = fill
            self.parts.append(f"{r:.3f} {g:.3f} {b:.3f} rg")
        if stroke:
            r, g, b = stroke
            self.parts.append(f"{r:.3f} {g:.3f} {b:.3f} RG")
            self.parts.append(f"{line_width:.2f} w")
        op = "B" if fill and stroke else "f" if fill else "S"
        self.parts.append(
            f"{x0:.2f} {self._y(cy):.2f} m "
            f"{x0:.2f} {self._y(y1):.2f} {x1:.2f} {self._y(y0):.2f} {cx:.2f} {self._y(y0):.2f} c "
            f"{x2:.2f} {self._y(y0):.2f} {x3:.2f} {self._y(y1):.2f} {x3:.2f} {self._y(cy):.2f} c "
            f"{x3:.2f} {self._y(y2):.2f} {x2:.2f} {self._y(y3):.2f} {cx:.2f} {self._y(y3):.2f} c "
            f"{x1:.2f} {self._y(y3):.2f} {x0:.2f} {self._y(y2):.2f} {x0:.2f} {self._y(cy):.2f} c {op}"
        )

    def capsule(
        self,
        x: float,
        y: float,
        width: float,
        height: float,
        *,
        fill: tuple[float, float, float],
        stroke: tuple[float, float, float] | None = None,
        line_width: float = 1.0,
    ) -> None:
        radius = height / 2
        center_width = max(0.0, width - height)
        if center_width > 0:
            self.rect(x + radius, y, center_width, height, fill=fill, stroke=stroke, line_width=line_width)
        self.circle(x + radius, y + radius, radius, fill=fill, stroke=stroke, line_width=line_width)
        self.circle(x + width - radius, y + radius, radius, fill=fill, stroke=stroke, line_width=line_width)

    def text(
        self,
        x: float,
        y: float,
        text: str,
        *,
        font: str = "F1",
        size: float = 12.0,
        color: tuple[float, float, float] = COLORS["ink"],
    ) -> None:
        r, g, b = color
        self.parts.append("BT")
        self.parts.append(f"/{font} {size:.2f} Tf")
        self.parts.append(f"{r:.3f} {g:.3f} {b:.3f} rg")
        self.parts.append(f"1 0 0 1 {x:.2f} {self._y(y):.2f} Tm")
        self.parts.append(f"({pdf_escape(text)}) Tj")
        self.parts.append("ET")

    def text_block(
        self,
        x: float,
        y: float,
        text: str,
        *,
        width: float,
        font: str = "F1",
        size: float = 12.0,
        color: tuple[float, float, float] = COLORS["ink"],
        leading: float | None = None,
        max_lines: int | None = None,
    ) -> float:
        lines = wrap_text(text, size, width)
        if max_lines and len(lines) > max_lines:
            lines = lines[:max_lines]
            lines[-1] = fit_text(lines[-1], size, width)
        step = leading or size * 1.35
        cursor = y
        for line in lines:
            self.text(x, cursor, line, font=font, size=size, color=color)
            cursor += step
        return cursor

    def stream(self) -> bytes:
        return "\n".join(self.parts).encode()


class PdfDocument:
    def __init__(self) -> None:
        self.pages: list[bytes] = []

    def add_page(self, canvas: Canvas) -> None:
        self.pages.append(canvas.stream())

    def render(self) -> bytes:
        objects: list[bytes] = []

        def add_object(data: bytes) -> int:
            objects.append(data)
            return len(objects)

        font_regular = add_object(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
        font_bold = add_object(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")

        content_ids: list[int] = []
        page_ids: list[int] = []
        for stream in self.pages:
            content = b"<< /Length %d >>\nstream\n%s\nendstream" % (len(stream), stream)
            content_ids.append(add_object(content))
            page_ids.append(0)

        pages_placeholder = add_object(b"")
        kids: list[str] = []

        for index, content_id in enumerate(content_ids):
            page_obj = (
                f"<< /Type /Page /Parent {pages_placeholder} 0 R /MediaBox [0 0 {PAGE_WIDTH:.2f} {PAGE_HEIGHT:.2f}] "
                f"/Resources << /Font << /F1 {font_regular} 0 R /F2 {font_bold} 0 R >> >> /Contents {content_id} 0 R >>"
            ).encode()
            page_ids[index] = add_object(page_obj)
            kids.append(f"{page_ids[index]} 0 R")

        objects[pages_placeholder - 1] = f"<< /Type /Pages /Count {len(page_ids)} /Kids [{' '.join(kids)}] >>".encode()
        catalog_id = add_object(f"<< /Type /Catalog /Pages {pages_placeholder} 0 R >>".encode())

        pdf = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets = [0]
        for object_id, data in enumerate(objects, start=1):
            offsets.append(len(pdf))
            pdf.extend(f"{object_id} 0 obj\n".encode())
            pdf.extend(data)
            pdf.extend(b"\nendobj\n")

        xref_offset = len(pdf)
        pdf.extend(f"xref\n0 {len(objects) + 1}\n".encode())
        pdf.extend(b"0000000000 65535 f \n")
        for offset in offsets[1:]:
            pdf.extend(f"{offset:010d} 00000 n \n".encode())
        pdf.extend(
            f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\nstartxref\n{xref_offset}\n%%EOF".encode()
        )
        return bytes(pdf)


def sorted_incidents(report: dict) -> list[dict]:
    return sorted(report["incidents"], key=lambda item: (SEVERITY_ORDER[item["severity"]], item["title"].lower()))


def severity_counts(report: dict) -> Counter:
    return Counter(incident["severity"] for incident in report["incidents"])


def status_counts(report: dict) -> Counter:
    return Counter(incident["status"] for incident in report["incidents"])


def tag_counts(report: dict) -> Counter:
    counts: Counter = Counter()
    for incident in report["incidents"]:
        counts.update(incident["tags"])
    return counts


def severity_color(level: str) -> tuple[float, float, float]:
    return COLORS[level]


def severity_soft(level: str) -> tuple[float, float, float]:
    return COLORS[f"{level}_soft"]


def draw_badge(canvas: Canvas, x: float, y: float, text: str, color_key: str) -> float:
    width = max(52.0, len(text) * 5.8 + 18.0)
    fill = COLORS["accent_soft"] if color_key == "accent" else COLORS[f"{color_key}_soft"]
    ink = COLORS["accent"] if color_key == "accent" else COLORS[color_key]
    canvas.capsule(x, y, width, 18, fill=fill, stroke=fill)
    canvas.text(x + 9, y + 12.2, text.upper(), font="F2", size=8.2, color=ink)
    return width


def draw_page_footer(canvas: Canvas, page_number: int, label: str) -> None:
    canvas.line(MARGIN, PAGE_HEIGHT - 34, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 34, COLORS["line"])
    canvas.text(MARGIN, PAGE_HEIGHT - 18, label.upper(), font="F2", size=8.5, color=COLORS["muted"])
    canvas.text(PAGE_WIDTH - 80, PAGE_HEIGHT - 18, f"PAGE {page_number}", font="F2", size=8.5, color=COLORS["muted"])


def draw_cover_page(canvas: Canvas, report: dict, page_number: int) -> None:
    canvas.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT, fill=COLORS["paper"])
    canvas.rect(0, 0, PAGE_WIDTH * 0.64, PAGE_HEIGHT, fill=COLORS["navy"])
    canvas.rect(PAGE_WIDTH * 0.64, 0, PAGE_WIDTH * 0.36, PAGE_HEIGHT, fill=COLORS["paper"])
    canvas.rect(0, 0, PAGE_WIDTH, 14, fill=COLORS["accent"])
    canvas.rect(PAGE_WIDTH * 0.69, 72, 210, 224, fill=COLORS["panel"], stroke=COLORS["line"])
    canvas.rect(PAGE_WIDTH * 0.69 + 22, 96, 112, 112, fill=COLORS["accent_soft"], stroke=COLORS["accent_soft"])
    canvas.rect(PAGE_WIDTH * 0.69 + 150, 96, 38, 22, fill=COLORS["high_soft"], stroke=COLORS["high_soft"])
    canvas.rect(PAGE_WIDTH * 0.69 + 150, 126, 38, 22, fill=COLORS["medium_soft"], stroke=COLORS["medium_soft"])
    canvas.rect(PAGE_WIDTH * 0.69 + 150, 156, 38, 22, fill=COLORS["low_soft"], stroke=COLORS["low_soft"])
    canvas.rect(PAGE_WIDTH * 0.69 + 22, 224, 166, 10, fill=COLORS["accent_soft"], stroke=COLORS["accent_soft"])
    canvas.rect(PAGE_WIDTH * 0.69 + 22, 246, 124, 10, fill=COLORS["accent_soft"], stroke=COLORS["accent_soft"])

    canvas.text(MARGIN, 58, "OSINT THREAT DETECTION PLATFORM", font="F2", size=11, color=(0.75, 0.84, 0.93))
    canvas.text(MARGIN, 108, "OSINT Incident Report", font="F2", size=34, color=(1.0, 1.0, 1.0))
    canvas.text(MARGIN, 142, reporting_month(report), font="F1", size=16, color=(0.86, 0.92, 0.98))
    canvas.text(MARGIN, 182, "Executive Summary", font="F2", size=10.5, color=(0.75, 0.84, 0.93))
    canvas.rect(MARGIN, 198, 450, 170, fill=COLORS["navy_soft"], stroke=(0.20, 0.33, 0.48))
    canvas.text_block(
        MARGIN + 18,
        226,
        report["overallSummary"],
        width=414,
        font="F1",
        size=12.6,
        color=(0.95, 0.97, 1.0),
        leading=18.5,
        max_lines=8,
    )

    counts = severity_counts(report)
    stats = status_counts(report)
    metrics = [
        ("Total Incidents", str(len(report["incidents"])), COLORS["accent"]),
        ("High Severity", str(counts["high"]), COLORS["high"]),
        ("Open Cases", str(stats["open"] + stats["under investigation"]), COLORS["medium"]),
    ]
    base_y = 392
    for index, (label, value, color) in enumerate(metrics):
        box_x = MARGIN + index * 146
        canvas.rect(box_x, base_y, 128, 82, fill=COLORS["navy_soft"], stroke=(0.20, 0.33, 0.48))
        canvas.rect(box_x, base_y, 7, 82, fill=color, stroke=color)
        canvas.text(box_x + 16, base_y + 23, label.upper(), font="F2", size=8.8, color=(0.75, 0.84, 0.93))
        canvas.text(box_x + 16, base_y + 58, value, font="F2", size=25, color=(1.0, 1.0, 1.0))

    top_tags = tag_counts(report).most_common(3)
    canvas.text(PAGE_WIDTH * 0.69 + 22, 330, "Leading Indicators", font="F2", size=10.2, color=COLORS["muted"])
    right_y = 356
    for tag, count in top_tags:
        canvas.text(PAGE_WIDTH * 0.69 + 22, right_y, fit_text(tag, 11.4, 132), font="F2", size=11.4, color=COLORS["ink"])
        canvas.capsule(PAGE_WIDTH * 0.69 + 22, right_y + 12, 120, 8, fill=COLORS["accent_soft"], stroke=COLORS["accent_soft"])
        fill_width = min(120.0, 28.0 + count * 18.0)
        canvas.capsule(PAGE_WIDTH * 0.69 + 22, right_y + 12, fill_width, 8, fill=COLORS["accent"], stroke=COLORS["accent"])
        canvas.text(PAGE_WIDTH * 0.69 + 152, right_y + 7, str(count), font="F2", size=10, color=COLORS["accent"])
        right_y += 44

    canvas.text(PAGE_WIDTH * 0.69 + 22, 494, "Distribution Copy", font="F2", size=10.2, color=COLORS["muted"])
    canvas.text_block(
        PAGE_WIDTH * 0.69 + 22,
        516,
        "Prepared for controlled incident review and internal briefing circulation.",
        width=172,
        size=10.4,
        color=COLORS["ink"],
        leading=14,
        max_lines=3,
    )

    canvas.text(MARGIN, PAGE_HEIGHT - 18, "Prepared for executive distribution", font="F2", size=8.5, color=(0.75, 0.84, 0.93))
    canvas.text(PAGE_WIDTH - 80, PAGE_HEIGHT - 18, f"PAGE {page_number}", font="F2", size=8.5, color=COLORS["muted"])


def incident_row_height(_: dict) -> float:
    return 186.0


def draw_header_band(canvas: Canvas, title: str, subtitle: str) -> None:
    canvas.rect(0, 0, PAGE_WIDTH, 72, fill=COLORS["paper"])
    canvas.rect(0, 0, PAGE_WIDTH, 10, fill=COLORS["accent"])
    canvas.text(MARGIN, 38, title, font="F2", size=23, color=COLORS["ink"])
    canvas.text(MARGIN, 58, subtitle.upper(), font="F2", size=8.8, color=COLORS["muted"])


def draw_tags(canvas: Canvas, x: float, y: float, tags: list[str], row_width: float) -> None:
    cursor_x = x
    cursor_y = y
    line_height = 22
    visible_tags = tags[:4]
    if len(tags) > 4:
        visible_tags = [*visible_tags[:3], f"+{len(tags) - 3} more"]
    for tag in visible_tags:
        display = fit_text(tag, 7.4, min(row_width, 92))
        width = max(54.0, len(display) * 5.0 + 18.0)
        if cursor_x + width > x + row_width:
            cursor_x = x
            cursor_y += line_height
        canvas.capsule(cursor_x, cursor_y, width, 16, fill=COLORS["accent_soft"], stroke=COLORS["accent_soft"])
        canvas.text(cursor_x + 8, cursor_y + 11.0, display.upper(), font="F2", size=7.2, color=COLORS["accent"])
        cursor_x += width + 6


def draw_incident_row(canvas: Canvas, incident: dict, x: float, y: float, width: float, height: float) -> None:
    level = incident["severity"]
    canvas.rect(x, y, width, height, fill=(1, 1, 1), stroke=COLORS["line"])
    canvas.rect(x, y, 8, height, fill=severity_color(level), stroke=severity_color(level))
    canvas.capsule(x + 18, y + 14, 166, 20, fill=severity_soft(level), stroke=severity_soft(level))
    canvas.text(x + 28, y + 27, incident["location"].upper(), font="F2", size=8.4, color=severity_color(level))

    severity_w = max(58.0, len(incident["severity"]) * 5.8 + 18.0)
    status_w = max(72.0, len(incident["status"]) * 5.8 + 18.0)
    status_x = x + width - 20 - status_w
    severity_x = status_x - 8 - severity_w
    draw_badge(canvas, severity_x, y + 15, incident["severity"], incident["severity"])
    draw_badge(canvas, status_x, y + 15, incident["status"], "accent")

    canvas.text_block(x + 18, y + 54, incident["title"], width=width - 36, font="F2", size=14.6, max_lines=2)
    canvas.line(x + 18, y + 86, x + width - 18, y + 86, COLORS["line"])

    body_x = x + 18
    source_x = x + 400
    tags_x = x + 626
    section_top = y + 104

    canvas.text(body_x, section_top, "INCIDENT SUMMARY", font="F2", size=8.0, color=COLORS["muted"])
    canvas.text_block(body_x, section_top + 18, incident["body"], width=332, size=10.0, color=COLORS["ink"], leading=13, max_lines=5)

    canvas.text(source_x, section_top, "SOURCE POST", font="F2", size=8.0, color=COLORS["muted"])
    canvas.text_block(
        source_x,
        section_top + 18,
        incident["sourcePost"],
        width=190,
        font="F2",
        size=9.0,
        color=COLORS["ink"],
        leading=11.4,
        max_lines=4,
    )
    canvas.text(source_x, section_top + 72, fit_text(incident["sourceUrl"], 8.0, 190), size=8.0, color=COLORS["muted"])

    canvas.text(tags_x, section_top, "THEMES", font="F2", size=8.0, color=COLORS["muted"])
    draw_tags(canvas, tags_x, section_top + 16, incident["tags"], width - (tags_x - x) - 20)


def paginate_incidents(report: dict) -> list[list[dict]]:
    incidents = sorted_incidents(report)
    return [incidents[index : index + 2] for index in range(0, len(incidents), 2)]


def draw_case_log_page(canvas: Canvas, incidents: list[dict], report: dict, page_number: int, section_index: int) -> None:
    draw_header_band(canvas, "Incident Log", f"{reporting_month(report)} incident detail")
    canvas.text(MARGIN, 92, f"Section {section_index}", font="F2", size=9, color=COLORS["muted"])
    canvas.text(PAGE_WIDTH - 190, 92, f"{len(incidents)} incidents on this page", font="F2", size=9, color=COLORS["muted"])

    top_y = 112
    for incident in incidents:
        height = incident_row_height(incident)
        draw_incident_row(canvas, incident, MARGIN, top_y, PAGE_WIDTH - MARGIN * 2, height)
        top_y += height + 20

    draw_page_footer(canvas, page_number, "Incident Log")


def draw_stat_box(canvas: Canvas, x: float, y: float, width: float, label: str, value: str, color: tuple[float, float, float]) -> None:
    canvas.rect(x, y, width, 72, fill=(1, 1, 1), stroke=COLORS["line"])
    canvas.rect(x, y, 8, 72, fill=color, stroke=color)
    canvas.text(x + 18, y + 22, label.upper(), font="F2", size=8.8, color=COLORS["muted"])
    canvas.text(x + 18, y + 52, value, font="F2", size=24, color=COLORS["ink"])


def draw_bar_chart(canvas: Canvas, report: dict, x: float, y: float, width: float, height: float) -> None:
    monthly = monthly_totals(report)
    max_total = max(item["total"] for item in monthly)
    canvas.rect(x, y, width, height, fill=(1, 1, 1), stroke=COLORS["line"])
    chart_x = x + 18
    chart_y = y + 18
    chart_w = width - 36
    chart_h = height - 42

    for i in range(5):
        line_y = chart_y + i * (chart_h / 4)
        canvas.line(chart_x, line_y, chart_x + chart_w, line_y, COLORS["line"])

    step = chart_w / len(monthly)
    bar_width = step * 0.56
    for index, item in enumerate(monthly):
        bar_height = (item["total"] / max_total) * (chart_h - 14)
        left = chart_x + index * step + (step - bar_width) / 2
        top = chart_y + chart_h - bar_height
        canvas.rect(left, top, bar_width, bar_height, fill=COLORS["accent"], stroke=COLORS["accent"])
        canvas.text(left - 1, y + height - 10, item["month"], size=8.4, color=COLORS["muted"])


def draw_analytics_page(canvas: Canvas, report: dict, page_number: int) -> None:
    draw_header_band(canvas, "Analytics", f"{reporting_month(report)} summary")
    sev = severity_counts(report)
    stat = status_counts(report)
    tags = tag_counts(report).most_common(6)

    box_w = 116
    draw_stat_box(canvas, MARGIN, 90, box_w, "High", str(sev["high"]), COLORS["high"])
    draw_stat_box(canvas, MARGIN + 128, 90, box_w, "Medium", str(sev["medium"]), COLORS["medium"])
    draw_stat_box(canvas, MARGIN + 256, 90, box_w, "Low", str(sev["low"]), COLORS["low"])
    draw_stat_box(canvas, MARGIN + 404, 90, box_w, "Open", str(stat["open"]), COLORS["accent"])
    draw_stat_box(canvas, MARGIN + 532, 90, box_w, "Investigating", str(stat["under investigation"]), COLORS["medium"])
    draw_stat_box(canvas, MARGIN + 660, 90, box_w, "Closed", str(stat["closed"]), COLORS["low"])

    canvas.text(MARGIN, 188, "Monthly Incident Trend", font="F2", size=10, color=COLORS["muted"])
    draw_bar_chart(canvas, report, MARGIN, 202, 390, 152)

    panel_x = 448
    panel_y = 202
    panel_w = PAGE_WIDTH - panel_x - MARGIN
    panel_h = 152
    canvas.text(panel_x, 188, "Top Repeating Indicators", font="F2", size=10, color=COLORS["muted"])
    canvas.rect(panel_x, panel_y, panel_w, panel_h, fill=COLORS["panel"], stroke=COLORS["line"])
    row_y = panel_y + 22
    for tag, count in tags:
        canvas.text(panel_x + 18, row_y, fit_text(tag, 11, panel_w - 68), font="F2", size=11, color=COLORS["ink"])
        canvas.text(panel_x + panel_w - 28, row_y, str(count), font="F2", size=11, color=COLORS["accent"])
        canvas.line(panel_x + 18, row_y + 10, panel_x + panel_w - 18, row_y + 10, COLORS["line"])
        row_y += 24

    canvas.text(MARGIN, 392, "Operational Readout", font="F2", size=10, color=COLORS["muted"])
    canvas.rect(MARGIN, 406, PAGE_WIDTH - MARGIN * 2, 118, fill=COLORS["panel"], stroke=COLORS["line"])
    readout = [
        f"{sev['high']} high-severity incidents lead the reporting period, concentrated in public-official and civic-target scenarios.",
        f"{stat['open'] + stat['under investigation']} cases remain active or under investigation and should stay in near-term monitoring queues.",
        "Tag frequency continues to favor direct threats, protest-linked escalation, and grievance-driven targeting over generalized harassment.",
    ]
    readout_y = 430
    for line in readout:
        canvas.circle(MARGIN + 16, readout_y - 4, 3.2, fill=COLORS["accent"], stroke=COLORS["accent"])
        canvas.text_block(MARGIN + 28, readout_y, line, width=PAGE_WIDTH - MARGIN * 2 - 44, size=11, color=COLORS["ink"], leading=16, max_lines=2)
        readout_y += 30

    draw_page_footer(canvas, page_number, "Analytics")


def build_pdf(report: dict) -> bytes:
    document = PdfDocument()
    page_number = 1

    cover = Canvas()
    draw_cover_page(cover, report, page_number)
    document.add_page(cover)
    page_number += 1

    for section_index, incidents in enumerate(paginate_incidents(report), start=1):
        page = Canvas()
        draw_case_log_page(page, incidents, report, page_number, section_index)
        document.add_page(page)
        page_number += 1

    analytics = Canvas()
    draw_analytics_page(analytics, report, page_number)
    document.add_page(analytics)

    return document.render()


def generate_pdf_bytes() -> bytes:
    return build_pdf(load_report_data())


__all__ = ["generate_pdf_bytes", "load_report_data"]
