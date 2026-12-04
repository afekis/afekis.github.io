// AFEKS Design — LLM zanjirlari (bir model ishlamasa keyingisi, uzilsa davom ettiradi)
import { env, logGen, withTimeout, errText, hasKey, OPENAI_COMPAT, LAST_RESORT, type Step } from "./lib.ts";

export type Msg = { role: "system" | "user" | "assistant"; content: any };
type Opts = { max_tokens?: number; temperature?: number; json?: boolean; timeout?: number; extra?: Record<string, unknown> };

export async function completeOnce(step: Step, messages: Msg[], opts: Opts = {}) {
  const p = OPENAI_COMPAT[step.provider];
  if (!p) throw new Error("Noma'lum provayder: " + step.provider);
  const t = withTimeout(opts.timeout ?? 60_000);
  try {
    const body: Record<string, unknown> = { model: step.model, messages, temperature: opts.temperature ?? 0.7, max_tokens: opts.max_tokens ?? 2048, ...(opts.extra ?? {}) };
    if (opts.json) body.response_format = { type: "json_object" };
    const r = await fetch(`${p.base}/chat/completions`, {
      method: "POST", signal: t.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env(p.key)}`, ...(p.headers ?? {}) },
      body: JSON.stringify(body),
    });
    const txt = await r.text();
    if (!r.ok) throw new Error(`${step.provider} ${r.status}: ${txt.slice(0, 300)}`);
    const d = JSON.parse(txt);
    const msg = d.choices?.[0]?.message ?? {};
    const content = typeof msg.content === "string" ? msg.content : (msg.content ?? []).map((x: any) => x.text ?? "").join("");
    if (!content && !msg.images) throw new Error(`${step.provider}: bo'sh javob`);
    return { content: content as string, raw: d, msg };
  } finally { t.done(); }
}

export async function completeChain(steps: Step[], messages: Msg[], opts: Opts = {}, uid?: string, kind = "chat") {
  const errors: string[] = [];
  for (const step of [...steps, LAST_RESORT]) {
    if (!hasKey(step.provider) || !OPENAI_COMPAT[step.provider]) continue;
    const t0 = Date.now();
    try {
      const r = await completeOnce(step, messages, opts);
      return { ...r, step, ms: Date.now() - t0 };
    } catch (e) {
      errors.push(errText(e));
      await logGen({ user_id: uid, kind, provider: step.provider, model: step.model, status: "error", error: errText(e), duration_ms: Date.now() - t0 });
    }
  }
  throw new Error("Barcha modellar band. " + errors.join(" | ").slice(0, 400));
}

/** Streaming. Hodisalar: think (fikrlash), delta (javob), done, error. Provayder nomi foydalanuvchiga chiqmaydi. */
export async function* streamChain(steps: Step[], messages: Msg[], opts: { max_tokens?: number; temperature?: number }, uid: string, kind = "chat") {
  let acc = "";
  const all = [...steps, LAST_RESORT].filter((s) => hasKey(s.provider) && OPENAI_COMPAT[s.provider]);
  for (let i = 0; i < all.length; i++) {
    const step = all[i];
    const p = OPENAI_COMPAT[step.provider];
    const msgs: Msg[] = acc
      ? [...messages, { role: "assistant", content: acc }, { role: "user", content: "Javobingiz uzilib qoldi. Aynan to'xtagan joydan, hech narsani takrorlamasdan davom ettiring." }]
      : messages;
    const t0 = Date.now();
    const t = withTimeout(110_000);
    try {
      const extra: Record<string, unknown> = {};
      if (step.provider === "gemini") extra.extra_body = { google: { thinking_config: { include_thoughts: true } } };
      const r = await fetch(`${p.base}/chat/completions`, {
        method: "POST", signal: t.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env(p.key)}`, ...(p.headers ?? {}) },
        body: JSON.stringify({ model: step.model, messages: msgs, stream: true, temperature: opts.temperature ?? 0.7, max_tokens: opts.max_tokens ?? 4096, ...extra }),
      });
      if (!r.ok || !r.body) throw new Error(`${step.provider} ${r.status}: ${(await r.text()).slice(0, 300)}`);
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = "", got = false, inThought = false;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          const l = line.trim();
          if (!l.startsWith("data:")) continue;
          const data = l.slice(5).trim();
          if (data === "[DONE]") continue;
          let d: any;
          try { d = JSON.parse(data); } catch { continue; }
          if (d.error) throw new Error(JSON.stringify(d.error).slice(0, 300));
          const delta = d.choices?.[0]?.delta ?? {};
          const reasoning = delta.reasoning ?? delta.reasoning_content;
          if (reasoning) yield { t: "think", v: reasoning };
          let c: string = delta.content ?? "";
          // Gemini fikrlarini <thought> teglari bilan yuboradi
          if (c && (c.includes("<thought>") || inThought)) {
            let out = "";
            while (c) {
              if (inThought) {
                const e = c.indexOf("</thought>");
                if (e === -1) { yield { t: "think", v: c }; c = ""; }
                else { yield { t: "think", v: c.slice(0, e) }; c = c.slice(e + 10); inThought = false; }
              } else {
                const s = c.indexOf("<thought>");
                if (s === -1) { out += c; c = ""; }
                else { out += c.slice(0, s); c = c.slice(s + 9); inThought = true; }
              }
            }
            c = out;
          }
          if (c) { got = true; acc += c; yield { t: "delta", v: c }; }
        }
      }
      if (!got) throw new Error(`${step.provider}: bo'sh javob`);
      await logGen({ user_id: uid, kind, provider: step.provider, model: step.model, status: "ok", duration_ms: Date.now() - t0 });
      yield { t: "done", text: acc };
      return;
    } catch (e) {
      await logGen({ user_id: uid, kind, provider: step.provider, model: step.model, status: "error", error: errText(e), duration_ms: Date.now() - t0 });
      if (i < all.length - 1) yield { t: "switch" };
    } finally { t.done(); }
  }
  yield { t: "error", error: "Hozir barcha modellar band. Bir daqiqadan keyin qayta urining." };
}

export function parseJsonLoose(s: string) {
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = (m ? m[1] : s).trim();
  const a = raw.indexOf("{"), b = raw.lastIndexOf("}");
  return JSON.parse(raw.slice(a, b + 1));
}
