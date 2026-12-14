// Adapter email: penyedia dipilih lewat secret EMAIL_PROVIDER agar mudah diganti.
//   - "resend": Resend HTTP API (RESEND_API_KEY, EMAIL_FROM)
//   - "log":    tidak mengirim, hanya mencatat ke log (pengembangan/uji)
// Penyedia lain (mis. SMTP institusi) cukup menambah implementasi EmailSender baru.

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

class ResendSender implements EmailSender {
  constructor(private apiKey: string, private from: string) {}

  async send(message: EmailMessage) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
    });
    if (!res.ok) {
      throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
  }
}

class LogSender implements EmailSender {
  async send(message: EmailMessage) {
    console.log(`[email:log] ke=${message.to} subjek=${message.subject}`);
  }
}

export function createEmailSender(): EmailSender {
  const provider = Deno.env.get("EMAIL_PROVIDER") ?? "log";
  switch (provider) {
    case "resend": {
      const key = Deno.env.get("RESEND_API_KEY");
      const from = Deno.env.get("EMAIL_FROM");
      if (!key || !from) throw new Error("RESEND_API_KEY dan EMAIL_FROM wajib diisi");
      return new ResendSender(key, from);
    }
    case "log":
      return new LogSender();
    default:
      throw new Error(`EMAIL_PROVIDER tidak dikenal: ${provider}`);
  }
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Susun email dari notifikasi: teks polos + HTML sederhana yang aman (semua isi di-escape). */
export function renderNotificationEmail(
  n: { title: string; body: string; link: string | null },
  appOrigin: string,
): Omit<EmailMessage, "to"> {
  const url = n.link && appOrigin ? `${appOrigin}${n.link}` : null;
  const action = n.link?.startsWith("/hadir/") ? "Isi daftar hadir" : "Buka di aplikasi";
  const footer = "Email ini dikirim otomatis oleh aplikasi Dokumentasi Rapat. Mohon tidak membalas email ini.";
  const text = [n.body, url ? `\n${action}: ${url}` : "", `\n--\n${footer}`].join("\n");
  const html = `<!doctype html><html lang="id"><body style="font-family:Arial,sans-serif;color:#0f172a;line-height:1.5">
<h2 style="font-size:18px;margin:0 0 12px">${escapeHtml(n.title)}</h2>
<p style="white-space:pre-line;margin:0 0 16px">${escapeHtml(n.body)}</p>
${url ? `<p><a href="${escapeHtml(url)}" style="background:#1d5fb8;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${action}</a></p>` : ""}
<hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0 12px">
<p style="font-size:12px;color:#64748b">${escapeHtml(footer)}</p>
</body></html>`;
  return { subject: n.title, text, html };
}
