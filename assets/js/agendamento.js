(function () {
  const { db } = window;
  const U = window.U;
  let ctx = null, turmas = [], unidadeId = null;
  const form = document.getElementById("form-agendamento");
  const selUnidade = document.getElementById("unidade");
  const selTurma = document.getElementById("turma");
  const selHorario = document.getElementById("horario");

  async function init() {
    ctx = await window.Auth.getContexto();
    if (!ctx) { window.location.href = "login.html"; return; }
    if (!ctx.adminGeral && !ctx.aprovados.length) {
      U.toast("Sua conta está aguardando aprovação do administrador da unidade.", "info", 8000);
      form.querySelectorAll("input,select,textarea,button").forEach((e) => (e.disabled = true));
      document.getElementById("meus-agendamentos").innerHTML =
        "<p class='empty'>Aguardando aprovação do administrador da unidade.</p>";
      return;
    }
    const unidades = ctx.adminGeral ? await window.Auth.listarUnidades()
      : ctx.aprovados.map((v) => v.unidade).filter(Boolean);
    selUnidade.innerHTML = unidades.map((u) =>
      `<option value="${u.id}">${U.escapeHtml(u.sigla)} — ${U.escapeHtml(u.nome)}</option>`).join("");
    unidadeId = window.Auth.unidadeAtualId(ctx) || unidades[0]?.id;
    if (unidadeId) { selUnidade.value = unidadeId; window.Auth.setUnidadeAtual(unidadeId); }
    selUnidade.addEventListener("change", async () => {
      unidadeId = selUnidade.value; window.Auth.setUnidadeAtual(unidadeId);
      await carregarTurmas(); await carregarMeus();
    });
    const params = new URLSearchParams(location.search);
    if (params.get("data")) document.getElementById("data").value = params.get("data");
    await carregarTurmas();
    await carregarMeus();
  }
  async function carregarTurmas() {
    turmas = await window.Horarios.listarTurmas(unidadeId);
    selTurma.innerHTML = "<option value=''>Selecione a turma...</option>" + turmas.map((t) =>
      `<option value="${t.id}">${U.escapeHtml(t.nome)}</option>`).join("");
    selHorario.innerHTML = "<option value=''>Selecione a turma primeiro...</option>";
    selHorario.disabled = true;
  }
  selTurma.addEventListener("change", async () => {
    const turma = turmas.find((t) => t.id === selTurma.value);
    if (!turma) { selHorario.disabled = true; return; }
    const data = document.getElementById("data").value;
    const diaSemana = data && new Date(data + "T00:00:00").getDay() === 5 ? "sexta" : "padrao";
    const horarios = await window.Horarios.listarPorSegmento(turma.segmento, turma.turno, diaSemana, unidadeId);
    selHorario.innerHTML = "<option value=''>Selecione o horário...</option>" + horarios.map((h) =>
      `<option value="${h.id}" data-periodo="${U.escapeHtml(h.turno || turma.turno || "")}">${U.escapeHtml(h.rotulo)} (${String(h.hora_inicio).slice(0,5)} – ${String(h.hora_fim).slice(0,5)})</option>`).join("");
    selHorario.disabled = false;
  });
  document.getElementById("data").addEventListener("change", () => {
    if (selTurma.value) selTurma.dispatchEvent(new Event("change"));
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = document.getElementById("data").value;
    const turma = turmas.find((t) => t.id === selTurma.value);
    const horarioId = selHorario.value;
    if (!data || !turma || !horarioId) return U.toast("Preencha data, turma e horário.", "error");
    const eventos = await window.Horarios.eventosDoDia(data, unidadeId);
    if (eventos.length) return U.toast(`Data bloqueada: ${eventos[0].titulo}`, "error", 7000);
    const periodo = selHorario.selectedOptions[0]?.dataset.periodo || turma.turno || "manha";
    const payload = {
      usuario_id: ctx.session.user.id, unidade_id: unidadeId,
      professor_nome: ctx.perfil?.nome || ctx.session.user.email,
      data, periodo, turma_id: turma.id, horario_id: horarioId,
      sala: document.getElementById("sala").value.trim() || null,
      observacoes: document.getElementById("observacoes").value.trim() || null,
      quantidade: 1, status: "aprovado",
    };
    let { error } = await db.from("agendamentos").insert(payload);
    if (error && /Antecedência|já existe agendamento/i.test(error.message)) {
      if (confirm(error.message + "\n\nEnviar como solicitação pendente para o admin da unidade aprovar?")) {
        ({ error } = await db.from("agendamentos").insert({ ...payload, status: "pendente" }));
      } else return;
    }
    if (error) return U.toast(error.message, "error", 7000);
    U.toast("Agendamento registrado!", "success");
    form.reset(); selUnidade.value = unidadeId;
    await carregarTurmas(); await carregarMeus();
  });
  async function carregarMeus() {
    const host = document.getElementById("meus-agendamentos");
    const { data, error } = await db.from("agendamentos")
      .select("*, turma:turmas(nome), horario:horarios_aula(rotulo,hora_inicio,hora_fim), unidade:unidades(sigla)")
      .eq("usuario_id", ctx.session.user.id).order("data", { ascending: false }).limit(50);
    if (error) { host.innerHTML = `<p class='empty'>${U.escapeHtml(error.message)}</p>`; return; }
    host.innerHTML = (data || []).length ? data.map((a) => `
      <div class="list-item"><div class="grow">
        <div class="title">${U.formatDate(a.data)} · ${U.escapeHtml(a.horario?.rotulo || "")} · ${U.escapeHtml(a.turma?.nome || "")} (${U.escapeHtml(a.unidade?.sigla || "")})</div>
        <div class="meta">${a.status === "aprovado" ? "Confirmado" : a.status === "pendente" ? "Aguardando aprovação" : "Cancelado"}${a.sala ? " · Sala: " + U.escapeHtml(a.sala) : ""}</div>
      </div>
      ${a.status !== "cancelado" ? `<button class="btn btn-ghost btn-sm" data-cancelar="${a.id}">Cancelar</button>` : ""}
      </div>`).join("") : "<p class='empty'>Nenhum agendamento ainda.</p>";
    host.querySelectorAll("[data-cancelar]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("Cancelar este agendamento?")) return;
        const { error } = await db.from("agendamentos").update({ status: "cancelado" }).eq("id", btn.dataset.cancelar);
        if (error) return U.toast(error.message, "error");
        await carregarMeus();
      }));
  }
  init();
})();
