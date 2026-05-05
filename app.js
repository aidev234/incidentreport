let report;
let filteredIncidents = [];
let previousWindowIncidents = [];
let incidentMap;
let leafletPromise;

const severityOrder = { high: 0, medium: 1, low: 2 };
const rangeOptions = {
  week: { label: "Past week", days: 7 },
  month: { label: "Overview", days: 30 },
  quarter: { label: "Past quarter", days: 90 },
  year: { label: "Past year", days: 365 },
  all: { label: "All time", days: null }
};

const state = {
  range: "month",
  search: "",
  severity: "all",
  status: "all",
  region: "all",
  tag: "all"
};

const dom = {
  dashboardSummary: document.getElementById("dashboardSummary"),
  searchInput: document.getElementById("searchInput"),
  severityFilter: document.getElementById("severityFilter"),
  statusFilter: document.getElementById("statusFilter"),
  regionFilter: document.getElementById("regionFilter"),
  tagFilter: document.getElementById("tagFilter"),
  resetFiltersBtn: document.getElementById("resetFiltersBtn"),
  filtersToggleBtn: document.getElementById("filtersToggleBtn"),
  filtersMenu: document.getElementById("filtersMenu"),
  filtersBackdrop: document.getElementById("filtersBackdrop"),
  filterResultLabel: document.getElementById("filterResultLabel"),
  dateRangeDescription: document.getElementById("dateRangeDescription"),
  comparisonGrid: document.getElementById("comparisonGrid"),
  tagCloud: document.getElementById("tagCloud"),
  mapWindowLabel: document.getElementById("mapWindowLabel"),
  mapState: document.getElementById("mapState"),
  mapHelp: document.getElementById("mapHelp"),
  severitySummary: document.getElementById("severitySummary"),
  activeFilterBar: document.getElementById("activeFilterBar"),
  incidentGrid: document.getElementById("incidentGrid"),
  tableCountLabel: document.getElementById("tableCountLabel"),
  pdfExportBtn: document.getElementById("pdfExportBtn"),
  dateRangeSelector: document.getElementById("dateRangeSelector")
};

const setMapState = (message, hidden = false) => {
  dom.mapState.textContent = message;
  dom.mapState.classList.toggle("is-hidden", hidden);
};

const setFiltersMenuOpen = (isOpen) => {
  dom.filtersMenu.hidden = !isOpen;
  dom.filtersBackdrop.hidden = !isOpen;
  dom.filtersToggleBtn.setAttribute("aria-expanded", String(isOpen));
  document.body.classList.toggle("filters-modal-open", isOpen);
};

const formatTitleCase = (value) =>
  value
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

const formatDateLong = (value) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(value));

const formatDateCompact = (value) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric"
  }).format(new Date(value));

const formatMonthShort = (value) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short"
  }).format(new Date(value));

const escapeAttribute = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const formatPercentChange = (current, previous) => {
  if (previous === 0 && current === 0) return "0%";
  if (previous === 0) return "New";
  const delta = Math.round(((current - previous) / previous) * 100);
  return `${delta > 0 ? "+" : ""}${delta}%`;
};

const loadReport = async () => {
  const response = await fetch("./report_data.json?v=20260414a", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`report_load_failed:${response.status}`);
  }

  report = await response.json();
  report.incidents = report.incidents.map((incident) => ({
    ...incident,
    dateObj: new Date(incident.date)
  }));
};

const getLatestIncidentDate = () =>
  report.incidents.reduce(
    (latest, incident) => (incident.dateObj > latest ? incident.dateObj : latest),
    report.incidents[0]?.dateObj || new Date()
  );

const populateSelect = (element, values, defaultLabel) => {
  element.innerHTML =
    `<option value="all">${defaultLabel}</option>` +
    values
      .map((value) => `<option value="${value}">${formatTitleCase(value)}</option>`)
      .join("");
};

