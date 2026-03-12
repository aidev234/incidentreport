let report;
let sortedIncidents = [];

const severityOrder = { high: 0, medium: 1, low: 2 };

const dom = {
  reportMonth: document.getElementById("reportMonth"),
  reportScope: document.getElementById("reportScope"),
  reportSummary: document.getElementById("reportSummary"),
  overallSummary: document.getElementById("overallSummary"),
  coverMonthLabel: document.getElementById("coverMonthLabel"),
  coverSummary: document.getElementById("coverSummary"),
  coverTotalIncidents: document.getElementById("coverTotalIncidents"),
  coverHighIncidents: document.getElementById("coverHighIncidents"),
  coverOpenCases: document.getElementById("coverOpenCases"),
  severityMetrics: document.getElementById("severityMetrics"),
  statusMetrics: document.getElementById("statusMetrics"),
  tagTiles: document.getElementById("tagTiles"),
  mapState: document.getElementById("mapState"),
  mapHelp: document.getElementById("mapHelp"),
  incidentGrid: document.getElementById("incidentGrid"),
  pdfExportBtn: document.getElementById("pdfExportBtn")
};

let incidentMap;
let leafletPromise;

const setMapState = (message, hidden = false) => {
  dom.mapState.textContent = message;
  dom.mapState.classList.toggle("is-hidden", hidden);
};

