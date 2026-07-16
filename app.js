/* =====================================================================
   Cartographie critique — logique D3 + UI
   Indices ANALYTIQUES, non judiciaires. Proximité ≠ culpabilité.
   Aucun stockage persistant (pas de localStorage/sessionStorage/cookies).
   ===================================================================== */
(function () {
  "use strict";
  const DATA = window.GAUCHE_DATA;
  const SOURCES = Object.fromEntries(DATA.sources.map(s => [s.id, s]));

  /* ---- Familles : mapping bloc/kind -> famille (couleur + forme) ---- */
  // shape: circle, square, triangle, diamond, hexagon, hazard(triangle alerte)
  const FAMILIES = {
    inst:   { label: "Gauche institutionnelle / coalitions", color: "#2fd0d6", shape: "circle" },
    synd:   { label: "Syndicats",                            color: "#e8a33d", shape: "square" },
    eco:    { label: "Écologie",                             color: "#6fce5a", shape: "hexagon" },
    antifa: { label: "Antifascisme radical",                 color: "#d65bbf", shape: "diamond" },
    auto:   { label: "Autonome / sabotage",                  color: "#e23b2e", shape: "hazard" },
    event:  { label: "Événements / dossiers",                color: "#f4c20d", shape: "triangle" },
    inter:  { label: "Intergroupes (passerelles)",           color: "#f2ead6", shape: "ring" },
    other:  { label: "Autres",                               color: "#9a9486", shape: "circle" },
  };

  function familyOf(node) {
    const b = (node.bloc || "").toLowerCase();
    const k = (node.kind || "").toLowerCase();
    if (k === "intergroupe" || k === "coalition") return "inter";
    if (b.includes("antifasc")) return "antifa";
    if (b.includes("autonomie radicale") || b.includes("sabotage") || b.includes("tactique de confrontation") || b.includes("antiterrorisme") || b.includes("autonomie territoriale")) return "auto";
    if (k === "événement" || k === "dossier judiciaire" || k === "procédure en cours" || b.includes("violence")) return "event";
    if (b.includes("écolog") || b.includes("anti-bassines") || b.includes("paysan") || k === "ong") return "eco";
    if (k.includes("syndicat")) return "synd";
    if (b.includes("institutionnelle") || b.includes("historique") || b.includes("écologiste") || b.includes("radicale parlementaire") || b.includes("électorale") || b.includes("militante") || b.includes("altermondialiste") || b.includes("droits humains") || b.includes("jeunesse")) return "inst";
    return "other";
  }
  DATA.nodes.forEach(n => { n.family = familyOf(n); });

  /* ---- État de l'UI ---- */
  const state = {
    mode: "eco",                  // "eco" | "risk"
    sevMin: 0, proxMin: 0,
    evidence: { A: true, B: true, C: true },
    families: Object.fromEntries(Object.keys(FAMILIES).map(k => [k, true])),
    search: "",
    edgeLabels: false,
    showUnsourced: true,
    selectedNode: null,
    selectedEdge: null,
    hoveredNode: null,
  };

  /* ---- Geometrie noeuds/liens ---- */
  const sevScale  = d3.scaleSqrt().domain([0, 100]).range([7, 30]);
  const ringScale = d3.scaleLinear().domain([0, 100]).range([0, 9]);
  const isUnsourced = e => !e.source_ids || e.source_ids.length === 0;
  const visibleLabelIds = new Set();

  const degreeById = Object.fromEntries(DATA.nodes.map(n => [n.id, 0]));
  DATA.edges.forEach(e => {
    degreeById[e.source] = (degreeById[e.source] || 0) + 1;
    degreeById[e.target] = (degreeById[e.target] || 0) + 1;
  });

  // copies pour la simulation
  const nodes = DATA.nodes.map(d => Object.assign({}, d));
  nodes.forEach(n => {
    n.degree = degreeById[n.id] || 0;
    n.isolated = n.degree === 0;
  });
  const nodeById = Object.fromEntries(nodes.map(n => [n.id, n]));
  const links = DATA.edges.map(d => Object.assign({}, d));

  /* ---- SVG / zoom ---- */
  const svgEl = document.getElementById("graph-svg");
  const svg = d3.select(svgEl);
  let W = svgEl.clientWidth || 800, H = svgEl.clientHeight || 600;

  const defs = svg.append("defs");
  // pattern hachures pour liens non sourcés (ne pas dépendre de la couleur)
  defs.append("pattern").attr("id", "hatch").attr("patternUnits", "userSpaceOnUse")
    .attr("width", 6).attr("height", 6).attr("patternTransform", "rotate(45)")
    .append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 6)
    .attr("stroke", "#6f6a5b").attr("stroke-width", 2);
  // marqueur de halo doux
  const glow = defs.append("filter").attr("id", "glow").attr("x", "-60%").attr("y", "-60%").attr("width", "220%").attr("height", "220%");
  glow.append("feGaussianBlur").attr("stdDeviation", "2.4").attr("result", "b");
  const fm = glow.append("feMerge"); fm.append("feMergeNode").attr("in", "b"); fm.append("feMergeNode").attr("in", "SourceGraphic");

  const zoomG = svg.append("g").attr("class", "zoom-layer");
  const linkLayer = zoomG.append("g").attr("class", "links");
  const linkLabelLayer = zoomG.append("g").attr("class", "link-labels");
  const nodeLayer = zoomG.append("g").attr("class", "nodes");

  const zoom = d3.zoom().scaleExtent([0.25, 5]).on("zoom", (ev) => {
    zoomG.attr("transform", ev.transform);
  });
  svg.call(zoom);

  /* ---- Simulation ---- */
  const sim = d3.forceSimulation(nodes)
    .force("link", d3.forceLink(links).id(d => d.id).distance(l => 90 + (6 - (l.weight || 3)) * 18).strength(l => 0.16 + (l.weight || 3) * 0.045))
    .force("charge", d3.forceManyBody().strength(-520))
    .force("collide", d3.forceCollide().radius(d => sevScale(d.severity) + ringScale(d.intergroup_proximity) + Math.min(44, 12 + String(d.label).length * 0.7)))
    .force("center", d3.forceCenter(W / 2, H / 2))
    .force("x", d3.forceX(W / 2).strength(0.025))
    .force("y", d3.forceY(H / 2).strength(0.025));

  /* ---- Dessin des liens ---- */
  const linkSel = linkLayer.selectAll("line").data(links).enter().append("line")
    .attr("stroke-linecap", "round")
    .style("cursor", "pointer")
    .on("mouseenter", (ev, d) => showEdgeTooltip(ev, d))
    .on("mousemove", moveTooltip)
    .on("mouseleave", hideTooltip)
    .on("click", (ev, d) => { ev.stopPropagation(); selectEdge(d); });

  const linkLabelSel = linkLabelLayer.selectAll("text").data(links).enter().append("text")
    .attr("class", "edge-label").attr("text-anchor", "middle").text(d => d.type);

  /* ---- Dessin des noeuds ---- */
  const nodeSel = nodeLayer.selectAll("g.node").data(nodes).enter().append("g")
    .attr("class", "node")
    .call(d3.drag()
      .on("start", (ev, d) => { if (!ev.active) sim.alphaTarget(0.3).restart(); d.fx = d.x; d.fy = d.y; })
      .on("drag",  (ev, d) => { d.fx = ev.x; d.fy = ev.y; })
      .on("end",   (ev, d) => { if (!ev.active) sim.alphaTarget(0); d.fx = null; d.fy = null; }));

  // anneau = proximité intergroupes
  nodeSel.append("circle").attr("class", "ring")
    .attr("fill", "none")
    .attr("stroke", d => FAMILIES[d.family].color)
    .attr("stroke-opacity", 0.5)
    .attr("r", d => sevScale(d.severity) + 4 + ringScale(d.intergroup_proximity) * 0.6)
    .attr("stroke-width", d => 1 + ringScale(d.intergroup_proximity) * 0.45);

  // corps = forme + taille(gravité). On dessine via path pour gérer les formes.
  nodeSel.append("path").attr("class", "body")
    .attr("tabindex", 0)
    .attr("role", "button")
    .attr("aria-label", d => `${d.label}. ${FAMILIES[d.family].label}. Gravité ${d.severity} sur 100, proximité intergroupes ${d.intergroup_proximity} sur 100.`)
    .attr("d", d => shapePath(d.family, sevScale(d.severity)))
    .attr("fill", d => FAMILIES[d.family].color)
    .attr("stroke", "#0a0a08").attr("stroke-width", 1.5)
    .on("click", (ev, d) => { ev.stopPropagation(); selectNode(d); })
    .on("mouseenter", (ev, d) => showNodeTooltip(ev, d))
    .on("mousemove", moveTooltip)
    .on("mouseleave", hideTooltip)
    .on("keydown", (ev, d) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); selectNode(d); } });

  // anneau blanc supplémentaire pour les intergroupes (signe + couleur)
  nodeSel.filter(d => d.family === "inter").append("circle")
    .attr("class", "inter-mark").attr("fill", "none").attr("stroke", "#ffffff")
    .attr("stroke-dasharray", "2 3").attr("stroke-width", 1)
    .attr("r", d => sevScale(d.severity) + 4 + ringScale(d.intergroup_proximity) * 0.6 + 4);

  const labelSel = nodeSel.append("text").attr("class", "node-label")
    .attr("text-anchor", "middle")
    .attr("dy", d => sevScale(d.severity) + ringScale(d.intergroup_proximity) * 0.6 + 13)
    .text(d => d.label);

  sim.on("tick", () => {
    linkSel.attr("x1", d => d.source.x).attr("y1", d => d.source.y)
           .attr("x2", d => d.target.x).attr("y2", d => d.target.y);
    linkLabelSel.attr("x", d => (d.source.x + d.target.x) / 2).attr("y", d => (d.source.y + d.target.y) / 2 - 3);
    nodeSel.attr("transform", d => `translate(${d.x},${d.y})`);
    updateLabelDeclutter();
  });

  // clic dans le vide = désélection
  svg.on("click", () => { state.selectedNode = null; state.selectedEdge = null; renderDetailEmpty(); applyVisibility(); });

  /* ---- Formes géométriques (pictogrammes) ---- */
  function shapePath(family, r) {
    const s = FAMILIES[family].shape;
    if (s === "square")   { const a = r * 1.7; return `M${-a/2},${-a/2} h${a} v${a} h${-a} Z`; }
    if (s === "triangle" || s === "hazard") { const a = r * 1.9; return `M0,${-a*0.62} L${a*0.55},${a*0.45} L${-a*0.55},${a*0.45} Z`; }
    if (s === "diamond")  { const a = r * 1.25; return `M0,${-a} L${a},0 L0,${a} L${-a},0 Z`; }
    if (s === "hexagon" || s === "ring") { return hexPath(r * 1.1); }
    return `M${r},0 A${r},${r} 0 1,0 ${-r},0 A${r},${r} 0 1,0 ${r},0 Z`; // circle
  }
  function hexPath(r) {
    let p = "";
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + i * Math.PI / 3;
      p += (i ? "L" : "M") + (r * Math.cos(a)).toFixed(2) + "," + (r * Math.sin(a)).toFixed(2);
    }
    return p + "Z";
  }

  /* ====================== VISIBILITÉ / FILTRES ====================== */
  function nodePasses(n) {
    if (n.isolated && !state.search) return false;
    if (!state.families[n.family]) return false;
    if (n.severity < state.sevMin) return false;
    if (n.intergroup_proximity < state.proxMin) return false;
    if (state.search && !n.label.toLowerCase().includes(state.search.toLowerCase())) return false;
    return true;
  }
  function edgePasses(e) {
    if (!state.evidence[e.evidence]) return false;
    if (!state.showUnsourced && isUnsourced(e)) return false;
    const s = typeof e.source === "object" ? e.source : nodeById[e.source];
    const t = typeof e.target === "object" ? e.target : nodeById[e.target];
    if (!nodePasses(s) || !nodePasses(t)) return false;
    return true;
  }
  // atténuation "risques documentés" : faible gravité = dimmé
  function riskDim(n) { return state.mode === "risk" && n.severity < 36; }

  function applyVisibility() {
    nodeSel.style("display", d => nodePasses(d) ? null : "none")
      .style("opacity", d => {
        if (state.selectedNode && d.id !== state.selectedNode.id && !isNeighbor(d.id)) return 0.22;
        return riskDim(d) ? 0.38 : 1;
      });
    labelSel.style("opacity", d => {
      if (!visibleLabelIds.has(d.id)) return 0;
      if (riskDim(d)) return 0.56;
      if (state.selectedNode) return (d.id === state.selectedNode.id || isNeighbor(d.id)) ? 1 : 0.18;
      return 1;
    });

    linkSel.style("display", d => edgePasses(d) ? null : "none")
      .attr("stroke", d => isUnsourced(d) ? "url(#hatch)" : edgeColor(d))
      .attr("stroke-opacity", d => {
        let base = isUnsourced(d) ? 0.5 : (d.evidence === "C" ? 0.45 : 0.8);
        if (state.mode === "risk" && (isUnsourced(d) || d.evidence === "C")) base *= 0.45;
        if (state.selectedNode) base = (isIncident(d, state.selectedNode.id)) ? Math.max(base, 0.9) : 0.08;
        if (state.selectedEdge && d === state.selectedEdge) base = 1;
        return base;
      })
      .attr("stroke-width", d => {
        let w = isUnsourced(d) ? 1.2 : 1 + (d.weight || 2) * 0.7;
        if (d.evidence === "C") w *= 0.8;
        if (state.selectedEdge === d) w += 1.5;
        return w;
      })
      .attr("stroke-dasharray", d => (d.evidence === "C" ? "5 4" : (isUnsourced(d) ? "1 0" : null)));

    linkLabelSel.style("display", d => (state.edgeLabels && edgePasses(d)) ? null : "none");
    updateLabelDeclutter();
  }

  function labelPriority(d) {
    let p = d.severity + d.intergroup_proximity * 0.34;
    if (d.family === "inter") p += 28;
    if (d.family === "event" || d.family === "auto") p += 12;
    if (state.mode === "risk" && d.severity < 36) p -= 24;
    if (state.selectedNode && (d.id === state.selectedNode.id || isNeighbor(d.id))) p += 120;
    if (state.hoveredNode && d.id === state.hoveredNode.id) p += 140;
    if (state.search && d.label.toLowerCase().includes(state.search.toLowerCase())) p += 90;
    return p;
  }

  function labelCandidate(d) {
    if (!nodePasses(d)) return false;
    if (state.selectedNode) return d.id === state.selectedNode.id || isNeighbor(d.id);
    if (state.hoveredNode) return d.id === state.hoveredNode.id;
    if (state.search) return true;
    // Vue générale : garder les repères forts, cacher les libellés faibles pour éviter l'amalgame visuel.
    return d.severity >= 62 || d.intergroup_proximity >= 78 || d.family === "inter";
  }

  function updateLabelDeclutter() {
    visibleLabelIds.clear();
    const boxes = [];
    const ordered = nodes
      .filter(labelCandidate)
      .sort((a, b) => labelPriority(b) - labelPriority(a));

    ordered.forEach(d => {
      const dy = sevScale(d.severity) + ringScale(d.intergroup_proximity) * 0.6 + 13;
      const w = Math.min(185, Math.max(50, String(d.label).length * 6.6));
      const h = 15;
      const box = {
        x1: (d.x || 0) - w / 2 - 4,
        x2: (d.x || 0) + w / 2 + 4,
        y1: (d.y || 0) + dy - h,
        y2: (d.y || 0) + dy + 4
      };
      const overlaps = boxes.some(b => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2));
      if (!overlaps || (state.selectedNode && d.id === state.selectedNode.id) || (state.hoveredNode && d.id === state.hoveredNode.id)) {
        visibleLabelIds.add(d.id);
        boxes.push(box);
      }
    });
    labelSel
      .style("display", d => nodePasses(d) ? null : "none")
      .style("opacity", d => visibleLabelIds.has(d.id) ? (riskDim(d) ? 0.56 : 1) : 0);
  }
  function edgeColor(d) {
    const t = typeof d.target === "object" ? d.target : nodeById[d.target];
    if (t && t.family === "inter") return "#2fd0d6";   // passerelle vers intergroupe = cyan
    if (d.evidence === "A") return "#cdbf9a";
    return "#8f8870";
  }
  function isIncident(e, id) {
    const s = typeof e.source === "object" ? e.source.id : e.source;
    const t = typeof e.target === "object" ? e.target.id : e.target;
    return s === id || t === id;
  }
  let neighborSet = new Set();
  function isNeighbor(id) { return neighborSet.has(id); }
  function computeNeighbors(id) {
    neighborSet = new Set([id]);
    links.forEach(e => {
      const s = typeof e.source === "object" ? e.source.id : e.source;
      const t = typeof e.target === "object" ? e.target.id : e.target;
      if (s === id) neighborSet.add(t);
      if (t === id) neighborSet.add(s);
    });
  }

  /* ====================== TOOLTIPS ====================== */
  const tip = document.getElementById("tooltip");
  function showNodeTooltip(ev, d) {
    state.hoveredNode = d;
    updateLabelDeclutter();
    tip.innerHTML = `<div class="tt-title">${esc(d.label)}</div>`
      + `<div class="tt-row">${esc(d.kind)} · ${esc(d.bloc)}</div>`
      + `<div class="tt-row">Gravité ${d.severity} · Proximité ${d.intergroup_proximity}</div>`
      + (d.source_ids.length ? `<div class="tt-row">${d.source_ids.length} source(s)</div>` : `<div class="tt-row" style="color:#ffe27a">non sourcé dans ce corpus</div>`);
    tip.classList.add("show"); moveTooltip(ev);
  }
  function showEdgeTooltip(ev, d) {
    const s = typeof d.source === "object" ? d.source : nodeById[d.source];
    const t = typeof d.target === "object" ? d.target : nodeById[d.target];
    tip.innerHTML = `<div class="tt-title">${esc(s.label)} → ${esc(t.label)}</div>`
      + `<div class="tt-row">${esc(d.type)}</div>`
      + `<div class="tt-row">Preuve ${d.evidence}${isUnsourced(d) ? " · inférence de cartographie" : ""}</div>`;
    tip.classList.add("show"); moveTooltip(ev);
  }
  function moveTooltip(ev) {
    const pad = 14;
    let x = ev.clientX + pad, y = ev.clientY + pad;
    if (x + 290 > window.innerWidth) x = ev.clientX - 290;
    if (y + 90 > window.innerHeight) y = ev.clientY - 90;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  function hideTooltip() { state.hoveredNode = null; updateLabelDeclutter(); tip.classList.remove("show"); }

  /* ====================== FICHE DÉTAIL ====================== */
  const detail = document.getElementById("detail");
  function renderDetailEmpty() {
    computeNeighbors(null); neighborSet = new Set();
    detail.innerHTML = `<div class="detail-empty">Cliquez sur un nœud pour afficher sa fiche : famille, indices, interprétation, avertissements et sources cliquables.<br><br>Survolez ou cliquez un lien pour voir son type, son niveau de preuve et ses sources.<br><br><span style="color:var(--alert-2)">Rappel : les indices sont analytiques. Proximité ≠ culpabilité ; indice de gravité ≠ qualification pénale.</span></div>`;
  }
  function sevBand(v) {
    if (v <= 15) return DATA.metadata.severity_index["0-15"];
    if (v <= 35) return DATA.metadata.severity_index["16-35"];
    if (v <= 60) return DATA.metadata.severity_index["36-60"];
    if (v <= 80) return DATA.metadata.severity_index["61-80"];
    return DATA.metadata.severity_index["81-100"];
  }
  function proxBand(v) {
    if (v <= 20) return DATA.metadata.intergroup_proximity["0-20"];
    if (v <= 45) return DATA.metadata.intergroup_proximity["21-45"];
    if (v <= 70) return DATA.metadata.intergroup_proximity["46-70"];
    return DATA.metadata.intergroup_proximity["71-100"];
  }
  function interpretation(d) {
    // interprétation prudente générée à partir des indices
    let lines = [];
    if (d.family === "inter") lines.push("Nœud passerelle / intergroupe : il agrège des organisations distinctes. Sa présence n'implique pas que ses membres partagent les mêmes pratiques.");
    if (d.severity <= 15) lines.push("Gravité très faible : aucun fait violent propre documenté dans ce corpus. Acteur relevant d'une activité politique/syndicale/associative légale.");
    else if (d.severity <= 35) lines.push("Gravité modérée : participation ou soutien à des mobilisations conflictuelles, sans décision de violence propre retenue.");
    else if (d.severity <= 60) lines.push("Gravité intermédiaire : désobéissance, dégradations de biens ou controverses administratives documentées.");
    else if (d.severity <= 80) lines.push("Gravité élevée : dossiers lourds, préparation d'actions ou association à des violences récurrentes selon les sources citées.");
    else lines.push("Gravité maximale dans ce corpus : condamnations, dissolution confirmée ou tactique directement liée à des violences graves/récurrentes.");
    if (d.kind === "procédure en cours" || d.kind === "dossier judiciaire") lines.push("Procédure / dossier judiciaire : la présomption d'innocence s'applique ; aucune conclusion de culpabilité ne doit être tirée de ce nœud.");
    if (d.kind === "tactique") lines.push("Il s'agit d'un répertoire d'action (tactique), non d'une organisation : la proximité d'autres nœuds renvoie à un répertoire partagé, pas à une affiliation.");
    return lines;
  }
  function selectNode(d) {
    state.selectedNode = d; state.selectedEdge = null; computeNeighbors(d.id);
    const fam = FAMILIES[d.family];
    const proc = (d.kind === "procédure en cours" || d.kind === "dossier judiciaire" || d.bloc.includes("antiterrorisme"));
    let html = `<div class="detail">`;
    html += `<span class="badge" style="border-color:${fam.color};color:${fam.color}">■ ${esc(fam.label)}</span>`;
    if (d.severity <= 15) html += `<span class="badge low">Faible gravité</span>`;
    if (proc) html += `<span class="badge warn">⚠ Présomption d'innocence</span>`;
    html += `<h2>${esc(d.label)}</h2>`;
    html += `<div class="kind-line">${esc(d.kind)} — ${esc(d.bloc)}</div>`;

    html += `<div class="meta-grid">`;
    html += `<div class="meta-card"><div class="k">Indice de gravité</div><div class="v">${d.severity}<span style="font-size:12px;color:var(--ink-faint)">/100</span></div><div class="gauge sev"><span style="width:${d.severity}%"></span></div><div class="scale">${esc(sevBand(d.severity))}</div></div>`;
    html += `<div class="meta-card"><div class="k">Proximité intergroupes</div><div class="v">${d.intergroup_proximity}<span style="font-size:12px;color:var(--ink-faint)">/100</span></div><div class="gauge prox"><span style="width:${d.intergroup_proximity}%"></span></div><div class="scale">${esc(proxBand(d.intergroup_proximity))}</div></div>`;
    html += `</div>`;

    html += `<div class="detail-section"><h3>Interprétation analytique</h3>`;
    interpretation(d).forEach(l => html += `<p>${esc(l)}</p>`);
    html += `<p style="color:var(--alert-2);font-size:11px">Indice de gravité ≠ qualification pénale · proximité ≠ culpabilité.</p></div>`;

    // liens incidents
    const inc = links.filter(e => isIncident(e, d.id));
    if (inc.length) {
      html += `<div class="detail-section"><h3>Liens (${inc.length})</h3>`;
      inc.forEach(e => {
        const s = typeof e.source === "object" ? e.source : nodeById[e.source];
        const t = typeof e.target === "object" ? e.target : nodeById[e.target];
        const other = s.id === d.id ? t : s;
        const evClass = e.evidence === "A" ? "ev-a" : e.evidence === "B" ? "ev-b" : "ev-c";
        html += `<p style="margin-bottom:8px">→ <strong style="color:var(--ink)">${esc(other.label)}</strong><br>`
          + `<span style="font-size:11px;color:var(--ink-faint)">${esc(e.type)}</span><br>`
          + `<span class="badge ${evClass}">Preuve ${e.evidence}</span>`
          + (isUnsourced(e) ? `<span class="badge heur">inférence de cartographie / non sourcé</span>` : "")
          + `</p>`;
      });
      html += `</div>`;
    }

    // sources
    html += `<div class="detail-section"><h3>Sources</h3>`;
    if (d.source_ids.length) {
      html += `<ul class="src-list">`;
      d.source_ids.forEach(sid => {
        const s = SOURCES[sid];
        if (s) html += `<li><a href="${s.url}" target="_blank" rel="noopener noreferrer">${esc(s.label)}</a><span class="src-host">${esc(hostOf(s.url))}</span></li>`;
      });
      html += `</ul>`;
    } else {
      html += `<p><span class="badge heur">non sourcé dans ce corpus</span></p><p style="font-size:11px;color:var(--ink-faint)">Ce nœud n'a pas de source attachée dans ce corpus : son positionnement relève d'une inférence de cartographie.</p>`;
    }
    html += `</div></div>`;
    detail.innerHTML = html;
    applyVisibility();
  }
  function selectEdge(e) {
    state.selectedEdge = e; state.selectedNode = null; neighborSet = new Set();
    const s = typeof e.source === "object" ? e.source : nodeById[e.source];
    const t = typeof e.target === "object" ? e.target : nodeById[e.target];
    const evClass = e.evidence === "A" ? "ev-a" : e.evidence === "B" ? "ev-b" : "ev-c";
    let html = `<div class="detail"><div class="edge-detail">`;
    html += `<div class="ed-route">${esc(s.label)} → ${esc(t.label)}</div>`;
    html += `<p style="font-size:12px;color:var(--ink)">${esc(e.type)}</p>`;
    html += `<span class="badge ${evClass}">Niveau de preuve ${e.evidence}</span>`;
    html += `<span class="badge" style="border-color:var(--border-2);color:var(--ink-dim)">force ${e.weight}</span>`;
    if (isUnsourced(e)) html += `<span class="badge heur">inférence de cartographie / non sourcé</span>`;
    html += `</div>`;
    if (e.evidence === "C") html += `<div class="detail-section"><p style="color:var(--alert-2)">Lien de niveau C : proximité de répertoire / de champ, <strong>non</strong> affiliation organisationnelle prouvée. Ne pas en déduire une responsabilité.</p></div>`;
    html += `<div class="detail-section"><h3>Sources du lien</h3>`;
    if (e.source_ids && e.source_ids.length) {
      html += `<ul class="src-list">`;
      e.source_ids.forEach(sid => { const sr = SOURCES[sid]; if (sr) html += `<li><a href="${sr.url}" target="_blank" rel="noopener noreferrer">${esc(sr.label)}</a><span class="src-host">${esc(hostOf(sr.url))}</span></li>`; });
      html += `</ul>`;
    } else html += `<p><span class="badge heur">non sourcé dans ce corpus</span></p>`;
    html += `</div></div>`;
    detail.innerHTML = html;
    applyVisibility();
  }

  /* ====================== CONTROLES UI ====================== */
  const isolatesList = document.getElementById("isolates-list");
  if (isolatesList) {
    nodes.filter(n => n.isolated).forEach(n => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "isolate-btn";
      btn.textContent = n.label;
      btn.setAttribute("aria-label", `${n.label}, nœud contextuel sans lien documenté dans ce corpus`);
      btn.addEventListener("click", () => selectNode(n));
      isolatesList.appendChild(btn);
    });
  }

  /* ====================== CONTROLES UI ====================== */
  // familles toggles
  const kindToggles = document.getElementById("kind-toggles");
  Object.entries(FAMILIES).forEach(([key, f]) => {
    if (key === "other" && !nodes.some(n => n.family === "other")) return;
    const count = nodes.filter(n => n.family === key).length;
    const id = "fam-" + key;
    const row = document.createElement("label");
    row.className = "chk";
    row.innerHTML = `<input type="checkbox" id="${id}" checked aria-label="${f.label}">`
      + `<span class="swatch" style="background:${f.color}"></span>`
      + `<span>${f.label}</span><span class="count">${count}</span>`;
    kindToggles.appendChild(row);
    row.querySelector("input").addEventListener("change", (e) => { state.families[key] = e.target.checked; applyVisibility(); });
  });

  document.getElementById("sev-min").addEventListener("input", e => { state.sevMin = +e.target.value; document.getElementById("sev-val").textContent = e.target.value; applyVisibility(); });
  document.getElementById("prox-min").addEventListener("input", e => { state.proxMin = +e.target.value; document.getElementById("prox-val").textContent = e.target.value; applyVisibility(); });
  document.getElementById("search").addEventListener("input", e => { state.search = e.target.value; applyVisibility(); });
  document.getElementById("toggle-edge-labels").addEventListener("change", e => { state.edgeLabels = e.target.checked; applyVisibility(); });
  document.getElementById("toggle-unsourced").addEventListener("change", e => { state.showUnsourced = e.target.checked; applyVisibility(); });

  ["A", "B", "C"].forEach(lv => {
    document.getElementById("ev-" + lv).addEventListener("click", function () {
      state.evidence[lv] = !state.evidence[lv];
      this.setAttribute("aria-pressed", String(state.evidence[lv]));
      applyVisibility();
    });
  });

  document.getElementById("reset-filters").addEventListener("click", () => {
    state.sevMin = 0; state.proxMin = 0; state.search = ""; state.edgeLabels = false; state.showUnsourced = true;
    state.evidence = { A: true, B: true, C: true };
    Object.keys(FAMILIES).forEach(k => state.families[k] = true);
    document.getElementById("sev-min").value = 0; document.getElementById("sev-val").textContent = "0";
    document.getElementById("prox-min").value = 0; document.getElementById("prox-val").textContent = "0";
    document.getElementById("search").value = "";
    document.getElementById("toggle-edge-labels").checked = false;
    document.getElementById("toggle-unsourced").checked = true;
    ["A", "B", "C"].forEach(lv => document.getElementById("ev-" + lv).setAttribute("aria-pressed", "true"));
    kindToggles.querySelectorAll("input").forEach(i => i.checked = true);
    applyVisibility();
  });

  // modes
  function setMode(m) {
    state.mode = m;
    document.getElementById("mode-eco").setAttribute("aria-pressed", String(m === "eco"));
    document.getElementById("mode-risk").setAttribute("aria-pressed", String(m === "risk"));
    document.getElementById("mode-readout").textContent = m === "eco"
      ? "Mode : écosystème (intégralité du champ)"
      : "Mode : risques documentés (faible gravité & liens non sourcés atténués)";
    applyVisibility();
  }
  document.getElementById("mode-eco").addEventListener("click", () => setMode("eco"));
  document.getElementById("mode-risk").addEventListener("click", () => setMode("risk"));

  // zoom controls
  document.getElementById("zoom-in").addEventListener("click", () => svg.transition().call(zoom.scaleBy, 1.4));
  document.getElementById("zoom-out").addEventListener("click", () => svg.transition().call(zoom.scaleBy, 0.7));
  document.getElementById("zoom-reset").addEventListener("click", fitView);

  function fitView() {
    const pad = 60;
    const fitNodes = nodes.filter(n => nodePasses(n) && !n.isolated);
    const ref = fitNodes.length ? fitNodes : nodes.filter(n => nodePasses(n));
    const xs = ref.map(n => n.x), ys = ref.map(n => n.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const w = maxX - minX || 1, h = maxY - minY || 1;
    const k = Math.min(2, 0.9 / Math.max(w / (W - pad * 2), h / (H - pad * 2)));
    const tx = W / 2 - k * (minX + maxX) / 2, ty = H / 2 - k * (minY + maxY) / 2;
    svg.transition().duration(450).call(zoom.transform, d3.zoomIdentity.translate(tx, ty).scale(k));
  }

  /* ====================== MODAL MÉTHODE ====================== */
  const modal = document.getElementById("method-modal");
  function fillMethod() {
    document.getElementById("method-scope").textContent = `${DATA.metadata.title} — ${DATA.metadata.scope} (version ${DATA.metadata.version}).`;
    document.getElementById("method-note").textContent = DATA.metadata.method_note;
    const sevT = document.getElementById("sev-table");
    sevT.innerHTML = Object.entries(DATA.metadata.severity_index).map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join("");
    const proxT = document.getElementById("prox-table");
    proxT.innerHTML = Object.entries(DATA.metadata.intergroup_proximity).map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join("");
    document.getElementById("method-sources").innerHTML = DATA.sources.map(s => `<li><a href="${s.url}" target="_blank" rel="noopener noreferrer">${esc(s.label)}</a><span class="src-host">${esc(hostOf(s.url))}</span></li>`).join("");
  }
  function openModal() { fillMethod(); modal.classList.add("show"); document.getElementById("close-method").focus(); }
  function closeModal() { modal.classList.remove("show"); }
  document.getElementById("open-method").addEventListener("click", openModal);
  document.getElementById("close-method").addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

  /* ====================== EXPORTS ====================== */
  document.getElementById("export-json").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(DATA, null, 2)], { type: "application/json" });
    triggerDownload(URL.createObjectURL(blob), "gauche-ecosysteme-intergroupes-v1.json");
  });
  document.getElementById("export-svg").addEventListener("click", () => {
    triggerDownload(URL.createObjectURL(new Blob([serializeSVG()], { type: "image/svg+xml" })), "cartographie-gauche.svg");
  });
  document.getElementById("export-png").addEventListener("click", () => {
    const svgStr = serializeSVG();
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svgStr], { type: "image/svg+xml" }));
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement("canvas");
      canvas.width = W * scale; canvas.height = H * scale;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#0a0a08"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale); ctx.drawImage(img, 0, 0, W, H);
      canvas.toBlob(b => { triggerDownload(URL.createObjectURL(b), "cartographie-gauche.png"); URL.revokeObjectURL(url); });
    };
    img.onerror = () => alert("Export PNG indisponible dans ce contexte. Utilisez l'export SVG.");
    img.src = url;
  });
  function serializeSVG() {
    const clone = svgEl.cloneNode(true);
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", W); clone.setAttribute("height", H);
    const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    bg.setAttribute("width", W); bg.setAttribute("height", H); bg.setAttribute("fill", "#0a0a08");
    clone.insertBefore(bg, clone.firstChild);
    // styles inline minimaux pour labels
    clone.querySelectorAll(".node-label").forEach(t => { t.setAttribute("fill", "#f2ead6"); t.setAttribute("font-family", "monospace"); t.setAttribute("font-size", "10"); });
    clone.querySelectorAll(".edge-label").forEach(t => { t.setAttribute("fill", "#b7af9a"); t.setAttribute("font-family", "monospace"); t.setAttribute("font-size", "9"); });
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
  }
  function triggerDownload(href, name) {
    const a = document.createElement("a"); a.href = href; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }

  /* ====================== UTILS ====================== */
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }

  /* ---- resize ---- */
  function resize() {
    W = svgEl.clientWidth || 800; H = svgEl.clientHeight || 600;
    sim.force("center", d3.forceCenter(W / 2, H / 2));
    sim.force("x", d3.forceX(W / 2).strength(0.025));
    sim.force("y", d3.forceY(H / 2).strength(0.025));
    sim.alpha(0.3).restart();
  }
  window.addEventListener("resize", () => { clearTimeout(window.__rt); window.__rt = setTimeout(resize, 200); });

  /* ---- init ---- */
  applyVisibility();
  setMode("eco");
  sim.on("end", () => {}); // laisse tourner
  setTimeout(fitView, 1400);
})();