const initFilters = () => {
  const severities = [...new Set(report.incidents.map((incident) => incident.severity))].sort(
    (a, b) => severityOrder[a] - severityOrder[b]
  );
  const statuses = [...new Set(report.incidents.map((incident) => incident.status))].sort();
  const regions = [...new Set(report.incidents.map((incident) => incident.region))].sort();
  const tags = [...new Set(report.incidents.flatMap((incident) => incident.tags))].sort();

  populateSelect(dom.severityFilter, severities, "All severities");
  populateSelect(dom.statusFilter, statuses, "All statuses");
  populateSelect(dom.regionFilter, regions, "All regions");
  populateSelect(dom.tagFilter, tags, "All tags");

  dom.dateRangeSelector.querySelectorAll("[data-range]").forEach((button) => {
    button.addEventListener("click", () => {
      state.range = button.dataset.range;
      syncRangeButtons();
      applyFilters();
    });
  });

  dom.searchInput.addEventListener("input", (event) => {
    state.search = event.target.value.trim().toLowerCase();
    applyFilters();
  });

  dom.severityFilter.addEventListener("change", (event) => {
    state.severity = event.target.value;
    applyFilters();
  });

  dom.statusFilter.addEventListener("change", (event) => {
    state.status = event.target.value;
    applyFilters();
  });

  dom.regionFilter.addEventListener("change", (event) => {
    state.region = event.target.value;
    applyFilters();
  });

  dom.tagFilter.addEventListener("change", (event) => {
    state.tag = event.target.value;
    applyFilters();
  });

  dom.resetFiltersBtn.addEventListener("click", () => {
    state.range = "month";
    state.search = "";
    state.severity = "all";
    state.status = "all";
    state.region = "all";
    state.tag = "all";

    dom.searchInput.value = "";
    dom.severityFilter.value = "all";
    dom.statusFilter.value = "all";
    dom.regionFilter.value = "all";
    dom.tagFilter.value = "all";

    syncRangeButtons();
    applyFilters();
  });

  dom.filtersToggleBtn.addEventListener("click", () => {
    const isOpen = dom.filtersToggleBtn.getAttribute("aria-expanded") === "true";
    setFiltersMenuOpen(!isOpen);
  });

  dom.filtersBackdrop.addEventListener("click", () => {
    setFiltersMenuOpen(false);
  });

  document.addEventListener("click", (event) => {
    if (
      !dom.filtersMenu.hidden &&
      !dom.filtersMenu.contains(event.target) &&
      !dom.filtersToggleBtn.contains(event.target)
    ) {
      setFiltersMenuOpen(false);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !dom.filtersMenu.hidden) {
      setFiltersMenuOpen(false);
    }
  });
};

const syncRangeButtons = () => {
  dom.dateRangeSelector.querySelectorAll("[data-range]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.range === state.range);
  });
};

const getRangeStartDate = () => {
  const latest = getLatestIncidentDate();
  const config = rangeOptions[state.range];
  if (!config.days) return null;

  const start = new Date(latest);
  start.setUTCDate(start.getUTCDate() - (config.days - 1));
  return start;
};

const getPreviousRange = () => {
  const latest = getLatestIncidentDate();
  const config = rangeOptions[state.range];
  if (!config.days) return null;

  const currentStart = getRangeStartDate();
  const currentEnd = latest;
  const windowSpanMs = currentEnd.getTime() - currentStart.getTime();
  const previousEnd = new Date(currentStart.getTime() - 24 * 60 * 60 * 1000);
  const previousStart = new Date(previousEnd.getTime() - windowSpanMs);
  return { start: previousStart, end: previousEnd };
};

const inRange = (incident) => {
  const start = getRangeStartDate();
  if (!start) return true;
  return incident.dateObj >= start;
};

const inPreviousRange = (incident) => {
  const previousRange = getPreviousRange();
  if (!previousRange) return false;
  return incident.dateObj >= previousRange.start && incident.dateObj <= previousRange.end;
};

