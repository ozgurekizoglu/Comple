// report.js — öğrenci ekranı davranışı. Sahibi: B
import { init, submitReport, findSimilar } from "./core.js";

const form = document.getElementById("report-form");
const result = document.getElementById("result");
const suggestion = document.getElementById("suggestion");
const status = document.getElementById("model-status");
const textInput = form.elements.text;

await init((p) => (status.textContent = p < 100 ? `Sunucu hazırlanıyor… %${p}` : ""));
form.querySelector("button").disabled = false;

// Yazmayı bıraktıktan 500 ms sonra benzer bildirim önerisi
let timer;
textInput.addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const text = textInput.value.trim();
    if (text.length < 8) return (suggestion.hidden = true);
    const [top] = await findSimilar(text);
    suggestion.hidden = !top;
    if (top) suggestion.textContent = `Bu sorun zaten bildirilmiş olabilir: "${top.title}" (${top.reportCount} kişi bildirdi)`;
  }, 500);
});

const button = form.querySelector("button");
let sending = false;

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (sending) return; // cevap gelene kadar ikinci gönderim yok (Claude kararı ~1.5 sn sürüyor)
  const data = Object.fromEntries(new FormData(form));
  if (!data.text.trim()) return;
  sending = true;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.textContent = "Gönderiliyor…";
  try {
    const res = await submitReport(data);
    result.textContent = res.message;
    form.reset();
    suggestion.hidden = true;
  } catch (err) {
    result.textContent = `Bildirim gönderilemedi: ${err.message} Lütfen tekrar deneyin.`;
  } finally {
    result.hidden = false;
    sending = false;
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.textContent = "Bildir";
  }
});
