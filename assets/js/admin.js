(function () {
  const { db } = window;
  const U = window.U;
  let ctx = null, unidadeId = null, unidades = [];
  const CARGOS = [["professor","Professor(a)"],["coordenador","Coordenador(a)"],
    ["orientador","Orientador(a)"],["admin_unidade","Admin da unidade"]];
  const cargoLabel = (c) => (CARGOS.find(([v]) => v === c) || [c, c])[1];
  function safeUrl(v) {
    try { const u = new URL(String(v || "").trim(), location.href);
      return u.protocol === "http:" || u.protocol === "https:" ? u.href : ""; }
    catch (e) { return ""; }
  }

  document.querySelectorAll(".admin-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".admin-tab").forEach((t) => t.classList.toggle("active", t === tab));
      document.querySelectorAll(".admin-panel").forEach((p) =>
        (p.hidden = p.id !== "panel-" + tab.dataset.tab));
    });
  });

  (async function init() {
    ctx = await window.Auth.requireAdmin();
    if (!ctx) return;
    document.getElementById("admin-nome").textContent =
      (ctx.perfil?.nome || ctx.session.user.email) + (ctx.adminGeral ? " · admin geral" : "");
    document.getElementById("btn-sair").addEventListener("click", () =>
      window.Auth.logout("../index.html"));
    if (ctx.adminGeral) document.querySelectorAll("[data-so-geral]").forEach((e) => (e.hidden = false));
    unidades = ctx.adminGeral ? await window.Auth.listarUnidades()
      : ctx.aprovados.filter((v) => v.cargo === "admin_unidade").map((v) => v.unidade).filter(Boolean);
    const sel = document.getElementById("sel-unidade-admin");
    sel.innerHTML = unidades.map((u) =>
      `<option value="${u.id}">${U.escapeHtml(u.sigla)} — ${U.escapeHtml(u.nome)}</option>`).join("");
    unidadeId = window.Auth.unidadeAtualId(ctx);
    if (!unidades.some((u) => u.id === unidadeId)) unidadeId = unidades[0]?.id;
    if (unidadeId) { sel.value = unidadeId; window.Auth.setUnidadeAtual(unidadeId); }
    sel.addEventListener("change", () => {
      unidadeId = sel.value; window.Auth.setUnidadeAtual(unidadeId); recarregarTudo();
    });
    await recarregarTudo();
    if (ctx.adminGeral) { await carregarUnidades(); await carregarLayout(); await carregarBanners(); }
  })();

  async function recarregarTudo() {
    await Promise.all([carregarUsuarios(), carregarAgendamentos(), carregarEventos(),
      carregarBloqueio(), carregarHorarios(), carregarTurmas()]);
  }

  /* ---------- Unidades (admin geral) ---------- */
  async function carregarUnidades() {
    const { data } = await db.from("unidades").select("*").order("sigla");
    const host = document.getElementById("lista-unidades");
    host.innerHTML = (data || []).map((u) => `
      <div class="list-item"><div class="grow">
        <div class="title">${U.escapeHtml(u.sigla)} — ${U.escapeHtml(u.nome)} ${u.ativa ? "" : "(inativa)"}</div>
        <div class="meta">${U.escapeHtml(u.cnpj || "")} ${U.escapeHtml(u.endereco || "")}</div>
      </div>
      <button class="btn btn-ghost btn-sm" data-editar-unidade="${u.id}">Editar</button>
      <button class="btn btn-ghost btn-sm" data-excluir-unidade="${u.id}" style="color:#c0392b">Excluir</button>
      </div>`).join("") || "<p class='empty'>Nenhuma unidade.</p>";
    host.querySelectorAll("[data-editar-unidade]").forEach((b) => b.addEventListener("click", () => {
      const u = (data || []).find((x) => x.id === b.dataset.editarUnidade);
      const f = document.getElementById("form-unidade");
      ["id","sigla","nome","cnpj","endereco","telefone","email","observacoes"]
        .forEach((k) => (f[k].value = u[k] || ""));
      f.ativa.checked = !!u.ativa;
      document.getElementById("unidade-form-titulo").textContent = "Editar unidade " + u.sigla;
    }));
    host.querySelectorAll("[data-excluir-unidade]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Excluir esta unidade? Vínculos, turmas, horários e agendamentos dela serão apagados.")) return;
      const { error } = await db.from("unidades").delete().eq("id", b.dataset.excluirUnidade);
      if (error) return U.toast(error.message, "error");
      U.toast("Unidade excluída.", "success"); await carregarUnidades();
    }));
  }
  document.getElementById("form-unidade")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const payload = { sigla: f.sigla.value.trim().toUpperCase(), nome: f.nome.value.trim(),
      cnpj: f.cnpj.value.trim() || null, endereco: f.endereco.value.trim() || null,
      telefone: f.telefone.value.trim() || null, email: f.email.value.trim() || null,
      observacoes: f.observacoes.value.trim() || null, ativa: f.ativa.checked };
    const { error } = f.id.value
      ? await db.from("unidades").update(payload).eq("id", f.id.value)
      : await db.from("unidades").insert(payload);
    if (error) return U.toast(error.message, "error");
    U.toast("Unidade salva!", "success"); f.reset(); f.ativa.checked = true;
    document.getElementById("unidade-form-titulo").textContent = "Nova unidade";
    await carregarUnidades();
  });

  /* ---------- Usuários (vínculos da unidade) ---------- */
  async function carregarUsuarios() {
    const { data, error } = await db.from("perfil_unidades")
      .select("*, perfil:perfis(nome,email,admin_geral)")
      .eq("unidade_id", unidadeId).order("status").order("created_at");
    const el = document.getElementById("tabela-usuarios");
    if (error) { el.innerHTML = `<tr><td colspan="6" class="empty">${U.escapeHtml(error.message)}</td></tr>`; return; }
    const ordem = { pendente: 0, aprovado: 1, recusado: 2, bloqueado: 3 };
    const lista = (data || []).sort((a, b) => (ordem[a.status] ?? 9) - (ordem[b.status] ?? 9));
    el.innerHTML = lista.length ? lista.map((v) => `
      <tr${v.status === "pendente" ? ' style="background:#fff7e0"' : ""}>
        <td>${U.escapeHtml(v.perfil?.nome || "—")}</td>
        <td>${U.escapeHtml(v.perfil?.email || "—")}</td>
        <td><span class="badge ${v.status === "aprovado" ? "on" : "tipo"}">${U.escapeHtml(v.status)}</span></td>
        <td><select class="select" data-cargo-vinculo="${v.id}" style="padding:.3rem .5rem">
          ${CARGOS.filter(([c]) => ctx.adminGeral || c !== "admin_unidade" || v.cargo === "admin_unidade")
            .map(([c, r]) => `<option value="${c}" ${v.cargo === c ? "selected" : ""}>${r}</option>`).join("")}
        </select></td>
        <td>${U.formatDate(String(v.created_at).slice(0,10))}</td>
        <td style="white-space:nowrap">
          ${v.status !== "aprovado" ? `<button class="btn btn-primary btn-sm" data-aprovar-vinculo="${v.id}">Aprovar</button>` : ""}
          ${v.status === "pendente" ? `<button class="btn btn-ghost btn-sm" data-recusar-vinculo="${v.id}">Recusar</button>` : ""}
          <button class="btn btn-ghost btn-sm" data-remover-vinculo="${v.id}" style="color:#c0392b">Remover da unidade</button>
          ${ctx.adminGeral && !v.perfil?.admin_geral ? `<button class="btn btn-ghost btn-sm" data-excluir-conta="${v.perfil_id}" style="color:#c0392b">Excluir conta</button>` : ""}
        </td></tr>`).join("") : "<tr><td colspan='6' class='empty'>Nenhum vínculo nesta unidade.</td></tr>";
    const cargoDe = (id) => el.querySelector(`[data-cargo-vinculo="${id}"]`)?.value || "professor";
    el.querySelectorAll("[data-aprovar-vinculo]").forEach((b) => b.addEventListener("click", async () => {
      const { error } = await db.from("perfil_unidades")
        .update({ status: "aprovado", cargo: cargoDe(b.dataset.aprovarVinculo) })
        .eq("id", b.dataset.aprovarVinculo);
      if (error) return U.toast(error.message, "error", 7000);
      U.toast("Vínculo aprovado!", "success"); await carregarUsuarios();
    }));
    el.querySelectorAll("[data-recusar-vinculo]").forEach((b) => b.addEventListener("click", async () => {
      const { error } = await db.from("perfil_unidades").update({ status: "recusado" })
        .eq("id", b.dataset.recusarVinculo);
      if (error) return U.toast(error.message, "error");
      await carregarUsuarios();
    }));
    el.querySelectorAll("[data-cargo-vinculo]").forEach((sel) => sel.addEventListener("change", async () => {
      const v = lista.find((x) => x.id === sel.dataset.cargoVinculo);
      if (v.status !== "aprovado") return; // cargo vale na aprovação
      const { error } = await db.from("perfil_unidades").update({ cargo: sel.value }).eq("id", sel.dataset.cargoVinculo);
      if (error) { U.toast(error.message, "error", 7000); await carregarUsuarios(); return; }
      U.toast("Cargo atualizado.", "success");
    }));
    el.querySelectorAll("[data-remover-vinculo]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Remover este usuário desta unidade? A conta e outros vínculos permanecem.")) return;
      const { error } = await db.from("perfil_unidades").delete().eq("id", b.dataset.removerVinculo);
      if (error) return U.toast(error.message, "error");
      await carregarUsuarios();
    }));
    el.querySelectorAll("[data-excluir-conta]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Excluir a conta inteira deste usuário (todas as unidades)?")) return;
      const { error } = await db.rpc("excluir_usuario", { p_id: b.dataset.excluirConta });
      if (error) return U.toast(error.message, "error");
      U.toast("Conta excluída.", "success"); await carregarUsuarios();
    }));
  }

  /* ---------- Agendamentos ---------- */
  async function carregarAgendamentos() {
    const filtro = document.getElementById("filtro-status")?.value || "";
    let q = db.from("agendamentos")
      .select("*, turma:turmas(nome), horario:horarios_aula(rotulo,hora_inicio,hora_fim)")
      .eq("unidade_id", unidadeId).order("data", { ascending: false }).limit(200);
    if (filtro) q = q.eq("status", filtro);
    const { data, error } = await q;
    const el = document.getElementById("tabela-agendamentos");
    if (error) { el.innerHTML = `<tr><td colspan="7" class="empty">${U.escapeHtml(error.message)}</td></tr>`; return; }
    el.innerHTML = (data || []).length ? data.map((a) => `
      <tr><td>${U.formatDate(a.data)}</td>
      <td>${U.escapeHtml(a.horario?.rotulo || "")} ${String(a.horario?.hora_inicio || "").slice(0,5)}</td>
      <td>${U.escapeHtml(a.professor_nome || "")}</td><td>${U.escapeHtml(a.turma?.nome || "")}</td>
      <td>${U.escapeHtml(a.sala || "—")}</td>
      <td><span class="badge ${a.status === "aprovado" ? "on" : "tipo"}">${U.escapeHtml(a.status)}</span></td>
      <td style="white-space:nowrap">
        ${a.status !== "aprovado" ? `<button class="btn btn-success btn-sm" data-acao="aprovado" data-id="${a.id}">Aprovar</button>` : ""}
        ${a.status !== "cancelado" ? `<button class="btn btn-ghost btn-sm" data-acao="cancelado" data-id="${a.id}">Cancelar</button>` : ""}
      </td></tr>`).join("") : "<tr><td colspan='7' class='empty'>Nenhum agendamento.</td></tr>";
    el.querySelectorAll("[data-acao]").forEach((b) => b.addEventListener("click", async () => {
      const { error } = await db.from("agendamentos").update({ status: b.dataset.acao }).eq("id", b.dataset.id);
      if (error) return U.toast(error.message, "error");
      await carregarAgendamentos();
    }));
  }
  document.getElementById("filtro-status")?.addEventListener("change", carregarAgendamentos);
  document.getElementById("btn-exportar-csv")?.addEventListener("click", async () => {
    const { data } = await db.from("agendamentos")
      .select("data,periodo,professor_nome,sala,status,turma:turmas(nome),horario:horarios_aula(rotulo)")
      .eq("unidade_id", unidadeId).order("data");
    const linhas = [["data","periodo","horario","professor","turma","sala","status"],
      ...(data || []).map((a) => [a.data,a.periodo,a.horario?.rotulo||"",a.professor_nome||"",
        a.turma?.nome||"",a.sala||"",a.status])];
    const csv = linhas.map((l) => l.map((c) => `"${String(c).replace(/"/g,'""')}"`).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
    a.download = "agendamentos.csv"; a.click(); URL.revokeObjectURL(a.href);
  });

  /* ---------- Datas e horários ---------- */
  async function carregarEventos() {
    const { data } = await db.from("eventos_especiais").select("*")
      .eq("unidade_id", unidadeId).order("data_inicio");
    const host = document.getElementById("lista-eventos");
    host.innerHTML = (data || []).length ? data.map((e) => `
      <div class="list-item"><div class="grow"><div class="title">${U.escapeHtml(e.titulo)}</div>
      <div class="meta">${U.formatDate(e.data_inicio)} a ${U.formatDate(e.data_fim)}</div></div>
      <button class="btn btn-ghost btn-sm" data-del-ev="${e.id}">Excluir</button></div>`).join("")
      : "<p class='empty'>Nenhum evento.</p>";
    host.querySelectorAll("[data-del-ev]").forEach((b) => b.addEventListener("click", async () => {
      const { error } = await db.from("eventos_especiais").delete().eq("id", b.dataset.delEv);
      if (error) return U.toast(error.message, "error");
      await carregarEventos();
    }));
  }
  document.getElementById("form-evento")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const f = e.target;
    const { error } = await db.from("eventos_especiais").insert({
      titulo: f.titulo.value.trim(), descricao: f.descricao.value.trim() || null,
      data_inicio: f.data_inicio.value, data_fim: f.data_fim.value, unidade_id: unidadeId });
    if (error) return U.toast(error.message, "error");
    f.reset(); await carregarEventos();
  });
  async function carregarBloqueio() {
    const { data } = await db.from("unidades").select("config").eq("id", unidadeId).maybeSingle();
    const inp = document.querySelector('#form-bloqueio [name="bloqueio_horas"]');
    if (inp) inp.value = data?.config?.bloqueio_horas ?? 24;
  }
  document.getElementById("form-bloqueio")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const horas = Number(e.target.bloqueio_horas.value);
    const { data: atual } = await db.from("unidades").select("config").eq("id", unidadeId).maybeSingle();
    const { error } = await db.from("unidades")
      .update({ config: { ...(atual?.config || {}), bloqueio_horas: horas } }).eq("id", unidadeId);
    if (error) return U.toast(error.message, "error");
    U.toast("Bloqueio salvo para esta unidade.", "success");
  });
  async function carregarHorarios() {
    const { data } = await db.from("horarios_aula").select("*")
      .eq("unidade_id", unidadeId).order("segmento").order("ordem");
    const host = document.getElementById("lista-horarios");
    host.innerHTML = (data || []).length ? `<div class="list">${data.map((h) => `
      <div class="list-item"><div class="grow">
      <div class="title">${U.escapeHtml(h.rotulo)} · ${U.escapeHtml(h.segmento)} · ${U.escapeHtml(h.turno || "")}</div>
      <div class="meta">${String(h.hora_inicio).slice(0,5)} – ${String(h.hora_fim).slice(0,5)} · ${U.escapeHtml(h.dia_semana || "")}</div></div>
      <button class="btn btn-ghost btn-sm" data-del-hr="${h.id}">Excluir</button></div>`).join("")}</div>`
      : "<p class='empty'>Nenhum horário.</p>";
    host.querySelectorAll("[data-del-hr]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Excluir este horário?")) return;
      const { error } = await db.from("horarios_aula").delete().eq("id", b.dataset.delHr);
      if (error) return U.toast(error.message, "error");
      await carregarHorarios();
    }));
  }
  document.getElementById("form-horario")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const f = e.target;
    const { error } = await db.from("horarios_aula").insert({
      segmento: f.segmento.value, rotulo: f.rotulo.value.trim(), turno: f.turno.value,
      dia_semana: f.dia_semana.value, hora_inicio: f.hora_inicio.value, hora_fim: f.hora_fim.value,
      ordem: Number(f.ordem.value) || 0, unidade_id: unidadeId });
    if (error) return U.toast(error.message, "error");
    f.reset(); await carregarHorarios();
  });
  async function carregarTurmas() {
    const { data } = await db.from("turmas").select("*").eq("unidade_id", unidadeId).order("nome");
    const el = document.getElementById("tabela-turmas");
    el.innerHTML = (data || []).length ? data.map((t) => `
      <tr><td>${U.escapeHtml(t.nome)}</td><td>${U.escapeHtml(t.segmento || "")}</td>
      <td>${U.escapeHtml(t.turno || "")}</td>
      <td><button class="btn btn-ghost btn-sm" data-del-tm="${t.id}">Excluir</button></td></tr>`).join("")
      : "<tr><td colspan='4' class='empty'>Nenhuma turma.</td></tr>";
    el.querySelectorAll("[data-del-tm]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Excluir esta turma?")) return;
      const { error } = await db.from("turmas").delete().eq("id", b.dataset.delTm);
      if (error) return U.toast(error.message, "error");
      await carregarTurmas();
    }));
  }
  document.getElementById("form-turma")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const f = e.target;
    const { error } = await db.from("turmas").insert({
      nome: f.nome.value.trim(), segmento: f.segmento.value, turno: f.turno.value, unidade_id: unidadeId });
    if (error) return U.toast(error.message, "error");
    f.reset(); await carregarTurmas();
  });

  /* ---------- Layout e banners (admin geral) ---------- */
  async function carregarLayout() {
    const { data } = await db.from("configuracoes_site").select("*").eq("id", 1).maybeSingle();
    const f = document.getElementById("form-layout");
    if (!f || !data) return;
    ["nome_site","titulo_home","subtitulo_home","texto_botao_primario","texto_botao_secundario"]
      .forEach((k) => { if (f[k]) f[k].value = data[k] || ""; });
    if (f.cor_primaria) { f.cor_primaria.value = data.cor_primaria || "#2563eb"; f.cor_primaria_hex.value = data.cor_primaria || ""; }
    if (f.cor_secundaria) { f.cor_secundaria.value = data.cor_secundaria || "#1e40af"; f.cor_secundaria_hex.value = data.cor_secundaria || ""; }
  }
  document.getElementById("form-layout")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const f = e.target;
    const { error } = await db.from("configuracoes_site").update({
      nome_site: f.nome_site.value, titulo_home: f.titulo_home.value,
      subtitulo_home: f.subtitulo_home.value, texto_botao_primario: f.texto_botao_primario.value,
      texto_botao_secundario: f.texto_botao_secundario.value,
      cor_primaria: f.cor_primaria_hex.value || f.cor_primaria.value,
      cor_secundaria: f.cor_secundaria_hex.value || f.cor_secundaria.value,
    }).eq("id", 1);
    if (error) return U.toast(error.message, "error");
    U.toast("Layout salvo!", "success");
  });
  async function carregarBanners() {
    const { data } = await db.from("banners").select("*").order("ordem");
    const host = document.getElementById("lista-banners");
    if (!host) return;
    host.innerHTML = (data || []).length ? data.map((b) => `
      <div class="list-item"><div class="grow"><div class="title">${U.escapeHtml(b.titulo || "Banner")}</div>
      <div class="meta">${U.escapeHtml(b.url || "")}</div></div>
      <button class="btn btn-ghost btn-sm" data-del-banner="${b.id}">Excluir</button></div>`).join("")
      : "<p class='empty'>Nenhum banner.</p>";
    host.querySelectorAll("[data-del-banner]").forEach((btn) => btn.addEventListener("click", async () => {
      const { error } = await db.from("banners").delete().eq("id", btn.dataset.delBanner);
      if (error) return U.toast(error.message, "error");
      await carregarBanners();
    }));
  }
  document.getElementById("form-banner")?.addEventListener("submit", async (e) => {
    e.preventDefault(); const f = e.target;
    let url = safeUrl(f.url.value);
    const file = f.arquivo.files?.[0];
    if (file) {
      const nome = Date.now() + "-" + file.name.replace(/[^\w.-]+/g, "_");
      const { error: upErr } = await db.storage.from("banners").upload(nome, file);
      if (upErr) return U.toast(upErr.message, "error");
      url = db.storage.from("banners").getPublicUrl(nome).data.publicUrl;
    }
    if (!url) return U.toast("Informe a URL ou envie um arquivo.", "error");
    const { error } = await db.from("banners").insert({ url, titulo: f.titulo.value.trim() || null, ativo: true });
    if (error) return U.toast(error.message, "error");
    f.reset(); await carregarBanners();
  });
})();