const matchesSearch = (incident) => {
  if (!state.search) return true;
  const haystack = [
    incident.title,
    incident.body,
    incident.location,
    incident.region,
    incident.sourcePost,
    incident.sourceUrl,
    incident.tags.join(" ")
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(state.search);
};

const getBaseFilteredIncidents = () =>
  report.incidents
    .filter((incident) => state.severity === "all" || incident.severity === state.severity)
    .filter((incident) => state.status === "all" || incident.status === state.status)
    .filter((incident) => state.region === "all" || incident.region === state.region)
    .filter((incident) => state.tag === "all" || incident.tags.includes(state.tag))
    .filter((incident) => matchesSearch(incident));

const applyFilters = () => {
  const baseFiltered = getBaseFilteredIncidents();

  filteredIncidents = baseFiltered
    .filter((incident) => inRange(incident))
    .sort((a, b) => {
      const severityDelta = severityOrder[a.severity] - severityOrder[b.severity];
      if (severityDelta !== 0) return severityDelta;
      return b.dateObj - a.dateObj;
    });

  previousWindowIncidents = baseFiltered
    .filter((incident) => inPreviousRange(incident))
    .sort((a, b) => b.dateObj - a.dateObj);

  renderDashboard();
};

const getTagCounts = (items) =>
  items.reduce((acc, incident) => {
    incident.tags.forEach((tag) => {
      acc[tag] = (acc[tag] || 0) + 1;
    });
    return acc;
  }, {});

const getLocationCounts = (items) =>
  items.reduce((acc, incident) => {
    acc[incident.location] = (acc[incident.location] || 0) + 1;
    return acc;
  }, {});

const renderHeader = () => {
  document.title = "Incident Dashboard";
  dom.dashboardSummary.textContent = report.summary || "";
};

const renderFilterMeta = () => {
  dom.filterResultLabel.textContent = `${filteredIncidents.length} incidents visible`;

  const startDate = getRangeStartDate();
  const latest = getLatestIncidentDate();
  dom.dateRangeDescription.textContent = startDate
    ? `${formatDateLong(startDate.toISOString())} to ${formatDateLong(latest.toISOString())}`
    : `Full dataset through ${formatDateLong(latest.toISOString())}`;
};

const getTopEntry = (entries) => entries.sort((a, b) => b[1] - a[1])[0] || null;

const getDeltaState = (current, previous) => {
  if (current === previous) return "flat";
  return current > previous ? "up" : "down";
};

const clearCardFocusFilters = () => {
  state.status = "all";
  state.tag = "all";
  state.search = "";

  dom.statusFilter.value = "all";
  dom.tagFilter.value = "all";
  dom.searchInput.value = "";
};

const renderActiveFilters = () => {
  const chips = [];

  if (state.search) chips.push({ key: "search", label: `Search: ${state.search}` });
  if (state.severity !== "all") chips.push({ key: "severity", label: `Severity: ${formatTitleCase(state.severity)}` });
  if (state.status !== "all") chips.push({ key: "status", label: `Status: ${formatTitleCase(state.status)}` });
  if (state.region !== "all") chips.push({ key: "region", label: `Region: ${state.region}` });
  if (state.tag !== "all") chips.push({ key: "tag", label: `Tag: ${state.tag}` });

  if (!chips.length) {
    dom.activeFilterBar.innerHTML = "";
    dom.activeFilterBar.classList.remove("is-visible");
    return;
  }

  dom.activeFilterBar.classList.add("is-visible");
  dom.activeFilterBar.innerHTML = chips
    .map(
      (chip) => `
        <button type="button" class="active-filter-chip" data-clear-filter="${chip.key}">
          <span>${chip.label}</span>
          <strong aria-hidden="true">x</strong>
        </button>
      `
    )
    .join("");

  dom.activeFilterBar.querySelectorAll("[data-clear-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      const key = button.dataset.clearFilter;
      if (key === "search") {
        state.search = "";
        dom.searchInput.value = "";
      } else if (key === "severity") {
        state.severity = "all";
        dom.severityFilter.value = "all";
      } else if (key === "status") {
        state.status = "all";
        dom.statusFilter.value = "all";
      } else if (key === "region") {
        state.region = "all";
        dom.regionFilter.value = "all";
      } else if (key === "tag") {
        state.tag = "all";
        dom.tagFilter.value = "all";
      }
      applyFilters();
    });
  });
};

const renderSeveritySummary = () => {
  const counts = {
    high: filteredIncidents.filter((incident) => incident.severity === "high").length,
    medium: filteredIncidents.filter((incident) => incident.severity === "medium").length,
    low: filteredIncidents.filter((incident) => incident.severity === "low").length
  };

  dom.severitySummary.innerHTML = `
    <article class="severity-summary-card high">
      <span class="severity-summary-label">High</span>
      <strong class="severity-summary-value">${counts.high}</strong>
    </article>
    <article class="severity-summary-card medium">
      <span class="severity-summary-label">Medium</span>
      <strong class="severity-summary-value">${counts.medium}</strong>
    </article>
    <article class="severity-summary-card low">
      <span class="severity-summary-label">Low</span>
      <strong class="severity-summary-value">${counts.low}</strong>
    </article>
  `;
};

