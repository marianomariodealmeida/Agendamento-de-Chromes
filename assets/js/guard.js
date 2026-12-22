(function () {
  const { db } = window;

  async function getSession() {
    const { data, error } = await db.auth.getSession();
    if (error) return null;
    return data.session || null;
  }
  async function getPerfil(userId) {
    const { data } = await db.from("perfis").select("*").eq("id", userId).maybeSingle();
    return data || null;
  }
  async function getVinculos(userId) {
    const { data } = await db.from("perfil_unidades")
      .select("*, unidade:unidades(id,sigla,nome,ativa,config)")
      .eq("perfil_id", userId);
    return data || [];
  }
  async function getContexto() {
    const session = await getSession();
    if (!session) return null;
    const [perfil, vinculos] = await Promise.all([
      getPerfil(session.user.id), getVinculos(session.user.id),
    ]);
    const aprovados = vinculos.filter((v) => v.status === "aprovado" && v.unidade?.ativa !== false);
    return { session, perfil, vinculos, aprovados,
      adminGeral: !!perfil?.admin_geral,
      adminUnidades: aprovados.filter((v) => v.cargo === "admin_unidade").map((v) => v.unidade_id) };
  }
  function unidadeAtualId(ctx) {
    const salva = localStorage.getItem("chromeagenda-unidade");
    if (ctx?.adminGeral) return salva || null;
    if (salva && ctx.aprovados.some((v) => v.unidade_id === salva)) return salva;
    return ctx.aprovados[0]?.unidade_id || null;
  }
  function setUnidadeAtual(id) {
    if (id) localStorage.setItem("chromeagenda-unidade", id);
  }
  async function listarUnidades() {
    const { data } = await db.from("unidades").select("id,sigla,nome,ativa,config").eq("ativa", true).order("sigla");
    return data || [];
  }
  async function requireAuth(redirect = "login.html") {
    const session = await getSession();
    if (!session) { window.location.href = redirect; return null; }
    return session;
  }
  async function requireAdmin(redirect = "../admin-login.html") {
    const ctx = await getContexto();
    if (!ctx || (!ctx.adminGeral && !ctx.adminUnidades.length)) {
      window.location.href = redirect; return null;
    }
    return ctx;
  }
  async function logout(redirect = "index.html") {
    await db.auth.signOut();
    window.location.href = redirect;
  }
  async function renderHeaderUser(selector, opts = {}) {
    const el = document.querySelector(selector);
    if (!el) return;
    const ctx = await getContexto();
    if (!ctx) {
      el.innerHTML = `<a class="btn btn-ghost" href="${opts.loginHref || "login.html"}">Entrar</a>`;
      return;
    }
    const rawNome = ctx.perfil?.nome || ctx.session.user.email || "Usuário";
    const nome = rawNome.split(" ")[0];
    const painel = (ctx.adminGeral || ctx.adminUnidades.length)
      ? opts.adminHref || "admin/" : opts.painelHref || "agendamento-usuario.html";
    el.innerHTML = `
      <a class="btn btn-ghost" href="${painel}">${window.U.escapeHtml(nome)}</a>
      <button class="btn btn-ghost" id="btn-logout" type="button">Sair</button>`;
    el.querySelector("#btn-logout").addEventListener("click", () =>
      logout(opts.afterLogout || "index.html"));
  }
  window.Auth = { getSession, getPerfil, getVinculos, getContexto, unidadeAtualId,
    setUnidadeAtual, listarUnidades, requireAuth, requireAdmin, logout, renderHeaderUser };
})();
