const storageKey = "montek-manutencao-v1";
const todayISO = () => new Date().toISOString().slice(0, 10);
const uid = () => globalThis.crypto?.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random());
const money = value => Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dateBR = value => value ? new Date(`${value}T00:00:00`).toLocaleDateString("pt-BR") : "-";

const seed = {
  clientes: [
    { id: uid(), nome: "Paróquia São José", documento: "12.345.678/0001-90", responsavel: "Marcos Almeida", telefone: "(11) 99999-0000", email: "contato@saojose.org", endereco: "Rua Central, 120", cidadeEstado: "Campinas / SP", observacoes: "Cliente demonstrativo para testes." }
  ],
  contratos: [],
  equipamentos: [],
  preventivas: [],
  corretivas: [],
  pagamentos: [],
  usuarios: [
    { id: uid(), nome: "Administrador", email: "admin@montek.local", senha: "admin123", perfil: "Administrador" },
    { id: uid(), nome: "Técnico", email: "tecnico@montek.local", senha: "tecnico123", perfil: "Técnico" },
    { id: uid(), nome: "Cliente Leitura", email: "cliente@montek.local", senha: "cliente123", perfil: "Cliente" }
  ]
};

let db = load();
let signatureData = "";
let installPromptEvent = null;

function load() {
  const saved = localStorage.getItem(storageKey);
  const data = saved ? JSON.parse(saved) : structuredClone(seed);
  if (!data.usuarios?.length) {
    data.usuarios = structuredClone(seed.usuarios);
  }
  seed.usuarios.forEach(defaultUser => {
    if (!data.usuarios.some(user => user.email === defaultUser.email)) {
      data.usuarios.push(structuredClone(defaultUser));
    }
  });
  return data;
}

function save() {
  localStorage.setItem(storageKey, JSON.stringify(db));
}

function applyLoginState() {
  const logged = sessionStorage.getItem("montek-session") === "ok";
  const user = currentUser();
  const readOnly = isReadOnly();
  document.getElementById("login-screen").classList.toggle("hidden", logged);
  document.body.classList.toggle("read-only", logged && readOnly);
  document.querySelectorAll(".form-panel").forEach(panel => panel.hidden = logged && readOnly);
  document.querySelectorAll("[data-admin-only]").forEach(item => item.hidden = logged && user?.perfil !== "Administrador");
  document.querySelectorAll("[data-write-action]").forEach(item => item.hidden = logged && readOnly);
  if (logged && readOnly && document.getElementById("usuarios").classList.contains("active")) {
    showView("dashboard", true);
  }
  renderAll();
}

function currentUser() {
  const email = sessionStorage.getItem("montek-user-email");
  return db.usuarios.find(user => user.email === email) || null;
}

function isReadOnly() {
  return currentUser()?.perfil === "Cliente";
}

function toast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2200);
}

function getClient(id) { return db.clientes.find(item => item.id === id); }
function getContract(id) { return db.contratos.find(item => item.id === id); }
function getEquipment(id) { return db.equipamentos.find(item => item.id === id); }
function contractClientName(contractId) {
  const contract = getContract(contractId);
  return getClient(contract?.clienteId)?.nome || "-";
}

function formToObject(form) {
  const data = Object.fromEntries(new FormData(form).entries());
  if (form.id === "preventive-form") {
    data.checklist = [...form.querySelectorAll("input[name='checklist']:checked")].map(item => item.value);
  }
  return data;
}

async function filesToDataUrls(input) {
  const files = [...input.files];
  return Promise.all(files.map(file => new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  })));
}

function upsert(collection, data) {
  if (data.id) {
    db[collection] = db[collection].map(item => item.id === data.id ? { ...item, ...data } : item);
  } else {
    db[collection].push({ ...data, id: uid(), criadoEm: todayISO() });
  }
  save();
  renderAll();
}

function removeItem(collection, id) {
  if (!confirm("Deseja remover este registro?")) return;
  db[collection] = db[collection].filter(item => item.id !== id);
  save();
  renderAll();
  toast("Registro removido.");
}