const renderComparisonPanel = () => {
  const previousRange = getPreviousRange();
  const hasComparison = Boolean(previousRange);

  const currentHighCount = filteredIncidents.filter((incident) => incident.severity === "high").length;
  const previousHighCount = previousWindowIncidents.filter((incident) => incident.severity === "high").length;
  const currentMediumCount = filteredIncidents.filter((incident) => incident.severity === "medium").length;
  const previousMediumCount = previousWindowIncidents.filter((incident) => incident.severity === "medium").length;
  const currentLowCount = filteredIncidents.filter((incident) => incident.severity === "low").length;
  const previousLowCount = previousWindowIncidents.filter((incident) => incident.severity === "low").length;

  const metrics = [
    {
      label: "Total Incidents",
      value: filteredIncidents.length,
      previous: previousWindowIncidents.length,
      action: "reset",
      tone: "neutral",
      active: state.severity === "all" && state.status === "all" && state.tag === "all" && !state.search,
      foot:
        !hasComparison
          ? "Current filtered total"
          : previousWindowIncidents.length === 0
          ? "No matching incidents in the prior window"
          : `${previousWindowIncidents.length} incidents in the prior window`
    },
    {
      label: "High",
      value: currentHighCount,
      previous: previousHighCount,
      action: "severity",
      actionValue: "high",
      tone: "high",
      active: state.severity === "high",
      foot:
        !hasComparison
          ? "Current filtered total"
          : previousHighCount === 0
          ? "No high severity incidents in the prior window"
          : `${previousHighCount} high severity incidents in the prior window`
    },
    {
      label: "Medium",
      value: currentMediumCount,
      previous: previousMediumCount,
      action: "severity",
      actionValue: "medium",
      tone: "medium",
      active: state.severity === "medium",
      foot:
        !hasComparison
          ? "Current filtered total"
          : previousMediumCount === 0
          ? "No medium severity incidents in the prior window"
          : `${previousMediumCount} medium severity incidents in the prior window`
    },
    {
      label: "Low",
      value: currentLowCount,
      previous: previousLowCount,
      action: "severity",
      actionValue: "low",
      tone: "low",
      active: state.severity === "low",
      foot:
        !hasComparison
          ? "Current filtered total"
          : previousLowCount === 0
          ? "No low severity incidents in the prior window"
          : `${previousLowCount} low severity incidents in the prior window`
    }
  ];

  dom.comparisonGrid.innerHTML = metrics
    .map((metric) => {
      const deltaState = getDeltaState(metric.value, metric.previous);
      const isInteractive = Boolean(metric.action);
      return `
        <article
          class="compare-card compare-card-${metric.tone || "neutral"}${isInteractive ? " is-clickable" : ""}${metric.active ? " is-active" : ""}"
          ${isInteractive ? `data-card-action="${escapeAttribute(metric.action)}" data-card-value="${escapeAttribute(metric.actionValue || "")}" tabindex="0" role="button"` : ""}
        >
          <span class="metric-label">${metric.label}</span>
          <div class="compare-value-row">
            <strong class="compare-value">${metric.displayValue || metric.value}</strong>
            ${hasComparison ? `<span class="delta-pill ${deltaState}">${formatPercentChange(metric.value, metric.previous)}</span>` : ""}
          </div>
          <p class="compare-foot">${metric.foot}</p>
        </article>
      `;
    })
    .join("");

  dom.comparisonGrid.querySelectorAll("[data-card-action]").forEach((card) => {
    const applyCardFilter = () => {
      const action = card.dataset.cardAction;
      const value = card.dataset.cardValue || "";

      clearCardFocusFilters();

      if (action === "severity") {
        state.severity = value;
        dom.severityFilter.value = value;
      } else if (action === "status") {
        state.status = value;
        dom.statusFilter.value = value;
      } else if (action === "tag") {
        state.tag = value;
        dom.tagFilter.value = value;
      } else if (action === "location") {
        state.search = value.toLowerCase();
        dom.searchInput.value = value;
      }

      applyFilters();
    };

    card.addEventListener("click", applyCardFilter);
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        applyCardFilter();
      }
    });
  });
};