const loadReport = async () => {
  const response = await fetch("./report_data.json?v=20260312a", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`report_load_failed:${response.status}`);
  }

  report = await response.json();
  sortedIncidents = [...report.incidents].sort((a, b) => {
    const severityDelta = severityOrder[a.severity] - severityOrder[b.severity];
    if (severityDelta !== 0) return severityDelta;
    return a.title.localeCompare(b.title);
  });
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

    if (window.L) {
      resolve(window.L);
      return;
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

const countTags = () =>
  report.incidents.reduce((acc, incident) => {
    incident.tags.forEach((tag) => {
      acc[tag] = (acc[tag] || 0) + 1;
    });
    return acc;
  }, {});

const renderTagTiles = () => {
  dom.tagTiles.innerHTML = Object.entries(countTags())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(
      ([tag, count]) => `
      <article class="theme-tile">
        <p class="theme-name">${tag}</p>
        <p class="theme-value">${count}</p>
        <p class="theme-foot">Incidents carrying this indicator</p>
      </article>
    `
    )
    .join("");
};

const countByKey = (key, order) =>
  order.map((value) => ({
    key: value,
    count: report.incidents.filter((incident) => incident[key] === value).length
  }));

const formatMetricLabel = (value) =>
  value
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

const renderMetricGroup = (target, items, type) => {
  target.innerHTML = items
    .map(
      ({ key, count }) => `
      <article class="metric-card metric-card-breakdown">
        <div>
          <p class="metric-label">${formatMetricLabel(key)}</p>
          <p class="metric-value">${count}</p>
        </div>
        <span class="${type}-pill ${key.replace(/\s+/g, "-")}">${formatMetricLabel(key)}</span>
      </article>
    `
    )
    .join("");
};

const renderSeverityMetrics = () => {
  renderMetricGroup(dom.severityMetrics, countByKey("severity", ["high", "medium", "low"]), "severity");
};

const renderStatusMetrics = () => {
  renderMetricGroup(
    dom.statusMetrics,
    countByKey("status", ["open", "under investigation", "closed"]),
    "status"
  );
};

const renderAssessment = () => {
  dom.overallSummary.textContent = report.overallSummary;
};

const renderCover = () => {
  dom.coverMonthLabel.textContent = report.month;
  dom.coverSummary.textContent = report.overallSummary;
  dom.coverTotalIncidents.textContent = String(sortedIncidents.length);
  dom.coverHighIncidents.textContent = String(
    report.incidents.filter((incident) => incident.severity === "high").length
  );
  dom.coverOpenCases.textContent = String(report.incidents.filter((incident) => incident.status === "open").length);
};

const renderIncidentGrid = () => {
  dom.incidentGrid.innerHTML = sortedIncidents
    .map(
      (incident) => `
      <article class="incident-card" id="${incident.id}">
        <div class="incident-topline">
          <span class="incident-loc">${incident.location}</span>
        </div>
        <h3>${incident.title}</h3>
        <p class="incident-body">${incident.body}</p>
        <div class="incident-meta">
          <div class="incident-meta-block">
            <p class="incident-meta-label">Source Post</p>
            <div class="incident-source-head">
              <span class="source-avatar" aria-hidden="true"></span>
              <strong class="incident-source">${incident.sourcePost}</strong>
            </div>
            <em class="source-url">${incident.sourceUrl}</em>
          </div>
        </div>
        <div class="incident-footer">
          <div class="pill-row">
            <span class="severity-pill ${incident.severity}">${incident.severity} severity</span>
            <span class="status-pill ${incident.status.replace(/\s+/g, "-")}">${incident.status}</span>
          </div>
          <div class="incident-tags">
            ${incident.tags.map((tag) => `<span class="tag-pill">${tag}</span>`).join("")}
          </div>
        </div>
      </article>
    `
    )
    .join("");
};

const drawTrendChart = () => {
  const canvas = document.getElementById("trendChart");
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  const pad = { left: 48, right: 24, top: 26, bottom: 42 };
  const series = report.monthlyTotals.map((item) => item.total);
  const labels = report.monthlyTotals.map((item) => item.month);
  const max = Math.max(...series);
  const min = Math.min(...series);
  const xSpan = width - pad.left - pad.right;
  const ySpan = height - pad.top - pad.bottom;

  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = "rgba(141, 176, 231, 0.18)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i += 1) {
    const y = pad.top + (ySpan / 4) * i;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(width - pad.right, y);
    ctx.stroke();
  }

  ctx.fillStyle = "#8fa8c6";
  ctx.font = "12px Space Grotesk";
  for (let i = 0; i <= 4; i += 1) {
    const value = Math.round(max - ((max - min) / 4) * i);
    ctx.fillText(String(value), 12, pad.top + (ySpan / 4) * i + 4);
  }

  const points = series.map((value, index) => ({
    x: pad.left + (xSpan / (series.length - 1)) * index,
    y: pad.top + ((max - value) / Math.max(1, max - min)) * ySpan
  }));

  const gradient = ctx.createLinearGradient(0, pad.top, 0, height - pad.bottom);
  gradient.addColorStop(0, "rgba(113, 213, 255, 0.34)");
  gradient.addColorStop(1, "rgba(113, 213, 255, 0)");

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
  ctx.strokeStyle = "#71d5ff";
  ctx.lineWidth = 3;
  ctx.stroke();

  points.forEach((point, index) => {
    ctx.beginPath();
    ctx.arc(point.x, point.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = "#71d5ff";
    ctx.fill();
    ctx.fillStyle = "#c8d9ef";
    ctx.fillText(labels[index], point.x - 10, height - 16);
  });
};

const severityColor = (level) => {
  if (level === "high") return "#ff7f98";
  if (level === "medium") return "#ffca68";
  return "#61ddb4";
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

  sortedIncidents.forEach((incident) => {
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

const initIncidentMap = () => {
  setMapState("Loading map...", false);

  loadLeaflet()
    .then((L) => {
      if (!L) throw new Error("leaflet_unavailable");
      const mapNode = document.getElementById("incidentMap");
      mapNode.classList.remove("fallback-map");
      mapNode.innerHTML = "";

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
      sortedIncidents.forEach((incident) => {
        const latLng = [incident.coords[1], incident.coords[0]];
        bounds.push(latLng);
        const marker = L.circleMarker(latLng, {
          radius: 6,
          weight: 1.5,
          color: "#e8f3ff",
          fillColor: severityColor(incident.severity),
          fillOpacity: 0.9
        }).addTo(incidentMap);
        marker.bindPopup(
          `<strong>${incident.title}</strong><br>${incident.location}<br>Severity: ${incident.severity}<br>Status: ${incident.status}`
        );
      });

      if (bounds.length === 1) {
        incidentMap.setView(bounds[0], 4);
      } else if (bounds.length > 1) {
        incidentMap.fitBounds(bounds, { padding: [20, 20], maxZoom: 4 });
      }

      setMapState("", true);
      dom.mapHelp.textContent = `${sortedIncidents.length} synthetic incidents plotted on a live CARTO basemap.`;
    })
    .catch(() => {
      renderFallbackIncidentMap("Live map failed to load. Showing fallback incident map.");
    });
};

const exportPdf = () => {
  const monthSlug = report.month.toLowerCase().replace(/\s+/g, "-");
  dom.pdfExportBtn.href = `./report.pdf?download=osint-incident-report-${monthSlug}.pdf`;
  dom.pdfExportBtn.setAttribute("download", `osint-incident-report-${monthSlug}.pdf`);
};

const initHeader = () => {
  document.title = `OSINT Incident Report - ${report.month}`;
  const heading = document.querySelector(".headline h1");
  if (heading) heading.textContent = `OSINT Incident Report - ${report.month}`;

  dom.reportMonth.textContent = report.month;
  dom.reportScope.textContent = report.scope;
  dom.reportSummary.textContent = report.summary;
  dom.reportSummary.style.display = report.summary ? "" : "none";

  const pageTitle = document.querySelector(".cases-page .page-header h2");
  if (pageTitle) pageTitle.textContent = `OSINT Incident Report - ${report.month}`;
};

const renderLoadError = (message) => {
  dom.reportSummary.textContent = message;
  dom.reportSummary.style.display = "";
  dom.overallSummary.textContent = message;
  dom.mapHelp.textContent = "";
  setMapState("Report failed to load.", false);
};

const init = async () => {
  try {
    await loadReport();
    initHeader();
    renderCover();
    renderAssessment();
    renderSeverityMetrics();
    renderStatusMetrics();
    renderTagTiles();
    renderIncidentGrid();
    drawTrendChart();
    initIncidentMap();
    exportPdf();
  } catch (error) {
    console.error(error);
    renderLoadError("Unable to load the report content.");
  }
};

window.addEventListener("DOMContentLoaded", init);
