(() => {
  const form = document.querySelector("#lead-form");
  const done = document.querySelector(".done");
  const error = form.querySelector(".error");
  const money = cents => (cents / 100).toLocaleString("pt-BR", {style: "currency", currency: "BRL"});

  function setKind(kind) {
    form.kind.value = kind;
    document.querySelectorAll("[data-tab]").forEach(tab => tab.setAttribute("aria-selected", String(tab.dataset.tab === kind)));
    form.querySelectorAll("[data-only]").forEach(el => { el.hidden = el.dataset.only !== kind; });
    form.company.required = kind === "company";
    document.querySelector("[data-legend]").textContent = kind === "company" ? "O que sua empresa precisa?" : "Como você quer trabalhar?";
  }
  document.querySelectorAll("[data-tab]").forEach(tab => tab.addEventListener("click", () => setKind(tab.dataset.tab)));
  document.querySelectorAll("a[data-kind]").forEach(link => link.addEventListener("click", () => setKind(link.dataset.kind)));
  setKind(location.hash === "#trabalhar" ? "worker" : "company");

  fetch("/api/prices").then(r => r.json()).then(data => {
    if (!data.pilot) document.querySelectorAll("[data-pilot]").forEach(el => el.hidden = true);
    document.querySelector("[data-guarantee-days]").textContent = data.guarantee_days;
    const byProduct = {};
    data.prices.forEach(p => (byProduct[p.product] = byProduct[p.product] || []).push(p));
    const contrata = (byProduct.contrata || []).sort((a, b) => a.min_qty - b.min_qty);
    if (contrata[0]) document.querySelector('[data-price="contrata-1"]').textContent = money(contrata[0].unit_cents);
    document.querySelector("[data-tiers]").innerHTML = contrata.slice(1).map(t => {
      const range = t.max_qty ? `${t.min_qty} a ${t.max_qty}` : `${t.min_qty} ou mais`;
      return `<li>Pacote ${range}: ${t.negotiable ? "a partir de " : ""}${money(t.unit_cents)} cada</li>`;
    }).join("");
    for (const key of ["freelance_diaria", "servicos_conexao"]) {
      if (byProduct[key]) document.querySelector(`[data-price="${key}"]`).textContent = money(byProduct[key][0].unit_cents);
    }
    const sub = (byProduct.freelance_assinatura || [])[0];
    if (sub) document.querySelector("[data-subscription]").textContent =
      `Ou assinatura opcional de ${money(sub.unit_cents)}/mês com até ${sub.included} confirmações.`;
    const info = data.public || {};
    const ident = [info.trade_name, info.legal_name, info.cnpj ? "CNPJ " + info.cnpj : ""].filter(Boolean).join(" · ");
    document.querySelector("[data-identity]").textContent = ident;
    if (info.whatsapp) {
      const url = "https://wa.me/" + info.whatsapp + "?text=" + encodeURIComponent(info.support_text || "Olá, Vook! ");
      document.querySelector("[data-wa]").href = url; document.querySelector("[data-wa]").hidden = false;
      document.querySelector("[data-wa-after]").href = url; document.querySelector("[data-wa-after]").hidden = false;
    }
    const select = form.segment;
    data.segments.forEach(s => select.add(new Option(s, s)));
  }).catch(() => {});

  function source() {
    const params = new URLSearchParams(location.search);
    const utm = ["utm_source", "utm_medium", "utm_campaign"].map(k => params.get(k)).filter(Boolean).join("/");
    return (utm || (document.referrer ? new URL(document.referrer).hostname : "direto")).slice(0, 200);
  }

  function celebrate() {
    try {
      const pref = JSON.parse(localStorage.getItem("vook-experience") || "{}");
      if (pref.sound === false) return;
      const audio = new Audio("/audio/vook-elevate.mp3");
      audio.volume = pref.volume ?? .65;
      audio.play().catch(() => {});
    } catch { /* som é opcional */ }
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    error.hidden = true;
    const data = Object.fromEntries(new FormData(form));
    data.modalities = new FormData(form).getAll("modalities");
    data.consent = form.consent.checked;
    data.source = source();
    if (!data.name.trim() || !data.city.trim()) { error.textContent = "Preencha nome e cidade."; error.hidden = false; return; }
    if (!data.phone.trim() && !data.email.trim()) { error.textContent = "Informe WhatsApp ou e-mail para contato."; error.hidden = false; return; }
    if (!data.consent) { error.textContent = "Para enviar, marque a concordância com a Política de Privacidade."; error.hidden = false; return; }
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      const response = await fetch("/api/lead", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data)});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível enviar agora.");
      form.hidden = true;
      document.querySelector(".switch").hidden = true;
      done.querySelector("[data-account]").href = "/app?cadastro=" + data.kind;
      done.hidden = false;
      celebrate();
      done.scrollIntoView({behavior: "smooth", block: "center"});
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
      button.disabled = false;
    }
  });
})();
