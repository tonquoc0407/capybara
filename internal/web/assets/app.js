// Recorded content is always inserted as text, never interpreted as HTML.
(function () {
  "use strict";
  var inline = window.CAPYBARA;
  var root = document.getElementById("workspace");
  var status = document.getElementById("status");
  var projectInput = document.getElementById("project");
  var generation = 0;
  var edited = false;
  var drafts = new Set();
  var refreshButton = document.getElementById("refresh");
  var capabilities = { write: false, mode: "local" };
  var languageInput = document.getElementById("language");
  var language = "en";
  try { if (window.localStorage.getItem("capybara.language") === "vi") language = "vi"; } catch (_) {}

  function t(text, values) {
    var translated = language === "vi" && window.CAPYBARA_VI[text] || text;
    return String(translated).replace(/\{(\w+)\}/g, function (match, key) { return values && values[key] !== undefined ? values[key] : match; });
  }
  function saved(input) { drafts.delete(input); edited = drafts.size > 0; }

  function node(type, text, cls) {
    var e = document.createElement(type);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function add(parent, type, text, cls) { var e = node(type, text, cls); parent.append(e); return e; }
  function empty(parent, text) { add(parent, "p", t(text), "empty"); }
  function url() { return new URL(location.href); }
  function param(name) { return url().searchParams.get(name) || ""; }
  function project() { return param("project") || "default"; }
  function navigate(changes) {
    var u = url();
    Object.keys(changes).forEach(function (k) { changes[k] ? u.searchParams.set(k, changes[k]) : u.searchParams.delete(k); });
    history.pushState(null, "", u);
    render();
  }
  function endpoint(path) { return "api/v1/" + path; }
  function get(path) {
    return fetch(endpoint(path)).then(function (r) {
      if (!r.ok) return r.text().then(function (body) { throw new Error(body || t("Request failed ({status})", { status: r.status })); });
      return r.json();
    });
  }
  function post(path, value) {
    return fetch(endpoint(path), { method: "POST", headers: { "Content-Type": "application/json", "X-Capybara-Write": "1" },
      body: JSON.stringify(value) }).then(function (r) {
      if (!r.ok) return r.text().then(function (body) { throw new Error(body || t("Request failed ({status})", { status: r.status })); });
      return r.status === 204 ? null : r.json();
    });
  }
  function runs(offset) {
    if (inline) return Promise.resolve({ items: inline.runs || [], offset: 0, limit: 50 });
    var q = new URLSearchParams({ project: project(), limit: "50", offset: String(offset) });
    ["q", "environment", "release", "session_id", "status", "from", "to"].forEach(function (key) {
      if (param(key)) q.set(key, param(key));
    });
    return get("runs?" + q.toString());
  }
  function detail(id) {
    return inline ? Promise.resolve(inline.run) : get("runs/" + encodeURIComponent(id));
  }
  function stamp(value) { return value ? new Date(value).toLocaleString(language === "vi" ? "vi-VN" : "en-US") : t("time unknown"); }
  function localTime(value) {
    var d = new Date(value);
    return Number.isNaN(d.getTime()) ? "" : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  function short(id) { return (id || "").slice(0, 12); }
  function count(value, name) {
    var names = { run: "lượt chạy", "matching run": "lượt chạy khớp bộ lọc", "incident group": "nhóm lỗi", span: "bước", finding: "phát hiện", case: "ca kiểm thử", experiment: "thử nghiệm", dataset: "bộ dữ liệu", "prompt version": "phiên bản prompt" };
    return value + " " + (language === "vi" ? names[name] || name : name + (value === 1 ? "" : "s"));
  }
  function money(value) { return value == null ? t("cost unknown") : "$" + Number(value).toFixed(4); }
  function duration(value) { return value == null ? "—" : (value < 1 ? Math.round(value * 1000) + "ms" : value.toFixed(1) + "s"); }
  function message(text, error) { status.textContent = t(text); status.className = error ? "error" : ""; }
  function fail(err) { message(String(err), true); empty(root, String(err)); }
  function title(name, note) { add(root, "h1", t(name)); if (note) add(root, "p", t(note), "muted"); }
  function card(parent, heading) { var c = add(parent, "section", undefined, "card"); if (heading) add(c, "h2", t(heading)); return c; }
  function disclosure(parent, heading) { var d = add(parent, "details"); add(d, "summary", t(heading)); return d; }
  function stats(parent, entries) {
    var list = add(parent, "dl", undefined, "stats");
    entries.forEach(function (entry) { var group = add(list, "div"); add(group, "dt", t(entry[0])); add(group, "dd", String(entry[1])); });
  }
  function properties(parent, entries) {
    var list = add(parent, "dl", undefined, "properties");
    entries.forEach(function (entry) { add(list, "dt", t(entry[0])); add(list, "dd", String(entry[1])); });
  }
  function field(parent, label, value) {
    var wrap = add(parent, "label", t(label)); var input = add(wrap, "input");
    input.value = value || ""; input.setAttribute("aria-label", t(label)); return input;
  }
  function link(parent, label, changes) {
    var a = add(parent, "a", label);
    var u = url(); Object.keys(changes).forEach(function (k) { changes[k] ? u.searchParams.set(k, changes[k]) : u.searchParams.delete(k); });
    a.href = u.pathname + u.search;
    a.addEventListener("click", function (e) { e.preventDefault(); navigate(changes); });
    return a;
  }
  function current(token) { return token === generation; }

  function table(parent, headers) {
    var grid = add(add(parent, "div", undefined, "scroll"), "table");
    var row = add(add(grid, "thead"), "tr");
    headers.forEach(function (header) { var th = add(row, "th", t(header)); th.setAttribute("scope", "col"); });
    return add(grid, "tbody");
  }
  function operationsRows(parent, rows, heading, hourly) {
    if (!rows.length) { empty(parent, "No runs in this time range."); return; }
    var body = table(parent, [heading, "Runs", "Errors", "Error rate", "p95 latency", "Known cost", "Unpriced LLM spans"]);
    rows.forEach(function (g) {
      var row = add(body, "tr"), name = add(row, "td");
      if (hourly) {
        var end = new Date(new Date(g.key).getTime() + 3600000).toISOString();
        link(name, stamp(g.key), { view: "explore", from: g.key, to: end, status: "", q: "", offset: "" });
      } else if (g.key) link(name, g.key, { view: "explore", release: g.key, status: "", q: "", offset: "" });
      else name.textContent = t("Release not recorded");
      [g.runs, g.errors, g.runs ? (100 * g.errors / g.runs).toFixed(1) + "%" : "—",
        g.p95_latency_ms == null ? "—" : duration(g.p95_latency_ms / 1000), money(g.known_cost_usd), g.unpriced_llm_spans]
        .forEach(function (value) { add(row, "td", String(value)); });
    });
  }

  function overview(token) {
    title("Overview", t("Errors, latency and cost for {project}.", { project: project() }));
    if (inline) { empty(root, "Overview requires the live database."); message("Offline export"); return; }
    var bar = add(root, "form", undefined, "toolbar");
    var env = field(bar, "Environment", param("environment")), release = field(bar, "Release", param("release"));
    var from = field(bar, "From", ""), to = field(bar, "To", "");
    from.type = to.type = "datetime-local";
    var defaultEnd = new Date(), defaultStart = new Date(defaultEnd.getTime() - 86400000);
    var rangeFrom = param("from") || defaultStart.toISOString(), rangeTo = param("to") || defaultEnd.toISOString();
    if (!param("from") || !param("to")) {
      var u = url(); u.searchParams.set("from", rangeFrom); u.searchParams.set("to", rangeTo); history.replaceState(null, "", u);
    }
    from.value = localTime(rangeFrom); to.value = localTime(rangeTo);
    var apply = add(bar, "button", t("Apply time range")); apply.type = "submit";
    bar.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!from.value || !to.value) { message("Choose both ends of the time range", true); return; }
      navigate({ environment: env.value, release: release.value, from: new Date(from.value).toISOString(), to: new Date(to.value).toISOString(), offset: "" });
    });
    [1, 7].forEach(function (days) {
      var b = add(bar, "button", t(days === 1 ? "Last 24 hours" : "Last 7 days")); b.type = "button";
      b.addEventListener("click", function () { var end = new Date(); navigate({ from: new Date(end.getTime() - days*86400000).toISOString(), to: end.toISOString(), offset: "" }); });
    });
    var metrics = add(root, "div");
    var incidents = card(root, "Failures to investigate");
    var releases = card(root, "By release");
    var trend = disclosure(root, "Hourly breakdown"), quality = disclosure(root, "Quality by release");
    var q = new URLSearchParams({ project: project(), from: rangeFrom, to: rangeTo });
    ["environment", "release"].forEach(function (key) { if (param(key)) q.set(key, param(key)); });
    Promise.all([get("operations?" + q.toString()), get("incidents?" + q.toString() + "&limit=100")]).then(function (data) {
      if (!current(token)) return;
      var report = data[0], total = report.total, groups = data[1] || [];
      stats(metrics, [["Runs in range", total.runs], ["Errors", total.errors], ["Running", total.running],
        ["p95 completed latency", total.p95_latency_ms == null ? "—" : duration(total.p95_latency_ms / 1000)],
        ["Known cost", money(total.known_cost_usd)], ["Unpriced LLM spans", total.unpriced_llm_spans]]);
      add(releases, "p", t("Latency excludes running runs and invalid timestamps. Cost includes known amounts; unpriced spans can make it incomplete."), "meta");
      operationsRows(releases, report.releases || [], "Release", false);
      operationsRows(trend, report.hourly || [], "Hour", true);
      var qualityRows = report.quality || [];
      if (!qualityRows.length) empty(quality, "No scores recorded for these runs.");
      else {
        add(quality, "p", t("Latest score per run, case and metric. Metrics remain separate; these averages do not establish causality or replace paired experiments."), "meta");
        var body = table(quality, ["Release", "Metric", "Average", "Samples", "Scored runs"]);
        qualityRows.forEach(function (score) { var row = add(body, "tr");
          [score.release || t("Not recorded"), score.name, score.average.toFixed(3), score.samples, score.scored_runs].forEach(function (value) { add(row, "td", String(value)); }); });
      }
      if (!total.runs) {
        var start = card(root, "Getting started");
        if (capabilities.mode !== "hub") add(start, "p", t("Run capybara sample to load a labelled example trace into the database."));
        add(start, "p", t(capabilities.ingest ? "OTLP HTTP receiver: /v1/traces (project token required)." : "This read-only Web process does not receive OTLP; start the local capybara receiver to capture live traces."), "meta");
      }
      add(incidents, "p", t("Similar failures in the latest 100 matching runs. Open a run to inspect the evidence."), "meta");
      if (!groups.length) { empty(incidents, "No errors or detector findings in this time range."); message(t("{runs} in range", { runs: count(total.runs, "run") })); return; }
      var list = table(incidents, ["Failure", "Runs", "Action"]);
      groups.forEach(function (g) {
        var row = add(list, "tr");
        add(row, "td", g.first_error || t("Detector finding"), "run-name");
        add(row, "td", String(g.count), "numeric");
        link(add(row, "td"), t("Inspect run"), { view: "trace", run: g.runs[0], span: "" });
      });
      message(t("{runs} in range · {groups}", { runs: count(total.runs, "run"), groups: count(groups.length, "incident group") }));
    }).catch(fail);
  }

  function runRow(list, r) {
    var row = add(list, "tr"), name = add(row, "td", undefined, "run-name");
    link(name, r.label || short(r.id), { view: "trace", run: r.id, span: "" });
    add(name, "div", [r.model, r.environment, r.release].filter(Boolean).join(" · "), "meta");
    add(add(row, "td"), "span", t(r.status || "unknown"), "status status-" + (r.status === "error" ? "error" : r.status === "ok" ? "ok" : "running"));
    add(row, "td", String(r.findings || 0), "numeric");
    add(row, "td", stamp(r.started));
    add(row, "td", duration(r.duration), "numeric");
    add(row, "td", money(r.cost), "numeric");
    var session = add(row, "td", undefined, "run-name");
    if (!inline && r.session_id) {
      link(session, r.session_id, { view: "explore", project: r.project, session_id: r.session_id,
        q: "", status: "", environment: "", release: "", from: "", to: "", offset: "", run: "", span: "" });
    } else session.textContent = "—";
  }
  function explore(token) {
    var sessionID = param("session_id");
    title(sessionID ? t("Session {id}", { id: sessionID }) : "Runs", sessionID ? "Turns in chronological order." : "Inspect agent runs and follow their sessions.");
    if (sessionID) link(root, t("All runs"), { session_id: "", offset: "" });
    var form = add(root, "form");
    var bar = add(form, "div", undefined, "toolbar search-bar");
    var search = field(bar, "Search runs", param("q")); search.placeholder = t("Run name, ID, model or source");
    var statusWrap = add(bar, "label", t("Status")), statusFilter = add(statusWrap, "select"); statusFilter.setAttribute("aria-label", t("Status"));
    ["", "ok", "error", "running"].forEach(function (value) { var option = add(statusFilter, "option", t(value || "Any")); option.value = value; });
    statusFilter.value = param("status");
    var apply = add(bar, "button", t("Apply filters")); apply.type = "submit";
    var advanced = disclosure(form, "More filters"); advanced.className = "filters";
    advanced.open = ["session_id", "environment", "release", "from", "to"].some(function (key) { return !!param(key); });
    var filters = add(advanced, "div", undefined, "toolbar");
    var session = field(filters, "Session ID", sessionID);
    var env = field(filters, "Environment", param("environment")), release = field(filters, "Release", param("release"));
    var from = field(filters, "From", ""); from.type = "datetime-local";
    if (param("from")) from.value = localTime(param("from"));
    var to = field(filters, "To", ""); to.type = "datetime-local";
    if (param("to")) to.value = localTime(param("to"));
    form.addEventListener("submit", function (e) { e.preventDefault(); navigate({ q: search.value, environment: env.value, release: release.value, session_id: session.value,
      status: statusFilter.value, from: from.value ? new Date(from.value).toISOString() : "",
      to: to.value ? new Date(to.value).toISOString() : "", offset: "" }); });
    link(bar, t("Clear"), { q: "", status: "", session_id: "", environment: "", release: "", from: "", to: "", offset: "" });
    var results = card(root, sessionID ? "Session runs" : "Recorded runs");
    var totals = add(results, "p", undefined, "meta");
    var list = table(results, ["Run", "Status", "Findings", "Started", "Duration", "Known cost", "Session"]);
    var offset = Math.max(0, Number(param("offset")) || 0);
    runs(offset).then(function (page) {
      if (!current(token)) return;
      var items = page.items || [];
      if (page.session) totals.textContent = t("{runs} · {findings} · Known cost: {cost}. Cost may be incomplete.", {
        runs: count(page.session.runs, "matching run"), findings: count(page.session.findings, "finding"), cost: money(page.session.known_cost_usd) });
      if (!items.length) {
        empty(results, inline ? "No runs in this export." : "No matching runs. Clear the filters or check the selected project.");
        if (!inline) link(results, t("Connection setup"), { view: "settings" });
      }
      items.forEach(function (r) { runRow(list, r); });
      var pager = add(results, "div", undefined, "toolbar pager");
      if (offset) link(pager, t("← Previous"), { offset: String(Math.max(0, offset - 50)) });
      if (!inline && (page.items || []).length === 50) link(pager, t("Next →"), { offset: String(offset + 50) });
      message(items.length ? t("Runs {from}–{to}", { from: offset + 1, to: offset + items.length }) : "No matching runs");
    }).catch(fail);
  }

  function treeNodes(spans) {
    var byID = {}, roots = [];
    spans.forEach(function (s) { byID[s.id] = { span: s, children: [] }; });
    spans.forEach(function (s) { var n = byID[s.id]; (byID[s.parent] && s.parent !== s.id ? byID[s.parent].children : roots).push(n); });
    return roots;
  }
  function pretty(body) { try { return JSON.stringify(JSON.parse(body), null, 2); } catch (_) { return body; } }
  function detectorSignal(parent, f) {
    var host = add(parent, "details", undefined, "finding" + (f.severity === "error" ? " error" : ""));
    add(host, "summary", f.summary);
    add(host, "p", t("{type} · {severity}. Automated finding; review the recorded evidence.", { type: f.type, severity: t(f.severity || "warning") }), "meta");
    if (f.detail) add(host, "pre", pretty(f.detail));
  }
  function lazyEvidence(parent, heading, load, show, token) {
    var host = add(parent, "details"); add(host, "summary", t(heading));
    var body = add(host, "div"), loaded = false, loading = false;
    host.addEventListener("toggle", function () {
      if (!host.open || loaded || loading) return;
      loading = true; body.replaceChildren(); empty(body, "Loading…");
      Promise.resolve().then(load).then(function (rows) {
        if (!current(token)) return;
        body.replaceChildren(); show(body, rows || []); loaded = true;
      }).catch(function (err) {
        if (current(token)) { body.replaceChildren(); empty(body, t("{error}. Close and reopen to retry.", { error: String(err) })); }
      }).finally(function () { loading = false; });
    });
  }
  function traceEvidence(parent, d, id, token) {
    var base = "runs/" + encodeURIComponent(id), spans = {};
    (d.spans || []).forEach(function (s) { spans[s.id] = s; });
    lazyEvidence(parent, t("Linked logs ({count})", { count: (d.logs || []).length }), function () {
      return inline ? (d.logs || []) : get(base + "/logs");
    }, function (body, rows) {
      if (!rows.length) { empty(body, "No linked logs recorded."); return; }
      rows.forEach(function (log) {
        var line = add(body, "section");
        var spanID = log.span_id || log.SpanID, at = log.at || log.ObservedAt, severity = log.severity || log.Severity || t("severity unknown");
        add(line, "p", stamp(at) + " · " + severity, severity === "ERROR" || severity === "FATAL" ? "error" : "meta");
        if (spanID && spans[spanID]) link(line, t("Open span {id}", { id: short(spanID) }), { span: spanID });
        else if (spanID) add(line, "p", t("Span {id} has not been recorded.", { id: short(spanID) }), "meta");
        var text = log.body || log.Body, attrs = log.attrs_json || log.AttrsJSON;
        if (text) add(line, "pre", pretty(text)); else empty(line, "Log body is empty or was not recorded.");
        if (attrs && attrs !== "{}") add(line, "pre", pretty(attrs));
      });
    }, token);
    if (inline) return;
    lazyEvidence(parent, "Cost sources", function () { return get(base + "/costs"); }, function (body, rows) {
      add(body, "p", t("Cost is estimated unless reported by the provider. Partial or missing usage can make it incomplete."), "meta");
      if (!rows.length) { empty(body, "No cost provenance recorded. Existing amounts remain unattributed."); return; }
      rows.forEach(function (cost) {
        var line = add(body, "section"), sp = spans[cost.span_id];
        link(line, (sp && (sp.model || sp.name)) || short(cost.span_id), { span: cost.span_id });
        add(line, "p", t("{cost} · {kind} · {source}", { cost: money(sp && sp.cost), kind: t(cost.kind), source: cost.price_source }));
        add(line, "p", t("Price version: {version} · Usage: {source}", { version: cost.price_version, source: cost.usage_source }), "meta");
        add(line, "p", t("Price effective: {effective} · Checked: {checked}", { effective: cost.price_effective_at ? stamp(cost.price_effective_at) : t("not published"), checked: stamp(cost.checked_at) }), "meta");
      });
    }, token);
    lazyEvidence(parent, "Prompt versions", function () { return get(base + "/prompts"); }, function (body, rows) {
      if (!rows.length) { empty(body, "No prompt hash recorded on these spans."); return; }
      rows.forEach(function (ref) {
        var line = add(body, "section");
        link(line, t("Span {id}", { id: short(ref.span_id) }), { span: ref.span_id });
        add(line, "p", "SHA-256: " + ref.sha256, "meta");
        if (!ref.prompt) { empty(line, "This hash has no registered prompt version in the project."); return; }
        add(line, "p", ref.prompt.name + " v" + ref.prompt.version);
        var button = add(line, "button", t("Load prompt content"));
        button.addEventListener("click", function () {
          button.disabled = true;
          get("prompts/" + encodeURIComponent(ref.prompt.id)).then(function (prompt) {
            if (current(token)) { add(line, "pre", prompt.content); button.textContent = t("Prompt loaded"); }
          }).catch(function (err) { if (current(token)) { message(String(err), true); button.disabled = false; } });
        });
      });
    }, token);
    lazyEvidence(parent, "Scores & feedback", function () { return get(base + "/scores"); }, function (body, rows) {
      if (!rows.length) { empty(body, "No scores recorded."); return; }
      rows.forEach(function (score) {
        var line = add(body, "section"); add(line, "p", score.name + ": " + score.value + " · " + score.source);
        add(line, "p", stamp(score.created_at) + (score.item_id ? " · " + t("Case {id}", { id: short(score.item_id) }) : ""), "meta");
        if (score.comment) add(line, "pre", score.comment);
      });
    }, token);
  }
  function trace(token) {
    var id = param("run") || (inline && inline.run && inline.run.id);
    var crumbs = add(root, "div", undefined, "breadcrumb");
    link(crumbs, t("Runs"), { view: "explore", run: "", span: "", session_id: "" });
    if (!inline && param("session_id")) link(crumbs, t("Back to session"), { view: "explore", run: "", span: "" });
    var heading = add(root, "h1", id ? t("Run {id}", { id: short(id) }) : t("Trace"));
    if (!id) { empty(root, "Select a run to inspect its execution."); message("Select a run to inspect its execution."); return; }
    var overview = add(root, "div");
    var actions = add(root, "div", undefined, "toolbar");
    if (!inline) { var packetLink = add(actions, "a", t("Export incident packet")); packetLink.href = endpoint("runs/" + encodeURIComponent(id) + "/incident-packet.html"); }
    var layout = add(root, "div", undefined, "trace"); var tree = card(layout, "Execution"); var evidence = card(layout, "Step details");
    empty(tree, "Loading trace…");
    detail(id).then(function (d) {
      if (!current(token)) return;
      var run = d.summary || (inline && (inline.runs || [])[0]);
      if (run) {
        heading.textContent = run.label || t("Run {id}", { id: short(id) });
        stats(overview, [["Status", t(run.status || "unknown")], ["Duration", duration(run.duration)],
          ["Findings", (d.findings || []).length], ["Known cost", money(run.cost)], ["Tokens", t("{input} in / {output} out", { input: run.tokens_in || 0, output: run.tokens_out || 0 })]]);
        if (!inline && run.session_id && !param("session_id")) link(crumbs, t("Session {id}", { id: run.session_id }), {
          view: "explore", session_id: run.session_id, project: run.project, run: "", span: "", offset: "",
          q: "", status: "", environment: "", release: "", from: "", to: "" });
      }
      tree.replaceChildren(); add(tree, "h2", t("Execution"));
      if (!(d.spans || []).length) { empty(tree, "No spans recorded."); empty(evidence, "This run has no recorded steps."); }
      var selected = param("span");
      if (!selected && (d.spans || []).length) {
        var failed = d.spans.filter(function (s) { return s.status === "error"; });
        var first = failed.find(function (s) { return s.kind === "tool"; }) ||
          failed.find(function (s) { return s.kind !== "agent"; }) || failed[0] ||
          d.spans.find(function (s) { return (d.findings || []).some(function (f) { return f.span === s.id; }); }) || d.spans[0];
        selected = first.id;
        var selectedURL = url(); selectedURL.searchParams.set("span", selected); history.replaceState(null, "", selectedURL);
      }
      function openSpan(s) {
        navigate({ span: s.id });
      }
      var rendered = {};
      function branch(n, parent, rootNode) {
        if (rendered[n.span.id]) return;
        rendered[n.span.id] = true;
        var host = add(parent, "div", undefined, rootNode ? "tree-node tree-root" : "tree-node");
        var row = add(host, "div", undefined, "row");
        var count = (d.findings || []).filter(function (f) { return f.span === n.span.id; }).length;
        var b = add(row, "button", (n.span.status === "error" ? "x " : count ? "! " : "") + (n.span.tool || n.span.model || n.span.name));
        b.setAttribute("aria-pressed", String(n.span.id === selected));
        if (n.span.id === selected) b.className = "selected";
        b.addEventListener("click", function () { openSpan(n.span); });
        add(row, "span", t(n.span.kind) + " · " + duration(n.span.duration), "meta");
        n.children.forEach(function (child) { branch(child, host, false); });
      }
      var roots = treeNodes(d.spans || []);
      roots.forEach(function (n) { branch(n, tree, true); });
      // Malformed parent cycles have no root; keep their spans inspectable.
      var indexed = {};
      function index(n) { indexed[n.span.id] = n; n.children.forEach(function (c) { if (!indexed[c.span.id]) index(c); }); }
      roots.forEach(index);
      (d.spans || []).forEach(function (s) {
        if (!rendered[s.id]) branch(indexed[s.id] || { span: s, children: [] }, tree, true);
      });
      var findingList = disclosure(tree, t("Findings ({count})", { count: (d.findings || []).length }));
      (d.findings || []).forEach(function (f) {
        if (f.span) link(add(findingList, "p"), f.summary, { span: f.span });
        else detectorSignal(findingList, f);
      });
      var metadata = disclosure(root, "Run metadata");
      properties(metadata, [["Run ID", id], ["Started", run ? stamp(run.started) : t("Not recorded")],
        ["Model", run && run.model || t("Not recorded")], ["Environment", run && run.environment || t("Not recorded")],
        ["Release", run && run.release || t("Not recorded")], ["Session", run && run.session_id || t("Not recorded")]]);
      traceEvidence(card(root, "Related evidence"), d, id, token);
      if (capabilities.write) {
        link(actions, t("Use this run as a dataset case"), { view: "datasets", run: id, span: "" });
        var feedback = disclosure(root, "Score this run");
        var form = add(feedback, "form", undefined, "toolbar");
        var metric = field(form, "Score name", "quality"); var value = field(form, "Score 0–1", "1"); value.type = "number"; value.min = "0"; value.max = "1"; value.step = "0.01";
        var submit = add(form, "button", t("Save score")); submit.type = "submit";
        form.addEventListener("submit", function (e) { e.preventDefault(); post("runs/" + encodeURIComponent(id) + "/scores", { name: metric.value, value: Number(value.value), source: "human" })
          .then(function () { saved(metric); saved(value); message("Score saved"); }).catch(function (err) { message(String(err), true); }); });
      }
      if (!selected) { message(count((d.spans || []).length, "span") + " · " + count((d.findings || []).length, "finding")); return; }
      var span = (d.spans || []).find(function (s) { return s.id === selected; });
      evidence.replaceChildren(); add(evidence, "h2", t("Step details"));
      if (!span) { empty(evidence, "Span not found in this run."); return; }
      add(evidence, "h3", span.tool || span.model || span.name);
      properties(evidence, [["Type", t(span.kind)], ["Status", t(span.status || "unknown")], ["Duration", duration(span.duration)],
        ["Known cost", money(span.cost)], ["Tokens", t("{input} in / {output} out", { input: span.tokens_in || 0, output: span.tokens_out || 0 })]]);
      (d.findings || []).filter(function (f) { return f.span === selected; }).forEach(function (f) {
        detectorSignal(evidence, f);
      });
      var content = inline ? Promise.resolve((d.contents || {})[selected] || []) : get("runs/" + encodeURIComponent(id) + "/spans/" + encodeURIComponent(selected) + "/contents");
      content.then(function (rows) {
        if (!current(token)) return;
        if (!rows || !rows.length) empty(evidence, "No input or output was recorded for this step.");
        (rows || []).forEach(function (c) {
          var names = { user: "User input", assistant: "Model output", system: "System prompt", input: "Input", output: "Output" };
          add(evidence, "h3", t(names[c.role] || c.role)); add(evidence, "pre", pretty(c.body));
        });
      }).catch(function (err) { if (current(token)) empty(evidence, String(err)); });
      message(count((d.spans || []).length, "span") + " · " + count((d.findings || []).length, "finding"));
    }).catch(fail);
  }

  function datasets(token) {
    title("Datasets", "Review expected answers and compare experiments on the same cases.");
    if (inline) { empty(root, "Datasets are available in the live workspace."); message("Offline export"); return; }
    var layout = add(root, "div", undefined, "two");
    var host = card(layout, "Datasets"), workspace = card(layout);
    if (capabilities.write) {
      var create = add(disclosure(host, "New dataset"), "form", undefined, "toolbar");
      var name = field(create, "New dataset", ""); var createButton = add(create, "button", t("Create")); createButton.type = "submit";
      create.addEventListener("submit", function (e) { e.preventDefault(); post("datasets", { name: name.value })
        .then(function (created) { navigate({ dataset: created.id }); }).catch(function (err) { message(String(err), true); }); });
    }
    get("datasets?project=" + encodeURIComponent(project())).then(function (data) {
      if (!current(token)) return;
      if (!data || !data.length) {
        empty(workspace, capabilities.write ? "Create a dataset, then add a run with recorded input and output." : "No datasets yet. Create one with capybara dataset create <name>, then add a recorded run.");
        message("No datasets"); return;
      }
      var selectedID = param("dataset") || data[0].id;
      var list = add(host, "ul", undefined, "list");
      data.forEach(function (d) { var item = add(list, "li"); var a = link(item, d.name, { dataset: d.id });
        if (d.id === selectedID) { a.className = "selected"; a.setAttribute("aria-current", "true"); }
        add(item, "div", t(d.frozen ? "Frozen" : "Editable"), "meta"); });
      if (!data.some(function (d) { return d.id === selectedID; })) { empty(workspace, "Dataset not found in this project."); message("Dataset not found in this project.", true); return; }
      data.forEach(function (d) {
        if (d.id !== selectedID) return;
        var section = add(workspace, "section"); add(section, "h2", d.name);
        add(section, "p", short(d.id) + " · " + stamp(d.created_at), "meta");
        add(section, "p", t(d.frozen ? "Cases are frozen because this dataset has experiments. Clone it to revise expected outputs." : "Set the expected answer before using a case in an experiment."), "meta");
        if (capabilities.write) {
          var cloneForm = add(disclosure(section, "Clone dataset"), "form", undefined, "toolbar"); var cloneName = field(cloneForm, "Clone name", t("{name} revised", { name: d.name }));
          var cloneButton = add(cloneForm, "button", t("Clone dataset")); cloneButton.type = "submit";
          cloneForm.addEventListener("submit", function (e) { e.preventDefault(); post("datasets/" + encodeURIComponent(d.id) + "/clone", { name: cloneName.value }).then(function (cloned) { navigate({ dataset: cloned.id }); }).catch(function (err) { message(String(err), true); }); });
          if (!d.frozen) {
          var addCase = disclosure(section, "Add a case from a run"); addCase.open = !!param("run");
          var addForm = add(addCase, "form", undefined, "toolbar"); var run = field(addForm, "Run ID", param("run"));
          var addButton = add(addForm, "button", t("Add case")); addButton.type = "submit";
          addForm.addEventListener("submit", function (e) { e.preventDefault(); post("datasets/" + encodeURIComponent(d.id) + "/items", { run_id: run.value })
            .then(render).catch(function (err) { message(String(err), true); }); });
          }
          var experiments = disclosure(section, "New experiment");
          add(experiments, "p", t("Creates a record for scored runs. To execute cases, use capybara experiment run."), "meta");
          var experimentForm = add(experiments, "form", undefined, "toolbar"); var experimentName = field(experimentForm, "Experiment name", "");
          var experimentButton = add(experimentForm, "button", t("Create experiment")); experimentButton.type = "submit";
          experimentForm.addEventListener("submit", function (e) { e.preventDefault(); post("experiments", { dataset_id: d.id, name: experimentName.value })
            .then(render).catch(function (err) { message(String(err), true); }); });
        }
        Promise.all([get("datasets/" + encodeURIComponent(d.id) + "/items"), get("datasets/" + encodeURIComponent(d.id) + "/experiments")]).then(function (pair) {
          if (!current(token)) return;
          add(section, "p", count((pair[0] || []).length, "case") + " · " + count((pair[1] || []).length, "experiment"));
          add(section, "h3", t("Cases"));
          if (!(pair[0] || []).length) empty(section, "No cases. Add a recorded run to start.");
          (pair[0] || []).forEach(function (item) {
            var review = add(section, "details"); add(review, "summary", t("Case {id}", { id: short(item.id) }));
            link(review, t("Open source {id}", { id: short(item.source_run_id) }), { view: "trace", run: item.source_run_id, span: "" });
            add(review, "h3", t("Recorded input")); add(review, "pre", pretty(item.input_json));
            var expected;
            try { expected = JSON.parse(item.expected_json); } catch (_) { expected = item.expected_json; }
            if (capabilities.write && !d.frozen) {
              var form = add(review, "form"); var label = add(form, "label", t("Expected output (exact text)"));
              var answer = add(label, "textarea"); answer.value = expected; answer.setAttribute("aria-label", t("Expected output for case {id}", { id: short(item.id) }));
              var save = add(form, "button", t("Save expected output")); save.type = "submit";
              form.addEventListener("submit", function (e) { e.preventDefault(); post("datasets/" + encodeURIComponent(d.id) + "/items/" + encodeURIComponent(item.id) + "/expected", { expected: answer.value })
                .then(function () { saved(answer); message("Expected output saved. Starting an experiment freezes these cases."); }).catch(function (err) { message(String(err), true); }); });
            } else { add(review, "h3", t("Expected output")); add(review, "pre", expected); }
          });
          (pair[1] || []).forEach(function (experiment) {
            var experimentSection = disclosure(section, t("Experiment: {name}", { name: experiment.name }));
            add(experimentSection, "p", "ID: " + experiment.id, "meta");
            if (capabilities.write && pair[0].length) {
              var record = add(experimentSection, "form", undefined, "toolbar");
              var itemSelect = add(record, "select"); itemSelect.setAttribute("aria-label", t("Dataset case"));
              pair[0].forEach(function (item) { var option = add(itemSelect, "option", short(item.id)); option.value = item.id; });
              var resultRun = field(record, "Result run", ""); var scoreName = field(record, "Score name", "quality");
              var recordButton = add(record, "button", t("Record in {name}", { name: experiment.name })); recordButton.type = "submit";
              record.addEventListener("submit", function (e) { e.preventDefault(); post("experiments/" + encodeURIComponent(experiment.id) + "/results",
                { item_id: itemSelect.value, run_id: resultRun.value, score_name: scoreName.value })
                .then(function () { saved(itemSelect); saved(resultRun); saved(scoreName); message("Result recorded"); }).catch(function (err) { message(String(err), true); }); });
            }
          });
          if ((pair[1] || []).length >= 2) {
            var compareSection = card(section, "Compare experiments");
            var compare = add(compareSection, "form", undefined, "toolbar");
            var baseline = add(compare, "select"); baseline.setAttribute("aria-label", t("Baseline experiment"));
            var candidate = add(compare, "select"); candidate.setAttribute("aria-label", t("Candidate experiment"));
            pair[1].forEach(function (e) {
              var left = add(baseline, "option", e.name); left.value = e.id;
              var right = add(candidate, "option", e.name); right.value = e.id;
            });
            candidate.selectedIndex = 1;
            var compareScore = field(compare, "Metric", "quality");
            var compareButton = add(compare, "button", t("Compare")); compareButton.type = "submit";
            var comparison = add(compareSection, "p", "", "meta");
            compare.addEventListener("submit", function (event) { event.preventDefault();
              get("experiments/compare?baseline=" + encodeURIComponent(baseline.value) + "&candidate=" + encodeURIComponent(candidate.value) + "&score=" + encodeURIComponent(compareScore.value))
                .then(function (result) { saved(baseline); saved(candidate); saved(compareScore); comparison.textContent = t("Baseline {baseline} · Candidate {candidate} · Delta {delta} across {items} cases", {
                  baseline: result.baseline.toFixed(3), candidate: result.candidate.toFixed(3), delta: result.delta.toFixed(3), items: result.items }); })
                .catch(function (err) { comparison.textContent = String(err); });
            });
          }
        }).catch(function (err) { if (current(token)) add(section, "p", String(err), "error"); });
      });
      message(count(data.length, "dataset"));
    }).catch(fail);
  }

  function prompts(token) {
    title("Prompts", "Inspect the prompt versions used by your runs.");
    if (inline) { empty(root, "Prompt versions are available in the live workspace."); message("Offline export"); return; }
    if (capabilities.write) {
      var form = add(disclosure(root, "Register a prompt file"), "form", undefined, "toolbar"); var name = field(form, "Prompt name", "");
      var file = add(form, "input"); file.type = "file"; file.setAttribute("aria-label", t("Prompt file"));
      var button = add(form, "button", t("Register file")); button.type = "submit";
      form.addEventListener("submit", function (e) { e.preventDefault();
        if (!file.files.length) { message("Choose a prompt file", true); return; }
        file.files[0].text().then(function (content) { return post("prompts", { name: name.value, content: content, source_path: file.files[0].name }); })
          .then(function (version) { navigate({ prompt: version.id }); }).catch(function (err) { message(String(err), true); }); });
    }
    var layout = add(root, "div", undefined, "two"), host = card(layout, "Versions"), content = card(layout, "Prompt content");
    get("prompts?project=" + encodeURIComponent(project())).then(function (rows) {
      if (!current(token)) return;
      if (!rows || !rows.length) { empty(host, "No prompt versions. Register a prompt file with capybara prompt register."); message(count(0, "prompt version")); return; }
      var list = add(host, "ul", undefined, "list");
      rows.forEach(function (p) {
        var li = add(list, "li");
        var b = link(li, p.name + " v" + p.version, { prompt: p.id });
        if (p.id === param("prompt")) { b.className = "selected"; b.setAttribute("aria-current", "true"); }
        add(li, "div", stamp(p.created_at), "meta");
      });
      var selected = param("prompt");
      if (!selected) empty(content, "Select a version to read its content.");
      else if (!rows.some(function (p) { return p.id === selected; })) empty(content, "Prompt version not found in this project.");
      else get("prompts/" + encodeURIComponent(selected)).then(function (version) {
        if (!current(token)) return;
        content.replaceChildren(); add(content, "h2", version.name + " v" + version.version);
        add(content, "pre", version.content);
        var metadata = disclosure(content, "Version details");
        properties(metadata, [["SHA-256", version.sha256], ["Registered", stamp(version.created_at)], ["Source file", version.source_path || t("Not recorded")]]);
      }).catch(function (err) { if (current(token)) empty(content, String(err)); });
      message(count(rows.length, "prompt version"));
    }).catch(fail);
  }

  function usage(token) {
    title("Usage", t("Recorded usage for {project} across all time.", { project: project() }));
    var host = card(root, "Tokens and cost");
    if (inline) { empty(host, "Usage summary requires the live database."); message("Offline export"); return; }
    get("usage").then(function (rows) {
      if (!current(token)) return;
      rows = (rows || []).filter(function (r) { return r.project === project(); });
      if (!rows.length) { empty(host, "No usage recorded for this project."); message("No usage recorded for this project."); return; }
      rows.forEach(function (u) {
        stats(host, [["Runs", u.runs], ["Input tokens", u.tokens_in], ["Output tokens", u.tokens_out], ["Unpriced LLM spans", u.unpriced_llm_spans]]);
        var body = table(host, ["Cost source", "USD", "Basis"]);
        [["Provider reported", u.provider_usd, "Amount recorded from the provider"],
          ["Estimated", u.estimated_usd, "Token usage × configured model rates"],
          ["Unattributed", u.unattributed_usd, "Recorded amount without pricing provenance"]].forEach(function (entry) {
          var row = add(body, "tr"); add(row, "td", t(entry[0])); add(row, "td", money(entry[1]), "numeric"); add(row, "td", t(entry[2]));
        });
        add(host, "p", t("Unpriced spans are excluded from cost totals. Recorded amounts can be partial."), "meta");
        link(host, t("Inspect individual runs"), { view: "explore", run: "", span: "", offset: "", session_id: "" });
      });
      message(t("{count} project usage summaries", { count: rows.length }));
    }).catch(fail);
  }

  function settings() {
    title("Settings", "Connection, access and recording configuration.");
    message("Settings");
    var c = card(root, "Workspace");
    properties(c, [["Mode", t(inline ? "Offline export" : capabilities.mode === "hub" ? "Shared hub" : "Local")],
      ["Access", t(capabilities.write ? "Read and write" : "Read only")], ["Project", project()],
      ["Role", t(capabilities.role || "Local access")], ["Content capture", t(inline ? "Included in export" : typeof capabilities.content_capture === "boolean" ? capabilities.content_capture ? "Enabled" : "Disabled" : capabilities.content_capture || "Not recorded")],
      ["Retention", capabilities.retention_hours ? t("{hours} hours", { hours: capabilities.retention_hours }) : t("Not automatically pruned")]]);
    var recording = card(root, "Record traces");
    if (inline) { empty(recording, "Open the live workspace to record more traces."); return; }
    if (capabilities.mode === "hub") {
      add(recording, "p", t("Send OTLP HTTP traces to /v1/traces using an editor or admin project token."));
      add(recording, "p", t("Content capture and retention are configured when the hub starts."), "meta");
    } else {
      add(recording, "p", t("Start the receiver in another terminal, using the same database:"));
      add(recording, "pre", "capybara listen");
      add(recording, "p", t("Send traces to http://127.0.0.1:4318. This Web process only reads the database."), "meta");
    }
    var setup = disclosure(recording, "Python SDK setup");
    add(setup, "p", t("Install the SDK:")); add(setup, "pre", "pip install capybara-sdk");
    add(setup, "p", t("Instrument a function in your application:"));
    add(setup, "pre", "import capybara\ncapybara.init()\n\n@capybara.trace(tool=\"lookup\")\ndef lookup():\n    return {\"result\": 42}");
    if (capabilities.mode === "hub") add(setup, "p", t("Set OTEL_EXPORTER_OTLP_ENDPOINT and OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer <token> for the hub before starting your application."), "meta");
  }

  function render() {
    var token = ++generation, view = param("view") || (inline ? "trace" : "explore");
    edited = false;
    drafts.clear();
    if (refreshButton) refreshButton.textContent = t("Refresh");
    if (document.documentElement) document.documentElement.lang = language;
    if (languageInput) { languageInput.value = language; languageInput.setAttribute("aria-label", t("Language")); }
    document.querySelectorAll(".nav-label, .app-header label, .skip").forEach(function (e) {
      if (!e.dataset.label) e.dataset.label = e.firstChild.textContent.trim();
      e.firstChild.textContent = t(e.dataset.label);
    });
    projectInput.value = project(); root.replaceChildren(); message("Loading…");
    if (projectInput.readOnly) projectInput.title = t("This token is scoped to one project");
    document.querySelectorAll("nav a").forEach(function (a) {
      var active = a.dataset.view === (view === "trace" ? "explore" : view);
      if (!a.dataset.label) a.dataset.label = a.textContent;
      a.textContent = t(a.dataset.label);
      a.classList.toggle("active", active);
      a.setAttribute("aria-current", active ? "page" : "false");
      var u = url(); u.searchParams.set("view", a.dataset.view); u.searchParams.delete("run"); u.searchParams.delete("span");
      u.searchParams.delete("offset");
      if (a.dataset.view !== "explore" && a.dataset.view !== "trace") u.searchParams.delete("session_id");
      a.href = u.pathname + u.search;
    });
    var mode = document.getElementById("workspace-mode");
    if (mode) mode.textContent = inline ? t("Offline export") : capabilities.mode === "hub" ? t("Hub · {role}", { role: t(capabilities.role || "viewer") }) : t("Local · Read only");
    ({ overview: overview, explore: explore, trace: trace, datasets: datasets, prompts: prompts, usage: usage, settings: settings }[view] || explore)(token);
  }
  document.querySelectorAll("nav a").forEach(function (a) {
    a.addEventListener("click", function (e) { e.preventDefault(); history.pushState(null, "", a.href); render(); });
  });
  if (languageInput) languageInput.addEventListener("change", function () {
    if (edited) { languageInput.value = language; message("Save your edits before changing the language.", true); return; }
    language = languageInput.value === "vi" ? "vi" : "en";
    try { window.localStorage.setItem("capybara.language", language); } catch (_) {}
    render();
  });
  projectInput.addEventListener("change", function () { navigate({ project: projectInput.value.trim() || "default", session_id: "", run: "", span: "", dataset: "", prompt: "", offset: "" }); });
  if (refreshButton) refreshButton.addEventListener("click", render);
  document.addEventListener("input", function (e) {
    if (e.target !== languageInput && e.target !== projectInput) { drafts.add(e.target); edited = true; }
  });
  window.addEventListener("popstate", render);
  document.addEventListener("keydown", function (e) {
    if (e.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) {
      var field = root.querySelector('input[aria-label="' + t("Search runs") + '"]');
      if (field) { e.preventDefault(); field.focus(); }
    }
  });
  if (!inline && typeof EventSource !== "undefined") {
    var events = new EventSource("api/events");
    var refreshTimer;
    events.addEventListener("update", function () {
      if (document.hidden) return;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(function () {
        var view = param("view") || "explore";
        if (edited || (view !== "overview" && view !== "explore") || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
          message(edited ? "New data available. Save your edits before using Refresh." : "New data available. Use Refresh to update this view.");
          if (refreshButton) refreshButton.textContent = t("Refresh available");
          return;
        }
        render();
      }, 250);
    });
  }
  if (!inline) {
    get("capabilities").then(function (data) {
      capabilities = data;
      get("projects").then(function (projects) {
        var list = document.getElementById("projects"); list.replaceChildren();
        (projects || []).forEach(function (project) { var option = add(list, "option"); option.value = project; });
      }).catch(function () {});
      if (data.mode === "hub" && data.project) {
        var u = url(); u.searchParams.set("project", data.project);
        history.replaceState(null, "", u);
        projectInput.readOnly = true;
        projectInput.title = t("This token is scoped to one project");
      }
      render();
    }).catch(render);
  } else {
    render();
  }
})();
