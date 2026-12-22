(function () {
  const { db } = window;
  const U = window.U;

  /** Só aceita http/https; usado ao renderizar URLs vindas do banco. */
  function safeUrl(value) {
    try {
      const url = new URL(String(value || "").trim(), window.location.href);
      return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
    } catch (e) {
      return "";
    }
  }

  let carrinhosCache = [];

  /* ============ TABS ============ */
  document.querySelectorAll(".admin-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".admin-tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll(".admin-panel").forEach((p) => (p.hidden = true));
      tab.classList.add("active");
      const el = document.getElementById("panel-" + tab.dataset.tab);
      if (el) el.hidden = false;
      if (tab.dataset.tab === "agendamentos") carregarAgendamentos();
    });
  });

  /* ============ INIT ============ */
  (async function init() {
    const ctx = await Auth.requireAdmin("../admin-login.html");
    if (!ctx) return;

    document.getElementById("admin-nome").textContent =
      ctx.perfil?.nome || ctx.session.user.email;
    document.getElementById("btn-sair").addEventListener("click", () =>
      Auth.logout("../index.html")
    );

    await Promise.all([carregarLayout(), carregarBanners(), carregarCarrinhos()]);
    await Promise.all([
      carregarUsuarios(),
      carregarChromebooks(),
      carregarEventos(),
      carregarHorarios(),
      carregarTurmas(),
    ]);
  })();

  /* ============================================================
     LAYOUT
     ============================================================ */
  async function carregarLayout() {
    const cfg = await SiteConfig.carregar(true);
    const form = document.getElementById("form-layout");
    if (!cfg || !form) return;

    form.nome_site.value = cfg.nome_site || "";
    form.titulo_home.value = cfg.titulo_home || "";
    form.subtitulo_home.value = cfg.subtitulo_home || "";
    form.texto_botao_primario.value = cfg.texto_botao_primario || "";
    form.texto_botao_secundario.value = cfg.texto_botao_secundario || "";
    form.cor_primaria.value = cfg.cor_primaria || "#2563eb";
    form.cor_secundaria.value = cfg.cor_secundaria || "#06b6d4";
    form.cor_primaria_hex.value = cfg.cor_primaria || "#2563eb";
    form.cor_secundaria_hex.value = cfg.cor_secundaria || "#06b6d4";

    form.querySelectorAll('input[type="color"]').forEach((c) => {
      c.addEventListener("input", () => {
        form[c.name + "_hex"].value = c.value;
      });
    });
    form.querySelectorAll("input[name$='_hex']").forEach((t) => {
      t.addEventListener("input", () => {
        const base = t.name.replace("_hex", "");
        if (/^#[0-9a-f]{6}$/i.test(t.value)) form[base].value = t.value;
      });
    });

    form.onsubmit = async (e) => {
      e.preventDefault();
      const payload = {
        nome_site: form.nome_site.value.trim(),
        titulo_home: form.titulo_home.value.trim(),
        subtitulo_home: form.subtitulo_home.value.trim(),
        texto_botao_primario: form.texto_botao_primario.value.trim(),
        texto_botao_secundario: form.texto_botao_secundario.value.trim(),
        cor_primaria: form.cor_primaria_hex.value,
        cor_secundaria: form.cor_secundaria_hex.value,
      };
      const { error } = await db
        .from("configuracoes_site")
        .update(payload)
        .eq("id", 1);
      if (error) return U.toast(error.message, "error");
      await SiteConfig.carregar(true).then(SiteConfig.aplicar);
      U.toast("Layout atualizado!", "success");
    };
  }

  /* ============================================================
     BANNERS
     ============================================================ */
  async function carregarBanners() {
    const { data } = await db.from("banners").select("*").order("ordem");
    const el = document.getElementById("lista-banners");
    if (!el) return;

    if (!data?.length) {
      el.innerHTML = `<p class="empty">Nenhum banner cadastrado.</p>`;
      return;
    }
    el.innerHTML = data
      .map(
        (b) => `
      <div class="banner-item list-item">
        <img class="banner-thumb" src="${U.escapeHtml(safeUrl(b.url))}" alt="">
        <div class="grow">
          <div class="title">${U.escapeHtml(b.titulo || "Sem título")}</div>
          <div class="meta">${b.ativo ? "Ativo" : "Inativo"} · ordem ${Number(b.ordem) || 0}</div>
        </div>
        <div style="display:flex;gap:.4rem">
          <button class="btn btn-ghost btn-sm" data-toggle="${b.id}" data-ativo="${b.ativo}">
            ${b.ativo ? "Desativar" : "Ativar"}
          </button>
          <button class="btn btn-danger btn-sm" data-del="${b.id}">Excluir</button>
        </div>
      </div>`
      )
      .join("");

    el.querySelectorAll("[data-toggle]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const { error } = await db
          .from("banners")
          .update({ ativo: btn.dataset.ativo !== "true" })
          .eq("id", btn.dataset.toggle);
        if (error) return U.toast(error.message, "error");
        carregarBanners();
      })
    );
    el.querySelectorAll("[data-del]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("Excluir banner?")) return;
        const { error } = await db.from("banners").delete().eq("id", btn.dataset.del);
        if (error) return U.toast(error.message, "error");
        carregarBanners();
      })
    );
  }

  document.getElementById("form-banner")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const file = form.arquivo.files?.[0];
    let url = form.url.value.trim();

    if (file) {
      const nome = `banner-${Date.now()}-${file.name}`;
      const { error } = await db.storage.from("banners").upload(nome, file);
      if (error) return U.toast(error.message, "error");
      const { data } = db.storage.from("banners").getPublicUrl(nome);
      url = data.publicUrl;
    }

    if (!url) return U.toast("Informe uma URL ou arquivo.", "error");

    const { error } = await db.from("banners").insert({
      url,
      titulo: form.titulo.value.trim() || null,
    });
    if (error) return U.toast(error.message, "error");

    form.reset();
    carregarBanners();
    U.toast("Banner adicionado!", "success");
  });

  /* ============================================================
     CARRINHOS
     ============================================================ */
  async function carregarCarrinhos() {
    const { data, error } = await db.from("carrinhos").select("*").order("nome");
    if (error) return U.toast(error.message, "error");
    const list = data || [];
    carrinhosCache = list;
    document.getElementById("cr-total").textContent = `${list.length} carrinho(s)`;
    const host = document.getElementById("lista-carrinhos");
    const opts = document.getElementById("cb-carrinho");
    const evOpts = document.getElementById("ev-carrinho");

    const optsHtml = list
      .map((c) => `<option value="${c.id}">${U.escapeHtml(c.nome)}</option>`)
      .join("");
    if (opts) opts.innerHTML = `<option value="">— Sem carrinho —</option>${optsHtml}`;
    if (evOpts) evOpts.innerHTML = `<option value="">Todos os carrinhos</option>${optsHtml}`;

    if (!host) return;
    if (!list.length) {
      host.innerHTML = `<p class="empty">Nenhum carrinho cadastrado.</p>`;
      return;
    }
    host.innerHTML = list
      .map(
        (c) => `
      <div class="list-item">
        <div class="grow">
          <div class="title">${U.escapeHtml(c.nome)}</div>
          <div class="meta">${U.escapeHtml(c.descricao || "")} ${c.localizacao ? "· " + U.escapeHtml(c.localizacao) : ""}</div>
        </div>
        <button class="btn btn-danger btn-sm" data-del-carrinho="${c.id}">Excluir</button>
      </div>`
      )
      .join("");

    host.querySelectorAll("[data-del-carrinho]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("Excluir carrinho? Os Chromebooks ficarão sem carrinho.")) return;
        const { error } = await db.from("carrinhos").delete().eq("id", btn.dataset.delCarrinho);
        if (error) return U.toast(error.message, "error");
        carregarCarrinhos();
        carregarChromebooks();
      })
    );
  }

  document.getElementById("form-carrinho")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const { error } = await db.from("carrinhos").insert({
      nome: form.nome.value.trim(),
      descricao: form.descricao.value.trim() || null,
      localizacao: form.localizacao.value.trim() || null,
    });
    if (error) return U.toast(error.message, "error");
    form.reset();
    carregarCarrinhos();
    U.toast("Carrinho criado!", "success");
  });

  /* ============================================================
     CHROMEBOOKS
     ============================================================ */
  async function carregarChromebooks() {
    const { data } = await db
      .from("chromebooks")
      .select("*, carrinho:carrinhos(nome)")
      .order("nome");
    const list = data || [];
    const el = document.getElementById("tabela-chromebooks");
    if (!el) return;

    document.getElementById("cb-total").textContent = `${list.length} Chromebook(s)`;

    if (!list.length) {
      el.innerHTML = `<tr><td colspan="7" class="empty">Nenhum Chromebook cadastrado.</td></tr>`;
      return;
    }
    el.innerHTML = list
      .map(
        (c) => `
      <tr>
        <td>${U.escapeHtml(c.nome)}</td>
        <td>${U.escapeHtml(c.numero_serie || "—")}</td>
        <td>${U.escapeHtml(c.numero_atribuido || "—")}</td>
        <td>${c.polegadas != null ? U.escapeHtml(String(c.polegadas)) + " pol" : "—"}</td>
        <td>${U.escapeHtml(c.carrinho?.nome || "—")}</td>
        <td><span class="badge badge-info">${U.escapeHtml(c.status)}</span></td>
        <td><button class="btn btn-danger btn-sm" data-del-cb="${c.id}">Excluir</button></td>
      </tr>`
      )
      .join("");

    el.querySelectorAll("[data-del-cb]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("Excluir Chromebook?")) return;
        const { error } = await db.from("chromebooks").delete().eq("id", btn.dataset.delCb);
        if (error) return U.toast(error.message, "error");
        carregarChromebooks();
      })
    );
  }

  document.getElementById("form-chromebook")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const { error } = await db.from("chromebooks").insert({
      nome: form.nome.value.trim(),
      numero_serie: form.numero_serie.value.trim() || null,
      numero_atribuido: form.numero_atribuido.value.trim() || null,
      polegadas: form.polegadas.value ? Number(form.polegadas.value) : null,
      carrinho_id: form.carrinho_id.value || null,
      status: form.status.value,
    });
    if (error) return U.toast(error.message, "error");
    form.reset();
    carregarChromebooks();
    U.toast("Chromebook adicionado!", "success");
  });

  /* ============================================================
     USUÁRIOS
     ============================================================ */
  const CARGOS = [
    ["professor", "Professor(a)"],
    ["coordenador", "Coordenador(a)"],
    ["orientador", "Orientador(a)"],
    ["admin", "Admin"],
  ];

  async function carregarUsuarios() {
    const { data } = await db.from("perfis").select("*")
      .order("aprovado", { ascending: true })
      .order("created_at", { ascending: false });
    const el = document.getElementById("tabela-usuarios");
    if (!el) return;

    if (!data?.length) {
      el.innerHTML = `<tr><td colspan="8" class="empty">Nenhum usuário.</td></tr>`;
      return;
    }
    el.innerHTML = data
      .map(
        (u) => `
      <tr${u.aprovado ? "" : ' style="background:#fff7e0"'}>
        <td>${U.escapeHtml(u.nome || "—")}</td>
        <td>${U.escapeHtml(u.email || "—")}</td>
        <td>${u.aprovado ? '<span class="badge on">Aprovado</span>' : '<span class="badge tipo">Pendente</span>'}</td>
        <td>
          <select class="select" data-cargo="${u.id}" style="padding:.3rem .5rem">
            ${CARGOS.map(([v, r]) => `<option value="${v}" ${u.cargo === v ? "selected" : ""}>${r}</option>`).join("")}
          </select>
        </td>
        <td>
          <input class="input" data-sigla="${u.id}" value="${U.escapeHtml(u.sigla_colegio || "")}"
                 placeholder="Ex.: CACLI" maxlength="12" style="padding:.3rem .5rem;max-width:110px;text-transform:uppercase" />
        </td>
        <td>
          <button class="btn btn-ghost btn-sm" data-log-user="${u.id}" title="Ver falhas de agendamento">&#62;_ Log</button>
        </td>
        <td>${U.formatDate(u.created_at?.slice(0, 10))}</td>
        <td>
          <div class="row-actions">
            ${u.aprovado ? "" : `<button class="btn btn-primary btn-sm" data-aprovar-user="${u.id}">Aprovar</button>`}
            <button class="btn btn-ghost btn-sm" data-edit-user="${u.id}">Editar</button>
            ${u.cargo === "admin" ? "" : `<button class="btn btn-ghost btn-sm" data-excluir-user="${u.id}" style="color:#c0392b">Excluir</button>`}
          </div>
        </td>
      </tr>`
      )
      .join("");

    const campo = (attr, id) => el.querySelector(`[${attr}="${id}"]`);

    el.querySelectorAll("[data-aprovar-user]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const id = btn.dataset.aprovarUser;
        const cargo = campo("data-cargo", id)?.value || "professor";
        const sigla = (campo("data-sigla", id)?.value || "").trim().toUpperCase();
        if (!sigla && !confirm("Aprovar sem sigla do colégio?")) return;
        const { error } = await db.from("perfis")
          .update({ aprovado: true, cargo, sigla_colegio: sigla || null }).eq("id", id);
        if (error) return U.toast(error.message, "error");
        U.toast("Usuário aprovado!", "success");
        carregarUsuarios();
      })
    );

    el.querySelectorAll("[data-cargo]").forEach((sel) =>
      sel.addEventListener("change", async () => {
        const { error } = await db.from("perfis").update({ cargo: sel.value }).eq("id", sel.dataset.cargo);
        if (error) { carregarUsuarios(); return U.toast(error.message, "error"); }
        U.toast("Cargo atualizado.", "success");
        carregarUsuarios();
      })
    );

    el.querySelectorAll("[data-sigla]").forEach((inp) =>
      inp.addEventListener("change", async () => {
        const sigla = inp.value.trim().toUpperCase();
        const { error } = await db.from("perfis")
          .update({ sigla_colegio: sigla || null }).eq("id", inp.dataset.sigla);
        if (error) return U.toast(error.message, "error");
        inp.value = sigla;
        U.toast("Sigla atualizada.", "success");
      })
    );

    el.querySelectorAll("[data-excluir-user]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const u = data.find((x) => x.id === btn.dataset.excluirUser);
        if (!confirm(`Excluir o usuário ${u?.nome || u?.email || ""}?\nIsso remove o perfil e o login. Não dá para desfazer.`)) return;
        const { error } = await db.rpc("excluir_usuario", { p_id: btn.dataset.excluirUser });
        if (error) return U.toast(error.message, "error");
        U.toast("Usuário excluído.", "success");
        carregarUsuarios();
      })
    );

    el.querySelectorAll("[data-log-user]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const u = data.find((x) => x.id === btn.dataset.logUser);
        if (u) abrirLogUsuario(u);
      })
    );

    el.querySelectorAll("[data-edit-user]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const u = data.find((x) => x.id === btn.dataset.editUser);
        const novo = prompt("Novo nome:", u.nome || "");
        if (novo === null) return;
        const { error } = await db.from("perfis").update({ nome: novo.trim() }).eq("id", u.id);
        if (error) return U.toast(error.message, "error");
        carregarUsuarios();
      })
    );
  }

  /* ============================================================
     LOG DE FALHAS (terminal)
     ============================================================ */
  const modalLog   = document.getElementById("modal-log");
  const logCorpo   = document.getElementById("log-corpo");
  const logUsuarioEl = document.getElementById("log-usuario");
  const logTotalEl = document.getElementById("log-total");
  const logStatusEl = document.getElementById("log-status");

  let logUsuarioAtual = null;
  let logCache = [];

  function fecharLog() {
    if (!modalLog || modalLog.hidden) return;
    modalLog.hidden = true;
    liberarScroll();
    logUsuarioAtual = null;
    logCache = [];
  }

  function liberarScroll() {
    document.body.style.overflow = "";
  }

  function abrirLogUsuario(u) {
    if (!modalLog) return;
    logUsuarioAtual = u;
    modalLog.hidden = false;
    document.body.style.overflow = "hidden";

    logUsuarioEl.textContent = `${u.nome || "sem nome"} <${u.email || "sem e-mail"}>`;
    logTotalEl.textContent = "…";
    logCorpo.scrollTop = 0;
    logCorpo.focus({ preventScroll: true });
    carregarLog();
  }

  function falhaNoLog(error) {
    const detalhe = U.escapeHtml(error?.message || "erro desconhecido");
    const semTabela = /does not exist|não existe|schema cache|PGRST205|42P01/i.test(
      `${error?.code || ""} ${error?.message || ""}`
    );
    logTotalEl.textContent = "0 falhas";
    logCorpo.innerHTML = `
      <p class="term-cmd"><span class="term-prompt">admin@chromeagenda</span>:<span class="term-path">~/falhas</span>$ tail -n 200 falhas.log</p>
      <p class="term-error">tail: cannot open 'falhas.log' for reading: ${detalhe}</p>
      ${
        semTabela
          ? `<p class="term-hint">A tabela de log ainda não existe no banco.<br>
             No SQL Editor do Supabase, execute o arquivo
             <code>supabase/migrations/20261116000000_log_falhas_agendamento.sql</code>
             (ou rode <code>supabase/schema.sql</code> novamente).</p>`
          : `<p class="term-hint">Confirme se sua sessão é de administrador e tente novamente.</p>`
      }`;
    logStatusEl.textContent = "erro";
  }

  function renderEntradaLog(t, index) {
    const quando = t.created_at
      ? new Date(t.created_at).toLocaleString("pt-BR")
      : "data desconhecida";

    const ctx = t.contexto && typeof t.contexto === "object" ? t.contexto : {};
    const campos = [
      t.data_solicitada ? ["data", U.formatDate(t.data_solicitada)] : null,
      t.horario_rotulo ? ["horário", t.horario_rotulo] : null,
      t.turma_nome ? ["turma", t.turma_nome] : null,
      t.quantidade != null ? ["qtd", `${t.quantidade} Chromebook(s)`] : null,
      ctx.sala ? ["sala", ctx.sala] : null,
      ctx.observacoes ? ["obs", ctx.observacoes] : null,
    ].filter(Boolean);

    return `
      <article class="term-entry">
        <div class="term-entry-head">
          <span class="term-index">#${String(index).padStart(3, "0")}</span>
          <span class="term-ts">[${U.escapeHtml(quando)}]</span>
          <span class="term-sev">FALHA</span>
          <span class="term-code">${U.escapeHtml(t.codigo || "SEM_CODIGO")}</span>
          <span class="term-etapa">${U.escapeHtml(t.etapa || "cliente")}</span>
        </div>
        <p class="term-msg">${U.escapeHtml(t.motivo || "Falha sem descrição")}</p>
        ${
          campos.length
            ? `<div class="term-fields">${campos
                .map(
                  ([chave, valor]) =>
                    `<span><b>${chave}</b> ${U.escapeHtml(String(valor))}</span>`
                )
                .join("")}</div>`
            : ""
        }
      </article>`;
  }

  async function carregarLog() {
    if (!logUsuarioAtual) return;
    const u = logUsuarioAtual;

    logStatusEl.textContent = "lendo…";
    logCorpo.innerHTML = `<p class="term-cmd"><span class="term-prompt">admin@chromeagenda</span>:<span class="term-path">~/falhas</span>$ tail -n 200 falhas.log</p>
      <p class="term-muted">carregando registros…</p>`;

    const { data, error } = await db
      .from("tentativas_agendamento")
      .select("*")
      .eq("usuario_id", u.id)
      .order("created_at", { ascending: false })
      .limit(200);

    // O admin pode ter fechado ou trocado de usuário enquanto a consulta rodava.
    if (!logUsuarioAtual || logUsuarioAtual.id !== u.id) return;

    if (error) {
      falhaNoLog(error);
      return;
    }

    logCache = data || [];
    logTotalEl.textContent = `${logCache.length} falha(s)`;

    const prompt = `<p class="term-cmd"><span class="term-prompt">admin@chromeagenda</span>:<span class="term-path">~/falhas</span>$ tail -n 200 falhas.log</p>`;

    if (!logCache.length) {
      logCorpo.innerHTML = `${prompt}
        <p class="term-ok">nenhuma falha registrada para este usuário.</p>
        <p class="term-muted">Quando um agendamento for recusado (antecedência, evento, conflito ou erro do servidor), ele aparece aqui.</p>`;
      logStatusEl.textContent = "0 registro(s)";
      return;
    }

    logCorpo.innerHTML =
      prompt +
      logCache.map((t, i) => renderEntradaLog(t, logCache.length - i)).join("") +
      `<p class="term-cmd term-end"><span class="term-prompt">admin@chromeagenda</span>:<span class="term-path">~/falhas</span>$ <span class="term-cursor"></span></p>`;

    logStatusEl.textContent = `atualizado ${new Date().toLocaleTimeString("pt-BR")}`;
  }

  document.getElementById("log-fechar")?.addEventListener("click", fecharLog);
  document.getElementById("log-recarregar")?.addEventListener("click", carregarLog);
  document.getElementById("log-copiar")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(logCorpo.innerText);
      logStatusEl.textContent = "log copiado";
    } catch (e) {
      logStatusEl.textContent = "não foi possível copiar";
    }
  });

  modalLog?.addEventListener("click", (e) => {
    if (e.target === modalLog) fecharLog();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modalLog && !modalLog.hidden) fecharLog();
  });

  /* ============================================================
     EVENTOS
     ============================================================ */
  async function carregarEventos() {
    const { data } = await db
      .from("eventos_especiais")
      .select("*, carrinho:carrinhos(nome)")
      .order("data_inicio", { ascending: false });
    const el = document.getElementById("lista-eventos");
    if (!el) return;

    if (!data?.length) {
      el.innerHTML = `<p class="empty">Nenhum evento cadastrado.</p>`;
      return;
    }
    el.innerHTML = data
      .map(
        (e) => `
      <div class="list-item">
        <div class="grow">
          <div class="title">${U.escapeHtml(e.titulo)}</div>
          <div class="meta">
            ${U.formatDate(e.data_inicio)} → ${U.formatDate(e.data_fim)}
            · ${e.carrinho?.nome ? "Carrinho: " + U.escapeHtml(e.carrinho.nome) : "Todos os carrinhos"}
          </div>
        </div>
        <button class="btn btn-danger btn-sm" data-del-ev="${e.id}">Excluir</button>
      </div>`
      )
      .join("");

    el.querySelectorAll("[data-del-ev]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("Excluir evento?")) return;
        const { error } = await db.from("eventos_especiais").delete().eq("id", btn.dataset.delEv);
        if (error) return U.toast(error.message, "error");
        carregarEventos();
      })
    );
  }

  document.getElementById("form-evento")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const { error } = await db.from("eventos_especiais").insert({
      titulo: form.titulo.value.trim(),
      descricao: form.descricao.value.trim() || null,
      data_inicio: form.data_inicio.value,
      data_fim: form.data_fim.value,
      carrinho_id: form.carrinho_id.value || null,
    });
    if (error) return U.toast(error.message, "error");
    form.reset();
    carregarEventos();
    U.toast("Evento criado!", "success");
  });

  /* ============================================================
     BLOQUEIO DE HORAS
     ============================================================ */
  document.getElementById("form-bloqueio")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const horas = Number(e.target.bloqueio_horas.value);
    const { error } = await db
      .from("configuracoes_site")
      .update({ bloqueio_horas: horas })
      .eq("id", 1);
    if (error) return U.toast(error.message, "error");
    U.toast("Bloqueio atualizado.", "success");
  });

  /* ============================================================
     HORÁRIOS
     ============================================================ */
  const TURNO_LABEL = { manha: "Manhã", tarde: "Tarde", noite: "Noite" };
  const DIA_LABEL = { padrao: "Seg–Qui", sexta: "Sexta" };

  async function carregarHorarios() {
    const { data, error } = await db
      .from("horarios_aula")
      .select("*")
      .order("segmento")
      .order("ordem");

    const host = document.getElementById("lista-horarios");
    if (!host) return;
    if (error) {
      host.innerHTML = `<p class="empty">Erro ao carregar horários: ${U.escapeHtml(error.message)}</p>`;
      return;
    }

    const grupos = (data || []).reduce((acc, h) => {
      (acc[h.segmento] = acc[h.segmento] || []).push(h);
      return acc;
    }, {});

    const labels = { infantil: "Infantil", fund1: "Fund. 1", fund2: "Fund. 2", medio: "Médio", contraturno: "Contraturno" };

    if (!Object.keys(grupos).length) {
      host.innerHTML = `<p class="empty">Nenhum horário cadastrado.</p>`;
      return;
    }

    host.innerHTML = Object.entries(grupos)
      .map(
        ([seg, items]) => `
      <div style="margin-bottom:1rem">
        <strong style="font-size:.8rem;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)">${labels[seg] || seg}</strong>
        <div class="list" style="margin-top:.5rem">
          ${items
            .map(
              (h) => `
            <div class="list-item">
              <span class="badge badge-info">${U.escapeHtml(h.rotulo)}</span>
              <span class="grow">
                ${U.escapeHtml(String(h.hora_inicio).slice(0, 5))} → ${U.escapeHtml(String(h.hora_fim).slice(0, 5))}
                <span class="meta">
                  · ${TURNO_LABEL[h.turno] || "—"} · ${DIA_LABEL[h.dia_semana] || "Seg–Qui"}
                </span>
              </span>
              <button class="btn btn-danger btn-sm" data-del-hr="${h.id}" aria-label="Excluir horário ${U.escapeHtml(h.rotulo)}">×</button>
            </div>`
            )
            .join("")}
        </div>
      </div>`
      )
      .join("");

    host.querySelectorAll("[data-del-hr]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("Excluir este horário?")) return;
        const { error } = await db.from("horarios_aula").delete().eq("id", btn.dataset.delHr);
        if (error) return U.toast(error.message, "error");
        carregarHorarios();
      })
    );
  }

  document.getElementById("form-horario")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;

    const payload = {
      segmento: form.segmento.value,
      rotulo: form.rotulo.value.trim(),
      hora_inicio: form.hora_inicio.value,
      hora_fim: form.hora_fim.value,
      ordem: Number(form.ordem.value) || 0,
      turno: form.turno?.value || null,
      dia_semana: form.dia_semana?.value || "padrao",
    };

    if (payload.hora_fim <= payload.hora_inicio) {
      return U.toast("O horário final deve ser depois do inicial.", "error");
    }

    let { error } = await db.from("horarios_aula").insert(payload);

    // Compatibilidade com bancos antigos, sem as colunas turno/dia_semana
    if (error && (error.code === "42703" || error.code === "PGRST204")) {
      delete payload.turno;
      delete payload.dia_semana;
      ({ error } = await db.from("horarios_aula").insert(payload));
    }

    if (error) return U.toast(error.message, "error");
    form.reset();
    carregarHorarios();
    U.toast("Horário adicionado!", "success");
  });

  /* ============================================================
     TURMAS
     ============================================================ */
  async function carregarTurmas() {
    const { data } = await db.from("turmas").select("*").order("nome");
    const el = document.getElementById("tabela-turmas");
    if (!el) return;

    if (!data?.length) {
      el.innerHTML = `<tr><td colspan="4" class="empty">Nenhuma turma.</td></tr>`;
      return;
    }
    el.innerHTML = data
      .map(
        (t) => `
      <tr>
        <td>${U.escapeHtml(t.nome)}</td>
        <td>${U.escapeHtml(t.segmento)}</td>
        <td>${U.escapeHtml(t.turno)}</td>
        <td><button class="btn btn-danger btn-sm" data-del-tm="${t.id}">Excluir</button></td>
      </tr>`
      )
      .join("");

    el.querySelectorAll("[data-del-tm]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("Excluir turma?")) return;
        const { error } = await db.from("turmas").delete().eq("id", btn.dataset.delTm);
        if (error) {
          return U.toast(
            /foreign key|violates/i.test(error.message)
              ? "Esta turma já tem agendamentos e não pode ser excluída."
              : error.message,
            "error"
          );
        }
        carregarTurmas();
      })
    );
  }

  document.getElementById("form-turma")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const { error } = await db.from("turmas").insert({
      nome: form.nome.value.trim(),
      segmento: form.segmento.value,
      turno: form.turno.value,
    });
    if (error) return U.toast(error.message, "error");
    form.reset();
    carregarTurmas();
    U.toast("Turma adicionada!", "success");
  });

  /* ============================================================
     AGENDAMENTOS (mantido)
     ============================================================ */
  let agendamentosCache = [];

  async function carregarAgendamentos() {
    const filtro = document.getElementById("filtro-status")?.value || "";
    let q = db
      .from("agendamentos")
      .select("*, turma:turmas(nome), horario:horarios_aula(rotulo,hora_inicio,hora_fim), carrinho:carrinhos(nome)")
      .order("data", { ascending: false })
      .limit(500);
    if (filtro) q = q.eq("status", filtro);
    const { data, error } = await q;
    const el = document.getElementById("tabela-agendamentos");
    if (!el) return;

    if (error) {
      el.innerHTML = `<tr><td colspan="8" class="empty">Erro: ${U.escapeHtml(error.message)}</td></tr>`;
      return;
    }

    agendamentosCache = data || [];

    if (!agendamentosCache.length) {
      el.innerHTML = `<tr><td colspan="8" class="empty">Nenhum agendamento.</td></tr>`;
      return;
    }
    el.innerHTML = agendamentosCache
      .map(
        (a) => `
      <tr>
        <td>${U.formatDate(a.data)}</td>
        <td>${a.horario ? `${U.escapeHtml(a.horario.rotulo)} (${U.escapeHtml(String(a.horario.hora_inicio).slice(0, 5))}–${U.escapeHtml(String(a.horario.hora_fim).slice(0, 5))})` : U.escapeHtml(U.periodoLabel(a.periodo))}</td>
        <td>${U.escapeHtml(a.professor_nome || "—")}</td>
        <td>${U.escapeHtml(a.turma?.nome || "—")}</td>
        <td>${Number(a.quantidade) || 0}</td>
        <td>
          <select class="select" data-carrinho="${a.id}" style="padding:.3rem .5rem">
            <option value="">—</option>
            ${carrinhosCache
              .map(
                (c) =>
                  `<option value="${c.id}" ${a.carrinho_id === c.id ? "selected" : ""}>${U.escapeHtml(c.nome)}</option>`
              )
              .join("")}
          </select>
        </td>
        <td><span class="badge badge-${U.escapeHtml(a.status)}">${U.escapeHtml(a.status)}</span></td>
        <td style="white-space:nowrap">
          ${a.status !== "aprovado" ? `<button class="btn btn-success btn-sm" data-acao="aprovado" data-id="${a.id}">Aprovar</button>` : ""}
          ${a.status !== "cancelado" ? `<button class="btn btn-danger btn-sm" data-acao="cancelado" data-id="${a.id}">Cancelar</button>` : ""}
        </td>
      </tr>`
      )
      .join("");

    el.querySelectorAll("[data-carrinho]").forEach((sel) =>
      sel.addEventListener("change", async () => {
        const { error } = await db
          .from("agendamentos")
          .update({ carrinho_id: sel.value || null })
          .eq("id", sel.dataset.carrinho);
        if (error) return U.toast(error.message, "error");
        U.toast("Carrinho atualizado.", "success");
      })
    );

    el.querySelectorAll("[data-acao]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const id = btn.dataset.id;
        const acao = btn.dataset.acao;
        const item = agendamentosCache.find((a) => a.id === id);

        if (acao === "cancelado") {
          if (!confirm("Cancelar este agendamento?")) return;
        }

        // Pedido que veio de "pedir aprovação" pode estar em conflito:
        // o admin decide se libera a exceção.
        if (acao === "aprovado" && item?.horario_id) {
          const { data: conflito } = await db.rpc("conflito_carrinhos", {
            p_data: String(item.data).slice(0, 10),
            p_horario_id: item.horario_id,
            p_ignorar_id: id,
          });
          if (
            conflito &&
            !confirm(
              "Este horário já tem os dois carrinhos em uso.\n\nAprovar mesmo assim (exceção)?"
            )
          ) {
            return;
          }
        }

        btn.disabled = true;
        const { error } = await db
          .from("agendamentos")
          .update({ status: acao })
          .eq("id", id);
        if (error) {
          btn.disabled = false;
          return U.toast(error.message, "error");
        }
        carregarAgendamentos();
      })
    );
  }

  function exportarAgendamentosCsv() {
    if (!agendamentosCache.length) return U.toast("Nada para exportar.", "info");

    const linhas = [
      ["Data", "Horário", "Professor", "Turma", "Qtd", "Carrinho", "Status", "Sala", "Observações"],
      ...agendamentosCache.map((a) => [
        String(a.data).slice(0, 10),
        a.horario ? a.horario.rotulo : U.periodoLabel(a.periodo),
        a.professor_nome || "",
        a.turma?.nome || "",
        a.quantidade,
        a.carrinho?.nome || "",
        a.status,
        a.sala || "",
        a.observacoes || "",
      ]),
    ];

    const csv = linhas
      .map((linha) =>
        linha
          .map((campo) => `"${String(campo ?? "").replace(/"/g, '""')}"`)
          .join(";")
      )
      .join("\r\n");

    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `agendamentos-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  document
    .getElementById("btn-exportar-csv")
    ?.addEventListener("click", exportarAgendamentosCsv);

  document.getElementById("filtro-status")?.addEventListener("change", carregarAgendamentos);
})();
