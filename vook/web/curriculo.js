/* Portal público de currículos · Capital Nutri RH. Sem login; funciona no celular; imagem é reduzida no aparelho antes do envio. */
(() => {
  const form = document.querySelector("#cv-form");
  const done = document.querySelector(".done");
  const error = form.querySelector(".error");
  const chips = [], experiences = [];
  let config = {roles: [], openings: [], availability: {}, brand: {}};
  const fold = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));

  fetch("/api/rh/public").then(r => r.json()).then(data => {
    config = data;
    const sel = document.querySelector("#availability");
    Object.entries(data.availability).forEach(([k, v]) => sel.add(new Option(v, k)));
    document.querySelector("#roles").innerHTML = data.roles.map(r => `<option value="${esc(r)}">`).join("");
    const info = data.brand || {};
    document.querySelector("[data-brand]").textContent = info.brand || "Capital Nutri RH";
    document.querySelector("[data-identity]").textContent = [info.legal_name, info.cnpj ? "CNPJ " + info.cnpj : ""].filter(Boolean).join(" · ");
    if (data.openings.length) {
      const pick = document.querySelector("#opening-pick");
      document.querySelector("#opening-wrap").hidden = false;
      data.openings.forEach(o => pick.add(new Option(`${o.role}${o.neighborhood || o.city ? " · " + (o.neighborhood || o.city) : ""}`, o.id)));
      const wanted = new URLSearchParams(location.search).get("vaga");
      if (wanted && data.openings.some(o => String(o.id) === wanted)) pick.value = wanted;
    }
  }).catch(() => {});

  // ---- funções secundárias (busca sem acento)
  const search = document.querySelector("#role-search"), suggest = document.querySelector("#role-suggest"), chipBox = document.querySelector("#role-chips");
  const renderChips = () => { chipBox.innerHTML = chips.map((c, i) => `<button type="button" class="chip" data-del="${i}" aria-label="Remover ${esc(c)}">${esc(c)} ✕</button>`).join(""); };
  search.addEventListener("input", () => {
    const q = fold(search.value).trim();
    suggest.innerHTML = q.length < 2 ? "" : config.roles.filter(r => fold(r).includes(q) && !chips.includes(r)).slice(0, 8).map(r => `<button type="button" class="suggest" data-add="${esc(r)}">${esc(r)}</button>`).join("");
  });
  search.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const v = search.value.trim();
    if (v && chips.length < 8 && !chips.some(c => fold(c) === fold(v))) { chips.push(v); renderChips(); }
    search.value = ""; suggest.innerHTML = "";
  });
  document.addEventListener("click", e => {
    const add = e.target.closest("[data-add]"), del = e.target.closest("[data-del]");
    if (add && chips.length < 8) { chips.push(add.dataset.add); renderChips(); search.value = ""; suggest.innerHTML = ""; search.focus(); }
    if (del) { chips.splice(Number(del.dataset.del), 1); renderChips(); }
    if (e.target.closest("[data-rm-exp]")) { e.target.closest(".exp-row").remove(); }
  });

  // ---- experiências simples (para quem não tem currículo)
  document.querySelector("#add-exp").addEventListener("click", () => {
    if (document.querySelectorAll(".exp-row").length >= 5) return;
    const row = document.createElement("div");
    row.className = "exp-row";
    row.innerHTML = '<label>Função<input data-k="role" maxlength="80" list="roles"></label><label>Empresa<input data-k="company" maxlength="90"></label>' +
      '<label>Tempo (ex.: 2 anos)<input data-k="time" maxlength="30"></label><button type="button" class="btn btn-light" data-rm-exp>Remover</button>';
    document.querySelector("#exp-list").appendChild(row);
    row.querySelector("input").focus();
  });

  // ---- arquivo
  const info = document.querySelector("#file-info");
  const picked = () => [form.elements.camera, form.elements.file].map(i => i.files[0]).find(Boolean);
  form.addEventListener("change", e => {
    if (e.target.type !== "file") return;
    const f = picked();
    info.textContent = f ? `Arquivo escolhido: ${f.name} (${(f.size / 1024).toFixed(0)} KB)` : "";
  });
  const toBase64 = blob => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(new Error("Não foi possível ler o arquivo."));
    r.readAsDataURL(blob);
  });

  function fail(message) { error.textContent = message; error.hidden = false; error.scrollIntoView({behavior: "smooth", block: "center"}); }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    error.hidden = true;
    const fd = new FormData(form), g = k => String(fd.get(k) || "").trim();
    if (g("name").split(/\s+/).length < 2) return fail("Informe seu nome completo.");
    if (g("phone").replace(/\D/g, "").length < 10) return fail("Informe o WhatsApp com DDD.");
    if (!g("city")) return fail("Informe sua cidade.");
    if (!g("primary_role")) return fail("Informe sua profissão principal.");
    const exps = [...document.querySelectorAll(".exp-row")].map(r => Object.fromEntries([...r.querySelectorAll("[data-k]")].map(i => [i.dataset.k, i.value.trim()]))).filter(e => e.role || e.company);
    const file = picked();
    if (!file && !g("experience_text") && !exps.length) return fail("Envie seu currículo ou conte um pouco da sua experiência.");
    if (!form.consent.checked) return fail("Para enviar, marque a autorização de uso dos dados.");
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    button.textContent = "Enviando...";
    try {
      const payload = {
        name: g("name"), phone: g("phone"), email: g("email"), city: g("city"), neighborhood: g("neighborhood"), primary_role: g("primary_role"),
        secondary_roles: chips, experience_text: g("experience_text"), experiences: exps, availability: g("availability") || "imediata", salary: g("salary"),
        temp_ok: form.temp_ok.checked, opening: g("opening_pick"), consent: true, bank_consent: form.bank_consent.checked, website: g("website"),
      };
      if (file) {
        let blob = file;
        if (file.type.startsWith("image/") && window.VookScan) blob = (await VookScan.prepare(file, 1.8 * 1024 * 1024, false)).blob;
        if (blob.size > 5 * 1024 * 1024) throw new Error("O arquivo passa de 5 MB. Envie outro ou fotografe novamente.");
        payload.file = {name: file.name, data: await toBase64(blob)};
      }
      const response = await fetch("/api/cv_submit", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(payload)});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível enviar agora. Tente novamente.");
      form.hidden = true;
      document.querySelector("#protocol").textContent = result.protocol;
      const wa = document.querySelector("[data-wa]"), number = (config.brand || {}).whatsapp;
      if (number) { wa.href = `https://wa.me/${number}?text=${encodeURIComponent("Olá! Enviei meu currículo pelo site. Meu protocolo é " + result.protocol + ".")}`; wa.hidden = false; }
      done.hidden = false;
      try { const pref = JSON.parse(localStorage.getItem("vook-experience") || "{}"); if (pref.sound !== false) new Audio("/audio/vook-elevate.mp3").play().catch(() => {}); } catch { /* som opcional */ }
      done.scrollIntoView({behavior: "smooth", block: "center"});
    } catch (e) {
      fail(e.message || "Não foi possível enviar agora.");
      button.disabled = false;
      button.textContent = "Enviar currículo";
    }
  });

  document.querySelector(".hero-cv a.btn").addEventListener("click", () => setTimeout(() => form.elements.name.focus(), 400));
})();