const renderTagCloud = () => {
  const tagCounts = Object.entries(getTagCounts(filteredIncidents)).sort((a, b) => b[1] - a[1]);
  const max = tagCounts[0]?.[1] || 1;

  if (!tagCounts.length) {
    dom.tagCloud.innerHTML = '<div class="empty-state">No tag data matches the current filters.</div>';
    return;
  }

  dom.tagCloud.innerHTML = tagCounts
    .slice(0, 6)
    .map(
      ([tag, count]) => `
        <article class="tag-card is-clickable${state.tag === tag ? " is-active" : ""}" data-tag-card="${escapeAttribute(tag)}" tabindex="0" role="button">
          <div class="tag-card-head">
            <div>
              <span class="tag-name">${tag}</span>
              <strong class="tag-value">${count}</strong>
            </div>
          </div>
          <span class="tag-count">Current view</span>
          <div class="tag-bar"><span style="width:${Math.max((count / max) * 100, 8)}%"></span></div>
        </article>
      `
    )
    .join("");

  dom.tagCloud.querySelectorAll("[data-tag-card]").forEach((card) => {
    const applyTagCardFilter = () => {
      const tag = card.dataset.tagCard;
      clearCardFocusFilters();
      state.tag = state.tag === tag ? "all" : tag;
      dom.tagFilter.value = state.tag;
      applyFilters();
    };

    card.addEventListener("click", applyTagCardFilter);
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        applyTagCardFilter();
      }
    });
  });
};

const renderIncidentGrid = () => {
  dom.tableCountLabel.textContent = `${filteredIncidents.length} records`;

  if (!filteredIncidents.length) {
    dom.incidentGrid.innerHTML = '<div class="empty-state">No incidents match the selected time range and filters.</div>';
    return;
  }

  dom.incidentGrid.innerHTML = filteredIncidents
    .map(
      (incident) => `
        <article class="incident-card" id="${incident.id}">
          <div class="incident-shell">
            <div class="incident-main">
              <div class="incident-top">
                <div>
                  <p class="incident-date">${formatDateLong(incident.date)}</p>
                  <h3 class="incident-title">${incident.title}</h3>
                </div>
                <div class="incident-pills">
                  <span class="severity-pill ${incident.severity}">${formatTitleCase(incident.severity)}</span>
                  <span class="status-pill ${incident.status.replace(/\s+/g, "-")}">${formatTitleCase(incident.status)}</span>
                </div>
              </div>
              <div class="incident-header">
                <span class="incident-location">${incident.location}</span>
                <span class="incident-date">${incident.region}</span>
              </div>
              <p class="incident-body">${incident.body}</p>
              <div class="incident-tags">
                ${incident.tags.map((tag) => `<span class="tag-pill">${tag}</span>`).join("")}
              </div>
            </div>
            <aside class="incident-side">
              <span class="incident-meta-label">Source post</span>
              <strong class="incident-source">${incident.sourcePost}</strong>
              <a class="incident-link" href="${incident.sourceUrl}" target="_blank" rel="noreferrer">${incident.sourceUrl}</a>
            </aside>
          </div>
        </article>
      `
    )
    .join("");
};

