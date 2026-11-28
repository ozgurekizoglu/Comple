// report.js — öğrenci ekranı davranışı. Sahibi: B
import { init, submitReport, findSimilar } from "./core.js";

const form = document.getElementById("report-form");
const result = document.getElementById("result");
const suggestion = document.getElementById("suggestion");
const status = document.getElementById("model-status");
const textInput = form.elements.text;

await init((p) => (status.textContent = p < 100 ? `AI modeli yükleniyor… %${p}` : ""));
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
    if (top) suggestion.textContent = `Bu sorun zaten bildirilmiş olabilir: "${top.title}"`;
  }, 500);
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  if (!data.text.trim()) return;
  const res = await submitReport(data);
  result.hidden = false;
  result.textContent = res.message;
  form.reset();
  suggestion.hidden = true;
});
