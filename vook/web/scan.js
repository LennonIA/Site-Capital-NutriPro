/* Vook Scan · leitura de documento no próprio aparelho (sem custo de API, sem enviar a imagem a terceiros).
   1) prepare(): corrige a rotação, reduz a foto para caber no limite de envio e gera uma versão em tons de cinza para o OCR.
   2) recognize(): OCR em português (Tesseract.js, carregado só quando o usuário pede).
   3) parse(): sugere função, empresa e período. É apenas uma SUGESTÃO que o trabalhador confirma; não prova autenticidade. */
(function (root) {
  const fold = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const clean = v => String(v ?? "").replace(/[|_~=*•·]+/g, " ").replace(/\s+/g, " ").trim().replace(/^[:;,\-–—.\s]+|[\s:;,\-–—.]+$/g, "");
  const MONTHS = {jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12};
  const NOW = /(atual(?:mente)?|presente|hoje|at[eé] o momento|em andamento|ainda trabalha)/i;

  function monthYear(text) {
    const t = fold(text);
    let m = t.match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})\b/);               // 01/03/2021
    if (m && +m[2] >= 1 && +m[2] <= 12) return String(m[2]).padStart(2, "0") + "/" + m[3];
    m = t.match(/\b(0?[1-9]|1[0-2])[\/.\-](\d{4})\b/);                             // 03/2021
    if (m) return String(m[1]).padStart(2, "0") + "/" + m[2];
    m = t.match(/\b(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?[\/\s]*(?:de\s+)?(\d{4})\b/); // mar/2021, março de 2021
    if (m) return String(MONTHS[m[1]]).padStart(2, "0") + "/" + m[2];
    m = t.match(/\b((?:19|20)\d{2})\b/);                                             // 2021
    return m ? m[1] : "";
  }

  function labelValue(lines, label) {
    const re = new RegExp("^\\s*(?:" + label + ")\\b\\s*[:\\-–]?\\s*(.*)$", "i");
    for (let i = 0; i < lines.length; i++) {
      const m = fold(lines[i]).match(re);
      if (!m) continue;
      const offset = lines[i].length - m[1].length;
      let value = clean(lines[i].slice(Math.max(0, offset)));
      if (!value && lines[i + 1]) value = clean(lines[i + 1]);
      if (value && value.length >= 2) return value;
    }
    return "";
  }

  function catalogMatch(text, catalog) {
    const t = " " + fold(text).replace(/[^a-z0-9]+/g, " ") + " ";
    let best = "";
    for (const [alias, label] of catalog) {
      const k = " " + fold(alias).replace(/[^a-z0-9]+/g, " ").trim() + " ";
      if (k.length > 5 && t.includes(k) && k.length > fold(best).length + 0) best = label;
    }
    return best;
  }

  const DATE = "(?:(?:\\d{1,2}[\\/.]){0,2}|(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\\.?[\\/\\s]*(?:de\\s+)?)(?:19|20)\\d{2}";
  const RANGE = new RegExp("(" + DATE + ")\\s*(?:a|à|até|ate|-|–|—)\\s*(" + DATE + "|atual(?:mente)?|presente|hoje)", "i");

  /** @param text texto do OCR  @param catalog lista de [apelido, profissão canônica] (inclui os próprios nomes) */
  function parse(text, catalog = []) {
    const lines = String(text || "").split(/\r?\n/).map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean);
    let funcao = labelValue(lines, "cargo|fun[cç][aã]o|ocupa[cç][aã]o|cargo/fun[cç][aã]o");
    let empresa = labelValue(lines, "empregador|empresa|raz[aã]o social|contratante|nome do empregador|estabelecimento");
    const admissao = labelValue(lines, "data de admiss[aã]o|admiss[aã]o|in[ií]cio|data de in[ií]cio");
    const saida = labelValue(lines, "data de sa[ií]da|data de demiss[aã]o|demiss[aã]o|rescis[aã]o|sa[ií]da|t[eé]rmino|desligamento");
    let periodo = "";
    const start = monthYear(admissao), end = monthYear(saida);
    if (start && end) periodo = `${start} a ${end}`;
    else if (start) periodo = NOW.test(text) ? `${start} a atual` : `a partir de ${start}`;
    if (!periodo) {
      for (const line of lines) {
        const m = line.match(RANGE);
        if (!m) continue;
        const a = monthYear(m[1]), b = NOW.test(m[2]) ? "atual" : monthYear(m[2]);
        if (a && b) {
          periodo = `${a} a ${b}`;
          // currículo em uma linha: "Padeiro | Padaria Sol | 03/2021 - 08/2023"
          const pieces = line.replace(RANGE, " ").split(/\s*(?:\||—|–|\s-\s|,|\(|\)|·)\s*/).map(clean).filter(p => p.length >= 3);
          if (pieces.length >= 2) { funcao ||= pieces[0]; empresa ||= pieces[1]; }
          break;
        }
      }
    }
    const known = catalogMatch(funcao || text, catalog) || (funcao ? "" : catalogMatch(text, catalog));
    if (known) funcao = known;
    return {funcao: funcao.slice(0, 120), empresa: empresa.slice(0, 120), periodo: periodo.slice(0, 120)};
  }

  /* ----------------------------- imagem ----------------------------- */
  async function bitmap(file) {
    try { return await createImageBitmap(file, {imageOrientation: "from-image"}); }
    catch { return await createImageBitmap(file); }
  }
  const toBlob = (canvas, type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality));
  function draw(bmp, maxSide) {
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  /** Reduz a foto para caber em 1 MB e prepara uma versão em tons de cinza com contraste ajustado para o OCR. */
  async function prepare(file, limit = 1024 * 1024 - 20000, withOcr = true) {
    const bmp = await bitmap(file);
    let blob = null;
    for (const [side, quality] of [[2000, .85], [1800, .75], [1500, .7], [1200, .65], [1000, .6]]) {
      blob = await toBlob(draw(bmp, side), "image/jpeg", quality);
      if (blob && blob.size <= limit) break;
    }
    if (!blob || blob.size > limit) throw new Error("A foto ficou muito grande. Aproxime o documento ou use uma foto menor.");
    if (!withOcr) { bmp.close?.(); return {blob}; }
    const canvas = draw(bmp, 2200), ctx = canvas.getContext("2d");
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height), px = image.data;
    let lo = 255, hi = 0;
    for (let i = 0; i < px.length; i += 4) {
      const g = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000;
      px[i] = px[i + 1] = px[i + 2] = g;
      if (g < lo) lo = g;
      if (g > hi) hi = g;
    }
    const span = Math.max(40, hi - lo);
    for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = Math.max(0, Math.min(255, (px[i] - lo) * 255 / span));
    ctx.putImageData(image, 0, 0);
    bmp.close?.();
    return {blob, ocr: await toBlob(canvas, "image/png")};
  }

  /* ----------------------------- OCR ----------------------------- */
  let loading = null;
  function loadEngine() {
    loading ||= new Promise((resolve, reject) => {
      if (root.Tesseract) return resolve(root.Tesseract);
      const script = document.createElement("script");
      script.src = "/vendor/tesseract/tesseract.min.js";
      script.onload = () => resolve(root.Tesseract);
      script.onerror = () => { loading = null; reject(new Error("Não foi possível carregar a leitura no aparelho. Preencha os campos manualmente.")); };
      document.head.appendChild(script);
    });
    return loading;
  }

  async function recognize(blob, onProgress) {
    const T = await loadEngine();
    const worker = await T.createWorker("por", 1, {
      workerPath: "/vendor/tesseract/worker.min.js", corePath: "/vendor/tesseract/", langPath: "/vendor/tesseract/lang",
      workerBlobURL: false, gzip: true,
      logger: m => onProgress && onProgress(m.status, m.progress || 0),
    });
    try {
      const {data} = await worker.recognize(blob);
      return data.text || "";
    } finally {
      await worker.terminate();
    }
  }

  const api = {parse, prepare, recognize, monthYear};
  root.VookScan = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