const drawSeriesChart = (canvasId, series, formatLabel) => {
  const canvas = document.getElementById(canvasId);
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  const pad = { left: 46, right: 20, top: 24, bottom: 42 };
  const data = series.length ? series : [{ label: "", total: 0 }];
  const totals = data.map((item) => item.total);
  const max = Math.max(...totals, 1);
  const min = 0;
  const xSpan = width - pad.left - pad.right;
  const ySpan = height - pad.top - pad.bottom;

  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = "rgba(151, 195, 228, 0.16)";
  ctx.lineWidth = 1;

  for (let i = 0; i <= 4; i += 1) {
    const y = pad.top + (ySpan / 4) * i;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
  }

  ctx.fillStyle = "#90a9bd";
  ctx.font = "12px Space Grotesk";
  for (let i = 0; i <= 4; i += 1) {
    const value = Math.round(max - ((max - min) / 4) * i);
    ctx.fillText(String(value), 12, pad.top + (ySpan / 4) * i + 4);
  }

  const points = data.map((item, index) => ({
    x: data.length === 1 ? pad.left + xSpan / 2 : pad.left + (xSpan / (data.length - 1)) * index,
    y: pad.top + ((max - item.total) / Math.max(1, max - min)) * ySpan
  }));

  const gradient = ctx.createLinearGradient(0, pad.top, 0, height - pad.bottom);
  gradient.addColorStop(0, "rgba(147, 232, 226, 0.36)");
  gradient.addColorStop(1, "rgba(147, 232, 226, 0)");

  ctx.beginPath();
  points.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  });
  ctx.lineTo(points[points.length - 1].x, height - pad.bottom);
  ctx.lineTo(points[0].x, height - pad.bottom);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.beginPath();
  points.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  });
  ctx.strokeStyle = "#93e8e2";
  ctx.lineWidth = 3;
  ctx.stroke();

  points.forEach((point, index) => {
    ctx.beginPath();
    ctx.arc(point.x, point.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = "#93e8e2";
    ctx.fill();
    ctx.fillStyle = "#d7e7f5";
    const label = formatLabel(data[index].label, index, data.length);
    ctx.fillText(label, point.x - 14, height - 14);
  });
};

const buildDailySeries = () => {
  const start = getRangeStartDate();
  const latest = getLatestIncidentDate();
  const currentItems = filteredIncidents;

  if (!start) {
    const grouped = currentItems.reduce((acc, incident) => {
      acc[incident.date] = (acc[incident.date] || 0) + 1;
      return acc;
    }, {});

    return Object.keys(grouped)
      .sort()
      .map((date) => ({ label: date, total: grouped[date] }));
  }

  const grouped = currentItems.reduce((acc, incident) => {
    acc[incident.date] = (acc[incident.date] || 0) + 1;
    return acc;
  }, {});

  const series = [];
  for (let cursor = new Date(start); cursor <= latest; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const date = cursor.toISOString().slice(0, 10);
    series.push({ label: date, total: grouped[date] || 0 });
  }
  return series;
};

const buildYearlyMonthlySeries = () => {
  const latest = getLatestIncidentDate();
  const end = new Date(Date.UTC(latest.getUTCFullYear(), latest.getUTCMonth(), 1));
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11, 1));
  const baseFiltered = getBaseFilteredIncidents();

  const grouped = baseFiltered.reduce((acc, incident) => {
    const month = incident.date.slice(0, 7);
    acc[month] = (acc[month] || 0) + 1;
    return acc;
  }, {});

  const series = [];
  for (let cursor = new Date(start); cursor <= end; cursor.setUTCMonth(cursor.getUTCMonth() + 1)) {
    const month = cursor.toISOString().slice(0, 7);
    series.push({ label: month, total: grouped[month] || 0 });
  }
  return series;
};

const drawTrendCharts = () => {
  const dailySeries = buildDailySeries();
  const yearlySeries = buildYearlyMonthlySeries();

  drawSeriesChart("dailyTrendChart", dailySeries, (label, index, length) => {
    if (length > 16 && index % Math.ceil(length / 8) !== 0 && index !== length - 1) return "";
    return formatDateCompact(label);
  });

  drawSeriesChart("yearlyTrendChart", yearlySeries, (label) => formatMonthShort(`${label}-01`));
};

const severityColor = (level) => {
  if (level === "high") return "#ff7f98";
  if (level === "medium") return "#ffcb77";
  return "#73ddb0";
};

const toPercentPosition = ([lng, lat]) => ({
  x: ((lng + 180) / 360) * 100,
  y: ((90 - lat) / 180) * 100
});

const renderFallbackIncidentMap = (message) => {
  const map = document.getElementById("incidentMap");
  map.innerHTML = "";
  map.classList.add("fallback-map");
  setMapState(message, false);

  filteredIncidents.forEach((incident) => {
    const { x, y } = toPercentPosition(incident.coords);
    const color = severityColor(incident.severity);
    const pin = document.createElement("div");
    pin.className = "fake-pin";
    pin.style.left = `${x}%`;
    pin.style.top = `${y}%`;
    pin.style.background = color;
    pin.style.boxShadow = `0 0 0 6px ${color}26`;
    map.appendChild(pin);
  });

  dom.mapHelp.textContent = message;
};