function fillForm(formId, collection, id) {
  const form = document.getElementById(formId);
  const item = db[collection].find(record => record.id === id);
  if (!item) return;
  form.reset();
  Object.entries(item).forEach(([key, value]) => {
    if (key === "checklist") {
      form.querySelectorAll("input[name='checklist']").forEach(input => input.checked = value.includes(input.value));
      return;
    }
    const field = form.elements[key];
    if (field && field.type !== "file") field.value = value;
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function optionList(items, labelFn) {
  const base = `<option value="">Selecione</option>`;
  return base + items.map(item => `<option value="${item.id}">${labelFn(item)}</option>`).join("");
}

function renderSelects() {
  document.querySelectorAll("[data-clients]").forEach(select => select.innerHTML = optionList(db.clientes, item => item.nome));
  document.querySelectorAll("[data-contracts]").forEach(select => select.innerHTML = optionList(db.contratos, item => `${getClient(item.clienteId)?.nome || "Cliente"} - ${item.plano || item.tipo}`));
  document.querySelectorAll("[data-equipments]").forEach(select => select.innerHTML = optionList(db.equipamentos, item => `${getClient(item.clienteId)?.nome || "Cliente"} - ${item.tipo}`));
}

function statusClass(status) {
  if (["Ativo", "Concluída", "Finalizada", "Pago"].includes(status)) return "ok";
  if (["Vencido", "Atrasado", "Alta"].includes(status)) return "danger";
  if (["Suspenso", "Em andamento", "Em atendimento", "Pendente"].includes(status)) return "warn";
  return "";
}

function actionButtons(collection, formId, id) {
  if (isReadOnly()) return `<span class="muted">Somente leitura</span>`;
  return `<div class="row-actions"><button class="mini-button" data-edit="${collection}:${formId}:${id}" title="Editar">✎</button><button class="mini-button delete" data-delete="${collection}:${id}" title="Excluir">×</button></div>`;
}

function filtered(collection) {
  const search = document.querySelector(`[data-search='${collection}']`)?.value.toLowerCase() || "";
  return db[collection].filter(item => JSON.stringify(item).toLowerCase().includes(search));
}

function renderTables() {
  document.getElementById("clients-table").innerHTML = filtered("clientes").map(item => `
    <tr><td>${item.nome}</td><td>${item.responsavel || "-"}</td><td>${item.telefone || "-"}</td><td>${item.cidadeEstado || "-"}</td><td>${actionButtons("clientes", "client-form", item.id)}</td></tr>
  `).join("") || emptyRow(5);

  document.getElementById("contracts-table").innerHTML = filtered("contratos").map(item => `
    <tr><td>${getClient(item.clienteId)?.nome || "-"}</td><td>${item.tipo}</td><td>${item.plano}</td><td>${dateBR(item.vencimento)}</td><td><span class="badge ${statusClass(item.status)}">${item.status}</span></td><td>${actionButtons("contratos", "contract-form", item.id)}</td></tr>
  `).join("") || emptyRow(6);

  document.getElementById("preventive-table").innerHTML = filtered("preventivas").map(item => `
    <tr><td>${getClient(item.clienteId)?.nome || "-"}</td><td>${getEquipment(item.equipamentoId)?.tipo || "-"}</td><td>${dateBR(item.data)}</td><td><span class="badge ${statusClass(item.status)}">${item.status}</span></td><td>${actionButtons("preventivas", "preventive-form", item.id)}</td></tr>
  `).join("") || emptyRow(5);

  document.getElementById("corrective-table").innerHTML = filtered("corretivas").map(item => `
    <tr><td>${getClient(item.clienteId)?.nome || "-"}</td><td>${item.problema || "-"}</td><td><span class="badge ${statusClass(item.urgencia)}">${item.urgencia}</span></td><td><span class="badge ${statusClass(item.status)}">${item.status}</span></td><td>${actionButtons("corretivas", "corrective-form", item.id)}</td></tr>
  `).join("") || emptyRow(5);

  document.getElementById("payments-table").innerHTML = filtered("pagamentos").map(item => `
    <tr><td>${contractClientName(item.contratoId)}</td><td>${item.competencia || "-"}</td><td>${money(item.valor)}</td><td><span class="badge ${statusClass(item.status)}">${item.status}</span></td><td>${actionButtons("pagamentos", "payment-form", item.id)}</td></tr>
  `).join("") || emptyRow(5);

  document.getElementById("users-table").innerHTML = db.usuarios.map(item => `
    <tr><td>${item.nome}</td><td>${item.email || "-"}</td><td>${item.perfil}</td><td>${actionButtons("usuarios", "user-form", item.id)}</td></tr>
  `).join("") || emptyRow(4);
}

function emptyRow(cols) {
  return `<tr><td colspan="${cols}" class="muted">Nenhum registro encontrado.</td></tr>`;
}

function renderEquipment() {
  document.getElementById("equipment-list").innerHTML = filtered("equipamentos").map(item => `
    <article class="record-card">
      <h3>${item.tipo}</h3>
      <p><strong>Cliente:</strong> ${getClient(item.clienteId)?.nome || "-"}</p>
      <p><strong>Modelo:</strong> ${item.modelo || "-"}</p>
      <p><strong>Local:</strong> ${item.local || "-"}</p>
      <p><strong>Quantidade:</strong> ${item.quantidade || 1}</p>
      <div class="thumbs">${(item.fotos || []).map(src => `<img src="${src}" alt="Foto do equipamento">`).join("")}</div>
      ${actionButtons("equipamentos", "equipment-form", item.id)}
    </article>
  `).join("") || `<p class="muted">Nenhum equipamento encontrado.</p>`;
}

function renderDashboard() {
  const activeContracts = db.contratos.filter(item => item.status === "Ativo").length;
  const openMaintenance = db.preventivas.filter(item => item.status !== "Concluída").length + db.corretivas.filter(item => item.status !== "Finalizada").length;
  const pendingPayments = db.pagamentos.filter(item => item.status !== "Pago").reduce((sum, item) => sum + Number(item.valor || 0), 0);
  const equipmentTotal = db.equipamentos.reduce((sum, item) => sum + Number(item.quantidade || 1), 0);

  document.getElementById("metrics").innerHTML = [
    ["Clientes", db.clientes.length],
    ["Contratos ativos", activeContracts],
    ["Manutenções abertas", openMaintenance],
    ["A receber", money(pendingPayments)],
    ["Equipamentos", equipmentTotal]
  ].map(([label, value]) => `<div class="metric"><span>${label}</span><strong>${value}</strong></div>`).join("");

  const limit = new Date();
  limit.setDate(limit.getDate() + 30);
  const expiring = db.contratos.filter(item => item.vencimento && new Date(`${item.vencimento}T00:00:00`) <= limit);
  document.getElementById("expiring-contracts").innerHTML = expiring.map(item => `
    <tr><td>${getClient(item.clienteId)?.nome || "-"}</td><td>${dateBR(item.vencimento)}</td><td><span class="badge ${statusClass(item.status)}">${item.status}</span></td></tr>
  `).join("") || emptyRow(3);

  const schedule = [
    ...db.preventivas.filter(item => item.status !== "Concluída").map(item => ({ tipo: "Preventiva", clienteId: item.clienteId, data: item.data, texto: item.servico, status: item.status })),
    ...db.corretivas.filter(item => item.status !== "Finalizada").map(item => ({ tipo: "Corretiva", clienteId: item.clienteId, data: item.data, texto: item.problema, status: item.status }))
  ].sort((a, b) => (a.data || "").localeCompare(b.data || ""));

  document.getElementById("schedule-list").innerHTML = schedule.map(item => `
    <div class="stack-item"><strong>${item.tipo} - ${getClient(item.clienteId)?.nome || "-"}</strong><span class="muted">${dateBR(item.data)} • ${item.status}</span><p>${item.texto || ""}</p></div>
  `).join("") || `<p class="muted">Nenhuma manutenção aberta.</p>`;
}

function renderReport() {
  const type = document.getElementById("report-type").value;
  const title = document.querySelector(`#report-type option[value='${type}']`).textContent;
  let body = "";

  if (type === "cliente") {
    body = db.clientes.map(client => `
      <div class="report-section"><h4>${client.nome}</h4><p>${client.responsavel || "-"} | ${client.telefone || "-"} | ${client.cidadeEstado || "-"}</p><p>${client.observacoes || ""}</p></div>
    `).join("");
  }
  if (type === "preventiva") body = reportTable(["Cliente", "Equipamento", "Data", "Status"], db.preventivas.map(item => [getClient(item.clienteId)?.nome || "-", getEquipment(item.equipamentoId)?.tipo || "-", dateBR(item.data), item.status]));
  if (type === "corretiva") body = reportTable(["Cliente", "Problema", "Urgência", "Status"], db.corretivas.map(item => [getClient(item.clienteId)?.nome || "-", item.problema || "-", item.urgencia, item.status]));
  if (type === "equipamento") body = reportTable(["Cliente", "Equipamento", "Modelo", "Local"], db.equipamentos.map(item => [getClient(item.clienteId)?.nome || "-", item.tipo, item.modelo || "-", item.local || "-"]));
  if (type === "ativos") body = reportTable(["Cliente", "Plano", "Valor", "Vencimento"], db.contratos.filter(item => item.status === "Ativo").map(item => [getClient(item.clienteId)?.nome || "-", item.plano, money(item.valor), dateBR(item.vencimento)]));
  if (type === "vencendo") {
    const limit = new Date();
    limit.setDate(limit.getDate() + 30);
    body = reportTable(["Cliente", "Tipo", "Plano", "Vencimento"], db.contratos.filter(item => item.vencimento && new Date(`${item.vencimento}T00:00:00`) <= limit).map(item => [getClient(item.clienteId)?.nome || "-", item.tipo, item.plano, dateBR(item.vencimento)]));
  }
  if (type === "financeiro") {
    const total = db.pagamentos.reduce((sum, item) => sum + Number(item.valor || 0), 0);
    const paid = db.pagamentos.filter(item => item.status === "Pago").reduce((sum, item) => sum + Number(item.valor || 0), 0);
    body = `<p><strong>Total lançado:</strong> ${money(total)}</p><p><strong>Total pago:</strong> ${money(paid)}</p>` + reportTable(["Cliente", "Competência", "Valor", "Status"], db.pagamentos.map(item => [contractClientName(item.contratoId), item.competencia || "-", money(item.valor), item.status]));
  }

  document.getElementById("report-output").innerHTML = `<h3>${title}</h3><p class="muted">Montek Manutenção • Gerado em ${new Date().toLocaleDateString("pt-BR")}</p>${body || "<p>Nenhum dado disponível.</p>"}`;
}

function reportTable(headers, rows) {
  if (!rows.length) return "<p>Nenhum dado disponível.</p>";
  return `<div class="table-wrap"><table><thead><tr>${headers.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(col => `<td>${col}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function renderAll() {
  renderSelects();
  renderTables();
  renderEquipment();
  renderDashboard();
  renderReport();
}

function setupForms() {
  document.getElementById("login-form").addEventListener("submit", event => {
    event.preventDefault();
    const data = formToObject(event.target);
    const user = db.usuarios.find(item => item.email === data.email && item.senha === data.senha);
    if (!user) {
      toast("E-mail ou senha inválidos.");
      return;
    }
    sessionStorage.setItem("montek-session", "ok");
    sessionStorage.setItem("montek-user-email", user.email);
    applyLoginState();
    toast(`Bem-vindo, ${user.nome}.`);
  });

  document.getElementById("client-form").addEventListener("submit", event => {
    event.preventDefault();
    upsert("clientes", formToObject(event.target));
    event.target.reset();
    toast("Cliente salvo.");
  });

  document.getElementById("contract-form").addEventListener("submit", event => {
    event.preventDefault();
    upsert("contratos", formToObject(event.target));
    event.target.reset();
    toast("Contrato salvo.");
  });

  document.getElementById("equipment-form").addEventListener("submit", async event => {
    event.preventDefault();
    const data = formToObject(event.target);
    const existing = db.equipamentos.find(item => item.id === data.id);
    data.fotos = event.target.fotos.files.length ? await filesToDataUrls(event.target.fotos) : existing?.fotos || [];
    upsert("equipamentos", data);
    event.target.reset();
    toast("Equipamento salvo.");
  });

  document.getElementById("preventive-form").addEventListener("submit", event => {
    event.preventDefault();
    upsert("preventivas", formToObject(event.target));
    event.target.reset();
    toast("Preventiva salva.");
  });

  document.getElementById("corrective-form").addEventListener("submit", event => {
    event.preventDefault();
    upsert("corretivas", formToObject(event.target));
    event.target.reset();
    toast("Corretiva salva.");
  });

  document.getElementById("payment-form").addEventListener("submit", event => {
    event.preventDefault();
    upsert("pagamentos", formToObject(event.target));
    event.target.reset();
    toast("Pagamento salvo.");
  });

  document.getElementById("user-form").addEventListener("submit", event => {
    event.preventDefault();
    const data = formToObject(event.target);
    data.assinatura = signatureData;
    upsert("usuarios", data);
    event.target.reset();
    clearSignature();
    toast("Usuário salvo.");
  });
}

function setupNavigation() {
  document.querySelectorAll(".nav-item").forEach(button => {
    button.addEventListener("click", () => {
      showView(button.dataset.view, true);
    });
  });
  const startView = location.hash.replace("#", "");
  if (document.getElementById(startView)) {
    showView(startView, false);
  }
}

function showView(viewId, updateHash) {
  const button = document.querySelector(`.nav-item[data-view='${viewId}']`);
  const view = document.getElementById(viewId);
  if (!button || !view) return;
  document.querySelectorAll(".nav-item, .view").forEach(item => item.classList.remove("active"));
  button.classList.add("active");
  view.classList.add("active");
  document.getElementById("page-title").textContent = button.textContent;
  if (updateHash) history.replaceState(null, "", `#${viewId}`);
}

function setupActions() {
  document.addEventListener("click", event => {
    const edit = event.target.closest("[data-edit]")?.dataset.edit;
    const del = event.target.closest("[data-delete]")?.dataset.delete;
    if (isReadOnly() && (edit || del)) {
      toast("Acesso somente leitura.");
      return;
    }
    if (edit) {
      const [collection, formId, id] = edit.split(":");
      fillForm(formId, collection, id);
    }
    if (del) {
      const [collection, id] = del.split(":");
      removeItem(collection, id);
    }
  });

  document.querySelectorAll("[data-reset]").forEach(button => {
    button.addEventListener("click", () => document.getElementById(button.dataset.reset).reset());
  });
  document.querySelectorAll("[data-search]").forEach(input => input.addEventListener("input", renderAll));
  document.getElementById("generate-report").addEventListener("click", renderReport);
  document.getElementById("print-btn").addEventListener("click", () => {
    document.querySelector("[data-view='relatorios']").click();
    renderReport();
    window.print();
  });
  document.getElementById("backup-btn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `backup-montek-${todayISO()}.json`;
    link.click();
  });
  document.getElementById("restore-input").addEventListener("change", event => {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      db = JSON.parse(reader.result);
      save();
      renderAll();
      toast("Backup restaurado.");
    };
    reader.readAsText(file);
  });
  document.getElementById("logout-btn").addEventListener("click", () => {
    sessionStorage.removeItem("montek-session");
    sessionStorage.removeItem("montek-user-email");
    applyLoginState();
  });
  document.getElementById("install-app-btn").addEventListener("click", async () => {
    if (!installPromptEvent) {
      toast("Abra por um link HTTPS para instalar no celular.");
      return;
    }
    installPromptEvent.prompt();
    await installPromptEvent.userChoice;
    installPromptEvent = null;
    document.getElementById("install-app-btn").hidden = true;
  });
}

function setupSignature() {
  const canvas = document.getElementById("signature-pad");
  const ctx = canvas.getContext("2d");
  let drawing = false;

  function position(event) {
    const rect = canvas.getBoundingClientRect();
    const point = event.touches ? event.touches[0] : event;
    return {
      x: (point.clientX - rect.left) * (canvas.width / rect.width),
      y: (point.clientY - rect.top) * (canvas.height / rect.height)
    };
  }

  function start(event) {
    drawing = true;
    const p = position(event);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    event.preventDefault();
  }

  function move(event) {
    if (!drawing) return;
    const p = position(event);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#17201c";
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    signatureData = canvas.toDataURL("image/png");
    event.preventDefault();
  }

  function end() { drawing = false; }

  canvas.addEventListener("mousedown", start);
  canvas.addEventListener("mousemove", move);
  canvas.addEventListener("mouseup", end);
  canvas.addEventListener("mouseleave", end);
  canvas.addEventListener("touchstart", start);
  canvas.addEventListener("touchmove", move);
  canvas.addEventListener("touchend", end);
  document.getElementById("clear-signature").addEventListener("click", clearSignature);
}

function clearSignature() {
  const canvas = document.getElementById("signature-pad");
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  signatureData = "";
}

setupNavigation();
setupForms();
setupActions();
setupSignature();
applyLoginState();
renderAll();

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      toast("Modo instalável indisponível neste navegador.");
    });
  });
}

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPromptEvent = event;
  document.getElementById("install-app-btn").hidden = false;
});

window.addEventListener("appinstalled", () => {
  installPromptEvent = null;
  document.getElementById("install-app-btn").hidden = true;
  toast("App instalado com sucesso.");
});
