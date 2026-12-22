(function () {
  const { db } = window;
  async function listarPorSegmento(segmento, turno = null, diaSemana = "padrao", unidadeId = null) {
    let q = db.from("horarios_aula").select("*").eq("segmento", segmento)
      .eq("dia_semana", diaSemana).order("ordem");
    if (turno) q = q.eq("turno", turno);
    if (unidadeId) q = q.eq("unidade_id", unidadeId);
    const { data, error } = await q;
    if (error) { console.warn("[horarios]", error.message); return []; }
    return data || [];
  }
  async function listarTurmas(unidadeId = null) {
    let q = db.from("turmas").select("*").order("nome");
    if (unidadeId) q = q.eq("unidade_id", unidadeId);
    const { data, error } = await q;
    if (error) { console.warn("[turmas]", error.message); return []; }
    return data || [];
  }
  async function eventosDoDia(iso, unidadeId = null) {
    let q = db.from("eventos_especiais").select("id,titulo,data_inicio,data_fim,unidade_id")
      .lte("data_inicio", iso).gte("data_fim", iso);
    if (unidadeId) q = q.eq("unidade_id", unidadeId);
    const { data } = await q;
    return data || [];
  }
  async function bloqueioHoras(unidadeId = null) {
    if (unidadeId) {
      const { data } = await db.from("unidades").select("config").eq("id", unidadeId).maybeSingle();
      const h = Number(data?.config?.bloqueio_horas);
      if (Number.isFinite(h)) return h;
    }
    return 24;
  }
  window.Horarios = { listarPorSegmento, listarTurmas, eventosDoDia, bloqueioHoras };
})();