const loadLeaflet = () => {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;

  leafletPromise = new Promise((resolve, reject) => {
    const cssHref = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    const jsSrc = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";

    if (!document.querySelector(`link[href="${cssHref}"]`)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = cssHref;
      document.head.appendChild(link);
    }

    const script = document.createElement("script");
    script.src = jsSrc;
    script.async = true;
    script.onload = () => resolve(window.L);
    script.onerror = () => reject(new Error("leaflet_load_failed"));
    document.head.appendChild(script);
  });

  return leafletPromise;
};

const renderMap = () => {
  dom.mapWindowLabel.textContent = `${rangeOptions[state.range].label} geographic activity`;

  if (!filteredIncidents.length) {
    renderFallbackIncidentMap("No incidents available for the current geographic view.");
    return;
  }

  loadLeaflet()
    .then((L) => {
      if (!L) throw new Error("leaflet_unavailable");
      const mapNode = document.getElementById("incidentMap");
      mapNode.classList.remove("fallback-map");
      mapNode.innerHTML = "";

      if (incidentMap) {
        incidentMap.remove();
      }

      incidentMap = L.map(mapNode, {
        zoomControl: true,
        attributionControl: false,
        worldCopyJump: true
      }).setView([20, 0], 2);

      L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
        subdomains: "abcd",
        maxZoom: 7
      }).addTo(incidentMap);

      const bounds = [];
      filteredIncidents.forEach((incident) => {
        const latLng = [incident.coords[1], incident.coords[0]];
        bounds.push(latLng);
        const marker = L.circleMarker(latLng, {
          radius: 7,
          weight: 1.5,
          color: "#eff6ff",
          fillColor: severityColor(incident.severity),
          fillOpacity: 0.92
        }).addTo(incidentMap);

        marker.bindPopup(
          `<strong>${incident.title}</strong><br>${incident.location}<br>${formatDateLong(incident.date)}<br>Severity: ${incident.severity}<br>Status: ${incident.status}`
        );
      });

      if (bounds.length === 1) {
        incidentMap.setView(bounds[0], 4);
      } else {
        incidentMap.fitBounds(bounds, { padding: [28, 28], maxZoom: 4 });
      }

      setMapState("", true);
      dom.mapHelp.textContent = `${filteredIncidents.length} incidents plotted across ${new Set(
        filteredIncidents.map((incident) => incident.region)
      ).size} regions.`;
    })
    .catch(() => {
      renderFallbackIncidentMap("Live map failed to load. Showing fallback incident map.");
    });
};

const exportPdf = () => {
  const latest = getLatestIncidentDate();
  const monthSlug = latest.toLocaleString("en-US", { month: "long", year: "numeric" }).toLowerCase().replace(/\s+/g, "-");
  dom.pdfExportBtn.href = "./report.pdf";
  dom.pdfExportBtn.setAttribute("download", `osint-incident-report-${monthSlug}.pdf`);
};

const renderDashboard = () => {
  renderFilterMeta();
  renderComparisonPanel();
  renderTagCloud();
  renderSeveritySummary();
  renderActiveFilters();
  renderIncidentGrid();
  drawTrendCharts();
  renderMap();
};

const renderLoadError = (message) => {
  dom.dashboardSummary.textContent = message;
  dom.comparisonGrid.innerHTML = `<div class="empty-state">${message}</div>`;
  dom.incidentGrid.innerHTML = `<div class="empty-state">${message}</div>`;
  dom.tagCloud.innerHTML = `<div class="empty-state">${message}</div>`;
  setMapState("Report failed to load.", false);
};

const init = async () => {
  try {
    await loadReport();
    renderHeader();
    syncRangeButtons();
    initFilters();
    exportPdf();
    applyFilters();
  } catch (error) {
    console.error(error);
    renderLoadError("Unable to load the incident dashboard content.");
  }
};

window.addEventListener("DOMContentLoaded", init);
