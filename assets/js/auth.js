(function () {
  const { db } = window;
  const { toast } = window.U;
  const tabs = document.querySelectorAll("[data-tab]");
  const forms = {
    login: document.getElementById("form-login"),
    cadastro: document.getElementById("form-cadastro"),
  };
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabs.forEach((t) => t.classList.toggle("active", t === tab));
      Object.entries(forms).forEach(([name, form]) => {
        if (form) form.hidden = name !== tab.dataset.tab;
      });
    });
  });

  // Unidades disponíveis para o cadastro
  (async () => {
    const host = document.getElementById("cad-unidades");
    if (!host) return;
    const { data } = await db.from("unidades").select("sigla,nome").eq("ativa", true).order("sigla");
    host.innerHTML = (data || []).map((u) => `
      <label style="display:flex;gap:.5rem;align-items:center;font-weight:500">
        <input type="checkbox" name="cad-unidade" value="${window.U.escapeHtml(u.sigla)}" style="width:auto">
        ${window.U.escapeHtml(u.sigla)} — ${window.U.escapeHtml(u.nome)}
      </label>`).join("") || "<p class='empty'>Nenhuma unidade ativa.</p>";
  })();

  async function redirectByRole() {
    const ctx = await window.Auth.getContexto();
    if (!ctx) return;
    if (!ctx.adminGeral && !ctx.aprovados.length) {
      await db.auth.signOut();
      return toast("Sua conta está aguardando aprovação do administrador da unidade.", "info", 8000);
    }
    window.location.href = (ctx.adminGeral || ctx.adminUnidades.length)
      ? "admin/" : "agendamento-usuario.html";
  }

  if (forms.login) {
    forms.login.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = forms.login.querySelector('button[type="submit"]');
      const email = document.getElementById("email").value.trim();
      const senha = document.getElementById("senha").value;
      if (!email || !senha) return toast("Preencha e-mail e senha.", "error");
      btn.disabled = true; btn.textContent = "Entrando...";
      const { error } = await db.auth.signInWithPassword({ email, password: senha });
      if (error) {
        btn.disabled = false; btn.textContent = "Entrar no Sistema";
        return toast(error.message === "Invalid login credentials"
          ? "E-mail ou senha incorretos." : error.message, "error");
      }
      toast("Login realizado!", "success");
      await redirectByRole();
    });
  }

  if (forms.cadastro) {
    forms.cadastro.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = forms.cadastro.querySelector('button[type="submit"]');
      const nome = document.getElementById("cad-nome").value.trim();
      const email = document.getElementById("cad-email").value.trim();
      const senha = document.getElementById("cad-senha").value;
      const unidades = Array.from(document.querySelectorAll('input[name="cad-unidade"]:checked'))
        .map((i) => i.value);
      if (senha.length < 8) return toast("A senha deve ter pelo menos 8 caracteres.", "error");
      if (!unidades.length) return toast("Escolha pelo menos uma unidade.", "error");
      btn.disabled = true; btn.textContent = "Criando conta...";
      const { data, error } = await db.auth.signUp({
        email, password: senha, options: { data: { nome, unidades } },
      });
      btn.disabled = false; btn.textContent = "Criar conta";
      if (error) return toast(error.message, "error");
      if (data.session) {
        toast("Conta criada! Aguardando aprovação do administrador da unidade.", "info", 8000);
        await redirectByRole();
      } else {
        toast("Conta criada! Confirme seu e-mail para entrar.", "info", 7000);
        document.querySelector('[data-tab="login"]')?.click();
      }
    });
  }
})();
